import http from 'node:http';
import { describe, expect, it } from 'vitest';
import express from 'express';
import { createIsolatedDb, Repository } from '../src/server/db/database.js';
import {
  expandShorthandModelText,
  matchModelsAgainstCatalog,
} from '../src/server/services/modelMatcher.js';
import { recognizePhoneCase } from '../src/server/services/caseRecognizer.js';
import {
  enforcePddTitleCompliance,
  generatePddTitles,
} from '../src/server/services/titleGenerator.js';
import { createQuickProduct } from '../src/server/services/quickIntake.js';
import {
  decryptSecret,
  encryptSecret,
  maskSecret,
} from '../src/server/services/secretStore.js';
import {
  applyResponseMapping,
  invokeHttpConnector,
  renderTemplateString,
} from '../src/server/services/connectors/httpConnector.js';
import { signPddOpenRequest } from '../src/server/services/connectors/erpConnectors.js';
import { createExternalApiRouter } from '../src/server/routes/externalApi.js';
import { createApiHubRouter } from '../src/server/routes/apiHubRoutes.js';
import { QueueRunner } from '../src/server/automation/queueRunner.js';
import { calcPddTitleUnitsServer } from '../src/server/services/skuGenerator.js';

describe('V2 手机壳桌面外挂核心引擎与外接 API 测试', () => {
  it('预置全主流手机壳品牌别名库，并支持缩写/范围展开与未收录新机型标黄识别', () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const catalog = repo.listDeviceModels();

    // 应覆盖主流品牌（苹果/华为/小米/红米/OPPO/vivo/iQOO/荣耀/三星/一加）
    const brands = new Set(catalog.map((m) => m.brand));
    expect(brands.has('苹果')).toBe(true);
    expect(brands.has('华为')).toBe(true);
    expect(brands.has('红米')).toBe(true);
    expect(brands.has('OPPO')).toBe(true);
    expect(brands.has('vivo')).toBe(true);
    expect(brands.has('荣耀')).toBe(true);
    expect(brands.has('三星')).toBe(true);

    const expanded = expandShorthandModelText(
      '适用苹果16/15/14ProMax、华为Mate70/60Pro、红米K80、iPhone 18 Pro Max',
    );
    expect(expanded.length).toBeGreaterThanOrEqual(5);

    const { matchedModels, unregisteredModels } = matchModelsAgainstCatalog({
      catalog,
      candidates: [
        { rawText: '16pm', source: 'text' },
        { rawText: '华为Mate70Pro', source: 'text' },
        { rawText: '红米k80', source: 'text' },
        { rawText: 'iPhone 18 Pro Max', source: 'vision' },
      ],
    });

    expect(matchedModels.some((m) => m.code === 'IP16PM')).toBe(true);
    expect(matchedModels.some((m) => m.code === 'HWM70P')).toBe(true);
    expect(matchedModels.some((m) => m.code === 'RMK80')).toBe(true);
    expect(unregisteredModels.length).toBe(1);
    expect(unregisteredModels[0].isUnregistered).toBe(true);
    expect(unregisteredModels[0].modelName).toContain('18 Pro Max');
    db.close();
  });

  it('AI + 规则双保险写标题：强制 60 字符卡控、品牌「适用」防侵权与违禁词替换，无 API 时优雅降级', async () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const rules = repo.getTitleRules();

    // 违禁词 + 缺适用前缀 + 超长标题强校验
    const checked = enforcePddTitleCompliance(
      '苹果16ProMax全网最低第一好用的100%摔不坏官方正品超强磁吸液态硅胶全包镜头防摔新款保护套手机壳',
      rules,
    );
    expect(checked.title.startsWith('适用')).toBe(true);
    expect(checked.title).not.toContain('全网最低');
    expect(checked.title).not.toContain('官方正品');
    expect(checked.title).not.toContain('100%');
    expect(checked.units).toBeLessThanOrEqual(60);
    expect(calcPddTitleUnitsServer(checked.title)).toBeLessThanOrEqual(60);
    expect(checked.complianceFixes.length).toBeGreaterThan(0);

    // 复合识别（无 AI Key 自动降级）+ 生成 3 条候选合规标题
    const rec = await recognizePhoneCase({
      repo,
      input: {
        folderName: 'KC888_奶油小熊磁吸气囊壳',
        text: '适用苹果16pm/15pm 液态硅胶 磁吸无线充 全包镜头 防摔',
      },
    });
    expect(rec.detectedBrand).toBe('苹果');
    expect(rec.matchedModels.some((m) => m.code === 'IP16PM')).toBe(true);
    expect(rec.features).toContain('磁吸无线充');

    const titleRes = await generatePddTitles({
      repo,
      input: { recognition: rec },
    });
    expect(titleRes.usedFallback).toBe(true);
    expect(titleRes.candidates.length).toBe(3);
    for (const c of titleRes.candidates) {
      expect(c.units).toBeLessThanOrEqual(60);
      expect(c.title.startsWith('适用')).toBe(true);
    }
    db.close();
  });

  it('支持快捷建款本地暂存缺图记录（标为待完善），并保留库外新机型临时标黄 SKU', async () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);

    const product = await createQuickProduct({
      repo,
      input: {
        text: '适用苹果16pm 和 iPhone 18 Pro Max 磁吸透明防摔壳',
        allowPartialDraft: true,
      },
    });

    // 无主图允许本地暂存，但未通过提交前检查必须标为 draft_pending（待完善）
    expect(product.status).toBe('draft_pending');
    expect(product.title.length).toBeGreaterThan(8);
    expect(product.skus.length).toBeGreaterThan(0);
    expect(product.skus.some((s) => s.isUnregisteredModel)).toBe(true);
    expect((product.unregisteredModels || []).length).toBe(1);
    db.close();
  });

  it('密钥本地 AES-256 加密脱敏、自定义 HTTP 连接器模板渲染与拼多多开放平台 MD5 签名校验', async () => {
    const rawKey = 'sk-test-1234567890abcdef';
    const enc = encryptSecret(rawKey);
    expect(enc).not.toContain(rawKey);
    expect(decryptSecret(enc)).toBe(rawKey);
    expect(maskSecret(enc)).toBe('sk-t****cdef');

    // 模板与 JSONPath 映射
    const rendered = renderTemplateString('{"q":"{{text}}","tag":"{{meta.tag}}"}', {
      text: 'iPhone16PM',
      meta: { tag: 'case' },
    });
    expect(JSON.parse(rendered)).toEqual({ q: 'iPhone16PM', tag: 'case' });
    const mapped = applyResponseMapping(
      { data: { brand: '华为', models: ['Mate 70 Pro'] } },
      { detectedBrand: 'data.brand', models: 'data.models' },
    );
    expect(mapped).toEqual({ detectedBrand: '华为', models: ['Mate 70 Pro'] });

    // 拼多多开放平台标准 MD5 签名
    const sign1 = signPddOpenRequest(
      { type: 'pdd.time.get', client_id: 'cid123', timestamp: '1700000000' },
      'sec456',
    );
    expect(sign1).toMatch(/^[A-F0-9]{32}$/);

    // 启动本地临时 Mock HTTP 服务验证自定义 HTTP 连接器调用与响应映射
    const mockServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          payload: { brand: '小米', models: ['小米15 Pro'] },
        }),
      );
    });
    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const addr = mockServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const db = createIsolatedDb(':memory:');
      const repo = new Repository(db);
      const conn = repo.saveHttpConnector({
        name: '本地测试识别接口',
        role: 'recognition',
        method: 'POST',
        url: `http://127.0.0.1:${port}/recognize`,
        authType: 'bearer',
        secret: 'secret-token-xyz',
        bodyTemplate: '{"text":"{{text}}"}',
        responseMapping: {
          detectedBrand: 'payload.brand',
          models: 'payload.models',
        },
      });
      const res = await invokeHttpConnector({
        connector: conn,
        secret: repo.getHttpConnectorSecret(conn.id),
        context: { text: '小米壳' },
        repo,
      });
      expect(res.ok).toBe(true);
      expect(res.mappedData.detectedBrand).toBe('小米');
      expect(res.mappedData.models).toEqual(['小米15 Pro']);
      expect(repo.listApiCallLogs(10).length).toBe(1);
      db.close();
    } finally {
      await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    }
  });

  it('对外本地 REST API (/api/v1) 严格校验 Bearer Token 并跑通识图与写标题端点', async () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const queueRunner = new QueueRunner(repo);
    const app = express();
    app.use(express.json());
    app.use('/api/hub', createApiHubRouter(repo));
    app.use('/api/v1', createExternalApiRouter({ repo, queueRunner }));

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;
    const token = repo.getLocalRestApiToken();

    try {
      // 无 Token 返回 401
      const unauth = await fetch(`${base}/api/v1/status`);
      expect(unauth.status).toBe(401);

      // 携带有效 Bearer Token 正常访问
      const authed = await fetch(`${base}/api/v1/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(authed.status).toBe(200);

      // 调用识图接口
      const recRes = await fetch(`${base}/api/v1/recognize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: '适用华为Mate70Pro 素皮磁吸商务手机壳' }),
      });
      expect(recRes.status).toBe(200);
      const recData = (await recRes.json()) as {
        detectedBrand: string;
        matchedModels: Array<{ code: string }>;
      };
      expect(recData.detectedBrand).toBe('华为');
      expect(recData.matchedModels.some((m) => m.code === 'HWM70P')).toBe(true);

      // 一键注册未收录机型接口
      const regRes = await fetch(`${base}/api/hub/models/register-unregistered`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: {
            rawText: '红米 K90 Pro',
            modelId: null,
            brand: '红米',
            series: '红米新机型',
            modelName: '红米 K90 Pro',
            code: 'RMK90P',
            confidence: 0.8,
            isUnregistered: true,
            source: 'text',
          },
        }),
      });
      expect(regRes.status).toBe(200);
      expect(
        repo.listDeviceModels().some((m) => m.code === 'RMK90P'),
      ).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    }
  });
});
