import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { createIsolatedDb, Repository } from '../src/server/db/database.js';
import {
  buildSkuMatrix,
  renderProductTitle,
} from '../src/server/services/skuGenerator.js';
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
});
