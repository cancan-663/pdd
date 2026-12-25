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
  HelpCircle,
  Settings,
  PanelRight,
  Minus,
  Square,
  Database,
  Sliders,
} from 'lucide-react';
import type {
  AttributeTemplate,
  CaseTemplate,
  ColorTemplate,
  DesktopShellState,
  DeviceModel,
  PddSelectorConfig,
  PriceTemplate,
  ProductItem,
  QueueEngineState,
  QueueTask,
  Shop,
} from '@shared/types';
import { api, IS_DEMO_MODE, resetDemoStore } from './api/client';
import { WorkbenchPage, type WorkbenchFilterKey } from './pages/WorkbenchPage';
import { ImportPage } from './pages/ImportPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { KnowledgePage } from './pages/KnowledgePage';
import { ShopsLogsPage } from './pages/ShopsLogsPage';
import { ApiHubPage } from './pages/ApiHubPage';
import {
  SidebarAssistant,
  createInitialSidebarDraft,
  type SidebarDraftState,
} from './pages/SidebarAssistant';
import { ProductDetailDrawer } from './components/ProductDetailDrawer';
import { LiveQueueDock } from './components/LiveQueueDock';
import { OnboardingGuideModal } from './components/OnboardingGuideModal';
import { useToast } from './components/Toast';

type NavKey = 'workbench' | 'import' | 'knowledge' | 'templates' | 'api_hub' | 'shops';

const SIDEBAR_DRAFT_STORAGE_KEY = 'pdd_lister_sidebar_draft_v2';
const PRO_MODE_STORAGE_KEY = 'pdd_lister_pro_mode_v1';
const GUIDE_SEEN_KEY = 'pdd_lister_guide_seen_v2';
const CHECKLIST_DISMISSED_KEY = 'pdd_lister_checklist_dismissed_v1';

const SHORTCUTS = [
  { keys: '/', desc: '聚焦工作台搜索框' },
  { keys: '↑ / ↓', desc: '上下移动选中商品行' },
  { keys: 'Space', desc: '勾选 / 取消勾选当前行' },
  { keys: 'Enter', desc: '打开当前行详情 / 价格表跳下一行' },
  { keys: '← / →', desc: '专注审款中切换上一款 / 下一款' },
  { keys: 'Ctrl + S', desc: '保存当前商品或模板修改' },
  { keys: 'Ctrl + Enter', desc: '专注审款中保存、加入队列并进入下一款' },
  { keys: 'Esc', desc: '关闭弹窗 / 抽屉 / 清空搜索' },
];

function loadSavedSidebarDraft(): SidebarDraftState {
  const initial = createInitialSidebarDraft();
  try {
    const raw = sessionStorage.getItem(SIDEBAR_DRAFT_STORAGE_KEY);
    if (!raw) return initial;
    const parsed = JSON.parse(raw) as Partial<SidebarDraftState>;
    return { ...initial, ...parsed };
  } catch {
    return initial;
  }
}

export function App() {
  const toast = useToast();
  const [nav, setNav] = useState<NavKey>('workbench');
  const [workbenchFilterOverride, setWorkbenchFilterOverride] = useState<{
    filter: WorkbenchFilterKey;
    seq: number;
  } | null>(null);
  const [proMode, setProMode] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem(PRO_MODE_STORAGE_KEY);
      return v === null ? true : v === '1';
    } catch {
      return true;
    }
  });

  // 托管侧边栏当前编辑状态，切换大工作台与侧边栏时 100% 完整保留图片、文案、机型、标题与价格（P0-1）
  const [sidebarDraft, setSidebarDraft] = useState<SidebarDraftState>(() =>
    loadSavedSidebarDraft(),
  );

  useEffect(() => {
    try {
      // 图片仅在体积合适时写入 sessionStorage，完整内存态始终保留在 App React state 中
      const serializable: SidebarDraftState = {
        ...sidebarDraft,
        images: sidebarDraft.images.map((img) =>
          img.base64DataUrl && img.base64DataUrl.length > 400_000
            ? { ...img, base64DataUrl: undefined }
            : img,
        ),
      };
      sessionStorage.setItem(SIDEBAR_DRAFT_STORAGE_KEY, JSON.stringify(serializable));
    } catch {
      // 存储配额不足时静默忽略，内存状态仍然完整
    }
  }, [sidebarDraft]);

  const [desktopState, setDesktopState] = useState<DesktopShellState>(() => {
    const params = new URLSearchParams(window.location.search);
    const isElectron = Boolean(window.pddDesktop?.isElectron);
    const requestedMode = params.get('mode');
    return {
      isElectron,
      mode:
        requestedMode === 'sidebar' || (isElectron && requestedMode !== 'workbench')
          ? 'sidebar'
          : 'workbench',
      pinned: true,
      dockToWorkbench: true,
      boundHwnd: null,
      boundWindowTitle: null,
      shortcut: 'Alt+Shift+P',
    };
  });
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [templates, setTemplates] = useState<CaseTemplate[]>([]);
  const [attributeTemplates, setAttributeTemplates] = useState<AttributeTemplate[]>([]);
  const [colorTemplates, setColorTemplates] = useState<ColorTemplate[]>([]);
  const [priceTemplates, setPriceTemplates] = useState<PriceTemplate[]>([]);
  const [knowledgeCount, setKnowledgeCount] = useState(0);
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
      return localStorage.getItem(GUIDE_SEEN_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [checklistVisible, setChecklistVisible] = useState(() => {
    try {
      return localStorage.getItem(CHECKLIST_DISMISSED_KEY) !== '1';
    } catch {
      return true;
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
    const [p, t, at, ct, pt, kb, m, s, q, sel] = await Promise.all([
      api.listProducts(),
      api.listTemplates(),
      api.listAttributeTemplates(),
      api.listColorTemplates(),
      api.listPriceTemplates(),
      api.listKnowledgeItems(),
      api.listModels(),
      api.listShops(),
      api.getQueue(),
      api.getSelectors(),
    ]);
    setProducts(p);
    setTemplates(t);
    setAttributeTemplates(at);
    setColorTemplates(ct);
    setPriceTemplates(pt);
    setKnowledgeCount(kb.length);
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

  useEffect(() => {
    if (!window.pddDesktop) return;
    void window.pddDesktop.getState().then((st) => setDesktopState(st));
    return window.pddDesktop.onStateChange((st) => setDesktopState(st));
  }, []);

  const handleSetDesktopMode = useCallback(
    (mode: 'sidebar' | 'workbench', jumpNav?: NavKey) => {
      if (jumpNav) setNav(jumpNav);
      if (window.pddDesktop) {
        void window.pddDesktop.setMode(mode).then((st) => setDesktopState(st));
      } else {
        setDesktopState((prev) => ({ ...prev, mode }));
      }
    },
    [],
  );

  const handleToggleDesktopPinned = useCallback(() => {
    const next = !desktopState.pinned;
    if (window.pddDesktop) {
      void window.pddDesktop.setPinned(next).then((st) => setDesktopState(st));
    } else {
      setDesktopState((prev) => ({ ...prev, pinned: next }));
    }
  }, [desktopState.pinned]);

  const handleToggleDesktopDock = useCallback(() => {
    const next = !desktopState.dockToWorkbench;
    if (window.pddDesktop) {
      void window.pddDesktop
        .setDockToWorkbench(next)
        .then((st) => setDesktopState(st));
    } else {
      setDesktopState((prev) => ({ ...prev, dockToWorkbench: next }));
    }
  }, [desktopState.dockToWorkbench]);

  const handleBindWorkbenchWindow = useCallback(
    (hwnd: string | null, title: string | null) => {
      if (window.pddDesktop) {
        void window.pddDesktop
          .bindWorkbenchWindow({ hwnd, title })
          .then((st) => setDesktopState(st));
      } else {
        setDesktopState((prev) => ({
          ...prev,
          boundHwnd: hwnd,
          boundWindowTitle: title,
        }));
      }
    },
    [],
  );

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
        // 忽略受限环境异常
      }
    };

    const pausedTasks = tasks.filter((t) => t.status === 'paused_auth');
    for (const pt of pausedTasks) {
      if (!notifiedAuthIdsRef.current.has(pt.id)) {
        notifiedAuthIdsRef.current.add(pt.id);
        sendDesktopNote(
          `需要人工验证：${pt.shopName}`,
          `${pt.styleCode} 触发登录或安全验证，请切到对应窗口完成验证。`,
        );
      }
    }

    if (prevActiveRef.current && !hasActiveQueue) {
      const pendingIssues = tasks.filter(
        (t) =>
          t.status === 'pending_verify' ||
          t.status === 'failed' ||
          t.status === 'paused_review' ||
          t.status === 'paused_auth',
      ).length;
      sendDesktopNote(
        '本批处理完成',
        pendingIssues > 0
          ? `有 ${pendingIssues} 款需要核实或处理，请切回工作台查看。`
          : '所有任务已确认存入草稿箱。',
      );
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

  const envLoaded = selectors !== null;
  const isMockMode = Boolean(selectors?.publishUrl.includes('/mock-pdd/'));

  const closeGuide = useCallback(() => {
    setGuideOpen(false);
    try {
      localStorage.setItem(GUIDE_SEEN_KEY, '1');
    } catch {
      // 忽略本地存储异常
    }
  }, []);

  const dismissChecklist = useCallback(() => {
    setChecklistVisible(false);
    try {
      localStorage.setItem(CHECKLIST_DISMISSED_KEY, '1');
    } catch {
      // 忽略本地存储异常
    }
  }, []);

  const showChecklist = useCallback(() => {
    setChecklistVisible(true);
    setNav('workbench');
    try {
      localStorage.setItem(CHECKLIST_DISMISSED_KEY, '0');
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

  const handleToggleProMode = () => {
    const next = !proMode;
    setProMode(next);
    try {
      localStorage.setItem(PRO_MODE_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
    if (!next && (nav === 'knowledge' || nav === 'api_hub')) {
      setNav('workbench');
    }
    toast.info(
      next
        ? '已切换为专业模式：显示知识库与设置与连接入口'
        : '已切换为日常运营模式：仅保留 4 个高频核心入口',
    );
  };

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
      toast.success('已开启桌面提醒：遇到验证或整批完成时将通知您');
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
          ? '已切换为「后台运行」：填写草稿时不弹出浏览器窗'
          : '已切换为「显示填表过程」：填写时可见窗口方便核对',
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
        `「${item.styleCode}」已加入「${targetShop?.name || '目标店铺'}」草稿队列`,
      );
    } catch (err) {
      toast.error(
        `加入队列失败：${err instanceof Error ? err.message : String(err)}`,
      );
      throw err;
    }
  };

  const handleOpenDraft = async (shopId?: string | null, url?: string | null) => {
    const targetUrl =
      url || selectors?.goodsListUrl || 'https://mms.pinduoduo.com/goods/goods_list';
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
      toast.info(`已在「${shopName}」打开草稿箱页面`);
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
      toast.success('已恢复店铺队列（待人工复核的商品仍保留等待逐款确认）');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleJumpToPendingReview = () => {
    setNav('workbench');
    setWorkbenchFilterOverride({ filter: 'attention', seq: Date.now() });
  };

  const runningOrQueuedCount = tasks.filter(
    (t) => t.status === 'running' || t.status === 'queued',
  ).length;

  if (desktopState.mode === 'sidebar') {
    return (
      <>
        <SidebarAssistant
          draft={sidebarDraft}
          onDraftChange={setSidebarDraft}
          shops={shops}
          templates={templates}
          attributeTemplates={attributeTemplates}
          colorTemplates={colorTemplates}
          priceTemplates={priceTemplates}
          models={models}
          selectedShopId={selectedShopId}
          onSelectShopId={setSelectedShopId}
          desktopState={desktopState}
          onSwitchToWorkbench={(targetNav) =>
            handleSetDesktopMode('workbench', targetNav || 'workbench')
          }
          onTogglePinned={handleToggleDesktopPinned}
          onToggleDock={handleToggleDesktopDock}
          onBindWindow={handleBindWorkbenchWindow}
          onPushSingle={(item, shopId) => handlePushSingle(item, shopId)}
          onRefreshAll={loadAll}
          onOpenGuide={() => setGuideOpen(true)}
          isMockMode={isMockMode}
        />
        <OnboardingGuideModal
          open={guideOpen}
          isDemoMode={IS_DEMO_MODE}
          onClose={closeGuide}
          onJumpTo={(targetNav, guideToast) => {
            closeGuide();
            handleSetDesktopMode('workbench', targetNav);
            if (guideToast) toast.info(guideToast, { durationMs: 5500 });
          }}
          onSwitchToSidebar={closeGuide}
          onShowChecklist={() => {
            showChecklist();
            handleSetDesktopMode('workbench', 'workbench');
          }}
        />
      </>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#f4f6f9] text-[#182336]">
      {/* 自适应左侧导航：常规 184px，窄窗口 (<1080px) 自动收起为 60px 图标导航 */}
      <aside className="w-[184px] max-[1080px]:w-[60px] shrink-0 flex flex-col bg-[#f7f9fc] border-r border-[#dce3ea] select-none transition-[width] duration-150">
        <div className="px-3.5 max-[1080px]:px-2 pt-5 pb-4 flex items-center gap-2.5 max-[1080px]:justify-center">
          <div className="w-8 h-8 rounded-[9px] bg-[#c52b22] flex items-center justify-center text-white shrink-0 shadow-[0_2px_6px_rgba(197,43,34,0.28)]">
            <Smartphone className="w-4 h-4" />
          </div>
          <span className="font-bold text-[15px] text-[#182336] truncate max-[1080px]:hidden">
            手机壳助手
          </span>
        </div>

        <nav className="flex-1 px-2.5 max-[1080px]:px-1.5 space-y-1 overflow-y-auto">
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
            label="素材导入"
          />
          <NavBtn
            active={nav === 'templates'}
            onClick={() => setNav('templates')}
            icon={<Layers className="w-4 h-4" />}
            label="模板与机型"
          />
          <NavBtn
            active={nav === 'shops'}
            onClick={() => setNav('shops')}
            icon={<Store className="w-4 h-4" />}
            label="店铺与记录"
            badge={runningOrQueuedCount || undefined}
            badgeTone={runningOrQueuedCount > 0 ? 'blue' : 'default'}
          />

          {proMode && (
            <>
              <div className="my-2.5 mx-1.5 border-t border-[#dce3ea]" />
              <NavBtn
                active={nav === 'knowledge'}
                onClick={() => setNav('knowledge')}
                icon={<Database className="w-4 h-4" />}
                label="知识库"
                badge={knowledgeCount || undefined}
              />
              <NavBtn
                active={nav === 'api_hub'}
                onClick={() => setNav('api_hub')}
                icon={<Settings className="w-4 h-4" />}
                label="设置与连接"
              />
            </>
          )}
        </nav>

        <div className="p-2.5 max-[1080px]:p-1.5 space-y-1 border-t border-[#e4e9ef]">
          <button
            type="button"
            onClick={handleToggleProMode}
            title={
              proMode
                ? '当前为专业模式，点击切回简洁运营模式（仅保留 4 个日常入口）'
                : '当前为日常模式，点击展开知识库与设置与连接'
            }
            className="w-full h-9 px-2.5 max-[1080px]:px-0 max-[1080px]:justify-center rounded-lg text-[13px] text-[#54657a] hover:text-[#182336] hover:bg-white flex items-center gap-2.5 transition-colors"
          >
            <Sliders className="w-4 h-4 shrink-0" />
            <span className="truncate max-[1080px]:hidden">
              {proMode ? '切换简洁模式' : '展开高级设置'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            title="打开新手指导与常见问题"
            className="w-full h-9 px-2.5 max-[1080px]:px-0 max-[1080px]:justify-center rounded-lg text-[13px] text-[#54657a] hover:text-[#182336] hover:bg-white flex items-center gap-2.5 transition-colors"
          >
            <HelpCircle className="w-4 h-4 shrink-0 text-[#c52b22]" />
            <span className="truncate max-[1080px]:hidden font-medium text-[#182336]">
              新手指导
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            title="查看键盘快捷键"
            className="w-full h-9 px-2.5 max-[1080px]:px-0 max-[1080px]:justify-center rounded-lg text-[13px] text-[#54657a] hover:text-[#182336] hover:bg-white flex items-center justify-between transition-colors"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Keyboard className="w-4 h-4 shrink-0" />
              <span className="truncate max-[1080px]:hidden">快捷键</span>
            </span>
            <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#dce3ea] font-mono text-[11px] text-[#54657a] max-[1080px]:hidden">
              /
            </kbd>
          </button>
        </div>
      </aside>

      {/* 主工作区 */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#f4f6f9] overflow-hidden">
        {/* 精简顶部页头（不冗余抢占首屏高度） */}
        <header
          className="h-14 px-5 max-[1080px]:px-4 bg-[#f4f6f9] flex items-center justify-between gap-3 shrink-0"
          style={
            desktopState.isElectron
              ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties)
              : undefined
          }
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-[19px] font-bold text-[#182336] truncate tracking-tight">
              {nav === 'workbench' && '上架工作台'}
              {nav === 'import' && '素材导入'}
              {nav === 'knowledge' && '手机壳知识库'}
              {nav === 'templates' && '模板与机型'}
              {nav === 'api_hub' && '设置与连接'}
              {nav === 'shops' && '店铺与记录'}
            </h1>
            {envLoaded && (
              <button
                type="button"
                onClick={() => setNav('shops')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium border transition-colors shrink-0 ${
                  isMockMode
                    ? 'bg-[#fff2cf] text-[#995005] border-[#f2d48f] hover:bg-[#ffe8ad]'
                    : 'bg-[#e3f6ee] text-[#09694c] border-[#bee9d7] hover:bg-[#d2f0e4]'
                }`}
                title="点击前往切换真实店铺或演练模式"
              >
                {isMockMode ? '演练模式' : '真实店铺'}
              </button>
            )}
          </div>

          <div
            className="flex items-center gap-2 shrink-0"
            style={
              desktopState.isElectron
                ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties)
                : undefined
            }
          >
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="btn-secondary h-9 px-3 rounded-lg text-[13px] font-medium inline-flex items-center gap-1.5"
              title="打开 4 步新手快速上手指导"
            >
              <HelpCircle className="w-4 h-4 text-[#c52b22]" />
              <span className="hidden sm:inline">新手指导</span>
            </button>

            <button
              type="button"
              onClick={() => handleSetDesktopMode('sidebar')}
              className="btn-secondary h-9 px-3 rounded-lg text-[13px] font-medium inline-flex items-center gap-1.5"
              title="切换为吸附在拼多多商家工作台旁的精简单款侧栏"
            >
              <PanelRight className="w-4 h-4 text-[#54657a]" />
              单款侧栏
            </button>

            {nav === 'workbench' && (
              <button
                type="button"
                onClick={() => setNav('import')}
                className="btn-secondary h-9 px-3 rounded-lg text-[13px] font-medium inline-flex items-center gap-1.5"
              >
                <FolderUp className="w-4 h-4 text-[#54657a]" />
                导入素材
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleHeadless}
              className="btn-secondary h-9 px-3 rounded-lg text-[13px] font-medium hidden md:inline-flex items-center gap-1.5"
              title={
                headless
                  ? '当前为后台运行，不弹出浏览器窗口'
                  : '当前显示填表过程，方便监看或扫码'
              }
            >
              {headless ? (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-[#54657a]" />
                  后台运行
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5 text-[#182336]" />
                  显示填表过程
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleToggleNotify()}
              className="btn-secondary h-9 w-9 rounded-lg inline-flex items-center justify-center"
              title={notifyEnabled ? '已开启桌面提醒（点击关闭）' : '开启桌面提醒'}
            >
              {notifyEnabled ? (
                <Bell className="w-4 h-4 text-[#087556]" />
              ) : (
                <BellOff className="w-4 h-4 text-[#54657a]" />
              )}
            </button>

            {IS_DEMO_MODE && (
              <button
                type="button"
                onClick={async () => {
                  resetDemoStore();
                  await loadAll();
                  toast.info('已重置演示数据');
                }}
                className="btn-secondary h-9 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1"
                title="恢复初始演示商品"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">重置演示</span>
              </button>
            )}

            {desktopState.isElectron && (
              <div className="flex items-center gap-0.5 pl-1.5 border-l border-[#dce3ea]">
                <button
                  type="button"
                  onClick={() => void window.pddDesktop?.windowAction('minimize')}
                  className="p-1.5 rounded-lg text-[#54657a] hover:bg-white"
                  title="最小化"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void window.pddDesktop?.windowAction('maximize')}
                  className="p-1.5 rounded-lg text-[#54657a] hover:bg-white"
                  title="最大化 / 还原"
                >
                  <Square className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => void window.pddDesktop?.windowAction('hide')}
                  className="p-1.5 rounded-lg text-[#54657a] hover:bg-rose-50 hover:text-[#c52b22]"
                  title="隐藏到托盘 (Alt+Shift+P 呼出)"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </header>

        {/* 可收起的演示提示条 */}
        {IS_DEMO_MODE && !demoNoticeDismissed && (
          <div className="mx-5 max-[1080px]:mx-4 mb-2 rounded-lg bg-[#fff2cf]/85 border border-[#f2d48f] px-3.5 py-1.5 flex items-center justify-between gap-3 text-xs text-[#995005] shrink-0">
            <span className="truncate">
              <strong>在线演示版：</strong>数据保存在当前浏览器，不会连接真实店铺。
            </span>
            <button
              type="button"
              onClick={() => setDemoNoticeDismissed(true)}
              className="p-0.5 rounded hover:bg-amber-200/50 shrink-0"
              title="收起提示"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 登录 / 安全验证暂停横幅（恢复店铺队列仅恢复验证任务，绝不跳过人工复核） */}
        {authPausedShops.length > 0 && (
          <div className="mx-5 max-[1080px]:mx-4 mb-2 rounded-lg bg-[#fff2cf] border border-[#f2d48f] px-4 py-2 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 text-[13px] text-[#995005] font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                店铺「{authPausedShops.map((s) => s.name).join('、')}」需要登录或安全验证，完成后点击恢复（待复核商品仍需逐款确认）：
              </span>
            </div>
            <div className="flex items-center gap-2">
              {authPausedShops.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void handleResumeShop(s.id)}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#995005] text-white text-xs font-semibold hover:opacity-90"
                >
                  <Play className="w-3 h-3" />
                  完成验证并恢复「{s.name}」
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 手动暂停横幅 */}
        {manualPausedShops.length > 0 && (
          <div className="mx-5 max-[1080px]:mx-4 mb-2 rounded-lg bg-white border border-[#dce3ea] px-4 py-2 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 text-[13px] text-[#182336] font-medium">
              <PauseCircle className="w-4 h-4 text-[#54657a] shrink-0" />
              <span>
                店铺「{manualPausedShops.map((s) => s.name).join('、')}」队列已暂停：
              </span>
            </div>
            <div className="flex items-center gap-2">
              {manualPausedShops.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void handleResumeShop(s.id)}
                  className="btn-dark h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Play className="w-3 h-3" />
                  恢复「{s.name}」队列
                </button>
              ))}
            </div>
          </div>
        )}

        <main
          className={`flex-1 overflow-y-auto px-5 max-[1080px]:px-4 pt-0.5 transition-[padding] ${
            dockVisible ? 'pb-44' : 'pb-6'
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
                attributeTemplates={attributeTemplates}
                colorTemplates={colorTemplates}
                priceTemplates={priceTemplates}
                models={models}
                shops={shops}
                tasks={tasks}
                pausedShopIds={queueState?.pausedShopIds || []}
                selectedShopId={selectedShopId}
                onSelectShopId={setSelectedShopId}
                headless={headless}
                isMockMode={isMockMode}
                showOnboardingBar={checklistVisible}
                onDismissOnboardingBar={dismissChecklist}
                onOpenGuide={() => setGuideOpen(true)}
                externalFilterOverride={workbenchFilterOverride}
                onRefresh={loadAll}
                onOpenDetail={(item) => setDetailProduct(item)}
                onPushSingle={handlePushSingle}
                onOpenDraft={handleOpenDraft}
                onGoImport={() => setNav('import')}
                onJumpToLogs={() => setNav('shops')}
              />
            </div>

            <div className={nav === 'import' ? 'block' : 'hidden'}>
              <ImportPage
                templates={templates}
                attributeTemplates={attributeTemplates}
                colorTemplates={colorTemplates}
                priceTemplates={priceTemplates}
                shops={shops}
                defaultShopId={selectedShopId}
                onImportDone={async () => {
                  await loadAll();
                  setNav('workbench');
                }}
              />
            </div>

            {nav === 'knowledge' && (
              <KnowledgePage
                templates={templates}
                attributeTemplates={attributeTemplates}
                colorTemplates={colorTemplates}
                priceTemplates={priceTemplates}
                shops={shops}
                defaultShopId={selectedShopId}
                onRefreshAll={loadAll}
                onJumpToWorkbench={() => setNav('workbench')}
                onJumpToTemplates={() => setNav('templates')}
              />
            )}

            <div className={nav === 'templates' ? 'block' : 'hidden'}>
              <TemplatesPage
                isActive={nav === 'templates' && !guideOpen && !shortcutsOpen}
                templates={templates}
                attributeTemplates={attributeTemplates}
                colorTemplates={colorTemplates}
                priceTemplates={priceTemplates}
                models={models}
                products={products}
                onRefresh={loadAll}
              />
            </div>

            {nav === 'api_hub' && <ApiHubPage />}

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

      {/* 商品详情抽屉 */}
      <ProductDetailDrawer
        product={liveDetailProduct}
        templates={templates}
        attributeTemplates={attributeTemplates}
        colorTemplates={colorTemplates}
        priceTemplates={priceTemplates}
        models={models}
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

      {/* 右下角队列状态与本批结果汇总单 */}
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
        onViewPendingIssues={handleJumpToPendingReview}
        onVisibleChange={setDockVisible}
      />

      {/* 新手引导 */}
      <OnboardingGuideModal
        open={guideOpen}
        isDemoMode={IS_DEMO_MODE}
        onClose={closeGuide}
        onJumpTo={handleGuideJump}
        onSwitchToSidebar={() => handleSetDesktopMode('sidebar')}
        onShowChecklist={showChecklist}
      />

      {/* 快捷键弹窗 */}
      {shortcutsOpen && (
        <div
          onClick={() => setShortcutsOpen(false)}
          className="fixed inset-0 z-[85] bg-[#182336]/45 backdrop-blur-[2px] flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md modal-surface p-5 space-y-3.5 animate-pop-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[#182336] flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-[#54657a]" />
                常用键盘快捷键
              </h3>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="p-1 rounded-lg text-[#54657a] hover:text-[#182336] hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-[#e7ebf0]">
              {SHORTCUTS.map((sc) => (
                <div
                  key={sc.keys}
                  className="py-2.5 flex items-center justify-between gap-4 text-[13px]"
                >
                  <span className="text-[#182336]">{sc.desc}</span>
                  <kbd className="px-2 py-0.5 rounded-md bg-[#f4f6f9] border border-[#dce3ea] font-mono text-xs font-semibold text-[#182336] shrink-0">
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
  badgeTone?: 'default' | 'blue';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      className={`w-full h-[42px] flex items-center justify-between max-[1080px]:justify-center px-3 max-[1080px]:px-0 rounded-lg text-[14px] transition-colors ${
        active
          ? 'bg-[#ffebe7] text-[#b62a20] font-semibold'
          : 'text-[#46576b] hover:text-[#182336] hover:bg-white font-medium'
      }`}
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <span className={active ? 'text-[#c52b22]' : 'text-[#54657a]'}>
          {icon}
        </span>
        <span className="truncate max-[1080px]:hidden">{label}</span>
      </span>
      {badge !== undefined && badge > 0 && (
        <span
          className={`px-1.5 py-0.5 rounded-md text-xs tabular-nums max-[1080px]:hidden ${
            badgeTone === 'blue'
              ? 'bg-[#e6f2ff] text-[#145f9a] font-semibold'
              : active
                ? 'bg-white/80 text-[#b62a20] font-semibold'
                : 'bg-[#eef1f6] text-[#455568]'
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}
