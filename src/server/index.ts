import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { getDb, Repository } from './db/database.js';
import {
  CACHE_IMAGES_DIR,
  DATA_DIR,
  PROJECT_ROOT,
  SAMPLE_MATERIALS_DIR,
  SCREENSHOTS_DIR,
  ensureRuntimeDirs,
} from './paths.js';
import {
  applyTemplateToProduct,
  buildSkuMatrix,
  renderProductTitle,
} from './services/skuGenerator.js';
import { processAllProductImages } from './services/imageProcessor.js';
import {
  generateSampleMaterials,
  importProductFolder,
  normalizeLocalPath,
  previewMaterialDirectory,
} from './services/scanner.js';
import {
  getDefaultSelectorConfig,
  loadSelectorConfig,
  saveSelectorConfig,
} from './services/selectorStore.js';
import { browserManager } from './automation/browserManager.js';
import {
  checkShopLoginState,
  probePublishPageDom,
} from './automation/pddAdapter.js';
import { QueueRunner } from './automation/queueRunner.js';
import { createMockPddRouter } from './routes/mockPddPage.js';
import type { ProductItem } from '../shared/types.js';

export function createApp() {
  ensureRuntimeDirs();
  const repo = new Repository(getDb());
  const queueRunner = new QueueRunner(repo);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  // 内置本地演练页
  app.use('/mock-pdd', createMockPddRouter());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // 安全文件预览（仅允许常见图片格式）
  app.get('/api/files', (req, res) => {
    const filePath = String(req.query.path || '');
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: '文件不存在' });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)) {
      res.status(403).json({ error: '仅允许预览图片文件' });
      return;
    }
    res.sendFile(path.resolve(filePath));
  });

  // ==================== 店铺管理 ====================
  app.get('/api/shops', (_req, res) => {
    res.json(repo.listShops());
  });

  app.post('/api/shops', (req, res) => {
    const { name, browserChannel, defaultShippingTemplate, notes } = req.body;
    if (!name || !String(name).trim()) {
      res.status(400).json({ error: '店铺名称不能为空' });
      return;
    }
    const shop = repo.createShop({
      name: String(name),
      browserChannel,
      defaultShippingTemplate,
      notes,
    });
    res.status(201).json(shop);
  });

  app.patch('/api/shops/:id', (req, res) => {
    const updated = repo.updateShop(req.params.id, req.body);
    if (!updated) {
      res.status(404).json({ error: '店铺不存在' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/shops/:id', async (req, res) => {
    await browserManager.closeContext(req.params.id);
    const deleted = repo.deleteShop(req.params.id);
    res.json({ deleted });
  });

  app.post('/api/shops/:id/open-login', async (req, res) => {
    const shop = repo.getShop(req.params.id);
    if (!shop) {
      res.status(404).json({ error: '店铺不存在' });
      return;
    }
    try {
      const cfg = loadSelectorConfig();
      const result = await browserManager.withShopLock(shop.id, () =>
        checkShopLoginState(shop, cfg, { openBrowserIfNeeded: true }),
      );
      const updated = repo.updateShop(shop.id, {
        loginStatus: result.status,
        lastCheckedAt: new Date().toISOString(),
      });
      res.json({ shop: updated, ...result });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/shops/:id/check-login', async (req, res) => {
    const shop = repo.getShop(req.params.id);
    if (!shop) {
      res.status(404).json({ error: '店铺不存在' });
      return;
    }
    try {
      const cfg = loadSelectorConfig();
      const result = await browserManager.withShopLock(shop.id, () =>
        checkShopLoginState(shop, cfg, {
          openBrowserIfNeeded: false,
          headless: true,
        }),
      );
      const updated = repo.updateShop(shop.id, {
        loginStatus: result.status,
        lastCheckedAt: new Date().toISOString(),
      });
      res.json({ shop: updated, ...result });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/shops/:id/probe-dom', async (req, res) => {
    const shop = repo.getShop(req.params.id);
    if (!shop) {
      res.status(404).json({ error: '店铺不存在' });
      return;
    }
    try {
      const cfg = loadSelectorConfig();
      const targetUrl = req.body?.url || cfg.publishUrl;
      const result = await browserManager.withShopLock(shop.id, () =>
        probePublishPageDom(shop, targetUrl),
      );
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // ==================== 机型库管理 ====================
  app.get('/api/models', (_req, res) => {
    res.json(repo.listDeviceModels());
  });

  app.post('/api/models', (req, res) => {
    const saved = repo.upsertDeviceModel(req.body);
    res.json(saved);
  });

  app.delete('/api/models/:id', (req, res) => {
    res.json({ deleted: repo.deleteDeviceModel(req.params.id) });
  });

  // ==================== 手机壳模板管理 ====================
  app.get('/api/templates', (_req, res) => {
    res.json(repo.listTemplates());
  });

  app.post('/api/templates', (req, res) => {
    const saved = repo.saveTemplate(req.body);
    res.json(saved);
  });

  app.delete('/api/templates/:id', (req, res) => {
    res.json({ deleted: repo.deleteTemplate(req.params.id) });
  });

  // ==================== 素材扫描与批量导入 ====================
  app.get('/api/import/default-sample-path', (_req, res) => {
    res.json({ path: SAMPLE_MATERIALS_DIR });
  });

  app.post('/api/import/create-sample', async (req, res) => {
    try {
      const rawDir = req.body?.rootDir ? normalizeLocalPath(String(req.body.rootDir)) : '';
      const targetDir = rawDir || SAMPLE_MATERIALS_DIR;
      const createdDir = await generateSampleMaterials(targetDir);
      res.json({ rootDir: createdDir });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/import/scan', (req, res) => {
    try {
      const rootDir = normalizeLocalPath(String(req.body?.rootDir || ''));
      if (!rootDir) {
        res.status(400).json({ error: '请输入要扫描的本地文件夹路径' });
        return;
      }
      const existingDirs = new Set(
        repo.listProducts().map((p) => path.resolve(p.sourceDir)),
      );
      const items = previewMaterialDirectory(rootDir, existingDirs).map((it) => ({
        ...it,
        alreadyImported: existingDirs.has(path.resolve(it.folderPath)),
      }));
      res.json({ rootDir, items });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/import/commit', async (req, res) => {
    try {
      const { folderPaths, rootDir, templateId, targetShopId } = req.body as {
        folderPaths: string[];
        rootDir?: string;
        templateId: string;
        targetShopId: string | null;
      };
      const cleanRootDir = rootDir ? normalizeLocalPath(rootDir) : undefined;

      const template = repo.getTemplate(templateId);
      if (!template) {
        res.status(400).json({ error: '请选择有效的手机壳类目模板' });
        return;
      }
      const allModels = repo.listDeviceModels();
      const imported: ProductItem[] = [];

      for (const folderPath of folderPaths || []) {
        const product = await importProductFolder({
          folderPath,
          rootDir: cleanRootDir,
          template,
          allModels,
          targetShopId,
        });
        repo.saveProduct(product);
        imported.push(product);
      }

      res.json({ imported });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // ==================== 待上架商品看板 ====================
  app.get('/api/products', (_req, res) => {
    res.json(repo.listProducts());
  });

  app.get('/api/products/:id', (req, res) => {
    const item = repo.getProduct(req.params.id);
    if (!item) {
      res.status(404).json({ error: '商品不存在' });
      return;
    }
    res.json(item);
  });

  app.patch('/api/products/:id', (req, res) => {
    const existing = repo.getProduct(req.params.id);
    if (!existing) {
      res.status(404).json({ error: '商品不存在' });
      return;
    }

    const patch = req.body as Partial<ProductItem>;
    const updated: ProductItem = {
      ...existing,
      ...patch,
      id: existing.id,
      updatedAt: new Date().toISOString(),
    };

    // 如果处于草稿前整理状态且已有主图与启用 SKU，自动判定就绪态
    if (
      updated.status === 'draft_pending' &&
      updated.mainImages.length > 0 &&
      updated.skus.some((s) => s.enabled) &&
      updated.imageCheckSummary.errors === 0
    ) {
      updated.status = 'ready';
    }

    res.json(repo.saveProduct(updated));
  });

  app.post('/api/products/:id/apply-template', (req, res) => {
    const existing = repo.getProduct(req.params.id);
    if (!existing) {
      res.status(404).json({ error: '商品不存在' });
      return;
    }
    const { templateId, preserveCustomTitle, baseGroupPrice } = req.body as {
      templateId: string;
      preserveCustomTitle?: boolean;
      baseGroupPrice?: number | null;
    };
    const template = repo.getTemplate(templateId);
    if (!template) {
      res.status(400).json({ error: '模板不存在' });
      return;
    }
    const nextProduct = applyTemplateToProduct({
      product: {
        ...existing,
        baseGroupPrice:
          baseGroupPrice !== undefined ? baseGroupPrice : existing.baseGroupPrice,
      },
      template,
      allModels: repo.listDeviceModels(),
      preserveCustomTitle,
    });
    res.json(repo.saveProduct(nextProduct));
  });

  app.post('/api/products/:id/reprocess-images', async (req, res) => {
    const existing = repo.getProduct(req.params.id);
    if (!existing) {
      res.status(404).json({ error: '商品不存在' });
      return;
    }

    const skuAssets = existing.variants
      .map((v) => ({
        variantId: v.id,
        asset: {
          id: v.imageId || crypto.randomUUID(),
          role: 'sku' as const,
          originalPath: v.imagePath || '',
          processedPath: v.imagePath,
          fileName: path.basename(v.imagePath || `${v.name}.jpg`),
          label: v.name,
          width: 0,
          height: 0,
          sizeBytes: 0,
          processedWidth: null,
          processedHeight: null,
          processedSizeBytes: null,
          complianceStatus: 'unchecked' as const,
          complianceNote: '',
        },
      }))
      .filter((x) => x.asset.originalPath);

    const processed = await processAllProductImages({
      productId: existing.id,
      mainImages: existing.mainImages,
      detailImages: existing.detailImages,
      skuImages: skuAssets.map((s) => s.asset),
    });

    const skuMap = new Map(processed.skuImages.map((img) => [img.id, img]));
    const updatedVariants = existing.variants.map((v) => {
      const matched = v.imageId ? skuMap.get(v.imageId) : undefined;
      return matched
        ? { ...v, imagePath: matched.processedPath || matched.originalPath }
        : v;
    });

    const template = existing.templateId
      ? repo.getTemplate(existing.templateId)
      : null;
    const rebuiltSkus = template
      ? buildSkuMatrix({
          styleCode: existing.styleCode,
          template,
          allModels: repo.listDeviceModels(),
          variants: updatedVariants,
          baseGroupPriceOverride: existing.baseGroupPrice,
          existingSkus: existing.skus,
        }).skus
      : existing.skus;

    const updated = repo.saveProduct({
      ...existing,
      mainImages: processed.mainImages,
      detailImages: processed.detailImages,
      variants: updatedVariants,
      skus: rebuiltSkus,
      imageCheckSummary: processed.summary,
      updatedAt: new Date().toISOString(),
    });
    res.json(updated);
  });

  app.post('/api/products/:id/rebuild-title', (req, res) => {
    const existing = repo.getProduct(req.params.id);
    if (!existing || !existing.templateId) {
      res.status(404).json({ error: '商品或关联模板不存在' });
      return;
    }
    const tpl = repo.getTemplate(existing.templateId);
    if (!tpl) {
      res.status(404).json({ error: '模板不存在' });
      return;
    }
    const title = renderProductTitle(tpl, existing.name, existing.styleCode);
    res.json(
      repo.saveProduct({
        ...existing,
        title,
        updatedAt: new Date().toISOString(),
      }),
    );
  });

  app.post('/api/products/batch-delete', (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : [];
    let deletedCount = 0;
    for (const id of ids) {
      if (repo.deleteProduct(id)) {
        deletedCount++;
      }
      const cacheDir = path.join(CACHE_IMAGES_DIR, id);
      if (fs.existsSync(cacheDir)) {
        fs.rmSync(cacheDir, { recursive: true, force: true });
      }
    }
    res.json({ deletedCount });
  });

  app.delete('/api/products/:id', (req, res) => {
    const deleted = repo.deleteProduct(req.params.id);
    const cacheDir = path.join(CACHE_IMAGES_DIR, req.params.id);
    if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true, force: true });
    }
    res.json({ deleted });
  });

  // ==================== 队列与任务管理 ====================
  app.get('/api/queue', (_req, res) => {
    res.json({
      state: queueRunner.getState(),
      tasks: repo.listTasks(150),
    });
  });

  app.post('/api/queue/config', (req, res) => {
    const current = repo.getQueueConfig();
    const next = {
      throttleMinMs: Number(req.body?.throttleMinMs ?? current.throttleMinMs),
      throttleMaxMs: Number(req.body?.throttleMaxMs ?? current.throttleMaxMs),
      defaultHeadless: Boolean(
        req.body?.defaultHeadless ?? current.defaultHeadless,
      ),
    };
    repo.saveQueueConfig(next);
    res.json(queueRunner.getState());
  });

  app.post('/api/queue/enqueue', (req, res) => {
    try {
      const { productIds, shopId, headless } = req.body as {
        productIds: string[];
        shopId: string;
        headless?: boolean;
      };
      if (!Array.isArray(productIds) || productIds.length === 0) {
        res.status(400).json({ error: '请至少选择一个商品' });
        return;
      }
      const tasks = queueRunner.enqueueProducts({ productIds, shopId, headless });
      res.json({ tasks });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/queue/shops/:shopId/pause', (req, res) => {
    queueRunner.pauseShopQueue(req.params.shopId);
    res.json(queueRunner.getState());
  });

  app.post('/api/queue/shops/:shopId/resume', (req, res) => {
    queueRunner.resumeShopQueue(req.params.shopId);
    res.json(queueRunner.getState());
  });

  app.post('/api/queue/tasks/:taskId/retry', (req, res) => {
    try {
      const task = queueRunner.retryTask(req.params.taskId);
      res.json(task);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/queue/tasks/:taskId/cancel', (req, res) => {
    const task = queueRunner.cancelTask(req.params.taskId);
    res.json(task);
  });

  // ==================== 选择器校准配置 ====================
  app.get('/api/selectors', (_req, res) => {
    res.json(loadSelectorConfig());
  });

  app.put('/api/selectors', (req, res) => {
    const saved = saveSelectorConfig(req.body);
    res.json(saved);
  });

  app.post('/api/selectors/reset', (_req, res) => {
    const saved = saveSelectorConfig(getDefaultSelectorConfig());
    res.json(saved);
  });

  app.post('/api/selectors/mode', (req, res) => {
    const mode = req.body?.mode as 'pdd' | 'mock';
    const port = Number(req.body?.port || 3456);
    const current = loadSelectorConfig();
    const next =
      mode === 'mock'
        ? {
            ...current,
            publishUrl: `http://localhost:${port}/mock-pdd/goods_add`,
            loginUrl: `http://localhost:${port}/mock-pdd/goods_list`,
            goodsListUrl: `http://localhost:${port}/mock-pdd/goods_list`,
          }
        : {
            ...current,
            publishUrl: 'https://mms.pinduoduo.com/goods/goods_add',
            loginUrl: 'https://mms.pinduoduo.com/login/',
            goodsListUrl: 'https://mms.pinduoduo.com/goods/goods_list',
          };
    res.json(saveSelectorConfig(next));
  });

  // 静态生产前端托管（build 后可直接单端口访问）
  const distClient = path.join(PROJECT_ROOT, 'dist', 'client');
  if (fs.existsSync(distClient)) {
    app.use(express.static(distClient));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/mock-pdd/')) {
        next();
        return;
      }
      res.sendFile(path.join(distClient, 'index.html'));
    });
  }

  return { app, repo, queueRunner };
}

const currentFilePath = fileURLToPath(import.meta.url);
const isEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(currentFilePath).toLowerCase();

if (isEntry) {
  const port = Number(process.env.PORT || 3456);
  const { app } = createApp();
  app.listen(port, () => {
    console.log(`[PDD-Lister] 后端服务已启动: http://localhost:${port}`);
    console.log(`[PDD-Lister] 数据目录: ${DATA_DIR} (截图: ${SCREENSHOTS_DIR})`);
  });
}
