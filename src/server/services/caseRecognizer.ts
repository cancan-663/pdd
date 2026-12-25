import path from 'node:path';
import type {
  CaseRecognitionResult,
  DeviceModel,
  RecognizedModelMatch,
} from '../../shared/types.js';
import type { Repository } from '../db/database.js';
import {
  extractJsonFromAiText,
  invokeAiModel,
  type AiImageInput,
} from './connectors/aiGateway.js';
import { dispatchHttpConnectorsByRole } from './connectors/httpConnector.js';
import {
  expandShorthandModelText,
  inferBrandFromText,
  matchModelsAgainstCatalog,
} from './modelMatcher.js';
import { searchRelevantKnowledge } from './knowledgeBase.js';

export interface RecognizeCaseInput {
  images?: AiImageInput[];
  text?: string;
  fileNames?: string[];
  folderName?: string;
  styleCode?: string;
  profileId?: string;
  skipKnowledgeLookup?: boolean;
}

interface AiRecognitionPayload {
  detectedBrand?: string;
  primaryModel?: string | null;
  candidateModels?: string[];
  ocrText?: string;
  cameraCutoutNote?: string;
  material?: string;
  craft?: string[];
  style?: string[];
  colors?: string[];
  features?: string[];
  sellingPoints?: string[];
  suggestedName?: string;
  suggestedAttributes?: Record<string, string>;
  confidence?: number;
  summary?: string;
}

const MATERIAL_RULES: Array<[RegExp, string, string]> = [
  [/液态硅胶|液态/, '液态硅胶', '硅胶/TPU'],
  [/硅胶/, '硅胶软壳', '硅胶'],
  [/素皮|皮纹|皮革|小羊皮|鳄鱼纹|仿皮/, '素皮', '仿皮'],
  [/亚克力|透明硬壳|pc硬壳|硬壳/, '亚克力透明硬壳', '亚克力/PC'],
  [/磨砂|肤感|半透/, '磨砂肤感', 'PC/磨砂'],
  [/电镀|镜面/, '电镀亮面', '电镀/TPU'],
  [/凯夫拉|芳纶|碳纤维/, '凯夫拉碳纤', '碳纤维/PC'],
  [/玻璃|钢化/, '钢化玻璃背板', '钢化玻璃'],
  [/tpu|软壳|气囊/, 'TPU防摔软壳', '硅胶/TPU'],
];

const FEATURE_RULES: Array<[RegExp, string]> = [
  [/磁吸|magsafe/i, '磁吸无线充'],
  [/支架|旋转支架|隐形支架/, '自带支架'],
  [/气囊|四角防摔|防摔/, '气囊防摔'],
  [/镜头全包|全包镜头|精孔|阶梯镜头/, '全包镜头保护'],
  [/挂绳|斜挎|手腕带|链条/, '配挂绳手腕带'],
  [/散热|镂空|冰感|超薄/, '轻薄散热'],
  [/不发黄|抗黄|透亮|高清/, '高清抗黄'],
  [/卡包|插卡|零钱包/, '多功能插卡'],
  [/腕带/, '防滑腕带'],
];

const STYLE_RULES: Array<[RegExp, string]> = [
  [/小熊|小猫|小狗|帕恰|库洛米|卡通|可爱|萌|公仔/, '可爱卡通'],
  [/ins|韩系|奶油|郁金香|碎花|格纹|蝴蝶结/, 'ins风简约'],
  [/商务|轻奢|极简|纯色|高级感/, '商务高级感'],
  [/潮牌|涂鸦|国潮|复古|美拉德|朋克/, '个性潮牌'],
  [/情侣|闺蜜/, '情侣网红'],
  [/透明|裸机/, '极简裸机感'],
];

const COLOR_RULES: Array<[RegExp, string]> = [
  [/透明|透亮|高清/, '透明'],
  [/奶油白|奶白|象牙白|白色|白/, '奶油白'],
  [/曜石黑|暗夜黑|酷黑|黑色|黑/, '经典黑'],
  [/樱花粉|芭比粉|蜜桃粉|粉色|粉/, '樱花粉'],
  [/海盐蓝|雾霾蓝|天蓝|克莱因蓝|蓝色|蓝/, '海盐蓝'],
  [/香芋紫|薰衣草|紫色|紫/, '香芋紫'],
  [/抹茶绿|牛油果|薄荷绿|绿色|绿/, '抹茶绿'],
  [/美拉德|焦糖|拿铁|棕色|咖色|咖/, '焦糖咖'],
  [/钛灰|远峰灰|银灰|高级灰|灰色|灰/, '钛灰色'],
  [/酒红|车厘子|中国红|红色|红/, '酒红色'],
  [/银色|电镀银|银/, '电镀银'],
  [/香槟金|金色|金/, '香槟金'],
];

function extractByRules(
  text: string,
  rules: Array<[RegExp, string]>,
): string[] {
  const hits: string[] = [];
  for (const [re, label] of rules) {
    if (re.test(text)) hits.push(label);
  }
  return Array.from(new Set(hits));
}

function buildLocalAttributes(params: {
  brand: string;
  material: string;
  texture: string;
  features: string[];
  styles: string[];
}): Record<string, string> {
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
  return {
    适用手机品牌: brandAttrMap[params.brand] || params.brand || '通用',
    材质: params.material || 'TPU软壳',
    保护套质地: params.texture || '硅胶/TPU',
    流行元素:
      params.features.slice(0, 3).join('/') || '全包镜头/气囊防摔',
    风格: params.styles.slice(0, 2).join('/') || '简约/高级感',
  };
}

/**
 * 手机壳复合识别引擎：
 * 1) 结合图片视觉特征（AI 视觉模型）+ 文本/文件名/OCR 规则提取 + 可选外部自定义识别 HTTP 连接器
 * 2) 自动映射到全主流品牌手机机型别名库；库外新机型标记 isUnregistered=true 供黄标一键入库
 * 3) 未配置 AI Key 或网络失败时，无感降级到本地规则引擎保证可用
 */
export async function recognizePhoneCase(params: {
  input: RecognizeCaseInput;
  repo: Repository;
  catalogOverride?: DeviceModel[];
}): Promise<CaseRecognitionResult> {
  const { input, repo } = params;
  const catalog = params.catalogOverride || repo.listDeviceModels();
  const images = input.images || [];
  const fileNames = [
    ...(input.fileNames || []),
    ...images
      .map((img) => (img.filePath ? path.basename(img.filePath) : ''))
      .filter(Boolean),
  ];
  const combinedRawText = [
    input.folderName || '',
    fileNames.join(' '),
    input.text || '',
  ]
    .filter(Boolean)
    .join('\n');

  // 0) 手机壳知识库检索增强（RAG 参考）
  const kbSearch = input.skipKnowledgeLookup
    ? { items: [], refs: [] }
    : searchRelevantKnowledge({
        repo,
        queryText: combinedRawText,
        styleCode:
          input.styleCode ||
          input.folderName?.match(/^([A-Za-z0-9-]+)[_\-\s]+/)?.[1] ||
          '',
        brand: inferBrandFromText(combinedRawText),
        limit: 3,
      });
  const primaryKb = kbSearch.items[0] || null;
  const knowledgeContextBlock =
    kbSearch.items.length > 0
      ? kbSearch.items
          .map(
            (kb, idx) =>
              `[知识库参考#${idx + 1}] 款号:${kb.styleCode || '-'} | 品名:${kb.name} | 品牌:${kb.brand} | 材质:${kb.material || '-'} | 适用机型:${kb.models.slice(0, 10).join('/')} | 颜色:${kb.colors.slice(0, 8).join('/')} | 核心卖点:${kb.sellingPoints.slice(0, 6).join('、')}`,
          )
          .join('\n')
      : '';

  // 1) 本地确定性初筛（文件名、文件夹名、粘贴文案）
  const localModelTokens = expandShorthandModelText(combinedRawText);
  const localCandidates: Array<{
    rawText: string;
    source: RecognizedModelMatch['source'];
    confidence: number;
  }> = localModelTokens.map((raw) => ({
    rawText: raw,
    source: input.text && input.text.includes(raw) ? 'text' : 'filename',
    confidence: 0.9,
  }));

  // 2) 可选外部自定义识别 HTTP 连接器
  let externalProviderName = '';
  const externalModelCandidates: Array<{
    rawText: string;
    source: RecognizedModelMatch['source'];
    confidence: number;
  }> = [];
  let externalOverrides: Partial<AiRecognitionPayload> = {};

  const externalRuns = await dispatchHttpConnectorsByRole({
    repo,
    role: 'recognition',
    context: {
      text: input.text || '',
      folderName: input.folderName || '',
      fileNames,
      imageCount: images.length,
    },
  });
  for (const run of externalRuns) {
    if (!run.result.ok) continue;
    externalProviderName = run.name;
    const mapped = run.result.mappedData;
    const rawModels = mapped.models || mapped.candidateModels;
    if (Array.isArray(rawModels)) {
      for (const m of rawModels) {
        if (typeof m === 'string' && m.trim()) {
          externalModelCandidates.push({
            rawText: m.trim(),
            source: 'api',
            confidence: 0.92,
          });
        }
      }
    }
    if (typeof mapped.detectedBrand === 'string') {
      externalOverrides.detectedBrand = mapped.detectedBrand;
    }
    if (typeof mapped.material === 'string') {
      externalOverrides.material = mapped.material;
    }
    if (typeof mapped.suggestedName === 'string') {
      externalOverrides.suggestedName = mapped.suggestedName;
    }
  }

  // 3) 调用 AI 模型（优先指定 profileId，其次默认视觉模型，纯文本时可用默认文本模型）
  let aiPayload: AiRecognitionPayload | null = null;
  let providerName = externalProviderName || '本地规则引擎（未配置 AI API）';
  let usedFallback = true;
  let aiErrorNote = '';

  const pickedAi = (() => {
    if (input.profileId) {
      const p = repo.getAiProfile(input.profileId);
      const key = p ? repo.getAiProfileSecret(p.id) : '';
      if (p && p.enabled && key) return { profile: p, apiKey: key };
    }
    if (images.length > 0) {
      return (
        repo.getDefaultAiProfile('vision') || repo.getDefaultAiProfile('title')
      );
    }
    return repo.getDefaultAiProfile('title') || repo.getDefaultAiProfile('vision');
  })();

  if (pickedAi) {
    try {
      const systemPrompt = [
        '你是拼多多手机壳类目顶级视觉与商品结构化识别专家。',
        '请仔细观察提供的手机壳图片（重点看摄像头开孔形状/排列判断适配手机型号、图内文字 OCR、材质质感、工艺、颜色、风格与卖点），并结合补充文案/文件名输出严格 JSON。',
        '返回 JSON 字段格式如下（不要输出多余解释）：',
        '{',
        '  "detectedBrand": "苹果/华为/小米/红米/OPPO/vivo/iQOO/荣耀/三星/一加/通用",',
        '  "primaryModel": "最可能的主力具体机型，如 iPhone 16 Pro Max，无法确定为 null",',
        '  "candidateModels": ["图片文字或文案中出现的全部适用机型标准名，如 iPhone 16 Pro Max", "iPhone 15 Pro Max"],',
        '  "ocrText": "从图片中提取的关键型号与卖点文字",',
        '  "cameraCutoutNote": "镜头孔位观察依据，例如：三摄对角/竖排双摄/大圆环居中四摄",',
        '  "material": "如 液态硅胶 / TPU防摔软壳 / 素皮 / 亚克力透明硬壳 / 磨砂肤感",',
        '  "craft": ["电镀", "彩绘", "磁吸环"],',
        '  "style": ["可爱卡通", "高级感"],',
        '  "colors": ["奶油白", "透明"],',
        '  "features": ["气囊防摔", "全包镜头保护", "磁吸无线充"],',
        '  "sellingPoints": ["核心卖点短语1", "核心卖点短语2"],',
        '  "suggestedName": "简短精炼的款式品名，例如 奶油小熊磁吸气囊壳",',
        '  "suggestedAttributes": {"适用手机品牌": "Apple/苹果", "材质": "TPU软壳", "保护套质地": "硅胶/TPU", "流行元素": "磁吸/气囊", "风格": "可爱/ins风"},',
        '  "confidence": 0.88,',
        '  "summary": "一句话识别总结"',
        '}',
      ].join('\n');

      const userPrompt = [
        `请识别这组手机壳素材（共 ${images.length} 张图）：`,
        input.folderName ? `文件夹名：${input.folderName}` : '',
        fileNames.length > 0 ? `图片文件名：${fileNames.slice(0, 12).join('、')}` : '',
        input.text ? `供货商/页面补充文案：\n${input.text.slice(0, 1500)}` : '',
        localModelTokens.length > 0
          ? `本地初筛命中型号片段：${localModelTokens.slice(0, 16).join('、')}`
          : '',
        knowledgeContextBlock
          ? `商家手机壳知识库参考资料（优先对齐材质、准确卖点与适配型号）：\n${knowledgeContextBlock}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const aiRes = await invokeAiModel({
        profile: pickedAi.profile,
        apiKey: pickedAi.apiKey,
        systemPrompt,
        userPrompt,
        images,
        expectJson: true,
        repo,
      });

      const parsed = extractJsonFromAiText<AiRecognitionPayload>(aiRes.text);
      if (parsed) {
        aiPayload = parsed;
        providerName = externalProviderName
          ? `${pickedAi.profile.name} + ${externalProviderName}`
          : pickedAi.profile.name;
        usedFallback = false;
      } else {
        aiErrorNote = 'AI 响应未能解析为 JSON，已回退本地规则提取';
      }
    } catch (err) {
      aiErrorNote = `AI 调用异常（${err instanceof Error ? err.message : String(err)}），已自动降级本地规则引擎`;
    }
  }

  // 4) 合并多路型号候选并映射到全主流品牌机型别名库
  const allModelCandidates: Array<{
    rawText: string;
    source: RecognizedModelMatch['source'];
    confidence: number;
  }> = [...externalModelCandidates, ...localCandidates];

  if (primaryKb && primaryKb.models.length > 0 && kbSearch.refs[0] && kbSearch.refs[0].score >= 45) {
    for (const m of primaryKb.models) {
      allModelCandidates.push({
        rawText: m,
        source: 'text',
        confidence: 0.9,
      });
    }
  }

  if (aiPayload?.primaryModel) {
    allModelCandidates.push({
      rawText: aiPayload.primaryModel,
      source: 'vision',
      confidence: Math.max(0.7, Math.min(0.98, aiPayload.confidence ?? 0.85)),
    });
  }
  if (Array.isArray(aiPayload?.candidateModels)) {
    for (const m of aiPayload.candidateModels) {
      if (typeof m === 'string' && m.trim()) {
        allModelCandidates.push({
          rawText: m.trim(),
          source: 'vision',
          confidence: Math.max(0.65, Math.min(0.95, aiPayload.confidence ?? 0.82)),
        });
      }
    }
  }
  if (aiPayload?.ocrText) {
    for (const tok of expandShorthandModelText(aiPayload.ocrText)) {
      allModelCandidates.push({
        rawText: tok,
        source: 'vision',
        confidence: 0.88,
      });
    }
  }

  const { matchedModels, unregisteredModels } = matchModelsAgainstCatalog({
    candidates: allModelCandidates,
    catalog,
  });

  // 5) 融合外观特征（AI 优先 + 本地规则补齐）
  const richText = [
    combinedRawText,
    aiPayload?.ocrText || '',
    aiPayload?.summary || '',
  ].join(' ');

  let localMaterial = 'TPU防摔软壳';
  let localTexture = '硅胶/TPU';
  for (const [re, mat, tex] of MATERIAL_RULES) {
    if (re.test(richText)) {
      localMaterial = mat;
      localTexture = tex;
      break;
    }
  }
  const localFeatures = extractByRules(richText, FEATURE_RULES);
  const localStyles = extractByRules(richText, STYLE_RULES);
  const localColors = extractByRules(richText, COLOR_RULES);

  const detectedBrand =
    externalOverrides.detectedBrand ||
    aiPayload?.detectedBrand ||
    matchedModels[0]?.brand ||
    unregisteredModels[0]?.brand ||
    (primaryKb?.brand && primaryKb.brand !== '通用' ? primaryKb.brand : '') ||
    inferBrandFromText(richText);

  const material =
    externalOverrides.material ||
    aiPayload?.material ||
    primaryKb?.material ||
    localMaterial;
  const craft = Array.from(
    new Set([
      ...(aiPayload?.craft || []),
      ...(primaryKb?.craft || []),
      ...(localFeatures.includes('磁吸无线充') ? ['磁吸'] : []),
    ]),
  );
  const style = Array.from(
    new Set([
      ...(aiPayload?.style || []),
      ...(primaryKb?.styles || []),
      ...localStyles,
    ]),
  );
  const colors = Array.from(
    new Set([
      ...(aiPayload?.colors || []),
      ...(primaryKb?.colors || []),
      ...localColors,
    ]),
  );
  const features = Array.from(
    new Set([
      ...(aiPayload?.features || []),
      ...(primaryKb?.sellingPoints || []),
      ...localFeatures,
    ]),
  );
  const sellingPoints = Array.from(
    new Set([
      ...(aiPayload?.sellingPoints || []),
      ...(primaryKb?.sellingPoints || []),
      ...features,
      ...style.slice(0, 2),
    ]),
  ).slice(0, 6);

  const fallbackName =
    input.folderName?.replace(/^[A-Za-z0-9_-]+[_-]/, '').trim() ||
    (kbSearch.refs[0] && kbSearch.refs[0].score >= 60 ? primaryKb?.name : '') ||
    `${colors[0] || ''}${style[0] || ''}${material.replace(/防摔软壳|透明硬壳/, '')}手机壳`.trim() ||
    '新款防摔手机壳';

  const suggestedName =
    externalOverrides.suggestedName ||
    aiPayload?.suggestedName?.trim() ||
    fallbackName;

  const suggestedAttributes: Record<string, string> = {
    ...buildLocalAttributes({
      brand: detectedBrand,
      material,
      texture: localTexture,
      features,
      styles: style,
    }),
    ...(primaryKb?.attributes || {}),
    ...(aiPayload?.suggestedAttributes || {}),
  };

  // 6) 计算综合置信度与是否需要人工复核暂停
  let confidence = aiPayload?.confidence ?? (matchedModels.length > 0 ? 0.78 : 0.48);
  if (usedFallback && matchedModels.length > 0) {
    confidence = Math.max(confidence, 0.76);
  }
  if (matchedModels.length === 0 && unregisteredModels.length === 0) {
    confidence = Math.min(confidence, 0.45);
  }
  confidence = Math.round(Math.max(0.1, Math.min(0.99, confidence)) * 100) / 100;

  const reviewReasons: string[] = [];
  if (confidence < 0.65) {
    reviewReasons.push(`识别置信度偏低 (${Math.round(confidence * 100)}%)`);
  }
  if (matchedModels.length === 0 && unregisteredModels.length === 0) {
    reviewReasons.push('未提取到明确适用手机型号，请勾选模板或补充机型');
  }
  if (unregisteredModels.length > 0) {
    reviewReasons.push(
      `发现 ${unregisteredModels.length} 个未收录新机型（已标黄，可一键入库）`,
    );
  }
  if (aiErrorNote) {
    reviewReasons.push(aiErrorNote);
  }

  const result: CaseRecognitionResult = {
    detectedBrand,
    primaryModel:
      matchedModels[0]?.modelName ||
      unregisteredModels[0]?.modelName ||
      aiPayload?.primaryModel ||
      null,
    matchedModels,
    unregisteredModels,
    material,
    craft,
    style,
    colors,
    features,
    sellingPoints,
    suggestedName,
    suggestedAttributes,
    cameraCutoutNote:
      aiPayload?.cameraCutoutNote ||
      (images.length > 0 && usedFallback
        ? '当前使用本地规则识别（配置视觉 AI 模型后可精准分析镜头孔位）'
        : ''),
    ocrText: aiPayload?.ocrText || '',
    confidence,
    needsReview: reviewReasons.length > 0,
    reviewReason: reviewReasons.length > 0 ? reviewReasons.join('；') : null,
    providerName:
      kbSearch.refs.length > 0 && usedFallback
        ? `${providerName} + 知识库增强(${kbSearch.refs.length})`
        : providerName,
    usedFallback,
    rawSummary:
      aiPayload?.summary ||
      `识别品牌「${detectedBrand}」，匹配 ${matchedModels.length} 个标准机型、${unregisteredModels.length} 个库外新机型，材质「${material}」${kbSearch.refs.length > 0 ? `，参考知识库 ${kbSearch.refs.length} 条` : ''}。`,
    knowledgeRefs: kbSearch.refs,
    suggestedCostPrice: primaryKb?.costPrice ?? null,
    createdAt: new Date().toISOString(),
  };

  // 异步触发识别后 Webhook 连接器（不阻塞主返回）
  void dispatchHttpConnectorsByRole({
    repo,
    role: 'post_recognize_webhook',
    context: {
      event: 'case.recognized',
      recognition: result,
      folderName: input.folderName || '',
    },
  }).catch(() => undefined);

  return result;
}
