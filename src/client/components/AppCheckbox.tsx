import { Check, Minus } from 'lucide-react';

interface Props {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  title?: string;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  tone?: 'brand' | 'emerald';
}

/**
 * 全站统一视觉复选框，替代浏览器原生蓝色 checkbox。
 */
export function AppCheckbox({
  checked,
  indeterminate = false,
  onChange,
  title,
  ariaLabel,
  size = 'md',
  tone = 'brand',
}: Props) {
  const active = checked || indeterminate;
  const dim = size === 'sm' ? 'w-4 h-4 rounded-[5px]' : 'w-[17px] h-[17px] rounded-[5px]';
  const iconCls = size === 'sm' ? 'w-2.5 h-2.5' : 'w-3 h-3';
  const activeCls =
    tone === 'emerald'
      ? 'bg-emerald-600 border-emerald-600 text-white shadow-[0_1px_2px_rgba(5,150,105,0.28)]'
      : 'bg-[#e02e24] border-[#d4261c] text-white shadow-[0_1px_2px_rgba(224,46,36,0.28)]';

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={ariaLabel || title}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      className={`inline-flex items-center justify-center border shrink-0 transition-all ${dim} ${
        active
          ? activeCls
          : 'bg-white border-slate-300 hover:border-slate-500 text-transparent'
      }`}
    >
      {indeterminate ? (
        <Minus className={iconCls} strokeWidth={3} />
      ) : checked ? (
        <Check className={iconCls} strokeWidth={3} />
      ) : null}
    </button>
  );
}
