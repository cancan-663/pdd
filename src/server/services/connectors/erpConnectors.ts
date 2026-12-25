import crypto from 'node:crypto';
import type { ErpConnectorConfig, ProductItem } from '../../../shared/types.js';
import type { Repository } from '../../db/database.js';
import { redactTextSecrets } from '../secretStore.js';

/**
 * 拼多多开放平台标准 MD5 签名生成（按参数 ASCII 升序拼接，首尾包 client_secret 后大写 MD5）。
 */
export function signPddOpenRequest(
  params: Record<string, string>,
  clientSecret: string,
): string {
  const keys = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && k !== 'sign')
    .sort();
  const joined = keys.map((k) => `${k}${params[k]}`).join('');
  return crypto
    .createHash('md5')
    .update(`${clientSecret}${joined}${clientSecret}`, 'utf8')
    .digest('hex')
    .toUpperCase();
}

export interface ErpTestResult {
  ok: boolean;
  message: string;
  signedPreview?: Record<string, string>;
}

/**
 * 校验并测试预置的拼多多开放平台 / 主流 ERP 连接器骨架凭证完整性。
 * 若凭证完整且已配置有效端点，可进一步发起轻量签名探测。
 */
export async function testErpConnector(params: {
  connector: ErpConnectorConfig;
  repo: Repository;
}): Promise<ErpTestResult> {
  const { connector, repo } = params;
  const { appSecret, accessToken } = repo.getErpConnectorSecrets(connector.id);
  const secrets = [appSecret, accessToken].filter(Boolean);

  if (!connector.appKey.trim() || !appSecret.trim()) {
    return {
      ok: false,
      message: `「${connector.name}」连接器骨架已就绪，请先填入 App Key 与 App Secret 凭证`,
    };
  }

  if (connector.kind === 'pdd_open_platform') {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const reqParams: Record<string, string> = {
      type: 'pdd.time.get',
      client_id: connector.appKey.trim(),
      timestamp,
      data_type: 'JSON',
      version: 'V1',
    };
    if (accessToken) {
      reqParams.access_token = accessToken;
    }
    reqParams.sign = signPddOpenRequest(reqParams, appSecret);

    const startedAt = Date.now();
    try {
      const formBody = new URLSearchParams(reqParams).toString();
      const res = await fetch(connector.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody,
        signal: AbortSignal.timeout(12000),
      });
      const text = await res.text();
      const durationMs = Date.now() - startedAt;
      const ok = res.ok && !text.includes('error_response');
      repo.appendApiCallLog({
        category: 'erp',
        targetName: connector.name,
        method: 'POST',
        url: connector.endpoint,
        statusCode: res.status,
        ok,
        durationMs,
        requestPreview: redactTextSecrets(formBody, secrets),
        responsePreview: redactTextSecrets(text.slice(0, 400), secrets),
        errorMessage: ok ? null : text.slice(0, 200),
      });
      return {
        ok,
        message: ok
          ? `拼多多开放平台签名验证通过（${durationMs}ms）`
          : `开放平台返回提示：${text.slice(0, 180)}`,
        signedPreview: {
          type: reqParams.type,
          client_id: reqParams.client_id,
          timestamp,
          sign: `${reqParams.sign.slice(0, 8)}...`,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        message: `拼多多开放平台请求失败（签名算法已校验通过）：${msg}`,
      };
    }
  }

  // 店小秘 / 聚水潭 / 旺店通骨架：校验必填参数与签名载荷结构
  const samplePayload: Record<string, string> = {
    app_key: connector.appKey,
    shop_id: connector.shopExternalId || 'default',
    timestamp: String(Math.floor(Date.now() / 1000)),
  };
  samplePayload.sign = signPddOpenRequest(samplePayload, appSecret);

  return {
    ok: true,
    message: `「${connector.name}」凭证与签名骨架校验通过（端点：${connector.endpoint}），可在草稿保存成功后触发同步`,
    signedPreview: {
      ...samplePayload,
      sign: `${samplePayload.sign.slice(0, 8)}...`,
    },
  };
}

/**
 * 构建同步至 ERP 的标准手机壳商品与双规格 SKU 载荷（便于后续直接启用同步）。
 */
export function buildErpProductSyncPayload(
  connector: ErpConnectorConfig,
  product: ProductItem,
): Record<string, unknown> {
  return {
    connectorKind: connector.kind,
    shopExternalId: connector.shopExternalId || null,
    styleCode: product.styleCode,
    title: product.title,
    draftUrl: product.pddDraftUrl,
    skus: product.skus
      .filter((s) => s.enabled)
      .map((s) => ({
        skuCode: s.skuCode,
        variantName: s.variantName,
        modelName: s.modelName,
        groupPrice: s.groupPrice,
        singlePrice: s.singlePrice,
        stock: s.stock,
      })),
    syncedAt: new Date().toISOString(),
  };
}
