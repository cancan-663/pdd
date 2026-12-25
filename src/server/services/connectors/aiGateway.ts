import fs from 'node:fs';
import sharp from 'sharp';
import type { AiModelProfile } from '../../../shared/types.js';
import type { Repository } from '../../db/database.js';
import { redactTextSecrets } from '../secretStore.js';

export interface AiImageInput {
  filePath?: string;
  base64DataUrl?: string;
  mimeType?: string;
}

export interface AiChatRequest {
  profile: AiModelProfile;
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
  images?: AiImageInput[];
  expectJson?: boolean;
  repo?: Repository;
}

export interface AiChatResponse {
  text: string;
  durationMs: number;
  statusCode: number;
  model: string;
  providerName: string;
}

async function prepareImageBase64(
  img: AiImageInput,
): Promise<{ mimeType: string; base64: string } | null> {
  if (img.base64DataUrl) {
    const m = img.base64DataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (m) {
      return { mimeType: m[1], base64: m[2] };
    }
    return {
      mimeType: img.mimeType || 'image/jpeg',
      base64: img.base64DataUrl,
    };
  }
  if (!img.filePath || !fs.existsSync(img.filePath)) return null;

  // 压缩并缩放至最长边 1024px 的 JPEG，兼顾视觉识图精度、速度与 token 成本
  const buf = await sharp(img.filePath)
    .rotate()
    .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 84 })
    .toBuffer();

  return {
    mimeType: 'image/jpeg',
    base64: buf.toString('base64'),
  };
}

/**
 * 统一调用 OpenAI 兼容协议或 Google Gemini 原生协议。
 */
export async function invokeAiModel(req: AiChatRequest): Promise<AiChatResponse> {
  const { profile, apiKey, systemPrompt, userPrompt, expectJson, repo } = req;
  if (!apiKey.trim()) {
    throw new Error(`AI 模型「${profile.name}」尚未配置 API Key`);
  }

  const encodedImages: Array<{ mimeType: string; base64: string }> = [];
  if (profile.supportsVision && req.images && req.images.length > 0) {
    for (const img of req.images.slice(0, 4)) {
      const prepared = await prepareImageBase64(img);
      if (prepared) encodedImages.push(prepared);
    }
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Math.max(5000, profile.timeoutMs || 30000),
  );

  let url = '';
  let statusCode: number | null = null;
  let rawResponseText = '';

  try {
    if (profile.kind === 'gemini') {
      const base = (
        profile.baseUrl || 'https://generativelanguage.googleapis.com/v1beta'
      ).replace(/\/+$/, '');
      const modelId = profile.model.replace(/^models\//, '');
      url = `${base}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const parts: Array<Record<string, unknown>> = [{ text: userPrompt }];
      for (const img of encodedImages) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.base64,
          },
        });
      }

      const payload: Record<string, unknown> = {
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: profile.temperature,
          maxOutputTokens: profile.maxTokens,
          ...(expectJson ? { responseMimeType: 'application/json' } : {}),
        },
      };

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(profile.extraHeaders || {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      statusCode = res.status;
      rawResponseText = await res.text();
      if (!res.ok) {
        throw new Error(
          `Gemini 接口返回 HTTP ${res.status}: ${rawResponseText.slice(0, 260)}`,
        );
      }

      const data = JSON.parse(rawResponseText) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const text =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || '')
          .join('')
          .trim() || '';

      const durationMs = Date.now() - startedAt;
      repo?.appendApiCallLog({
        category: 'ai',
        targetName: profile.name,
        method: 'POST',
        url: redactTextSecrets(url, [apiKey]),
        statusCode,
        ok: true,
        durationMs,
        requestPreview: `model=${profile.model}, images=${encodedImages.length}, prompt=${userPrompt.slice(0, 200)}`,
        responsePreview: text.slice(0, 400),
        errorMessage: null,
      });

      return {
        text,
        durationMs,
        statusCode,
        model: profile.model,
        providerName: profile.name,
      };
    }

    // OpenAI 兼容协议（支持通义千问、豆包/火山方舟、硅基流动、DeepSeek、OpenRouter、中转站等）
    const base = profile.baseUrl.replace(/\/+$/, '');
    url = base.endsWith('/chat/completions')
      ? base
      : `${base}/chat/completions`;

    const userContent: string | Array<Record<string, unknown>> =
      encodedImages.length > 0
        ? [
            { type: 'text', text: userPrompt },
            ...encodedImages.map((img) => ({
              type: 'image_url',
              image_url: {
                url: `data:${img.mimeType};base64,${img.base64}`,
              },
            })),
          ]
        : userPrompt;

    const payload: Record<string, unknown> = {
      model: profile.model,
      temperature: profile.temperature,
      max_tokens: profile.maxTokens,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...(profile.extraHeaders || {}),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    statusCode = res.status;
    rawResponseText = await res.text();
    if (!res.ok) {
      throw new Error(
        `OpenAI 兼容接口返回 HTTP ${res.status}: ${rawResponseText.slice(0, 260)}`,
      );
    }

    const data = JSON.parse(rawResponseText) as {
      choices?: Array<{
        message?: { content?: string | Array<{ text?: string }> };
      }>;
    };
    const rawContent = data.choices?.[0]?.message?.content;
    const text = Array.isArray(rawContent)
      ? rawContent.map((c) => c.text || '').join('').trim()
      : String(rawContent || '').trim();

    const durationMs = Date.now() - startedAt;
    repo?.appendApiCallLog({
      category: 'ai',
      targetName: profile.name,
      method: 'POST',
      url: redactTextSecrets(url, [apiKey]),
      statusCode,
      ok: true,
      durationMs,
      requestPreview: `model=${profile.model}, images=${encodedImages.length}, prompt=${userPrompt.slice(0, 200)}`,
      responsePreview: text.slice(0, 400),
      errorMessage: null,
    });

    return {
      text,
      durationMs,
      statusCode,
      model: profile.model,
      providerName: profile.name,
    };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const msg = redactTextSecrets(
      err instanceof Error ? err.message : String(err),
      [apiKey],
    );
    repo?.appendApiCallLog({
      category: 'ai',
      targetName: profile.name,
      method: 'POST',
      url: redactTextSecrets(url || profile.baseUrl, [apiKey]),
      statusCode,
      ok: false,
      durationMs,
      requestPreview: `model=${profile.model}, images=${encodedImages.length}`,
      responsePreview: redactTextSecrets(rawResponseText.slice(0, 300), [apiKey]),
      errorMessage: msg,
    });
    throw new Error(msg);
  } finally {
    clearTimeout(timeout);
  }
}

export async function testAiModelConnectivity(params: {
  profile: AiModelProfile;
  apiKey: string;
  repo?: Repository;
}): Promise<{ ok: boolean; durationMs: number; message: string; reply?: string }> {
  const { profile, apiKey, repo } = params;
  const started = Date.now();
  try {
    const res = await invokeAiModel({
      profile,
      apiKey,
      systemPrompt: '你是连通性探测助手，请简短回复 OK。',
      userPrompt: '请回复 OK',
      expectJson: false,
      repo,
    });
    const msg = `连通成功（${res.durationMs}ms，响应：${res.text.slice(0, 40)}）`;
    repo?.updateAiProfileTestResult(profile.id, true, msg);
    return {
      ok: true,
      durationMs: res.durationMs,
      message: msg,
      reply: res.text,
    };
  } catch (err) {
    const durationMs = Date.now() - started;
    const msg = err instanceof Error ? err.message : String(err);
    repo?.updateAiProfileTestResult(profile.id, false, msg);
    return {
      ok: false,
      durationMs,
      message: msg,
    };
  }
}

/**
 * 从可能带 markdown 代码块或前后解释文本的 AI 输出中健壮提取 JSON。
 */
export function extractJsonFromAiText<T>(raw: string): T | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        // ignore
      }
    }
    const firstBracket = candidate.indexOf('[');
    const lastBracket = candidate.lastIndexOf(']');
    if (firstBracket >= 0 && lastBracket > firstBracket) {
      try {
        return JSON.parse(
          candidate.slice(firstBracket, lastBracket + 1),
        ) as T;
      } catch {
        // ignore
      }
    }
    return null;
  }
}
