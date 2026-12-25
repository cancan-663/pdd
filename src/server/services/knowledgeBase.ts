import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as XLSX from 'xlsx';
import sharp from 'sharp';
import type {
  AttributeTemplate,
  ColorApplyMode,
  ColorTemplate,
  DeviceModel,
  ImageFitMode,
  KnowledgeItem,
  KnowledgeMatchRef,
  KnowledgeSource,
  PriceTemplate,
  ProductItem,
} from '../../shared/types.js';
import type { Repository } from '../db/database.js';
import {
  expandShorthandModelText,
  inferBrandFromText,
  matchModelsAgainstCatalog,
} from './modelMatcher.js';
import { normalizeCodeToken } from './skuGenerator.js';
import { createQuickProduct } from './quickIntake.js';

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const SPREADSHEET_EXTS = new Set(['.xlsx', '.xls', '.csv']);
const TEXT_DOC_EXTS = new Set(['.txt', '.md', '.markdown', '.json']);
const RICH_DOC_EXTS = new Set(['.docx', '.pdf']);
const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  '.vscode',
  'dist',
  '__macosx',
  '$recycle.bin',
]);

const MATERIAL_PATTERNS: Array<[RegExp, string]> = [
  [/液态硅胶|液态/, '液态硅胶'],
  [/硅胶/, '硅胶软壳'],
  [/素皮|小羊皮|仿皮|皮革|皮纹/, '素皮'],
  [/亚克力|透明硬壳|pc硬壳/, '亚克力硬壳'],
  [/磨砂|肤感|半透/, '磨砂肤感'],
  [/电镀|镜面/, '电镀亮面'],
  [/凯夫拉|芳纶|碳纤维/, '凯夫拉碳纤'],
  [/钢化玻璃|玻璃背板/, '钢化玻璃'],
  [/tpu|软壳|气囊/, 'TPU防摔软壳'],
];

const CRAFT_PATTERNS: Array<[RegExp, string]> = [
  [/imd|双层彩绘|立体彩绘|浮雕/, '立体彩绘/IMD'],
  [/精孔|阶梯镜头|镜头全包/, '精孔镜头全包'],
  [/电镀/, '真空电镀'],
  [/磨砂|亲肤|防指纹/, '防指纹肤感'],
  [/磁吸|magsafe/i, '内置强磁环'],
  [/散热|蜂窝|镂空/, '蜂窝散热'],
  [/气囊|四角防摔/, '隐形防摔气囊'],
];

const STYLE_PATTERNS: Array<[RegExp, string]> = [
  [/卡通|可爱|小熊|小猫|小狗|公仔|萌/, '可爱卡通'],
  [/ins|韩系|奶油|郁金香|碎花|蝴蝶结/, 'ins风简约'],
  [/商务|轻奢|极简|高级感/, '商务高级感'],
  [/潮牌|复古|美拉德|国潮|涂鸦/, '个性潮牌'],
  [/透明|裸机/, '裸机极简'],
];

const COLOR_PATTERNS: Array<[RegExp, string]> = [
  [/高清透明|全透明|透明/, '透明'],
  [/暗夜黑|曜石黑|酷黑|商务黑|黑色|黑边/, '暗夜黑'],
  [/奶油白|奶白|象牙白|白色/, '奶油白'],
  [/樱花粉|芭比粉|蜜桃粉|粉色/, '樱花粉'],
  [/海盐蓝|雾霾蓝|远峰蓝|天蓝|蓝色/, '海盐蓝'],
  [/香芋紫|暗夜紫|薰衣草|紫色/, '香芋紫'],
  [/抹茶绿|牛油果|薄荷绿|墨玉绿|墨绿|绿色/, '抹茶绿'],
  [/焦糖|美拉德|拿铁|棕色|咖色/, '焦糖棕'],
  [/钛灰|银灰|高级灰|灰色/, '钛灰色'],
  [/酒红|车厘子|中国红|红色/, '酒红色'],
  [/电镀银|银色/, '电镀银'],
  [/香槟金|金色/, '香槟金'],
];

const SELLING_POINT_PATTERNS: Array<[RegExp, string]> = [
  [/磁吸|magsafe/i, '支持MagSafe磁吸无线充'],
  [/支架|旋转支架/, '自带隐形旋转支架'],
  [/气囊|防摔|抗震/, '四角气囊抗震防摔'],
  [/全包镜头|精孔|高出镜头/, '全包精孔镜头防刮'],
  [/抗黄|不发黄|高清透亮/, '高清透亮持久抗黄'],
  [/挂绳|斜挎|腕带/, '配同色挂绳/腕带'],
  [/防指纹|亲肤|不沾灰/, '亲肤防指纹不沾灰'],
  [/散热|超薄|轻薄/, '轻薄散热裸机手感'],
];

function cleanLocalDir(raw: string): string {
  return raw.trim().replace(/^["']+|["']+$/g, '').trim();
}

function matchPatterns(text: string, rules: Array<[RegExp, string]>): string[] {
  const hits: string[] = [];
  for (const [re, label] of rules) {
    if (re.test(text)) hits.push(label);
  }
  return Array.from(new Set(hits));
}

function extractNumbersByLabels(text: string, labels: RegExp): number | null {
  const m = text.match(labels);
  if (!m?.[1]) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : null;
}

/**
 * 零依赖轻量解析 .docx（ZIP 中的 word/document.xml）。
 */
export function extractTextFromDocx(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  // 扫描 ZIP End of Central Directory (PK\x05\x06) 或 Local File Header (PK\x03\x04)
  let offset = 0;
  while (offset + 30 < buf.length) {
    if (
      buf[offset] === 0x50 &&
      buf[offset + 1] === 0x4b &&
      buf[offset + 2] === 0x03 &&
      buf[offset + 3] === 0x04
    ) {
      const compression = buf.readUInt16LE(offset + 8);
      const compressedSize = buf.readUInt32LE(offset + 18);
      const nameLen = buf.readUInt16LE(offset + 26);
      const extraLen = buf.readUInt16LE(offset + 28);
      const nameStart = offset + 30;
      const fileName = buf
        .subarray(nameStart, nameStart + nameLen)
        .toString('utf8');
      const dataStart = nameStart + nameLen + extraLen;

      if (fileName === 'word/document.xml') {
        // 若使用了 data descriptor (compressedSize == 0)，则搜索下一个 PK 头作为边界
        let endPos = compressedSize > 0 ? dataStart + compressedSize : buf.length;
        if (compressedSize === 0) {
          for (let p = dataStart; p + 4 < buf.length; p++) {
            if (
              buf[p] === 0x50 &&
              buf[p + 1] === 0x4b &&
              (buf[p + 2] === 0x03 || buf[p + 2] === 0x01)
            ) {
              endPos = p;
              break;
            }
          }
        }
        const rawSlice = buf.subarray(dataStart, endPos);
        let xml = '';
        if (compression === 0) {
          xml = rawSlice.toString('utf8');
        } else if (compression === 8) {
          xml = zlib.inflateRawSync(rawSlice).toString('utf8');
        }
        return xml
          .replace(/<\/w:p>/g, '\n')
          .replace(/<\/w:tr>/g, '\n')
          .replace(/<\/w:tc>/g, ' | ')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      }

      const advance = compressedSize > 0 ? dataStart + compressedSize : offset + 4;
      offset = advance > offset ? advance : offset + 4;
    } else {
      offset += 1;
    }
  }
  return '';
}

/**
 * 零依赖轻量解析 .pdf 中的可见文字流（兼容常见 FlateDecode 文本与明文文本对象）。
 */
export function extractTextFromPdf(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  const rawLatin = buf.toString('latin1');
  const chunks: string[] = [];

  const collectFromPdfOps = (streamText: string) => {
    // 匹配 (text) Tj 或 [(a) -10 (b)] TJ
    const matches = streamText.match(/\((?:\\.|[^\\()])*\)\s*Tj|\[[^\]]*\]\s*TJ/g);
    if (!matches) return;
    for (const m of matches) {
      const innerParts = m.match(/\((?:\\.|[^\\()])*\)/g) || [];
      const joined = innerParts
        .map((p) =>
          p
            .slice(1, -1)
            .replace(/\\n/g, '\n')
            .replace(/\\r/g, '')
            .replace(/\\([()\\])/g, '$1'),
        )
        .join('');
      if (joined.trim()) chunks.push(joined.trim());
    }
  };

  // 先扫描流块并尝试 zlib 解压
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRe.exec(rawLatin)) !== null) {
    const bodyLatin = match[1];
    const bodyBuf = Buffer.from(bodyLatin, 'latin1');
    try {
      const inflated = zlib.inflateSync(bodyBuf).toString('utf8');
      collectFromPdfOps(inflated);
    } catch {
      collectFromPdfOps(bodyLatin);
    }
  }

  // 再补充扫描可能存在的 UTF-8 中文片段
  const text = chunks.join('\n').trim();
  if (text.length >= 8) return text.slice(0, 12000);

  const utf8Readable = buf
    .toString('utf8')
    .match(/[\u4e00-\u9fa5A-Za-z0-9¥￥.,:：/+\-_ ]{6,}/g);
  return (utf8Readable || []).slice(0, 80).join('\n').slice(0, 8000);
}

/**
 * 从纯文本中解析出一条结构化手机壳知识条目。
 */
function parseStructuredItemFromText(params: {
  sourceId: string;
  sourceFile: string;
  sourceKind: KnowledgeItem['sourceKind'];
  fallbackName: string;
  fallbackStyleCode?: string;
  rawText: string;
  imagePaths?: string[];
  extraColors?: string[];
  catalog: DeviceModel[];
}): Omit<KnowledgeItem, 'id' | 'createdAt' | 'updatedAt'> {
  const {
    sourceId,
    sourceFile,
    sourceKind,
    fallbackName,
    fallbackStyleCode,
    rawText,
    imagePaths = [],
    extraColors = [],
    catalog,
  } = params;

  const combined = `${fallbackName}\n${extraColors.join(' ')}\n${rawText}`;
  const styleCodeMatch =
    rawText.match(/(?:款号|编号|货号|型号编码)[：:\s]*([A-Za-z0-9_-]{2,20})/i) ||
    fallbackName.match(/^([A-Za-z0-9-]{2,16})[_\-\s]+/);
  const styleCode = (
    fallbackStyleCode ||
    styleCodeMatch?.[1] ||
    normalizeCodeToken(fallbackName, 'KB')
  ).toUpperCase();

  const nameMatch = rawText.match(/(?:品名|款名|名称|产品名|标题)[：:\s]*([^\n\r]{2,50})/);
  const name = (nameMatch?.[1]?.trim() || fallbackName || styleCode).slice(0, 60);

  const expandedModels = expandShorthandModelText(combined);
  const { matchedModels: matched, unregisteredModels: unregistered } =
    matchModelsAgainstCatalog({
      candidates: expandedModels.map((m) => ({
        rawText: m,
        source: 'text' as const,
        confidence: 0.9,
      })),
      catalog,
    });
  const models = Array.from(
    new Set([
      ...matched.map((m) => m.modelName),
      ...unregistered.map((m) => m.modelName),
    ]),
  );

  const brand =
    inferBrandFromText(combined) ||
    matched[0]?.brand ||
    '通用';

  const material =
    matchPatterns(combined, MATERIAL_PATTERNS)[0] ||
    rawText.match(/(?:材质|质地)[：:\s]*([^\n\r,，;；]{2,20})/)?.[1]?.trim() ||
    '';
  const craft = matchPatterns(combined, CRAFT_PATTERNS);
  const styles = matchPatterns(combined, STYLE_PATTERNS);
  const colors = Array.from(
    new Set([...extraColors, ...matchPatterns(combined, COLOR_PATTERNS)]),
  );
  const sellingPoints = matchPatterns(combined, SELLING_POINT_PATTERNS);

  const costPrice = extractNumbersByLabels(
    rawText,
    /(?:拿货价|成本价|进货价|供货价|出厂价|批发价)[：:\s¥￥]*(\d+(?:\.\d{1,2})?)/i,
  );
  const suggestedPrice = extractNumbersByLabels(
    rawText,
    /(?:建议零售价|建议拼单价|建议售价|拼单价|售价|指导价)[：:\s¥￥]*(\d+(?:\.\d{1,2})?)/i,
  );

  const attributes: Record<string, string> = {};
  const brandAttrMap: Record<string, string> = {
    苹果: 'Apple/苹果',
    华为: 'HUAWEI/华为',
    小米: 'Xiaomi/小米',
    红米: 'Redmi/红米',
    OPPO: 'OPPO',
    vivo: 'vivo',
    iQOO: 'iQOO',
    荣耀: 'HONOR/荣耀',
    三星: 'Samsung/三星',
    一加: 'OnePlus/一加',
  };
  if (brand && brand !== '通用') {
    attributes['适用手机品牌'] = brandAttrMap[brand] || brand;
  }
  if (material) attributes['材质'] = material;
  if (styles.length > 0) attributes['风格'] = styles.slice(0, 2).join('/');
  if (craft.length > 0 || sellingPoints.length > 0) {
    attributes['流行元素'] = [...craft, ...sellingPoints].slice(0, 3).join('/');
  }

  // 提取文中的显式 “键：值” 属性行
  const kvLines = rawText.split(/\r?\n/);
  for (const line of kvLines) {
    const kv = line.match(
      /^(适用手机品牌|保护套质地|材质|款式|风格|流行元素|功能|是否支持磁吸|适用人群|产地)[：:\s]+(.{1,40})$/,
    );
    if (kv) {
      attributes[kv[1].trim()] = kv[2].trim();
    }
  }

  const tags = Array.from(
    new Set([brand, material, ...styles, ...craft.slice(0, 2)].filter(Boolean)),
  );

  return {
    sourceId,
    sourceFile,
    sourceKind,
    styleCode,
    name,
    brand,
    models,
    colors,
    material,
    craft,
    styles,
    sellingPoints,
    attributes,
    costPrice,
    suggestedPrice,
    imagePaths,
    rawText: rawText.slice(0, 6000),
    tags,
    enabled: true,
  };
}

function parseSpreadsheetToItems(params: {
  filePath: string;
  sourceId: string;
  catalog: DeviceModel[];
}): Array<Omit<KnowledgeItem, 'id' | 'createdAt' | 'updatedAt'>> {
  const { filePath, sourceId, catalog } = params;
  const results: Array<Omit<KnowledgeItem, 'id' | 'createdAt' | 'updatedAt'>> = [];
  const wb = XLSX.readFile(filePath);
  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const pick = (...keys: string[]): string => {
        for (const k of keys) {
          if (row[k] !== undefined && row[k] !== null && String(row[k]).trim()) {
            return String(row[k]).trim();
          }
        }
        return '';
      };

      const styleCode = pick('款号', '货号', '编号', 'styleCode', 'SKU', '编码');
      const name = pick('品名', '款式名', '商品名称', '名称', '标题', 'name', 'title');
      if (!styleCode && !name) continue;

      const modelsRaw = pick('适用机型', '适配机型', '机型', '型号', 'models');
      const colorsRaw = pick('颜色', '颜色分类', '款式颜色', '规格', 'colors');
      const materialRaw = pick('材质', '保护套质地', '质地', 'material');
      const styleRaw = pick('风格', 'style');
      const sellingRaw = pick('卖点', '核心卖点', '产品卖点', '备注', '介绍', '描述', 'notes');
      const brandRaw = pick('品牌', '适用品牌', '适用手机品牌', 'brand');
      const costRaw = pick('拿货价', '成本价', '进货价', '供货价', '出厂价', 'costPrice', 'cost');
      const priceRaw = pick('建议售价', '拼单价', '建议拼单价', '基准价', '价格', 'suggestedPrice', 'price');

      const rawSummary = Object.entries(row)
        .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
        .map(([k, v]) => `${k}: ${String(v).trim()}`)
        .join('\n');

      const extraColors = colorsRaw
        ? colorsRaw
            .split(/[,，、/|；;\s]+/)
            .map((s) => s.trim())
            .filter((s) => s.length >= 1 && s.length <= 20)
        : [];

      const parsed = parseStructuredItemFromText({
        sourceId,
        sourceFile: `${filePath}#${sheetName}:${i + 2}`,
        sourceKind: 'spreadsheet',
        fallbackName: name || styleCode,
        fallbackStyleCode: styleCode || undefined,
        rawText: [
          brandRaw ? `适用手机品牌: ${brandRaw}` : '',
          modelsRaw ? `适用机型: ${modelsRaw}` : '',
          materialRaw ? `材质: ${materialRaw}` : '',
          styleRaw ? `风格: ${styleRaw}` : '',
          sellingRaw ? `卖点: ${sellingRaw}` : '',
          rawSummary,
        ]
          .filter(Boolean)
          .join('\n'),
        extraColors,
        catalog,
      });

      const costNum = Number(costRaw.replace(/[^\d.]/g, ''));
      const priceNum = Number(priceRaw.replace(/[^\d.]/g, ''));

      // 保留表格里自定义的属性列
      const attrs = { ...parsed.attributes };
      if (brandRaw) attrs['适用手机品牌'] = brandRaw;
      if (materialRaw) attrs['材质'] = materialRaw;
      if (styleRaw) attrs['风格'] = styleRaw;
      for (const attrKey of ['保护套质地', '款式', '流行元素', '功能', '是否支持磁吸', '适用人群', '产地']) {
        const val = pick(attrKey);
        if (val) attrs[attrKey] = val;
      }

      results.push({
        ...parsed,
        styleCode: styleCode ? styleCode.toUpperCase() : parsed.styleCode,
        name: name || parsed.name,
        brand: brandRaw ? inferBrandFromText(brandRaw) || brandRaw : parsed.brand,
        material: materialRaw || parsed.material,
        sellingPoints: sellingRaw
          ? Array.from(
              new Set([
                ...sellingRaw
                  .split(/[,，、;；\n]+/)
                  .map((s) => s.trim())
                  .filter((s) => s.length >= 2 && s.length <= 30),
                ...parsed.sellingPoints,
              ]),
            )
          : parsed.sellingPoints,
        attributes: attrs,
        costPrice:
          costRaw && Number.isFinite(costNum) && costNum > 0
            ? Math.round(costNum * 100) / 100
            : parsed.costPrice,
        suggestedPrice:
          priceRaw && Number.isFinite(priceNum) && priceNum > 0
            ? Math.round(priceNum * 100) / 100
            : parsed.suggestedPrice,
      });
    }
  }
  return results;
}

function listImagesRecursiveLimited(dirPath: string, maxDepth = 2): {
  allImages: string[];
  skuLabels: string[];
} {
  const allImages: string[] = [];
  const skuLabels: string[] = [];

  const walk = (cur: string, depth: number, inSkuDir: boolean) => {
    if (depth > maxDepth || !fs.existsSync(cur)) return;
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (IGNORE_DIRS.has(entry.name.toLowerCase())) continue;
        const lower = entry.name.toLowerCase();
        const isSku =
          inSkuDir ||
          ['sku', 'sku图', '款式', '款式图', '颜色', '颜色图', '02_sku'].includes(lower);
        walk(path.join(cur, entry.name), depth + 1, isSku);
      } else if (entry.isFile() && IMAGE_EXTS.has(path.extname(entry.name).toLowerCase())) {
        const full = path.join(cur, entry.name);
        allImages.push(full);
        const base = path.basename(entry.name, path.extname(entry.name));
        if (
          inSkuDir ||
          /^(sku_|款式_|颜色_)/i.test(base)
        ) {
          const cleaned = base.replace(/^(sku_|款式_|颜色_|\d+[._-])/i, '').trim();
          if (cleaned) skuLabels.push(cleaned);
        }
      }
    }
  };

  walk(dirPath, 0, false);
  return { allImages: allImages.slice(0, 12), skuLabels: Array.from(new Set(skuLabels)) };
}

/**
 * 递归导入本地手机壳资料文件夹到知识库，全格式兼容：
 * - 表格 (.xlsx/.xls/.csv)
 * - 文档 (.txt/.md/.json/.docx/.pdf)
 * - 一款一文件夹手机壳图片素材（可选开启视觉 AI 辅助补全）
 */
export async function importKnowledgeFolder(params: {
  repo: Repository;
  rootDir: string;
  name?: string;
  useVisionAi?: boolean;
}): Promise<{
  source: KnowledgeSource;
  items: KnowledgeItem[];
  summary: {
    scannedFiles: number;
    spreadsheets: number;
    documents: number;
    productFolders: number;
    importedItems: number;
    skippedCount: number;
  };
  skippedFiles: Array<{ filePath: string; fileName: string; reason: string }>;
}> {
  const { repo, useVisionAi = false } = params;
  const rootDir = cleanLocalDir(params.rootDir);
  if (!rootDir || !fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
    throw new Error(`知识库文件夹不存在或不可访问: ${rootDir}`);
  }

  const catalog = repo.listDeviceModels();
  const source = repo.saveKnowledgeSource({
    name: params.name?.trim() || path.basename(rootDir) || '手机壳知识库',
    rootDir,
    fileCount: 0,
    itemCount: 0,
    useVisionAi,
    lastSyncedAt: null,
    lastError: null,
  });

  // 重新同步时先清空该目录源旧条目，避免重复堆积
  repo.deleteKnowledgeItemsBySource(source.id);

  let scannedFiles = 0;
  let spreadsheets = 0;
  let documents = 0;
  let productFolders = 0;
  const collected: Array<Omit<KnowledgeItem, 'id' | 'createdAt' | 'updatedAt'>> = [];
  const consumedFiles = new Set<string>();
  const skippedFiles: Array<{ filePath: string; fileName: string; reason: string }> = [];

  const isProductFolder = (dirPath: string): boolean => {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    const subDirs = entries.filter((e) => e.isDirectory()).map((e) => e.name.toLowerCase());
    if (
      subDirs.some((n) =>
        ['主图', 'main', 'sku', 'sku图', '款式', '颜色', '详情', '详情图', 'detail'].includes(n),
      )
    ) {
      return true;
    }
    const imgCount = entries.filter(
      (e) => e.isFile() && IMAGE_EXTS.has(path.extname(e.name).toLowerCase()),
    ).length;
    const childDirCount = entries.filter(
      (e) => e.isDirectory() && !IGNORE_DIRS.has(e.name.toLowerCase()),
    ).length;
    return imgCount >= 1 && childDirCount === 0 && path.resolve(dirPath) !== path.resolve(rootDir);
  };

  const walkDir = async (dirPath: string, depth: number) => {
    if (depth > 4) return;
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });

    // 检查当前目录是否为「一款一文件夹」手机壳素材目录
    if (path.resolve(dirPath) !== path.resolve(rootDir) && isProductFolder(dirPath)) {
      productFolders++;
      const folderName = path.basename(dirPath);
      const { allImages, skuLabels } = listImagesRecursiveLimited(dirPath, 2);
      scannedFiles += allImages.length;

      // 合并该款式文件夹内的伴随文本文件
      const localTexts: string[] = [];
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const full = path.join(dirPath, entry.name);
        const ext = path.extname(entry.name).toLowerCase();
        if (TEXT_DOC_EXTS.has(ext)) {
          consumedFiles.add(path.resolve(full));
          scannedFiles++;
          try {
            localTexts.push(fs.readFileSync(full, 'utf8'));
          } catch {
            // 忽略不可读文件
          }
        } else if (ext === '.docx') {
          consumedFiles.add(path.resolve(full));
          scannedFiles++;
          try {
            localTexts.push(extractTextFromDocx(full));
          } catch {
            // 忽略异常 docx
          }
        }
      }

      const styleMatch = folderName.match(/^([A-Za-z0-9-]+)[_\-\s]+(.+)$/);
      const parsed = parseStructuredItemFromText({
        sourceId: source.id,
        sourceFile: dirPath,
        sourceKind: 'folder_product',
        fallbackName: styleMatch ? styleMatch[2].trim() : folderName,
        fallbackStyleCode: styleMatch ? styleMatch[1].toUpperCase() : undefined,
        rawText: [folderName, ...localTexts].filter(Boolean).join('\n'),
        imagePaths: allImages,
        extraColors: skuLabels,
        catalog,
      });

      // 可选：启用视觉 AI 对图片文件夹做二次视觉特征补全（避免循环导入，动态引入）
      if (useVisionAi && allImages.length > 0) {
        try {
          const { recognizePhoneCase } = await import('./caseRecognizer.js');
          const rec = await recognizePhoneCase({
            repo,
            catalogOverride: catalog,
            input: {
              images: allImages.slice(0, 2).map((fp) => ({ filePath: fp })),
              folderName,
              text: localTexts.join('\n'),
              skipKnowledgeLookup: true,
            },
          });
          parsed.brand = rec.detectedBrand || parsed.brand;
          parsed.material = rec.material || parsed.material;
          parsed.models = Array.from(
            new Set([
              ...parsed.models,
              ...rec.matchedModels.map((m) => m.modelName),
              ...rec.unregisteredModels.map((m) => m.modelName),
            ]),
          );
          parsed.colors = Array.from(new Set([...parsed.colors, ...rec.colors]));
          parsed.craft = Array.from(new Set([...parsed.craft, ...rec.craft]));
          parsed.styles = Array.from(new Set([...parsed.styles, ...rec.style]));
          parsed.sellingPoints = Array.from(
            new Set([...parsed.sellingPoints, ...rec.sellingPoints, ...rec.features]),
          );
          parsed.attributes = {
            ...rec.suggestedAttributes,
            ...parsed.attributes,
          };
        } catch {
          // 视觉 AI 异常不阻断本地导入
        }
      }

      collected.push(parsed);
      return;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name.startsWith('~$')) continue;
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        if (IGNORE_DIRS.has(entry.name.toLowerCase())) continue;
        await walkDir(fullPath, depth + 1);
        continue;
      }
      if (!entry.isFile() || consumedFiles.has(path.resolve(fullPath))) continue;

      const ext = path.extname(entry.name).toLowerCase();
      if (SPREADSHEET_EXTS.has(ext)) {
        scannedFiles++;
        spreadsheets++;
        try {
          const rows = parseSpreadsheetToItems({
            filePath: fullPath,
            sourceId: source.id,
            catalog,
          });
          if (rows.length === 0) {
            skippedFiles.push({
              filePath: fullPath,
              fileName: entry.name,
              reason: '表格中未解析出有效商品行',
            });
          } else {
            collected.push(...rows);
          }
        } catch (err) {
          skippedFiles.push({
            filePath: fullPath,
            fileName: entry.name,
            reason: `表格解析失败：${err instanceof Error ? err.message : String(err)}`,
          });
        }
      } else if (TEXT_DOC_EXTS.has(ext)) {
        scannedFiles++;
        documents++;
        try {
          const content = fs.readFileSync(fullPath, 'utf8').trim();
          if (!content) {
            skippedFiles.push({
              filePath: fullPath,
              fileName: entry.name,
              reason: '文件内容为空',
            });
            continue;
          }
          if (ext === '.json') {
            const jsonData = JSON.parse(content) as unknown;
            const list = Array.isArray(jsonData) ? jsonData : [jsonData];
            for (const obj of list) {
              if (!obj || typeof obj !== 'object') continue;
              const rec = obj as Record<string, unknown>;
              const rawText = JSON.stringify(rec, null, 2);
              const parsed = parseStructuredItemFromText({
                sourceId: source.id,
                sourceFile: fullPath,
                sourceKind: 'document',
                fallbackName: String(rec.name || rec.title || path.basename(entry.name, ext)),
                fallbackStyleCode: rec.styleCode ? String(rec.styleCode) : undefined,
                rawText,
                catalog,
              });
              collected.push(parsed);
            }
          } else {
            // Markdown / TXT 按 "## " 或 "---" 支持拆分为多款，否则整份作为一条知识
            const sections = content
              .split(/\n(?=##\s+|\-{3,}\n)/)
              .map((s) => s.trim())
              .filter((s) => s.length >= 10);
            const parts = sections.length > 1 ? sections : [content];
            for (let idx = 0; idx < parts.length; idx++) {
              const sec = parts[idx];
              const heading =
                sec.match(/^#+\s+(.+)/)?.[1]?.trim() ||
                path.basename(entry.name, ext) + (parts.length > 1 ? `_${idx + 1}` : '');
              collected.push(
                parseStructuredItemFromText({
                  sourceId: source.id,
                  sourceFile: fullPath,
                  sourceKind: 'document',
                  fallbackName: heading,
                  rawText: sec,
                  catalog,
                }),
              );
            }
          }
        } catch (err) {
          skippedFiles.push({
            filePath: fullPath,
            fileName: entry.name,
            reason: `文本解析失败：${err instanceof Error ? err.message : String(err)}`,
          });
        }
      } else if (RICH_DOC_EXTS.has(ext)) {
        scannedFiles++;
        documents++;
        try {
          const content =
            ext === '.docx'
              ? extractTextFromDocx(fullPath)
              : extractTextFromPdf(fullPath);
          const fallbackText =
            content ||
            `未能从 ${entry.name} 提取纯文本（可能为扫描版 PDF），可转换为图片目录后开启视觉 AI 识别。`;
          collected.push(
            parseStructuredItemFromText({
              sourceId: source.id,
              sourceFile: fullPath,
              sourceKind: 'document',
              fallbackName: path.basename(entry.name, ext),
              rawText: fallbackText,
              catalog,
            }),
          );
        } catch (err) {
          skippedFiles.push({
            filePath: fullPath,
            fileName: entry.name,
            reason: `文档解析失败：${err instanceof Error ? err.message : String(err)}`,
          });
        }
      } else if (!IMAGE_EXTS.has(ext)) {
        skippedFiles.push({
          filePath: fullPath,
          fileName: entry.name,
          reason: `不支持的文件格式（${ext || '无扩展名'}）`,
        });
      }
    }
  };

  await walkDir(rootDir, 0);

  const savedItems: KnowledgeItem[] = [];
  for (const draft of collected) {
    savedItems.push(repo.saveKnowledgeItem(draft));
  }

  const updatedSource = repo.saveKnowledgeSource({
    ...source,
    fileCount: scannedFiles,
    itemCount: savedItems.length,
    useVisionAi,
    lastSyncedAt: new Date().toISOString(),
    lastError: null,
  });

  return {
    source: updatedSource,
    items: savedItems,
    summary: {
      scannedFiles,
      spreadsheets,
      documents,
      productFolders,
      importedItems: savedItems.length,
      skippedCount: skippedFiles.length,
    },
    skippedFiles,
  };
}

/**
 * 检索知识库中与当前手机壳上下文最相关的参考条目（供 AI 识图、AI 写标题与属性补全 RAG 使用）。
 */
export function searchRelevantKnowledge(params: {
  repo: Repository;
  queryText?: string;
  styleCode?: string;
  brand?: string;
  limit?: number;
}): {
  items: KnowledgeItem[];
  refs: KnowledgeMatchRef[];
} {
  const { repo, queryText = '', styleCode = '', brand = '', limit = 3 } = params;
  const all = repo.listKnowledgeItems({ enabledOnly: true });
  if (all.length === 0) return { items: [], refs: [] };

  const queryLower = `${styleCode} ${queryText} ${brand}`.toLowerCase();
  const cleanCode = styleCode.trim().toLowerCase();
  // 切分出有意义的中文词/英文词片段
  const tokens = Array.from(
    new Set(
      (queryLower.match(/[\u4e00-\u9fa5]{2,6}|[a-z0-9]{2,12}/g) || []).filter(
        (tk) => !['手机壳', '保护套', '适用', '新款', '防摔', 'jpg', 'png', 'webp'].includes(tk),
      ),
    ),
  );

  const scored: Array<{ item: KnowledgeItem; score: number; reasons: string[] }> = [];

  for (const item of all) {
    let score = 0;
    const reasons: string[] = [];
    const itemCode = item.styleCode.trim().toLowerCase();
    const itemNameLower = item.name.toLowerCase();
    const haystack = [
      item.styleCode,
      item.name,
      item.brand,
      item.material,
      item.models.join(' '),
      item.colors.join(' '),
      item.sellingPoints.join(' '),
      item.styles.join(' '),
      item.tags.join(' '),
      item.rawText.slice(0, 600),
    ]
      .join(' ')
      .toLowerCase();

    if (cleanCode && itemCode && cleanCode === itemCode) {
      score += 120;
      reasons.push(`款号精确命中 ${item.styleCode}`);
    } else if (itemCode && itemCode.length >= 3 && queryLower.includes(itemCode)) {
      score += 80;
      reasons.push(`文案包含款号 ${item.styleCode}`);
    }

    if (itemNameLower.length >= 2 && queryLower.includes(itemNameLower)) {
      score += 45;
      reasons.push(`品名命中「${item.name}」`);
    }

    if (brand && item.brand && item.brand !== '通用' && item.brand === brand) {
      score += 14;
      reasons.push(`品牌一致(${item.brand})`);
    }

    let tokenHits = 0;
    for (const tk of tokens) {
      if (haystack.includes(tk)) {
        tokenHits++;
        score += tk.length >= 3 ? 10 : 6;
      }
    }
    if (tokenHits > 0) {
      reasons.push(`命中 ${tokenHits} 个特征词`);
    }

    if (score >= 16) {
      scored.push({ item, score, reasons });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, limit);
  return {
    items: top.map((s) => s.item),
    refs: top.map((s) => ({
      itemId: s.item.id,
      styleCode: s.item.styleCode,
      name: s.item.name,
      brand: s.item.brand,
      score: s.score,
      matchedReasons: s.reasons,
    })),
  };
}

/**
 * 将知识库条目转为待上架商品并写入工作台。
 */
export async function createProductsFromKnowledgeItems(params: {
  repo: Repository;
  itemIds: string[];
  templateId?: string | null;
  attributeTemplateId?: string | null;
  colorTemplateId?: string | null;
  colorApplyMode?: ColorApplyMode;
  priceTemplateId?: string | null;
  targetShopId?: string | null;
  fitMode?: ImageFitMode;
}): Promise<ProductItem[]> {
  const {
    repo,
    itemIds,
    templateId,
    attributeTemplateId,
    colorTemplateId,
    colorApplyMode,
    priceTemplateId,
    targetShopId,
    fitMode = 'white',
  } = params;

  const catalog = repo.listDeviceModels();
  const created: ProductItem[] = [];

  for (const id of itemIds) {
    const kb = repo.getKnowledgeItem(id);
    if (!kb) continue;

    const validImages = kb.imagePaths
      .filter((p) => fs.existsSync(p))
      .slice(0, 6)
      .map((localPath, idx) => ({
        fileName: path.basename(localPath),
        localPath,
        role: (idx < 3 ? 'main' : 'detail') as 'main' | 'detail',
      }));

    // 匹配知识库里的适用机型到标准机型 ID
    const matchedRes = matchModelsAgainstCatalog({
      candidates: kb.models.map((m) => ({
        rawText: m,
        source: 'text' as const,
        confidence: 0.92,
      })),
      catalog,
    });
    const selectedModelIds = matchedRes.matchedModels
      .map((m) => m.modelId)
      .filter((mid): mid is string => Boolean(mid));

    const prod = await createQuickProduct({
      repo,
      input: {
        images: validImages,
        text: [
          kb.name,
          kb.material,
          kb.models.join(' '),
          kb.sellingPoints.join(' '),
          kb.rawText.slice(0, 400),
        ]
          .filter(Boolean)
          .join('\n'),
        productName: kb.name,
        styleCode: kb.styleCode || undefined,
        templateId: templateId ?? null,
        attributeTemplateId: attributeTemplateId ?? null,
        colorTemplateId: colorTemplateId ?? null,
        colorApplyMode,
        priceTemplateId: priceTemplateId ?? null,
        targetShopId: targetShopId ?? null,
        baseGroupPrice: kb.suggestedPrice ?? null,
        costPrice: kb.costPrice ?? null,
        selectedModelIds: selectedModelIds.length > 0 ? selectedModelIds : undefined,
        unregisteredModels: matchedRes.unregisteredModels,
        variantNames: kb.colors.length > 0 ? kb.colors : undefined,
        attributesOverride: kb.attributes,
        notes: [
          `来源知识库：${kb.name}`,
          kb.sellingPoints.length > 0 ? `核心卖点：${kb.sellingPoints.join('、')}` : '',
        ]
          .filter(Boolean)
          .join('；'),
        fitMode,
        autoRecognize: false,
        autoGenerateTitle: true,
        allowPartialDraft: true,
        knowledgeRefs: [
          {
            itemId: kb.id,
            styleCode: kb.styleCode,
            name: kb.name,
            brand: kb.brand,
            score: 100,
            matchedReasons: ['直接从知识库转入上架'],
          },
        ],
      },
    });
    created.push(prod);
  }

  return created;
}

/**
 * 从选中的知识库条目一键沉淀为「商品属性模板」。
 */
export function extractAttributeTemplateFromKnowledge(params: {
  repo: Repository;
  itemIds: string[];
  name?: string;
}): AttributeTemplate {
  const items = params.itemIds
    .map((id) => params.repo.getKnowledgeItem(id))
    .filter((x): x is KnowledgeItem => Boolean(x));
  if (items.length === 0) {
    throw new Error('请至少选择一条知识库记录');
  }

  const mergedAttrs: Record<string, string> = {};
  for (const it of items) {
    for (const [k, v] of Object.entries(it.attributes || {})) {
      if (k.trim() && String(v).trim() && !mergedAttrs[k.trim()]) {
        mergedAttrs[k.trim()] = String(v).trim();
      }
    }
    if (!mergedAttrs['材质'] && it.material) mergedAttrs['材质'] = it.material;
    if (!mergedAttrs['风格'] && it.styles.length > 0) {
      mergedAttrs['风格'] = it.styles.slice(0, 2).join('/');
    }
    if (!mergedAttrs['流行元素'] && it.sellingPoints.length > 0) {
      mergedAttrs['流行元素'] = it.sellingPoints.slice(0, 3).join('/');
    }
  }

  return params.repo.saveAttributeTemplate({
    name: params.name?.trim() || `${items[0].name} - 提取属性模板`,
    description: `由知识库 ${items.length} 条手机壳资料自动提取生成`,
    brandHint: items[0].brand || '',
    fields: Object.entries(mergedAttrs).map(([key, value]) => ({
      key,
      value,
      required: ['适用手机品牌', '材质', '保护套质地'].includes(key),
      inputType: 'select' as const,
    })),
  });
}

/**
 * 从选中的知识库条目一键沉淀为「产品颜色模板」。
 */
export function extractColorTemplateFromKnowledge(params: {
  repo: Repository;
  itemIds: string[];
  name?: string;
}): ColorTemplate {
  const items = params.itemIds
    .map((id) => params.repo.getKnowledgeItem(id))
    .filter((x): x is KnowledgeItem => Boolean(x));
  if (items.length === 0) {
    throw new Error('请至少选择一条知识库记录');
  }

  const colorHexMap: Array<[RegExp, string]> = [
    [/黑/, '#1e293b'],
    [/白|奶/, '#f8f5ee'],
    [/粉/, '#f9a8d4'],
    [/蓝/, '#7dd3fc'],
    [/紫/, '#c4b5fd'],
    [/绿/, '#86efac'],
    [/棕|咖|焦糖/, '#92400e'],
    [/灰|钛/, '#64748b'],
    [/红/, '#dc2626'],
    [/金/, '#eab308'],
    [/透明/, '#e2e8f0'],
  ];

  const allColors = Array.from(
    new Set(items.flatMap((it) => it.colors).map((c) => c.trim()).filter(Boolean)),
  );
  if (allColors.length === 0) {
    throw new Error('所选知识库条目未包含颜色信息');
  }

  return params.repo.saveColorTemplate({
    name: params.name?.trim() || `${items[0].name} - 提取颜色模板`,
    description: `由知识库 ${items.length} 条记录自动沉淀（共 ${allColors.length} 个颜色）`,
    defaultApplyMode: 'match_existing',
    items: allColors.map((c, idx) => ({
      id: `ci-${crypto.randomUUID().slice(0, 6)}`,
      name: c,
      aliases: [c],
      code: normalizeCodeToken(c, `C${idx + 1}`),
      hexColor: colorHexMap.find(([re]) => re.test(c))?.[1] || '#94a3b8',
      priceDelta: /磁吸/.test(c) ? 5 : /支架/.test(c) ? 4 : 0,
      defaultImagePath: null,
      enabled: true,
      sortOrder: (idx + 1) * 10,
    })),
    addons: [],
  });
}

/**
 * 从选中的知识库条目一键沉淀为「价格模板」。
 */
export function extractPriceTemplateFromKnowledge(params: {
  repo: Repository;
  itemIds: string[];
  name?: string;
}): PriceTemplate {
  const items = params.itemIds
    .map((id) => params.repo.getKnowledgeItem(id))
    .filter((x): x is KnowledgeItem => Boolean(x));
  if (items.length === 0) {
    throw new Error('请至少选择一条知识库记录');
  }

  const costs = items
    .map((i) => i.costPrice)
    .filter((v): v is number => v !== null && v > 0);
  const prices = items
    .map((i) => i.suggestedPrice)
    .filter((v): v is number => v !== null && v > 0);

  const avgCost =
    costs.length > 0
      ? Math.round((costs.reduce((a, b) => a + b, 0) / costs.length) * 100) / 100
      : 5.5;
  const avgPrice =
    prices.length > 0
      ? Math.round((prices.reduce((a, b) => a + b, 0) / prices.length) * 100) / 100
      : Math.round((avgCost * 2.5 + 3) * 100) / 100;

  return params.repo.savePriceTemplate({
    name: params.name?.trim() || `${items[0].name} - 提取价格模板`,
    description: `由知识库 ${items.length} 条记录自动推算生成`,
    pricingMode: costs.length > 0 ? 'cost_formula' : 'fixed_base',
    baseGroupPrice: avgPrice,
    defaultCostPrice: avgCost,
    shippingCost: 2.5,
    costFormulaType: 'margin',
    markupMultiplier: 2.3,
    fixedProfit: 2,
    targetMarginRate: 0.36,
    platformFeeRate: 0.05,
    singlePriceMode: 'fixed_add',
    singlePriceValue: 6,
    marketPriceMode: 'multiplier',
    marketPriceValue: 2.2,
    useModelDefaultDelta: true,
    modelTierRules: [
      { keyword: 'Pro Max', priceDelta: 1 },
      { keyword: '17', priceDelta: 2 },
    ],
    variantPriceRules: [
      { keyword: '磁吸', priceDelta: 5, codeSuffix: 'MAG' },
      { keyword: '支架', priceDelta: 4, codeSuffix: 'STD' },
    ],
    endingRule: 'dot8',
    defaultStock: 999,
  });
}

/**
 * 一键生成知识库示例手机壳资料目录（包含报价 Excel + 卖点 Markdown 文档 + 一款一文件夹图片）。
 */
export async function generateSampleKnowledgeMaterials(
  targetDir: string,
): Promise<string> {
  const dir = cleanLocalDir(targetDir);
  fs.mkdirSync(dir, { recursive: true });

  // 1) 供货商报价单 Excel
  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet([
    {
      款号: 'SUP-901',
      品名: '冰感液态硅胶磁吸全包壳',
      适用手机品牌: 'Apple/苹果',
      适用机型: '17pm/17p/16pm/16p/15pm/15',
      颜色: '暗夜黑、奶油白、樱花粉、海盐蓝、香芋紫',
      材质: '液态硅胶',
      保护套质地: '液态硅胶',
      风格: '简约/高级感',
      卖点: '内置N52强磁环、精孔全包镜头、亲肤防指纹、四角隐形气囊防摔',
      拿货价: 5.8,
      建议拼单价: 18.8,
    },
    {
      款号: 'SUP-902',
      品名: '华为商务素皮360度旋转支架磁吸壳',
      适用手机品牌: 'HUAWEI/华为',
      适用机型: 'Mate70Pro/Mate70/Mate60Pro/Pura70Pro',
      颜色: '商务曜石黑、美拉德焦糖棕、钛金属灰、墨玉深绿',
      材质: '素皮+PC背板',
      保护套质地: '仿皮/素皮',
      风格: '商务/轻奢',
      卖点: '360度合金旋转支架、支持磁吸车载与无线充、内里超纤植绒不伤机',
      拿货价: 9.2,
      建议拼单价: 28.9,
    },
  ]);
  XLSX.utils.book_append_sheet(wb, sheet, '手机壳供货清单');
  XLSX.writeFile(wb, path.join(dir, '供货商手机壳选品报价单.xlsx'));

  // 2) 产品卖点 Markdown 文档
  const md = [
    '## SUP-903 高清抗黄亚克力气囊裸机壳',
    '款号: SUP-903',
    '适用手机品牌: Apple/苹果',
    '适用机型: iPhone 16 Pro Max / iPhone 16 Pro / iPhone 15 Pro Max / iPhone 14 Pro',
    '材质: 亚克力+TPU软边',
    '保护套质地: 亚克力',
    '风格: 裸机极简',
    '颜色: 高清全透明、透黑防摔款、高清透明磁吸款',
    '拿货价: 3.2',
    '建议拼单价: 12.9',
    '核心卖点: 德国拜耳抗黄颗粒持久不发黄，高透裸机质感，四角微气囊防摔，高出镜头0.5mm精孔保护。',
  ].join('\n');
  fs.writeFileSync(path.join(dir, '透明爆款卖点手册.md'), md, 'utf8');

  // 3) 一款一文件夹图片资料
  const prodDir = path.join(dir, 'SUP-904_奶油波点小熊立体壳');
  const skuDir = path.join(prodDir, 'sku图');
  fs.mkdirSync(skuDir, { recursive: true });
  fs.writeFileSync(
    path.join(prodDir, '产品说明.txt'),
    '款号: SUP-904\n适用机型: 苹果13-16全系\n材质: TPU软壳\n拿货价: 4.6\n建议拼单价: 16.8\n卖点: 立体波点小熊浮雕，可配同色手腕挂绳，四角防摔气囊。',
    'utf8',
  );

  const mkImg = async (outPath: string, r: number, g: number, b: number) => {
    await sharp({
      create: { width: 800, height: 800, channels: 3, background: { r, g, b } },
    })
      .jpeg({ quality: 85 })
      .toFile(outPath);
  };
  await mkImg(path.join(prodDir, '主图01.jpg'), 245, 232, 215);
  await mkImg(path.join(skuDir, '奶油白小熊.jpg'), 248, 244, 236);
  await mkImg(path.join(skuDir, '樱花粉小熊_挂绳.jpg'), 249, 198, 212);

  return dir;
}
