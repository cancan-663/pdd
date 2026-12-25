import { Check, Minus } from 'lucide-react';

interface Props {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  title?: string;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  tone?: 'brand' | 'emerald' | 'blue';
}

/**
 * 全站统一视觉复选框：图形保持 17px，但外层按钮点击热区扩大至 28px，方便办公鼠标快速精准点击。
 */
export function AppCheckbox({
  checked,
  indeterminate = false,
  onChange,
  title,
  ariaLabel,
  size = 'md',
  tone = 'blue',
}: Props) {
  const active = checked || indeterminate;
  const dim = size === 'sm' ? 'w-4 h-4 rounded-[5px]' : 'w-[17px] h-[17px] rounded-[5px]';
  const iconCls = size === 'sm' ? 'w-2.5 h-2.5' : 'w-3 h-3';
  const activeCls =
    tone === 'emerald'
      ? 'bg-[#09694c] border-[#09694c] text-white'
      : tone === 'brand'
        ? 'bg-[#c52b22] border-[#b6251e] text-white'
        : 'bg-[#26598b] border-[#26598b] text-white';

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
      className="inline-flex items-center justify-center w-7 h-7 -m-1.5 rounded-lg hover:bg-slate-900/[0.04] shrink-0 transition-colors"
    >
      <span
        className={`inline-flex items-center justify-center border transition-all ${dim} ${
          active
            ? activeCls
            : 'bg-white border-[#b4bec9] hover:border-[#54657a] text-transparent'
        }`}
      >
        {indeterminate ? (
          <Minus className={iconCls} strokeWidth={3} />
        ) : checked ? (
          <Check className={iconCls} strokeWidth={3} />
        ) : null}
      </span>
    </button>
  );
}
