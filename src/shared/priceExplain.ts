import type {
  CaseTemplate,
  DeviceModel,
  PriceTemplate,
  ProductItem,
  ProductSku,
  ProductVariant,
} from './types.js';

export interface PriceBreakdownLine {
  label: string;
  amount: number;
  note?: string;
}

export interface PriceExplanation {
  finalGroupPrice: number;
  basePrice: number;
  lines: PriceBreakdownLine[];
  summaryText: string;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function formatSignedYuan(v: number): string {
  const abs = Math.abs(v).toFixed(2).replace(/\.00$/, '');
  return v >= 0 ? `+¥${abs}` : `-¥${abs}`;
}

/**
 * 解释基准拼单价的来源（单款手动价 / 价格模板成本公式 / 价格模板固定价 / 总模板基准价）。
 */
export function explainBaseGroupPrice(params: {
  template?: CaseTemplate | null;
  priceTemplate?: PriceTemplate | null;
  baseGroupPriceOverride?: number | null;
  costPrice?: number | null;
}): { basePrice: number; label: string; note?: string } {
  const { template, priceTemplate, baseGroupPriceOverride, costPrice } = params;

  if (
    baseGroupPriceOverride !== undefined &&
    baseGroupPriceOverride !== null &&
    Number(baseGroupPriceOverride) > 0
  ) {
    return {
      basePrice: round2(Number(baseGroupPriceOverride)),
      label: '本款手动基准价',
    };
  }

  if (priceTemplate) {
    if (priceTemplate.pricingMode === 'cost_formula') {
      const rawCost =
        costPrice !== undefined && costPrice !== null && Number(costPrice) > 0
          ? Number(costPrice)
          : Number(priceTemplate.defaultCostPrice) || 5;
      const ship = Number(priceTemplate.shippingCost) || 0;
      const totalCost = Math.max(0.01, rawCost + ship);
      let base = 9.9;
      let note = '';
      if (priceTemplate.costFormulaType === 'margin') {
        const margin = Math.min(0.85, Math.max(0, Number(priceTemplate.targetMarginRate) || 0));
        const fee = Math.min(0.4, Math.max(0, Number(priceTemplate.platformFeeRate) || 0));
        const denom = Math.max(0.1, 1 - margin - fee);
        base = round2(totalCost / denom + (Number(priceTemplate.fixedProfit) || 0));
        note = `拿货 ¥${rawCost} + 运费 ¥${ship}，目标毛利 ${Math.round(margin * 100)}%`;
      } else {
        const mult = Math.max(0.5, Number(priceTemplate.markupMultiplier) || 2);
        const fixed = Number(priceTemplate.fixedProfit) || 0;
        base = round2(totalCost * mult + fixed);
        note = `(拿货 ¥${rawCost} + 运费 ¥${ship}) × ${mult}${fixed ? ` + ¥${fixed}` : ''}`;
      }
      return {
        basePrice: base,
        label: `价格模板「${priceTemplate.name}」`,
        note,
      };
    }

    return {
      basePrice: round2(
        Number(priceTemplate.baseGroupPrice) || Number(template?.baseGroupPrice) || 16.8,
      ),
      label: `价格模板基础价`,
      note: priceTemplate.name,
    };
  }

  return {
    basePrice: round2(Number(template?.baseGroupPrice) || 16.8),
    label: '模板基础价',
    note: template?.name,
  };
}

/**
 * 解释单条 SKU 拼单价构成明细，便于运营一眼看清为什么是这个价格。
 */
export function explainSkuPrice(params: {
  sku: ProductSku;
  product?: Pick<ProductItem, 'baseGroupPrice' | 'costPrice' | 'variants'> | null;
  template?: CaseTemplate | null;
  priceTemplate?: PriceTemplate | null;
  models?: DeviceModel[];
}): PriceExplanation {
  const { sku, product, template, priceTemplate, models = [] } = params;
  const baseInfo = explainBaseGroupPrice({
    template,
    priceTemplate,
    baseGroupPriceOverride: product?.baseGroupPrice,
    costPrice: product?.costPrice,
  });

  const lines: PriceBreakdownLine[] = [
    { label: baseInfo.label, amount: baseInfo.basePrice, note: baseInfo.note },
  ];

  // 计算款式加价
  const variant: ProductVariant | undefined = product?.variants.find(
    (v) => v.id === sku.variantId,
  );
  const variantDelta = round2(Number(variant?.priceDelta) || 0);
  if (variantDelta !== 0) {
    lines.push({
      label: `${variant?.name || sku.variantName} 款式加价`,
      amount: variantDelta,
    });
  }

  // 计算机型加价
  const model = models.find((m) => m.id === sku.modelId);
  let modelDelta = 0;
  const selOverride = template?.modelSelections.find(
    (s) => s.modelId === sku.modelId,
  )?.priceDeltaOverride;

  if (selOverride !== undefined && selOverride !== null) {
    modelDelta = round2(Number(selOverride) || 0);
  } else {
    const useDefault = priceTemplate ? priceTemplate.useModelDefaultDelta : true;
    if (useDefault && model) {
      modelDelta += Number(model.priceDelta) || 0;
    }
    if (priceTemplate && priceTemplate.modelTierRules.length > 0) {
      const hay = `${model?.brand || ''} ${model?.series || ''} ${sku.modelName} ${sku.modelCode}`.toLowerCase();
      for (const rule of priceTemplate.modelTierRules) {
        const kw = rule.keyword.trim().toLowerCase();
        if (kw && hay.includes(kw)) {
          modelDelta += Number(rule.priceDelta) || 0;
        }
      }
    }
    modelDelta = round2(modelDelta);
  }

  if (modelDelta !== 0) {
    lines.push({
      label: `${sku.modelName} 机型加价`,
      amount: modelDelta,
    });
  }

  const computedSum = round2(baseInfo.basePrice + variantDelta + modelDelta);
  const residual = round2(sku.groupPrice - computedSum);
  if (Math.abs(residual) >= 0.01) {
    const isEndingRule =
      priceTemplate?.endingRule &&
      priceTemplate.endingRule !== 'none' &&
      Math.abs(residual) <= 1;
    lines.push({
      label: isEndingRule ? '尾数取整调整' : '手动改价调整',
      amount: residual,
    });
  }

  const summaryParts = [
    `基础 ¥${baseInfo.basePrice.toFixed(2).replace(/\.00$/, '')}`,
  ];
  if (modelDelta !== 0) summaryParts.push(`机型 ${formatSignedYuan(modelDelta)}`);
  if (variantDelta !== 0) summaryParts.push(`款式 ${formatSignedYuan(variantDelta)}`);
  if (Math.abs(residual) >= 0.01) {
    summaryParts.push(`调整 ${formatSignedYuan(residual)}`);
  }

  return {
    finalGroupPrice: round2(sku.groupPrice),
    basePrice: baseInfo.basePrice,
    lines,
    summaryText: summaryParts.join(' · '),
  };
}
