import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  FolderUp,
  Layers,
  Store,
  Smartphone,
  Eye,
  EyeOff,
  AlertTriangle,
  Play,
  PauseCircle,
  RotateCcw,
  Bell,
  BellOff,
  Keyboard,
  X,
  BookOpen,
} from 'lucide-react';
import type {
  CaseTemplate,
  DeviceModel,
  PddSelectorConfig,
  ProductItem,
  QueueEngineState,
  QueueTask,
  Shop,
} from '@shared/types';
import { api, IS_DEMO_MODE, resetDemoStore } from './api/client';
import { WorkbenchPage } from './pages/WorkbenchPage';
import { ImportPage } from './pages/ImportPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { ShopsLogsPage } from './pages/ShopsLogsPage';
import { ProductDetailDrawer } from './components/ProductDetailDrawer';
import { LiveQueueDock } from './components/LiveQueueDock';
import { OnboardingGuideModal } from './components/OnboardingGuideModal';
import { useToast } from './components/Toast';

type NavKey = 'workbench' | 'import' | 'templates' | 'shops';

const SHORTCUTS = [
  { keys: '/', desc: '聚焦工作台搜索框' },
  { keys: '↑ / ↓', desc: '上下移动选中商品行' },
  { keys: 'Space', desc: '勾选 / 取消勾选当前行' },
  { keys: 'Enter', desc: '打开当前行详情 / SKU 表跳下一行' },
  { keys: '← / →', desc: '专注审款中切换上一款 / 下一款' },
  { keys: 'Ctrl + S', desc: '保存当前商品或模板修改' },
  { keys: 'Ctrl + Enter', desc: '专注审款中保存并推入草稿箱' },
  { keys: 'Esc', desc: '关闭弹窗 / 抽屉 / 清空搜索' },
];

export function App() {
  const toast = useToast();
  const [nav, setNav] = useState<NavKey>('workbench');
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [templates, setTemplates] = useState<CaseTemplate[]>([]);
  const [models, setModels] = useState<DeviceModel[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [queueState, setQueueState] = useState<QueueEngineState | null>(null);
  const [tasks, setTasks] = useState<QueueTask[]>([]);
  const [selectors, setSelectors] = useState<PddSelectorConfig | null>(null);
  const [selectedShopId, setSelectedShopId] = useState('');
  const [headless, setHeadless] = useState(false);
  const [detailProduct, setDetailProduct] = useState<ProductItem | null>(null);
  const [dockVisible, setDockVisible] = useState(false);
  const [demoNoticeDismissed, setDemoNoticeDismissed] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(() => {
    try {
      return localStorage.getItem('pdd_lister_guide_seen_v1') !== '1';
    } catch {
      return false;
    }
  });
  const [notifyEnabled, setNotifyEnabled] = useState(() => {
    try {
      return localStorage.getItem('pdd_lister_notify') === '1';
    } catch {
      return false;
    }
  });

  const loadAll = useCallback(async () => {
    const [p, t, m, s, q, sel] = await Promise.all([
      api.listProducts(),
      api.listTemplates(),
      api.listModels(),
      api.listShops(),
      api.getQueue(),
      api.getSelectors(),
    ]);
    setProducts(p);
    setTemplates(t);
    setModels(m);
    setShops(s);
    setQueueState(q.state);
    setTasks(q.tasks);
    setSelectors(sel);
    setHeadless(q.state.defaultHeadless);
    setSelectedShopId((prev) =>
      prev && s.some((shop) => shop.id === prev) ? prev : s[0]?.id || '',
    );
  }, []);

  const pollActiveState = useCallback(async () => {
    const [q, p] = await Promise.all([api.getQueue(), api.listProducts()]);
    setQueueState(q.state);
    setTasks(q.tasks);
    setProducts(p);
  }, []);

  useEffect(() => {
    void loadAll().catch((err) => {
      toast.error(
        `加载基础数据失败：${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }, [loadAll, toast]);

  // 用稳定布尔值控制轮询，避免每次刷新对象引用时重建定时器
  const hasActiveQueue =
    (queueState?.runningShopIds.length || 0) > 0 ||
    tasks.some((t) => t.status === 'queued' || t.status === 'running');

  useEffect(() => {
    if (!hasActiveQueue) return;
    const timer = window.setInterval(() => {
      void pollActiveState();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [hasActiveQueue, pollActiveState]);

  // 队列完成或触发安全验证时发送可选桌面通知
  const prevActiveRef = useRef(false);
  const notifiedAuthIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const sendDesktopNote = (title: string, body: string) => {
      if (
        !notifyEnabled ||
        typeof Notification === 'undefined' ||
        Notification.permission !== 'granted'
      ) {
        return;
      }
      try {
        new Notification(title, { body });
      } catch {
        // 忽略受限环境通知异常
      }
    };

    const pausedTasks = tasks.filter((t) => t.status === 'paused_auth');
    for (const pt of pausedTasks) {
      if (!notifiedAuthIdsRef.current.has(pt.id)) {
        notifiedAuthIdsRef.current.add(pt.id);
        sendDesktopNote(
          `需要人工验证：${pt.shopName}`,
          `${pt.styleCode} 触发登录或滑块验证，请切换到浏览器完成操作。`,
        );
      }
    }

    if (prevActiveRef.current && !hasActiveQueue) {
      sendDesktopNote('草稿箱推送队列已完成', '可切回工作台核实草稿箱入库结果。');
    }
    prevActiveRef.current = hasActiveQueue;
  }, [hasActiveQueue, tasks, notifyEnabled]);

  useEffect(() => {
    if (!shortcutsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShortcutsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcutsOpen]);

  const liveDetailProduct = detailProduct
    ? products.find((p) => p.id === detailProduct.id) || detailProduct
    : null;

  const pausedShops = shops.filter((s) =>
    queueState?.pausedShopIds.includes(s.id),
  );
  const authPausedShops = pausedShops.filter((s) =>
    tasks.some((t) => t.shopId === s.id && t.status === 'paused_auth'),
  );
  const manualPausedShops = pausedShops.filter(
    (s) => !tasks.some((t) => t.shopId === s.id && t.status === 'paused_auth'),
  );

  // 未加载完 selectors 前不渲染环境标签，避免瞬间误闪“真实后台”
  const envLoaded = selectors !== null;
  const isMockMode = Boolean(selectors?.publishUrl.includes('/mock-pdd/'));

  const closeGuide = useCallback(() => {
    setGuideOpen(false);
    try {
      localStorage.setItem('pdd_lister_guide_seen_v1', '1');
    } catch {
      // 忽略本地存储异常
    }
  }, []);

  const handleGuideJump = useCallback(
    (targetNav: NavKey, guideToast?: string) => {
      closeGuide();
      setNav(targetNav);
      if (guideToast) {
        toast.info(guideToast, { durationMs: 5500 });
      }
    },
    [closeGuide, toast],
  );

  const handleToggleNotify = async () => {
    if (notifyEnabled) {
      setNotifyEnabled(false);
      localStorage.setItem('pdd_lister_notify', '0');
      toast.info('已关闭桌面提醒');
      return;
    }
    if (typeof Notification === 'undefined') {
      toast.warning('当前浏览器不支持桌面通知');
      return;
    }
    const perm =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
    if (perm === 'granted') {
      setNotifyEnabled(true);
      localStorage.setItem('pdd_lister_notify', '1');
      toast.success('已开启桌面提醒：遇到验证码或批量完成时将弹窗提示');
    } else {
      toast.warning('浏览器拒绝了通知权限，请在地址栏左侧允许通知');
    }
  };

  const handleToggleHeadless = async () => {
    const next = !headless;
    setHeadless(next);
    try {
      const updated = await api.updateQueueConfig({ defaultHeadless: next });
      setQueueState(updated);
      toast.info(
        next
          ? '已切换为「后台静默填表」：推送时不弹窗'
          : '已切换为「前台可视填表」：推送时弹出浏览器窗方便监看',
      );
    } catch (err) {
      setHeadless(!next);
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePushSingle = async (
    item: ProductItem,
    shopId: string,
    options?: { closeDrawer?: boolean },
  ) => {
    try {
      await api.enqueueProducts({
        productIds: [item.id],
        shopId,
        headless,
      });
      if (options?.closeDrawer) {
        setDetailProduct(null);
      }
      await pollActiveState();
      const targetShop = shops.find((s) => s.id === shopId);
      toast.success(
        `「${item.styleCode}」已加入「${targetShop?.name || '目标店铺'}」草稿箱队列`,
      );
    } catch (err) {
      toast.error(
        `推入草稿箱失败：${err instanceof Error ? err.message : String(err)}`,
      );
      throw err;
    }
  };

  const handleOpenDraft = async (shopId?: string | null, url?: string | null) => {
    const targetUrl = url || selectors?.goodsListUrl || 'https://mms.pinduoduo.com/goods/goods_list';
    if (IS_DEMO_MODE) {
      toast.info(`演示模式草稿链接：${targetUrl}`);
      return;
    }
    const sid = shopId || selectedShopId || shops[0]?.id;
    if (!sid) {
      window.open(targetUrl, '_blank', 'noreferrer');
      return;
    }
    try {
      await api.openShopUrl(sid, targetUrl);
      const shopName = shops.find((s) => s.id === sid)?.name || '对应店铺';
      toast.info(`已在「${shopName}」独立浏览器中打开页面`);
    } catch (err) {
      toast.error(
        `打开店铺页面失败：${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const handleResumeShop = async (shopId: string) => {
    try {
      await api.resumeShopQueue(shopId);
      await loadAll();
      toast.success('已恢复店铺自动队列');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const runningOrQueuedCount = tasks.filter(
    (t) => t.status === 'running' || t.status === 'queued',
  ).length;
  const savedCount = products.filter((p) => p.status === 'draft_saved').length;
  const savedPct = products.length
    ? Math.round((savedCount / products.length) * 100)
    : 0;

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#ECEEF1] text-slate-900">
      {/* Fixed Studio Sidebar (transparent tray, never scrolls out of view) */}
      <aside className="w-[232px] shrink-0 flex flex-col select-none">
        <div className="px-4 pt-5 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#ef443a] to-[#c8231a] flex items-center justify-center text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_3px_10px_-2px_rgba(224,46,36,0.42)]">
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm text-slate-900 leading-tight truncate">
                拼多多手机壳上架
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                一键草稿箱工作台
              </div>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 space-y-1 overflow-y-auto">
          <NavBtn
            active={nav === 'workbench'}
            onClick={() => setNav('workbench')}
            icon={<LayoutDashboard className="w-4 h-4" />}
            label="上架工作台"
            badge={products.length}
          />
          <NavBtn
            active={nav === 'import'}
            onClick={() => setNav('import')}
            icon={<FolderUp className="w-4 h-4" />}
            label="素材导入中心"
          />
          <NavBtn
            active={nav === 'templates'}
            onClick={() => setNav('templates')}
            icon={<Layers className="w-4 h-4" />}
            label="模板与机型库"
            badge={templates.length}
          />
          <NavBtn
            active={nav === 'shops'}
            onClick={() => setNav('shops')}
            icon={<Store className="w-4 h-4" />}
            label="店铺与执行日志"
            badge={runningOrQueuedCount || undefined}
            badgeTone={runningOrQueuedCount > 0 ? 'indigo' : 'default'}
          />
        </nav>

        <div className="p-3 space-y-2.5">
          {products.length > 0 && (
            <div className="px-3 py-2.5 rounded-xl bg-white/70 border border-slate-900/[0.06] space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 font-medium">已入草稿进度</span>
                <span className="font-semibold text-slate-800 tabular-nums">
                  {savedCount} / {products.length}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                  style={{ width: `${savedPct}%` }}
                />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="w-full px-3 py-2 rounded-xl text-xs text-slate-700 hover:text-slate-900 bg-white/80 hover:bg-white border border-slate-900/[0.06] shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex items-center justify-between transition-all"
          >
            <span className="inline-flex items-center gap-2 font-semibold">
              <BookOpen className="w-3.5 h-3.5 text-[#e02e24]" />
              新手教程
            </span>
            <span className="px-1.5 py-0.5 rounded bg-rose-50 text-[#e02e24] text-[10px] font-semibold">
              3分钟上手
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            className="w-full px-3 py-2 rounded-xl text-xs text-slate-600 hover:text-slate-900 hover:bg-white/65 border border-transparent hover:border-slate-900/[0.06] flex items-center justify-between transition-all"
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <Keyboard className="w-3.5 h-3.5 text-slate-500" />
              快捷键一览
            </span>
            <kbd className="px-1.5 py-0.5 rounded bg-white/90 border border-slate-200 font-mono text-[11px] text-slate-600">
              /
            </kbd>
          </button>
        </div>
      </aside>

      {/* Elevated Main Workspace Pane */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#F5F6F8] lg:my-2 lg:mr-2 lg:rounded-2xl lg:ring-1 lg:ring-slate-900/[0.07] lg:shadow-[0_2px_10px_-2px_rgba(15,23,42,0.06)] overflow-hidden">
        {/* Topbar */}
        <header className="h-14 bg-white/90 backdrop-blur-md border-b border-slate-900/[0.06] px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-[15px] font-semibold text-slate-900 truncate tracking-[-0.01em]">
              {nav === 'workbench' && '手机壳上架工作台'}
              {nav === 'import' && '素材扫描与合规导入'}
              {nav === 'templates' && '类目模板与手机机型库'}
              {nav === 'shops' && '多店铺与执行日志'}
            </h1>
            {envLoaded && (
              <button
                type="button"
                onClick={() => setNav('shops')}
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                  isMockMode
                    ? 'bg-amber-50 text-amber-800 border-amber-200/90 hover:bg-amber-100/70'
                    : 'bg-rose-50 text-[#c8231a] border-rose-200/90 hover:bg-rose-100/70'
                }`}
                title="点击前往切换真实拼多多后台或本地演练沙盒"
              >
                <span className="relative flex h-1.5 w-1.5">
                  {!isMockMode && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#e02e24] opacity-60" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-1.5 w-1.5 ${
                      isMockMode ? 'bg-amber-500' : 'bg-[#e02e24]'
                    }`}
                  />
                </span>
                {isMockMode ? '演练沙盒' : '真实拼多多后台'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
              title="打开 3 分钟图文新手教程"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#e02e24]" />
              新手教程
            </button>
            {IS_DEMO_MODE && (
              <button
                type="button"
                onClick={async () => {
                  resetDemoStore();
                  await loadAll();
                  toast.info('已重置在线演示数据');
                }}
                className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
                title="清空浏览器本地演练修改，恢复初始示例商品"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重置演示
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleToggleNotify()}
              className={`btn-secondary p-2 rounded-xl ${
                notifyEnabled ? 'text-slate-900' : 'text-slate-500'
              }`}
              title={
                notifyEnabled
                  ? '桌面提醒已开启（点击关闭）'
                  : '开启桌面提醒：遇到验证码或批量完成时弹窗通知'
              }
            >
              {notifyEnabled ? (
                <Bell className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <BellOff className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={handleToggleHeadless}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
              title={
                headless
                  ? '当前：自动填表时不弹出浏览器窗口（后台静默）'
                  : '当前：自动填表时弹出浏览器窗口（方便监看或扫码）'
              }
            >
              {headless ? (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                  后台静默填表
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5 text-slate-700" />
                  前台可视填表
                </>
              )}
            </button>
          </div>
        </header>

        {/* Subtle Dismissible Demo Notice */}
        {IS_DEMO_MODE && !demoNoticeDismissed && (
          <div className="bg-amber-50/70 border-b border-amber-200/70 px-6 py-2 flex items-center justify-between gap-3 text-xs text-amber-900 shrink-0">
            <span className="truncate">
              <strong>在线演示版：</strong>
              数据保存在浏览器本地，推送与导入均为仿真。如需操控真实拼多多后台，请本地运行{' '}
              <code className="px-1.5 py-0.5 rounded bg-white/80 border border-amber-200 font-mono text-[11px]">
                npm start
              </code>
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <a
                href="https://github.com/cancan-663/pdd"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-amber-900 hover:underline"
              >
                GitHub 仓库 →
              </a>
              <button
                type="button"
                onClick={() => setDemoNoticeDismissed(true)}
                className="p-0.5 rounded text-amber-700 hover:bg-amber-100"
                title="暂时收起"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Auth / Captcha Pause Banner */}
        {authPausedShops.length > 0 && (
          <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 text-xs text-amber-900 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                店铺「{authPausedShops.map((s) => s.name).join('、')}
                」触发登录过期或安全验证，队列已暂停并唤起浏览器，完成扫码/滑块后请点击继续：
              </span>
            </div>
            <div className="flex items-center gap-2">
              {authPausedShops.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void handleResumeShop(s.id)}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700"
                >
                  <Play className="w-3 h-3" />
                  完成验证并继续「{s.name}」
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Manual / Restart Pause Banner */}
        {manualPausedShops.length > 0 && (
          <div className="bg-slate-100 border-b border-slate-200 px-6 py-2 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 text-xs text-slate-700 font-medium">
              <PauseCircle className="w-4 h-4 text-slate-500 shrink-0" />
              <span>
                店铺「{manualPausedShops.map((s) => s.name).join('、')}
                」自动队列已暂停，待执行任务将在恢复后继续：
              </span>
            </div>
            <div className="flex items-center gap-2">
              {manualPausedShops.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void handleResumeShop(s.id)}
                  className="btn-dark inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold"
                >
                  <Play className="w-3 h-3" />
                  恢复「{s.name}」队列
                </button>
              ))}
            </div>
          </div>
        )}

        <main
          className={`flex-1 overflow-y-auto px-6 pt-5 transition-[padding] ${
            dockVisible ? 'pb-48' : 'pb-24'
          }`}
        >
          <div className="max-w-[1440px] mx-auto">
            <div className={nav === 'workbench' ? 'block' : 'hidden'}>
              <WorkbenchPage
                isActive={
                  nav === 'workbench' &&
                  !liveDetailProduct &&
                  !shortcutsOpen &&
                  !guideOpen
                }
                products={products}
                templates={templates}
                shops={shops}
                pausedShopIds={queueState?.pausedShopIds || []}
                selectedShopId={selectedShopId}
                onSelectShopId={setSelectedShopId}
                headless={headless}
                onRefresh={loadAll}
                onOpenDetail={(item) => setDetailProduct(item)}
                onPushSingle={handlePushSingle}
                onOpenDraft={handleOpenDraft}
                onGoImport={() => setNav('import')}
              />
            </div>

            <div className={nav === 'import' ? 'block' : 'hidden'}>
              <ImportPage
                templates={templates}
                shops={shops}
                defaultShopId={selectedShopId}
                onImportDone={async () => {
                  await loadAll();
                  setNav('workbench');
                }}
              />
            </div>

            <div className={nav === 'templates' ? 'block' : 'hidden'}>
              <TemplatesPage
                isActive={nav === 'templates' && !guideOpen && !shortcutsOpen}
                templates={templates}
                models={models}
                products={products}
                onRefresh={loadAll}
              />
            </div>

            <div className={nav === 'shops' ? 'block' : 'hidden'}>
              <ShopsLogsPage
                shops={shops}
                queueState={queueState}
                tasks={tasks}
                selectors={selectors}
                onOpenDraft={handleOpenDraft}
                onRefresh={loadAll}
              />
            </div>
          </div>
        </main>
      </div>

      {/* Product Detail Drawer */}
      <ProductDetailDrawer
        product={liveDetailProduct}
        templates={templates}
        shops={shops}
        onClose={() => setDetailProduct(null)}
        onUpdated={(updated) => {
          setDetailProduct(updated);
          setProducts((prev) =>
            prev.map((p) => (p.id === updated.id ? updated : p)),
          );
        }}
        onPushSingle={(item, shopId) =>
          handlePushSingle(item, shopId, { closeDrawer: true })
        }
        onOpenDraft={handleOpenDraft}
      />

      {/* Bottom-right Floating Queue Console */}
      <LiveQueueDock
        tasks={tasks}
        shops={shops}
        queueState={queueState}
        onResumeShop={handleResumeShop}
        onCancelTask={async (taskId) => {
          try {
            await api.cancelTask(taskId);
            await pollActiveState();
            toast.info('已取消排队任务');
          } catch (err) {
            toast.error(err instanceof Error ? err.message : String(err));
          }
        }}
        onJumpToLogs={() => setNav('shops')}
        onVisibleChange={setDockVisible}
      />

      {/* Beginner Onboarding Guide Modal */}
      <OnboardingGuideModal
        open={guideOpen}
        isDemoMode={IS_DEMO_MODE}
        onClose={closeGuide}
        onJumpTo={handleGuideJump}
      />

      {/* Shortcuts Modal */}
      {shortcutsOpen && (
        <div
          onClick={() => setShortcutsOpen(false)}
          className="fixed inset-0 z-[85] bg-slate-950/40 backdrop-blur-[2px] flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl ring-1 ring-slate-900/10 p-5 space-y-3.5 animate-pop-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-slate-600" />
                常用键盘快捷键
              </h3>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {SHORTCUTS.map((sc) => (
                <div
                  key={sc.keys}
                  className="py-2 flex items-center justify-between gap-4 text-xs"
                >
                  <span className="text-slate-700">{sc.desc}</span>
                  <kbd className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-mono text-[11px] font-semibold text-slate-800 shrink-0">
                    {sc.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function NavBtn({
  active,
  onClick,
  icon,
  label,
  badge,
  badgeTone = 'default',
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: number;
  badgeTone?: 'default' | 'indigo';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[13px] transition-all ${
        active
          ? 'bg-white text-slate-900 font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.06),0_4px_12px_-6px_rgba(15,23,42,0.08)] ring-1 ring-slate-900/[0.06]'
          : 'text-slate-600 hover:text-slate-900 hover:bg-white/55 font-medium'
      }`}
    >
      {active && (
        <span className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[#e02e24]" />
      )}
      <span className="flex items-center gap-2.5">
        <span className={active ? 'text-[#e02e24]' : 'text-slate-500'}>
          {icon}
        </span>
        {label}
      </span>
      {badge !== undefined && badge > 0 && (
        <span
          className={`px-2 py-0.5 rounded-full text-[11px] tabular-nums ${
            badgeTone === 'indigo'
              ? 'bg-indigo-100 text-indigo-700 font-semibold'
              : active
                ? 'bg-slate-100 text-slate-700 font-semibold'
                : 'bg-slate-900/[0.06] text-slate-600'
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}
