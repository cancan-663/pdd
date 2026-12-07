import { useEffect, useState } from 'react';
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
} from 'lucide-react';
import type {
  BrowserChannel,
  PddSelectorConfig,
  QueueEngineState,
  QueueTask,
  Shop,
} from '@shared/types';
import { api, fileUrl } from '../api/client';
import { ShopLoginBadge, TaskStatusBadge } from '../components/StatusBadge';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { formatShortTime } from '../utils/format';

interface Props {
  shops: Shop[];
  queueState: QueueEngineState | null;
  tasks: QueueTask[];
  selectors: PddSelectorConfig | null;
  onRefresh: () => Promise<void>;
}

const CHANNEL_LABEL: Record<BrowserChannel, string> = {
  msedge: '系统 Edge 浏览器',
  chrome: '系统 Chrome 浏览器',
  chromium: '内置独立浏览器（防串号）',
};

export function ShopsLogsPage({
  shops,
  queueState,
  tasks,
  selectors,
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
  const [previewShot, setPreviewShot] = useState<string | null>(null);

  // Selector calibration state
  const [selDraft, setSelDraft] = useState<PddSelectorConfig | null>(selectors);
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
    setSelDraft(selectors ? structuredClone(selectors) : null);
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

  const handleCreateShop = async () => {
    if (!newShopName.trim()) {
      toast.warning('请输入新店铺名称');
      return;
    }
    try {
      await api.createShop({
        name: newShopName,
        browserChannel: newShopChannel,
        defaultShippingTemplate: newShopShipping,
      });
      setNewShopName('');
      await onRefresh();
      toast.success(`已添加店铺「${newShopName}」`);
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
        '删除后将关闭该店关联的独立浏览器会话；已导入的商品若绑定了此店铺，需重新选择推送目标店。',
      confirmLabel: '确认删除店铺',
      cancelLabel: '保留',
      tone: 'danger',
    });
    if (!ok) return;
    await api.deleteShop(shop.id);
    await onRefresh();
    toast.success(`已删除店铺「${shop.name}」`);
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
    await api.saveSelectors(selDraft);
    await onRefresh();
    toast.success('发布页控件校准规则已保存');
  };

  const isMockMode = Boolean(selDraft?.publishUrl.includes('/mock-pdd/'));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubTab('shops_logs')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'shops_logs'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white border border-slate-200/80 text-slate-600 hover:bg-slate-50'
            }`}
          >
            多店铺管理与执行日志 ({tasks.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('selectors')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'selectors'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white border border-slate-200/80 text-slate-600 hover:bg-slate-50'
            }`}
          >
            页面控件抓取与校准（高级）
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500">目标发布环境：</span>
          <button
            type="button"
            onClick={async () => {
              await api.switchTargetMode('pdd');
              await onRefresh();
              toast.warning(
                '已切换至「真实拼多多商家后台」，推草稿前请确认扫码登录并核实控件校准',
              );
            }}
            className={`px-3 py-1.5 rounded-xl border font-medium transition-colors ${
              !isMockMode
                ? 'bg-[#e02e24] text-white border-[#e02e24] shadow-2xs'
                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
            }`}
          >
            真实拼多多商家后台
          </button>
          <button
            type="button"
            onClick={async () => {
              await api.switchTargetMode('mock');
              await onRefresh();
              toast.info('已切换至「本地仿真演练页」，可安全验证完整推流链路');
            }}
            className={`px-3 py-1.5 rounded-xl border font-medium transition-colors ${
              isMockMode
                ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
            }`}
          >
            本地仿真演练页（安全验证）
          </button>
        </div>
      </div>

      {!isMockMode && (
        <div className="px-4 py-3 rounded-xl bg-sky-50/80 border border-sky-200 text-sky-900 text-xs flex items-start gap-2.5">
          <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong>真实商家后台提示：</strong>
            目前自动适配器会自动完成「类目选择、标题、基础属性、轮播主图、详情图、运费模板与点击保存草稿」；拼多多官方双规格 SKU 明细表（款式 × 机型报价）因各店铺类目页面改版差异较大，现阶段会自动触发「添加规格」区域，建议入草稿箱后在拼多多后台核对一次规格矩阵，或通过上方「页面控件抓取与校准」完善对应选择器。
          </div>
        </div>
      )}

      {subTab === 'shops_logs' && (
        <>
          {/* Shops */}
          <div className="card-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Store className="w-4 h-4 text-[#e02e24]" />
                  拼多多多店铺配置（每个店铺独立隔离登录数据，互不串号）
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="新店铺名称，如 数码潮流专营店"
                  value={newShopName}
                  onChange={(e) => setNewShopName(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs w-48"
                />
                <select
                  value={newShopChannel}
                  onChange={(e) =>
                    setNewShopChannel(e.target.value as BrowserChannel)
                  }
                  className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs bg-white"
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
                  className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs w-32"
                />
                <button
                  type="button"
                  onClick={() => void handleCreateShop()}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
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
                              className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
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
                                className="flex-1 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs"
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
                                className="w-32 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs"
                              />
                            </div>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleSaveShopEdit(shop.id)}
                                className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-medium"
                              >
                                保存
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingShopId(null);
                                  setEditShopDraft(null);
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[11px]"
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
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-medium">
                                  队列已暂停
                                </span>
                              )}
                              {isRunning && !isPaused && (
                                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[11px] font-medium">
                                  自动填表中
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
                              <span>
                                浏览器：{CHANNEL_LABEL[shop.browserChannel]}
                              </span>
                              <span>
                                运费模板：{shop.defaultShippingTemplate || '默认'}
                              </span>
                              <span title={shop.profileDir}>
                                上次检测：{formatShortTime(shop.lastCheckedAt)}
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
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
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
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-medium hover:bg-slate-100 disabled:opacity-50"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        {busy ? '处理中...' : '打开窗口扫码登录'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCheckLogin(shop.id)}
                        disabled={busy}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-medium hover:bg-slate-100 disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        检测登录态
                      </button>
                      {isPaused ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.resumeShopQueue(shop.id);
                            await onRefresh();
                            toast.success(`已恢复「${shop.name}」自动队列`);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                        >
                          <Play className="w-3.5 h-3.5" />
                          恢复队列
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.pauseShopQueue(shop.id);
                            await onRefresh();
                            toast.info(`已暂停「${shop.name}」新任务调度`);
                          }}
                          title="暂停后，新推入该店的任务将先排队等待"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-600 hover:bg-slate-100"
                        >
                          <Pause className="w-3.5 h-3.5" />
                          暂停该店队列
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
            <div className="p-4 border-b border-slate-200/80 flex items-center justify-between bg-slate-50/70">
              <h3 className="text-xs font-semibold text-slate-900 tabular-nums">
                草稿箱执行队列与日志（单店防风控随机间隔：
                {queueState?.throttleMinMs ?? 2500} ~{' '}
                {queueState?.throttleMaxMs ?? 5500}ms）
              </h3>
              <button
                type="button"
                onClick={() => void onRefresh()}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg border border-slate-300 bg-white text-xs hover:bg-slate-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                刷新
              </button>
            </div>

            {tasks.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                暂无推送任务记录
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {tasks.map((task) => (
                  <div key={task.id} className="p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TaskStatusBadge status={task.status} />
                        <span className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded font-semibold">
                          {task.styleCode}
                        </span>
                        <span className="font-semibold text-xs text-slate-900 truncate max-w-md">
                          {task.productTitle}
                        </span>
                        <span className="text-xs text-slate-500 shrink-0">
                          → {task.shopName}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {task.screenshotPath && (
                          <button
                            type="button"
                            onClick={() => setPreviewShot(task.screenshotPath)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 text-xs text-slate-700 hover:bg-slate-50"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            查看现场截图
                          </button>
                        )}
                        {(task.status === 'failed' ||
                          task.status === 'cancelled') && (
                          <button
                            type="button"
                            onClick={async () => {
                              await api.retryTask(task.id);
                              await onRefresh();
                              toast.info(`已重新加入队列：${task.styleCode}`);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs hover:bg-slate-800"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            重试
                          </button>
                        )}
                        {(task.status === 'queued' ||
                          task.status === 'paused_auth') && (
                          <button
                            type="button"
                            onClick={async () => {
                              await api.cancelTask(task.id);
                              await onRefresh();
                              toast.info(`已取消任务：${task.styleCode}`);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-rose-600 text-xs hover:bg-rose-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            取消
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Progress */}
                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            task.status === 'failed'
                              ? 'bg-rose-500'
                              : task.status === 'succeeded'
                                ? 'bg-emerald-500'
                                : task.status === 'paused_auth'
                                  ? 'bg-amber-500'
                                  : 'bg-indigo-600'
                          }`}
                          style={{ width: `${task.progress}%` }}
                        />
                      </div>
                      <span className="text-xs text-slate-600 w-60 truncate text-right tabular-nums">
                        {task.currentStep} ({task.progress}%)
                      </span>
                    </div>

                    {task.errorMessage && (
                      <div className="text-xs text-rose-700 bg-rose-50 px-3 py-2 rounded-lg border border-rose-200">
                        {task.errorMessage}
                      </div>
                    )}

                    {/* Recent log lines */}
                    <div className="bg-slate-950 text-slate-200 rounded-xl p-3 font-mono text-[11px] max-h-32 overflow-y-auto space-y-0.5 tabular-nums">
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
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {subTab === 'selectors' && selDraft && (
        <div className="space-y-5">
          <div className="card-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  拼多多发布页控件校准 & 页面元素抓取
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  在商家后台登录并打开发布新商品页后，点击「抓取页面控件」即可识别页面上的输入框与按钮规则，按需粘贴至下方候选项即可。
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
                    });
                    if (!ok) return;
                    const reset = await api.resetSelectors();
                    setSelDraft(reset);
                    await onRefresh();
                    toast.info('已恢复默认页面校准配置');
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-medium hover:bg-slate-50"
                >
                  恢复默认配置
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveSelectors()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#e02e24] text-white text-xs font-semibold hover:bg-[#c8231a] shadow-xs"
                >
                  <Save className="w-3.5 h-3.5" />
                  保存校准配置
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 card-inset p-3.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  发布新商品页 URL
                </label>
                <input
                  type="text"
                  value={selDraft.publishUrl}
                  onChange={(e) =>
                    setSelDraft({ ...selDraft, publishUrl: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  商家后台登录 URL
                </label>
                <input
                  type="text"
                  value={selDraft.loginUrl}
                  onChange={(e) =>
                    setSelDraft({ ...selDraft, loginUrl: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  选择店铺并抓取发布页元素
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={probeShopId}
                    onChange={(e) => setProbeShopId(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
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
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
                  >
                    <ScanSearch className="w-3.5 h-3.5" />
                    {probing ? '抓取中...' : '抓取控件'}
                  </button>
                </div>
              </div>
            </div>

            {/* Selector list */}
            <div className="space-y-3">
              {selDraft.fields.map((field, idx) => (
                <div
                  key={field.key}
                  className="border border-slate-200 rounded-xl p-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-start"
                >
                  <div className="md:col-span-4">
                    <div className="text-xs font-semibold text-slate-900">
                      {field.label}
                      <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                        {field.key}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {field.description}
                    </div>
                  </div>
                  <div className="md:col-span-8">
                    <textarea
                      rows={2}
                      value={field.selectors.join('\n')}
                      onChange={(e) => {
                        const lines = e.target.value
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean);
                        setSelDraft({
                          ...selDraft,
                          fields: selDraft.fields.map((f, i) =>
                            i === idx ? { ...f, selectors: lines } : f,
                          ),
                        });
                      }}
                      placeholder="每行一个候选定位规则，按优先级依次匹配"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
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

      {/* Screenshot Lightbox (fixed stopPropagation + Esc + close button) */}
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
