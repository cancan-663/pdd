import { useEffect, useMemo, useState } from 'react';
import {
  Store,
  Plus,
  ExternalLink,
  RefreshCw,
  Play,
  Pause,
  RotateCcw,
  XCircle,
  ScanSearch,
  Save,
  Trash2,
  Image as ImageIcon,
  X,
  Copy,
  Pencil,
  Info,
  ChevronDown,
  ChevronRight,
  Search,
  Loader2,
  Clock,
  FolderOpen,
} from 'lucide-react';
import type {
  BrowserChannel,
  PddSelectorConfig,
  QueueEngineState,
  QueueTask,
  QueueTaskStatus,
  Shop,
} from '@shared/types';
import { api, fileUrl } from '../api/client';
import { ShopLoginBadge, TaskStatusBadge } from '../components/StatusBadge';
import { WorkbenchDiagnosticCard } from '../components/WorkbenchDiagnosticCard';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import {
  formatDuration,
  formatSecondsRange,
  formatShortTime,
} from '../utils/format';

interface Props {
  shops: Shop[];
  queueState: QueueEngineState | null;
  tasks: QueueTask[];
  selectors: PddSelectorConfig | null;
  onOpenDraft: (shopId?: string | null, url?: string | null) => Promise<void>;
  onRefresh: () => Promise<void>;
}

const CHANNEL_LABEL: Record<BrowserChannel, string> = {
  chromium: '内置独立浏览器（防串号）',
  msedge: '系统 Edge 浏览器',
  chrome: '系统 Chrome 浏览器',
};

const THROTTLE_PRESETS = [
  { label: '快速', minMs: 1500, maxMs: 3000 },
  { label: '标准', minMs: 2500, maxMs: 5500 },
  { label: '稳妥', minMs: 5000, maxMs: 10000 },
];

export function ShopsLogsPage({
  shops,
  queueState,
  tasks,
  selectors,
  onOpenDraft,
  onRefresh,
}: Props) {
  const toast = useToast();
  const confirm = useConfirm();

  const [subTab, setSubTab] = useState<'shops_logs' | 'selectors'>('shops_logs');
  const [newShopName, setNewShopName] = useState('');
  const [newShopChannel, setNewShopChannel] =
    useState<BrowserChannel>('chromium');
  const [newShopShipping, setNewShopShipping] = useState('全国包邮模板');
  const [editingShopId, setEditingShopId] = useState<string | null>(null);
  const [editShopDraft, setEditShopDraft] = useState<{
    name: string;
    browserChannel: BrowserChannel;
    defaultShippingTemplate: string;
  } | null>(null);

  const [busyShopId, setBusyShopId] = useState<string | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [previewShot, setPreviewShot] = useState<string | null>(null);

  // 日志筛选与展开状态（默认仅自动展开运行中/失败/待验证）
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | QueueTaskStatus>('all');
  const [logShopFilter, setLogShopFilter] = useState('all');
  const [logKeyword, setLogKeyword] = useState('');
  const [expandedTaskIds, setExpandedTaskIds] = useState<Set<string>>(new Set());
  const [collapsedTaskIds, setCollapsedTaskIds] = useState<Set<string>>(new Set());

  // 选择器校准状态：用 rawTexts 保存原始多行文本，避免 onChange 吃掉回车换行
  const [selDraft, setSelDraft] = useState<PddSelectorConfig | null>(selectors);
  const [rawSelectors, setRawSelectors] = useState<Record<string, string>>({});
  const [savingSelectors, setSavingSelectors] = useState(false);
  const [probeShopId, setProbeShopId] = useState(shops[0]?.id || '');
  const [probeResult, setProbeResult] = useState<{
    url: string;
    title: string;
    elements: Array<{
      tag: string;
      type: string;
      placeholder: string;
      text: string;
      suggestedSelector: string;
    }>;
  } | null>(null);
  const [probing, setProbing] = useState(false);

  useEffect(() => {
    if (!selectors) {
      setSelDraft(null);
      setRawSelectors({});
      return;
    }
    setSelDraft(structuredClone(selectors));
    const raw: Record<string, string> = {};
    for (const f of selectors.fields) {
      raw[f.key] = f.selectors.join('\n');
    }
    setRawSelectors(raw);
  }, [selectors]);

  useEffect(() => {
    if (!probeShopId && shops[0]?.id) setProbeShopId(shops[0].id);
  }, [shops, probeShopId]);

  useEffect(() => {
    if (!previewShot) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPreviewShot(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewShot]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSwitchMode = async (mode: 'pdd' | 'mock') => {
    setSwitchingMode(true);
    try {
      await api.switchTargetMode(mode);
      await onRefresh();
      if (mode === 'pdd') {
        toast.warning(
          '已切换至「真实拼多多商家后台」，推送前请确认扫码登录并核实控件校准',
        );
      } else {
        toast.info('已切换至「演练沙盒」，可安全验证完整推送链路');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleCreateShop = async () => {
    const name = newShopName.trim();
    if (!name) {
      toast.warning('请输入新店铺名称');
      return;
    }
    try {
      await api.createShop({
        name,
        browserChannel: newShopChannel,
        defaultShippingTemplate: newShopShipping.trim(),
      });
      setNewShopName('');
      await onRefresh();
      toast.success(`已添加店铺「${name}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveShopEdit = async (shopId: string) => {
    if (!editShopDraft || !editShopDraft.name.trim()) return;
    try {
      await api.updateShop(shopId, {
        name: editShopDraft.name.trim(),
        browserChannel: editShopDraft.browserChannel,
        defaultShippingTemplate: editShopDraft.defaultShippingTemplate.trim(),
      });
      setEditingShopId(null);
      setEditShopDraft(null);
      await onRefresh();
      toast.success('店铺配置已更新');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteShop = async (shop: Shop) => {
    const ok = await confirm({
      title: `删除店铺「${shop.name}」？`,
      description:
        '删除后将关闭该店关联的独立浏览器会话；已绑定此店铺的商品会变为「未指定店铺」，可随时重新分配。',
      confirmLabel: '确认删除店铺',
      cancelLabel: '保留',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api.deleteShop(shop.id);
      await onRefresh();
      toast.success(`已删除店铺「${shop.name}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenLogin = async (shopId: string) => {
    setBusyShopId(shopId);
    try {
      const res = await api.openShopLogin(shopId);
      await onRefresh();
      toast.info(res.detail);
    } catch (err) {
      toast.error(
        `打开登录窗口失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setBusyShopId(null);
    }
  };

  const handleCheckLogin = async (shopId: string) => {
    setBusyShopId(shopId);
    try {
      const res = await api.checkShopLogin(shopId);
      await onRefresh();
      if (res.status === 'logged_in') toast.success(res.detail);
      else toast.warning(res.detail);
    } catch (err) {
      toast.error(
        `检测登录态失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setBusyShopId(null);
    }
  };

  const handleSetThrottle = async (minMs: number, maxMs: number) => {
    try {
      await api.updateQueueConfig({ throttleMinMs: minMs, throttleMaxMs: maxMs });
      await onRefresh();
      toast.success(`防风控间隔已设为 ${formatSecondsRange(minMs, maxMs)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRetryTask = async (task: QueueTask) => {
    setBusyTaskId(task.id);
    try {
      await api.retryTask(task.id);
      await onRefresh();
      toast.info(`已重新加入队列：${task.styleCode}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleCancelTask = async (task: QueueTask) => {
    setBusyTaskId(task.id);
    try {
      await api.cancelTask(task.id);
      await onRefresh();
      toast.info(`已取消任务：${task.styleCode}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleApproveReviewTask = async (task: QueueTask) => {
    setBusyTaskId(task.id);
    try {
      await api.approveReviewTask(task.id);
      await onRefresh();
      toast.success(`已确认复核并单独放行「${task.styleCode}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleRetryAllFailed = async () => {
    try {
      const res = await api.retryAllFailedTasks();
      await onRefresh();
      toast.success(
        res.tasks.length > 0
          ? `已将 ${res.tasks.length} 个失败商品重新加入队列`
          : '没有可重试的失败任务',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleClearFinished = async () => {
    const ok = await confirm({
      title: '清理已结束的任务日志？',
      description: '将删除所有「已存草稿」「失败」「已取消」的历史执行记录（不会影响工作台商品）。',
      confirmLabel: '确认清理',
      cancelLabel: '取消',
    });
    if (!ok) return;
    try {
      const res = await api.clearFinishedTasks();
      await onRefresh();
      toast.success(`已清理 ${res.clearedCount} 条历史记录`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleProbeDom = async () => {
    if (!probeShopId) return;
    setProbing(true);
    try {
      const res = await api.probeShopDom(probeShopId, selDraft?.publishUrl);
      setProbeResult(res);
      toast.success(`已抓取页面上的 ${res.elements.length} 个可交互控件`);
    } catch (err) {
      toast.error(
        `抓取失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setProbing(false);
    }
  };

  const handleSaveSelectors = async () => {
    if (!selDraft) return;
    setSavingSelectors(true);
    try {
      const normalized: PddSelectorConfig = {
        ...selDraft,
        fields: selDraft.fields.map((f) => ({
          ...f,
          selectors: (rawSelectors[f.key] ?? f.selectors.join('\n'))
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        })),
      };
      await api.saveSelectors(normalized);
      await onRefresh();
      toast.success('发布页控件校准规则已保存');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingSelectors(false);
    }
  };

  const isMockMode = Boolean(selDraft?.publishUrl.includes('/mock-pdd/'));
  const failedCount = tasks.filter((t) => t.status === 'failed').length;
  const finishedCount = tasks.filter(
    (t) =>
      t.status === 'succeeded' ||
      t.status === 'failed' ||
      t.status === 'cancelled',
  ).length;

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (logStatusFilter !== 'all' && t.status !== logStatusFilter) return false;
      if (logShopFilter !== 'all' && t.shopId !== logShopFilter) return false;
      if (logKeyword.trim()) {
        const kw = logKeyword.toLowerCase();
        return (
          t.styleCode.toLowerCase().includes(kw) ||
          t.productTitle.toLowerCase().includes(kw) ||
          t.shopName.toLowerCase().includes(kw)
        );
      }
      return true;
    });
  }, [tasks, logStatusFilter, logShopFilter, logKeyword]);

  const isTaskExpanded = (task: QueueTask) => {
    if (expandedTaskIds.has(task.id)) return true;
    if (collapsedTaskIds.has(task.id)) return false;
    return (
      task.status === 'running' ||
      task.status === 'failed' ||
      task.status === 'paused_auth' ||
      task.status === 'pending_verify' ||
      task.status === 'paused_review'
    );
  };

  const toggleTaskExpand = (task: QueueTask) => {
    const currently = isTaskExpanded(task);
    if (currently) {
      setExpandedTaskIds((prev) => {
        const next = new Set(prev);
        next.delete(task.id);
        return next;
      });
      setCollapsedTaskIds((prev) => new Set(prev).add(task.id));
    } else {
      setCollapsedTaskIds((prev) => {
        const next = new Set(prev);
        next.delete(task.id);
        return next;
      });
      setExpandedTaskIds((prev) => new Set(prev).add(task.id));
    }
  };

  const curMin = queueState?.throttleMinMs ?? 2500;
  const curMax = queueState?.throttleMaxMs ?? 5500;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubTab('shops_logs')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'shops_logs' ? 'btn-dark' : 'btn-secondary'
            }`}
          >
            多店铺与执行日志 ({tasks.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('selectors')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'selectors' ? 'btn-dark' : 'btn-secondary'
            }`}
          >
            页面控件校准（高级）
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-600 font-medium">目标发布环境：</span>
          <button
            type="button"
            disabled={switchingMode}
            onClick={() => void handleSwitchMode('pdd')}
            className={`px-3 py-1.5 rounded-xl border font-semibold transition-colors disabled:opacity-50 ${
              !isMockMode
                ? 'bg-[#e02e24] text-white border-[#d4261c] shadow-2xs'
                : 'btn-secondary'
            }`}
          >
            真实拼多多后台
          </button>
          <button
            type="button"
            disabled={switchingMode}
            onClick={() => void handleSwitchMode('mock')}
            className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors disabled:opacity-50 ${
              isMockMode
                ? 'bg-[#995005] text-white border-[#995005]'
                : 'btn-secondary'
            }`}
          >
            演练模式（安全测试）
          </button>
        </div>
      </div>

      {!isMockMode && (
        <div className="px-4 py-3 rounded-xl bg-rose-50/60 border border-rose-200/80 text-slate-800 text-xs flex items-start gap-2.5">
          <Info className="w-4 h-4 text-[#d4261c] shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong>真实商家后台提示：</strong>
            当前适配器会自动完成「类目选择、标题、基础属性、轮播主图、详情图、运费模板与点击保存草稿」；拼多多官方双规格 SKU 明细表因各店铺页面改版差异较大，现阶段会自动触发「添加规格」区域，建议入草稿箱后点击「打开草稿箱」核对一次规格矩阵，或通过上方「页面控件校准」微调规则。
          </div>
        </div>
      )}

      {subTab === 'shops_logs' && (
        <>
          <WorkbenchDiagnosticCard shops={shops} onRefresh={onRefresh} />

          {/* Shops */}
          <div className="card-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Store className="w-4 h-4 text-[#e02e24]" />
                  拼多多多店铺配置（独立隔离浏览器，互不串号）
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  提示：店铺的「默认运费模板」会优先覆盖商品模板里的运费模板设置。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="新店铺名称，如 数码潮流专营店"
                  value={newShopName}
                  onChange={(e) => setNewShopName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCreateShop();
                  }}
                  className="input-base px-3 py-1.5 text-xs w-48"
                />
                <select
                  value={newShopChannel}
                  onChange={(e) =>
                    setNewShopChannel(e.target.value as BrowserChannel)
                  }
                  className="select-base pl-2.5 py-1.5 text-xs"
                >
                  <option value="chromium">{CHANNEL_LABEL.chromium}</option>
                  <option value="msedge">{CHANNEL_LABEL.msedge}</option>
                  <option value="chrome">{CHANNEL_LABEL.chrome}</option>
                </select>
                <input
                  type="text"
                  placeholder="默认运费模板"
                  value={newShopShipping}
                  onChange={(e) => setNewShopShipping(e.target.value)}
                  className="input-base px-3 py-1.5 text-xs w-32"
                />
                <button
                  type="button"
                  onClick={() => void handleCreateShop()}
                  className="btn-dark inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  新增店铺
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {shops.map((shop) => {
                const isRunning = queueState?.runningShopIds.includes(shop.id);
                const isPaused = queueState?.pausedShopIds.includes(shop.id);
                const busy = busyShopId === shop.id;
                const isEditing = editingShopId === shop.id && editShopDraft;

                return (
                  <div key={shop.id} className="card-inset p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="space-y-2 pr-2">
                            <input
                              type="text"
                              value={editShopDraft.name}
                              onChange={(e) =>
                                setEditShopDraft({
                                  ...editShopDraft,
                                  name: e.target.value,
                                })
                              }
                              className="input-base w-full px-2.5 py-1.5 text-xs font-semibold"
                            />
                            <div className="flex gap-2">
                              <select
                                value={editShopDraft.browserChannel}
                                onChange={(e) =>
                                  setEditShopDraft({
                                    ...editShopDraft,
                                    browserChannel: e.target
                                      .value as BrowserChannel,
                                  })
                                }
                                className="select-base flex-1 pl-2 py-1 text-xs"
                              >
                                <option value="chromium">
                                  {CHANNEL_LABEL.chromium}
                                </option>
                                <option value="msedge">
                                  {CHANNEL_LABEL.msedge}
                                </option>
                                <option value="chrome">
                                  {CHANNEL_LABEL.chrome}
                                </option>
                              </select>
                              <input
                                type="text"
                                value={editShopDraft.defaultShippingTemplate}
                                onChange={(e) =>
                                  setEditShopDraft({
                                    ...editShopDraft,
                                    defaultShippingTemplate: e.target.value,
                                  })
                                }
                                placeholder="默认运费模板"
                                className="input-base w-32 px-2 py-1 text-xs"
                              />
                            </div>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleSaveShopEdit(shop.id)}
                                className="btn-dark px-3 py-1 rounded-lg text-xs font-medium"
                              >
                                保存
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingShopId(null);
                                  setEditShopDraft(null);
                                }}
                                className="btn-secondary px-3 py-1 rounded-lg text-xs"
                              >
                                取消
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-slate-900 text-sm">
                                {shop.name}
                              </span>
                              <ShopLoginBadge status={shop.loginStatus} />
                              {isPaused && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-medium">
                                  队列已暂停
                                </span>
                              )}
                              {isRunning && !isPaused && (
                                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-xs font-medium">
                                  自动填表中
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-600 mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
                              <span>{CHANNEL_LABEL[shop.browserChannel]}</span>
                              <span>
                                运费：{shop.defaultShippingTemplate || '沿用模板'}
                              </span>
                              <span title={shop.profileDir}>
                                检测：{formatShortTime(shop.lastCheckedAt)}
                              </span>
                            </div>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingShopId(shop.id);
                              setEditShopDraft({
                                name: shop.name,
                                browserChannel: shop.browserChannel,
                                defaultShippingTemplate:
                                  shop.defaultShippingTemplate,
                              });
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                            title="编辑店铺信息"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {shops.length > 1 && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteShop(shop)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            title="删除店铺"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleOpenLogin(shop.id)}
                        disabled={busy}
                        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ExternalLink className="w-3.5 h-3.5" />
                        )}
                        {busy ? '处理中...' : '扫码登录'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCheckLogin(shop.id)}
                        disabled={busy}
                        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`}
                        />
                        检测登录
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onOpenDraft(shop.id, selectors?.goodsListUrl)
                        }
                        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        打开后台
                      </button>
                      {isPaused ? (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await api.resumeShopQueue(shop.id);
                              await onRefresh();
                              toast.success(`已恢复「${shop.name}」自动队列`);
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                        >
                          <Play className="w-3.5 h-3.5" />
                          恢复队列
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await api.pauseShopQueue(shop.id);
                              await onRefresh();
                              toast.info(`已暂停「${shop.name}」新任务调度`);
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs"
                        >
                          <Pause className="w-3.5 h-3.5" />
                          暂停队列
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Task Execution Logs */}
          <div className="card-surface overflow-hidden">
            <div className="p-4 border-b border-slate-200/80 bg-slate-50/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    草稿箱执行队列与日志
                  </h3>
                  <div className="inline-flex items-center gap-1.5 text-xs text-slate-600 bg-white border border-slate-200 rounded-xl px-2.5 py-1">
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    <span>防风控间隔：</span>
                    {THROTTLE_PRESETS.map((preset) => {
                      const active = curMin === preset.minMs && curMax === preset.maxMs;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            void handleSetThrottle(preset.minMs, preset.maxMs)
                          }
                          className={`px-2 py-0.5 rounded-md text-xs font-medium transition-colors ${
                            active
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                          title={formatSecondsRange(preset.minMs, preset.maxMs)}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    <span className="text-slate-500 tabular-nums pl-1">
                      ({formatSecondsRange(curMin, curMax)})
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {failedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleRetryAllFailed()}
                      className="btn-dark inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      重试全部失败 ({failedCount})
                    </button>
                  )}
                  {finishedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleClearFinished()}
                      className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      清理已结束
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={() => void handleManualRefresh()}
                    className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                    />
                    刷新
                  </button>
                </div>
              </div>

              {tasks.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="搜索款号 / 标题 / 店铺..."
                      value={logKeyword}
                      onChange={(e) => setLogKeyword(e.target.value)}
                      className="input-base pl-8 pr-3 py-1 text-xs w-52"
                    />
                  </div>
                  <select
                    value={logStatusFilter}
                    onChange={(e) =>
                      setLogStatusFilter(e.target.value as 'all' | QueueTaskStatus)
                    }
                    className="select-base pl-2.5 py-1 text-xs"
                  >
                    <option value="all">全部状态</option>
                    <option value="running">填写中</option>
                    <option value="queued">排队中</option>
                    <option value="paused_review">待人工复核</option>
                    <option value="paused_auth">待验证</option>
                    <option value="pending_verify">待核实</option>
                    <option value="succeeded">已存草稿</option>
                    <option value="failed">保存失败</option>
                    <option value="cancelled">已取消</option>
                  </select>
                  <select
                    value={logShopFilter}
                    onChange={(e) => setLogShopFilter(e.target.value)}
                    className="select-base pl-2.5 py-1 text-xs"
                  >
                    <option value="all">全部店铺</option>
                    {shops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {filteredTasks.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                暂无匹配的推送任务记录
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredTasks.map((task) => {
                  const expanded = isTaskExpanded(task);
                  const dur = formatDuration(task.startedAt, task.finishedAt);
                  const busy = busyTaskId === task.id;
                  return (
                    <div key={task.id} className="px-4 py-3 space-y-2 hover:bg-slate-50/50 transition-colors">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleTaskExpand(task)}
                          className="flex items-center gap-2 min-w-0 text-left flex-1"
                        >
                          {expanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          <TaskStatusBadge status={task.status} />
                          <span className="font-mono text-xs bg-slate-100 text-slate-800 px-2 py-0.5 rounded font-semibold shrink-0">
                            {task.styleCode}
                          </span>
                          <span className="font-medium text-xs text-slate-900 truncate max-w-sm">
                            {task.productTitle}
                          </span>
                          <span className="text-xs text-slate-500 shrink-0">
                            → {task.shopName}
                          </span>
                          {dur && (
                            <span className="text-xs text-slate-500 tabular-nums shrink-0">
                              · {dur}
                            </span>
                          )}
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-xs text-slate-500 tabular-nums mr-1 hidden sm:inline">
                            {formatShortTime(task.createdAt)}
                          </span>
                          {task.screenshotPath && (
                            <button
                              type="button"
                              onClick={() => setPreviewShot(task.screenshotPath)}
                              className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs"
                            >
                              <ImageIcon className="w-3.5 h-3.5" />
                              查看现场
                            </button>
                          )}
                          {task.status === 'pending_verify' && (
                            <button
                              type="button"
                              onClick={() =>
                                void onOpenDraft(task.shopId, selectors?.goodsListUrl)
                              }
                              className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium"
                            >
                              <ExternalLink className="w-3 h-3" />
                              打开草稿箱
                            </button>
                          )}
                          {task.status === 'paused_review' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleApproveReviewTask(task)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#995005] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                            >
                              <Play className="w-3 h-3" />
                              确认复核并放行
                            </button>
                          )}
                          {(task.status === 'failed' ||
                            task.status === 'cancelled') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRetryTask(task)}
                              className="btn-dark inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs disabled:opacity-40"
                            >
                              <RotateCcw className="w-3 h-3" />
                              重试
                            </button>
                          )}
                          {(task.status === 'queued' ||
                            task.status === 'paused_auth' ||
                            task.status === 'paused_review') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleCancelTask(task)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-[#c52b22] text-xs hover:bg-rose-50 disabled:opacity-40"
                            >
                              <XCircle className="w-3 h-3" />
                              取消
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Slim progress line */}
                      <div className="flex items-center gap-3 pl-5">
                        <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-300 ${
                              task.status === 'failed'
                                ? 'bg-[#c52b22]'
                                : task.status === 'succeeded'
                                  ? 'bg-[#087556]'
                                  : task.status === 'paused_auth' ||
                                      task.status === 'pending_verify' ||
                                      task.status === 'paused_review'
                                    ? 'bg-amber-500'
                                    : 'bg-[#26598b]'
                            }`}
                            style={{ width: `${task.progress}%` }}
                          />
                        </div>
                        <span className="text-xs text-slate-600 w-56 truncate text-right tabular-nums">
                          {task.currentStep} ({task.progress}%)
                        </span>
                      </div>

                      {task.errorMessage && (
                        <div
                          className={`ml-5 text-xs px-3 py-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 ${
                            task.status === 'pending_verify' ||
                            task.status === 'paused_review' ||
                            task.status === 'paused_auth'
                              ? 'bg-[#fff2cf]/75 text-[#995005] border-[#f2d48f]'
                              : 'bg-[#fdecec] text-[#b42318] border-[#f6c5c2]'
                          }`}
                        >
                          <span>{task.errorMessage}</span>
                        </div>
                      )}

                      {expanded && (
                        <div className="ml-5 relative">
                          <button
                            type="button"
                            onClick={() => {
                              const txt = task.logs
                                .map(
                                  (l) =>
                                    `[${new Date(l.timestamp).toLocaleTimeString()}] ${l.message}`,
                                )
                                .join('\n');
                              void navigator.clipboard?.writeText(txt);
                              toast.info('已复制该任务执行日志');
                            }}
                            className="absolute top-2 right-2 px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-slate-200 text-xs inline-flex items-center gap-1"
                          >
                            <Copy className="w-3 h-3" />
                            复制
                          </button>
                          <div className="bg-slate-950 text-slate-200 rounded-xl p-3 pr-20 font-mono text-[11px] max-h-40 overflow-y-auto space-y-0.5 tabular-nums">
                            {task.logs.map((log, i) => (
                              <div
                                key={i}
                                className={
                                  log.level === 'error'
                                    ? 'text-rose-400'
                                    : log.level === 'warn'
                                      ? 'text-amber-300'
                                      : log.level === 'success'
                                        ? 'text-emerald-400'
                                        : 'text-slate-300'
                                }
                              >
                                [{new Date(log.timestamp).toLocaleTimeString()}] {log.message}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {subTab === 'selectors' && selDraft && (
        <div className="space-y-4">
          <div className="card-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  拼多多发布页控件校准 & 页面元素抓取
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  若拼多多后台改版导致填表失败，可抓取页面控件后按行粘贴至下方候选项（每行一条，支持直接按 Enter 换行）。
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await confirm({
                      title: '恢复默认控件规则？',
                      description: '确定将发布页地址和各控件候选规则恢复为初始默认值吗？',
                      confirmLabel: '确认恢复',
                      cancelLabel: '取消',
                      tone: 'danger',
                    });
                    if (!ok) return;
                    try {
                      await api.resetSelectors();
                      await onRefresh();
                      toast.info('已恢复默认页面校准配置');
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="btn-secondary px-3 py-1.5 rounded-xl text-xs font-medium"
                >
                  恢复默认配置
                </button>
                <button
                  type="button"
                  disabled={savingSelectors}
                  onClick={() => void handleSaveSelectors()}
                  className="btn-primary inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-45"
                >
                  {savingSelectors ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  保存校准配置
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 card-inset p-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  发布新商品页 URL
                </label>
                <input
                  type="text"
                  value={selDraft.publishUrl}
                  onChange={(e) =>
                    setSelDraft({ ...selDraft, publishUrl: e.target.value })
                  }
                  className="input-base w-full px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  商家后台登录 URL
                </label>
                <input
                  type="text"
                  value={selDraft.loginUrl}
                  onChange={(e) =>
                    setSelDraft({ ...selDraft, loginUrl: e.target.value })
                  }
                  className="input-base w-full px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  选择店铺并抓取发布页元素
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={probeShopId}
                    onChange={(e) => setProbeShopId(e.target.value)}
                    className="select-base flex-1 pl-2.5 py-1.5 text-xs"
                  >
                    {shops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleProbeDom()}
                    disabled={probing}
                    className="btn-dark inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap"
                  >
                    {probing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ScanSearch className="w-3.5 h-3.5" />
                    )}
                    {probing ? '抓取中...' : '抓取控件'}
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              {selDraft.fields.map((field) => (
                <div
                  key={field.key}
                  className="border border-slate-200 rounded-xl p-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-start"
                >
                  <div className="md:col-span-4">
                    <div className="text-xs font-semibold text-slate-900">
                      {field.label}
                      <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                        {field.key}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {field.description}
                    </div>
                  </div>
                  <div className="md:col-span-8">
                    <textarea
                      rows={3}
                      value={rawSelectors[field.key] ?? field.selectors.join('\n')}
                      onChange={(e) =>
                        setRawSelectors((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      placeholder="每行一个候选定位规则，按优先级依次匹配"
                      className="input-base w-full px-3 py-1.5 text-xs font-mono"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {probeResult && (
            <div className="card-surface p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-900">
                抓取结果：{probeResult.title} ({probeResult.url})
              </div>
              <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">元素类型</th>
                      <th className="py-2 px-3">提示词 / 显示文案</th>
                      <th className="py-2 px-3">推荐抓取规则（点击复制）</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {probeResult.elements.map((el, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="py-1.5 px-3">
                          {el.tag}
                          {el.type ? `[${el.type}]` : ''}
                        </td>
                        <td className="py-1.5 px-3 font-sans">
                          {el.placeholder || el.text || '--'}
                        </td>
                        <td className="py-1.5 px-3">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(
                                el.suggestedSelector,
                              );
                              toast.info(`已复制：${el.suggestedSelector}`);
                            }}
                            className="inline-flex items-center gap-1.5 text-sky-700 hover:underline text-left"
                          >
                            <Copy className="w-3 h-3 shrink-0" />
                            {el.suggestedSelector}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Screenshot Lightbox */}
      {previewShot && (
        <div
          onClick={() => setPreviewShot(null)}
          className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-6 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-5xl w-full max-h-[90vh] bg-white rounded-2xl p-3.5 shadow-2xl flex flex-col gap-2.5 animate-pop-in"
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-slate-700">
                任务执行现场截图（按 Esc 关闭）
              </span>
              <button
                type="button"
                onClick={() => setPreviewShot(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-auto rounded-xl border border-slate-200 bg-slate-50">
              <img
                src={fileUrl(previewShot)}
                alt="现场截图"
                className="max-w-full rounded-lg mx-auto"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
