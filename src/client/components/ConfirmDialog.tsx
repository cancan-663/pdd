import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, HelpCircle, X } from 'lucide-react';

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((result: boolean) => void) | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const prevActiveElRef = useRef<HTMLElement | null>(null);

  const closeWith = useCallback((result: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setDialog(null);
    const prev = prevActiveElRef.current;
    prevActiveElRef.current = null;
    if (prev && typeof prev.focus === 'function') {
      window.setTimeout(() => prev.focus(), 0);
    }
    resolve?.(result);
  }, []);

  const confirm = useCallback<ConfirmFn>((options) => {
    if (resolverRef.current) {
      resolverRef.current(false);
    }
    prevActiveElRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialog(options);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  // 打开确认框时锁定键盘焦点在弹窗内部（Focus Trap），并响应 Esc 关闭
  useEffect(() => {
    if (!dialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeWith(false);
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !panelRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || active === last || !panelRef.current.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [dialog, closeWith]);

  const isDanger = dialog?.tone === 'danger';

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {dialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-[#182336]/45 backdrop-blur-[2px] animate-fade-in"
          onClick={() => closeWith(false)}
        >
          <div
            ref={panelRef}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md modal-surface p-5 space-y-4 animate-pop-in"
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  isDanger
                    ? 'bg-rose-50 text-[#c52b22]'
                    : 'bg-amber-50 text-[#995005]'
                }`}
              >
                {isDanger ? (
                  <AlertTriangle className="w-5 h-5" />
                ) : (
                  <HelpCircle className="w-5 h-5" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h3
                  id="confirm-dialog-title"
                  className="text-[15px] font-semibold text-[#182336]"
                >
                  {dialog.title}
                </h3>
                <p className="text-[13px] text-[#54657a] leading-relaxed mt-1.5 whitespace-pre-line">
                  {dialog.description}
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭弹窗"
                onClick={() => closeWith(false)}
                className="p-1 rounded-lg text-[#54657a] hover:text-[#182336] hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                autoFocus={isDanger}
                onClick={() => closeWith(false)}
                className="btn-secondary h-9 px-4 rounded-lg text-[13px] font-medium"
              >
                {dialog.cancelLabel || '取消'}
              </button>
              <button
                type="button"
                autoFocus={!isDanger}
                onClick={() => closeWith(true)}
                className={`h-9 px-4 rounded-lg text-[13px] font-semibold text-white transition-all active:scale-[0.985] ${
                  isDanger
                    ? 'bg-[#c52b22] hover:bg-[#b6251e] border border-[#a32019]'
                    : 'btn-primary'
                }`}
              >
                {dialog.confirmLabel || '确认应用'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm must be used within ConfirmProvider');
  }
  return ctx;
}
