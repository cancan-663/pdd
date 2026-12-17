import type { CaseTemplate } from '@shared/types';

/**
 * 计算拼多多商品标题等效字符数：
 * 汉字与全角字符计 2 字符，英文、数字及半角符号计 1 字符（上限 60 等效字符 / 30 汉字）。
 */
export function calcPddTitleUnits(title: string): {
  units: number;
  maxUnits: number;
  hanziCount: number;
  isOver: boolean;
  isNear: boolean;
  remainingLabel: string;
} {
  let units = 0;
  let hanziCount = 0;
  for (const ch of title) {
    const code = ch.charCodeAt(0);
    if (code > 127) {
      units += 2;
      hanziCount += 1;
    } else {
      units += 1;
    }
  }
  const maxUnits = 60;
  const diff = maxUnits - units;
  const remainingLabel =
    diff < 0
      ? `超出 ${Math.ceil(Math.abs(diff) / 2)} 个汉字`
      : `还可写 ${Math.floor(diff / 2)} 个汉字`;
  return {
    units,
    maxUnits,
    hanziCount,
    isOver: units > maxUnits,
    isNear: units >= 54 && units <= maxUnits,
    remainingLabel,
  };
}

/**
 * 将超长标题一键智能精简至 60 等效字符以内：优先压缩多余空格与重复词汇，再按等效字符截断。
 */
export function compactPddTitle(title: string, maxUnits = 60): string {
  let s = title.replace(/\s+/g, ' ').trim();
  // 先去掉常见冗余修饰尾词
  const fillerWords = ['新款', '保护套', '保护壳', '高级感', '全包', '创意', '时尚'];
  for (const word of fillerWords) {
    if (calcPddTitleUnits(s).units <= maxUnits) break;
    if (s.includes(word) && s.replace(word, '').length >= 8) {
      s = s.replace(word, '');
    }
  }
  if (calcPddTitleUnits(s).units <= maxUnits) {
    return s.replace(/\s+/g, ' ').trim();
  }
  let units = 0;
  let out = '';
  for (const ch of s) {
    const cost = ch.charCodeAt(0) > 127 ? 2 : 1;
    if (units + cost > maxUnits) break;
    out += ch;
    units += cost;
  }
  return out.replace(/[\s/]+$/, '').trim();
}

/**
 * 清理本地目录输入框文本，去掉 Windows 右键复制地址自带的首尾双引号/单引号。
 */
export function cleanLocalPathInput(raw: string): string {
  return raw.trim().replace(/^["']+|["']+$/g, '').trim();
}

/**
 * 将 ISO 时间转为上班族友好短时间显示。
 */
export function formatShortTime(iso?: string | null): string {
  if (!iso) return '尚未检测';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '未知';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * 将起止 ISO 时间格式化为友好耗时（如 4.2 秒、1 分 15 秒）。
 */
export function formatDuration(startIso?: string | null, endIso?: string | null): string {
  if (!startIso) return '';
  const start = new Date(startIso).getTime();
  const end = endIso ? new Date(endIso).getTime() : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return '';
  const sec = (end - start) / 1000;
  if (sec < 60) return `${sec.toFixed(sec < 10 ? 1 : 0)} 秒`;
  const min = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return rem > 0 ? `${min} 分 ${rem} 秒` : `${min} 分钟`;
}

/**
 * 格式化毫秒区间为秒区间（2500 ~ 5500ms -> 2.5 ~ 5.5 秒）。
 */
export function formatSecondsRange(minMs: number, maxMs: number): string {
  const fmt = (ms: number) => {
    const s = ms / 1000;
    return Number.isInteger(s) ? String(s) : s.toFixed(1);
  };
  return `${fmt(minMs)} ~ ${fmt(maxMs)} 秒`;
}

/**
 * 客户端实时预览模板生成的拼多多标题（与服务端 renderProductTitle 逻辑保持一致）。
 */
export function renderTemplateTitlePreview(
  template: Pick<
    CaseTemplate,
    | 'titleTemplate'
    | 'brandLabel'
    | 'coreModelsLabel'
    | 'materialLabel'
    | 'styleLabel'
  >,
  sampleName = '奶油小熊气囊壳',
  sampleStyleCode = 'KC101',
): string {
  const tokens: Record<string, string> = {
    '{brand}': template.brandLabel || '',
    '{coreModels}': template.coreModelsLabel || '',
    '{material}': template.materialLabel || '',
    '{style}': template.styleLabel || '',
    '{name}': sampleName,
    '{styleCode}': sampleStyleCode,
  };
  let rendered =
    template.titleTemplate ||
    '适用{brand}{coreModels}{material}{name}防摔手机壳';
  for (const [k, v] of Object.entries(tokens)) {
    rendered = rendered.split(k).join(v);
  }
  return rendered.replace(/\s+/g, ' ').trim();
}
