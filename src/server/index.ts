import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import * as XLSX from 'xlsx';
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
  generateExcelTemplateBuffer,
  generateSampleMaterials,
  importProductFolder,
  normalizeLocalPath,
  previewMaterialDirectory,
  rescanProductFolder,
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
import type {
  CaseTemplate,
  DeviceModel,
  ImageFitMode,
  ProductItem,
} from '../shared/types.js';

function isPathInsideDir(targetPath: string, rootDir: string): boolean {
  if (!rootDir) return false;
  const resolvedTarget = path.resolve(targetPath).toLowerCase();
  const resolvedRoot = path.resolve(rootDir).toLowerCase();
  return (
    resolvedTarget === resolvedRoot ||
    resolvedTarget.startsWith(resolvedRoot + path.sep)
  );
}

function applyPriceEnding(price: number, ending: number): number {
  const base = Math.max(0, Math.floor(price));
  const candidate = Math.round((base + ending) * 100) / 100;
  return candidate > 0 ? candidate : ending;
}

export function createApp(serverPort = Number(process.env.PORT || 3456)) {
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

  // 安全文件预览（仅允许受信任目录内的常见图片格式）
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
    const allowedRoots = [
      DATA_DIR,
      CACHE_IMAGES_DIR,
      SCREENSHOTS_DIR,
      SAMPLE_MATERIALS_DIR,
      ...repo.listProducts().map((p) => p.sourceDir).filter(Boolean),
    ];
    if (!allowedRoots.some((root) => isPathInsideDir(filePath, root))) {
      res.status(403).json({ error: '不允许访问工作目录以外的文件' });
      return;
    }
    res.sendFile(path.resolve(filePath));
  });

  // ==================== 系统桌面辅助 ====================
  app.post('/api/system/pick-folder', (_req, res) => {
    if (process.platform !== 'win32') {
      res.status(501).json({ error: '当前系统暂不支持弹窗选目录，请直接粘贴路径' });
      return;
    }
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '[System.Windows.Forms.Application]::EnableVisualStyles()',
      '$owner = New-Object System.Windows.Forms.Form',
      '$owner.TopMost = $true',
      '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
      '$dlg.Description = "选择手机壳素材根目录"',
      '$dlg.ShowNewFolderButton = $false',
      'if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }',
      '$owner.Dispose()',
    ].join('; ');
    execFile(
      'powershell',
      ['-NoProfile', '-STA', '-Command', psScript],
      { encoding: 'utf8', timeout: 120000 },
      (err, stdout) => {
        if (err) {
          res.status(500).json({ error: '打开文件夹选择窗口失败' });
          return;
        }
        const selected = stdout.trim();
        res.json({ path: selected || null });
      },
    );
  });

  app.post('/api/system/open-folder', (req, res) => {
    const raw = normalizeLocalPath(String(req.body?.path || ''));
    if (!raw || !fs.existsSync(raw)) {
      res.status(404).json({ error: '文件夹不存在' });
      return;
    }
    const target = fs.statSync(raw).isDirectory() ? raw : path.dirname(raw);
    if (process.platform === 'win32') {
      execFile('explorer.exe', [path.resolve(target)]);
    } else if (process.platform === 'darwin') {
      execFile('open', [path.resolve(target)]);
    } else {
      execFile('xdg-open', [path.resolve(target)]);
    }
    res.json({ ok: true });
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

  app.post('/api/shops/:id/open-url', async (req, res) => {
    const shop = repo.getShop(req.params.id);
    if (!shop) {
      res.status(404).json({ error: '店铺不存在' });
      return;
    }
    try {
      const cfg = loadSelectorConfig();
      const targetUrl = String(req.body?.url || cfg.goodsListUrl || cfg.publishUrl);
      await browserManager.withShopLock(shop.id, () =>
        browserManager.bringShopToFront(shop, targetUrl),
      );
      res.json({ ok: true, url: targetUrl });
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

  app.get('/api/import/excel-template', (_req, res) => {
    const buf = generateExcelTemplateBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="pdd-case-import-template.xlsx"',
    );
    res.send(buf);
  });

  app.post('/api/import/commit', async (req, res) => {
    try {
      const {
        folderPaths,
        rootDir,
        templateId,
        targetShopId,
        duplicateMode = 'copy',
        fitMode = 'white',
      } = req.body as {
        folderPaths: string[];
        rootDir?: string;
        templateId: string;
        targetShopId: string | null;
        duplicateMode?: 'skip' | 'overwrite' | 'copy';
        fitMode?: ImageFitMode;
      };
      const cleanRootDir = rootDir ? normalizeLocalPath(rootDir) : undefined;

      const template = repo.getTemplate(templateId);
      if (!template) {
        res.status(400).json({ error: '请选择有效的手机壳类目模板' });
        return;
      }
      const allModels = repo.listDeviceModels();
      const allTemplates = repo.listTemplates();
      const allShops = repo.listShops();
      const existingByDir = new Map(
        repo
          .listProducts()
          .map((p) => [path.resolve(p.sourceDir).toLowerCase(), p]),
      );
      const imported: ProductItem[] = [];
      let skippedCount = 0;

      for (const folderPath of folderPaths || []) {
        const existing = existingByDir.get(path.resolve(folderPath).toLowerCase());
        if (existing && duplicateMode === 'skip') {
          skippedCount++;
          continue;
        }
        const product = await importProductFolder({
          folderPath,
          rootDir: cleanRootDir,
          template,
          allTemplates,
          allShops,
          allModels,
          targetShopId,
          existingProduct: existing && duplicateMode === 'overwrite' ? existing : null,
          fitMode,
        });
        repo.saveProduct(product);
        imported.push(product);
      }

      res.json({ imported, skippedCount });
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
    const { templateId, preserveCustomTitle, baseGroupPrice, resetVariantRules } =
      req.body as {
        templateId: string;
        preserveCustomTitle?: boolean;
        baseGroupPrice?: number | null;
        resetVariantRules?: boolean;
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
      resetVariantRules,
    });
    res.json(repo.saveProduct(nextProduct));
  });

  app.post('/api/products/:id/reprocess-images', async (req, res) => {
    const existing = repo.getProduct(req.params.id);
    if (!existing) {
      res.status(404).json({ error: '商品不存在' });
      return;
    }
    const fitMode = (req.body?.fitMode as ImageFitMode) || 'white';
    const rescanFolder = Boolean(req.body?.rescanFolder);
    const template = existing.templateId
      ? repo.getTemplate(existing.templateId)
      : null;

    if (rescanFolder) {
      try {
        const rescanned = await rescanProductFolder({
          product: existing,
          template,
          allModels: repo.listDeviceModels(),
          fitMode,
        });
        res.json(repo.saveProduct(rescanned));
        return;
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }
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
      fitMode,
    });

    const skuMap = new Map(processed.skuImages.map((img) => [img.id, img]));
    const updatedVariants = existing.variants.map((v) => {
      const matched = v.imageId ? skuMap.get(v.imageId) : undefined;
      return matched
        ? { ...v, imagePath: matched.processedPath || matched.originalPath }
        : v;
    });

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
    if (req.body?.previewOnly) {
      res.json({ ...existing, title });
      return;
    }
    res.json(
      repo.saveProduct({
        ...existing,
        title,
        updatedAt: new Date().toISOString(),
      }),
    );
  });

  app.post('/api/products/:id/clone', (req, res) => {
    const existing = repo.getProduct(req.params.id);
    if (!existing) {
      res.status(404).json({ error: '商品不存在' });
      return;
    }
    const targetShopId =
      req.body?.targetShopId !== undefined
        ? (req.body.targetShopId as string | null)
        : existing.targetShopId;
    const newId = `prod-${crypto.randomUUID().slice(0, 8)}`;
    const oldCacheDir = path.join(CACHE_IMAGES_DIR, existing.id);
    const newCacheDir = path.join(CACHE_IMAGES_DIR, newId);
    if (fs.existsSync(oldCacheDir)) {
      fs.cpSync(oldCacheDir, newCacheDir, { recursive: true });
    }
    const remapPath = (p: string | null) =>
      p && isPathInsideDir(p, oldCacheDir)
        ? path.join(newCacheDir, path.relative(oldCacheDir, p))
        : p;
    const now = new Date().toISOString();
    const cloned: ProductItem = {
      ...structuredClone(existing),
      id: newId,
      styleCode: `${existing.styleCode}-COPY`,
      targetShopId,
      status:
        existing.mainImages.length > 0 && existing.skus.some((s) => s.enabled)
          ? 'ready'
          : 'draft_pending',
      mainImages: existing.mainImages.map((img) => ({
        ...img,
        id: crypto.randomUUID(),
        processedPath: remapPath(img.processedPath),
      })),
      detailImages: existing.detailImages.map((img) => ({
        ...img,
        id: crypto.randomUUID(),
        processedPath: remapPath(img.processedPath),
      })),
      variants: existing.variants.map((v) => ({
        ...v,
        imagePath: remapPath(v.imagePath),
      })),
      skus: existing.skus.map((s) => ({
        ...s,
        id: crypto.randomUUID(),
        imagePath: remapPath(s.imagePath),
      })),
      lastTaskId: null,
      lastError: null,
      pddDraftUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    res.status(201).json(repo.saveProduct(cloned));
  });

  app.post('/api/products/batch-update', (req, res) => {
    const {
      ids = [],
      targetShopId,
      templateId,
      preserveCustomTitle = false,
      priceDelta,
      priceEnding,
    } = req.body as {
      ids: string[];
      targetShopId?: string | null;
      templateId?: string;
      preserveCustomTitle?: boolean;
      priceDelta?: number;
      priceEnding?: number;
    };
    const allModels = repo.listDeviceModels();
    const tpl = templateId ? repo.getTemplate(templateId) : null;
    if (templateId && !tpl) {
      res.status(400).json({ error: '模板不存在' });
      return;
    }
    let updatedCount = 0;
    const now = new Date().toISOString();
    for (const id of ids) {
      let item = repo.getProduct(id);
      if (!item) continue;
      if (targetShopId !== undefined) {
        item = { ...item, targetShopId };
      }
      if (tpl) {
        item = applyTemplateToProduct({
          product: item,
          template: tpl,
          allModels,
          preserveCustomTitle,
        });
      }
      if (
        (priceDelta !== undefined && Number.isFinite(priceDelta)) ||
        (priceEnding !== undefined && Number.isFinite(priceEnding))
      ) {
        item = {
          ...item,
          skus: item.skus.map((s) => {
            if (!s.enabled) return s;
            const diff = Math.max(0, s.singlePrice - s.groupPrice);
            let nextGroup = s.groupPrice;
            if (priceDelta !== undefined && Number.isFinite(priceDelta)) {
              nextGroup = Math.max(0.01, Math.round((nextGroup + priceDelta) * 100) / 100);
            }
            if (priceEnding !== undefined && Number.isFinite(priceEnding)) {
              nextGroup = applyPriceEnding(nextGroup, priceEnding);
            }
            return {
              ...s,
              groupPrice: nextGroup,
              singlePrice: Math.round((nextGroup + diff) * 100) / 100,
            };
          }),
        };
      }
      repo.saveProduct({ ...item, updatedAt: now });
      updatedCount++;
    }
    res.json({ updatedCount });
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

  app.post('/api/queue/retry-failed', (_req, res) => {
    const tasks = queueRunner.retryAllFailedTasks();
    res.json({ tasks });
  });

  app.post('/api/queue/clear-finished', (_req, res) => {
    const clearedCount = queueRunner.clearFinishedTasks();
    res.json({ clearedCount });
  });

  // ==================== 导出与配置备份 ====================
  app.get('/api/export/products-xlsx', (_req, res) => {
    const products = repo.listProducts();
    const shopMap = new Map(repo.listShops().map((s) => [s.id, s.name]));
    const summaryRows = products.map((p) => {
      const active = p.skus.filter((s) => s.enabled);
      const prices = active.map((s) => s.groupPrice);
      return {
        款号: p.styleCode,
        款式名: p.name,
        商品标题: p.title,
        状态: p.status,
        目标店铺: p.targetShopId ? shopMap.get(p.targetShopId) || '' : '',
        启用款式数: p.variants.filter((v) => v.enabled).length,
        启用SKU数: active.length,
        最低拼单价: prices.length ? Math.min(...prices) : '',
        最高拼单价: prices.length ? Math.max(...prices) : '',
        备注: p.notes,
        草稿链接: p.pddDraftUrl || '',
        源目录: p.sourceDir,
      };
    });
    const skuRows: Record<string, unknown>[] = [];
    for (const p of products) {
      for (const s of p.skus) {
        skuRows.push({
          款号: p.styleCode,
          款式名: p.name,
          款式颜色: s.variantName,
          适用机型: s.modelName,
          商家编码: s.skuCode,
          拼单价: s.groupPrice,
          单买价: s.singlePrice,
          库存: s.stock,
          是否启用: s.enabled ? '是' : '否',
        });
      }
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), '商品汇总');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(skuRows), 'SKU报价明细');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="pdd-products-export.xlsx"',
    );
    res.send(buf);
  });

  app.get('/api/backup/config', (_req, res) => {
    res.json({
      exportedAt: new Date().toISOString(),
      version: '1.0',
      templates: repo.listTemplates(),
      models: repo.listDeviceModels(),
    });
  });

  app.post('/api/backup/config', (req, res) => {
    const body = req.body as {
      templates?: CaseTemplate[];
      models?: DeviceModel[];
    };
    let modelCount = 0;
    let templateCount = 0;
    if (Array.isArray(body?.models)) {
      for (const m of body.models) {
        if (m && m.name && m.code) {
          repo.upsertDeviceModel(m);
          modelCount++;
        }
      }
    }
    if (Array.isArray(body?.templates)) {
      for (const t of body.templates) {
        if (t && t.name) {
          repo.saveTemplate(t);
          templateCount++;
        }
      }
    }
    res.json({ modelCount, templateCount });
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
    const port = Number(req.body?.port || serverPort);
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
  const host = process.env.HOST || '127.0.0.1';
  const { app } = createApp(port);
  const server = app.listen(port, host, () => {
    console.log(`[PDD-Lister] 后端服务已启动: http://127.0.0.1:${port} (也可访问 http://localhost:${port})`);
    console.log(`[PDD-Lister] 数据目录: ${DATA_DIR} (截图: ${SCREENSHOTS_DIR})`);
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[PDD-Lister] 端口 ${port} 已被占用，看板服务可能已在运行。`);
      console.error(`[PDD-Lister] 请直接打开浏览器访问: http://127.0.0.1:${port}`);
      process.exit(1);
    }
    console.error('[PDD-Lister] 启动服务失败:', err.message);
    process.exit(1);
  });

  const shutdown = async () => {
    await browserManager.closeAll();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
