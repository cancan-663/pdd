import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Rocket,
  Search,
  Trash2,
  SlidersHorizontal,
  Layers,
  FolderPlus,
  Focus,
  X,
  CheckCheck,
  LayoutGrid,
  List,
  CopyPlus,
  ExternalLink,
  Download,
  AlertTriangle,
  Loader2,
  Store,
} from 'lucide-react';
import type {
  CaseTemplate,
  ProductItem,
  ProductStatus,
  Shop,
} from '@shared/types';
import { api, fileUrl, IS_DEMO_MODE } from '../api/client';
import { ProductStatusBadge } from '../components/StatusBadge';
import { FocusReviewModal } from '../components/FocusReviewModal';
import { AppCheckbox } from '../components/AppCheckbox';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { checkProductPreflight, type PreflightReport } from '../utils/preflight';

interface Props {
  isActive: boolean;
  products: ProductItem[];
  templates: CaseTemplate[];
  shops: Shop[];
  pausedShopIds: string[];
  selectedShopId: string;
  onSelectShopId: (id: string) => void;
  headless: boolean;
  onRefresh: () => Promise<void>;
  onOpenDetail: (item: ProductItem) => void;
  onPushSingle: (
    item: ProductItem,
    shopId: string,
    options?: { closeDrawer?: boolean },
  ) => Promise<void>;
  onOpenDraft: (shopId?: string | null, url?: string | null) => Promise<void>;
  onGoImport: () => void;
}

type FilterKey = 'all' | ProductStatus | 'in_progress' | 'attention';
type SortKey = 'updated' | 'styleCode' | 'price_asc' | 'price_desc' | 'sku_desc';

function getProductPriceRange(item: ProductItem) {
  const active = item.skus.filter((s) => s.enabled);
  const prices = active.map((s) => s.groupPrice);
  return {
    activeCount: active.length,
    min: prices.length ? Math.min(...prices) : 0,
    max: prices.length ? Math.max(...prices) : 0,
    hasPrice: prices.length > 0,
  };
}

function getDistinctModelCount(item: ProductItem): number {
  const active = item.skus.filter((s) => s.enabled);
  return new Set(active.map((s) => s.modelId)).size;
}

export function WorkbenchPage({
  isActive,
  products,
  templates,
  shops,
  pausedShopIds,
  selectedShopId,
  onSelectShopId,
  headless,
  onRefresh,
  onOpenDetail,
  onPushSingle,
  onOpenDraft,
  onGoImport,
}: Props) {
  const toast = useToast();
  const confirm = useConfirm();
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());

  const [statusFilter, setStatusFilter] = useState<FilterKey>('all');
  const [shopFilter, setShopFilter] = useState<string>('all');
  const [keyword, setKeyword] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('updated');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [batchShopId, setBatchShopId] = useState('');
  const [batchTemplateId, setBatchTemplateId] = useState('');
  const [preserveTitleOnBatch, setPreserveTitleOnBatch] = useState(true);
  const [pushingBatch, setPushingBatch] = useState(false);
  const [pushingRowId, setPushingRowId] = useState<string | null>(null);
  const [cloningId, setCloningId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [hoverPreview, setHoverPreview] = useState<{
    src: string;
    item: ProductItem;
    top: number;
    left: number;
  } | null>(null);
  const [focusSnapshotIds, setFocusSnapshotIds] = useState<string[] | null>(null);

  // 清除已被删除商品的勾选残留
  useEffect(() => {
    const valid = new Set(products.map((p) => p.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [products]);

  const preflightMap = useMemo(() => {
    const map = new Map<string, PreflightReport>();
    for (const p of products) {
      map.set(p.id, checkProductPreflight(p));
    }
    return map;
  }, [products]);

  const stats = useMemo(
    () => ({
      total: products.length,
      pending: products.filter((p) => p.status === 'draft_pending').length,
      ready: products.filter((p) => p.status === 'ready').length,
      inProgress: products.filter(
        (p) => p.status === 'queued' || p.status === 'running',
      ).length,
      saved: products.filter((p) => p.status === 'draft_saved').length,
      attention: products.filter(
        (p) => p.status === 'failed' || p.status === 'paused_auth',
      ).length,
    }),
    [products],
  );

  const filtered = useMemo(() => {
    const list = products.filter((p) => {
      if (statusFilter === 'in_progress') {
        if (p.status !== 'queued' && p.status !== 'running') return false;
      } else if (statusFilter === 'attention') {
        if (p.status !== 'failed' && p.status !== 'paused_auth') return false;
      } else if (statusFilter !== 'all' && p.status !== statusFilter) {
        return false;
      }
      if (shopFilter !== 'all') {
        if (shopFilter === '__unbound__') {
          if (p.targetShopId) return false;
        } else if (p.targetShopId !== shopFilter) {
          return false;
        }
      }
      if (keyword.trim()) {
        const kw = keyword.toLowerCase();
        return (
          p.styleCode.toLowerCase().includes(kw) ||
          p.name.toLowerCase().includes(kw) ||
          p.title.toLowerCase().includes(kw)
        );
      }
      return true;
    });

    const sorted = [...list];
    if (sortKey === 'styleCode') {
      sorted.sort((a, b) =>
        a.styleCode.localeCompare(b.styleCode, 'zh-CN', { numeric: true }),
      );
    } else if (sortKey === 'price_asc') {
      sorted.sort(
        (a, b) => getProductPriceRange(a).min - getProductPriceRange(b).min,
      );
    } else if (sortKey === 'price_desc') {
      sorted.sort(
        (a, b) => getProductPriceRange(b).min - getProductPriceRange(a).min,
      );
    } else if (sortKey === 'sku_desc') {
      sorted.sort(
        (a, b) =>
          getProductPriceRange(b).activeCount -
          getProductPriceRange(a).activeCount,
      );
    }
    return sorted;
  }, [products, statusFilter, shopFilter, keyword, sortKey]);

  const templateMap = useMemo(
    () => new Map(templates.map((t) => [t.id, t])),
    [templates],
  );
  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);

  // 键盘导航：/ 聚焦，Esc 清空，↑/↓ 选行并滚动跟随，Space 勾选，Enter 打开详情
  useEffect(() => {
    if (!isActive || focusSnapshotIds !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
          target.isContentEditable);

      if (e.key === '/' && !isEditing) {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }

      if (e.key === 'Escape') {
        if (target === searchRef.current && keyword) {
          e.preventDefault();
          setKeyword('');
        } else if (target === searchRef.current) {
          searchRef.current?.blur();
        }
        return;
      }

      if (isEditing || filtered.length === 0) return;

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const curIdx = filtered.findIndex((p) => p.id === highlightedId);
        const nextIdx =
          e.key === 'ArrowDown'
            ? curIdx < 0
              ? 0
              : Math.min(filtered.length - 1, curIdx + 1)
            : curIdx <= 0
              ? 0
              : curIdx - 1;
        const nextId = filtered[nextIdx].id;
        setHighlightedId(nextId);
        rowRefs.current.get(nextId)?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === ' ' && highlightedId) {
        if (target?.tagName === 'BUTTON') return;
        e.preventDefault();
        toggleOne(highlightedId);
      } else if (e.key === 'Enter' && highlightedId) {
        if (target?.tagName === 'BUTTON') return;
        const item = filtered.find((p) => p.id === highlightedId);
        if (item) {
          e.preventDefault();
          onOpenDetail(item);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, focusSnapshotIds, filtered, highlightedId, keyword, onOpenDetail]);

  const filteredSelectedCount = filtered.filter((p) =>
    selectedIds.has(p.id),
  ).length;
  const allFilteredSelected =
    filtered.length > 0 && filteredSelectedCount === filtered.length;
  const someFilteredSelected =
    filteredSelectedCount > 0 && !allFilteredSelected;
  const hiddenSelectedCount = selectedIds.size - filteredSelectedCount;
  const filteredReadyIds = useMemo(
    () => filtered.filter((p) => p.status === 'ready').map((p) => p.id),
    [filtered],
  );

  const toggleAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filtered.forEach((p) => next.delete(p.id));
      } else {
        filtered.forEach((p) => next.add(p.id));
      }
      return next;
    });
  };

  const selectAllReady = () => {
    if (filteredReadyIds.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredReadyIds.forEach((id) => next.add(id));
      return next;
    });
    toast.success(`已勾选当前列表 ${filteredReadyIds.length} 个已就绪商品`);
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePush = async (ids?: string[], shopOverride?: string) => {
    const rawIds = ids || Array.from(selectedIds);
    const isSingle = Boolean(ids && ids.length === 1);
    if (rawIds.length === 0) {
      toast.warning('请先勾选至少一个手机壳链接');
      return;
    }

    const targetProducts = rawIds
      .map((id) => products.find((p) => p.id === id))
      .filter((p): p is ProductItem => Boolean(p));

    const runnable = targetProducts.filter(
      (p) => p.status !== 'queued' && p.status !== 'running',
    );
    if (runnable.length === 0) {
      toast.info('所选商品当前均已在队列或填表中，无需重复入队');
      return;
    }

    const effectiveShopId =
      shopOverride ||
      (isSingle ? runnable[0].targetShopId || selectedShopId : selectedShopId);
    if (!effectiveShopId) {
      toast.warning('请先选择要推送的目标拼多多店铺');
      return;
    }

    // 上架前体检：如有阻塞级异常（超长标题 / 价格倒挂 / 缺主图等），弹窗确认
    const badItems = runnable.filter(
      (p) => (preflightMap.get(p.id)?.errors.length || 0) > 0,
    );
    if (badItems.length > 0) {
      const sample = badItems[0];
      const reasons = preflightMap.get(sample.id)!.errors.slice(0, 2).join('；');
      const ok = await confirm({
        title: `检测到 ${badItems.length} 款商品存在待修复项`,
        description: `例如「${sample.styleCode}」：${reasons}。拼多多后台可能因此拦截保存，仍要强制推入草稿箱吗？`,
        confirmLabel: '仍要推送',
        cancelLabel: '先去修改',
      });
      if (!ok) return;
    }

    // 跨店防串店确认
    const targetShop = shopMap.get(effectiveShopId);
    const mismatched = runnable.filter(
      (p) => p.targetShopId && p.targetShopId !== effectiveShopId,
    );
    if (mismatched.length > 0) {
      const ok = await confirm({
        title: '检测到跨店铺推送',
        description: `所选商品中有 ${mismatched.length} 款原绑定了其他店铺（如「${shopMap.get(mismatched[0].targetShopId!)?.name || '其他店'}」），确定统一改推至「${targetShop?.name || effectiveShopId}」草稿箱吗？`,
        confirmLabel: `推入「${targetShop?.name || '目标店'}」`,
        cancelLabel: '取消',
      });
      if (!ok) return;
    }

    if (pausedShopIds.includes(effectiveShopId)) {
      toast.warning(
        `「${targetShop?.name || '目标店'}」队列当前已暂停，任务将先排队等待恢复`,
      );
    }

    if (isSingle) setPushingRowId(runnable[0].id);
    else setPushingBatch(true);

    try {
      await api.enqueueProducts({
        productIds: runnable.map((p) => p.id),
        shopId: effectiveShopId,
        headless,
      });
      if (!ids) setSelectedIds(new Set());
      await onRefresh();
      toast.success(
        `已将 ${runnable.length} 款商品加入「${targetShop?.name || '目标店铺'}」草稿箱队列`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setPushingRowId(null);
      setPushingBatch(false);
    }
  };

  const handleBatchAssignShop = async (shopId: string) => {
    if (!shopId || selectedIds.size === 0) return;
    setBatchBusy(true);
    try {
      const nextShopId = shopId === '__clear__' ? null : shopId;
      const res = await api.batchUpdateProducts({
        ids: Array.from(selectedIds),
        targetShopId: nextShopId,
      });
      await onRefresh();
      const label = nextShopId ? shopMap.get(nextShopId)?.name || '目标店' : '未指定';
      toast.success(`已将 ${res.updatedCount} 款商品目标店铺改为「${label}」`);
      setBatchShopId('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchApplyTemplate = async () => {
    if (!batchTemplateId || selectedIds.size === 0) return;
    const tpl = templateMap.get(batchTemplateId);
    const ok = await confirm({
      title: '批量更换模板确认',
      description: `将为已选 ${selectedIds.size} 款商品套用「${tpl?.name || ''}」并按新模板重算 SKU 定价${preserveTitleOnBatch ? '（保留原有标题）' : '（同时重写商品标题）'}，确定继续？`,
      confirmLabel: '确认重算',
      cancelLabel: '取消',
    });
    if (!ok) return;

    setBatchBusy(true);
    try {
      const res = await api.batchUpdateProducts({
        ids: Array.from(selectedIds),
        templateId: batchTemplateId,
        preserveCustomTitle: preserveTitleOnBatch,
      });
      await onRefresh();
      setBatchTemplateId('');
      toast.success(`已为 ${res.updatedCount} 款商品套用模板并重算 SKU`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleCloneOne = async (item: ProductItem) => {
    setCloningId(item.id);
    try {
      const cloned = await api.cloneProduct(item.id);
      await onRefresh();
      toast.success(`已克隆副本「${cloned.styleCode}」，可切换店铺或微调后推送`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCloningId(null);
    }
  };

  const handleDeleteOne = async (item: ProductItem) => {
    const ok = await confirm({
      title: `移除「${item.styleCode} ${item.name}」？`,
      description:
        '移除后将删除该商品的 SKU 配置与自动合规缓存图（不会删除您本地磁盘里的原图文件夹）。',
      confirmLabel: '确认移除',
      cancelLabel: '保留',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api.deleteProduct(item.id);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      await onRefresh();
      toast.success(`已移除「${item.styleCode}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBatchDelete = async () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    const ok = await confirm({
      title: `批量移除 ${count} 款商品？`,
      description:
        '移除后将清空这些商品在看板中的 SKU 配置与自动合规缓存图，不会删除本地磁盘原图文件。',
      confirmLabel: `确认移除 ${count} 项`,
      cancelLabel: '取消',
      tone: 'danger',
    });
    if (!ok) return;
    setBatchBusy(true);
    try {
      await api.batchDeleteProducts(Array.from(selectedIds));
      setSelectedIds(new Set());
      await onRefresh();
      toast.success(`已批量移除 ${count} 款商品`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleExportExcel = () => {
    if (IS_DEMO_MODE) {
      toast.info('在线演示版暂不导出 .xlsx 文件，本地运行 npm start 后可直接下载');
      return;
    }
    window.open('/api/export/products-xlsx', '_blank');
  };

  const openFocusReview = () => {
    const ids =
      filteredSelectedCount > 0
        ? filtered.filter((p) => selectedIds.has(p.id)).map((p) => p.id)
        : filtered.map((p) => p.id);
    if (ids.length === 0) return;
    setFocusSnapshotIds(ids);
  };

  const focusCount = filteredSelectedCount > 0 ? filteredSelectedCount : filtered.length;
  const totalBase = Math.max(1, stats.total);

  return (
    <div className="space-y-4">
      {/* Unified Interactive KPI Filter Strip (replaces duplicate KPI + status pill rows) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <StatTile
          label="全部链接"
          value={stats.total}
          ratio={1}
          active={statusFilter === 'all'}
          valueCls="text-slate-900"
          barCls="bg-slate-800"
          ringCls="ring-slate-900/20"
          onClick={() => setStatusFilter('all')}
        />
        <StatTile
          label="待整理"
          value={stats.pending}
          ratio={stats.pending / totalBase}
          active={statusFilter === 'draft_pending'}
          valueCls={stats.pending > 0 ? 'text-slate-700' : 'text-slate-400'}
          barCls="bg-slate-400"
          ringCls="ring-slate-400/40"
          onClick={() => setStatusFilter('draft_pending')}
        />
        <StatTile
          label="已就绪"
          value={stats.ready}
          ratio={stats.ready / totalBase}
          active={statusFilter === 'ready'}
          valueCls="text-sky-600"
          barCls="bg-sky-500"
          ringCls="ring-sky-500/35"
          onClick={() => setStatusFilter('ready')}
        />
        <StatTile
          label="排队 / 填表中"
          value={stats.inProgress}
          ratio={stats.inProgress / totalBase}
          active={statusFilter === 'in_progress'}
          valueCls={stats.inProgress > 0 ? 'text-indigo-600' : 'text-slate-400'}
          barCls="bg-indigo-500"
          ringCls="ring-indigo-500/35"
          onClick={() => setStatusFilter('in_progress')}
        />
        <StatTile
          label="已入草稿箱"
          value={stats.saved}
          ratio={stats.saved / totalBase}
          active={statusFilter === 'draft_saved'}
          valueCls="text-emerald-600"
          barCls="bg-emerald-500"
          ringCls="ring-emerald-500/35"
          onClick={() => setStatusFilter('draft_saved')}
        />
        <StatTile
          label="异常 / 待验证"
          value={stats.attention}
          ratio={stats.attention / totalBase}
          active={statusFilter === 'attention'}
          valueCls={stats.attention > 0 ? 'text-rose-600' : 'text-slate-400'}
          barCls="bg-rose-500"
          ringCls="ring-rose-500/40"
          alert={stats.attention > 0}
          onClick={() => setStatusFilter('attention')}
        />
      </div>

      {/* Clean Single-Row Toolbar */}
      <div className="card-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              placeholder="搜索款号 / 名称 / 标题 ( / )"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              className="input-base pl-8 pr-7 py-1.5 text-xs w-60 bg-slate-50/70 focus:bg-white"
            />
            {keyword && (
              <button
                type="button"
                onClick={() => setKeyword('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700"
                title="清空搜索 (Esc)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={shopFilter}
            onChange={(e) => setShopFilter(e.target.value)}
            className="select-base pl-3 py-1.5 text-xs"
          >
            <option value="all">全部店铺</option>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>
                仅看：{s.name}
              </option>
            ))}
            <option value="__unbound__">仅看：未指定店铺</option>
          </select>

          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="select-base pl-3 py-1.5 text-xs"
            title="列表排序方式"
          >
            <option value="updated">按最近更新</option>
            <option value="styleCode">按款号排序</option>
            <option value="price_asc">拼单价从低到高</option>
            <option value="price_desc">拼单价从高到低</option>
            <option value="sku_desc">SKU 数从多到少</option>
          </select>

          {filteredReadyIds.length > 0 && (
            <button
              type="button"
              onClick={selectAllReady}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-sky-50 text-sky-700 border border-sky-200/70 hover:bg-sky-100 text-xs font-medium transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              勾选已就绪 ({filteredReadyIds.length})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-slate-900/12 bg-slate-100/70 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="表格视图"
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === 'grid'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="画廊卡片视图"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>

          {products.length > 0 && (
            <button
              type="button"
              onClick={handleExportExcel}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
              title="导出商品汇总与 SKU 报价明细 Excel"
            >
              <Download className="w-3.5 h-3.5" />
              导出表格
            </button>
          )}

          <button
            type="button"
            onClick={openFocusReview}
            disabled={focusCount === 0}
            className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-40"
            title="全屏键盘流逐款精修主图、标题与价格"
          >
            <Focus className="w-3.5 h-3.5 text-[#e02e24]" />
            专注审款 ({focusCount})
          </button>

          <button
            type="button"
            onClick={onGoImport}
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            导入素材
          </button>
        </div>
      </div>

      {/* Product List or Grid */}
      {filtered.length === 0 ? (
        <div className="card-surface py-16 text-center space-y-3">
          <div className="text-slate-500 text-sm">
            暂无符合条件的手机壳待上架链接
          </div>
          <div className="flex items-center justify-center gap-2">
            {(statusFilter !== 'all' || shopFilter !== 'all' || keyword) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setShopFilter('all');
                  setKeyword('');
                }}
                className="btn-secondary px-4 py-2 rounded-xl text-xs font-medium"
              >
                清除全部筛选条件
              </button>
            )}
            <button
              type="button"
              onClick={onGoImport}
              className="btn-dark inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium"
            >
              <FolderPlus className="w-4 h-4" />
              前往素材导入中心
            </button>
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((item) => {
            const thumb =
              item.mainImages[0]?.processedPath ||
              item.mainImages[0]?.originalPath;
            const checked = selectedIds.has(item.id);
            const range = getProductPriceRange(item);
            const report = preflightMap.get(item.id)!;
            const shop = item.targetShopId
              ? shopMap.get(item.targetShopId)
              : undefined;
            const isBusy =
              item.status === 'queued' || item.status === 'running';
            const unverified =
              item.status === 'draft_saved' && Boolean(item.lastError);

            return (
              <div
                key={item.id}
                ref={(el) => {
                  if (el) rowRefs.current.set(item.id, el);
                  else rowRefs.current.delete(item.id);
                }}
                className={`card-surface overflow-hidden flex flex-col transition-all hover:-translate-y-0.5 ${
                  checked ? 'ring-2 ring-[#e02e24]/45' : ''
                }`}
              >
                <div
                  onClick={() => onOpenDetail(item)}
                  className="relative aspect-square bg-slate-50 border-b border-slate-100 p-3 flex items-center justify-center cursor-pointer group"
                >
                  {thumb ? (
                    <img
                      src={fileUrl(thumb)}
                      alt={item.name}
                      className="w-full h-full object-contain rounded-lg transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <span className="text-xs text-slate-400">无主图</span>
                  )}
                  <div className="absolute top-3 left-3">
                    <AppCheckbox
                      checked={checked}
                      onChange={() => toggleOne(item.id)}
                      ariaLabel={`勾选 ${item.styleCode}`}
                    />
                  </div>
                  <div className="absolute top-3 right-3">
                    <ProductStatusBadge
                      status={item.status}
                      unverified={unverified}
                    />
                  </div>
                  {item.mainImages.length > 1 && (
                    <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-slate-900/75 text-white text-xs font-medium tabular-nums">
                      {item.mainImages.length} 图
                    </span>
                  )}
                </div>

                <div className="p-3.5 flex-1 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-semibold">
                      {item.styleCode}
                    </span>
                    <span className="text-slate-500 truncate">
                      {shop?.name || '按工具栏店铺'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDetail(item)}
                    className="text-left text-[13px] font-medium text-slate-900 hover:text-[#e02e24] line-clamp-2 leading-snug"
                  >
                    {item.title}
                  </button>
                  {(report.errors.length > 0 || report.warnings.length > 0) && (
                    <PreflightChips report={report} />
                  )}
                  <div className="mt-auto pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="tabular-nums">
                      <div className="text-sm font-bold text-[#e02e24]">
                        {range.hasPrice
                          ? range.min === range.max
                            ? `¥${range.min}`
                            : `¥${range.min} ~ ¥${range.max}`
                          : '--'}
                      </div>
                      <div className="text-xs text-slate-500">
                        {item.variants.filter((v) => v.enabled).length} 款 · {range.activeCount} SKU
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleCloneOne(item)}
                        disabled={cloningId === item.id}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                        title="克隆副本（一键铺到另一店铺）"
                      >
                        <CopyPlus className="w-3.5 h-3.5" />
                      </button>
                      {item.status === 'draft_saved' && item.pddDraftUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            void onOpenDraft(item.targetShopId, item.pddDraftUrl)
                          }
                          className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium"
                        >
                          <ExternalLink className="w-3 h-3" />
                          看草稿
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy || pushingRowId === item.id}
                          onClick={() => void handlePush([item.id])}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-[#d4261c] border border-rose-200 text-xs font-semibold hover:bg-[#e02e24] hover:text-white disabled:opacity-45 transition-colors"
                        >
                          {pushingRowId === item.id
                            ? '入队中'
                            : item.status === 'running'
                              ? '填表中'
                              : item.status === 'queued'
                                ? '排队中'
                                : '推草稿'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50/90 border-b border-slate-200/80 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-3 px-4 w-11">
                    <AppCheckbox
                      checked={allFilteredSelected}
                      indeterminate={someFilteredSelected}
                      onChange={toggleAll}
                      title="全选 / 取消全选当前列表"
                    />
                  </th>
                  <th className="py-3 px-3 min-w-[300px]">商品主图与标题</th>
                  <th className="py-3 px-3 w-[150px]">套用模板</th>
                  <th className="py-3 px-3 w-[165px]">规格与拼单价</th>
                  <th className="py-3 px-3 w-[135px]">素材状态</th>
                  <th className="py-3 px-3 w-[140px]">目标店铺</th>
                  <th className="py-3 px-3 w-[125px]">状态</th>
                  <th className="py-3 px-4 text-right w-[180px]">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((item) => {
                  const thumb =
                    item.mainImages[0]?.processedPath ||
                    item.mainImages[0]?.originalPath;
                  const tpl = item.templateId
                    ? templateMap.get(item.templateId)
                    : undefined;
                  const range = getProductPriceRange(item);
                  const activeVariantCount = item.variants.filter(
                    (v) => v.enabled,
                  ).length;
                  const modelCount = getDistinctModelCount(item);
                  const shop = item.targetShopId
                    ? shopMap.get(item.targetShopId)
                    : undefined;
                  const report = preflightMap.get(item.id)!;
                  const isBusy =
                    item.status === 'queued' || item.status === 'running';
                  const isRowPushing = pushingRowId === item.id;
                  const isHighlighted = highlightedId === item.id;
                  const isChecked = selectedIds.has(item.id);
                  const unverified =
                    item.status === 'draft_saved' && Boolean(item.lastError);

                  return (
                    <tr
                      key={item.id}
                      ref={(el) => {
                        if (el) rowRefs.current.set(item.id, el);
                        else rowRefs.current.delete(item.id);
                      }}
                      onClick={() => setHighlightedId(item.id)}
                      className={`transition-colors ${
                        isChecked
                          ? 'bg-rose-50/35'
                          : isHighlighted
                            ? 'bg-sky-50/50'
                            : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <AppCheckbox
                          checked={isChecked}
                          onChange={() => toggleOne(item.id)}
                          ariaLabel={`勾选 ${item.styleCode}`}
                        />
                      </td>
                      <td className="py-3 px-3 max-w-md">
                        <div className="flex items-start gap-3.5">
                          <div
                            className="relative shrink-0 mt-0.5"
                            onMouseEnter={(e) => {
                              if (!thumb) return;
                              const rect = e.currentTarget.getBoundingClientRect();
                              const top = Math.min(
                                Math.max(16, rect.top - 40),
                                window.innerHeight - 280,
                              );
                              const left = Math.min(
                                rect.right + 12,
                                window.innerWidth - 248,
                              );
                              setHoverPreview({
                                src: fileUrl(thumb),
                                item,
                                top,
                                left,
                              });
                            }}
                            onMouseLeave={() => setHoverPreview(null)}
                          >
                            {thumb ? (
                              <>
                                <img
                                  src={fileUrl(thumb)}
                                  alt={item.name}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenDetail(item);
                                  }}
                                  className="w-16 h-16 rounded-xl object-contain border border-slate-200/90 bg-white p-0.5 cursor-pointer hover:ring-2 hover:ring-[#e02e24]/30 transition-all"
                                />
                                {item.mainImages.length > 1 && (
                                  <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 rounded-md bg-slate-900/85 text-white text-[11px] leading-none font-medium tabular-nums">
                                    {item.mainImages.length}图
                                  </span>
                                )}
                              </>
                            ) : (
                              <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-xs text-slate-500">
                                无主图
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-xs font-semibold shrink-0">
                                {item.styleCode}
                              </span>
                              <span className="text-xs font-medium text-slate-500 truncate">
                                {item.name}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenDetail(item);
                              }}
                              className="text-left text-[13px] font-medium text-slate-900 hover:text-[#e02e24] line-clamp-2 leading-snug"
                            >
                              {item.title}
                            </button>
                            {(report.errors.length > 0 ||
                              report.warnings.length > 0) && (
                              <PreflightChips report={report} />
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        <span className="line-clamp-2">
                          {tpl?.name || (
                            <span className="text-amber-700">未绑定模板</span>
                          )}
                        </span>
                      </td>
                      <td className="py-3 px-3 tabular-nums">
                        <div className="text-xs font-medium text-slate-800">
                          {activeVariantCount} 款 × {modelCount} 机型
                        </div>
                        <div className="text-xs text-slate-500">
                          共 {range.activeCount} SKU
                        </div>
                        <div className="text-xs text-[#d4261c] font-semibold mt-0.5">
                          {range.hasPrice
                            ? range.min === range.max
                              ? `¥${range.min}`
                              : `¥${range.min} ~ ¥${range.max}`
                            : '--'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs tabular-nums">
                        <div className="text-slate-700">
                          主{item.mainImages.length} / 款{item.variants.length} / 详
                          {item.detailImages.length}
                        </div>
                        <div className="mt-0.5">
                          {item.imageCheckSummary.errors > 0 ? (
                            <span className="text-rose-600 font-medium">
                              {item.imageCheckSummary.errors} 张异常
                            </span>
                          ) : item.imageCheckSummary.fixed > 0 ? (
                            <span className="text-sky-700">
                              已修图 {item.imageCheckSummary.fixed} 张
                            </span>
                          ) : (
                            <span className="text-emerald-700">全部合规</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700">
                        {shop?.name || (
                          <span className="text-slate-500">未指定</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <ProductStatusBadge
                          status={item.status}
                          unverified={unverified}
                        />
                        {item.lastError && (
                          <div
                            title={item.lastError}
                            className={`text-xs truncate max-w-[130px] mt-1 ${
                              unverified ? 'text-amber-700' : 'text-rose-600'
                            }`}
                          >
                            {item.lastError}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div
                          className="inline-flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenDetail(item)}
                            title="编辑标题 / SKU 价格 / 图片"
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={cloningId === item.id}
                            onClick={() => void handleCloneOne(item)}
                            title="克隆副本（方便跨店铺铺货）"
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 transition-colors"
                          >
                            <CopyPlus className="w-3.5 h-3.5" />
                          </button>
                          {item.status === 'draft_saved' ? (
                            item.pddDraftUrl ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void onOpenDraft(
                                    item.targetShopId,
                                    item.pddDraftUrl,
                                  )
                                }
                                title="在对应店铺浏览器中打开草稿箱"
                                className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap"
                              >
                                <ExternalLink className="w-3 h-3" />
                                打开草稿
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isRowPushing}
                                onClick={() => void handlePush([item.id])}
                                className="btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap"
                              >
                                再次推送
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy || isRowPushing}
                              onClick={() => void handlePush([item.id])}
                              title={
                                isBusy ? '当前正在队列处理中' : '推入拼多多草稿箱'
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 text-[#d4261c] border border-rose-200/90 text-xs font-semibold hover:bg-[#e02e24] hover:text-white disabled:opacity-45 disabled:hover:bg-rose-50 disabled:hover:text-[#d4261c] transition-colors whitespace-nowrap"
                            >
                              {isRowPushing && (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              )}
                              {item.status === 'running'
                                ? '填表中'
                                : item.status === 'queued'
                                  ? '排队中'
                                  : item.status === 'failed'
                                    ? '重试'
                                    : '推草稿箱'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteOne(item)}
                            title="从工作台移除"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Floating Contextual Batch Action Bar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100vw-2rem)] bg-slate-900/95 text-white backdrop-blur-md rounded-2xl px-4 py-2.5 shadow-[0_24px_60px_-10px_rgba(15,23,42,0.5)] ring-1 ring-white/15 flex flex-wrap items-center gap-2.5 animate-dock-up">
          <div className="flex items-center gap-2 pr-2 border-r border-white/15 text-xs tabular-nums">
            <span className="font-semibold">已选 {selectedIds.size} 项</span>
            {hiddenSelectedCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 text-[11px]">
                含 {hiddenSelectedCount} 项在其他筛选
              </span>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-slate-400 hover:text-white underline text-xs"
            >
              清空
            </button>
          </div>

          <div className="inline-flex items-center gap-1">
            <Store className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={batchShopId}
              disabled={batchBusy}
              onChange={(e) => {
                setBatchShopId(e.target.value);
                void handleBatchAssignShop(e.target.value);
              }}
              className="px-2 py-1.5 rounded-lg bg-white/10 border border-white/15 text-xs text-white focus:outline-none focus:bg-slate-800"
            >
              <option value="" className="text-slate-900">
                批量改店铺...
              </option>
              {shops.map((s) => (
                <option key={s.id} value={s.id} className="text-slate-900">
                  {s.name}
                </option>
              ))}
              <option value="__clear__" className="text-slate-900">
                清除店铺绑定
              </option>
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <select
              value={batchTemplateId}
              disabled={batchBusy}
              onChange={(e) => setBatchTemplateId(e.target.value)}
              className="px-2 py-1.5 rounded-lg bg-white/10 border border-white/15 text-xs text-white focus:outline-none focus:bg-slate-800 max-w-[165px]"
            >
              <option value="" className="text-slate-900">
                批量换模板...
              </option>
              {templates.map((t) => (
                <option key={t.id} value={t.id} className="text-slate-900">
                  {t.name}
                </option>
              ))}
            </select>
            {batchTemplateId && (
              <>
                <label className="inline-flex items-center gap-1 text-xs text-slate-300 cursor-pointer select-none">
                  <AppCheckbox
                    size="sm"
                    checked={preserveTitleOnBatch}
                    onChange={() => setPreserveTitleOnBatch((v) => !v)}
                  />
                  保留标题
                </label>
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => void handleBatchApplyTemplate()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-semibold hover:bg-slate-100 disabled:opacity-40"
                >
                  <Layers className="w-3.5 h-3.5" />
                  套用
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            disabled={batchBusy}
            onClick={() => void handleBatchDelete()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-rose-300 hover:bg-rose-500/20 hover:text-rose-200 text-xs font-medium transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            移除
          </button>

          <div className="flex items-center gap-1.5 pl-2 border-l border-white/15">
            <select
              value={selectedShopId}
              onChange={(e) => onSelectShopId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-xs text-white focus:outline-none focus:bg-slate-800 max-w-[165px]"
              title="批量推送的目标店铺"
            >
              {shops.map((s) => (
                <option key={s.id} value={s.id} className="text-slate-900">
                  → {s.name}
                  {pausedShopIds.includes(s.id) ? ' (已暂停)' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void handlePush()}
              disabled={pushingBatch}
              className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-45 tabular-nums whitespace-nowrap"
            >
              {pushingBatch ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Rocket className="w-3.5 h-3.5" />
              )}
              {pushingBatch ? '入队中...' : `推入草稿箱 (${selectedIds.size})`}
            </button>
          </div>
        </div>
      )}

      {/* Floating Fixed Thumbnail Hover Preview */}
      {hoverPreview && viewMode === 'table' && (
        <div
          style={{ top: hoverPreview.top, left: hoverPreview.left }}
          className="fixed z-40 hidden md:block w-56 p-2 bg-white rounded-2xl shadow-[0_20px_50px_-10px_rgba(15,23,42,0.28)] ring-1 ring-slate-900/10 pointer-events-none animate-pop-in"
        >
          <img
            src={hoverPreview.src}
            alt={hoverPreview.item.name}
            className="w-52 h-52 rounded-xl object-contain bg-slate-50 border border-slate-100"
          />
          <div className="mt-1.5 px-1 flex items-center justify-between text-xs text-slate-600">
            <span className="font-mono font-semibold">
              {hoverPreview.item.styleCode}
            </span>
            <span>
              {hoverPreview.item.imageCheckSummary.fixed > 0
                ? `已修图 ${hoverPreview.item.imageCheckSummary.fixed} 张`
                : '尺寸合规'}
            </span>
          </div>
        </div>
      )}

      {/* Focus Review Mode (locked item ID snapshot to prevent skipping items) */}
      {focusSnapshotIds && focusSnapshotIds.length > 0 && (
        <FocusReviewModal
          itemIds={focusSnapshotIds}
          allProducts={products}
          templates={templates}
          shops={shops}
          defaultShopId={selectedShopId}
          onClose={() => setFocusSnapshotIds(null)}
          onUpdated={() => {
            void onRefresh();
          }}
          onPushSingle={(item, shopId) =>
            onPushSingle(item, shopId, { closeDrawer: false })
          }
        />
      )}
    </div>
  );
}

function PreflightChips({ report }: { report: PreflightReport }) {
  const tags: Array<{ text: string; tone: 'error' | 'warn'; title: string }> = [];
  if (report.titleOver) {
    tags.push({ text: '标题超长', tone: 'error', title: '超出拼多多 60 等效字符上限' });
  }
  if (report.invertedPriceSkuIds.size > 0) {
    tags.push({
      text: '价格异常',
      tone: 'error',
      title: '存在拼单价 ≤ 0 或单买价 ≤ 拼单价',
    });
  }
  if (report.duplicateSkuCodes.length > 0) {
    tags.push({
      text: '编码重复',
      tone: 'warn',
      title: `重复编码如 ${report.duplicateSkuCodes[0]}`,
    });
  }
  if (report.bannedWords.length > 0) {
    tags.push({
      text: '极限词',
      tone: 'warn',
      title: `疑似极限词：${report.bannedWords.join('、')}`,
    });
  }
  if (report.lowPrices > 0) {
    tags.push({
      text: '低价预警',
      tone: 'warn',
      title: `有 ${report.lowPrices} 条 SKU 低于 ¥2`,
    });
  }
  if (tags.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {tags.slice(0, 3).map((t) => (
        <span
          key={t.text}
          title={t.title}
          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium ${
            t.tone === 'error'
              ? 'bg-rose-50 text-rose-700 border border-rose-200/80'
              : 'bg-amber-50 text-amber-800 border border-amber-200/80'
          }`}
        >
          <AlertTriangle className="w-2.5 h-2.5" />
          {t.text}
        </span>
      ))}
    </div>
  );
}

function StatTile({
  label,
  value,
  ratio,
  active,
  valueCls,
  barCls,
  ringCls,
  alert = false,
  onClick,
}: {
  label: string;
  value: number;
  ratio: number;
  active: boolean;
  valueCls: string;
  barCls: string;
  ringCls: string;
  alert?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left card-surface px-4 py-3 transition-all hover:-translate-y-0.5 ${
        active
          ? `ring-2 ${ringCls} bg-white`
          : alert
            ? 'ring-1 ring-rose-300 bg-rose-50/35 hover:ring-rose-400'
            : 'hover:ring-1 hover:ring-slate-900/12'
      }`}
    >
      <div className="flex items-center justify-between text-xs text-slate-600 font-medium">
        <span>{label}</span>
        {active && (
          <span className="w-1.5 h-1.5 rounded-full bg-slate-900" title="当前筛选" />
        )}
      </div>
      <div className={`text-2xl font-bold mt-1 tracking-tight tabular-nums ${valueCls}`}>
        {value}
      </div>
      <div className="h-[3px] w-full bg-slate-100 rounded-full mt-2 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barCls} ${
            active ? 'opacity-100' : 'opacity-45'
          }`}
          style={{ width: `${Math.min(100, Math.max(value > 0 ? 8 : 0, Math.round(ratio * 100)))}%` }}
        />
      </div>
    </button>
  );
}
