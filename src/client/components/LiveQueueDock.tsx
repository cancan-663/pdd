import { useEffect, useState } from 'react';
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
  onVisibleChange?: (visible: boolean) => void;
}

const FINISHED_TTL_MS = 90_000;

export function LiveQueueDock({
  tasks,
  shops,
  queueState,
  onResumeShop,
  onCancelTask,
  onJumpToLogs,
  onVisibleChange,
}: Props) {
  const [expanded, setExpanded] = useState(true);
  const [dismissedAt, setDismissedAt] = useState<number>(0);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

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
    latestFinishedMs > 0 && nowTick - latestFinishedMs < FINISHED_TTL_MS;

  // 到期后主动触发重渲染，避免完成后永远挂在角落
  useEffect(() => {
    if (activeTasks.length > 0 || hasPausedShop || !recentFinished) return;
    const waitMs = Math.max(500, FINISHED_TTL_MS - (Date.now() - latestFinishedMs) + 200);
    const timer = window.setTimeout(() => setNowTick(Date.now()), waitMs);
    return () => window.clearTimeout(timer);
  }, [activeTasks.length, hasPausedShop, recentFinished, latestFinishedMs]);

  const latestCreatedMs = tasks[0] ? new Date(tasks[0].createdAt).getTime() : 0;
  useEffect(() => {
    if (activeTasks.length > 0 && latestCreatedMs > dismissedAt) {
      setDismissedAt(0);
    }
  }, [activeTasks.length, latestCreatedMs, dismissedAt]);

  // 仅当有手动暂停且无进行中/等待任务时，展示简洁的暂停提示而非旧任务
  const manualPauseOnly = activeTasks.length === 0 && hasPausedShop;

  const shouldShow =
    activeTasks.length > 0 ||
    hasPausedShop ||
    Boolean(latestTask && recentFinished && latestCreatedMs > dismissedAt);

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
        className="fixed bottom-5 right-5 z-40 animate-pop-in inline-flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-slate-900 text-white text-xs font-medium shadow-[0_14px_34px_-4px_rgba(15,23,42,0.38)] ring-1 ring-white/10 hover:bg-slate-800 transition-all"
      >
        {runningTask ? (
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-400" />
          </span>
        ) : pausedAuthTask ? (
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
        ) : manualPauseOnly ? (
          <PauseCircle className="w-3.5 h-3.5 text-slate-300" />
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
                  ? `排队中 ${activeTasks.length} 项`
                  : '本批推送已完成'}
        </span>
        <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
      </button>
    );
  }

  return (
    <div className="fixed bottom-5 right-5 z-40 w-[360px] max-w-[calc(100vw-2rem)] bg-white/95 backdrop-blur-md rounded-2xl shadow-[0_22px_50px_-10px_rgba(15,23,42,0.24)] ring-1 ring-slate-900/12 overflow-hidden animate-pop-in">
      <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <span className="text-xs font-semibold truncate">实时上架队列</span>
          {activeTasks.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-white/15 text-[11px] tabular-nums">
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
            日志
            <ExternalLink className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/10"
            title="收起成悬浮胶囊"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          {activeTasks.length === 0 && !hasPausedShop && (
            <button
              type="button"
              onClick={() => setDismissedAt(Date.now())}
              className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/10"
              title="关闭提示"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {manualPauseOnly ? (
        <div className="p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-800 truncate">
              「{firstPausedShop?.name || '目标店铺'}」已手动暂停
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              新加入的任务将暂缓执行
            </div>
          </div>
          {firstPausedShopId && (
            <button
              type="button"
              onClick={() => void onResumeShop(firstPausedShopId)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 shrink-0"
            >
              <Play className="w-3 h-3" />
              恢复队列
            </button>
          )}
        </div>
      ) : focusTask ? (
        <div className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <TaskStatusBadge status={focusTask.status} />
              <span className="font-mono text-xs bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-semibold shrink-0">
                {focusTask.styleCode}
              </span>
              <span className="text-xs font-medium text-slate-700 truncate">
                {focusTask.shopName}
              </span>
            </div>
            <span className="text-xs font-semibold text-slate-700 tabular-nums shrink-0">
              {focusTask.progress}%
            </span>
          </div>

          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                focusTask.status === 'failed'
                  ? 'bg-rose-500'
                  : focusTask.status === 'succeeded'
                    ? 'bg-emerald-500'
                    : focusTask.status === 'paused_auth'
                      ? 'bg-amber-500'
                      : 'bg-indigo-600'
              }`}
              style={{ width: `${focusTask.progress}%` }}
            />
          </div>

          <div className="text-xs text-slate-700 font-medium truncate">
            {focusTask.currentStep}
          </div>

          {latestLog && (
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-950 text-slate-300 font-mono text-[11px] truncate">
              {latestLog.message}
            </div>
          )}

          <div className="flex items-center justify-between pt-0.5 text-xs text-slate-500">
            <span className="tabular-nums">
              {queuedCount > 0 ? `后方还有 ${queuedCount} 条等待` : '当前为队尾任务'}
            </span>
            <div className="flex items-center gap-1.5">
              {(focusTask.status === 'paused_auth' ||
                (focusTask.status === 'queued' &&
                  pausedShopIds.includes(focusTask.shopId))) && (
                <button
                  type="button"
                  onClick={() => void onResumeShop(focusTask.shopId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700"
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
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs"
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
