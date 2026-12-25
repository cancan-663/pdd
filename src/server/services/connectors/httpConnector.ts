import type {
  CustomHttpConnector,
  CustomHttpConnectorRole,
} from '../../../shared/types.js';
import type { Repository } from '../../db/database.js';
import { redactTextSecrets } from '../secretStore.js';

export interface HttpConnectorResult {
  ok: boolean;
  statusCode: number | null;
  durationMs: number;
  rawData: unknown;
  mappedData: Record<string, unknown>;
  errorMessage?: string;
}

export function getValueByPath(obj: unknown, dotPath: string): unknown {
  if (!dotPath.trim() || obj === null || obj === undefined) return undefined;
  const parts = dotPath
    .replace(/^\$\./, '')
    .split('.')
    .filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(part);
      cur = Number.isInteger(idx) ? cur[idx] : undefined;
    } else if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

export function renderTemplateString(
  template: string,
  context: Record<string, unknown>,
): string {
  if (!template) return '';
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, keyExpr) => {
    const val = getValueByPath(context, String(keyExpr).trim());
    if (val === undefined || val === null) return '';
    if (typeof val === 'string') return val;
    return JSON.stringify(val);
  });
}

export function applyResponseMapping(
  rawData: unknown,
  mapping: Record<string, string>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [targetKey, sourcePath] of Object.entries(mapping || {})) {
    if (!targetKey.trim() || !sourcePath.trim()) continue;
    const val = getValueByPath(rawData, sourcePath.trim());
    if (val !== undefined) {
      out[targetKey.trim()] = val;
    }
  }
  return out;
}

export async function invokeHttpConnector(params: {
  connector: CustomHttpConnector;
  secret?: string;
  context: Record<string, unknown>;
  repo?: Repository;
}): Promise<HttpConnectorResult> {
  const { connector, secret = '', context, repo } = params;
  const startedAt = Date.now();
  const renderedUrl = renderTemplateString(connector.url, context);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...connector.headers,
  };
  if (connector.authType === 'bearer' && secret) {
    headers.Authorization = `Bearer ${secret}`;
  } else if (connector.authType === 'api_key_header' && secret) {
    headers[connector.authHeaderName || 'X-API-Key'] = secret;
  }

  let bodyStr: string | undefined;
  if (connector.method !== 'GET') {
    if (connector.bodyTemplate.trim()) {
      bodyStr = renderTemplateString(connector.bodyTemplate, context);
    } else {
      bodyStr = JSON.stringify(context);
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Math.max(2000, connector.timeoutMs || 15000),
  );

  let statusCode: number | null = null;
  let responseText = '';

  try {
    const res = await fetch(renderedUrl, {
      method: connector.method,
      headers,
      body: bodyStr,
      signal: controller.signal,
    });
    statusCode = res.status;
    responseText = await res.text();

    let parsed: unknown = responseText;
    try {
      parsed = JSON.parse(responseText);
    } catch {
      // 非 JSON 响应按原文本保留
    }

    const mappedData = applyResponseMapping(parsed, connector.responseMapping);
    const durationMs = Date.now() - startedAt;
    const ok = res.ok;
    const message = ok
      ? `HTTP ${res.status} 成功（${durationMs}ms）`
      : `HTTP ${res.status}: ${responseText.slice(0, 180)}`;

    repo?.updateHttpConnectorStatus(connector.id, ok, message);
    repo?.appendApiCallLog({
      category: 'http_connector',
      targetName: `${connector.name} (${connector.role})`,
      method: connector.method,
      url: redactTextSecrets(renderedUrl, [secret]),
      statusCode,
      ok,
      durationMs,
      requestPreview: redactTextSecrets((bodyStr || '').slice(0, 400), [secret]),
      responsePreview: redactTextSecrets(responseText.slice(0, 400), [secret]),
      errorMessage: ok ? null : message,
    });

    return {
      ok,
      statusCode,
      durationMs,
      rawData: parsed,
      mappedData,
      ...(ok ? {} : { errorMessage: message }),
    };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const msg = redactTextSecrets(
      err instanceof Error ? err.message : String(err),
      [secret],
    );
    repo?.updateHttpConnectorStatus(connector.id, false, msg);
    repo?.appendApiCallLog({
      category: 'http_connector',
      targetName: `${connector.name} (${connector.role})`,
      method: connector.method,
      url: redactTextSecrets(renderedUrl, [secret]),
      statusCode,
      ok: false,
      durationMs,
      requestPreview: redactTextSecrets((bodyStr || '').slice(0, 300), [secret]),
      responsePreview: redactTextSecrets(responseText.slice(0, 300), [secret]),
      errorMessage: msg,
    });
    return {
      ok: false,
      statusCode,
      durationMs,
      rawData: null,
      mappedData: {},
      errorMessage: msg,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function dispatchHttpConnectorsByRole(params: {
  repo: Repository;
  role: CustomHttpConnectorRole;
  context: Record<string, unknown>;
}): Promise<Array<{ connectorId: string; name: string; result: HttpConnectorResult }>> {
  const { repo, role, context } = params;
  const targets = repo
    .listHttpConnectors()
    .filter((c) => c.enabled && c.role === role);
  const results: Array<{
    connectorId: string;
    name: string;
    result: HttpConnectorResult;
  }> = [];

  for (const connector of targets) {
    const secret = repo.getHttpConnectorSecret(connector.id);
    const result = await invokeHttpConnector({
      connector,
      secret,
      context,
      repo,
    });
    results.push({ connectorId: connector.id, name: connector.name, result });
  }
  return results;
}
