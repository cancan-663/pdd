import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Info,
  AlertTriangle,
  X,
} from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastOptions {
  type?: ToastType;
  title?: string;
  message: string;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
}

interface ToastItem extends ToastOptions {
  id: string;
  type: ToastType;
}

interface ToastContextValue {
  show: (opts: ToastOptions) => string;
  success: (message: string, opts?: Partial<ToastOptions>) => string;
  error: (message: string, opts?: Partial<ToastOptions>) => string;
  info: (message: string, opts?: Partial<ToastOptions>) => string;
  warning: (message: string, opts?: Partial<ToastOptions>) => string;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const show = useCallback(
    (opts: ToastOptions) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const type: ToastType = opts.type || 'info';
      const duration = opts.durationMs ?? (type === 'error' ? 5000 : 3200);
      setItems((prev) => [...prev.slice(-3), { ...opts, id, type }]);
      if (duration > 0) {
        window.setTimeout(() => {
          dismiss(id);
        }, duration);
      }
      return id;
    },
    [dismiss],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      show,
      dismiss,
      success: (message, opts) => show({ ...opts, type: 'success', message }),
      error: (message, opts) => show({ ...opts, type: 'error', message }),
      info: (message, opts) => show({ ...opts, type: 'info', message }),
      warning: (message, opts) => show({ ...opts, type: 'warning', message }),
    }),
    [show, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="fixed top-16 right-5 z-[80] flex flex-col gap-2.5 w-full max-w-sm pointer-events-none"
      >
        {items.map((item) => (
          <ToastCard key={item.id} item={item} onDismiss={() => dismiss(item.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastCard({
  item,
  onDismiss,
}: {
  item: ToastItem;
  onDismiss: () => void;
}) {
  const styles: Record<
    ToastType,
    { icon: ReactNode; ring: string; bg: string; text: string }
  > = {
    success: {
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />,
      ring: 'ring-emerald-600/15',
      bg: 'bg-white/95',
      text: 'text-slate-800',
    },
    error: {
      icon: <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />,
      ring: 'ring-rose-600/20',
      bg: 'bg-white/95',
      text: 'text-slate-900',
    },
    warning: {
      icon: <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />,
      ring: 'ring-amber-500/25',
      bg: 'bg-white/95',
      text: 'text-slate-800',
    },
    info: {
      icon: <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />,
      ring: 'ring-slate-900/10',
      bg: 'bg-white/95',
      text: 'text-slate-800',
    },
  };

  const s = styles[item.type];

  return (
    <div
      className={`pointer-events-auto animate-pop-in rounded-xl ${s.bg} backdrop-blur-md px-3.5 py-3 shadow-[0_8px_28px_-4px_rgba(15,23,42,0.14)] ring-1 ${s.ring} flex items-start gap-2.5`}
    >
      {s.icon}
      <div className="flex-1 min-w-0">
        {item.title && (
          <div className="text-xs font-semibold text-slate-900 mb-0.5">
            {item.title}
          </div>
        )}
        <div className={`text-xs leading-relaxed ${s.text}`}>{item.message}</div>
        {item.actionLabel && item.onAction && (
          <button
            type="button"
            onClick={async () => {
              await item.onAction?.();
              onDismiss();
            }}
            className="mt-1.5 text-xs font-semibold text-[#e02e24] hover:underline"
          >
            {item.actionLabel}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="p-0.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
        aria-label="关闭通知"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
