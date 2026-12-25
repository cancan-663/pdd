import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { afterAll, describe, expect, it } from 'vitest';
import { createIsolatedDb, Repository } from '../src/server/db/database.js';
import { createQuickProduct } from '../src/server/services/quickIntake.js';
import { QueueRunner } from '../src/server/automation/queueRunner.js';
import { resolveBoundWorkbenchWindow } from '../src/server/automation/workbenchChannel.js';
import { checkProductPreflight } from '../src/shared/preflight.js';
import { explainSkuPrice } from '../src/shared/priceExplain.js';
import {
  generateSampleMaterials,
  getExcelTitleForFolder,
  importProductFolder,
} from '../src/server/services/scanner.js';
import { ensureRuntimeDirs } from '../src/server/paths.js';
import type { ProductItem } from '../src/shared/types.js';

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('产品体验评审 P0/P1 核心修复回归测试', () => {
  it('P0-3: 前后端提交前校验严格一致——31字无主图商品必须标为待完善，不得标为可提交', async () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);

    // 31 个汉字（62 等效字符）+ 无主图
    const overTitle = '适用苹果十六全系列奶油小熊液态硅胶全包镜头防摔磁吸手机壳保护套新款';
    const product = await createQuickProduct({
      repo,
      input: {
        title: overTitle,
        text: '适用苹果16ProMax 液态硅胶防摔壳',
        allowPartialDraft: true,
      },
    });

    const preflight = checkProductPreflight(product);
    expect(preflight.canSubmit).toBe(false);
    expect(preflight.titleOver).toBe(true);
    expect(preflight.errors.some((e) => e.includes('主图'))).toBe(true);
    expect(product.status).toBe('draft_pending');

    db.close();
  });

  it('P0-4 & P0-5: 无保存回执或真实页多规格未逐条写入时，任务与商品均进入 pending_verify（待核实），绝不误报成功', async () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const shop = repo.listShops()[0];
    const tpl = repo.listTemplates()[0];
    const now = new Date().toISOString();

    const makeProduct = (id: string): ProductItem => ({
      id,
      styleCode: id.toUpperCase(),
      name: '测试手机壳',
      title: '适用苹果16ProMax液态硅胶防摔手机壳',
      templateId: tpl.id,
      targetShopId: shop.id,
      sourceDir: '',
      status: 'ready',
      mainImages: [
        {
          id: 'img1',
          role: 'main',
          originalPath: 'test.jpg',
          processedPath: 'test.jpg',
          fileName: 'test.jpg',
          label: '主图',
          width: 800,
          height: 800,
          sizeBytes: 10000,
          processedWidth: 800,
          processedHeight: 800,
          processedSizeBytes: 10000,
          complianceStatus: 'ok',
          complianceNote: 'ok',
        },
      ],
      detailImages: [],
      variants: [
        { id: 'v1', name: '奶白', code: 'WHT', imageId: null, imagePath: null, priceDelta: 0, enabled: true },
      ],
      skus: [
        {
          id: 's1',
          variantId: 'v1',
          variantName: '奶白',
          modelId: 'm-ip16pm',
          modelName: 'iPhone 16 Pro Max',
          modelCode: 'IP16PM',
          skuCode: 'T-WHT-IP16PM',
          groupPrice: 18.8,
          singlePrice: 24.8,
          stock: 100,
          imagePath: null,
          enabled: true,
        },
        {
          id: 's2',
          variantId: 'v1',
          variantName: '奶白',
          modelId: 'm-ip16',
          modelName: 'iPhone 16',
          modelCode: 'IP16',
          skuCode: 'T-WHT-IP16',
          groupPrice: 16.8,
          singlePrice: 22.8,
          stock: 80,
          imagePath: null,
          enabled: true,
        },
      ],
      baseGroupPrice: 16.8,
      attributesOverride: {},
      notes: '',
      imageCheckSummary: { total: 1, compliant: 1, fixed: 0, errors: 0, warnings: [] },
      lastTaskId: null,
      lastError: null,
      pddDraftUrl: null,
      createdAt: now,
      updatedAt: now,
    });

    // 场景 1：未收到保存成功回执
    const p1 = repo.saveProduct(makeProduct('p-unverified'));
    const runnerUnverified = new QueueRunner(repo, async () => ({
      draftUrl: 'https://mms.pinduoduo.com/goods/goods_add',
      screenshotPath: 'shot1.png',
      verified: false,
      skuComplete: true,
      skuFilledCount: 2,
      skuTotalCount: 2,
      channelUsed: 'browser',
    }));
    const [t1] = runnerUnverified.enqueueProducts({
      productIds: [p1.id],
      shopId: shop.id,
      pauseOnLowConfidence: false,
    });
    await new Promise((r) => setTimeout(r, 80));
    expect(repo.getTask(t1.id)?.status).toBe('pending_verify');
    expect(repo.getProduct(p1.id)?.status).toBe('pending_verify');
    expect(repo.getProduct(p1.id)?.lastError).toContain('未收到保存成功提示');

    // 人工核实后才转为已存草稿
    const verifiedProd = runnerUnverified.confirmVerifiedProduct(p1.id);
    expect(verifiedProd.status).toBe('draft_saved');
    expect(repo.getTask(t1.id)?.status).toBe('succeeded');

    // 场景 2：点击保存且有回执，但真实页面 24 条规格未逐条写入完整
    const p2 = repo.saveProduct(makeProduct('p-sku-partial'));
    const runnerPartialSku = new QueueRunner(repo, async () => ({
      draftUrl: 'https://mms.pinduoduo.com/goods/goods_add',
      screenshotPath: 'shot2.png',
      verified: true,
      skuComplete: false,
      skuFilledCount: 0,
      skuTotalCount: 24,
      skuWarning: '已填写基础信息，24 条规格报价待核对',
      channelUsed: 'cdp',
    }));
    const [t2] = runnerPartialSku.enqueueProducts({
      productIds: [p2.id],
      shopId: shop.id,
      pauseOnLowConfidence: false,
    });
    await new Promise((r) => setTimeout(r, 80));
    expect(repo.getTask(t2.id)?.status).toBe('pending_verify');
    expect(repo.getTask(t2.id)?.skuIncomplete).toBe(true);
    expect(repo.getProduct(p2.id)?.status).toBe('pending_verify');
    expect(repo.getProduct(p2.id)?.lastError).toContain('24 条规格报价待核对');

    db.close();
  });

  it('P0-6: 防串店窗口严格校验——绑定 A 店但仅剩 B 店窗口时必须中止并提示重新绑定', () => {
    const shopA = { name: 'A 店', workbenchWindowTitle: '拼多多商家工作台 - A店旗舰' };
    const onlyBWindows = [
      { hwnd: '2002', title: '拼多多商家工作台 - B店数码', inferredShopName: 'B店数码' },
    ];

    const res1 = resolveBoundWorkbenchWindow(shopA, onlyBWindows);
    expect(res1.window).toBeNull();
    expect(res1.error).toContain('找不到「A 店」对应的工作台窗口');

    // 未绑定窗口但检测到多店多窗口时，也不允许盲选第一个窗口
    const unboundShop = { name: '主力店', workbenchWindowTitle: null };
    const twoWindows = [
      { hwnd: '1001', title: '拼多多商家工作台 - 店铺甲', inferredShopName: '店铺甲' },
      { hwnd: '1002', title: '拼多多商家工作台 - 店铺乙', inferredShopName: '店铺乙' },
    ];
    const res2 = resolveBoundWorkbenchWindow(unboundShop, twoWindows);
    expect(res2.window).toBeNull();
    expect(res2.error).toContain('防止串店');

    // 精准命中绑定窗口时正常返回
    const res3 = resolveBoundWorkbenchWindow(shopA, [
      ...onlyBWindows,
      { hwnd: '1001', title: '拼多多商家工作台 - A店旗舰', inferredShopName: 'A店旗舰' },
    ]);
    expect(res3.error).toBeNull();
    expect(res3.window?.hwnd).toBe('1001');
  });

  it('P0-7: 恢复店铺队列绝不跳过待人工复核（paused_review），且单款复核仅放行确认的商品', async () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const shop = repo.listShops()[0];
    const tpl = repo.listTemplates()[0];
    const now = new Date().toISOString();

    const makeLowConfProduct = (id: string): ProductItem => ({
      id,
      styleCode: id.toUpperCase(),
      name: '低置信度测试壳',
      title: '适用苹果16防摔手机壳',
      templateId: tpl.id,
      targetShopId: shop.id,
      sourceDir: '',
      status: 'ready',
      mainImages: [],
      detailImages: [],
      variants: [],
      skus: [],
      baseGroupPrice: 16.8,
      attributesOverride: {},
      notes: '',
      imageCheckSummary: { total: 0, compliant: 0, fixed: 0, errors: 0, warnings: [] },
      lastTaskId: null,
      lastError: null,
      pddDraftUrl: null,
      recognitionResult: {
        detectedBrand: '苹果',
        primaryModel: null,
        matchedModels: [],
        unregisteredModels: [],
        material: '硅胶',
        craft: [],
        style: [],
        colors: [],
        features: [],
        sellingPoints: [],
        suggestedName: '测试壳',
        suggestedAttributes: {},
        cameraCutoutNote: '',
        ocrText: '',
        confidence: 0.45,
        needsReview: true,
        reviewReason: '识别置信度低，需人工复核',
        providerName: 'local',
        usedFallback: true,
        rawSummary: '',
        createdAt: now,
      },
      createdAt: now,
      updatedAt: now,
    });

    const p1 = repo.saveProduct(makeLowConfProduct('low-1'));
    const p2 = repo.saveProduct(makeLowConfProduct('low-2'));

    // 使用暂停中的队列防止后台实际执行
    const runner = new QueueRunner(repo, async () => ({
      draftUrl: 'mock://ok',
      screenshotPath: '',
      verified: true,
      skuComplete: true,
      skuFilledCount: 0,
      skuTotalCount: 0,
      channelUsed: 'mock',
    }));
    runner.pauseShopQueue(shop.id);

    const tasks = runner.enqueueProducts({
      productIds: [p1.id, p2.id],
      shopId: shop.id,
      pauseOnLowConfidence: true,
    });
    expect(tasks[0].status).toBe('paused_review');
    expect(tasks[1].status).toBe('paused_review');

    // 恢复店铺队列（模拟扫码验证后恢复）——两条 paused_review 必须仍保持 paused_review！
    runner.resumeShopQueue(shop.id);
    expect(repo.getTask(tasks[0].id)?.status).toBe('paused_review');
    expect(repo.getTask(tasks[1].id)?.status).toBe('paused_review');
    expect(repo.getProduct(p1.id)?.status).toBe('paused_review');
    expect(repo.getProduct(p2.id)?.status).toBe('paused_review');

    // 暂停队列后仅放行 low-1，low-2 必须保持 paused_review
    runner.pauseShopQueue(shop.id);
    runner.approveReviewProduct(p1.id);
    expect(repo.getTask(tasks[0].id)?.status).toBe('queued');
    expect(repo.getProduct(p1.id)?.status).toBe('queued');
    expect(repo.getTask(tasks[1].id)?.status).toBe('paused_review');
    expect(repo.getProduct(p2.id)?.status).toBe('paused_review');

    db.close();
  });

  it('P1-5: 手动清空已选机型后必须真清空（SKU 为 0），不回退到识别或模板机型', async () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);

    const emptyManual = await createQuickProduct({
      repo,
      input: {
        text: '适用苹果16ProMax 奶油小熊手机壳',
        modelSelectionMode: 'manual',
        selectedModelIds: [],
        unregisteredModels: [],
      },
    });
    expect(emptyManual.skus.length).toBe(0);
    expect(emptyManual.status).toBe('draft_pending');

    const templateMode = await createQuickProduct({
      repo,
      input: {
        text: '适用苹果16ProMax 奶油小熊手机壳',
        modelSelectionMode: 'template',
        selectedModelIds: [],
      },
    });
    expect(templateMode.skus.length).toBeGreaterThan(0);

    db.close();
  });

  it('P1-3: Excel 已填标题检测与智能价格解释明细计算正确', async () => {
    ensureRuntimeDirs();
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pdd-audit-excel-'));
    tempDirs.push(tmpRoot);
    await generateSampleMaterials(tmpRoot);

    const kc101Dir = path.join(tmpRoot, 'KC101_奶油小熊气囊壳');
    const kc102Dir = path.join(tmpRoot, 'KC102_极简钛灰电镀支架壳');
    // KC101 在示例 Excel 里填了标题，KC102 留空
    expect(getExcelTitleForFolder(kc101Dir, tmpRoot)).toContain('奶油小熊');
    expect(getExcelTitleForFolder(kc102Dir, tmpRoot)).toBeNull();

    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const tpl = repo.getTemplate('tpl-apple-silicone')!;
    const models = repo.listDeviceModels();
    const imported = await importProductFolder({
      folderPath: kc101Dir,
      rootDir: tmpRoot,
      template: tpl,
      allModels: models,
      targetShopId: repo.listShops()[0].id,
    });

    const magIp16pm = imported.skus.find(
      (s) => s.variantName.includes('磁吸') && s.modelCode === 'IP16PM',
    )!;
    const explain = explainSkuPrice({
      sku: magIp16pm,
      product: imported,
      template: tpl,
      models,
    });
    expect(explain.finalGroupPrice).toBeCloseTo(15.8 + 5 + 2, 2);
    expect(explain.lines.some((l) => l.label.includes('机型加价') && l.amount === 2)).toBe(true);
    expect(explain.lines.some((l) => l.label.includes('款式加价') && l.amount === 5)).toBe(true);

    // 清理缓存目录
    const cacheDir = path.join(process.cwd(), 'data', 'cache-images', imported.id);
    if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true, force: true });
    }
    db.close();
  });

  it('验证 /api/products/batch-restore 撤销接口与 HTTP 服务连通', async () => {
    const { createApp } = await import('../src/server/index.js');
    const { app, repo } = createApp(0);
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    try {
      const now = new Date().toISOString();
      const orig: ProductItem = {
        id: 'prod-undo-test',
        styleCode: 'UNDO1',
        name: '撤销测试款',
        title: '原标题测试手机壳',
        templateId: repo.listTemplates()[0]?.id || null,
        targetShopId: null,
        sourceDir: '',
        status: 'draft_pending',
        mainImages: [],
        detailImages: [],
        variants: [],
        skus: [],
        baseGroupPrice: 19.9,
        attributesOverride: {},
        notes: '',
        imageCheckSummary: { total: 0, compliant: 0, fixed: 0, errors: 0, warnings: [] },
        lastTaskId: null,
        lastError: null,
        pddDraftUrl: null,
        createdAt: now,
        updatedAt: now,
      };
      repo.saveProduct(orig);
      repo.deleteProduct(orig.id);
      expect(repo.getProduct(orig.id)).toBeNull();

      const res = await fetch(`${base}/api/products/batch-restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [orig] }),
      });
      expect(res.status).toBe(200);
      expect(repo.getProduct(orig.id)?.title).toBe('原标题测试手机壳');

      // 清理临时测试数据
      repo.deleteProduct(orig.id);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
