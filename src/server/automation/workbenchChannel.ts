import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import type {
  AttributeTemplate,
  CaseTemplate,
  PddSelectorConfig,
  ProductItem,
  Shop,
  WorkbenchPageSnapshot,
} from '../../shared/types.js';
import { CACHE_IMAGES_DIR } from '../paths.js';
import {
  AuthOrCaptchaRequiredError,
  executePublishToDraft,
  fillPublishFormOnPage,
  type AdapterCallbacks,
  type PublishDraftResult,
} from './pddAdapter.js';
import {
  captureWindowScreenshot,
  enumerateWorkbenchWindows,
  fillDraftViaWindowsUia,
  probeCdpEndpoints,
  readWorkbenchWindowViaUia,
} from './winWorkbenchBridge.js';

export interface HybridPublishResult extends PublishDraftResult {
  channelUsed: 'cdp' | 'uia' | 'browser' | 'mock';
}

/**
 * 严格匹配店铺对应的工作台窗口，严禁在找不到目标店铺窗口时自动回退到其他店铺窗口（防串店）。
 */
export function resolveBoundWorkbenchWindow(
  shop: Pick<Shop, 'name' | 'workbenchWindowTitle'>,
  windows: Array<{ hwnd: string; title: string; inferredShopName?: string }>,
): { window: { hwnd: string; title: string; inferredShopName?: string } | null; error: string | null } {
  if (shop.workbenchWindowTitle && shop.workbenchWindowTitle.trim()) {
    const exact = windows.find((w) => w.title.includes(shop.workbenchWindowTitle!));
    if (!exact) {
      return {
        window: null,
        error: `找不到「${shop.name}」对应的工作台窗口，请重新绑定`,
      };
    }
    return { window: exact, error: null };
  }

  if (windows.length === 0) {
    return { window: null, error: null };
  }

  if (windows.length > 1) {
    // 若窗口标题直接包含当前店铺名且唯一命中，才允许自动匹配；否则中止防串店
    const byShopName = windows.filter(
      (w) =>
        w.title.includes(shop.name) ||
        (w.inferredShopName && w.inferredShopName.includes(shop.name)),
    );
    if (byShopName.length === 1) {
      return { window: byShopName[0], error: null };
    }
    return {
      window: null,
      error: `检测到 ${windows.length} 个拼多多工作台窗口，为防止串店，请先为「${shop.name}」绑定对应窗口`,
    };
  }

  return { window: windows[0], error: null };
}

async function resolveCdpPortForShop(shop: Shop): Promise<{
  port: number | null;
  error: string | null;
}> {
  const extraPorts = shop.cdpPort ? [shop.cdpPort] : [];
  const endpoints = await probeCdpEndpoints(extraPorts);
  if (shop.cdpPort) {
    const exact = endpoints.find((e) => e.port === shop.cdpPort);
    if (!exact) {
      return {
        port: null,
        error: `找不到「${shop.name}」绑定的工作台调试端口 ${shop.cdpPort}，请确认该店工作台已开启或重新绑定`,
      };
    }
    return { port: exact.port, error: null };
  }
  const withPdd = endpoints.filter((e) => e.pddPages.length > 0);
  if (withPdd.length > 1) {
    return {
      port: null,
      error: `检测到 ${withPdd.length} 个打开中的拼多多调试窗口，为防止串店，请先为「${shop.name}」绑定固定端口`,
    };
  }
  return { port: withPdd[0]?.port ?? endpoints[0]?.port ?? null, error: null };
}

async function pickBestPddPageFromCdp(
  browser: Browser,
  preferredUrl?: string,
): Promise<Page | null> {
  const contexts = browser.contexts();
  const allPages: Page[] = [];
  for (const ctx of contexts) {
    allPages.push(...ctx.pages());
  }
  if (allPages.length === 0) return null;

  // 优先已打开的发布页/编辑页
  const publishPage = allPages.find((p) => {
    const u = p.url();
    return (
      u.includes('goods_add') ||
      u.includes('goods_edit') ||
      u.includes('publish') ||
      (preferredUrl ? u.includes(preferredUrl) : false)
    );
  });
  if (publishPage) return publishPage;

  // 其次任何拼多多商家后台页
  const pddPage = allPages.find(
    (p) => p.url().includes('pinduoduo.com') || p.url().includes('/mock-pdd/'),
  );
  return pddPage || allPages[0];
}

async function downloadImageUrlsLocally(urls: string[]): Promise<string[]> {
  const dir = path.join(CACHE_IMAGES_DIR, 'workbench-snapshots');
  fs.mkdirSync(dir, { recursive: true });
  const saved: string[] = [];

  for (const rawUrl of urls.slice(0, 4)) {
    try {
      if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
        continue;
      }
      const res = await fetch(rawUrl, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1024) continue;
      const ext = rawUrl.toLowerCase().includes('.png') ? '.png' : '.jpg';
      const outPath = path.join(
        dir,
        `snap_${Date.now()}_${crypto.randomUUID().slice(0, 6)}${ext}`,
      );
      fs.writeFileSync(outPath, buf);
      saved.push(outPath);
    } catch {
      // 单张拉取失败跳过
    }
  }
  return saved;
}

/**
 * 反向读取拼多多商家工作台当前打开的商品/草稿页内容：
 * 优先 CDP 页面直连提取标题 + 主图 URL + 规格文本；受限时降级为 Windows UIA 读取窗口文本与截图。
 */
export async function captureCurrentWorkbenchPage(params: {
  shop?: Shop | null;
  cdpPort?: number | null;
  hwnd?: string | null;
}): Promise<WorkbenchPageSnapshot> {
  const { shop, cdpPort, hwnd } = params;
  const portsToCheck = [cdpPort, shop?.cdpPort].filter(
    (p): p is number => typeof p === 'number' && p > 1024,
  );

  // 1) 优先尝试 CDP 直连页面读取
  const endpoints = await probeCdpEndpoints(portsToCheck);
  const chosenEndpoint =
    endpoints.find((e) => e.pddPages.length > 0) || endpoints[0];
  if (chosenEndpoint) {
    let browser: Browser | null = null;
    try {
      browser = await chromium.connectOverCDP(
        `http://127.0.0.1:${chosenEndpoint.port}`,
        { timeout: 6000 },
      );
      const page = await pickBestPddPageFromCdp(browser);
      if (page) {
        const extracted = await page.evaluate(() => {
          const titleInputs = Array.from(
            document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
              'input[placeholder*="标题"], textarea[placeholder*="标题"], input[name*="title"], #title',
            ),
          );
          const goodsTitle =
            titleInputs.map((i) => i.value?.trim()).find(Boolean) || '';

          const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('img'))
            .filter((img) => {
              const rect = img.getBoundingClientRect();
              return (
                img.src &&
                img.src.startsWith('http') &&
                (rect.width >= 60 || img.naturalWidth >= 150)
              );
            })
            .map((img) => img.src);

          const specNodes = Array.from(
            document.querySelectorAll(
              '[class*="spec"], [class*="sku"], table td, [role="option"]',
            ),
          )
            .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
            .filter((t) => t.length >= 2 && t.length <= 40);

          const rawText = (document.body?.innerText || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 3500);

          // 提取页面中已填写的商品属性键值对（兼容 data-attr-key 及常见表单标签结构）
          const extractedAttributes: Record<string, string> = {};
          const attrNodes = Array.from(
            document.querySelectorAll<HTMLElement>('[data-attr-key]'),
          );
          for (const el of attrNodes) {
            const key = el.getAttribute('data-attr-key')?.trim();
            const val =
              (el as HTMLInputElement).value?.trim() ||
              el.textContent?.trim() ||
              '';
            if (key && val) extractedAttributes[key] = val;
          }

          const knownAttrLabels = [
            '适用手机品牌',
            '保护套质地',
            '材质',
            '款式',
            '风格',
            '流行元素',
            '功能',
            '是否支持磁吸',
            '适用人群',
            '产地',
            '品牌',
            '型号',
          ];
          const labelEls = Array.from(
            document.querySelectorAll<HTMLElement>('label, span, div'),
          ).slice(0, 600);
          for (const lbl of labelEls) {
            const txt = (lbl.textContent || '').replace(/[：:*\s]+$/g, '').trim();
            if (!knownAttrLabels.includes(txt) || extractedAttributes[txt]) continue;
            const parent = lbl.closest('div, tr, li') || lbl.parentElement;
            if (!parent) continue;
            const field = parent.querySelector<
              HTMLInputElement | HTMLSelectElement
            >('input:not([type="hidden"]):not([type="file"]), select');
            const val = field?.value?.trim();
            if (val) {
              extractedAttributes[txt] = val;
            }
          }

          return {
            url: window.location.href,
            pageTitle: document.title || '',
            goodsTitle,
            imageUrls: Array.from(new Set(imgs)).slice(0, 8),
            existingSpecs: Array.from(new Set(specNodes)).slice(0, 30),
            extractedAttributes,
            rawText,
          };
        });

        const localCachedImages = await downloadImageUrlsLocally(
          extracted.imageUrls,
        );

        return {
          channel: 'cdp',
          url: extracted.url,
          pageTitle: extracted.pageTitle,
          goodsTitle: extracted.goodsTitle,
          imageUrls: extracted.imageUrls,
          localCachedImages,
          rawText: extracted.rawText,
          existingSpecs: extracted.existingSpecs,
          extractedAttributes: extracted.extractedAttributes,
          capturedAt: new Date().toISOString(),
        };
      }
    } catch {
      // CDP 连接失败则继续尝试 UIA 降级读取
    } finally {
      if (browser) {
        await browser.close().catch(() => undefined);
      }
    }
  }

  // 2) 降级：Windows 桌面辅助窗口读取 + 窗口截图供视觉识图（防串店严格校验）
  const windows = await enumerateWorkbenchWindows(true);
  let targetWin = hwnd ? windows.find((w) => w.hwnd === hwnd) || null : null;
  if (!targetWin && shop) {
    const resolved = resolveBoundWorkbenchWindow(shop, windows);
    if (resolved.error) {
      throw new Error(resolved.error);
    }
    targetWin = resolved.window
      ? windows.find((w) => w.hwnd === resolved.window!.hwnd) || null
      : null;
  } else if (!targetWin && windows.length === 1) {
    targetWin = windows[0];
  } else if (!targetWin && windows.length > 1) {
    throw new Error('检测到多个拼多多工作台窗口，请先在顶部选择并绑定要读取的店铺窗口');
  }

  if (!targetWin) {
    throw new Error(
      '未检测到已打开的「拼多多商家工作台」窗口或可用调试端口，请先打开拼多多商家工作台的商品/草稿页后重试',
    );
  }

  const uiaData = await readWorkbenchWindowViaUia(targetWin.hwnd);
  const shotPath = path.join(
    CACHE_IMAGES_DIR,
    'workbench-snapshots',
    `uia_page_${Date.now()}.png`,
  );
  const capturedShot = await captureWindowScreenshot(targetWin.hwnd, shotPath);

  const extractedAttributes: Record<string, string> = {};
  const attrKeyList = [
    '适用手机品牌',
    '保护套质地',
    '材质',
    '款式',
    '风格',
    '流行元素',
    '功能',
    '是否支持磁吸',
    '适用人群',
    '产地',
  ];
  for (const ctrl of uiaData.controls) {
    const matchedKey = attrKeyList.find((k) => ctrl.name.includes(k));
    if (matchedKey && ctrl.value.trim() && !extractedAttributes[matchedKey]) {
      extractedAttributes[matchedKey] = ctrl.value.trim();
    }
  }

  return {
    channel: 'uia',
    url: `workbench://hwnd/${targetWin.hwnd}`,
    pageTitle: uiaData.pageTitle || targetWin.title,
    goodsTitle: uiaData.goodsTitle,
    imageUrls: [],
    localCachedImages: capturedShot ? [capturedShot] : [],
    rawText: uiaData.rawText || targetWin.title,
    existingSpecs: [],
    extractedAttributes,
    capturedAt: new Date().toISOString(),
  };
}

/**
 * 混合双通道草稿箱自动上架调度器：
 * - 演练沙盒 URL -> 走内置演练通道（mock）
 * - 真实店铺 auto/cdp -> 优先 CDP 附着拼多多商家工作台内置页面精准填表存草稿
 * - 若 CDP 不可用且存在商家工作台窗口（或显式选 uia）-> 自动降级 Windows UIA 桌面自动化填表
 * - 若未打开官方工作台（或显式选 browser）-> 使用独立 Playwright 店铺浏览器兜底
 */
export async function executeHybridPublishToDraft(params: {
  taskId: string;
  shop: Shop;
  product: ProductItem;
  template: CaseTemplate;
  attributeTemplate?: AttributeTemplate | null;
  config: PddSelectorConfig;
  headless: boolean;
  callbacks: AdapterCallbacks;
}): Promise<HybridPublishResult> {
  const {
    taskId,
    shop,
    product,
    template,
    attributeTemplate = null,
    config,
    headless,
    callbacks,
  } = params;

  // 1) 内置演练沙盒模式直接走标准 Playwright 演练通道
  if (config.publishUrl.includes('/mock-pdd/')) {
    callbacks.onLog('info', '当前处于「本地演练沙盒」模式，使用仿真发布页验证全流程');
    const res = await executePublishToDraft({
      taskId,
      shop,
      product,
      template,
      attributeTemplate,
      config,
      headless,
      callbacks,
    });
    return { ...res, channelUsed: 'mock' };
  }

  const mode = shop.automationChannel || 'auto';

  // 2) 优先通道 A：CDP 附着「拼多多商家工作台」内置页面
  if (mode === 'auto' || mode === 'cdp') {
    const cdpResolved = await resolveCdpPortForShop(shop);
    if (cdpResolved.error) {
      throw new Error(cdpResolved.error);
    }
    const cdpPort = cdpResolved.port;
    if (cdpPort) {
      callbacks.onStep(
        `直连工作台端口 ${cdpPort}`,
        8,
        `已命中拼多多商家工作台本地调试端口 ${cdpPort}`,
      );
      let browser: Browser | null = null;
      try {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`, {
          timeout: 8000,
        });
        const page = await pickBestPddPageFromCdp(browser, config.publishUrl);
        if (!page) {
          throw new Error('已连接调试端口但未找到可用拼多多标签页');
        }
        const res = await fillPublishFormOnPage({
          page,
          taskId,
          shop,
          product,
          template,
          attributeTemplate,
          config,
          skipNavigateIfAlreadyOnPublish: true,
          callbacks,
        });
        return { ...res, channelUsed: 'cdp' };
      } catch (err) {
        if (err instanceof AuthOrCaptchaRequiredError || mode === 'cdp') {
          throw err;
        }
        callbacks.onLog(
          'warn',
          `工作台直连通道未成功（${err instanceof Error ? err.message : String(err)}），正在尝试切换至桌面辅助填写`,
        );
      } finally {
        if (browser) {
          await browser.close().catch(() => undefined);
        }
      }
    } else if (mode === 'cdp') {
      throw new Error(
        `店铺「${shop.name}」已设为工作台直连模式，但未探测到调试端口，请检查工作台或切换自动通道`,
      );
    }
  }

  // 3) 降级通道 B：Windows 桌面辅助填写（严格防串店：找不到绑定窗口立即停止，绝不回退其他店铺窗口）
  if (mode === 'auto' || mode === 'uia') {
    const windows = await enumerateWorkbenchWindows(false);
    const resolvedWin = resolveBoundWorkbenchWindow(shop, windows);
    if (resolvedWin.error) {
      throw new Error(resolvedWin.error);
    }
    const boundWin = resolvedWin.window;

    if (boundWin) {
      callbacks.onLog(
        'info',
        `已切换至「桌面辅助填写」，目标窗口：${boundWin.title}`,
      );
      const uiaRes = await fillDraftViaWindowsUia({
        hwnd: boundWin.hwnd,
        taskId,
        product,
        template,
        onStep: callbacks.onStep,
        onLog: callbacks.onLog,
      });

      if (uiaRes.captchaDetected) {
        throw new AuthOrCaptchaRequiredError(
          '桌面辅助填写检测到拼多多工作台出现登录或安全验证弹窗，已暂停等待人工处理',
          'captcha_required',
          `workbench://hwnd/${boundWin.hwnd}`,
        );
      }

      const verified = Boolean(uiaRes.saveReceiptDetected);
      callbacks.onStep(
        verified && uiaRes.skuComplete
          ? '已存草稿（桌面辅助）'
          : !uiaRes.skuComplete
            ? uiaRes.skuWarning || `已填写基础信息，${uiaRes.skuTotalCount} 条规格报价待核对`
            : '已点击保存，未收到成功回执（待核实）',
        100,
      );
      return {
        draftUrl: `workbench://hwnd/${boundWin.hwnd}`,
        screenshotPath: uiaRes.screenshotPath || '',
        verified,
        skuComplete: uiaRes.skuComplete,
        skuFilledCount: uiaRes.skuComplete ? uiaRes.skuTotalCount : 0,
        skuTotalCount: uiaRes.skuTotalCount,
        skuWarning: uiaRes.skuWarning,
        channelUsed: 'uia',
      };
    } else if (mode === 'uia') {
      throw new Error(
        `找不到「${shop.name}」对应的工作台窗口，请先打开拼多多商家工作台并绑定窗口`,
      );
    }
  }

  // 4) 最终兜底：独立浏览器模式（独立 Cookie 隔离，同样防串店）
  callbacks.onLog(
    'info',
    '未检测到运行中的拼多多官方桌面客户端，使用独立浏览器模式执行填表存草稿',
  );
  const res = await executePublishToDraft({
    taskId,
    shop,
    product,
    template,
    attributeTemplate,
    config,
    headless,
    callbacks,
  });
  return { ...res, channelUsed: 'browser' };
}
