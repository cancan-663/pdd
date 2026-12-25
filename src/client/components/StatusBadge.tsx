import type { ProductStatus, QueueTaskStatus, ShopLoginStatus } from '@shared/types';

/**
 * 统一的商品状态徽章：
 * - 蓝色：可提交（已通过提交前检查）
 * - 绿色：已存草稿（已收到保存成功回执且规格无缺漏）
 * - 橙色：待核实 / 待复核 / 待验证
 * - 红色：保存失败
 * - 灰色：待完善（缺主图、标题超长或无启用规格）
 */
export function ProductStatusBadge({
  status,
  unverified = false,
}: {
  status: ProductStatus;
  unverified?: boolean;
}) {
  const effectiveStatus: ProductStatus =
    status === 'draft_saved' && unverified ? 'pending_verify' : status;

  const map: Record<
    ProductStatus,
    { label: string; cls: string; dotCls: string; ping?: boolean }
  > = {
    draft_pending: {
      label: '待完善',
      cls: 'bg-[#eef1f6] text-[#455568] border-[#dce3ea]',
      dotCls: 'bg-[#6b7c93]',
    },
    ready: {
      label: '可提交',
      cls: 'bg-[#e6f2ff] text-[#145f9a] border-[#c8e1fb]',
      dotCls: 'bg-[#145f9a]',
    },
    queued: {
      label: '处理中',
      cls: 'bg-[#edf2ff] text-[#354cb4] border-[#d3ddfc]',
      dotCls: 'bg-[#4258c7]',
    },
    running: {
      label: '填写中',
      cls: 'bg-[#edf2ff] text-[#354cb4] border-[#c6d5fb]',
      dotCls: 'bg-[#4258c7]',
      ping: true,
    },
    paused_auth: {
      label: '待验证',
      cls: 'bg-[#fff2cf] text-[#995005] border-[#f2d48f]',
      dotCls: 'bg-[#c97a08]',
    },
    paused_review: {
      label: '待复核',
      cls: 'bg-[#fff2cf] text-[#995005] border-[#f2d48f]',
      dotCls: 'bg-[#d97706]',
    },
    pending_verify: {
      label: '待核实',
      cls: 'bg-[#fff2cf] text-[#995005] border-[#f2d48f]',
      dotCls: 'bg-[#d97706]',
    },
    draft_saved: {
      label: '已存草稿',
      cls: 'bg-[#e3f6ee] text-[#09694c] border-[#bee9d7]',
      dotCls: 'bg-[#087556]',
    },
    failed: {
      label: '保存失败',
      cls: 'bg-[#fdecec] text-[#b42318] border-[#f6c5c2]',
      dotCls: 'bg-[#c52b22]',
    },
  };
  const info = map[effectiveStatus] || map.draft_pending;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap ${info.cls}`}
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
      cls: 'bg-[#edf2ff] text-[#354cb4] border-[#d3ddfc]',
      dotCls: 'bg-[#4258c7]',
    },
    running: {
      label: '填写中',
      cls: 'bg-[#edf2ff] text-[#354cb4] border-[#c6d5fb]',
      dotCls: 'bg-[#4258c7]',
      ping: true,
    },
    paused_auth: {
      label: '待验证',
      cls: 'bg-[#fff2cf] text-[#995005] border-[#f2d48f]',
      dotCls: 'bg-[#c97a08]',
    },
    paused_review: {
      label: '待复核',
      cls: 'bg-[#fff2cf] text-[#995005] border-[#f2d48f]',
      dotCls: 'bg-[#d97706]',
    },
    pending_verify: {
      label: '待核实',
      cls: 'bg-[#fff2cf] text-[#995005] border-[#f2d48f]',
      dotCls: 'bg-[#d97706]',
    },
    succeeded: {
      label: '已存草稿',
      cls: 'bg-[#e3f6ee] text-[#09694c] border-[#bee9d7]',
      dotCls: 'bg-[#087556]',
    },
    failed: {
      label: '保存失败',
      cls: 'bg-[#fdecec] text-[#b42318] border-[#f6c5c2]',
      dotCls: 'bg-[#c52b22]',
    },
    cancelled: {
      label: '已取消',
      cls: 'bg-[#eef1f6] text-[#455568] border-[#dce3ea]',
      dotCls: 'bg-[#6b7c93]',
    },
  };
  const info = map[status] || map.queued;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap ${info.cls}`}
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
      cls: 'bg-[#eef1f6] text-[#455568] border-[#dce3ea]',
      dotCls: 'bg-[#6b7c93]',
    },
    logged_in: {
      label: '已登录',
      cls: 'bg-[#e3f6ee] text-[#09694c] border-[#bee9d7]',
      dotCls: 'bg-[#087556]',
    },
    expired: {
      label: '需扫码登录',
      cls: 'bg-[#fff2cf] text-[#995005] border-[#f2d48f]',
      dotCls: 'bg-[#c97a08]',
    },
  };
  const info = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap ${info.cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${info.dotCls}`} />
      {info.label}
    </span>
  );
}
