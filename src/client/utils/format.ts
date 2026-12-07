import type { CaseTemplate } from '@shared/types';

/**
 * 计算拼多多商品标题等效字符数：
 * 汉字与全角字符计 2 字符，英文、数字及半角符号计 1 字符（拼多多常见上限为 60 等效字符 / 30 汉字）。
 */
export function calcPddTitleUnits(title: string): {
  units: number;
  maxUnits: number;
  hanziCount: number;
  isOver: boolean;
  isNear: boolean;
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
  return {
    units,
    maxUnits,
    hanziCount,
    isOver: units > maxUnits,
    isNear: units >= 54 && units <= maxUnits,
  };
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
    '适用{brand}{coreModels}{material}{style}{name}防摔手机壳';
  for (const [k, v] of Object.entries(tokens)) {
    rendered = rendered.split(k).join(v);
  }
  return rendered.replace(/\s+/g, ' ').trim();
}
