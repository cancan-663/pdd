import express from 'express';
import type { Repository } from '../db/database.js';
import type {
  AiModelProfileInput,
  CustomHttpConnectorInput,
  ErpConnectorInput,
  RecognizedModelMatch,
  TitleRulesConfig,
} from '../../shared/types.js';
import { testAiModelConnectivity } from '../services/connectors/aiGateway.js';
import { invokeHttpConnector } from '../services/connectors/httpConnector.js';
import { testErpConnector } from '../services/connectors/erpConnectors.js';
import { recognizePhoneCase } from '../services/caseRecognizer.js';
import {
  enforcePddTitleCompliance,
  generatePddTitles,
} from '../services/titleGenerator.js';
import { createQuickProduct } from '../services/quickIntake.js';

/**
 * 供桌面端前端与工作台调用的内部 API 路由：
 * - AI 模型配置与测试
 * - 自定义 HTTP / Webhook 连接器配置与测试
 * - 拼多多开放平台 / ERP 连接器骨架管理
 * - 本地对外 REST API 配置与令牌轮换
 * - 手机壳复合识别、AI+规则写标题、库外机型一键入库与快捷建款
 */
export function createApiHubRouter(repo: Repository): express.Router {
  const router = express.Router();

  // ==================== AI 模型配置 ====================
  router.get('/ai-profiles', (_req, res) => {
    res.json(repo.listAiProfiles());
  });

  router.post('/ai-profiles', (req, res) => {
    try {
      const body = req.body as AiModelProfileInput;
      if (!body?.name?.trim() || !body?.baseUrl?.trim() || !body?.model?.trim()) {
        res.status(400).json({ error: '名称、Base URL 和模型 ID 不能为空' });
        return;
      }
      const saved = repo.saveAiProfile(body);
      res.json(saved);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  router.delete('/ai-profiles/:id', (req, res) => {
    res.json({ deleted: repo.deleteAiProfile(req.params.id) });
  });

  router.post('/ai-profiles/:id/test', async (req, res) => {
    const profile = repo.getAiProfile(req.params.id);
    if (!profile) {
      res.status(404).json({ error: '未找到该 AI 模型配置' });
      return;
    }
    const apiKey =
      typeof req.body?.apiKey === 'string' && req.body.apiKey.trim()
        ? req.body.apiKey.trim()
        : repo.getAiProfileSecret(profile.id);

    const result = await testAiModelConnectivity({ profile, apiKey, repo });
    res.json({ ...result, profile: repo.getAiProfile(profile.id) });
  });

  // ==================== 自定义 HTTP / Webhook 连接器 ====================
  router.get('/http-connectors', (_req, res) => {
    res.json(repo.listHttpConnectors());
  });

  router.post('/http-connectors', (req, res) => {
    try {
      const body = req.body as CustomHttpConnectorInput;
      if (!body?.name?.trim() || !body?.url?.trim()) {
        res.status(400).json({ error: '连接器名称与请求 URL 不能为空' });
        return;
      }
      const saved = repo.saveHttpConnector(body);
      res.json(saved);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  router.delete('/http-connectors/:id', (req, res) => {
    res.json({ deleted: repo.deleteHttpConnector(req.params.id) });
  });

  router.post('/http-connectors/:id/test', async (req, res) => {
    const connector = repo.getHttpConnector(req.params.id);
    if (!connector) {
      res.status(404).json({ error: '连接器不存在' });
      return;
    }
    const secret = repo.getHttpConnectorSecret(connector.id);
    const sampleContext = (req.body?.context as Record<string, unknown>) || {
      event: 'connector.test',
      text: '适用苹果16ProMax奶油小熊防摔磁吸手机壳',
      folderName: 'KC101_奶油小熊气囊壳',
      time: new Date().toISOString(),
    };
    const result = await invokeHttpConnector({
      connector,
      secret,
      context: sampleContext,
      repo,
    });
    res.json({
      ...result,
      connector: repo.getHttpConnector(connector.id),
    });
  });

  // ==================== 拼多多开放平台 / ERP 骨架 ====================
  router.get('/erp-connectors', (_req, res) => {
    res.json(repo.listErpConnectors());
  });

  router.post('/erp-connectors', (req, res) => {
    try {
      const body = req.body as ErpConnectorInput;
      if (!body?.kind || !body?.name?.trim() || !body?.endpoint?.trim()) {
        res.status(400).json({ error: 'ERP 类型、名称与端点不能为空' });
        return;
      }
      res.json(repo.saveErpConnector(body));
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  router.post('/erp-connectors/:id/test', async (req, res) => {
    const connector = repo.getErpConnector(req.params.id);
    if (!connector) {
      res.status(404).json({ error: 'ERP 连接器不存在' });
      return;
    }
    const result = await testErpConnector({ connector, repo });
    res.json(result);
  });

  // ==================== 本地对外 REST API 配置 & 调用日志 ====================
  router.get('/local-rest-api', (_req, res) => {
    res.json(repo.getLocalRestApiConfig());
  });

  router.get('/local-rest-api/token', (_req, res) => {
    res.json({ token: repo.getLocalRestApiToken() });
  });

  router.put('/local-rest-api', (req, res) => {
    const result = repo.saveLocalRestApiConfig(req.body || {});
    res.json(result);
  });

  router.get('/logs', (req, res) => {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 80));
    res.json(repo.listApiCallLogs(limit));
  });

  router.delete('/logs', (_req, res) => {
    res.json({ clearedCount: repo.clearApiCallLogs() });
  });

  // ==================== 标题合规规则与词库 ====================
  router.get('/title-rules', (_req, res) => {
    res.json(repo.getTitleRules());
  });

  router.put('/title-rules', (req, res) => {
    const body = req.body as TitleRulesConfig;
    res.json(repo.saveTitleRules(body));
  });

  router.post('/title-check', (req, res) => {
    const title = String(req.body?.title || '');
    const rules = repo.getTitleRules();
    res.json(enforcePddTitleCompliance(title, rules));
  });

  // ==================== 复合识图、自动写标题、快捷建款与新机型入库 ====================
  router.post('/recognize', async (req, res) => {
    try {
      const { images, text, fileNames, folderName, profileId, productId } =
        req.body || {};

      let resolvedImages = Array.isArray(images) ? images : [];
      let resolvedFolder = typeof folderName === 'string' ? folderName : undefined;
      let resolvedText = typeof text === 'string' ? text : '';

      // 若传入已有商品 ID，自动取该商品主图与名称参与识别
      if (productId) {
        const prod = repo.getProduct(String(productId));
        if (prod) {
          if (resolvedImages.length === 0) {
            resolvedImages = [...prod.mainImages, ...prod.detailImages]
              .slice(0, 3)
              .map((img) => ({
                filePath: img.processedPath || img.originalPath,
              }));
          }
          if (!resolvedFolder) {
            resolvedFolder = `${prod.styleCode}_${prod.name}`;
          }
          if (!resolvedText) {
            resolvedText = [prod.title, prod.notes].filter(Boolean).join('\n');
          }
        }
      }

      const recognition = await recognizePhoneCase({
        repo,
        input: {
          images: resolvedImages,
          text: resolvedText,
          fileNames: Array.isArray(fileNames) ? fileNames : [],
          folderName: resolvedFolder,
          profileId: typeof profileId === 'string' ? profileId : undefined,
        },
      });

      // 如果是对已有商品做识别，顺手回写 recognitionResult 与 unregisteredModels
      if (productId) {
        const prod = repo.getProduct(String(productId));
        if (prod) {
          repo.saveProduct({
            ...prod,
            recognitionResult: recognition,
            unregisteredModels: recognition.unregisteredModels,
            attributesOverride: {
              ...recognition.suggestedAttributes,
              ...prod.attributesOverride,
            },
            updatedAt: new Date().toISOString(),
          });
        }
      }

      res.json(recognition);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  router.post('/generate-titles', async (req, res) => {
    try {
      const {
        recognition,
        productId,
        productName,
        brand,
        modelNames,
        material,
        features,
        styles,
        templateId,
        profileId,
      } = req.body || {};

      const prod = productId ? repo.getProduct(String(productId)) : null;
      const tpl =
        (templateId ? repo.getTemplate(String(templateId)) : null) ||
        (prod?.templateId ? repo.getTemplate(prod.templateId) : null);

      const output = await generatePddTitles({
        repo,
        input: {
          recognition: recognition || prod?.recognitionResult || null,
          productName: productName || prod?.name,
          brand,
          modelNames,
          material,
          features,
          styles,
          template: tpl,
          profileId,
        },
      });

      if (prod) {
        repo.saveProduct({
          ...prod,
          titleCandidates: output.candidates,
          updatedAt: new Date().toISOString(),
        });
      }

      res.json(output);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  router.post('/quick-create', async (req, res) => {
    try {
      const product = await createQuickProduct({
        repo,
        input: req.body || {},
      });
      res.json(product);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // 未收录新机型（标黄）一键加入永久标准机型库
  router.post('/models/register-unregistered', (req, res) => {
    try {
      const candidate = req.body?.model as RecognizedModelMatch | undefined;
      if (!candidate || !candidate.modelName?.trim()) {
        res.status(400).json({ error: '缺少新机型名称信息' });
        return;
      }
      const existingModels = repo.listDeviceModels();
      const maxSort = existingModels.reduce(
        (max, m) => Math.max(max, m.sortOrder),
        800,
      );
      const created = repo.upsertDeviceModel({
        brand: candidate.brand || '通用',
        series: candidate.series || `${candidate.brand || '通用'}系列`,
        name: candidate.modelName.trim(),
        code: (candidate.code || 'NEW').toUpperCase(),
        aliases: Array.from(
          new Set(
            [candidate.rawText, candidate.modelName]
              .map((s) => s?.trim())
              .filter((s): s is string => Boolean(s)),
          ),
        ),
        priceDelta: 0,
        sortOrder: maxSort + 10,
        enabled: true,
      });

      // 如传入 productId，同步更新该商品中的 unregisteredModels 列表
      if (req.body?.productId) {
        const prod = repo.getProduct(String(req.body.productId));
        if (prod) {
          const remaining = (prod.unregisteredModels || []).filter(
            (u) => u.modelName !== candidate.modelName,
          );
          const updatedSkus = prod.skus.map((s) =>
            s.modelName === candidate.modelName
              ? {
                  ...s,
                  modelId: created.id,
                  modelCode: created.code,
                  isUnregisteredModel: false,
                }
              : s,
          );
          repo.saveProduct({
            ...prod,
            unregisteredModels: remaining,
            skus: updatedSkus,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      res.json({ model: created });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return router;
}
