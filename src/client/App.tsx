import { useCallback, useEffect, useState } from 'react';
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
  ShieldCheck,
  Radio,
  RotateCcw,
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
import { useToast } from './components/Toast';

type NavKey = 'workbench' | 'import' | 'templates' | 'shops';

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
    setSelectedShopId((prev) => prev || s[0]?.id || '');
  }, []);

  // 轻量轮询：队列激活时只刷新任务、队列态与商品态，避免无谓重拉模板与机型库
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
    const hasActive =
      (queueState?.runningShopIds.length || 0) > 0 ||
      tasks.some((t) => t.status === 'queued' || t.status === 'running');
    if (!hasActive) return;

    const timer = setInterval(() => {
      void pollActiveState();
    }, 2000);
    return () => clearInterval(timer);
  }, [queueState, tasks, pollActiveState]);

  // 保持已打开抽屉上的最新服务端状态（不覆盖用户的表单草稿，由抽屉内部按 product.id 与时间戳精准同步）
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

  const isMockMode = Boolean(selectors?.publishUrl.includes('/mock-pdd/'));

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

  const handlePushSingle = async (item: ProductItem, shopId: string) => {
    try {
      await api.enqueueProducts({
        productIds: [item.id],
        shopId,
        headless,
      });
      setDetailProduct(null);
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

  return (
    <div className="min-h-screen flex bg-[#F4F5F7] text-slate-900">
      {/* Studio Sidebar */}
      <aside className="w-60 bg-[#F8F9FB] border-r border-slate-200/80 flex flex-col shrink-0">
        <div className="px-4 py-4 border-b border-slate-200/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#ef443a] to-[#c8231a] flex items-center justify-center text-white shadow-[0_2px_8px_rgba(224,46,36,0.28)]">
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm text-slate-900 leading-tight truncate">
                拼多多手机壳上架
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                一键草稿箱工作台
              </div>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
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

        <div className="p-3.5 border-t border-slate-200/70 space-y-2.5">
          <button
            type="button"
            onClick={() => setNav('shops')}
            className={`w-full text-left p-2.5 rounded-xl border transition-colors ${
              isMockMode
                ? 'bg-amber-50/80 border-amber-200/80 hover:bg-amber-50'
                : 'bg-emerald-50/70 border-emerald-200/80 hover:bg-emerald-50'
            }`}
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-600 font-medium">目标发布环境</span>
              <span
                className={`font-semibold inline-flex items-center gap-1 ${
                  isMockMode ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {isMockMode ? (
                  <>
                    <ShieldCheck className="w-3 h-3" />
                    演练沙盒
                  </>
                ) : (
                  <>
                    <Radio className="w-3 h-3" />
                    真实后台
                  </>
                )}
              </span>
            </div>
            <div className="text-[10px] text-slate-500 mt-1 leading-snug">
              {isMockMode
                ? '安全本地仿真模式，可放心测试全流程'
                : '将操作真实拼多多店铺草稿箱'}
            </div>
          </button>

          <div className="px-2 py-1.5 rounded-lg bg-slate-200/50 text-[10px] text-slate-500 flex items-center justify-between">
            <span>快捷键</span>
            <span className="font-mono text-slate-600">/ 搜索 · Esc 关闭</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Translucent Topbar */}
        <header
          className={`sticky top-0 z-20 h-14 bg-white/85 backdrop-blur-md border-b border-slate-200/80 px-6 flex items-center justify-between gap-4 shrink-0 ${
            isMockMode ? 'border-t-2 border-t-amber-400' : 'border-t-2 border-t-emerald-500'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-sm font-semibold text-slate-900 truncate">
              {nav === 'workbench' && '手机壳上架工作台'}
              {nav === 'import' && '本地素材扫描与合规导入'}
              {nav === 'templates' && '类目模板与手机机型库'}
              {nav === 'shops' && '多店铺管理、推流日志与页面校准'}
            </h1>
            <button
              type="button"
              onClick={() => setNav('shops')}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                isMockMode
                  ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100/70'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100/70'
              }`}
              title="点击前往切换真实拼多多后台或本地仿真演练页"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isMockMode ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
              />
              {isMockMode ? '本地仿真演练模式' : '真实拼多多商家后台'}
            </button>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {IS_DEMO_MODE && (
              <button
                type="button"
                onClick={async () => {
                  resetDemoStore();
                  await loadAll();
                  toast.info('已重置在线演示数据');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-[11px] font-medium text-amber-800 hover:bg-amber-100 transition-colors"
                title="清空浏览器本地演练修改，恢复初始示例商品"
              >
                <RotateCcw className="w-3 h-3" />
                重置演示数据
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleHeadless}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200/90 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 shadow-2xs transition-colors"
              title={
                headless
                  ? '当前：自动填表时不弹出浏览器窗口（静默运行）'
                  : '当前：自动填表时弹出浏览器窗口（方便实时监看或扫码）'
              }
            >
              {headless ? (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                  后台静默填表
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5 text-indigo-600" />
                  前台可视填表
                </>
              )}
            </button>
          </div>
        </header>

        {/* Online GitHub Pages Demo Notice */}
        {IS_DEMO_MODE && (
          <div className="bg-sky-50/90 border-b border-sky-200/80 px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900">
            <span>
              <strong>在线演示预览版：</strong>
              当前运行在浏览器纯静态模式（数据存储在本地 localStorage，推草稿箱与素材导入均为仿真演练）。如需读取本地电脑硬盘素材并操控真实拼多多浏览器，请下载源码本地运行 <code className="px-1.5 py-0.5 rounded bg-sky-100 font-mono text-[11px]">npm start</code>。
            </span>
            <a
              href="https://github.com/cancan-663/pdd"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-sky-700 hover:underline shrink-0"
            >
              前往 GitHub 仓库 →
            </a>
          </div>
        )}

        {/* Auth / Captcha Pause Banner */}
        {authPausedShops.length > 0 && (
          <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-amber-900 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                店铺「{authPausedShops.map((s) => s.name).join('、')}
                」触发登录过期或安全验证，队列已暂停并唤起浏览器窗口，完成扫码/滑块后请点击继续：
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

        {/* Manual Pause Banner (distinct from captcha/login expiration!) */}
        {manualPausedShops.length > 0 && (
          <div className="bg-slate-100 border-b border-slate-200 px-6 py-2 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-700 font-medium">
              <PauseCircle className="w-4 h-4 text-slate-500 shrink-0" />
              <span>
                店铺「{manualPausedShops.map((s) => s.name).join('、')}
                」自动队列已手动暂停，新推入的任务将暂缓执行：
              </span>
            </div>
            <div className="flex items-center gap-2">
              {manualPausedShops.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void handleResumeShop(s.id)}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                >
                  <Play className="w-3 h-3" />
                  恢复「{s.name}」队列
                </button>
              ))}
            </div>
          </div>
        )}

        <main className="flex-1 overflow-y-auto p-6">
          <div className="max-w-[1440px] mx-auto">
            <div className={nav === 'workbench' ? 'block' : 'hidden'}>
              <WorkbenchPage
                isActive={nav === 'workbench' && !liveDetailProduct}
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
                isActive={nav === 'templates'}
                templates={templates}
                models={models}
                onRefresh={loadAll}
              />
            </div>

            <div className={nav === 'shops' ? 'block' : 'hidden'}>
              <ShopsLogsPage
                shops={shops}
                queueState={queueState}
                tasks={tasks}
                selectors={selectors}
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
        onPushSingle={handlePushSingle}
      />

      {/* Bottom-right Floating Queue Console */}
      <LiveQueueDock
        tasks={tasks}
        queueState={queueState}
        onResumeShop={handleResumeShop}
        onCancelTask={async (taskId) => {
          await api.cancelTask(taskId);
          await pollActiveState();
          toast.info('已取消排队任务');
        }}
        onJumpToLogs={() => setNav('shops')}
      />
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
          ? 'bg-white text-slate-900 font-semibold shadow-[0_1px_3px_rgba(15,23,42,0.07)] ring-1 ring-slate-900/5'
          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/55 font-medium'
      }`}
    >
      {active && (
        <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#e02e24]" />
      )}
      <span className="flex items-center gap-2.5">
        <span className={active ? 'text-[#e02e24]' : 'text-slate-400'}>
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
                : 'bg-slate-200/70 text-slate-600'
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}
