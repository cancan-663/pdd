import express from 'express';
import type { Repository } from '../db/database.js';
import type { QueueRunner } from '../automation/queueRunner.js';
import { recognizePhoneCase } from '../services/caseRecognizer.js';
import { generatePddTitles } from '../services/titleGenerator.js';
import { createQuickProduct } from '../services/quickIntake.js';

/**
 * 插件对外暴露的本地 REST API（/api/v1/*）：
 * 供用户自己的脚本、Excel 宏、RPA 或其他本地工具调用识图、写标题与自动推送草稿箱。
 */
export function createExternalApiRouter(params: {
  repo: Repository;
  queueRunner: QueueRunner;
}): express.Router {
  const { repo, queueRunner } = params;
  const router = express.Router();

  // 鉴权与访问日志中间件
  router.use((req, res, next) => {
    const cfg = repo.getLocalRestApiConfig();
    if (!cfg.enabled) {
      res.status(403).json({
        error: '插件本地 REST API 已关闭，请在「外接 API 中心」中启用',
      });
      return;
    }

    if (cfg.requireToken) {
      const expected = repo.getLocalRestApiToken();
      const authHeader = String(req.headers.authorization || '');
      const headerToken = authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : String(req.headers['x-api-token'] || '').trim();
      if (!expected || headerToken !== expected) {
        res.status(401).json({
          error: '鉴权失败：请在 Authorization: Bearer <token> 或 X-API-Token 中传入有效本地 API Token',
        });
        return;
      }
    }

    const started = Date.now();
    res.on('finish', () => {
      repo.appendApiCallLog({
        category: 'local_api',
        targetName: `本地开放 API ${req.path}`,
        method: req.method,
        url: req.originalUrl,
        statusCode: res.statusCode,
        ok: res.statusCode < 400,
        durationMs: Date.now() - started,
        requestPreview: JSON.stringify(req.body || {}).slice(0, 300),
        responsePreview: `HTTP ${res.statusCode}`,
        errorMessage: res.statusCode >= 400 ? `HTTP ${res.statusCode}` : null,
      });
    });

    next();
  });

  router.get('/status', (_req, res) => {
    res.json({
      ok: true,
      version: 'v1',
      time: new Date().toISOString(),
      queue: queueRunner.getState(),
      shops: repo.listShops().map((s) => ({
        id: s.id,
        name: s.name,
        automationChannel: s.automationChannel,
        workbenchWindowTitle: s.workbenchWindowTitle,
      })),
    });
  });

  router.get('/models', (_req, res) => {
    res.json({ models: repo.listDeviceModels() });
  });

  router.get('/templates', (_req, res) => {
    res.json({ templates: repo.listTemplates() });
  });

  // POST /api/v1/recognize
  router.post('/recognize', async (req, res) => {
    try {
      const { images, text, fileNames, folderName, profileId } = req.body || {};
      const result = await recognizePhoneCase({
        repo,
        input: {
          images: Array.isArray(images) ? images : [],
          text: typeof text === 'string' ? text : '',
          fileNames: Array.isArray(fileNames) ? fileNames : [],
          folderName: typeof folderName === 'string' ? folderName : undefined,
          profileId: typeof profileId === 'string' ? profileId : undefined,
        },
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // POST /api/v1/titles/generate
  router.post('/titles/generate', async (req, res) => {
    try {
      const {
        recognition,
        productName,
        brand,
        modelNames,
        material,
        features,
        styles,
        templateId,
        profileId,
      } = req.body || {};
      const template = templateId ? repo.getTemplate(String(templateId)) : null;
      const result = await generatePddTitles({
        repo,
        input: {
          recognition,
          productName,
          brand,
          modelNames,
          material,
          features,
          styles,
          template,
          profileId,
        },
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // POST /api/v1/products/quick-create
  router.post('/products/quick-create', async (req, res) => {
    try {
      const product = await createQuickProduct({
        repo,
        input: req.body || {},
      });
      res.json({ product });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // POST /api/v1/drafts/push
  router.post('/drafts/push', (req, res) => {
    try {
      const { productId, productIds, shopId, headless } = req.body || {};
      const ids = Array.isArray(productIds)
        ? productIds.map(String)
        : productId
          ? [String(productId)]
          : [];
      if (ids.length === 0) {
        res.status(400).json({ error: '请提供 productId 或 productIds' });
        return;
      }
      const targetShopId =
        shopId ||
        repo.getProduct(ids[0])?.targetShopId ||
        repo.listShops()[0]?.id;
      if (!targetShopId) {
        res.status(400).json({ error: '未找到可用目标店铺，请传 shopId' });
        return;
      }
      const tasks = queueRunner.enqueueProducts({
        productIds: ids,
        shopId: String(targetShopId),
        headless: typeof headless === 'boolean' ? headless : undefined,
      });
      res.json({ tasks });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // GET /api/v1/tasks/:id
  router.get('/tasks/:id', (req, res) => {
    const task = repo.getTask(req.params.id);
    if (!task) {
      res.status(404).json({ error: '任务不存在' });
      return;
    }
    res.json({ task });
  });

  return router;
}
