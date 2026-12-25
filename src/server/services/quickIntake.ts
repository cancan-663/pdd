import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CaseRecognitionResult,
  CaseTemplate,
  ColorApplyMode,
  DeviceModel,
  ImageAsset,
  ImageFitMode,
  KnowledgeMatchRef,
  ModelSelectionMode,
  PriceTemplate,
  ProductItem,
  ProductSku,
  ProductVariant,
  RecognizedModelMatch,
  TitleCandidate,
} from '../../shared/types.js';
import { resolveReadyOrPendingStatus } from '../../shared/preflight.js';
import type { Repository } from '../db/database.js';
import { CACHE_IMAGES_DIR } from '../paths.js';
import { processAllProductImages } from './imageProcessor.js';
import { recognizePhoneCase } from './caseRecognizer.js';
import {
  applyColorTemplateToVariants,
  applyPriceEndingRule,
  buildSkuMatrix,
  computeBaseGroupPrice,
  computeDerivedPrices,
  filterAiAttributesForEmptySlots,
  normalizeCodeToken,
  renderSkuCode,
} from './skuGenerator.js';
import { generatePddTitles } from './titleGenerator.js';

export interface UploadedQuickImage {
  fileName: string;
  base64DataUrl?: string;
  localPath?: string;
  role?: 'main' | 'sku' | 'detail';
  label?: string;
}

export interface QuickCreateProductInput {
  images?: UploadedQuickImage[];
  text?: string;
  title?: string;
  productName?: string;
  styleCode?: string;
  templateId?: string | null;
  attributeTemplateId?: string | null;
  colorTemplateId?: string | null;
  colorApplyMode?: ColorApplyMode;
  priceTemplateId?: string | null;
  targetShopId?: string | null;
  baseGroupPrice?: number | null;
  costPrice?: number | null;
  modelSelectionMode?: ModelSelectionMode;
  selectedModelIds?: string[];
  unregisteredModels?: RecognizedModelMatch[];
  variantNames?: string[];
  recognitionResult?: CaseRecognitionResult | null;
  titleCandidates?: TitleCandidate[];
  knowledgeRefs?: KnowledgeMatchRef[];
  attributesOverride?: Record<string, string>;
  notes?: string;
  fitMode?: ImageFitMode;
  autoRecognize?: boolean;
  autoGenerateTitle?: boolean;
  allowPartialDraft?: boolean;
}

function saveDataUrlToDisk(
  productId: string,
  fileName: string,
  base64DataUrl: string,
): string {
  const dir = path.join(CACHE_IMAGES_DIR, productId, 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  const match = base64DataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  const extFromMime = match?.[1]
    ? `.${match[1].replace('jpeg', 'jpg').replace('+xml', '')}`
    : '.jpg';
  const base = path
    .basename(fileName || `img-${crypto.randomUUID().slice(0, 6)}`)
    .replace(/[<>:"/\\|?*]+/g, '_');
  const finalName = path.extname(base) ? base : `${base}${extFromMime}`;
  const outPath = path.join(dir, `${crypto.randomUUID().slice(0, 6)}_${finalName}`);
  const rawBase64 = match ? match[2] : base64DataUrl;
  fs.writeFileSync(outPath, Buffer.from(rawBase64, 'base64'));
  return outPath;
}

function makeRawAsset(
  role: 'main' | 'sku' | 'detail',
  originalPath: string,
  label?: string,
): ImageAsset {
  const fileName = path.basename(originalPath);
  return {
    id: crypto.randomUUID(),
    role,
    originalPath,
    processedPath: null,
    fileName,
    label: label || path.basename(fileName, path.extname(fileName)),
    width: 0,
    height: 0,
    sizeBytes: fs.existsSync(originalPath) ? fs.statSync(originalPath).size : 0,
    processedWidth: null,
    processedHeight: null,
    processedSizeBytes: null,
    complianceStatus: 'unchecked',
    complianceNote: '待校验',
  };
}

/**
 * 结合标准机型库与未收录临时机型（标黄），构造完整双规格 SKU 矩阵。
 */
export function buildSkuMatrixWithUnregistered(params: {
  styleCode: string;
  template: CaseTemplate;
  priceTemplate?: PriceTemplate | null;
  allModels: DeviceModel[];
  modelSelectionMode?: ModelSelectionMode;
  selectedModelIds?: string[];
  unregisteredModels?: RecognizedModelMatch[];
  variants: ProductVariant[];
  baseGroupPriceOverride?: number | null;
  costPrice?: number | null;
}): { variants: ProductVariant[]; skus: ProductSku[] } {
  const {
    styleCode,
    template,
    priceTemplate = null,
    allModels,
    modelSelectionMode = 'auto',
    selectedModelIds,
    unregisteredModels = [],
    variants,
    baseGroupPriceOverride,
    costPrice,
  } = params;

  // 严格区分三种机型来源模式：
  // - manual: 严格以用户手动勾选的 selectedModelIds 为准，清空就是真清空，不偷偷回退模板
  // - template: 始终使用模板默认机型
  // - auto: 优先已选/识别机型，若未识别出机型时使用模板默认机型
  let effectiveTemplate: CaseTemplate = template;
  if (modelSelectionMode === 'manual') {
    effectiveTemplate = {
      ...template,
      modelSelections: (selectedModelIds || []).map((modelId) => ({ modelId })),
    };
  } else if (modelSelectionMode === 'template') {
    effectiveTemplate = template;
  } else if (selectedModelIds && selectedModelIds.length > 0) {
    effectiveTemplate = {
      ...template,
      modelSelections: selectedModelIds.map((modelId) => ({ modelId })),
    };
  }

  const baseResult = buildSkuMatrix({
    styleCode,
    template: effectiveTemplate,
    priceTemplate,
    allModels,
    variants,
    baseGroupPriceOverride,
    costPrice,
    resetVariantRules: true,
  });

  if (unregisteredModels.length === 0) {
    return baseResult;
  }

  const basePrice = computeBaseGroupPrice({
    template,
    priceTemplate,
    costPrice,
    baseGroupPriceOverride,
  });
  const endingRule = priceTemplate?.endingRule || 'none';
  const defaultStock = priceTemplate?.defaultStock ?? template.defaultStock;

  const extraSkus: ProductSku[] = [];
  for (const variant of baseResult.variants) {
    for (const um of unregisteredModels) {
      const groupPrice = applyPriceEndingRule(
        basePrice + (Number(variant.priceDelta) || 0),
        endingRule,
      );
      const { singlePrice, marketPrice } = computeDerivedPrices({
        groupPrice,
        template,
        priceTemplate,
      });
      const skuCode = renderSkuCode(template.skuCodePattern, {
        styleCode: normalizeCodeToken(styleCode, 'CASE'),
        variantCode: variant.code,
        modelCode: um.code || 'NEW',
      });
      extraSkus.push({
        id: crypto.randomUUID(),
        variantId: variant.id,
        variantName: variant.name,
        modelId: `tmp-${normalizeCodeToken(um.modelName, 'NEW')}`,
        modelName: um.modelName,
        modelCode: um.code || 'NEW',
        skuCode,
        groupPrice,
        singlePrice,
        marketPrice,
        stock: defaultStock,
        imagePath: variant.imagePath,
        enabled: variant.enabled,
        isUnregisteredModel: true,
      });
    }
  }

  return {
    variants: baseResult.variants,
    skus: [...baseResult.skus, ...extraSkus],
  };
}

/**
 * 快捷拖拽/贴图/外部 REST API 一键建款：
 * 自动保存合规图 + 可选 AI 复合识别 + 自动生成 3 条合规标题 + 模板兜底生成双规格 SKU。
 */
export async function createQuickProduct(params: {
  input: QuickCreateProductInput;
  repo: Repository;
}): Promise<ProductItem> {
  const { input, repo } = params;
  const templates = repo.listTemplates();
  const allModels = repo.listDeviceModels();
  const shops = repo.listShops();

  const productId = `prod-${crypto.randomUUID().slice(0, 8)}`;
  const rawMain: ImageAsset[] = [];
  const rawSku: ImageAsset[] = [];
  const rawDetail: ImageAsset[] = [];

  for (const img of input.images || []) {
    let localPath = img.localPath || '';
    if (!localPath && img.base64DataUrl) {
      localPath = saveDataUrlToDisk(productId, img.fileName, img.base64DataUrl);
    }
    if (!localPath || !fs.existsSync(localPath)) continue;
    const role = img.role || 'main';
    const asset = makeRawAsset(role, localPath, img.label);
    if (role === 'detail') rawDetail.push(asset);
    else if (role === 'sku') rawSku.push(asset);
    else rawMain.push(asset);
  }

  const processed = await processAllProductImages({
    productId,
    mainImages: rawMain,
    detailImages: rawDetail,
    skuImages: rawSku,
    fitMode: input.fitMode || 'white',
  });

  // 1) 如未传入识别结果且开启自动识别，则自动执行复合识别
  let recognition = input.recognitionResult || null;
  if (!recognition && input.autoRecognize !== false) {
    recognition = await recognizePhoneCase({
      repo,
      catalogOverride: allModels,
      input: {
        images: [...processed.mainImages, ...processed.skuImages]
          .slice(0, 3)
          .map((img) => ({ filePath: img.processedPath || img.originalPath })),
        text: input.text || '',
        fileNames: (input.images || []).map((i) => i.fileName),
      },
    });
  }

  // 2) 选择最契合模板及三个子模板（显式传入 > 总模板绑定）
  const template =
    (input.templateId ? repo.getTemplate(input.templateId) : null) ||
    (recognition?.detectedBrand
      ? templates.find((t) => t.brandLabel === recognition!.detectedBrand)
      : null) ||
    templates[0];
  if (!template) {
    throw new Error('未找到可用手机壳类目模板，请先在模板中心创建至少一个模板');
  }

  const resolvedAttrTplId =
    input.attributeTemplateId !== undefined
      ? input.attributeTemplateId
      : (template.attributeTemplateId ?? null);
  const resolvedColorTplId =
    input.colorTemplateId !== undefined
      ? input.colorTemplateId
      : (template.colorTemplateId ?? null);
  const resolvedPriceTplId =
    input.priceTemplateId !== undefined
      ? input.priceTemplateId
      : (template.priceTemplateId ?? null);

  const attributeTemplate = resolvedAttrTplId
    ? repo.getAttributeTemplate(resolvedAttrTplId)
    : null;
  const colorTemplate = resolvedColorTplId
    ? repo.getColorTemplate(resolvedColorTplId)
    : null;
  const priceTemplate = resolvedPriceTplId
    ? repo.getPriceTemplate(resolvedPriceTplId)
    : null;

  // 3) 生成或复用 3 条合规标题候选
  let titleCandidates = input.titleCandidates || [];
  if (titleCandidates.length === 0 && input.autoGenerateTitle !== false) {
    const generated = await generatePddTitles({
      repo,
      input: {
        recognition,
        productName: input.productName || recognition?.suggestedName,
        brand: recognition?.detectedBrand || template.brandLabel,
        template,
      },
    });
    titleCandidates = generated.candidates;
  }

  const styleCode =
    input.styleCode?.trim() ||
    `QK${new Date().toISOString().slice(2, 10).replace(/-/g, '')}${crypto.randomUUID().slice(0, 3).toUpperCase()}`;
  const productName =
    input.productName?.trim() ||
    recognition?.suggestedName ||
    '新款防摔手机壳';
  const finalTitle =
    input.title?.trim() ||
    titleCandidates[0]?.title ||
    `适用${template.brandLabel}${template.coreModelsLabel}${productName}手机壳`;

  // 4) 组织款式列表（优先 SKU 图，其次显式 variantNames，其次识别出的颜色，最后默认标准款）
  const variants: ProductVariant[] = [];
  if (processed.skuImages.length > 0) {
    for (const img of processed.skuImages) {
      variants.push({
        id: crypto.randomUUID(),
        name: img.label || '标准款',
        code: normalizeCodeToken(img.label || 'STD'),
        imageId: img.id,
        imagePath: img.processedPath || img.originalPath,
        priceDelta: 0,
        enabled: true,
      });
    }
  } else if (input.variantNames && input.variantNames.length > 0) {
    const coverImg = processed.mainImages[0];
    for (const vName of input.variantNames.map((s) => s.trim()).filter(Boolean)) {
      variants.push({
        id: crypto.randomUUID(),
        name: vName,
        code: normalizeCodeToken(vName),
        imageId: coverImg?.id || null,
        imagePath: coverImg ? coverImg.processedPath || coverImg.originalPath : null,
        priceDelta: 0,
        enabled: true,
      });
    }
  } else if (recognition && recognition.colors.length > 0) {
    const coverImg = processed.mainImages[0];
    for (const color of recognition.colors.slice(0, 4)) {
      variants.push({
        id: crypto.randomUUID(),
        name: color,
        code: normalizeCodeToken(color),
        imageId: coverImg?.id || null,
        imagePath: coverImg ? coverImg.processedPath || coverImg.originalPath : null,
        priceDelta: 0,
        enabled: true,
      });
    }
  } else {
    const coverImg = processed.mainImages[0];
    variants.push({
      id: crypto.randomUUID(),
      name: '默认主图款',
      code: 'STD',
      imageId: coverImg?.id || null,
      imagePath: coverImg ? coverImg.processedPath || coverImg.originalPath : null,
      priceDelta: 0,
      enabled: true,
    });
  }

  const coverImg = processed.mainImages[0];
  const shapedVariants = colorTemplate
    ? applyColorTemplateToVariants({
        existingVariants: variants,
        colorTemplate,
        mode: input.colorApplyMode || colorTemplate.defaultApplyMode,
        fallbackImageId: coverImg?.id || null,
        fallbackImagePath: coverImg ? coverImg.processedPath || coverImg.originalPath : null,
      })
    : variants;

  // 5) 合并标准机型 + 库外标黄临时机型，构建双规格 SKU 矩阵
  const modelSelectionMode: ModelSelectionMode =
    input.modelSelectionMode ||
    (input.selectedModelIds !== undefined ? 'manual' : 'auto');

  const matchedModelIds =
    modelSelectionMode === 'manual'
      ? (input.selectedModelIds || [])
      : modelSelectionMode === 'template'
        ? []
        : input.selectedModelIds && input.selectedModelIds.length > 0
          ? input.selectedModelIds
          : recognition?.matchedModels
              .map((m) => m.modelId)
              .filter((id): id is string => Boolean(id)) || [];

  const unregisteredModels =
    modelSelectionMode === 'template'
      ? []
      : input.unregisteredModels !== undefined
        ? input.unregisteredModels
        : recognition?.unregisteredModels || [];

  const effectiveCostPrice =
    input.costPrice !== undefined
      ? input.costPrice
      : (recognition?.suggestedCostPrice ?? null);

  const skuResult = buildSkuMatrixWithUnregistered({
    styleCode,
    template,
    priceTemplate,
    allModels,
    modelSelectionMode,
    selectedModelIds:
      modelSelectionMode === 'manual'
        ? matchedModelIds
        : matchedModelIds.length > 0
          ? matchedModelIds
          : undefined,
    unregisteredModels,
    variants: shapedVariants,
    baseGroupPriceOverride: input.baseGroupPrice ?? null,
    costPrice: effectiveCostPrice,
  });

  // 分层属性合并：模板/属性模板打底 -> AI 仅补空项 -> 手工传入覆写最高优先
  const attributesOverride = filterAiAttributesForEmptySlots({
    template,
    attributeTemplate,
    aiSuggestedAttributes: recognition?.suggestedAttributes,
    existingOverride: input.attributesOverride,
  });

  const now = new Date().toISOString();
  const allowPartialDraft = input.allowPartialDraft !== false;

  const draftProduct: ProductItem = {
    id: productId,
    styleCode,
    name: productName,
    title: finalTitle,
    templateId: template.id,
    attributeTemplateId: attributeTemplate?.id ?? null,
    colorTemplateId: colorTemplate?.id ?? null,
    priceTemplateId: priceTemplate?.id ?? null,
    targetShopId: input.targetShopId ?? shops[0]?.id ?? null,
    sourceDir: '',
    status: 'draft_pending',
    mainImages: processed.mainImages,
    detailImages: processed.detailImages,
    variants: skuResult.variants,
    skus: skuResult.skus,
    baseGroupPrice: input.baseGroupPrice ?? null,
    costPrice: effectiveCostPrice,
    attributesOverride,
    notes: input.notes || input.text?.slice(0, 300) || '',
    imageCheckSummary: processed.summary,
    lastTaskId: null,
    lastError: null,
    pddDraftUrl: null,
    recognitionResult: recognition,
    titleCandidates,
    unregisteredModels,
    knowledgeRefs: input.knowledgeRefs || recognition?.knowledgeRefs || [],
    allowPartialDraft,
    modelSelectionMode,
    createdAt: now,
    updatedAt: now,
  };

  // 前后端统一校验：允许保存本地不完整记录，但只有通过提交前全部必填校验才标为 ready（可提交）
  draftProduct.status = resolveReadyOrPendingStatus(draftProduct);

  return repo.saveProduct(draftProduct);
}
