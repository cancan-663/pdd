import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Rocket,
  Search,
  Trash2,
  SlidersHorizontal,
  Layers,
  CheckSquare,
  Square,
  FolderPlus,
  Focus,
  X,
  CheckCheck,
} from 'lucide-react';
import type {
  CaseTemplate,
  ProductItem,
  ProductStatus,
  Shop,
} from '@shared/types';
import { api, fileUrl } from '../api/client';
import { ProductStatusBadge } from '../components/StatusBadge';
import { FocusReviewModal } from '../components/FocusReviewModal';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';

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
  onPushSingle: (item: ProductItem, shopId: string) => Promise<void>;
  onGoImport: () => void;
}

type FilterKey = 'all' | ProductStatus | 'in_progress' | 'attention';

const STATUS_FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'all', label: '全部链接' },
  { key: 'ready', label: '已就绪' },
  { key: 'draft_pending', label: '待整理' },
  { key: 'in_progress', label: '进行中' },
  { key: 'draft_saved', label: '已入草稿箱' },
  { key: 'attention', label: '异常 / 待验证' },
];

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
  onGoImport,
}: Props) {
  const toast = useToast();
  const confirm = useConfirm();
  const searchRef = useRef<HTMLInputElement>(null);

  const [statusFilter, setStatusFilter] = useState<FilterKey>('all');
  const [shopFilter, setShopFilter] = useState<string>('all');
  const [keyword, setKeyword] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchTemplateId, setBatchTemplateId] = useState('');
  const [pushing, setPushing] = useState(false);
  const [applyingTpl, setApplyingTpl] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [hoverPreview, setHoverPreview] = useState<{
    src: string;
    item: ProductItem;
    top: number;
    left: number;
  } | null>(null);
  const [focusModalOpen, setFocusModalOpen] = useState(false);

  const stats = useMemo(() => {
    return {
      total: products.length,
      ready: products.filter((p) => p.status === 'ready').length,
      inProgress: products.filter(
        (p) => p.status === 'queued' || p.status === 'running',
      ).length,
      saved: products.filter((p) => p.status === 'draft_saved').length,
      attention: products.filter(
        (p) => p.status === 'failed' || p.status === 'paused_auth',
      ).length,
    };
  }, [products]);

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (statusFilter === 'in_progress') {
        if (p.status !== 'queued' && p.status !== 'running') return false;
      } else if (statusFilter === 'attention') {
        if (p.status !== 'failed' && p.status !== 'paused_auth') return false;
      } else if (statusFilter !== 'all' && p.status !== statusFilter) {
        return false;
      }

      if (shopFilter !== 'all' && p.targetShopId !== shopFilter) {
        return false;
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
  }, [products, statusFilter, shopFilter, keyword]);

  const templateMap = useMemo(
    () => new Map(templates.map((t) => [t.id, t])),
    [templates],
  );
  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);

  // 键盘导航：`/` 聚焦搜索框，`↑/↓` 移动行，`Space` 勾选，`Enter` 打开详情
  useEffect(() => {
    if (!isActive || focusModalOpen) return;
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

      if (isEditing || filtered.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const curIdx = filtered.findIndex((p) => p.id === highlightedId);
        const nextIdx = curIdx < 0 ? 0 : Math.min(filtered.length - 1, curIdx + 1);
        setHighlightedId(filtered[nextIdx].id);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const curIdx = filtered.findIndex((p) => p.id === highlightedId);
        const nextIdx = curIdx <= 0 ? 0 : curIdx - 1;
        setHighlightedId(filtered[nextIdx].id);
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
  }, [isActive, focusModalOpen, filtered, highlightedId, onOpenDetail]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((p) => selectedIds.has(p.id));

  const toggleAll = () => {
    if (allFilteredSelected) {
      const next = new Set(selectedIds);
      filtered.forEach((p) => next.delete(p.id));
      setSelectedIds(next);
    } else {
      const next = new Set(selectedIds);
      filtered.forEach((p) => next.add(p.id));
      setSelectedIds(next);
    }
  };

  const selectAllReady = () => {
    const readyIds = filtered
      .filter((p) => p.status === 'ready')
      .map((p) => p.id);
    if (readyIds.length === 0) {
      toast.info('当前列表中没有「已就绪」商品');
      return;
    }
    setSelectedIds(new Set(readyIds));
    toast.success(`已快捷勾选 ${readyIds.length} 个已就绪商品`);
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePush = async (ids?: string[]) => {
    const rawIds = ids || Array.from(selectedIds);
    if (rawIds.length === 0) {
      toast.warning('请先勾选至少一个手机壳链接');
      return;
    }
    if (!selectedShopId) {
      toast.warning('请先选择要推送的目标拼多多店铺');
      return;
    }

    // 过滤已在排队或运行中的商品，防止重复提交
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

    // 跨店防串店确认：如果某些商品绑定了其他店铺
    const targetShop = shopMap.get(selectedShopId);
    const mismatched = runnable.filter(
      (p) => p.targetShopId && p.targetShopId !== selectedShopId,
    );
    if (mismatched.length > 0) {
      const ok = await confirm({
        title: '检测到跨店铺推送',
        description: `所选商品中有 ${mismatched.length} 款原绑定了其他店铺（如「${shopMap.get(mismatched[0].targetShopId!)?.name || '其他店'}」），确定要统一改推至「${targetShop?.name || selectedShopId}」草稿箱吗？`,
        confirmLabel: `统一推入「${targetShop?.name || '目标店'}」`,
        cancelLabel: '取消',
      });
      if (!ok) return;
    }

    if (pausedShopIds.includes(selectedShopId)) {
      toast.warning(
        `注意：「${targetShop?.name || '目标店'}」队列当前处于暂停状态，任务将先排队等待您点击恢复`,
      );
    }

    setPushing(true);
    try {
      await api.enqueueProducts({
        productIds: runnable.map((p) => p.id),
        shopId: selectedShopId,
        headless,
      });
      if (!ids) setSelectedIds(new Set());
      await onRefresh();
      toast.success(
        `已将 ${runnable.length} 款商品推入「${targetShop?.name || '目标店铺'}」草稿箱队列`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setPushing(false);
    }
  };

  const handleBatchApplyTemplate = async () => {
    if (!batchTemplateId || selectedIds.size === 0) return;
    const tpl = templateMap.get(batchTemplateId);
    const ok = await confirm({
      title: '批量更换模板确认',
      description: `将为已勾选的 ${selectedIds.size} 个商品套用模板「${tpl?.name || ''}」，其标题和双规格 SKU 定价将按新模板重新计算，确定继续？`,
      confirmLabel: '确认重算',
      cancelLabel: '取消',
    });
    if (!ok) return;

    setApplyingTpl(true);
    try {
      for (const id of selectedIds) {
        await api.applyTemplate(id, {
          templateId: batchTemplateId,
          preserveCustomTitle: false,
        });
      }
      await onRefresh();
      toast.success(`已为 ${selectedIds.size} 个商品套用模板并重算 SKU`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setApplyingTpl(false);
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
      title: `批量移除 ${count} 个商品？`,
      description:
        '移除后将清空这些商品在看板中的 SKU 配置与自动合规缓存图，不会删除本地磁盘原图文件。',
      confirmLabel: `确认移除 ${count} 项`,
      cancelLabel: '取消',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api.batchDeleteProducts(Array.from(selectedIds));
      setSelectedIds(new Set());
      await onRefresh();
      toast.success(`已批量移除 ${count} 个商品`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const focusReviewItems = useMemo(() => {
    if (selectedIds.size > 0) {
      return filtered.filter((p) => selectedIds.has(p.id));
    }
    return filtered;
  }, [filtered, selectedIds]);

  return (
    <div className="space-y-5">
      {/* Interactive KPI Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <StatCard
          label="链接总数"
          value={stats.total}
          active={statusFilter === 'all'}
          accent="text-slate-900"
          ring="ring-slate-900/20"
          onClick={() => setStatusFilter('all')}
        />
        <StatCard
          label="已就绪待推"
          value={stats.ready}
          active={statusFilter === 'ready'}
          accent="text-sky-600"
          ring="ring-sky-500/35"
          onClick={() => setStatusFilter('ready')}
        />
        <StatCard
          label="排队 / 填表中"
          value={stats.inProgress}
          active={statusFilter === 'in_progress'}
          accent="text-indigo-600"
          ring="ring-indigo-500/35"
          onClick={() => setStatusFilter('in_progress')}
        />
        <StatCard
          label="已入草稿箱"
          value={stats.saved}
          active={statusFilter === 'draft_saved'}
          accent="text-emerald-600"
          ring="ring-emerald-500/35"
          onClick={() => setStatusFilter('draft_saved')}
        />
        <StatCard
          label="失败 / 待验证"
          value={stats.attention}
          active={statusFilter === 'attention'}
          accent={stats.attention > 0 ? 'text-rose-600' : 'text-slate-400'}
          ring="ring-rose-500/35"
          alertBorder={stats.attention > 0}
          onClick={() => setStatusFilter('attention')}
        />
      </div>

      {/* Action Bar */}
      <div className="card-surface p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Status Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTERS.map((tab) => {
              const count =
                tab.key === 'all'
                  ? stats.total
                  : tab.key === 'ready'
                    ? stats.ready
                    : tab.key === 'in_progress'
                      ? stats.inProgress
                      : tab.key === 'draft_saved'
                        ? stats.saved
                        : tab.key === 'attention'
                          ? stats.attention
                          : products.filter((p) => p.status === tab.key).length;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all tabular-nums ${
                    statusFilter === tab.key
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {tab.label}
                  {count > 0 && (
                    <span
                      className={`ml-1.5 text-[11px] ${
                        statusFilter === tab.key
                          ? 'text-slate-300'
                          : 'text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={shopFilter}
              onChange={(e) => setShopFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            >
              <option value="all">全部店铺</option>
              {shops.map((s) => (
                <option key={s.id} value={s.id}>
                  仅看：{s.name}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchRef}
                type="text"
                placeholder="搜索款号 / 标题 (按 / 聚焦)..."
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                className="pl-8 pr-7 py-1.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs w-60 focus:outline-none focus:bg-white focus:ring-2 focus:ring-slate-900/15"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700"
                  title="清空搜索"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 tabular-nums">
              已选 <strong className="text-slate-900">{selectedIds.size}</strong> 项
            </span>
            {stats.ready > 0 && (
              <button
                type="button"
                onClick={selectAllReady}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-50 text-sky-700 hover:bg-sky-100 text-[11px] font-medium transition-colors"
              >
                <CheckCheck className="w-3 h-3" />
                勾选已就绪
              </button>
            )}

            <select
              value={selectedShopId}
              onChange={(e) => onSelectShopId(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs bg-white font-medium text-slate-800"
            >
              {shops.map((s) => (
                <option key={s.id} value={s.id}>
                  推送店铺：{s.name}
                  {pausedShopIds.includes(s.id) ? ' (已暂停)' : ''}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1">
              <select
                value={batchTemplateId}
                onChange={(e) => setBatchTemplateId(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs bg-white text-slate-700"
              >
                <option value="">批量更换模板...</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleBatchApplyTemplate()}
                disabled={!batchTemplateId || selectedIds.size === 0 || applyingTpl}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Layers className="w-3.5 h-3.5" />
                {applyingTpl ? '重算中' : '套用'}
              </button>
            </div>

            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => void handleBatchDelete()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-rose-200 text-rose-600 text-xs font-medium hover:bg-rose-50 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                移除所选
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFocusModalOpen(true)}
              disabled={focusReviewItems.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40 transition-colors"
              title="全屏键盘流逐款精修主图与价格"
            >
              <Focus className="w-4 h-4 text-indigo-600" />
              专注过款 ({focusReviewItems.length})
            </button>

            <button
              type="button"
              onClick={onGoImport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 transition-colors"
            >
              <FolderPlus className="w-4 h-4" />
              导入素材
            </button>

            <button
              type="button"
              onClick={() => void handlePush()}
              disabled={selectedIds.size === 0 || pushing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#e02e24] text-white text-xs font-semibold shadow-sm hover:bg-[#c8231a] disabled:opacity-40 transition-colors tabular-nums"
            >
              <Rocket className="w-4 h-4" />
              {pushing ? '入队中...' : `推入草稿箱 (${selectedIds.size})`}
            </button>
          </div>
        </div>
      </div>

      {/* Product Table */}
      <div className="card-surface overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <div className="text-slate-400 text-sm">
              暂无符合条件的手机壳待上架链接
            </div>
            <div className="flex items-center justify-center gap-2">
              {statusFilter !== 'all' || shopFilter !== 'all' || keyword ? (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setShopFilter('all');
                    setKeyword('');
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  清除全部筛选条件
                </button>
              ) : null}
              <button
                type="button"
                onClick={onGoImport}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
              >
                <FolderPlus className="w-4 h-4" />
                前往素材导入中心（支持一键生成示例素材）
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500">
                <tr>
                  <th className="py-3 px-4 w-10">
                    <button
                      type="button"
                      onClick={toggleAll}
                      className="text-slate-500 hover:text-slate-900"
                      title="全选 / 取消全选当前列表"
                    >
                      {allFilteredSelected ? (
                        <CheckSquare className="w-4 h-4 text-[#e02e24]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-3">商品主图与标题</th>
                  <th className="py-3 px-3">套用模板</th>
                  <th className="py-3 px-3">双规格 SKU / 区间价</th>
                  <th className="py-3 px-3">素材与合规</th>
                  <th className="py-3 px-3">目标店铺</th>
                  <th className="py-3 px-3">状态</th>
                  <th className="py-3 px-4 text-right">操作</th>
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
                  const activeSkus = item.skus.filter((s) => s.enabled);
                  const prices = activeSkus.map((s) => s.groupPrice);
                  const minPrice = prices.length ? Math.min(...prices) : 0;
                  const maxPrice = prices.length ? Math.max(...prices) : 0;
                  const shop = item.targetShopId
                    ? shopMap.get(item.targetShopId)
                    : undefined;
                  const isBusy =
                    item.status === 'queued' || item.status === 'running';
                  const isHighlighted = highlightedId === item.id;

                  return (
                    <tr
                      key={item.id}
                      onClick={() => setHighlightedId(item.id)}
                      className={`transition-colors ${
                        isHighlighted
                          ? 'bg-sky-50/45'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleOne(item.id);
                          }}
                          className="text-slate-400 hover:text-slate-900"
                        >
                          {selectedIds.has(item.id) ? (
                            <CheckSquare className="w-4 h-4 text-[#e02e24]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-3 max-w-md">
                        <div className="flex items-center gap-3.5">
                          <div
                            className="relative shrink-0"
                            onMouseEnter={(e) => {
                              if (!thumb) return;
                              const rect = e.currentTarget.getBoundingClientRect();
                              const top = Math.min(
                                Math.max(16, rect.top - 40),
                                window.innerHeight - 280,
                              );
                              setHoverPreview({
                                src: fileUrl(thumb),
                                item,
                                top,
                                left: rect.right + 12,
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
                                  className="w-16 h-16 rounded-xl object-cover border border-slate-200/90 bg-white cursor-pointer hover:ring-2 hover:ring-[#e02e24]/30 transition-all"
                                />
                                {item.mainImages.length > 1 && (
                                  <span className="absolute -bottom-1 -right-1 px-1.5 py-0.2 rounded-md bg-slate-900/80 text-white text-[10px] font-medium tabular-nums">
                                    {item.mainImages.length}图
                                  </span>
                                )}
                              </>
                            ) : (
                              <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-[11px] text-slate-400">
                                无主图
                              </div>
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 mb-0.5">
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px] font-semibold">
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
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 max-w-[160px]">
                        <span className="line-clamp-2">
                          {tpl?.name || '未绑定模板'}
                        </span>
                      </td>
                      <td className="py-3 px-3 tabular-nums">
                        <div className="text-xs font-medium text-slate-800">
                          {item.variants.length} 款 × {activeSkus.length} SKU
                        </div>
                        <div className="text-xs text-[#e02e24] font-semibold mt-0.5">
                          {prices.length
                            ? minPrice === maxPrice
                              ? `¥${minPrice}`
                              : `¥${minPrice} ~ ¥${maxPrice}`
                            : '--'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs tabular-nums">
                        <div className="text-slate-700">
                          主{item.mainImages.length} / 款{item.variants.length} / 详
                          {item.detailImages.length}
                        </div>
                        <div className="text-[11px] mt-0.5">
                          {item.imageCheckSummary.errors > 0 ? (
                            <span className="text-rose-600 font-medium">
                              {item.imageCheckSummary.errors} 张异常
                            </span>
                          ) : item.imageCheckSummary.fixed > 0 ? (
                            <span className="text-sky-600">
                              自动修图 {item.imageCheckSummary.fixed} 张
                            </span>
                          ) : (
                            <span className="text-emerald-600">全部合规</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        {shop?.name || (
                          <span className="text-slate-400">按工具栏所选</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <ProductStatusBadge status={item.status} />
                        {item.lastError && (
                          <div
                            title={item.lastError}
                            className="text-[11px] text-rose-600 truncate max-w-[140px] mt-1"
                          >
                            {item.lastError}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div
                          className="inline-flex items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenDetail(item)}
                            title="编辑标题 / SKU 价格 / 预览图片"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || pushing}
                            onClick={() => void handlePush([item.id])}
                            title={
                              isBusy ? '当前正在队列处理中' : '推入拼多多草稿箱'
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-[#e02e24] border border-rose-200/80 text-xs font-medium hover:bg-[#e02e24] hover:text-white disabled:opacity-45 disabled:hover:bg-rose-50 disabled:hover:text-[#e02e24] transition-colors whitespace-nowrap"
                          >
                            {item.status === 'running'
                              ? '填表中'
                              : item.status === 'queued'
                                ? '排队中'
                                : '推草稿箱'}
                          </button>
                          <span className="w-px h-4 bg-slate-200 mx-0.5" />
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
        )}
      </div>

      {/* Floating Fixed Thumbnail Hover Preview (unclipped by overflow-x-auto) */}
      {hoverPreview && (
        <div
          style={{ top: hoverPreview.top, left: hoverPreview.left }}
          className="fixed z-40 hidden md:block w-56 p-2 bg-white rounded-2xl shadow-[0_20px_50px_-10px_rgba(15,23,42,0.28)] ring-1 ring-slate-900/10 pointer-events-none animate-pop-in"
        >
          <img
            src={hoverPreview.src}
            alt={hoverPreview.item.name}
            className="w-52 h-52 rounded-xl object-contain bg-slate-50 border border-slate-100"
          />
          <div className="mt-1.5 px-1 flex items-center justify-between text-[11px] text-slate-600">
            <span className="font-mono font-semibold">
              {hoverPreview.item.styleCode}
            </span>
            <span>
              {hoverPreview.item.imageCheckSummary.fixed > 0
                ? `已自动补白边 ${hoverPreview.item.imageCheckSummary.fixed} 张`
                : '尺寸合规'}
            </span>
          </div>
        </div>
      )}

      {/* Focus Review Mode */}
      {focusModalOpen && focusReviewItems.length > 0 && (
        <FocusReviewModal
          items={focusReviewItems}
          initialIndex={0}
          templates={templates}
          shops={shops}
          defaultShopId={selectedShopId}
          onClose={() => setFocusModalOpen(false)}
          onUpdated={() => {
            void onRefresh();
          }}
          onPushSingle={onPushSingle}
        />
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  accent,
  active,
  ring,
  alertBorder = false,
  onClick,
}: {
  label: string;
  value: number;
  accent: string;
  active: boolean;
  ring: string;
  alertBorder?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left card-surface px-4 py-3.5 transition-all hover:-translate-y-0.5 ${
        active
          ? `ring-2 ${ring} bg-white`
          : alertBorder
            ? 'ring-1 ring-rose-300 bg-rose-50/30'
            : 'hover:ring-slate-900/10'
      }`}
    >
      <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
        <span>{label}</span>
        {active && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
            筛选中
          </span>
        )}
      </div>
      <div className={`text-2xl font-bold mt-1 tracking-tight tabular-nums ${accent}`}>
        {value}
      </div>
    </button>
  );
}
