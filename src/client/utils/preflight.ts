import type { ProductItem } from '@shared/types';
import { calcPddTitleUnits } from './format';

const EXTREME_WORDS = [
  '第一',
  '唯一',
  '顶级',
  '顶配',
  '绝对',
  '全网最低',
  '销量第一',
  '最强',
  '极致',
  '国家级',
  '100%',
  '百分百',
  '永久',
  '万能',
  '极品',
  '史上最',
  '摔不坏',
];

export interface PreflightReport {
  /** 建议修正后再推送的阻塞级问题 */
  errors: string[];
  /** 不阻塞但需留意的提醒 */
  warnings: string[];
  titleOver: boolean;
  bannedWords: string[];
  duplicateSkuCodes: string[];
  invertedPriceSkuIds: Set<string>;
  duplicateSkuIds: Set<string>;
  lowPrices: number;
}

/**
 * 拼多多上架前合规体检：标题长度、违禁/极限词、价格倒挂、异常低价、重复商家编码、图片数量。
 */
export function checkProductPreflight(product: ProductItem): PreflightReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const titleStats = calcPddTitleUnits(product.title || '');
  const titleOver = titleStats.isOver;

  if (!product.title?.trim()) {
    errors.push('商品标题为空');
  } else if (titleOver) {
    errors.push(`标题超出上限（${titleStats.units}/60，${titleStats.remainingLabel}）`);
  }

  const bannedWords = EXTREME_WORDS.filter((w) =>
    (product.title || '').toLowerCase().includes(w.toLowerCase()),
  );
  if (bannedWords.length > 0) {
    warnings.push(`标题含疑似极限词：${bannedWords.join('、')}`);
  }

  if (product.mainImages.length === 0) {
    errors.push('缺少轮播主图');
  } else if (product.mainImages.length > 10) {
    warnings.push(`轮播主图共 ${product.mainImages.length} 张，拼多多通常上限 10 张`);
  }

  if (product.detailImages.length === 0) {
    warnings.push('缺少详情图');
  } else if (product.detailImages.length > 20) {
    warnings.push(`详情图共 ${product.detailImages.length} 张，拼多多通常上限 20 张`);
  }

  if (product.imageCheckSummary?.errors > 0) {
    errors.push(`有 ${product.imageCheckSummary.errors} 张图片异常`);
  }

  const enabledSkus = product.skus.filter((s) => s.enabled);
  if (enabledSkus.length === 0) {
    errors.push('没有已启用的 SKU');
  }

  const invertedPriceSkuIds = new Set<string>();
  const duplicateSkuIds = new Set<string>();
  const codeCount = new Map<string, string[]>();
  let invalidZeroPrices = 0;
  let lowPrices = 0;

  for (const sku of enabledSkus) {
    if (!Number.isFinite(sku.groupPrice) || sku.groupPrice <= 0) {
      invalidZeroPrices++;
      invertedPriceSkuIds.add(sku.id);
    } else if (sku.groupPrice < 2) {
      lowPrices++;
    }
    if (sku.singlePrice <= sku.groupPrice) {
      invertedPriceSkuIds.add(sku.id);
    }
    const code = sku.skuCode.trim().toUpperCase();
    if (code) {
      const list = codeCount.get(code) || [];
      list.push(sku.id);
      codeCount.set(code, list);
    }
  }

  const duplicateSkuCodes: string[] = [];
  for (const [code, ids] of codeCount.entries()) {
    if (ids.length > 1) {
      duplicateSkuCodes.push(code);
      ids.forEach((id) => duplicateSkuIds.add(id));
    }
  }

  if (invalidZeroPrices > 0) {
    errors.push(`有 ${invalidZeroPrices} 条 SKU 拼单价 ≤ ¥0`);
  }
  if (invertedPriceSkuIds.size - invalidZeroPrices > 0) {
    errors.push(
      `有 ${invertedPriceSkuIds.size - invalidZeroPrices} 条 SKU 价格倒挂（单买价 ≤ 拼单价）`,
    );
  }
  if (lowPrices > 0) {
    warnings.push(`有 ${lowPrices} 条 SKU 拼单价低于 ¥2，请确认是否误输`);
  }
  if (duplicateSkuCodes.length > 0) {
    warnings.push(
      `有 ${duplicateSkuCodes.length} 组重复商家编码（如 ${duplicateSkuCodes[0]}），可能影响 ERP 打单`,
    );
  }

  return {
    errors,
    warnings,
    titleOver,
    bannedWords,
    duplicateSkuCodes,
    invertedPriceSkuIds,
    duplicateSkuIds,
    lowPrices,
  };
}
