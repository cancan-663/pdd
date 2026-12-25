import crypto from 'node:crypto';
import type {
  CaseRecognitionResult,
  CaseTemplate,
  TitleCandidate,
  TitleRulesConfig,
  TitleStyleKind,
} from '../../shared/types.js';
import type { Repository } from '../db/database.js';
import {
  extractJsonFromAiText,
  invokeAiModel,
} from './connectors/aiGateway.js';
import {
  calcPddTitleUnitsServer,
  truncatePddTitle,
} from './skuGenerator.js';
import { searchRelevantKnowledge } from './knowledgeBase.js';

const BRAND_WORDS_RE =
  /(苹果|iPhone|华为|Huawei|Mate|Pura|Nova|小米|Xiaomi|红米|Redmi|OPPO|Find|Reno|vivo|iQOO|荣耀|Honor|Magic|三星|Samsung|Galaxy|一加|OnePlus)/i;

const BANNED_REPLACEMENTS: Record<string, string> = {
  全网最低: '高性价比',
  第一: '优选',
  最好: '精选',
  最强: '强效',
  顶级: '精致',
  极品: '品质',
  国家级: '品质',
  绝对: '贴心',
  '100%': '全包',
  百分百: '全包',
  官方正品: '品质优选',
  原装正品: '真机开模',
  假一罚万: '品质保障',
  摔不坏: '抗震防摔',
  永不发黄: '持久抗黄',
  最便宜: '实惠',
  独家: '原创',
  史上最: '新款',
  王牌: '热卖',
  冠军: '爆款',
};

export interface ComplianceCheckResult {
  title: string;
  units: number;
  isCompliant: boolean;
  complianceFixes: string[];
  warnings: string[];
}

/**
 * 拼多多手机壳标题强制合规校验与自动修复：
 * 1. 过滤/替换违禁词与极限词
 * 2. 校验品牌词前是否包含「适用 / 适用于 / 适配」防侵权前缀
 * 3. 卡控在 maxUnits 等效字符（默认 60 = 30 汉字）以内
 */
export function enforcePddTitleCompliance(
  rawTitle: string,
  rules: TitleRulesConfig,
): ComplianceCheckResult {
  const complianceFixes: string[] = [];
  const warnings: string[] = [];
  let title = rawTitle
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[【】\[\]<>《》""''!！?？]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 1) 违禁词/极限词拦截与平滑替换
  for (const word of rules.bannedWords) {
    const kw = word.trim();
    if (!kw) continue;
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, 'gi');
    if (re.test(title)) {
      const replacement = BANNED_REPLACEMENTS[kw] ?? '';
      title = title.replace(re, replacement);
      complianceFixes.push(
        replacement
          ? `替换违禁/极限词「${kw}」→「${replacement}」`
          : `移除违禁/极限词「${kw}」`,
      );
    }
  }
  title = title.replace(/\s+/g, ' ').trim();

  // 2) 品牌词「适用」防侵权前缀强校验
  if (rules.brandPrefixRequired && BRAND_WORDS_RE.test(title)) {
    const hasSafePrefix = /^(?:适用于?|适配)/.test(title) ||
      /(?:适用于?|适配)\s*(?:苹果|iPhone|华为|Huawei|Mate|Pura|Nova|小米|Xiaomi|红米|Redmi|OPPO|vivo|iQOO|荣耀|Honor|三星|Samsung|一加|OnePlus)/i.test(
        title,
      );
    if (!hasSafePrefix) {
      title = `适用${title}`;
      complianceFixes.push('自动补充「适用」品牌防侵权前缀');
    }
  }

  // 3) 60 等效字符上限智能压缩截断
  const maxUnits = rules.maxUnits || 60;
  let units = calcPddTitleUnitsServer(title);
  if (units > maxUnits) {
    // 优先去掉冗余空格再智能截断
    const noSpaces = title.replace(/\s+/g, '');
    if (calcPddTitleUnitsServer(noSpaces) <= maxUnits) {
      title = noSpaces;
      complianceFixes.push('去除多余空格以满足 60 字符限制');
    } else {
      title = truncatePddTitle(noSpaces, maxUnits);
      complianceFixes.push(`超出 ${maxUnits} 等效字符，已自动精简至合规长度`);
    }
    units = calcPddTitleUnitsServer(title);
  }

  if (units < 12) {
    warnings.push('标题偏短，建议补充机型或卖点词以获取更多拼多多搜索流量');
  }
  if (!/手机壳|保护套|保护壳/.test(title)) {
    const withSuffix = `${title}手机壳`;
    if (calcPddTitleUnitsServer(withSuffix) <= maxUnits) {
      title = withSuffix;
      units = calcPddTitleUnitsServer(title);
      complianceFixes.push('自动补全核心类目词「手机壳」');
    } else {
      warnings.push('标题未包含「手机壳/保护套」核心类目词');
    }
  }

  return {
    title,
    units,
    isCompliant: units <= maxUnits && warnings.length === 0,
    complianceFixes,
    warnings,
  };
}

function summarizeCoreModelsLabel(
  brand: string,
  modelNames: string[],
  fallbackLabel?: string,
): string {
  if (modelNames.length === 0) return fallbackLabel || '';
  if (brand === '苹果') {
    const gens = Array.from(
      new Set(
        modelNames
          .map((n) => n.match(/1[1-8]/)?.[0])
          .filter((x): x is string => Boolean(x)),
      ),
    ).slice(0, 3);
    const hasPm = modelNames.some((n) => /Pro Max/i.test(n));
    if (gens.length > 0) {
      return `${gens.join('/')}${hasPm ? 'ProMax' : ''}`;
    }
  }
  if (brand === '华为') {
    const compact = modelNames
      .map((n) => n.replace(/华为|HUAWEI|\s+/gi, ''))
      .slice(0, 2)
      .join('/');
    if (compact) return compact;
  }
  return modelNames
    .map((n) => n.replace(/^(苹果|华为|小米|红米|OPPO|vivo|荣耀|三星|一加)\s*/i, ''))
    .slice(0, 2)
    .join('/')
    .slice(0, 16);
}

function buildFallbackCandidates(params: {
  brand: string;
  coreModels: string;
  material: string;
  name: string;
  features: string[];
  styles: string[];
  rules: TitleRulesConfig;
}): TitleCandidate[] {
  const { brand, coreModels, material, name, features, styles, rules } = params;
  const safeBrand = brand === '通用' ? '' : brand;
  const f1 = features[0] || rules.hotKeywords[0] || '防摔';
  const f2 = features[1] || rules.hotKeywords[1] || '全包镜头';
  const s1 = styles[0] || '高级感';
  const cleanName = name.replace(/手机壳|保护套|保护壳/g, '').trim();

  const rawDefs: Array<{
    style: TitleStyleKind;
    styleLabel: string;
    raw: string;
    reason: string;
  }> = [
    {
      style: 'search_boost',
      styleLabel: '高搜词全面型',
      raw: `适用${safeBrand}${coreModels}${cleanName}${material}${f1}${f2}新款手机壳`,
      reason: '覆盖核心机型 + 材质 + 双高频搜索词，兼顾自然搜索曝光',
    },
    {
      style: 'pain_point',
      styleLabel: '功能卖点转化型',
      raw: `适用${safeBrand}${coreModels}${f1}${f2}${material}${cleanName}防摔保护套`,
      reason: '前置突出防摔/磁吸/镜头全包等核心卖点，提升详情页点击率',
    },
    {
      style: 'aesthetic',
      styleLabel: '颜值种草风格型',
      raw: `适用${safeBrand}${coreModels}${s1}${cleanName}${material}男女网红手机壳`,
      reason: '强调风格颜值与人群词，适合拼多多推荐流与场景种草',
    },
  ];

  return rawDefs.map((def) => {
    const checked = enforcePddTitleCompliance(def.raw, rules);
    return {
      id: `tc-${crypto.randomUUID().slice(0, 8)}`,
      title: checked.title,
      style: def.style,
      styleLabel: def.styleLabel,
      units: checked.units,
      isCompliant: checked.isCompliant,
      complianceFixes: checked.complianceFixes,
      warnings: checked.warnings,
      reason: def.reason,
    };
  });
}

export interface GenerateTitlesInput {
  recognition?: CaseRecognitionResult | null;
  productName?: string;
  brand?: string;
  modelNames?: string[];
  material?: string;
  features?: string[];
  styles?: string[];
  template?: CaseTemplate | null;
  profileId?: string;
}

export interface GenerateTitlesOutput {
  candidates: TitleCandidate[];
  providerName: string;
  usedFallback: boolean;
  fallbackReason?: string;
}

/**
 * AI + 规则引擎双保险自动写标题：
 * - 生成 3 条不同策略的拼多多合规标题候选
 * - 强制执行 60 等效字符卡控、「适用」品牌防侵权与违禁词过滤
 * - 未配置 AI API 或异常时无缝降级本地规则引擎
 */
export async function generatePddTitles(params: {
  input: GenerateTitlesInput;
  repo: Repository;
}): Promise<GenerateTitlesOutput> {
  const { input, repo } = params;
  const rules = repo.getTitleRules();
  const rec = input.recognition;

  const brand =
    input.brand ||
    rec?.detectedBrand ||
    input.template?.brandLabel ||
    '苹果';
  const modelNames =
    input.modelNames && input.modelNames.length > 0
      ? input.modelNames
      : [
          ...(rec?.matchedModels.map((m) => m.modelName) || []),
          ...(rec?.unregisteredModels.map((m) => m.modelName) || []),
        ];
  const coreModels = summarizeCoreModelsLabel(
    brand,
    modelNames,
    input.template?.coreModelsLabel,
  );
  const material =
    input.material || rec?.material || input.template?.materialLabel || '防摔软壳';
  const name =
    input.productName || rec?.suggestedName || '新款防摔壳';
  const kbSearch = searchRelevantKnowledge({
    repo,
    queryText: `${name} ${material} ${modelNames.join(' ')}`,
    brand,
    limit: 2,
  });
  const kbSellingPoints = kbSearch.items.flatMap((it) => it.sellingPoints).slice(0, 4);
  const features = Array.from(
    new Set([
      ...(input.features && input.features.length > 0
        ? input.features
        : rec?.features || []),
      ...kbSellingPoints,
    ]),
  );
  const styles =
    input.styles && input.styles.length > 0
      ? input.styles
      : rec?.style || (input.template?.styleLabel ? [input.template.styleLabel] : []);

  const pickedAi = (() => {
    if (input.profileId) {
      const p = repo.getAiProfile(input.profileId);
      const key = p ? repo.getAiProfileSecret(p.id) : '';
      if (p && p.enabled && key) return { profile: p, apiKey: key };
    }
    return repo.getDefaultAiProfile('title') || repo.getDefaultAiProfile('vision');
  })();

  if (pickedAi) {
    try {
      const systemPrompt = [
        rules.customPrompt ||
          '你是资深拼多多手机壳类目运营专家，擅长撰写高点击率、零违规的拼多多商品标题。',
        `硬性规则：`,
        `1. 每条标题严格不超过 ${rules.maxUnits} 等效字符（1 个汉字计 2 字符，英文字母数字计 1 字符，即最多 ${Math.floor(rules.maxUnits / 2)} 个汉字）。`,
        rules.brandPrefixRequired
          ? '2. 出现任何手机品牌或型号前必须带「适用」前缀，避免商标侵权。'
          : '2. 合理融入核心机型搜索词。',
        `3. 严禁使用以下违禁词/极限词：${rules.bannedWords.join('、')}。`,
        '4. 必须返回严格 JSON 数组，共 3 条不同策略（search_boost / pain_point / aesthetic）：',
        '{"candidates":[{"style":"search_boost","styleLabel":"高搜词全面型","title":"...","reason":"..."},{"style":"pain_point","styleLabel":"功能卖点转化型","title":"...","reason":"..."},{"style":"aesthetic","styleLabel":"颜值种草风格型","title":"...","reason":"..."}]}',
      ].join('\n');

      const userPrompt = [
        `请为以下手机壳商品生成 3 条拼多多高转化标题：`,
        `- 适用品牌：${brand}`,
        `- 核心适配机型：${coreModels || modelNames.slice(0, 6).join(' / ') || '主流机型'}`,
        `- 款式品名：${name}`,
        `- 材质：${material}`,
        `- 功能卖点：${features.join('、') || '全包镜头、防摔'}`,
        `- 风格特征：${styles.join('、') || '简约高级感'}`,
        `- 店铺参考热搜词库：${rules.hotKeywords.join('、')}`,
        kbSearch.items.length > 0
          ? `- 手机壳知识库参考资料：${kbSearch.items.map((k) => `${k.name}(${k.material}｜${k.sellingPoints.slice(0, 3).join('、')})`).join('；')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const res = await invokeAiModel({
        profile: pickedAi.profile,
        apiKey: pickedAi.apiKey,
        systemPrompt,
        userPrompt,
        expectJson: true,
        repo,
      });

      const parsed = extractJsonFromAiText<{
        candidates?: Array<{
          style?: TitleStyleKind;
          styleLabel?: string;
          title?: string;
          reason?: string;
        }>;
      }>(res.text);

      const rawList = Array.isArray(parsed?.candidates)
        ? parsed.candidates.filter((c) => typeof c.title === 'string' && c.title.trim())
        : [];

      if (rawList.length > 0) {
        const defaultLabels: Record<TitleStyleKind, string> = {
          search_boost: '高搜词全面型',
          pain_point: '功能卖点转化型',
          aesthetic: '颜值种草风格型',
          template_fallback: '规则兜底型',
        };
        const candidates: TitleCandidate[] = rawList.slice(0, 3).map((item, idx) => {
          const style: TitleStyleKind =
            item.style === 'search_boost' ||
            item.style === 'pain_point' ||
            item.style === 'aesthetic'
              ? item.style
              : (['search_boost', 'pain_point', 'aesthetic'][idx] as TitleStyleKind);
          const checked = enforcePddTitleCompliance(item.title!, rules);
          return {
            id: `tc-${crypto.randomUUID().slice(0, 8)}`,
            title: checked.title,
            style,
            styleLabel: item.styleLabel?.trim() || defaultLabels[style],
            units: checked.units,
            isCompliant: checked.isCompliant,
            complianceFixes: checked.complianceFixes,
            warnings: checked.warnings,
            reason: item.reason?.trim() || 'AI 结合识图与热词生成并通过合规校验',
          };
        });

        // 不足 3 条时用本地规则补齐，保证 UI 始终有 3 个稳定候选
        if (candidates.length < 3) {
          const fallback = buildFallbackCandidates({
            brand,
            coreModels,
            material,
            name,
            features,
            styles,
            rules,
          });
          for (const fb of fallback) {
            if (candidates.length >= 3) break;
            if (!candidates.some((c) => c.title === fb.title)) {
              candidates.push(fb);
            }
          }
        }

        return {
          candidates,
          providerName: pickedAi.profile.name,
          usedFallback: false,
        };
      }

      return {
        candidates: buildFallbackCandidates({
          brand,
          coreModels,
          material,
          name,
          features,
          styles,
          rules,
        }),
        providerName: '本地合规模板引擎（降级）',
        usedFallback: true,
        fallbackReason: 'AI 返回结果格式异常，已自动降级为本地合规引擎',
      };
    } catch (err) {
      return {
        candidates: buildFallbackCandidates({
          brand,
          coreModels,
          material,
          name,
          features,
          styles,
          rules,
        }),
        providerName: '本地合规模板引擎（降级）',
        usedFallback: true,
        fallbackReason: `AI 写标题异常（${err instanceof Error ? err.message : String(err)}），已自动降级为本地合规引擎`,
      };
    }
  }

  return {
    candidates: buildFallbackCandidates({
      brand,
      coreModels,
      material,
      name,
      features,
      styles,
      rules,
    }),
    providerName: '本地合规规则引擎（未配置 AI API）',
    usedFallback: true,
  };
}
