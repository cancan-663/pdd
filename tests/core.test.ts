import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { createIsolatedDb, Repository } from '../src/server/db/database.js';
import {
  applyTemplateToProduct,
  buildSkuMatrix,
  calcPddTitleUnitsServer,
  renderProductTitle,
} from '../src/server/services/skuGenerator.js';
import {
  calcPddTitleUnits,
  compactPddTitle,
} from '../src/client/utils/format.js';
import { checkProductPreflight } from '../src/client/utils/preflight.js';
import {
  generateSampleMaterials,
  importProductFolder,
  normalizeLocalPath,
  previewMaterialDirectory,
} from '../src/server/services/scanner.js';
import { ensureRuntimeDirs } from '../src/server/paths.js';

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('核心数据库、模板 SKU 与素材导入引擎', () => {
  it('初始化数据库并预置苹果/华为手机壳模板与机型库', () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const models = repo.listDeviceModels();
    const templates = repo.listTemplates();
    const shops = repo.listShops();

    expect(models.length).toBeGreaterThanOrEqual(20);
    expect(templates.length).toBe(2);
    expect(shops.length).toBe(1);
    db.close();
  });

  it('按双规格（款式 × 机型）正确生成笛卡尔积 SKU、分机型/分款式加价及商家编码', () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const models = repo.listDeviceModels();
    const tpl = repo.getTemplate('tpl-apple-silicone')!;

    const { variants, skus } = buildSkuMatrix({
      styleCode: 'KC101',
      template: tpl,
      allModels: models,
      variants: [
        {
          id: 'v1',
          name: '奶油白小熊',
          code: 'WHTBEAR',
          imageId: null,
          imagePath: null,
          priceDelta: 0,
          enabled: true,
        },
        {
          id: 'v2',
          name: '磁吸透明小熊',
          code: 'CLR',
          imageId: null,
          imagePath: null,
          priceDelta: 0,
          enabled: true,
        },
      ],
    });

    // 14 个苹果机型 × 2 个款式 = 28 条 SKU
    expect(variants.length).toBe(2);
    expect(skus.length).toBe(tpl.modelSelections.length * 2);

    // 验证 "磁吸" 关键词自动加价 +5 且带 MAG 后缀，且 Pro Max (+2) 叠加正确
    const magIp16pm = skus.find(
      (s) => s.variantId === 'v2' && s.modelCode === 'IP16PM',
    )!;
    expect(magIp16pm).toBeDefined();
    expect(magIp16pm.groupPrice).toBeCloseTo(16.8 + 5 + 2, 2);
    expect(magIp16pm.singlePrice).toBeCloseTo(16.8 + 5 + 2 + 6, 2);
    expect(magIp16pm.skuCode).toBe('KC101-CLRMAG-IP16PM');

    const title = renderProductTitle(tpl, '奶油小熊气囊壳', 'KC101');
    expect(title).toContain('苹果');
    expect(title).toContain('奶油小熊气囊壳');
    db.close();
  });

  it('生成本地素材包并扫描导入：自动匹配 Excel 并对非1:1主图无损补白边至正方形', async () => {
    ensureRuntimeDirs();
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pdd-case-sample-'));
    tempDirs.push(tmpRoot);

    await generateSampleMaterials(tmpRoot);
    const previews = previewMaterialDirectory(tmpRoot, new Set());
    expect(previews.length).toBe(2);

    const bear = previews.find((p) => p.styleCode === 'KC101')!;
    expect(bear.excelMatched).toBe(true);
    expect(bear.excelBasePrice).toBe(15.8);
    expect(bear.mainImageCount).toBe(2);
    expect(bear.skuImageCount).toBe(3);

    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const tpl = repo.getTemplate('tpl-apple-silicone')!;
    const models = repo.listDeviceModels();

    const imported = await importProductFolder({
      folderPath: bear.folderPath,
      rootDir: tmpRoot,
      template: tpl,
      allModels: models,
      targetShopId: repo.listShops()[0].id,
    });

    expect(imported.status).toBe('ready');
    expect(imported.title).toContain('奶油小熊');
    expect(imported.variants.length).toBe(3);
    expect(imported.skus.length).toBe(3 * tpl.modelSelections.length);

    // 验证第二张刻意设计的 900x720 非 1:1 主图被自动补白边修复为 900x900，且原文件保持 900x720 不变
    const secondMain = imported.mainImages[1];
    expect(secondMain.complianceStatus).toBe('auto_fixed');
    expect(secondMain.processedWidth).toBe(900);
    expect(secondMain.processedHeight).toBe(900);
    expect(secondMain.processedPath).not.toBe(secondMain.originalPath);

    const origMeta = await sharp(secondMain.originalPath).metadata();
    expect(origMeta.width).toBe(900);
    expect(origMeta.height).toBe(720);

    // 清理测试缓存图目录
    const cacheDir = path.join(process.cwd(), 'data', 'cache-images', imported.id);
    if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true, force: true });
    }
    db.close();
  });

  it('自动剥离 Windows 复制地址自带的首尾引号', () => {
    expect(normalizeLocalPath('  "D:\\手机壳素材\\12月新款"  ')).toBe(
      'D:\\手机壳素材\\12月新款',
    );
    expect(normalizeLocalPath("'C:\\demo\\cases'")).toBe('C:\\demo\\cases');
  });

  it('默认预置模板生成的示例标题不超过 60 等效字符', () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    for (const tpl of repo.listTemplates()) {
      const title = renderProductTitle(tpl, '奶油小熊气囊壳', 'KC101');
      expect(calcPddTitleUnitsServer(title)).toBeLessThanOrEqual(60);
    }
    db.close();
  });

  it('重算 SKU 时保留停用款式的 SKU、切模板刷新加价、并对重复款式编码自动去重', () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const models = repo.listDeviceModels();
    const tplApple = repo.getTemplate('tpl-apple-silicone')!;
    const tplHuawei = repo.getTemplate('tpl-huawei-business')!;

    const { variants, skus } = buildSkuMatrix({
      styleCode: 'KC200',
      template: tplApple,
      allModels: models,
      variants: [
        { id: 'v1', name: '浅粉碎花', code: '', imageId: null, imagePath: null, priceDelta: 0, enabled: true },
        { id: 'v2', name: '蜜桃碎花', code: '', imageId: null, imagePath: null, priceDelta: 0, enabled: false },
        { id: 'v3', name: '磁吸透明', code: '', imageId: null, imagePath: null, priceDelta: 0, enabled: true },
      ],
    });

    // 重复编码自动去重（PNKFLW -> PNKFLW2）
    expect(variants[0].code).not.toBe(variants[1].code);
    // 停用款式的 SKU 仍保留在数组中，且全部 enabled === false
    const disabledSkus = skus.filter((s) => s.variantId === 'v2');
    expect(disabledSkus.length).toBe(tplApple.modelSelections.length);
    expect(disabledSkus.every((s) => !s.enabled)).toBe(true);
    // 苹果模板磁吸 +5
    expect(variants[2].priceDelta).toBe(5);

    // 切到华为模板（磁吸 +6）且保留自定义标题
    const now = new Date().toISOString();
    const switched = applyTemplateToProduct({
      product: {
        id: 'p-1',
        styleCode: 'KC200',
        name: '碎花壳',
        title: '我的自定义标题',
        templateId: tplApple.id,
        targetShopId: null,
        sourceDir: '',
        status: 'ready',
        mainImages: [],
        detailImages: [],
        variants,
        skus,
        baseGroupPrice: null,
        attributesOverride: {},
        notes: '',
        imageCheckSummary: { total: 0, compliant: 0, fixed: 0, errors: 0, warnings: [] },
        lastTaskId: null,
        lastError: null,
        pddDraftUrl: null,
        createdAt: now,
        updatedAt: now,
      },
      template: tplHuawei,
      allModels: models,
      preserveCustomTitle: true,
    });
    expect(switched.title).toBe('我的自定义标题');
    expect(switched.variants.find((v) => v.id === 'v3')?.priceDelta).toBe(6);
    db.close();
  });

  it('标题精简与上架前合规体检可正确识别超长标题、极限词与价格倒挂', () => {
    const longTitle = '适用苹果16/15/14ProMax液态硅胶高级感奶油小熊气囊壳新款全包防摔手机壳保护套';
    const compacted = compactPddTitle(longTitle, 60);
    expect(calcPddTitleUnits(compacted).units).toBeLessThanOrEqual(60);

    const now = new Date().toISOString();
    const report = checkProductPreflight({
      id: 'p-bad',
      styleCode: 'BAD1',
      name: '测试壳',
      title: '全网最低第一好用的超级防摔手机壳100%摔不坏超长测试标题凑字数继续凑字数',
      templateId: null,
      targetShopId: null,
      sourceDir: '',
      status: 'ready',
      mainImages: [],
      detailImages: [],
      variants: [],
      skus: [
        {
          id: 's1',
          variantId: 'v1',
          variantName: '白',
          modelId: 'm1',
          modelName: 'iPhone 16',
          modelCode: 'IP16',
          skuCode: 'DUP-1',
          groupPrice: 20,
          singlePrice: 18,
          stock: 10,
          imagePath: null,
          enabled: true,
        },
        {
          id: 's2',
          variantId: 'v2',
          variantName: '黑',
          modelId: 'm1',
          modelName: 'iPhone 16',
          modelCode: 'IP16',
          skuCode: 'DUP-1',
          groupPrice: 1,
          singlePrice: 5,
          stock: 10,
          imagePath: null,
          enabled: true,
        },
      ],
      baseGroupPrice: null,
      attributesOverride: {},
      notes: '',
      imageCheckSummary: { total: 0, compliant: 0, fixed: 0, errors: 0, warnings: [] },
      lastTaskId: null,
      lastError: null,
      pddDraftUrl: null,
      createdAt: now,
      updatedAt: now,
    });

    expect(report.titleOver).toBe(true);
    expect(report.bannedWords.length).toBeGreaterThan(0);
    expect(report.invertedPriceSkuIds.has('s1')).toBe(true);
    expect(report.duplicateSkuCodes).toContain('DUP-1');
    expect(report.lowPrices).toBe(1);
    expect(report.errors.some((e) => e.includes('主图'))).toBe(true);
  });

  it('删除店铺时自动清空关联商品的 targetShopId', () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const shop = repo.createShop({ name: '临时测试店' });
    const now = new Date().toISOString();
    repo.saveProduct({
      id: 'p-shop',
      styleCode: 'S1',
      name: '测试',
      title: '测试标题',
      templateId: null,
      targetShopId: shop.id,
      sourceDir: '',
      status: 'draft_pending',
      mainImages: [],
      detailImages: [],
      variants: [],
      skus: [],
      baseGroupPrice: null,
      attributesOverride: {},
      notes: '',
      imageCheckSummary: { total: 0, compliant: 0, fixed: 0, errors: 0, warnings: [] },
      lastTaskId: null,
      lastError: null,
      pddDraftUrl: null,
      createdAt: now,
      updatedAt: now,
    });
    repo.deleteShop(shop.id);
    expect(repo.getProduct('p-shop')?.targetShopId).toBeNull();
    db.close();
  });
});
