import path from 'node:path';
import type { Locator, Page } from 'playwright';
import type {
  AttributeTemplate,
  CaseTemplate,
  PddSelectorConfig,
  ProductItem,
  Shop,
} from '../../shared/types.js';
import { SCREENSHOTS_DIR } from '../paths.js';
import { resolveEffectiveAttributesAndLogistics } from '../services/skuGenerator.js';
import { browserManager } from './browserManager.js';

export class AuthOrCaptchaRequiredError extends Error {
  constructor(
    message: string,
    public readonly reason: 'login_expired' | 'captcha_required',
    public readonly currentUrl: string,
  ) {
    super(message);
    this.name = 'AuthOrCaptchaRequiredError';
  }
}

export interface AdapterCallbacks {
  onStep: (step: string, progress: number, message?: string) => void;
  onLog: (level: 'info' | 'warn' | 'error' | 'success', message: string) => void;
}

export interface PublishDraftResult {
  draftUrl: string;
  screenshotPath: string;
  verified: boolean;
  skuComplete: boolean;
  skuFilledCount: number;
  skuTotalCount: number;
  skuWarning?: string | null;
}

export interface DomProbeElement {
  tag: string;
  type: string;
  placeholder: string;
  text: string;
  id: string;
  className: string;
  suggestedSelector: string;
}

async function findFirstLocator(
  page: Page,
  selectors: string[],
  timeoutMs = 2500,
): Promise<{ locator: Locator; matchedSelector: string } | null> {
  for (const sel of selectors) {
    const trimmed = sel.trim();
    if (!trimmed) continue;
    try {
      const loc = page.locator(trimmed).first();
      await loc.waitFor({ state: 'attached', timeout: timeoutMs });
      return { locator: loc, matchedSelector: trimmed };
    } catch {
      // 尝试下一个候选选择器
    }
  }
  return null;
}

async function hasAnyVisible(
  page: Page,
  selectors: string[],
  timeoutMs = 1500,
): Promise<string | null> {
  for (const sel of selectors) {
    const trimmed = sel.trim();
    if (!trimmed) continue;
    try {
      const loc = page.locator(trimmed).first();
      if (await loc.isVisible({ timeout: timeoutMs })) {
        return trimmed;
      }
    } catch {
      // 继续检查
    }
  }
  return null;
}

function getFieldSelectors(config: PddSelectorConfig, key: string): string[] {
  return config.fields.find((f) => f.key === key)?.selectors || [];
}

/**
 * 检查当前店铺是否处于拼多多商家后台登录态。
 */
export async function checkShopLoginState(
  shop: Shop,
  config: PddSelectorConfig,
  options: { openBrowserIfNeeded?: boolean; headless?: boolean } = {},
): Promise<{
  status: Shop['loginStatus'];
  currentUrl: string;
  detail: string;
}> {
  const headless = options.openBrowserIfNeeded ? false : (options.headless ?? true);
  const page = await browserManager.getPrimaryPage(shop, { headless });
  const targetUrl = options.openBrowserIfNeeded ? config.loginUrl : config.goodsListUrl;

  await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1500);

  if (options.openBrowserIfNeeded) {
    await page.bringToFront();
  }

  const currentUrl = page.url();
  const isLoginUrl =
    currentUrl.includes('/login') ||
    currentUrl.includes('passport') ||
    currentUrl.includes('auth');

  const loginMatched = await hasAnyVisible(
    page,
    getFieldSelectors(config, 'login_indicator'),
    2500,
  );

  if (!isLoginUrl && loginMatched) {
    return {
      status: 'logged_in',
      currentUrl,
      detail: `已确认登录状态（命中标志: ${loginMatched}）`,
    };
  }

  return {
    status: 'expired',
    currentUrl,
    detail: options.openBrowserIfNeeded
      ? '已打开商家后台登录窗口，请扫码登录并在看板重新检测状态'
      : '未检测到商家后台登录态或会话已过期',
  };
}

/**
 * 探测目标发布页的可见交互元素，用于快速校准选择器配置。
 */
export async function probePublishPageDom(
  shop: Shop,
  targetUrl: string,
): Promise<{
  url: string;
  title: string;
  elements: DomProbeElement[];
}> {
  const page = await browserManager.getPrimaryPage(shop, { headless: false });
  if (targetUrl && page.url() !== targetUrl) {
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1200);
  }
  await page.bringToFront();

  const elements = await page.evaluate(() => {
    const nodes = Array.from(
      document.querySelectorAll(
        'input, textarea, button, select, [role="combobox"], [contenteditable="true"]',
      ),
    );

    return nodes.slice(0, 120).map((el) => {
      const htmlEl = el as HTMLElement;
      const inputEl = el as HTMLInputElement;
      const tag = el.tagName.toLowerCase();
      const type = inputEl.type || '';
      const placeholder = inputEl.placeholder || '';
      const text = (htmlEl.innerText || htmlEl.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60);
      const id = el.id || '';
      const className =
        typeof el.className === 'string' ? el.className.trim().slice(0, 80) : '';

      let suggestedSelector = tag;
      if (id) {
        suggestedSelector = `#${id}`;
      } else if (inputEl.dataset?.testid) {
        suggestedSelector = `[data-testid="${inputEl.dataset.testid}"]`;
      } else if (tag === 'input' && type === 'file') {
        suggestedSelector = 'input[type="file"]';
      } else if (placeholder) {
        suggestedSelector = `${tag}[placeholder*="${placeholder.slice(0, 16)}"]`;
      } else if (tag === 'button' && text) {
        suggestedSelector = `button:has-text("${text.slice(0, 16)}")`;
      }

      return {
        tag,
        type,
        placeholder,
        text,
        id,
        className,
        suggestedSelector,
      };
    });
  });

  return {
    url: page.url(),
    title: await page.title(),
    elements,
  };
}

/**
 * 执行将单个手机壳商品全量填入发布页并点击“保存草稿”的自动化流程。
 * 同时兼容真实拼多多商家后台发布页与内置本地演练发布页。
 */
export async function executePublishToDraft(params: {
  taskId: string;
  shop: Shop;
  product: ProductItem;
  template: CaseTemplate;
  attributeTemplate?: AttributeTemplate | null;
  config: PddSelectorConfig;
  headless: boolean;
  callbacks: AdapterCallbacks;
}): Promise<PublishDraftResult> {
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
  const page = await browserManager.getPrimaryPage(shop, { headless });
  return fillPublishFormOnPage({
    page,
    taskId,
    shop,
    product,
    template,
    attributeTemplate,
    config,
    skipNavigateIfAlreadyOnPublish: false,
    callbacks,
  });
}

/**
 * 增强型拼多多商品属性自动填入：
 * 1) 优先匹配标准 data-attr-key / aria-label 的 input 或 select；
 * 2) 兼容真实拼多多后台表单行（按可见标签名邻近定位 input / combobox / 下拉选项 / 多选标签）。
 */
async function fillSingleAttributeField(
  page: Page,
  attrName: string,
  attrValue: string,
): Promise<boolean> {
  const safeName = attrName.replace(/"/g, '\\"');
  const direct = page
    .locator(
      `[data-attr-key="${safeName}"], input[aria-label="${safeName}"], select[aria-label="${safeName}"]`,
    )
    .first();

  if ((await direct.count()) > 0) {
    const tag = await direct.evaluate((el) => el.tagName.toLowerCase());
    if (tag === 'select') {
      await direct
        .selectOption({ label: attrValue })
        .catch(() => direct.selectOption(attrValue))
        .catch(() => {});
      return true;
    }
    await direct.fill(attrValue);
    return true;
  }

  // 真实后台表单行：按标签文本邻近查找控件
  const rowContainer = page
    .locator(
      `xpath=//*[self::label or self::span or self::div][normalize-space(text())="${safeName}" or normalize-space(text())="${safeName}:" or normalize-space(text())="${safeName}："]/ancestor::*[.//input or .//select or .//*[@role="combobox"]][1]`,
    )
    .first();

  if ((await rowContainer.count()) === 0) return false;

  const selectEl = rowContainer.locator('select').first();
  if ((await selectEl.count()) > 0) {
    await selectEl
      .selectOption({ label: attrValue })
      .catch(() => selectEl.selectOption(attrValue))
      .catch(() => {});
    return true;
  }

  const comboOrInput = rowContainer
    .locator('[role="combobox"], input:not([type="hidden"]):not([type="file"])')
    .first();
  if ((await comboOrInput.count()) > 0) {
    const readonlyAttr = await comboOrInput.getAttribute('readonly');
    const isCombobox =
      (await comboOrInput.getAttribute('role')) === 'combobox' ||
      readonlyAttr !== null;

    if (!isCombobox) {
      await comboOrInput.fill(attrValue);
      return true;
    }

    // 下拉单选或多选（以 / 分隔）
    const parts = attrValue
      .split(/[/、,，]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    let anyPicked = false;
    for (const part of parts.slice(0, 3)) {
      await comboOrInput.click().catch(() => {});
      await page.waitForTimeout(250);
      const opt = page
        .locator(
          `[role="option"]:has-text("${part}"), li:has-text("${part}"), [class*="dropdown"] *:has-text("${part}")`,
        )
        .first();
      if ((await opt.count()) > 0 && (await opt.isVisible().catch(() => false))) {
        await opt.click().catch(() => {});
        anyPicked = true;
        await page.waitForTimeout(200);
      }
    }
    return anyPicked;
  }

  return false;
}

/**
 * 在已有 Playwright Page（既可以是独立浏览器页，也可以是 CDP 附着到的拼多多商家工作台标签页）
 * 上执行全字段填表并保存草稿。
 */
export async function fillPublishFormOnPage(params: {
  page: Page;
  taskId: string;
  shop: Shop;
  product: ProductItem;
  template: CaseTemplate;
  attributeTemplate?: AttributeTemplate | null;
  config: PddSelectorConfig;
  skipNavigateIfAlreadyOnPublish?: boolean;
  callbacks: AdapterCallbacks;
}): Promise<PublishDraftResult> {
  const {
    page,
    taskId,
    shop,
    product,
    template,
    attributeTemplate = null,
    config,
    skipNavigateIfAlreadyOnPublish = false,
    callbacks,
  } = params;

  const effective = resolveEffectiveAttributesAndLogistics({
    template,
    attributeTemplate,
    aiSuggestedAttributes: product.recognitionResult?.suggestedAttributes,
    productAttributesOverride: product.attributesOverride,
  });

  const captureShot = async (suffix: string): Promise<string> => {
    const fileName = `${taskId}_${suffix}.png`;
    const fullPath = path.join(SCREENSHOTS_DIR, fileName);
    await page.screenshot({ path: fullPath, fullPage: true });
    return fullPath;
  };

  // 1. 打开发布页（若工作台当前已经停留在发布页则可直接原地填表）
  const currentUrl = page.url();
  const alreadyOnPublish =
    skipNavigateIfAlreadyOnPublish &&
    (currentUrl.includes('goods_add') ||
      currentUrl.includes('goods_edit') ||
      currentUrl.includes('publish'));

  if (!alreadyOnPublish) {
    callbacks.onStep('打开发布新商品页面', 10, `正在前往 ${config.publishUrl}`);
    await page.goto(config.publishUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 35000,
    });
    await page.waitForTimeout(1200);
  } else {
    callbacks.onStep('复用工作台当前发布页', 12, `当前页面: ${currentUrl}`);
  }

  // 检测登录跳转或验证码
  await assertNoAuthOrCaptcha(page, config);

  // 2. 类目选择（如果处于类目选择页）
  callbacks.onStep('检测并确认手机壳类目', 20);
  const categoryInput = await findFirstLocator(
    page,
    getFieldSelectors(config, 'category_search_input'),
    2000,
  );
  if (categoryInput) {
    const leafCategory =
      effective.categoryPath[effective.categoryPath.length - 1] || '手机保护套/壳';
    callbacks.onLog('info', `检测到类目搜索框，自动输入类目: ${leafCategory}`);
    await categoryInput.locator.fill(leafCategory);
    await page.waitForTimeout(700);

    // 尝试点击搜索结果下拉中的匹配类目（兼容真实后台下拉列表；演练页无此项则静默跳过）
    const catOption = await findFirstLocator(
      page,
      [
        `[role="option"]:has-text("${leafCategory}")`,
        `[class*="category"] li:has-text("${leafCategory}")`,
        `[class*="suggest"] li:has-text("${leafCategory}")`,
      ],
      1000,
    );
    if (catOption) {
      await catOption.locator.click().catch(() => {});
      await page.waitForTimeout(400);
    }

    const confirmBtn = await findFirstLocator(
      page,
      getFieldSelectors(config, 'category_confirm_btn'),
      2500,
    );
    if (confirmBtn) {
      await confirmBtn.locator.click();
      await page.waitForTimeout(1000);
      await assertNoAuthOrCaptcha(page, config);
    }
  }

  // 3. 填写商品标题
  callbacks.onStep('填写商品标题与基础属性', 32);
  const titleMatch = await findFirstLocator(
    page,
    getFieldSelectors(config, 'title_input'),
    5000,
  );
  if (!titleMatch) {
    const shot = await captureShot('err_title');
    throw new Error(
      `未找到商品标题输入框（请检查选择器配置，已保存现场截图: ${shot}）`,
    );
  }
  await titleMatch.locator.fill('');
  await titleMatch.locator.fill(product.title);
  callbacks.onLog('info', `已填写商品标题 (${product.title.length} 字)`);

  // 填写基础属性（按分层优先级合并，支持输入框/下拉框/真实后台标签邻近定位）
  let filledAttrCount = 0;
  for (const [attrName, attrValue] of Object.entries(effective.attributes)) {
    try {
      const ok = await fillSingleAttributeField(page, attrName, attrValue);
      if (ok) filledAttrCount++;
    } catch {
      // 属性非强制阻塞点，记录告警继续
    }
  }
  if (Object.keys(effective.attributes).length > 0) {
    callbacks.onLog(
      'info',
      `商品属性写入完成（成功匹配 ${filledAttrCount}/${Object.keys(effective.attributes).length} 项）`,
    );
  }

  // 4. 上传轮播主图（使用已合规缓存图）
  const mainPaths = product.mainImages
    .map((m) => m.processedPath || m.originalPath)
    .filter(Boolean);
  if (mainPaths.length > 0) {
    callbacks.onStep(`上传轮播主图 (${mainPaths.length}张)`, 45);
    const mainUpload = await findFirstLocator(
      page,
      getFieldSelectors(config, 'main_image_upload'),
      3500,
    );
    if (!mainUpload) {
      callbacks.onLog('warn', '未定位到主图上传 input[type="file"]，跳过主图自动上传');
    } else {
      await mainUpload.locator.setInputFiles(mainPaths);
      await page.waitForTimeout(800);
      callbacks.onLog('info', `已上传 ${mainPaths.length} 张合规主图`);
    }
  }

  // 5. 生成双规格 SKU（款式 × 适用机型）
  const activeVariants = product.variants.filter((v) => v.enabled);
  const activeSkus = product.skus.filter((s) => s.enabled);
  callbacks.onStep(
    `配置双规格与 SKU (${activeVariants.length}款 × ${activeSkus.length}条SKU)`,
    62,
  );

  // 5a: 针对支持 JSON/结构化注入的校准适配器或真实表单填表
  const isMockPage = await page
    .locator('#mock-pdd-sku-json')
    .count()
    .then((c) => c > 0);

  let skuComplete = false;
  let skuFilledCount = 0;
  const skuTotalCount = activeSkus.length;
  let skuWarning: string | null = null;

  if (isMockPage) {
    // 演练页或自定义桥接模式：直接逐项填充表单并上传 SKU 图
    await page.locator('#mock-pdd-sku-json').fill(
      JSON.stringify({
        variants: activeVariants.map((v) => ({
          name: v.name,
          code: v.code,
          imagePath: v.imagePath,
        })),
        skus: activeSkus,
      }),
    );
    await page.locator('#mock-pdd-apply-sku-btn').click();
    skuComplete = true;
    skuFilledCount = skuTotalCount;
    callbacks.onLog(
      'info',
      `已写入 ${activeVariants.length} 个款式与 ${activeSkus.length} 条双规格 SKU 报价/编码`,
    );
  } else {
    // 真实拼多多发布页双规格填写尝试：
    // 仅触发展开规格区，在未确认逐条写入全部价格和库存前明确标注「规格报价待核对」，绝不误报已完成
    const addSpecBtn = await findFirstLocator(
      page,
      getFieldSelectors(config, 'spec_add_btn'),
      2500,
    );
    if (addSpecBtn) {
      await addSpecBtn.locator.click();
      callbacks.onLog('info', '已触发规格添加区域');
    } else {
      callbacks.onLog(
        'warn',
        '未检测到「添加规格」按钮，请在页面校准配置中补充真实店铺 SKU 区定位规则',
      );
    }
    if (skuTotalCount > 0) {
      skuComplete = false;
      skuFilledCount = 0;
      skuWarning = `已填写基础信息，${skuTotalCount} 条规格报价待核对`;
      callbacks.onLog('warn', skuWarning);
    } else {
      skuComplete = true;
    }
  }

  // 6. 上传详情图
  const detailPaths = product.detailImages
    .map((d) => d.processedPath || d.originalPath)
    .filter(Boolean);
  if (detailPaths.length > 0) {
    callbacks.onStep(`上传详情图 (${detailPaths.length}张)`, 78);
    const detailUpload = await findFirstLocator(
      page,
      getFieldSelectors(config, 'detail_image_upload'),
      3000,
    );
    if (detailUpload) {
      await detailUpload.locator.setInputFiles(detailPaths);
      await page.waitForTimeout(800);
      callbacks.onLog('info', `已上传 ${detailPaths.length} 张合规详情图`);
    } else {
      callbacks.onLog('warn', '未定位到详情图上传 input，跳过详情图上传');
    }
  }

  // 7. 运费模板与发货承诺
  callbacks.onStep('设置运费模板与发货承诺', 88);
  const shippingSelect = await findFirstLocator(
    page,
    getFieldSelectors(config, 'shipping_template_select'),
    2000,
  );
  if (shippingSelect) {
    const tplName =
      shop.defaultShippingTemplate || effective.shippingTemplate || '全国包邮模板';
    try {
      const tagName = await shippingSelect.locator.evaluate((el) =>
        el.tagName.toLowerCase(),
      );
      if (tagName === 'select') {
        await shippingSelect.locator.selectOption({ label: tplName }).catch(() => {});
      } else {
        await shippingSelect.locator.click();
        await page.locator(`text=${tplName}`).first().click().catch(() => {});
      }
      callbacks.onLog('info', `已选择运费模板: ${tplName}`);
    } catch {
      callbacks.onLog('warn', `运费模板「${tplName}」自动选择未命中，保留页面默认`);
    }
  }

  // 8. 保存草稿
  callbacks.onStep('点击保存至拼多多草稿箱', 95);
  await assertNoAuthOrCaptcha(page, config);

  const saveDraftBtn = await findFirstLocator(
    page,
    getFieldSelectors(config, 'save_draft_btn'),
    5000,
  );
  if (!saveDraftBtn) {
    const shot = await captureShot('err_save_btn');
    throw new Error(`未找到「保存草稿」按钮，已保留现场截图: ${shot}`);
  }

  await saveDraftBtn.locator.click();
  await page.waitForTimeout(1500);

  // 检查成功反馈
  const toastMatched = await hasAnyVisible(
    page,
    getFieldSelectors(config, 'draft_saved_toast'),
    4500,
  );
  const shot = await captureShot('saved_ok');

  const verified = Boolean(toastMatched);
  if (verified && skuComplete) {
    callbacks.onLog('success', `成功保存到草稿箱（命中提示: ${toastMatched}）`);
  } else if (verified && !skuComplete) {
    callbacks.onLog(
      'warn',
      `草稿已触发保存，但 ${skuWarning || '多规格价格与库存待核对'}`,
    );
  } else {
    callbacks.onLog(
      'warn',
      '已触发保存草稿操作，但未检测到保存成功提示（可能存在必填项校验，请打开草稿箱核实）',
    );
  }

  callbacks.onStep(
    verified && skuComplete
      ? '已存草稿'
      : !skuComplete
        ? skuWarning || `已填写基础信息，${skuTotalCount} 条规格报价待核对`
        : '已点击保存，等待平台确认（待核实）',
    100,
  );
  return {
    draftUrl: page.url(),
    screenshotPath: shot,
    verified,
    skuComplete,
    skuFilledCount,
    skuTotalCount,
    skuWarning,
  };
}

async function assertNoAuthOrCaptcha(
  page: Page,
  config: PddSelectorConfig,
): Promise<void> {
  const url = page.url();
  if (
    url.includes('/login') ||
    url.includes('passport') ||
    url.includes('/auth')
  ) {
    throw new AuthOrCaptchaRequiredError(
      '拼多多登录态已过期，需要在浏览器中重新扫码登录',
      'login_expired',
      url,
    );
  }

  const captchaMatched = await hasAnyVisible(
    page,
    getFieldSelectors(config, 'captcha_indicator'),
    800,
  );
  if (captchaMatched) {
    throw new AuthOrCaptchaRequiredError(
      `触发安全验证 (${captchaMatched})，已暂停等待人工完成验证`,
      'captcha_required',
      url,
    );
  }
}
