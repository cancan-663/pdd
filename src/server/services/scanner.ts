import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import sharp from 'sharp';
import type {
  AttributeTemplate,
  CaseTemplate,
  ColorApplyMode,
  ColorTemplate,
  DeviceModel,
  ImageAsset,
  ImageFitMode,
  ImageRole,
  PriceTemplate,
  ProductItem,
  ProductVariant,
  ScanFolderPreviewItem,
  Shop,
} from '../../shared/types.js';
import { processAllProductImages } from './imageProcessor.js';
import {
  applyColorTemplateToVariants,
  buildSkuMatrix,
  normalizeCodeToken,
  renderProductTitle,
} from './skuGenerator.js';
import { resolveReadyOrPendingStatus } from '../../shared/preflight.js';

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const MAIN_DIR_NAMES = ['主图', 'main', '轮播图', '01_主图', '01主图'];
const SKU_DIR_NAMES = ['sku图', 'sku', '款式', '款式图', '颜色', '颜色图', '02_sku', '02sku'];
const DETAIL_DIR_NAMES = ['详情图', '详情', 'detail', 'details', '03_详情', '03详情'];

export interface ExcelOverrideRow {
  key: string; // 匹配文件夹名或款号
  title?: string;
  baseGroupPrice?: number;
  costPrice?: number;
  templateName?: string;
  attributeTemplateName?: string;
  colorTemplateName?: string;
  priceTemplateName?: string;
  shopName?: string;
  notes?: string;
}

function isImageFile(fileName: string): boolean {
  return IMAGE_EXTS.has(path.extname(fileName).toLowerCase());
}

function listImagesInDir(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isImageFile(entry.name))
    .map((entry) => path.join(dirPath, entry.name))
    .sort((a, b) => path.basename(a).localeCompare(path.basename(b), 'zh-CN', { numeric: true }));
}

function findMatchingSubdir(parentDir: string, candidates: string[]): string | null {
  const entries = fs.readdirSync(parentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const lower = entry.name.toLowerCase().trim();
    if (candidates.some((c) => lower === c.toLowerCase())) {
      return path.join(parentDir, entry.name);
    }
  }
  return null;
}

/**
 * 解析文件夹名，支持 "K001_小熊奶油" / "K001-小熊奶油" / "小熊奶油" 等格式。
 */
export function parseFolderNaming(folderName: string): {
  styleCode: string;
  name: string;
} {
  const trimmed = folderName.trim();
  const match = trimmed.match(/^([A-Za-z0-9-]+)[_\-\s]+(.+)$/);
  if (match) {
    return {
      styleCode: match[1].toUpperCase(),
      name: match[2].trim(),
    };
  }
  return {
    styleCode: normalizeCodeToken(trimmed, 'CASE'),
    name: trimmed,
  };
}

/**
 * 读取目录下任意 .xlsx / .xls / .csv 补充配置表。
 */
export function loadExcelOverrides(rootDir: string): Map<string, ExcelOverrideRow> {
  const map = new Map<string, ExcelOverrideRow>();
  if (!fs.existsSync(rootDir)) return map;

  const files = fs
    .readdirSync(rootDir, { withFileTypes: true })
    .filter(
      (f) =>
        f.isFile() &&
        ['.xlsx', '.xls', '.csv'].includes(path.extname(f.name).toLowerCase()),
    );

  for (const file of files) {
    try {
      const workbook = XLSX.readFile(path.join(rootDir, file.name));
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) continue;
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet);

      for (const row of rows) {
        const keyRaw =
          row['款号'] ??
          row['文件夹名'] ??
          row['款式名'] ??
          row['styleCode'] ??
          row['folder'];
        if (!keyRaw) continue;
        const key = String(keyRaw).trim();
        const priceRaw =
          row['拼单价'] ??
          row['基准价'] ??
          row['团购价'] ??
          row['价格'] ??
          row['单价'] ??
          row['price'];
        const parsedPrice =
          priceRaw !== undefined && priceRaw !== '' ? Number(priceRaw) : undefined;
        const costRaw =
          row['拿货价'] ??
          row['成本价'] ??
          row['进货价'] ??
          row['供货价'] ??
          row['costPrice'];
        const parsedCost =
          costRaw !== undefined && costRaw !== '' ? Number(costRaw) : undefined;
        const tplRaw = row['模板'] ?? row['模板名'] ?? row['套用模板'] ?? row['template'];
        const attrTplRaw = row['属性模板'] ?? row['商品属性模板'] ?? row['attributeTemplate'];
        const colorTplRaw = row['颜色模板'] ?? row['产品颜色模板'] ?? row['colorTemplate'];
        const priceTplRaw = row['价格模板'] ?? row['定价模板'] ?? row['priceTemplate'];
        const shopRaw = row['店铺'] ?? row['店铺名'] ?? row['目标店铺'] ?? row['shop'];
        const titleRaw = row['标题'] ?? row['商品标题'] ?? row['title'];
        const notesRaw = row['备注'] ?? row['notes'];

        map.set(key.toLowerCase(), {
          key,
          title: titleRaw ? String(titleRaw).trim() : undefined,
          baseGroupPrice: parsedPrice && !Number.isNaN(parsedPrice) ? parsedPrice : undefined,
          costPrice: parsedCost && !Number.isNaN(parsedCost) ? parsedCost : undefined,
          templateName: tplRaw ? String(tplRaw).trim() : undefined,
          attributeTemplateName: attrTplRaw ? String(attrTplRaw).trim() : undefined,
          colorTemplateName: colorTplRaw ? String(colorTplRaw).trim() : undefined,
          priceTemplateName: priceTplRaw ? String(priceTplRaw).trim() : undefined,
          shopName: shopRaw ? String(shopRaw).trim() : undefined,
          notes: notesRaw ? String(notesRaw).trim() : undefined,
        });
      }
    } catch {
      // 忽略格式异常的表文件
    }
  }
  return map;
}

function collectFolderImages(folderPath: string): {
  mainFiles: string[];
  skuFiles: string[];
  detailFiles: string[];
} {
  const mainDir = findMatchingSubdir(folderPath, MAIN_DIR_NAMES);
  const skuDir = findMatchingSubdir(folderPath, SKU_DIR_NAMES);
  const detailDir = findMatchingSubdir(folderPath, DETAIL_DIR_NAMES);

  let mainFiles = mainDir ? listImagesInDir(mainDir) : [];
  let skuFiles = skuDir ? listImagesInDir(skuDir) : [];
  let detailFiles = detailDir ? listImagesInDir(detailDir) : [];

  // 若未建子目录，则兜底扫描根目录按文件名前缀分类
  if (!mainDir && !skuDir && !detailDir) {
    const flatFiles = listImagesInDir(folderPath);
    for (const file of flatFiles) {
      const base = path.basename(file).toLowerCase();
      if (base.startsWith('sku_') || base.startsWith('款式_') || base.startsWith('颜色_')) {
        skuFiles.push(file);
      } else if (base.startsWith('detail_') || base.startsWith('详情_')) {
        detailFiles.push(file);
      } else {
        mainFiles.push(file);
      }
    }
  }

  return { mainFiles, skuFiles, detailFiles };
}

function cleanSkuLabel(filePath: string): string {
  const base = path.basename(filePath, path.extname(filePath));
  return base
    .replace(/^(sku_|款式_|颜色_|\d+[._-])/i, '')
    .trim() || base;
}

function makeRawAsset(filePath: string, role: ImageRole): ImageAsset {
  return {
    id: crypto.randomUUID(),
    role,
    originalPath: filePath,
    processedPath: null,
    fileName: path.basename(filePath),
    label: role === 'sku' ? cleanSkuLabel(filePath) : path.basename(filePath, path.extname(filePath)),
    width: 0,
    height: 0,
    sizeBytes: 0,
    processedWidth: null,
    processedHeight: null,
    processedSizeBytes: null,
    complianceStatus: 'unchecked',
    complianceNote: '',
  };
}

/**
 * 清理本地路径输入，自动剥离 Windows「复制文件地址」自带的首尾双引号或单引号。
 */
export function normalizeLocalPath(raw: string): string {
  return raw.trim().replace(/^["']+|["']+$/g, '').trim();
}

/**
 * 扫描根目录，返回所有可导入的手机壳款式文件夹预览。
 */
export function previewMaterialDirectory(
  rootDir: string,
  existingSourceDirs: Set<string>,
): ScanFolderPreviewItem[] {
  const cleanRootDir = normalizeLocalPath(rootDir);
  if (!fs.existsSync(cleanRootDir) || !fs.statSync(cleanRootDir).isDirectory()) {
    throw new Error(`目录不存在或不可访问: ${cleanRootDir}`);
  }

  const overrides = loadExcelOverrides(cleanRootDir);
  const entries = fs.readdirSync(cleanRootDir, { withFileTypes: true });
  const results: ScanFolderPreviewItem[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;

    const folderPath = path.join(cleanRootDir, entry.name);
    const { styleCode, name } = parseFolderNaming(entry.name);
    const { mainFiles, skuFiles, detailFiles } = collectFolderImages(folderPath);

    // 跳过完全没有图片的辅助目录
    if (mainFiles.length + skuFiles.length + detailFiles.length === 0) {
      continue;
    }

    const excel =
      overrides.get(entry.name.toLowerCase()) ||
      overrides.get(styleCode.toLowerCase()) ||
      overrides.get(name.toLowerCase());

    const warnings: string[] = [];
    if (mainFiles.length === 0) warnings.push('未检测到主图');
    if (skuFiles.length === 0) warnings.push('未检测到SKU图');
    if (detailFiles.length === 0) warnings.push('未检测到详情图');

    results.push({
      folderName: entry.name,
      folderPath,
      styleCode,
      name,
      mainImageCount: mainFiles.length,
      skuImageCount: skuFiles.length,
      detailImageCount: detailFiles.length,
      excelMatched: Boolean(excel),
      excelTitle: excel?.title,
      excelBasePrice: excel?.baseGroupPrice,
      excelCostPrice: excel?.costPrice,
      excelTemplateName: excel?.templateName,
      excelAttributeTemplateName: excel?.attributeTemplateName,
      excelColorTemplateName: excel?.colorTemplateName,
      excelPriceTemplateName: excel?.priceTemplateName,
      excelShopName: excel?.shopName,
      warnings,
      alreadyImported: existingSourceDirs.has(folderPath),
    });
  }

  return results.sort((a, b) => a.folderName.localeCompare(b.folderName, 'zh-CN'));
}

/**
 * 正式导入指定款式文件夹列表：执行图片合规处理、套用手机壳模板并生成双规格 SKU。
 */
export async function importProductFolder(params: {
  folderPath: string;
  rootDir?: string;
  template: CaseTemplate;
  allTemplates?: CaseTemplate[];
  allAttributeTemplates?: AttributeTemplate[];
  allColorTemplates?: ColorTemplate[];
  allPriceTemplates?: PriceTemplate[];
  attributeTemplateId?: string | null;
  colorTemplateId?: string | null;
  colorApplyMode?: ColorApplyMode;
  priceTemplateId?: string | null;
  defaultCostPrice?: number | null;
  allShops?: Shop[];
  allModels: DeviceModel[];
  targetShopId: string | null;
  existingProduct?: ProductItem | null;
  fitMode?: ImageFitMode;
}): Promise<ProductItem> {
  const {
    folderPath,
    template: fallbackTemplate,
    allTemplates = [],
    allAttributeTemplates = [],
    allColorTemplates = [],
    allPriceTemplates = [],
    attributeTemplateId: explicitAttrTplId,
    colorTemplateId: explicitColorTplId,
    colorApplyMode,
    priceTemplateId: explicitPriceTplId,
    defaultCostPrice = null,
    allShops = [],
    allModels,
    targetShopId: fallbackShopId,
    existingProduct,
    fitMode = 'white',
  } = params;
  const folderName = path.basename(folderPath);
  const rootDir = params.rootDir || path.dirname(folderPath);
  const overrides = loadExcelOverrides(rootDir);
  const { styleCode, name } = parseFolderNaming(folderName);

  const excel =
    overrides.get(folderName.toLowerCase()) ||
    overrides.get(styleCode.toLowerCase()) ||
    overrides.get(name.toLowerCase());

  const matchedTpl = excel?.templateName
    ? allTemplates.find(
        (t) =>
          t.name.toLowerCase() === excel.templateName!.toLowerCase() ||
          t.name.toLowerCase().includes(excel.templateName!.toLowerCase()),
      )
    : undefined;
  const template = matchedTpl || fallbackTemplate;

  const findByName = <T extends { id: string; name: string }>(
    list: T[],
    nameStr?: string,
  ): T | undefined => {
    if (!nameStr) return undefined;
    const kw = nameStr.toLowerCase();
    return (
      list.find((x) => x.name.toLowerCase() === kw) ||
      list.find((x) => x.name.toLowerCase().includes(kw))
    );
  };

  const resolvedAttrTpl =
    findByName(allAttributeTemplates, excel?.attributeTemplateName) ||
    (explicitAttrTplId
      ? allAttributeTemplates.find((x) => x.id === explicitAttrTplId)
      : undefined) ||
    (template.attributeTemplateId
      ? allAttributeTemplates.find((x) => x.id === template.attributeTemplateId)
      : undefined) ||
    null;

  const resolvedColorTpl =
    findByName(allColorTemplates, excel?.colorTemplateName) ||
    (explicitColorTplId
      ? allColorTemplates.find((x) => x.id === explicitColorTplId)
      : undefined) ||
    (template.colorTemplateId
      ? allColorTemplates.find((x) => x.id === template.colorTemplateId)
      : undefined) ||
    null;

  const resolvedPriceTpl =
    findByName(allPriceTemplates, excel?.priceTemplateName) ||
    (explicitPriceTplId
      ? allPriceTemplates.find((x) => x.id === explicitPriceTplId)
      : undefined) ||
    (template.priceTemplateId
      ? allPriceTemplates.find((x) => x.id === template.priceTemplateId)
      : undefined) ||
    null;

  const matchedShop = excel?.shopName
    ? allShops.find(
        (s) =>
          s.name.toLowerCase() === excel.shopName!.toLowerCase() ||
          s.name.toLowerCase().includes(excel.shopName!.toLowerCase()),
      )
    : undefined;
  const targetShopId = matchedShop?.id ?? fallbackShopId;

  const { mainFiles, skuFiles, detailFiles } = collectFolderImages(folderPath);
  const productId = existingProduct?.id || `prod-${crypto.randomUUID().slice(0, 8)}`;

  const rawMain = mainFiles.map((f) => makeRawAsset(f, 'main'));
  const rawSku = skuFiles.map((f) => makeRawAsset(f, 'sku'));
  const rawDetail = detailFiles.map((f) => makeRawAsset(f, 'detail'));

  const processed = await processAllProductImages({
    productId,
    mainImages: rawMain,
    detailImages: rawDetail,
    skuImages: rawSku,
    fitMode,
  });

  // 每个 SKU 图生成第一规格款式（若无 SKU 图，则生成 1 个默认款式并关联首张主图）
  const rawVariants: ProductVariant[] =
    processed.skuImages.length > 0
      ? processed.skuImages.map((img) => ({
          id: crypto.randomUUID(),
          name: img.label,
          code: normalizeCodeToken(img.label),
          imageId: img.id,
          imagePath: img.processedPath || img.originalPath,
          priceDelta: 0,
          enabled: true,
        }))
      : [
          {
            id: crypto.randomUUID(),
            name: '默认款式',
            code: 'STD',
            imageId: processed.mainImages[0]?.id || null,
            imagePath:
              processed.mainImages[0]?.processedPath ||
              processed.mainImages[0]?.originalPath ||
              null,
            priceDelta: 0,
            enabled: true,
          },
        ];

  const shapedVariants = resolvedColorTpl
    ? applyColorTemplateToVariants({
        existingVariants: rawVariants,
        colorTemplate: resolvedColorTpl,
        mode: colorApplyMode || resolvedColorTpl.defaultApplyMode,
        fallbackImageId: processed.mainImages[0]?.id || null,
        fallbackImagePath:
          processed.mainImages[0]?.processedPath ||
          processed.mainImages[0]?.originalPath ||
          null,
      })
    : rawVariants;

  const baseGroupPriceOverride = excel?.baseGroupPrice ?? existingProduct?.baseGroupPrice ?? null;
  const costPrice = excel?.costPrice ?? defaultCostPrice ?? existingProduct?.costPrice ?? null;
  const { variants, skus } = buildSkuMatrix({
    styleCode,
    template,
    priceTemplate: resolvedPriceTpl,
    allModels,
    variants: shapedVariants,
    baseGroupPriceOverride,
    costPrice,
    resetVariantRules: true,
  });

  const title =
    excel?.title?.trim() || renderProductTitle(template, name, styleCode);

  const now = new Date().toISOString();

  const product: ProductItem = {
    id: productId,
    styleCode,
    name,
    title,
    templateId: template.id,
    attributeTemplateId: resolvedAttrTpl?.id ?? null,
    colorTemplateId: resolvedColorTpl?.id ?? null,
    priceTemplateId: resolvedPriceTpl?.id ?? null,
    targetShopId,
    sourceDir: folderPath,
    status: 'draft_pending',
    mainImages: processed.mainImages,
    detailImages: processed.detailImages,
    variants,
    skus,
    baseGroupPrice: baseGroupPriceOverride,
    costPrice,
    attributesOverride: existingProduct?.attributesOverride || {},
    notes: excel?.notes || existingProduct?.notes || '',
    imageCheckSummary: processed.summary,
    lastTaskId: existingProduct?.lastTaskId || null,
    lastError: null,
    pddDraftUrl: existingProduct?.pddDraftUrl || null,
    createdAt: existingProduct?.createdAt || now,
    updatedAt: now,
  };
  product.status = resolveReadyOrPendingStatus(product);
  return product;
}

/**
 * 检查某个款式文件夹在关联 Excel 补充表中是否已填写原始标题。
 */
export function getExcelTitleForFolder(
  folderPath: string,
  rootDir?: string,
): string | null {
  const folderName = path.basename(folderPath);
  const resolvedRoot = rootDir || path.dirname(folderPath);
  const overrides = loadExcelOverrides(resolvedRoot);
  const { styleCode, name } = parseFolderNaming(folderName);
  const excel =
    overrides.get(folderName.toLowerCase()) ||
    overrides.get(styleCode.toLowerCase()) ||
    overrides.get(name.toLowerCase());
  const raw = excel?.title?.trim();
  return raw ? raw : null;
}

/**
 * 重新扫描已有商品的本地源文件夹，同步新增/修改的图片与款式，同时尽量保留原有标题、价格与启停状态。
 */
export async function rescanProductFolder(params: {
  product: ProductItem;
  template: CaseTemplate | null;
  allModels: DeviceModel[];
  fitMode?: ImageFitMode;
}): Promise<ProductItem> {
  const { product, template, allModels, fitMode = 'white' } = params;
  if (!product.sourceDir || !fs.existsSync(product.sourceDir)) {
    throw new Error(`源文件夹不存在或已被移动：${product.sourceDir}`);
  }
  const { mainFiles, skuFiles, detailFiles } = collectFolderImages(product.sourceDir);
  const existingMainByPath = new Map(
    product.mainImages.map((m) => [path.resolve(m.originalPath).toLowerCase(), m]),
  );
  const existingDetailByPath = new Map(
    product.detailImages.map((d) => [path.resolve(d.originalPath).toLowerCase(), d]),
  );

  const rawMain = mainFiles.map((f) => {
    const old = existingMainByPath.get(path.resolve(f).toLowerCase());
    return old ? { ...old } : makeRawAsset(f, 'main');
  });
  const rawDetail = detailFiles.map((f) => {
    const old = existingDetailByPath.get(path.resolve(f).toLowerCase());
    return old ? { ...old } : makeRawAsset(f, 'detail');
  });
  const rawSku = skuFiles.map((f) => makeRawAsset(f, 'sku'));

  const processed = await processAllProductImages({
    productId: product.id,
    mainImages: rawMain,
    detailImages: rawDetail,
    skuImages: rawSku,
    fitMode,
  });

  const existingVariantByName = new Map(
    product.variants.map((v) => [v.name.trim().toLowerCase(), v]),
  );
  const mergedVariants: ProductVariant[] =
    processed.skuImages.length > 0
      ? processed.skuImages.map((img) => {
          const old = existingVariantByName.get(img.label.trim().toLowerCase());
          if (old) {
            return {
              ...old,
              imageId: img.id,
              imagePath: img.processedPath || img.originalPath,
            };
          }
          return {
            id: crypto.randomUUID(),
            name: img.label,
            code: normalizeCodeToken(img.label),
            imageId: img.id,
            imagePath: img.processedPath || img.originalPath,
            priceDelta: 0,
            enabled: true,
          };
        })
      : product.variants;

  const built = template
    ? buildSkuMatrix({
        styleCode: product.styleCode,
        template,
        allModels,
        variants: mergedVariants,
        baseGroupPriceOverride: product.baseGroupPrice,
        existingSkus: product.skus,
      })
    : { variants: mergedVariants, skus: product.skus };

  const nextProduct: ProductItem = {
    ...product,
    mainImages: processed.mainImages,
    detailImages: processed.detailImages,
    variants: built.variants,
    skus: built.skus,
    imageCheckSummary: processed.summary,
    updatedAt: new Date().toISOString(),
  };
  if (product.status === 'draft_pending' || product.status === 'ready') {
    nextProduct.status = resolveReadyOrPendingStatus(nextProduct);
  }
  return nextProduct;
}

/**
 * 生成标准批量补充 Excel 模板的二进制 Buffer。
 */
export function generateExcelTemplateBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([
    {
      文件夹名: 'KC101_奶油小熊气囊壳',
      款号: 'KC101',
      标题: '适用苹果16/15ProMax手机壳奶油小熊液态硅胶防摔壳',
      拼单价: 15.8,
      拿货价: 4.5,
      模板: '苹果全系列卡通/透明防摔壳标准模板',
      属性模板: '',
      颜色模板: '',
      价格模板: '',
      店铺: '',
      备注: '标题/模板/子模板/店铺留空则按导入页默认设置自动生成',
    },
    {
      文件夹名: 'KC102_极简钛灰电镀支架壳',
      款号: 'KC102',
      标题: '',
      拼单价: 19.9,
      拿货价: 6.2,
      模板: '',
      属性模板: '',
      颜色模板: '',
      价格模板: '',
      店铺: '',
      备注: '按文件夹名或款号任一匹配即可；若价格模板为成本公式模式，将用拿货价自动算价',
    },
  ]);
  ws['!cols'] = [
    { wch: 28 },
    { wch: 12 },
    { wch: 48 },
    { wch: 10 },
    { wch: 10 },
    { wch: 30 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
    { wch: 20 },
    { wch: 34 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, '上架商品表');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

/**
 * 为用户自动生成两套标准的本地手机壳示例素材包（含非1:1测试图以验证合规自动修复）与 Excel 表格。
 */
export async function generateSampleMaterials(targetRoot: string): Promise<string> {
  fs.mkdirSync(targetRoot, { recursive: true });

  const cases = [
    {
      folder: 'KC101_奶油小熊气囊壳',
      mainColors: [
        { bg: '#FFF4E6', label: 'BEAR MAIN 1', w: 800, h: 800 },
        { bg: '#FFE8CC', label: 'BEAR MAIN 2', w: 900, h: 720 }, // 刻意做非1:1测试自动补白边
      ],
      skus: [
        { name: '奶油白小熊', bg: '#FFF9F0' },
        { name: '焦糖棕小熊', bg: '#E6CCB2' },
        { name: '磁吸透明小熊', bg: '#E7F5FF' }, // 命中"磁吸"+5元规则
      ],
      details: [
        { bg: '#F8F9FA', label: 'DETAIL SPEC 1', w: 790, h: 900 },
        { bg: '#F1F3F5', label: 'DETAIL DROP TEST', w: 790, h: 850 },
      ],
    },
    {
      folder: 'KC102_极简钛灰电镀支架壳',
      mainColors: [
        { bg: '#E9ECEF', label: 'TITANIUM CASE 1', w: 800, h: 800 },
        { bg: '#DEE2E6', label: 'TITANIUM CASE 2', w: 800, h: 800 },
      ],
      skus: [
        { name: '钛灰色', bg: '#ADB5BD' },
        { name: '暗夜黑支架', bg: '#343A40' }, // 命中"支架"+4元规则
      ],
      details: [
        { bg: '#F8F9FA', label: 'DETAIL STAND', w: 790, h: 950 },
      ],
    },
  ];

  for (const c of cases) {
    const baseDir = path.join(targetRoot, c.folder);
    const mainDir = path.join(baseDir, '主图');
    const skuDir = path.join(baseDir, 'SKU图');
    const detailDir = path.join(baseDir, '详情图');
    fs.mkdirSync(mainDir, { recursive: true });
    fs.mkdirSync(skuDir, { recursive: true });
    fs.mkdirSync(detailDir, { recursive: true });

    for (let i = 0; i < c.mainColors.length; i++) {
      const m = c.mainColors[i];
      await createColorBlockImage(
        path.join(mainDir, `0${i + 1}_主图.jpg`),
        m.w,
        m.h,
        m.bg,
        `${c.folder} - ${m.label}`,
      );
    }

    for (const s of c.skus) {
      await createColorBlockImage(
        path.join(skuDir, `${s.name}.jpg`),
        800,
        800,
        s.bg,
        `SKU: ${s.name}`,
      );
    }

    for (let i = 0; i < c.details.length; i++) {
      const d = c.details[i];
      await createColorBlockImage(
        path.join(detailDir, `0${i + 1}_详情.jpg`),
        d.w,
        d.h,
        d.bg,
        `${c.folder} - ${d.label}`,
      );
    }
  }

  // 生成配套 Excel 示例表
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([
    {
      文件夹名: 'KC101_奶油小熊气囊壳',
      标题: '适用苹果16/15ProMax手机壳奶油小熊防摔液态硅胶软壳',
      拼单价: 15.8,
      备注: '主推款，支持磁吸加价',
    },
    {
      文件夹名: 'KC102_极简钛灰电镀支架壳',
      标题: '',
      基准价: 19.9,
      备注: '标题留空则按模板自动生成',
    },
  ]);
  XLSX.utils.book_append_sheet(wb, ws, '上架商品表');
  XLSX.writeFile(wb, path.join(targetRoot, '手机壳批量补充表.xlsx'));

  return targetRoot;
}

async function createColorBlockImage(
  filePath: string,
  width: number,
  height: number,
  hexColor: string,
  text: string,
): Promise<void> {
  const safeText = text.replace(/[<>&'"]/g, '');
  const svg = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="${hexColor}"/>
      <rect x="40" y="40" width="${width - 80}" height="${height - 80}" rx="32" fill="none" stroke="#495057" stroke-width="4" stroke-dasharray="12 8"/>
      <text x="50%" y="50%" font-family="Arial, sans-serif" font-size="28" font-weight="bold" fill="#212529" text-anchor="middle" dominant-baseline="middle">${safeText}</text>
    </svg>
  `;
  await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toFile(filePath);
}
