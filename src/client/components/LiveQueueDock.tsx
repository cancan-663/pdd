import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Play,
  XCircle,
  ExternalLink,
  Activity,
  CheckCircle2,
  AlertTriangle,
  PauseCircle,
  X,
  ArrowRight,
} from 'lucide-react';
import type { QueueEngineState, QueueTask, Shop } from '@shared/types';
import { TaskStatusBadge } from './StatusBadge';

interface Props {
  tasks: QueueTask[];
  shops: Shop[];
  queueState: QueueEngineState | null;
  onResumeShop: (shopId: string) => Promise<void>;
  onCancelTask: (taskId: string) => Promise<void>;
  onJumpToLogs: () => void;
  onViewPendingIssues?: () => void;
  onVisibleChange?: (visible: boolean) => void;
}

const FINISHED_TTL_MS = 180_000;
const BATCH_WINDOW_MS = 10 * 60_000;

export function LiveQueueDock({
  tasks,
  shops,
  queueState,
  onResumeShop,
  onCancelTask,
  onJumpToLogs,
  onViewPendingIssues,
  onVisibleChange,
}: Props) {
  const [expanded, setExpanded] = useState(true);
  const [dismissedAt, setDismissedAt] = useState<number>(0);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  // 记录页面挂载时间：只有本次会话中实际运行/完成的任务才会自动弹出“本批处理完成”结果单，避免刚打开页面就挡住底部操作栏
  const [mountedAt] = useState<number>(() => Date.now());

  const activeTasks = tasks.filter(
    (t) =>
      t.status === 'running' ||
      t.status === 'queued' ||
      t.status === 'paused_auth',
  );
  const runningTask = tasks.find((t) => t.status === 'running');
  const pausedAuthTask = tasks.find((t) => t.status === 'paused_auth');
  const pausedShopIds = queueState?.pausedShopIds || [];
  const hasPausedShop = pausedShopIds.length > 0;
  const latestTask = runningTask || pausedAuthTask || activeTasks[0] || tasks[0];

  const latestFinishedMs = tasks[0]?.finishedAt
    ? new Date(tasks[0].finishedAt).getTime()
    : 0;
  const recentFinished =
    latestFinishedMs > mountedAt + 1500 &&
    nowTick - latestFinishedMs < FINISHED_TTL_MS;

  useEffect(() => {
    if (activeTasks.length > 0 || hasPausedShop || !recentFinished) return;
    const waitMs = Math.max(
      500,
      FINISHED_TTL_MS - (Date.now() - latestFinishedMs) + 200,
    );
    const timer = window.setTimeout(() => setNowTick(Date.now()), waitMs);
    return () => window.clearTimeout(timer);
  }, [activeTasks.length, hasPausedShop, recentFinished, latestFinishedMs]);

  const latestCreatedMs = tasks[0] ? new Date(tasks[0].createdAt).getTime() : 0;
  useEffect(() => {
    if (activeTasks.length > 0 && latestCreatedMs > dismissedAt) {
      setDismissedAt(0);
    }
  }, [activeTasks.length, latestCreatedMs, dismissedAt]);

  // 统计最近这一批结束的任务结果单（已存草稿 / 等待核实 / 保存失败 / 待人工复核）
  const batchSummary = useMemo(() => {
    if (tasks.length === 0) return null;
    const anchorMs = latestFinishedMs || latestCreatedMs || Date.now();
    const recentBatch = tasks.filter((t) => {
      const ts = new Date(t.finishedAt || t.createdAt).getTime();
      return Math.abs(anchorMs - ts) <= BATCH_WINDOW_MS && t.status !== 'cancelled';
    });
    if (recentBatch.length === 0) return null;
    const saved = recentBatch.filter((t) => t.status === 'succeeded').length;
    const verify = recentBatch.filter((t) => t.status === 'pending_verify').length;
    const failed = recentBatch.filter((t) => t.status === 'failed').length;
    const review = recentBatch.filter((t) => t.status === 'paused_review').length;
    const pendingTotal = verify + failed + review;
    return { total: recentBatch.length, saved, verify, failed, review, pendingTotal };
  }, [tasks, latestFinishedMs, latestCreatedMs]);

  const manualPauseOnly = activeTasks.length === 0 && hasPausedShop;
  const showBatchSummary =
    activeTasks.length === 0 &&
    !hasPausedShop &&
    Boolean(batchSummary && recentFinished && latestCreatedMs > dismissedAt);

  const shouldShow =
    activeTasks.length > 0 || hasPausedShop || showBatchSummary;

  useEffect(() => {
    onVisibleChange?.(shouldShow);
  }, [shouldShow, onVisibleChange]);

  if (!shouldShow) return null;

  const queuedCount = tasks.filter((t) => t.status === 'queued').length;
  const focusTask = runningTask || pausedAuthTask || activeTasks[0] || latestTask;
  const latestLog = focusTask?.logs[focusTask.logs.length - 1];
  const firstPausedShopId = pausedShopIds[0];
  const firstPausedShop = shops.find((s) => s.id === firstPausedShopId);

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="fixed bottom-5 right-5 z-40 animate-pop-in inline-flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-[#182336] text-white text-xs font-medium shadow-[0_14px_34px_-4px_rgba(19,40,68,0.38)] hover:bg-[#24334b] transition-all"
      >
        {runningTask ? (
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sky-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-sky-400" />
          </span>
        ) : pausedAuthTask ? (
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
        ) : manualPauseOnly ? (
          <PauseCircle className="w-3.5 h-3.5 text-slate-300" />
        ) : batchSummary && batchSummary.pendingTotal > 0 ? (
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
        )}
        <span className="tabular-nums">
          {runningTask
            ? `${runningTask.styleCode} · ${runningTask.currentStep} (${runningTask.progress}%)`
            : pausedAuthTask
              ? `${pausedAuthTask.shopName} 待验证`
              : manualPauseOnly
                ? `${firstPausedShop?.name || '店铺'}队列已暂停`
                : activeTasks.length > 0
                  ? `处理中 ${activeTasks.length} 款`
                  : batchSummary && batchSummary.pendingTotal > 0
                    ? `本批完成 · ${batchSummary.pendingTotal} 款待处理`
                    : '本批处理完成'}
        </span>
        <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
      </button>
    );
  }

  return (
    <div className="fixed bottom-5 right-5 z-40 w-[368px] max-w-[calc(100vw-2rem)] modal-surface overflow-hidden animate-pop-in">
      <div className="px-4 py-2.5 bg-[#182336] text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-3.5 h-3.5 text-sky-300 shrink-0" />
          <span className="text-[13px] font-semibold truncate">
            {showBatchSummary ? '本批处理完成' : '草稿队列进度'}
          </span>
          {activeTasks.length > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-white/15 text-xs tabular-nums">
              剩余 {activeTasks.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onJumpToLogs}
            className="px-2 py-0.5 rounded text-xs text-slate-300 hover:text-white hover:bg-white/10 inline-flex items-center gap-1"
          >
            记录
            <ExternalLink className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/10"
            title="收起"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          {activeTasks.length === 0 && !hasPausedShop && (
            <button
              type="button"
              onClick={() => setDismissedAt(Date.now())}
              className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/10"
              title="关闭"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 每批任务结束的结果汇总单 */}
      {showBatchSummary && batchSummary ? (
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-2 gap-2 text-[13px] tabular-nums">
            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#e3f6ee]/70 text-[#09694c]">
              <span>🟢 已存草稿</span>
              <strong>{batchSummary.saved} 款</strong>
            </div>
            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#fff2cf]/80 text-[#995005]">
              <span>🟠 等待核实</span>
              <strong>{batchSummary.verify} 款</strong>
            </div>
            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#fdecec]/80 text-[#b42318]">
              <span>🔴 保存失败</span>
              <strong>{batchSummary.failed} 款</strong>
            </div>
            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#eef1f6] text-[#455568]">
              <span>⚪ 待人工复核</span>
              <strong>{batchSummary.review} 款</strong>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {batchSummary.pendingTotal > 0 ? (
              <button
                type="button"
                onClick={() => {
                  onViewPendingIssues?.();
                  setDismissedAt(Date.now());
                }}
                className="btn-primary flex-1 h-9 px-3.5 rounded-lg text-[13px] font-semibold inline-flex items-center justify-center gap-1.5"
              >
                查看待处理的 {batchSummary.pendingTotal} 款
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <div className="text-xs text-[#09694c] font-medium">
                本批商品已全部确认存入草稿箱，可放心核对。
              </div>
            )}
          </div>
        </div>
      ) : manualPauseOnly ? (
        <div className="p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[#182336] truncate">
              「{firstPausedShop?.name || '目标店铺'}」队列已暂停
            </div>
            <div className="text-xs text-[#54657a] mt-0.5">
              恢复后将继续执行该店排队任务
            </div>
          </div>
          {firstPausedShopId && (
            <button
              type="button"
              onClick={() => void onResumeShop(firstPausedShopId)}
              className="btn-dark h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1 shrink-0"
            >
              <Play className="w-3 h-3" />
              恢复队列
            </button>
          )}
        </div>
      ) : focusTask ? (
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <TaskStatusBadge status={focusTask.status} />
              <span className="font-mono text-xs bg-[#eef1f6] text-[#182336] px-1.5 py-0.5 rounded font-semibold shrink-0">
                {focusTask.styleCode}
              </span>
              <span className="text-xs font-medium text-[#54657a] truncate">
                {focusTask.shopName}
              </span>
            </div>
            <span className="text-xs font-semibold text-[#182336] tabular-nums shrink-0">
              {focusTask.progress}%
            </span>
          </div>

          <div className="h-1.5 bg-[#eef1f6] rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                focusTask.status === 'failed'
                  ? 'bg-[#c52b22]'
                  : focusTask.status === 'succeeded'
                    ? 'bg-[#087556]'
                    : focusTask.status === 'paused_auth' ||
                        focusTask.status === 'pending_verify'
                      ? 'bg-amber-500'
                      : 'bg-[#26598b]'
              }`}
              style={{ width: `${focusTask.progress}%` }}
            />
          </div>

          <div className="text-[13px] text-[#182336] font-medium truncate">
            {focusTask.currentStep}
          </div>

          {latestLog && (
            <div className="px-2.5 py-1.5 rounded-lg bg-[#182336] text-slate-200 font-mono text-xs truncate">
              {latestLog.message}
            </div>
          )}

          <div className="flex items-center justify-between pt-0.5 text-xs text-[#54657a]">
            <span className="tabular-nums">
              {queuedCount > 0 ? `后方还有 ${queuedCount} 款等待` : '当前为队尾商品'}
            </span>
            <div className="flex items-center gap-1.5">
              {(focusTask.status === 'paused_auth' ||
                (focusTask.status === 'queued' &&
                  pausedShopIds.includes(focusTask.shopId))) && (
                <button
                  type="button"
                  onClick={() => void onResumeShop(focusTask.shopId)}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[#995005] text-white text-xs font-semibold hover:opacity-90"
                >
                  <Play className="w-3 h-3" />
                  继续队列
                </button>
              )}
              {(focusTask.status === 'queued' ||
                focusTask.status === 'paused_auth') && (
                <button
                  type="button"
                  onClick={() => void onCancelTask(focusTask.id)}
                  className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-[#f6c5c2] text-[#c52b22] hover:bg-[#fdecec] text-xs"
                >
                  <XCircle className="w-3 h-3" />
                  取消
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
