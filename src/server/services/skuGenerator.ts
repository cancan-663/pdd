import crypto from 'node:crypto';
import type {
  CaseTemplate,
  DeviceModel,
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

  // 提取已有 ASCII 字母数字，若没有则用稳定短哈希或拼音首字母兜底
  const ascii = cleaned
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 8);
  if (ascii.length >= 2) {
    return ascii;
  }

  // 常见手机壳颜色/款式中文短映射
  const quickMap: Array<[RegExp, string]> = [
    [/透明|高清|透亮/, 'CLR'],
    [/黑|曜石|暗夜|酷黑/, 'BLK'],
    [/白|奶白|象牙|珍珠/, 'WHT'],
    [/粉|樱花|芭比|蜜桃/, 'PNK'],
    [/蓝|海盐|雾霾蓝|天蓝|克莱因/, 'BLU'],
    [/紫|香芋|薰衣草/, 'PUR'],
    [/绿|抹茶|薄荷|牛油果/, 'GRN'],
    [/黄|奶油|柠檬|奶酪/, 'YLW'],
    [/红|酒红|车厘子|中国红/, 'RED'],
    [/棕|咖|美拉德|拿铁|焦糖/, 'BRN'],
    [/灰|钛灰|银灰/, 'GRY'],
    [/银|电镀银|镜面/, 'SLV'],
    [/金|香槟/, 'GLD'],
    [/磁吸|magsafe/i, 'MAG'],
    [/支架/, 'STD'],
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
 * 匹配款式名称命中的差异加价规则。
 */
export function evaluateVariantPriceDelta(
  variantName: string,
  rules: VariantPriceRule[],
): { priceDelta: number; codeSuffix: string } {
  let priceDelta = 0;
  const suffixes: string[] = [];

  for (const rule of rules) {
    const kw = rule.keyword.trim();
    if (!kw) continue;
    if (variantName.toLowerCase().includes(kw.toLowerCase())) {
      priceDelta += Number(rule.priceDelta) || 0;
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
 * 根据模板规则生成拼多多商品标题（默认保留完整文本以便前端预览超长提示；
 * 若开启 autoTruncate 则自动截断至 60 等效字符以内）。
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

  let rendered = template.titleTemplate || '适用{brand}{coreModels}{material}{name}防摔手机壳';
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
 * 根据模板、机型库和款式列表，生成完整双规格（款式 × 适用机型）笛卡尔积 SKU 列表。
 */
export function buildSkuMatrix(params: {
  styleCode: string;
  template: CaseTemplate;
  allModels: DeviceModel[];
  variants: ProductVariant[];
  baseGroupPriceOverride?: number | null;
  existingSkus?: ProductSku[];
  resetVariantRules?: boolean;
}): { variants: ProductVariant[]; skus: ProductSku[] } {
  const {
    styleCode,
    template,
    allModels,
    variants,
    baseGroupPriceOverride,
    existingSkus = [],
    resetVariantRules = false,
  } = params;

  const modelMap = new Map(allModels.map((m) => [m.id, m]));
  const existingMap = new Map(
    existingSkus.map((s) => [`${s.variantId}::${s.modelId}`, s]),
  );

  // 先刷新每个款式的编码和加价规则，并对重复款式编码自动去重防 ERP 撞码
  const usedVariantCodes = new Set<string>();
  const enrichedVariants: ProductVariant[] = variants.map((v) => {
    const evaluated = evaluateVariantPriceDelta(v.name, template.variantPriceRules);
    const rawBase = resetVariantRules
      ? normalizeCodeToken(v.name)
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

    return {
      ...v,
      code: candidateCode,
      priceDelta: resetVariantRules
        ? evaluated.priceDelta
        : v.priceDelta !== 0
          ? v.priceDelta
          : evaluated.priceDelta,
    };
  });

  const baseGroupPrice =
    baseGroupPriceOverride != null && baseGroupPriceOverride > 0
      ? baseGroupPriceOverride
      : template.baseGroupPrice;
  const singleMarkup = Number(template.singlePriceMarkup) || 0;

  const selectedModels = template.modelSelections
    .map((sel) => {
      const model = modelMap.get(sel.modelId);
      if (!model || !model.enabled) return null;
      const modelDelta =
        sel.priceDeltaOverride !== undefined && sel.priceDeltaOverride !== null
          ? Number(sel.priceDeltaOverride)
          : Number(model.priceDelta) || 0;
      return { model, modelDelta };
    })
    .filter((item): item is { model: DeviceModel; modelDelta: number } => item !== null)
    .sort((a, b) => a.model.sortOrder - b.model.sortOrder);

  const skus: ProductSku[] = [];

  for (const variant of enrichedVariants) {
    // 保留停用款式对应的 SKU（标记 enabled: false），避免日后重新启用款式时 SKU 消失
    for (const { model, modelDelta } of selectedModels) {
      const key = `${variant.id}::${model.id}`;
      const existing = existingMap.get(key);
      const computedGroup = roundPrice(
        baseGroupPrice + (Number(variant.priceDelta) || 0) + modelDelta,
      );
      const computedSingle = roundPrice(computedGroup + singleMarkup);
      const computedCode = renderSkuCode(template.skuCodePattern, {
        styleCode: normalizeCodeToken(styleCode, 'CASE'),
        variantCode: variant.code,
        modelCode: model.code,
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
        singlePrice: computedSingle,
        stock: existing ? existing.stock : template.defaultStock,
        imagePath: variant.imagePath,
        enabled: variant.enabled ? (existing ? existing.enabled : true) : false,
      });
    }
  }

  return { variants: enrichedVariants, skus };
}

/**
 * 将模板应用到已有商品，返回更新后的关键字段（标题、SKU 列表与状态判断）。
 */
export function applyTemplateToProduct(params: {
  product: ProductItem;
  template: CaseTemplate;
  allModels: DeviceModel[];
  preserveCustomTitle?: boolean;
  resetVariantRules?: boolean;
}): ProductItem {
  const {
    product,
    template,
    allModels,
    preserveCustomTitle = false,
    resetVariantRules = template.id !== product.templateId,
  } = params;

  const { variants, skus } = buildSkuMatrix({
    styleCode: product.styleCode,
    template,
    allModels,
    variants: product.variants,
    baseGroupPriceOverride: product.baseGroupPrice,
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
    title: nextTitle,
    variants,
    skus,
    status: nextStatus,
    updatedAt: new Date().toISOString(),
  };
}
