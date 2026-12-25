import crypto from 'node:crypto';
import type {
  AttributeTemplate,
  CaseTemplate,
  ColorApplyMode,
  ColorTemplate,
  ColorTemplateItem,
  DeviceModel,
  PriceEndingRule,
  PriceTemplate,
  ProductItem,
  ProductSku,
  ProductVariant,
  VariantPriceRule,
} from '../../shared/types.js';

/**
 * 将中文或英文款式名转为简短安全的编码片段，方便 ERP 识别与打单。
 */
export function normalizeCodeToken(raw: string, fallback = 'STYLE'): string {
  const cleaned = raw.trim();
  if (!cleaned) return fallback;

  const ascii = cleaned
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 8);
  if (ascii.length >= 2) {
    return ascii;
  }

  const quickMap: Array<[RegExp, string]> = [
    [/透明|高清|透亮/, 'CLR'],
    [/黑|曜石|暗夜|酷黑/, 'BLK'],
    [/白|奶白|象牙|珍珠/, 'WHT'],
    [/粉|樱花|芭比|蜜桃/, 'PNK'],
    [/蓝|海盐|雾霾蓝|天蓝|克莱因/, 'BLU'],
    [/紫|香芋|薰衣草/, 'PUR'],
    [/绿|抹茶|薄荷|牛油果|墨玉/, 'GRN'],
    [/黄|奶油|柠檬|奶酪/, 'YLW'],
    [/红|酒红|车厘子|中国红/, 'RED'],
    [/棕|咖|美拉德|拿铁|焦糖/, 'BRN'],
    [/灰|钛灰|银灰/, 'GRY'],
    [/银|电镀银|镜面/, 'SLV'],
    [/金|香槟/, 'GLD'],
    [/磁吸|magsafe/i, 'MAG'],
    [/支架/, 'STD'],
    [/钢化膜|送膜/, 'FLM'],
    [/挂绳/, 'STR'],
    [/小熊|熊/, 'BEAR'],
    [/小猫|猫/, 'CAT'],
    [/小狗|狗|帕恰/, 'DOG'],
    [/碎花|花朵|郁金香/, 'FLW'],
    [/格子|棋盘/, 'CHK'],
  ];

  const matchedTokens: string[] = [];
  for (const [regex, token] of quickMap) {
    if (regex.test(cleaned)) {
      matchedTokens.push(token);
    }
  }
  if (matchedTokens.length > 0) {
    return matchedTokens.slice(0, 2).join('');
  }

  const hash = crypto
    .createHash('md5')
    .update(cleaned)
    .digest('hex')
    .slice(0, 4)
    .toUpperCase();
  return `K${hash}`;
}

export function roundPrice(value: number): number {
  return Math.max(0.01, Math.round(value * 100) / 100);
}

/**
 * 应用价格模板中的心理尾数取整规则。
 */
export function applyPriceEndingRule(
  price: number,
  rule: PriceEndingRule = 'none',
): number {
  const safe = roundPrice(price);
  if (rule === 'none') return safe;
  if (rule === 'ceil_int') {
    return Math.max(1, Math.ceil(safe));
  }
  const ending = rule === 'dot8' ? 0.8 : rule === 'dot9' ? 0.9 : 0.99;
  const floorInt = Math.floor(safe);
  const candidate = roundPrice(floorInt + ending);
  if (candidate < safe - 0.5 && floorInt + 1 + ending > safe) {
    return roundPrice(floorInt + 1 + ending);
  }
  return candidate > 0 ? candidate : ending;
}

/**
 * 根据价格模板（固定基准价或成本利润公式）计算基准拼单价。
 */
export function computeBaseGroupPrice(params: {
  template: CaseTemplate;
  priceTemplate?: PriceTemplate | null;
  costPrice?: number | null;
  baseGroupPriceOverride?: number | null;
}): number {
  const { template, priceTemplate, costPrice, baseGroupPriceOverride } = params;

  // 若单款显式设置了基准拼单价覆写且大于 0，则直接以此为准
  if (
    baseGroupPriceOverride !== undefined &&
    baseGroupPriceOverride !== null &&
    Number(baseGroupPriceOverride) > 0
  ) {
    return roundPrice(Number(baseGroupPriceOverride));
  }

  if (!priceTemplate) {
    return roundPrice(Number(template.baseGroupPrice) || 9.9);
  }

  if (priceTemplate.pricingMode === 'cost_formula') {
    const rawCost =
      costPrice !== undefined && costPrice !== null && Number(costPrice) > 0
        ? Number(costPrice)
        : Number(priceTemplate.defaultCostPrice) || 5;
    const totalCost = Math.max(0.01, rawCost + (Number(priceTemplate.shippingCost) || 0));
    if (priceTemplate.costFormulaType === 'margin') {
      const margin = Math.min(0.85, Math.max(0, Number(priceTemplate.targetMarginRate) || 0));
      const fee = Math.min(0.4, Math.max(0, Number(priceTemplate.platformFeeRate) || 0));
      const denom = Math.max(0.1, 1 - margin - fee);
      return roundPrice(totalCost / denom + (Number(priceTemplate.fixedProfit) || 0));
    }
    const mult = Math.max(0.5, Number(priceTemplate.markupMultiplier) || 2);
    return roundPrice(totalCost * mult + (Number(priceTemplate.fixedProfit) || 0));
  }

  return roundPrice(Number(priceTemplate.baseGroupPrice) || Number(template.baseGroupPrice) || 9.9);
}

/**
 * 依据价格模板计算单买价与市场参考价。
 */
export function computeDerivedPrices(params: {
  groupPrice: number;
  template: CaseTemplate;
  priceTemplate?: PriceTemplate | null;
}): { singlePrice: number; marketPrice: number } {
  const { groupPrice, template, priceTemplate } = params;

  let singlePrice: number;
  if (priceTemplate) {
    const rawSingle =
      priceTemplate.singlePriceMode === 'multiplier'
        ? groupPrice * Math.max(1, Number(priceTemplate.singlePriceValue) || 1.2)
        : groupPrice + Math.max(0, Number(priceTemplate.singlePriceValue) || 0);
    singlePrice = applyPriceEndingRule(
      Math.max(groupPrice, rawSingle),
      priceTemplate.endingRule,
    );
    if (singlePrice < groupPrice) singlePrice = roundPrice(groupPrice + 1);
  } else {
    singlePrice = roundPrice(groupPrice + (Number(template.singlePriceMarkup) || 0));
  }

  let marketPrice: number;
  if (priceTemplate) {
    const rawMarket =
      priceTemplate.marketPriceMode === 'fixed_add'
        ? groupPrice + Math.max(0, Number(priceTemplate.marketPriceValue) || 20)
        : groupPrice * Math.max(1.1, Number(priceTemplate.marketPriceValue) || 2.2);
    marketPrice = Math.max(
      roundPrice(singlePrice + 1),
      Math.ceil(rawMarket),
    );
  } else {
    marketPrice = Math.max(roundPrice(singlePrice + 5), Math.ceil(groupPrice * 2.2));
  }

  return {
    singlePrice: roundPrice(singlePrice),
    marketPrice: roundPrice(marketPrice),
  };
}

/**
 * 计算单个机型的分级加价（支持沿用机型库默认加价 + 价格模板分级规则）。
 */
export function evaluateModelPriceDelta(params: {
  model: DeviceModel;
  selectionDeltaOverride?: number | null;
  priceTemplate?: PriceTemplate | null;
}): number {
  const { model, selectionDeltaOverride, priceTemplate } = params;
  if (selectionDeltaOverride !== undefined && selectionDeltaOverride !== null) {
    return Number(selectionDeltaOverride) || 0;
  }

  let delta = 0;
  const useDefault = priceTemplate ? priceTemplate.useModelDefaultDelta : true;
  if (useDefault) {
    delta += Number(model.priceDelta) || 0;
  }

  if (priceTemplate && priceTemplate.modelTierRules.length > 0) {
    const haystack = `${model.brand} ${model.series} ${model.name} ${model.code}`.toLowerCase();
    for (const rule of priceTemplate.modelTierRules) {
      const kw = rule.keyword.trim().toLowerCase();
      if (!kw) continue;
      if (haystack.includes(kw)) {
        delta += Number(rule.priceDelta) || 0;
      }
    }
  }

  return Math.round(delta * 100) / 100;
}

/**
 * 匹配款式名称命中的差异加价规则。
 * 支持防重复加价：若某个关键词已被颜色模板的附加版本（addonName）或颜色自带加价计入，则跳过重复叠加。
 */
export function evaluateVariantPriceDelta(
  variantName: string,
  rules: VariantPriceRule[],
  options?: {
    alreadyPricedText?: string;
    skipKeywordsCoveredByText?: boolean;
  },
): { priceDelta: number; codeSuffix: string } {
  let priceDelta = 0;
  const suffixes: string[] = [];
  const coveredLower = (options?.alreadyPricedText || '').toLowerCase();

  for (const rule of rules) {
    const kw = rule.keyword.trim();
    if (!kw) continue;
    const kwLower = kw.toLowerCase();
    if (variantName.toLowerCase().includes(kwLower)) {
      const coveredByColorOrAddon =
        Boolean(options?.skipKeywordsCoveredByText) &&
        Boolean(coveredLower) &&
        coveredLower.includes(kwLower);
      if (!coveredByColorOrAddon) {
        priceDelta += Number(rule.priceDelta) || 0;
      }
      if (rule.codeSuffix?.trim()) {
        suffixes.push(rule.codeSuffix.trim().toUpperCase());
      }
    }
  }

  return {
    priceDelta: Math.round(priceDelta * 100) / 100,
    codeSuffix: suffixes.join(''),
  };
}

/**
 * 颜色模板匹配器：按标准名称或别名识别已有 SKU 款式名。
 */
export function matchColorTemplateItem(
  rawVariantName: string,
  items: ColorTemplateItem[],
): ColorTemplateItem | null {
  const cleaned = rawVariantName.trim().toLowerCase();
  if (!cleaned) return null;

  // 1) 精确匹配标准名或别名
  for (const item of items) {
    if (!item.enabled) continue;
    if (item.name.trim().toLowerCase() === cleaned) return item;
    if (item.aliases.some((a) => a.trim().toLowerCase() === cleaned)) return item;
  }

  // 2) 包含匹配（优先长关键词避免“黑”抢占“透黑”）
  const candidates: Array<{ item: ColorTemplateItem; score: number }> = [];
  for (const item of items) {
    if (!item.enabled) continue;
    const tokens = [item.name, ...item.aliases]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    for (const tk of tokens) {
      if (cleaned.includes(tk) || tk.includes(cleaned)) {
        candidates.push({ item, score: tk.length });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.item || null;
}

/**
 * 将「产品颜色模板」应用到商品的款式列表，支持：
 * - match_existing: 仅匹配已有 SKU 图并规范名称/编码/加价（并展开启用的附加版本）
 * - match_and_fill: 保留匹配到的已有 SKU 图，并补齐模板里缺失的颜色
 * - replace_all: 完全按模板重置颜色列表（复用已有同名 SKU 图）
 */
export function applyColorTemplateToVariants(params: {
  existingVariants: ProductVariant[];
  colorTemplate: ColorTemplate;
  mode?: ColorApplyMode;
  fallbackImageId?: string | null;
  fallbackImagePath?: string | null;
}): ProductVariant[] {
  const {
    existingVariants,
    colorTemplate,
    fallbackImageId = null,
    fallbackImagePath = null,
  } = params;
  const mode = params.mode || colorTemplate.defaultApplyMode || 'match_existing';
  const enabledColors = [...colorTemplate.items]
    .filter((i) => i.enabled)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const activeAddons = (colorTemplate.addons || []).filter((a) => a.enabled);

  // 将现有款式按 baseColorName 归并为原始色项（防止反复套用颜色模板导致附加版本叠乘）
  const dedupBaseExisting: ProductVariant[] = [];
  const seenBaseKey = new Set<string>();
  for (const v of existingVariants) {
    const baseName = (v.baseColorName || v.name).trim();
    const key = baseName.toLowerCase();
    if (!key || seenBaseKey.has(key)) continue;
    seenBaseKey.add(key);
    dedupBaseExisting.push({
      ...v,
      name: baseName,
      baseColorName: baseName,
      addonName: undefined,
      addonPriceDelta: 0,
    });
  }

  interface BaseColorEntry {
    name: string;
    code: string;
    colorHex?: string;
    priceDelta: number;
    imageId: string | null;
    imagePath: string | null;
    enabled: boolean;
    preserveExistingId?: string;
  }

  const baseEntries: BaseColorEntry[] = [];
  const matchedTemplateIds = new Set<string>();

  if (mode === 'replace_all') {
    for (const item of enabledColors) {
      const existingMatch = dedupBaseExisting.find(
        (ev) => matchColorTemplateItem(ev.name, [item]) !== null,
      );
      baseEntries.push({
        name: item.name,
        code: item.code || normalizeCodeToken(item.name),
        colorHex: item.hexColor,
        priceDelta: Number(item.priceDelta) || 0,
        imageId: existingMatch?.imageId ?? fallbackImageId,
        imagePath:
          existingMatch?.imagePath ||
          item.defaultImagePath ||
          fallbackImagePath,
        enabled: true,
        preserveExistingId:
          activeAddons.length === 0 ? existingMatch?.id : undefined,
      });
    }
  } else {
    // match_existing 或 match_and_fill
    const hasOnlyPlaceholderDefault =
      dedupBaseExisting.length === 0 ||
      (dedupBaseExisting.length === 1 &&
        (dedupBaseExisting[0].name === '默认主图款' ||
          dedupBaseExisting[0].name === '标准款') &&
        dedupBaseExisting[0].code === 'STD');

    if (hasOnlyPlaceholderDefault && enabledColors.length > 0) {
      // 无实际颜色 SKU 图时，自动用模板颜色列表生成
      for (const item of enabledColors) {
        baseEntries.push({
          name: item.name,
          code: item.code || normalizeCodeToken(item.name),
          colorHex: item.hexColor,
          priceDelta: Number(item.priceDelta) || 0,
          imageId: fallbackImageId,
          imagePath: item.defaultImagePath || fallbackImagePath,
          enabled: true,
        });
      }
    } else {
      for (const ev of dedupBaseExisting) {
        const matched = matchColorTemplateItem(ev.name, enabledColors);
        if (matched) {
          matchedTemplateIds.add(matched.id);
          baseEntries.push({
            name: matched.name,
            code: matched.code || normalizeCodeToken(matched.name),
            colorHex: matched.hexColor,
            priceDelta: Number(matched.priceDelta) || 0,
            imageId: ev.imageId ?? fallbackImageId,
            imagePath:
              ev.imagePath || matched.defaultImagePath || fallbackImagePath,
            enabled: ev.enabled,
            preserveExistingId: activeAddons.length === 0 ? ev.id : undefined,
          });
        } else {
          baseEntries.push({
            name: ev.name,
            code: ev.code || normalizeCodeToken(ev.name),
            colorHex: ev.colorHex,
            priceDelta: ev.priceDelta,
            imageId: ev.imageId,
            imagePath: ev.imagePath,
            enabled: ev.enabled,
            preserveExistingId: activeAddons.length === 0 ? ev.id : undefined,
          });
        }
      }

      if (mode === 'match_and_fill') {
        for (const item of enabledColors) {
          if (matchedTemplateIds.has(item.id)) continue;
          baseEntries.push({
            name: item.name,
            code: item.code || normalizeCodeToken(item.name),
            colorHex: item.hexColor,
            priceDelta: Number(item.priceDelta) || 0,
            imageId: fallbackImageId,
            imagePath: item.defaultImagePath || fallbackImagePath,
            enabled: true,
          });
        }
      }
    }
  }

  // 展开可选的附加版本（颜色 × 附加版本）
  const out: ProductVariant[] = [];
  const usedCodes = new Set<string>();
  const ensureUniqueCode = (raw: string): string => {
    let candidate = raw || 'CLR';
    if (usedCodes.has(candidate)) {
      let seq = 2;
      while (usedCodes.has(`${candidate}${seq}`)) seq++;
      candidate = `${candidate}${seq}`;
    }
    usedCodes.add(candidate);
    return candidate;
  };

  for (const entry of baseEntries) {
    if (activeAddons.length === 0) {
      out.push({
        id: entry.preserveExistingId || crypto.randomUUID(),
        name: entry.name,
        baseColorName: entry.name,
        code: ensureUniqueCode(entry.code),
        colorHex: entry.colorHex,
        imageId: entry.imageId,
        imagePath: entry.imagePath,
        priceDelta: entry.priceDelta,
        enabled: entry.enabled,
      });
    } else {
      for (const addon of activeAddons) {
        const sep = addon.joinSeparator ?? '-';
        const composedName = addon.name.startsWith('+')
          ? `${entry.name}${addon.name}`
          : `${entry.name}${sep}${addon.name}`;
        const rawCode = addon.codeSuffix
          ? `${entry.code}${addon.codeSuffix}`
          : entry.code;
        const addonDelta = Number(addon.priceDelta) || 0;
        const reuse = existingVariants.find(
          (v) => v.name.toLowerCase() === composedName.toLowerCase(),
        );
        out.push({
          id: reuse?.id || crypto.randomUUID(),
          name: composedName,
          baseColorName: entry.name,
          addonName: addon.name,
          addonPriceDelta: addonDelta,
          code: ensureUniqueCode(rawCode),
          colorHex: entry.colorHex,
          imageId: entry.imageId,
          imagePath: entry.imagePath,
          priceDelta: Math.round((entry.priceDelta + addonDelta) * 100) / 100,
          enabled: entry.enabled,
        });
      }
    }
  }

  return out;
}

/**
 * 分层合并商品有效属性与上架基础项：
 * 总模板基础属性 -> 生效的「商品属性模板」 -> AI 识别属性（仅补空项） -> 单款 attributesOverride（最高优先）。
 */
export function resolveEffectiveAttributesAndLogistics(params: {
  template: CaseTemplate;
  attributeTemplate?: AttributeTemplate | null;
  aiSuggestedAttributes?: Record<string, string> | null;
  productAttributesOverride?: Record<string, string> | null;
}): {
  attributes: Record<string, string>;
  categoryPath: string[];
  shippingTemplate: string;
  deliveryPromise: string;
  servicePromises: string[];
} {
  const {
    template,
    attributeTemplate,
    aiSuggestedAttributes,
    productAttributesOverride,
  } = params;

  const merged: Record<string, string> = {
    ...(template.attributes || {}),
  };

  if (attributeTemplate) {
    for (const f of attributeTemplate.fields || []) {
      const k = f.key.trim();
      if (k && f.value.trim()) {
        merged[k] = f.value.trim();
      }
    }
  }

  // AI 识别出的属性仅补空项，不覆盖模板已配好的属性
  if (aiSuggestedAttributes) {
    for (const [k, v] of Object.entries(aiSuggestedAttributes)) {
      const key = k.trim();
      const val = String(v ?? '').trim();
      if (key && val && !merged[key]) {
        merged[key] = val;
      }
    }
  }

  // 单款手工覆写最高优先级
  if (productAttributesOverride) {
    for (const [k, v] of Object.entries(productAttributesOverride)) {
      const key = k.trim();
      const val = String(v ?? '').trim();
      if (key && val) {
        merged[key] = val;
      }
    }
  }

  return {
    attributes: merged,
    categoryPath:
      attributeTemplate?.categoryPath && attributeTemplate.categoryPath.length > 0
        ? attributeTemplate.categoryPath
        : template.categoryPath,
    shippingTemplate:
      attributeTemplate?.shippingTemplate?.trim() || template.shippingTemplate,
    deliveryPromise:
      attributeTemplate?.deliveryPromise?.trim() || template.deliveryPromise,
    servicePromises:
      attributeTemplate?.servicePromises &&
      attributeTemplate.servicePromises.length > 0
        ? attributeTemplate.servicePromises
        : template.servicePromises,
  };
}

/**
 * 过滤 AI 识别属性：只保留模板（含属性模板）里未设置的空项，作为产品初始 attributesOverride 写入。
 */
export function filterAiAttributesForEmptySlots(params: {
  template: CaseTemplate;
  attributeTemplate?: AttributeTemplate | null;
  aiSuggestedAttributes?: Record<string, string> | null;
  existingOverride?: Record<string, string> | null;
}): Record<string, string> {
  const baseKeys = new Set<string>();
  for (const [k, v] of Object.entries(params.template.attributes || {})) {
    if (k.trim() && String(v ?? '').trim()) baseKeys.add(k.trim());
  }
  if (params.attributeTemplate) {
    for (const f of params.attributeTemplate.fields || []) {
      if (f.key.trim() && f.value.trim()) baseKeys.add(f.key.trim());
    }
  }

  const out: Record<string, string> = { ...(params.existingOverride || {}) };
  for (const [k, v] of Object.entries(params.aiSuggestedAttributes || {})) {
    const key = k.trim();
    const val = String(v ?? '').trim();
    if (key && val && !baseKeys.has(key) && !out[key]) {
      out[key] = val;
    }
  }
  return out;
}

/**
 * 计算拼多多商品标题等效字符数（全角/汉字计 2，半角计 1）。
 */
export function calcPddTitleUnitsServer(title: string): number {
  let units = 0;
  for (const ch of title) {
    units += ch.charCodeAt(0) > 127 ? 2 : 1;
  }
  return units;
}

/**
 * 将标题智能截断至指定等效字符数以内（默认 60 等效字符 / 30 汉字）。
 */
export function truncatePddTitle(title: string, maxUnits = 60): string {
  const cleaned = title.replace(/\s+/g, ' ').trim();
  let units = 0;
  let out = '';
  for (const ch of cleaned) {
    const cost = ch.charCodeAt(0) > 127 ? 2 : 1;
    if (units + cost > maxUnits) break;
    out += ch;
    units += cost;
  }
  return out.trim();
}

/**
 * 根据模板规则生成拼多多商品标题。
 */
export function renderProductTitle(
  template: CaseTemplate,
  productName: string,
  styleCode: string,
  options?: { autoTruncate?: boolean },
): string {
  const tokens: Record<string, string> = {
    '{brand}': template.brandLabel || '',
    '{coreModels}': template.coreModelsLabel || '',
    '{material}': template.materialLabel || '',
    '{style}': template.styleLabel || '',
    '{name}': productName || styleCode,
    '{styleCode}': styleCode || '',
  };

  let rendered =
    template.titleTemplate || '适用{brand}{coreModels}{material}{name}防摔手机壳';
  for (const [key, val] of Object.entries(tokens)) {
    rendered = rendered.split(key).join(val);
  }

  const normalized = rendered.replace(/\s+/g, ' ').trim();
  return options?.autoTruncate ? truncatePddTitle(normalized, 60) : normalized;
}

/**
 * 按编码模板生成单个 SKU 商家编码。
 */
export function renderSkuCode(
  pattern: string,
  params: {
    styleCode: string;
    variantCode: string;
    modelCode: string;
  },
): string {
  const tpl = pattern?.trim() || '{styleCode}-{variantCode}-{modelCode}';
  return tpl
    .split('{styleCode}')
    .join(params.styleCode)
    .split('{variantCode}')
    .join(params.variantCode)
    .split('{modelCode}')
    .join(params.modelCode)
    .replace(/--+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * 根据模板、可选独立价格模板、机型库和款式列表，生成完整双规格（款式 × 适用机型）笛卡尔积 SKU 列表。
 */
export function buildSkuMatrix(params: {
  styleCode: string;
  template: CaseTemplate;
  priceTemplate?: PriceTemplate | null;
  allModels: DeviceModel[];
  variants: ProductVariant[];
  baseGroupPriceOverride?: number | null;
  costPrice?: number | null;
  existingSkus?: ProductSku[];
  resetVariantRules?: boolean;
}): { variants: ProductVariant[]; skus: ProductSku[] } {
  const {
    styleCode,
    template,
    priceTemplate = null,
    allModels,
    variants,
    baseGroupPriceOverride,
    costPrice,
    existingSkus = [],
    resetVariantRules = false,
  } = params;

  const modelMap = new Map(allModels.map((m) => [m.id, m]));
  const existingMap = new Map(
    existingSkus.map((s) => [`${s.variantId}::${s.modelId}`, s]),
  );

  const activeVariantPriceRules =
    priceTemplate?.variantPriceRules || template.variantPriceRules || [];

  // 刷新每个款式的编码和加价规则，并对重复款式编码自动去重防 ERP 撞码
  const usedVariantCodes = new Set<string>();
  const enrichedVariants: ProductVariant[] = variants.map((v) => {
    // 若款式来自颜色模板并已携带附加版本加价或颜色固定加价，则跳过被该文本覆盖的重复关键词加价
    const hasAddonPriced = Boolean(v.addonName && (Number(v.addonPriceDelta) || 0) !== 0);
    const hasColorFixedDelta =
      Boolean(v.baseColorName) &&
      (Number(v.priceDelta) || 0) - (Number(v.addonPriceDelta) || 0) !== 0;
    const alreadyPricedText = [
      hasAddonPriced ? v.addonName || '' : '',
      hasColorFixedDelta ? v.baseColorName || '' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const evaluated = evaluateVariantPriceDelta(v.name, activeVariantPriceRules, {
      alreadyPricedText,
      skipKeywordsCoveredByText: Boolean(alreadyPricedText),
    });

    const rawBase = resetVariantRules
      ? v.baseColorName && v.code?.trim()
        ? v.code.trim()
        : normalizeCodeToken(v.name)
      : v.code?.trim() || normalizeCodeToken(v.name);
    let candidateCode =
      evaluated.codeSuffix && !rawBase.endsWith(evaluated.codeSuffix)
        ? `${rawBase}${evaluated.codeSuffix}`
        : rawBase;
    if (usedVariantCodes.has(candidateCode)) {
      let seq = 2;
      while (usedVariantCodes.has(`${candidateCode}${seq}`)) seq++;
      candidateCode = `${candidateCode}${seq}`;
    }
    usedVariantCodes.add(candidateCode);

    const existingDelta = Number(v.priceDelta) || 0;
    const finalDelta = hasAddonPriced || hasColorFixedDelta
      ? Math.round((existingDelta + evaluated.priceDelta) * 100) / 100
      : resetVariantRules
        ? evaluated.priceDelta
        : existingDelta !== 0
          ? existingDelta
          : evaluated.priceDelta;

    return {
      ...v,
      code: candidateCode,
      priceDelta: finalDelta,
    };
  });

  const baseGroupPrice = computeBaseGroupPrice({
    template,
    priceTemplate,
    costPrice,
    baseGroupPriceOverride,
  });
  const defaultStock = priceTemplate?.defaultStock ?? template.defaultStock;
  const endingRule = priceTemplate?.endingRule || 'none';

  const selectedModels = template.modelSelections
    .map((sel) => {
      const model = modelMap.get(sel.modelId);
      if (!model || !model.enabled) return null;
      const modelDelta = evaluateModelPriceDelta({
        model,
        selectionDeltaOverride: sel.priceDeltaOverride,
        priceTemplate,
      });
      return { model, modelDelta };
    })
    .filter((item): item is { model: DeviceModel; modelDelta: number } => item !== null)
    .sort((a, b) => a.model.sortOrder - b.model.sortOrder);

  const skus: ProductSku[] = [];

  for (const variant of enrichedVariants) {
    for (const { model, modelDelta } of selectedModels) {
      const key = `${variant.id}::${model.id}`;
      const existing = existingMap.get(key);
      const computedCode = renderSkuCode(template.skuCodePattern, {
        styleCode: normalizeCodeToken(styleCode, 'CASE'),
        variantCode: variant.code,
        modelCode: model.code,
      });

      if (existing?.priceLocked) {
        skus.push({
          ...existing,
          variantName: variant.name,
          modelName: model.name,
          modelCode: model.code,
          skuCode: computedCode,
          imagePath: variant.imagePath,
          enabled: variant.enabled ? existing.enabled : false,
        });
        continue;
      }

      const rawGroup =
        baseGroupPrice + (Number(variant.priceDelta) || 0) + modelDelta;
      const computedGroup = applyPriceEndingRule(rawGroup, endingRule);
      const { singlePrice, marketPrice } = computeDerivedPrices({
        groupPrice: computedGroup,
        template,
        priceTemplate,
      });

      skus.push({
        id: existing?.id || crypto.randomUUID(),
        variantId: variant.id,
        variantName: variant.name,
        modelId: model.id,
        modelName: model.name,
        modelCode: model.code,
        skuCode: computedCode,
        groupPrice: computedGroup,
        singlePrice,
        marketPrice,
        stock: existing ? existing.stock : defaultStock,
        imagePath: variant.imagePath,
        enabled: variant.enabled ? (existing ? existing.enabled : true) : false,
        priceLocked: false,
      });
    }
  }

  return { variants: enrichedVariants, skus };
}

/**
 * 将总模板及可选独立子模板（属性 / 颜色 / 价格）组合应用到已有商品，返回更新后的商品实体。
 */
export function applyTemplateToProduct(params: {
  product: ProductItem;
  template: CaseTemplate;
  allModels: DeviceModel[];
  attributeTemplate?: AttributeTemplate | null;
  colorTemplate?: ColorTemplate | null;
  colorApplyMode?: ColorApplyMode;
  priceTemplate?: PriceTemplate | null;
  preserveCustomTitle?: boolean;
  resetVariantRules?: boolean;
  applyColorChanges?: boolean;
}): ProductItem {
  const {
    product,
    template,
    allModels,
    attributeTemplate = null,
    colorTemplate = null,
    colorApplyMode,
    priceTemplate = null,
    preserveCustomTitle = false,
    resetVariantRules = template.id !== product.templateId ||
      (priceTemplate?.id ?? null) !== (product.priceTemplateId ?? null),
    applyColorChanges = false,
  } = params;

  const coverImg = product.mainImages[0] || null;
  let workingVariants = product.variants;
  if (colorTemplate && applyColorChanges) {
    workingVariants = applyColorTemplateToVariants({
      existingVariants: product.variants,
      colorTemplate,
      mode: colorApplyMode || colorTemplate.defaultApplyMode,
      fallbackImageId: coverImg?.id || null,
      fallbackImagePath: coverImg ? coverImg.processedPath || coverImg.originalPath : null,
    });
  }

  const { variants, skus } = buildSkuMatrix({
    styleCode: product.styleCode,
    template,
    priceTemplate,
    allModels,
    variants: workingVariants,
    baseGroupPriceOverride: product.baseGroupPrice,
    costPrice: product.costPrice,
    existingSkus: product.skus,
    resetVariantRules,
  });

  const nextTitle =
    preserveCustomTitle && product.title.trim()
      ? product.title
      : renderProductTitle(template, product.name, product.styleCode);

  const hasMain = product.mainImages.length > 0;
  const hasActiveSku = skus.some((s) => s.enabled);
  const hasImageErrors = product.imageCheckSummary.errors > 0;
  const nextStatus =
    product.status === 'draft_saved' ||
    product.status === 'queued' ||
    product.status === 'running'
      ? product.status
      : hasMain && hasActiveSku && !hasImageErrors
        ? 'ready'
        : 'draft_pending';

  return {
    ...product,
    templateId: template.id,
    attributeTemplateId:
      attributeTemplate !== undefined
        ? (attributeTemplate?.id ?? product.attributeTemplateId ?? template.attributeTemplateId ?? null)
        : (product.attributeTemplateId ?? template.attributeTemplateId ?? null),
    colorTemplateId:
      colorTemplate !== undefined
        ? (colorTemplate?.id ?? product.colorTemplateId ?? template.colorTemplateId ?? null)
        : (product.colorTemplateId ?? template.colorTemplateId ?? null),
    priceTemplateId:
      priceTemplate !== undefined
        ? (priceTemplate?.id ?? product.priceTemplateId ?? template.priceTemplateId ?? null)
        : (product.priceTemplateId ?? template.priceTemplateId ?? null),
    title: nextTitle,
    variants,
    skus,
    status: nextStatus,
    updatedAt: new Date().toISOString(),
  };
}
