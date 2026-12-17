import type { ProductStatus, QueueTaskStatus, ShopLoginStatus } from '@shared/types';

export function ProductStatusBadge({
  status,
  unverified = false,
}: {
  status: ProductStatus;
  unverified?: boolean;
}) {
  const map: Record<
    ProductStatus,
    { label: string; cls: string; dotCls: string; ping?: boolean }
  > = {
    draft_pending: {
      label: '待整理',
      cls: 'bg-slate-100/90 text-slate-600 border-slate-200/80',
      dotCls: 'bg-slate-400',
    },
    ready: {
      label: '已就绪',
      cls: 'bg-sky-50 text-sky-700 border-sky-200/80',
      dotCls: 'bg-sky-500',
    },
    queued: {
      label: '排队中',
      cls: 'bg-violet-50 text-violet-700 border-violet-200/80',
      dotCls: 'bg-violet-500',
    },
    running: {
      label: '填表中',
      cls: 'bg-indigo-50 text-indigo-700 border-indigo-200/90',
      dotCls: 'bg-indigo-600',
      ping: true,
    },
    paused_auth: {
      label: '待验证',
      cls: 'bg-amber-50 text-amber-800 border-amber-300/90',
      dotCls: 'bg-amber-500',
    },
    draft_saved: unverified
      ? {
          label: '已存(待核实)',
          cls: 'bg-amber-50 text-amber-800 border-amber-300/90',
          dotCls: 'bg-amber-500',
        }
      : {
          label: '已入草稿箱',
          cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
          dotCls: 'bg-emerald-500',
        },
    failed: {
      label: '上架失败',
      cls: 'bg-rose-50 text-rose-700 border-rose-200/80',
      dotCls: 'bg-rose-500',
    },
  };
  const info = map[status] || map.draft_pending;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${info.cls}`}
    >
      <span className="relative flex h-1.5 w-1.5 shrink-0">
        {info.ping && (
          <span
            className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${info.dotCls}`}
          />
        )}
        <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${info.dotCls}`} />
      </span>
      {info.label}
    </span>
  );
}

export function TaskStatusBadge({ status }: { status: QueueTaskStatus }) {
  const map: Record<
    QueueTaskStatus,
    { label: string; cls: string; dotCls: string; ping?: boolean }
  > = {
    queued: {
      label: '排队中',
      cls: 'bg-violet-50 text-violet-700 border-violet-200/80',
      dotCls: 'bg-violet-500',
    },
    running: {
      label: '填表中',
      cls: 'bg-indigo-50 text-indigo-700 border-indigo-200/90',
      dotCls: 'bg-indigo-600',
      ping: true,
    },
    paused_auth: {
      label: '待扫码/验证',
      cls: 'bg-amber-50 text-amber-800 border-amber-300/90',
      dotCls: 'bg-amber-500',
    },
    succeeded: {
      label: '已存草稿',
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
      dotCls: 'bg-emerald-500',
    },
    failed: {
      label: '失败',
      cls: 'bg-rose-50 text-rose-700 border-rose-200/80',
      dotCls: 'bg-rose-500',
    },
    cancelled: {
      label: '已取消',
      cls: 'bg-slate-100 text-slate-500 border-slate-200/80',
      dotCls: 'bg-slate-400',
    },
  };
  const info = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${info.cls}`}
    >
      <span className="relative flex h-1.5 w-1.5 shrink-0">
        {info.ping && (
          <span
            className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${info.dotCls}`}
          />
        )}
        <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${info.dotCls}`} />
      </span>
      {info.label}
    </span>
  );
}

export function ShopLoginBadge({ status }: { status: ShopLoginStatus }) {
  const map: Record<
    ShopLoginStatus,
    { label: string; cls: string; dotCls: string }
  > = {
    unknown: {
      label: '未检测',
      cls: 'bg-slate-100 text-slate-600 border-slate-200/80',
      dotCls: 'bg-slate-400',
    },
    logged_in: {
      label: '已登录',
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
      dotCls: 'bg-emerald-500',
    },
    expired: {
      label: '需扫码登录',
      cls: 'bg-amber-50 text-amber-700 border-amber-300/90',
      dotCls: 'bg-amber-500',
    },
  };
  const info = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${info.cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${info.dotCls}`} />
      {info.label}
    </span>
  );
}
