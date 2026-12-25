import type { DeviceModel, RecognizedModelMatch } from '../../shared/types.js';

export function normalizeModelKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\s\-_（）()【】\[\]，,。.;；:：/\\|]+/g, '')
    .replace(/apple/g, '苹果')
    .replace(/iphone/g, 'ip')
    .replace(/huawei/g, '华为')
    .replace(/xiaomi/g, '小米')
    .replace(/redmi/g, '红米')
    .replace(/honor/g, '荣耀')
    .replace(/samsung|galaxy/g, '三星')
    .replace(/oneplus|1\+/g, '一加')
    .replace(/promax/g, 'pm')
    .trim();
}

export function inferBrandFromText(text: string): string {
  const lower = text.toLowerCase();
  if (
    /iphone|苹果|apple|\bip\d{2}\b|\b1[1-9]\s*(?:pro\s*max|promax|pm|pro|plus|air|mini|e)\b/i.test(
      lower,
    )
  ) {
    return '苹果';
  }
  if (/华为|huawei|mate\s?\d{2}|pura\s?\d{2}|nova\s?\d{2}/i.test(lower)) {
    return '华为';
  }
  if (/红米|redmi|\bk[5-9]0|\bnote\s?1[2-5]/i.test(lower)) {
    return '红米';
  }
  if (/小米|xiaomi|\bmi\s?1[3-6]|\bxm1[3-6]/i.test(lower)) {
    return '小米';
  }
  if (/一加|oneplus|1\+|ace\s?[3-6]/i.test(lower)) {
    return '一加';
  }
  if (/oppo|find\s?x[6-9]|reno\s?1[1-5]/i.test(lower)) {
    return 'OPPO';
  }
  if (/iqoo|neo\s?1[0-2]/i.test(lower)) {
    return 'iQOO';
  }
  if (/vivo|\bx[12]00|\bs[12]0/i.test(lower)) {
    return 'vivo';
  }
  if (/荣耀|honor|magic\s?[5-8]/i.test(lower)) {
    return '荣耀';
  }
  if (/三星|samsung|galaxy|\bs2[3-6]/i.test(lower)) {
    return '三星';
  }
  return '通用';
}

export function suggestModelCode(brand: string, modelName: string): string {
  const brandPrefixMap: Record<string, string> = {
    苹果: 'IP',
    华为: 'HW',
    小米: 'XM',
    红米: 'RM',
    OPPO: 'OP',
    vivo: 'VV',
    iQOO: 'IQ',
    荣耀: 'HN',
    三星: 'SS',
    一加: 'OP',
  };
  const prefix = brandPrefixMap[brand] || 'MD';
  const cleaned = modelName
    .toUpperCase()
    .replace(/IPHONE|APPLE|HUAWEI|XIAOMI|REDMI|HONOR|SAMSUNG|GALAXY|OPPO|VIVO|IQOO|ONEPLUS/g, '')
    .replace(/PRO\s*MAX/g, 'PM')
    .replace(/PRO\+/g, 'PP')
    .replace(/PRO/g, 'P')
    .replace(/PLUS/g, 'PL')
    .replace(/ULTRA/g, 'U')
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 8);
  return cleaned ? `${prefix}${cleaned}`.slice(0, 10) : `${prefix}NEW`;
}

/**
 * 展开常见手机壳供货商文案里的合并写法，例如：
 * - "适用苹果13-16全系" -> iPhone 13..16 全系候选
 * - "16/15/14ProMax" -> 16pm, 15pm, 14pm
 * - "华为Mate60/70Pro" -> Mate 60 Pro, Mate 70 Pro
 */
export function expandShorthandModelText(rawText: string): string[] {
  const out: string[] = [];
  if (!rawText.trim()) return out;

  // 1) 苹果区间全系: 苹果13-16全系 / iPhone 13~16系列
  const ipRangeRe =
    /(?:苹果|iphone|ip)\s*(1[1-7])\s*[-~至到]\s*(1[1-7])\s*(?:全系|全系列|系列)?/gi;
  for (const m of rawText.matchAll(ipRangeRe)) {
    const start = Math.min(Number(m[1]), Number(m[2]));
    const end = Math.max(Number(m[1]), Number(m[2]));
    for (let gen = end; gen >= start; gen--) {
      out.push(`iPhone ${gen} Pro Max`, `iPhone ${gen} Pro`, `iPhone ${gen}`);
      if (gen >= 14 && gen <= 16) {
        out.push(`iPhone ${gen} Plus`);
      }
      if (gen === 17) {
        out.push('iPhone 17 Air');
      }
    }
  }

  // 2) 苹果斜杠组合后缀: 16/15/14ProMax 或 苹果16/15/14 Pro
  const ipSlashRe =
    /(?:苹果|iphone|ip)?\s*((?:1[1-7]\s*[/、,，]\s*)+1[1-7])\s*(pro\s*max|promax|pm|pro|plus|air)?/gi;
  for (const m of rawText.matchAll(ipSlashRe)) {
    const gens = m[1]
      .split(/[/、,，\s]+/)
      .map((s) => s.trim())
      .filter((s) => /^1[1-7]$/.test(s));
    const suffixRaw = (m[2] || '').trim().toLowerCase();
    for (const g of gens) {
      if (!suffixRaw) {
        out.push(`iPhone ${g}`, `iPhone ${g} Pro`, `iPhone ${g} Pro Max`);
      } else if (suffixRaw === 'pm' || suffixRaw.replace(/\s+/g, '') === 'promax') {
        out.push(`iPhone ${g} Pro Max`);
      } else if (suffixRaw === 'pro') {
        out.push(`iPhone ${g} Pro`);
      } else if (suffixRaw === 'plus') {
        out.push(`iPhone ${g} Plus`);
      } else if (suffixRaw === 'air') {
        out.push(`iPhone ${g} Air`);
      }
    }
  }

  // 3) 华为 Mate/Pura 斜杠缩写: Mate70/60Pro, Pura70/80
  const hwSlashRe =
    /(mate|pura|nova)\s*(\d{2})\s*[/、,，]\s*(\d{2})\s*(pro\+|pro|ultra)?/gi;
  for (const m of rawText.matchAll(hwSlashRe)) {
    const family = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
    const suffix = m[4] ? ` ${m[4]}` : '';
    out.push(`${family} ${m[2]}${suffix}`.trim(), `${family} ${m[3]}${suffix}`.trim());
    if (suffix) {
      out.push(`${family} ${m[2]}`, `${family} ${m[3]}`);
    }
  }

  // 4) 小米斜杠缩写: 小米15/14Pro
  const xmSlashRe = /(?:小米|xiaomi|mi)\s*(1[3-6])\s*[/、,，]\s*(1[3-6])\s*(pro|ultra)?/gi;
  for (const m of rawText.matchAll(xmSlashRe)) {
    const suffix = m[3] ? ` ${m[3]}` : '';
    out.push(`小米${m[1]}${suffix}`.trim(), `小米${m[2]}${suffix}`.trim());
  }

  // 5) 直接提取常见独立型号片段
  const explicitPatterns: RegExp[] = [
    /(?:iphone|苹果|ip)\s*1[1-9]\s*(?:pro\s*max|promax|pm|pro|plus|mini|air|e)?/gi,
    /(?<![a-z0-9])1[1-9]\s*(?:pro\s*max|promax|pm|pro|plus|air|e)(?![a-z0-9])/gi,
    /(?:华为|huawei)?\s*(?:mate|pura|nova)\s*\d{2}\s*(?:pro\+|pro|ultra|rs|x|s)?/gi,
    /(?:小米|xiaomi|mi)\s*1[2-7]\s*(?:pro|ultra|s)?/gi,
    /(?:红米|redmi)\s*(?:k\d{2}|note\s?\d{2}|turbo\s?\d)\s*(?:pro\+|pro|ultra)?/gi,
    /(?:oppo)?\s*(?:find\s*x\d+|reno\s*\d{2})\s*(?:pro\+|pro|ultra)?/gi,
    /(?:一加|oneplus)\s*(?:ace\s*\d+|1[1-5])\s*(?:pro|v)?/gi,
    /(?:vivo)?\s*(?:x[12]00|s[12]0)\s*(?:pro\s*mini|pro|ultra|s)?/gi,
    /(?:iqoo)\s*(?:neo\s*\d{1,2}|1[1-4]|z\d)\s*(?:pro|s)?/gi,
    /(?:荣耀|honor)\s*(?:magic\s*\d|[1-4]00)\s*(?:pro|ultra|rsr|gt)?/gi,
    /(?:三星|samsung|galaxy)\s*s2[2-6]\s*(?:ultra|plus|\+|fe)?/gi,
  ];

  for (const re of explicitPatterns) {
    for (const m of rawText.matchAll(re)) {
      const token = m[0].replace(/\s+/g, ' ').trim();
      if (token.length >= 3) {
        out.push(token);
      }
    }
  }

  return Array.from(new Set(out));
}

export interface MatchModelsInput {
  candidates: Array<{
    rawText: string;
    source: RecognizedModelMatch['source'];
    confidence?: number;
  }>;
  catalog: DeviceModel[];
}

export function matchModelsAgainstCatalog(input: MatchModelsInput): {
  matchedModels: RecognizedModelMatch[];
  unregisteredModels: RecognizedModelMatch[];
} {
  const { candidates, catalog } = input;

  // 构建多维归一化索引（模型名、编码、全部别名）
  const index = new Map<string, DeviceModel>();
  for (const m of catalog) {
    const keys = [
      normalizeModelKey(m.name),
      normalizeModelKey(m.code),
      normalizeModelKey(`${m.brand}${m.name}`),
      ...(m.aliases || []).map((a) => normalizeModelKey(a)),
    ];
    for (const k of keys) {
      if (k && !index.has(k)) {
        index.set(k, m);
      }
    }
  }

  const matchedById = new Map<string, RecognizedModelMatch>();
  const unregisteredByKey = new Map<string, RecognizedModelMatch>();

  for (const cand of candidates) {
    const raw = cand.rawText.trim();
    if (!raw) continue;

    // 如果一条候选本身包含多个逗号/斜杠分隔或区间，尝试先展开
    const pieces =
      /[-~至到/、,，]/.test(raw) && expandShorthandModelText(raw).length > 0
        ? expandShorthandModelText(raw)
        : [raw];

    for (const piece of pieces) {
      const norm = normalizeModelKey(piece);
      if (!norm || norm.length < 2) continue;

      let hit = index.get(norm);

      // 二次补全：如果是纯 "16pm" 或 "16pro" 等短写，补上 "ip" 前缀再查一次
      if (!hit && /^1[1-8](pm|p|pro|plus|air|e)?$/.test(norm)) {
        hit = index.get(`ip${norm}`);
      }
      // 三次补全：去掉 "手机壳/保护套" 等噪音尾巴
      if (!hit) {
        const cleanedNorm = norm.replace(/(手机壳|保护套|保护壳|全系|适用)/g, '');
        hit = index.get(cleanedNorm) || index.get(`ip${cleanedNorm}`);
      }

      if (hit) {
        const prev = matchedById.get(hit.id);
        const conf = cand.confidence ?? (cand.source === 'vision' ? 0.85 : 0.92);
        if (!prev || conf > prev.confidence) {
          matchedById.set(hit.id, {
            rawText: piece,
            modelId: hit.id,
            brand: hit.brand,
            series: hit.series,
            modelName: hit.name,
            code: hit.code,
            confidence: conf,
            isUnregistered: false,
            source: cand.source,
          });
        }
      } else if (looksLikeSpecificPhoneModel(piece)) {
        const brand = inferBrandFromText(piece);
        const cleanName = formatUnregisteredModelName(brand, piece);
        const key = normalizeModelKey(cleanName);
        if (!unregisteredByKey.has(key)) {
          unregisteredByKey.set(key, {
            rawText: piece,
            modelId: null,
            brand,
            series: `${brand}新机型`,
            modelName: cleanName,
            code: suggestModelCode(brand, cleanName),
            confidence: cand.confidence ?? 0.72,
            isUnregistered: true,
            source: cand.source,
          });
        }
      }
    }
  }

  // 按标准机型库 sortOrder 排序，保证生成的 SKU 顺序整洁一致
  const orderMap = new Map(catalog.map((m) => [m.id, m.sortOrder]));
  const matchedModels = Array.from(matchedById.values()).sort(
    (a, b) =>
      (orderMap.get(a.modelId || '') ?? 9999) -
      (orderMap.get(b.modelId || '') ?? 9999),
  );
  const unregisteredModels = Array.from(unregisteredByKey.values());

  return { matchedModels, unregisteredModels };
}

function looksLikeSpecificPhoneModel(raw: string): boolean {
  const s = raw.trim();
  if (s.length < 3 || s.length > 36) return false;
  // 必须包含数字（如 17、80、X9、S26）且命中品牌或主流系列特征，避免把“防摔壳”误判为新机型
  if (!/\d/.test(s)) return false;
  return /(?:iphone|苹果|ip\s?\d|mate|pura|nova|小米|红米|redmi|oppo|find|reno|vivo|iqoo|neo|荣耀|honor|magic|三星|galaxy|一加|oneplus|ace|\b1[1-9]\s*(?:pro|pm|plus|air|e|mini)|\bk\d{2}|\bs2\d)/i.test(
    s,
  );
}

function formatUnregisteredModelName(brand: string, raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (brand === '苹果' && /^1\d/.test(cleaned)) {
    return `iPhone ${cleaned}`;
  }
  return cleaned;
}
