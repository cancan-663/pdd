import { forwardRef, useEffect, useState, type KeyboardEvent } from 'react';

interface Props {
  value: number | null | undefined;
  onChange: (next: number | null) => void;
  allowEmpty?: boolean;
  integer?: boolean;
  min?: number;
  step?: string | number;
  placeholder?: string;
  title?: string;
  className?: string;
  disabled?: boolean;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
}

/**
 * 面向日常高频录价的数字输入框：
 * 1. 滚轮滚动时不意外改动数值；
 * 2. 允许输入过程中短暂清空（不会立刻跳回 0）；
 * 3. 失焦时自动回填规范数值。
 */
export const NumberInput = forwardRef<HTMLInputElement, Props>(
  function NumberInput(
    {
      value,
      onChange,
      allowEmpty = false,
      integer = false,
      min,
      step,
      placeholder,
      title,
      className = '',
      disabled = false,
      onKeyDown,
    },
    ref,
  ) {
    const formatVal = (v: number | null | undefined) =>
      v === null || v === undefined || Number.isNaN(v) ? '' : String(v);

    const [text, setText] = useState<string>(() => formatVal(value));
    const [focused, setFocused] = useState(false);

    useEffect(() => {
      if (!focused) {
        setText(formatVal(value));
      }
    }, [value, focused]);

    const commit = (raw: string) => {
      const trimmed = raw.trim();
      if (trimmed === '') {
        if (allowEmpty) {
          onChange(null);
          setText('');
        } else {
          setText(formatVal(value));
        }
        return;
      }
      let num = Number(trimmed);
      if (!Number.isFinite(num)) {
        setText(formatVal(value));
        return;
      }
      if (integer) num = Math.round(num);
      if (min !== undefined && num < min) num = min;
      onChange(num);
      setText(String(num));
    };

    return (
      <input
        ref={ref}
        type="number"
        inputMode={integer ? 'numeric' : 'decimal'}
        step={step}
        min={min}
        disabled={disabled}
        placeholder={placeholder}
        title={title}
        value={text}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onBlur={() => {
          setFocused(false);
          commit(text);
        }}
        onWheel={(e) => {
          e.currentTarget.blur();
        }}
        onKeyDown={onKeyDown}
        onChange={(e) => {
          const raw = e.target.value;
          setText(raw);
          const trimmed = raw.trim();
          if (trimmed === '') {
            if (allowEmpty) onChange(null);
            return;
          }
          if (trimmed === '-' || trimmed.endsWith('.')) return;
          let num = Number(trimmed);
          if (!Number.isFinite(num)) return;
          if (integer) num = Math.round(num);
          onChange(num);
        }}
        className={`tabular-nums ${className}`}
      />
    );
  },
);
