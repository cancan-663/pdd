import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  Search,
  Trash2,
  FolderPlus,
  Focus,
  X,
  CheckCheck,
  LayoutGrid,
  List,
  CopyPlus,
  ExternalLink,
  Download,
  Loader2,
  MoreHorizontal,
  ChevronDown,
  Image as ImageIcon,
  CheckCircle2,
  Play,
  SlidersHorizontal,
  Compass,
} from 'lucide-react';
import type {
  AttributeTemplate,
  CaseTemplate,
  ColorTemplate,
  DeviceModel,
  PriceTemplate,
  ProductItem,
  ProductStatus,
  QueueTask,
  Shop,
} from '@shared/types';
import { explainBaseGroupPrice } from '@shared/priceExplain';
import { api, fileUrl, IS_DEMO_MODE } from '../api/client';
import { ProductStatusBadge } from '../components/StatusBadge';
import { FocusReviewModal } from '../components/FocusReviewModal';
import { AppCheckbox } from '../components/AppCheckbox';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { checkProductPreflight, type PreflightReport } from '../utils/preflight';

export type WorkbenchFilterKey =
  | 'all'
  | 'draft_pending'
  | 'paused_review'
  | 'ready'
  | 'in_progress'
  | 'pending_verify'
  | 'draft_saved'
  | 'failed'
  | 'attention';

interface Props {
  isActive: boolean;
  products: ProductItem[];
  templates: CaseTemplate[];
  attributeTemplates: AttributeTemplate[];
  colorTemplates: ColorTemplate[];
  priceTemplates: PriceTemplate[];
  models: DeviceModel[];
  shops: Shop[];
  tasks: QueueTask[];
  pausedShopIds: string[];
  selectedShopId: string;
  onSelectShopId: (id: string) => void;
  headless: boolean;
  isMockMode?: boolean;
  showOnboardingBar?: boolean;
  onDismissOnboardingBar?: () => void;
  onOpenGuide?: () => void;
  externalFilterOverride?: { filter: WorkbenchFilterKey; seq: number } | null;
  onRefresh: () => Promise<void>;
  onOpenDetail: (item: ProductItem) => void;
  onPushSingle: (
    item: ProductItem,
    shopId: string,
    options?: { closeDrawer?: boolean },
  ) => Promise<void>;
  onOpenDraft: (shopId?: string | null, url?: string | null) => Promise<void>;
  onGoImport: () => void;
  onJumpToLogs: () => void;
}

type SortKey = 'updated' | 'styleCode' | 'price_asc' | 'price_desc' | 'sku_desc';

type BatchActionKind =
  | 'shop'
  | 'template'
  | 'price_delta'
  | 'attr_tpl'
  | 'color_tpl'
  | 'price_tpl';

function isItemPendingVerify(item: ProductItem): boolean {
  return (
    item.status === 'pending_verify' ||
    (item.status === 'draft_saved' && Boolean(item.lastError))
  );
}

function getEffectiveStatus(item: ProductItem): ProductStatus {
  return isItemPendingVerify(item) ? 'pending_verify' : item.status;
}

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
  attributeTemplates,
  colorTemplates,
  priceTemplates,
  models,
  shops,
  tasks,
  pausedShopIds,
  selectedShopId,
  onSelectShopId,
  headless,
  isMockMode = true,
  showOnboardingBar = false,
  onDismissOnboardingBar,
  onOpenGuide,
  externalFilterOverride,
  onRefresh,
  onOpenDetail,
  onPushSingle,
  onOpenDraft,
  onGoImport,
  onJumpToLogs,
}: Props) {
  const toast = useToast();
  const confirm = useConfirm();
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());

  const [statusFilter, setStatusFilter] = useState<WorkbenchFilterKey>('all');
  const [shopFilter, setShopFilter] = useState<string>('all');
  const [keyword, setKeyword] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('updated');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [batchEditorOpen, setBatchEditorOpen] = useState(false);
  const [batchKind, setBatchKind] = useState<BatchActionKind>('shop');
  const [batchShopValue, setBatchShopValue] = useState('');
  const [batchTemplateValue, setBatchTemplateValue] = useState('');
  const [batchSubTplValue, setBatchSubTplValue] = useState('');
  const [batchPriceDelta, setBatchPriceDelta] = useState('');
  const [batchPreserveTitle, setBatchPreserveTitle] = useState(true);
  const [pushShopMode, setPushShopMode] = useState<'per_product' | string>('per_product');

  const [pushingBatch, setPushingBatch] = useState(false);
  const [pushingRowId, setPushingRowId] = useState<string | null>(null);
  const [cloningId, setCloningId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [previewShot, setPreviewShot] = useState<string | null>(null);

  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [hoverPreview, setHoverPreview] = useState<{
    src: string;
    item: ProductItem;
    top: number;
    left: number;
  } | null>(null);
  const [focusSnapshotIds, setFocusSnapshotIds] = useState<string[] | null>(null);
  const [hasReviewedOnce, setHasReviewedOnce] = useState(() => {
    try {
      return localStorage.getItem('pdd_lister_reviewed_once_v1') === '1';
    } catch {
      return false;
    }
  });

  const markReviewedOnce = () => {
    if (hasReviewedOnce) return;
    setHasReviewedOnce(true);
    try {
      localStorage.setItem('pdd_lister_reviewed_once_v1', '1');
    } catch {
      // ignore
    }
  };

  // 响应外部结果单点击「查看待处理商品」
  useEffect(() => {
    if (!externalFilterOverride) return;
    setStatusFilter(externalFilterOverride.filter);
    setShopFilter('all');
    setKeyword('');
  }, [externalFilterOverride]);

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

  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const stats = useMemo(() => {
    let pending = 0;
    let review = 0;
    let ready = 0;
    let inProgress = 0;
    let verify = 0;
    let saved = 0;
    let failed = 0;
    for (const p of products) {
      const st = getEffectiveStatus(p);
      if (st === 'draft_pending') pending++;
      else if (st === 'paused_review') review++;
      else if (st === 'ready') ready++;
      else if (st === 'queued' || st === 'running') inProgress++;
      else if (st === 'pending_verify') verify++;
      else if (st === 'draft_saved') saved++;
      else if (st === 'failed' || st === 'paused_auth') failed++;
    }
    return {
      total: products.length,
      pending,
      review,
      ready,
      inProgress,
      verify,
      saved,
      failed,
      attention: review + verify + failed,
    };
  }, [products]);

  const filtered = useMemo(() => {
    const list = products.filter((p) => {
      const st = getEffectiveStatus(p);
      if (statusFilter === 'in_progress') {
        if (st !== 'queued' && st !== 'running') return false;
      } else if (statusFilter === 'failed') {
        if (st !== 'failed' && st !== 'paused_auth') return false;
      } else if (statusFilter === 'attention') {
        if (
          st !== 'failed' &&
          st !== 'paused_auth' &&
          st !== 'paused_review' &&
          st !== 'pending_verify'
        ) {
          return false;
        }
      } else if (statusFilter !== 'all' && st !== statusFilter) {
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
  const priceTemplateMap = useMemo(
    () => new Map(priceTemplates.map((p) => [p.id, p])),
    [priceTemplates],
  );
  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);

  // 键盘导航：/ 聚焦，Esc 清空，↑/↓ 选行，Space 勾选，Enter 打开详情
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
        if (previewShot) {
          setPreviewShot(null);
          return;
        }
        if (batchEditorOpen) {
          setBatchEditorOpen(false);
          return;
        }
        if (moreMenuOpen) {
          setMoreMenuOpen(false);
          return;
        }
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
  }, [
    isActive,
    focusSnapshotIds,
    filtered,
    highlightedId,
    keyword,
    onOpenDetail,
    previewShot,
    batchEditorOpen,
    moreMenuOpen,
  ]);

  const selectedProducts = useMemo(
    () => products.filter((p) => selectedIds.has(p.id)),
    [products, selectedIds],
  );
  const filteredSelectedCount = filtered.filter((p) => selectedIds.has(p.id)).length;
  const allFilteredSelected =
    filtered.length > 0 && filteredSelectedCount === filtered.length;
  const someFilteredSelected =
    filteredSelectedCount > 0 && !allFilteredSelected;
  const hiddenSelectedCount = selectedIds.size - filteredSelectedCount;
  const filteredReadyIds = useMemo(
    () => filtered.filter((p) => getEffectiveStatus(p) === 'ready').map((p) => p.id),
    [filtered],
  );

  // 分析已选商品的店铺分布（默认按各自店铺分组提交，严格防串店）
  const selectedShopGroups = useMemo(() => {
    const fallbackId = selectedShopId || shops[0]?.id || '';
    const map = new Map<string, ProductItem[]>();
    for (const p of selectedProducts) {
      const sid = p.targetShopId || fallbackId;
      if (!sid) continue;
      const list = map.get(sid) || [];
      list.push(p);
      map.set(sid, list);
    }
    return Array.from(map.entries()).map(([shopId, items]) => ({
      shopId,
      shopName: shopMap.get(shopId)?.name || '默认店铺',
      items,
    }));
  }, [selectedProducts, selectedShopId, shops, shopMap]);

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
    toast.success(`已勾选当前列表 ${filteredReadyIds.length} 款可提交商品`);
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // 支持撤销的辅助封装
  const showUndoToast = (message: string, snapshot: ProductItem[]) => {
    toast.success(message, {
      actionLabel: '撤销',
      durationMs: 7000,
      onAction: async () => {
        await api.batchRestoreProducts(snapshot);
        await onRefresh();
        toast.info(`已撤销，恢复了 ${snapshot.length} 款商品的原有数据`);
      },
    });
  };

  const handlePush = async (ids?: string[], shopOverride?: string) => {
    const rawIds = ids || Array.from(selectedIds);
    const isSingle = Boolean(ids && ids.length === 1);
    if (rawIds.length === 0) {
      toast.warning('请先勾选至少一款商品');
      return;
    }

    const targetProducts = rawIds
      .map((id) => products.find((p) => p.id === id))
      .filter((p): p is ProductItem => Boolean(p));

    const runnable = targetProducts.filter(
      (p) => p.status !== 'queued' && p.status !== 'running',
    );
    if (runnable.length === 0) {
      toast.info('所选商品均已在处理队列中，无需重复提交');
      return;
    }

    // 上架前体检
    const badItems = runnable.filter(
      (p) => (preflightMap.get(p.id)?.errors.length || 0) > 0,
    );
    if (badItems.length > 0) {
      const sample = badItems[0];
      const reasons = preflightMap.get(sample.id)!.errors.slice(0, 2).join('；');
      const ok = await confirm({
        title: `有 ${badItems.length} 款商品尚未通过提交前检查`,
        description: `例如「${sample.styleCode} ${sample.name}」：${reasons}。\n拼多多草稿箱可能因此保存失败，仍要继续提交吗？`,
        confirmLabel: '仍要提交',
        cancelLabel: '先去完善',
      });
      if (!ok) return;
    }

    const fallbackShopId = selectedShopId || shops[0]?.id || '';

    // 批量模式：若选择“按各自店铺提交”，严格分组入队防串店
    if (!isSingle && !shopOverride && pushShopMode === 'per_product') {
      const groupMap = new Map<string, string[]>();
      for (const p of runnable) {
        const sid = p.targetShopId || fallbackShopId;
        if (!sid) continue;
        const arr = groupMap.get(sid) || [];
        arr.push(p.id);
        groupMap.set(sid, arr);
      }
      const groups = Array.from(groupMap.entries()).map(([shopId, productIds]) => ({
        shopId,
        productIds,
      }));
      if (groups.length === 0) {
        toast.warning('请先设置目标店铺');
        return;
      }
      setPushingBatch(true);
      try {
        await api.enqueueMultiShop({ groups, headless });
        setSelectedIds(new Set());
        await onRefresh();
        const summary = groups
          .map((g) => `${shopMap.get(g.shopId)?.name || '店铺'} ${g.productIds.length} 款`)
          .join('，');
        toast.success(`已按绑定店铺加入草稿队列：${summary}`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err));
      } finally {
        setPushingBatch(false);
      }
      return;
    }

    const effectiveShopId =
      shopOverride ||
      (isSingle
        ? runnable[0].targetShopId || fallbackShopId
        : pushShopMode !== 'per_product'
          ? pushShopMode
          : fallbackShopId);

    if (!effectiveShopId) {
      toast.warning('请先选择目标店铺');
      return;
    }

    const targetShop = shopMap.get(effectiveShopId);
    const mismatched = runnable.filter(
      (p) => p.targetShopId && p.targetShopId !== effectiveShopId,
    );
    if (mismatched.length > 0) {
      const ok = await confirm({
        title: '确认跨店铺提交？',
        description: `所选商品中有 ${mismatched.length} 款原本绑定了其他店铺（如「${shopMap.get(mismatched[0].targetShopId!)?.name || '其他店'}」）。\n确定统一提交到「${targetShop?.name || effectiveShopId}」草稿箱吗？`,
        confirmLabel: `提交到「${targetShop?.name || '目标店'}」`,
        cancelLabel: '取消',
      });
      if (!ok) return;
    }

    if (pausedShopIds.includes(effectiveShopId)) {
      toast.warning(`「${targetShop?.name || '目标店'}」队列已暂停，任务将先排队等待恢复`);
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
        `已将 ${runnable.length} 款商品加入「${targetShop?.name || '目标店铺'}」草稿队列`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setPushingRowId(null);
      setPushingBatch(false);
    }
  };

  // 统一批量修改：计算影响预览（涉及款数、隐藏勾选项、SKU 数、价格变化范围）再点击「确认应用」
  const batchPreview = useMemo(() => {
    const count = selectedProducts.length;
    const totalSkus = selectedProducts.reduce(
      (sum, p) => sum + p.skus.filter((s) => s.enabled).length,
      0,
    );
    let ready = false;
    let headline = '';
    let detail = '';

    if (batchKind === 'shop') {
      ready = Boolean(batchShopValue);
      const label =
        batchShopValue === '__clear__'
          ? '未指定店铺'
          : shopMap.get(batchShopValue)?.name || '';
      headline = ready ? `即将为 ${count} 款商品更换目标店铺为「${label}」` : '请选择目标店铺';
      detail = `涉及 ${totalSkus} 条启用规格${hiddenSelectedCount > 0 ? `（含 ${hiddenSelectedCount} 款在其他筛选中）` : ''}`;
    } else if (batchKind === 'template') {
      ready = Boolean(batchTemplateValue);
      const tpl = templateMap.get(batchTemplateValue);
      headline = ready
        ? `即将为 ${count} 款商品套用商品模板「${tpl?.name || ''}」`
        : '请选择商品模板';
      detail = `将重算规格与价格（${batchPreserveTitle ? '保留现有标题' : '按模板重写标题'}）· 涉及 ${totalSkus} 条 SKU`;
    } else if (batchKind === 'price_delta') {
      const delta = Number(batchPriceDelta);
      ready = batchPriceDelta.trim() !== '' && Number.isFinite(delta) && delta !== 0;
      headline = ready
        ? `即将为 ${count} 款商品批量${delta > 0 ? '涨价' : '降价'} ${delta > 0 ? '+' : '-'}¥${Math.abs(delta).toFixed(2)}`
        : '请输入涨/降价金额（例如 +2 或 -1.5）';
      detail = `涉及 ${totalSkus} 条启用 SKU，单买价同步保持原差价`;
    } else if (batchKind === 'attr_tpl') {
      ready = Boolean(batchSubTplValue);
      const tpl = attributeTemplates.find((a) => a.id === batchSubTplValue);
      headline = ready ? `即将为 ${count} 款商品套用属性模板「${tpl?.name || ''}」` : '请选择属性模板';
      detail = `仅更新商品属性设置，不改动标题与价格`;
    } else if (batchKind === 'color_tpl') {
      ready = Boolean(batchSubTplValue);
      const tpl = colorTemplates.find((c) => c.id === batchSubTplValue);
      headline = ready ? `即将为 ${count} 款商品套用颜色模板「${tpl?.name || ''}」` : '请选择颜色模板';
      detail = `将按颜色模板匹配并重新生成款式与 SKU（保留现有标题）`;
    } else if (batchKind === 'price_tpl') {
      ready = Boolean(batchSubTplValue);
      const tpl = priceTemplates.find((p) => p.id === batchSubTplValue);
      let minDiff = Infinity;
      let maxDiff = -Infinity;
      if (tpl) {
        for (const p of selectedProducts) {
          const oldMin = getProductPriceRange(p).min;
          const nextBase = explainBaseGroupPrice({
            template: p.templateId ? templateMap.get(p.templateId) : null,
            priceTemplate: tpl,
            costPrice: p.costPrice,
          }).basePrice;
          if (oldMin > 0) {
            const diff = Math.round((nextBase - oldMin) * 100) / 100;
            minDiff = Math.min(minDiff, diff);
            maxDiff = Math.max(maxDiff, diff);
          }
        }
      }
      const rangeStr =
        Number.isFinite(minDiff) && Number.isFinite(maxDiff)
          ? `，基准价变化约 ${minDiff >= 0 ? '+' : '-'}¥${Math.abs(minDiff).toFixed(2)} 至 ${maxDiff >= 0 ? '+' : '-'}¥${Math.abs(maxDiff).toFixed(2)}`
          : '';
      headline = ready
        ? `即将为 ${count} 款商品重新计算价格（${tpl?.name || ''}）`
        : '请选择价格模板';
      detail = `涉及 ${totalSkus} 条 SKU${rangeStr}`;
    }

    return { count, totalSkus, ready, headline, detail };
  }, [
    selectedProducts,
    batchKind,
    batchShopValue,
    batchTemplateValue,
    batchSubTplValue,
    batchPriceDelta,
    batchPreserveTitle,
    hiddenSelectedCount,
    shopMap,
    templateMap,
    attributeTemplates,
    colorTemplates,
    priceTemplates,
  ]);

  const handleConfirmBatchModify = async () => {
    if (!batchPreview.ready || selectedIds.size === 0) return;
    const snapshot = structuredClone(selectedProducts);
    setBatchBusy(true);
    try {
      const payload: Parameters<typeof api.batchUpdateProducts>[0] = {
        ids: Array.from(selectedIds),
        preserveCustomTitle: true,
      };
      if (batchKind === 'shop') {
        payload.targetShopId = batchShopValue === '__clear__' ? null : batchShopValue;
      } else if (batchKind === 'template') {
        payload.templateId = batchTemplateValue;
        payload.preserveCustomTitle = batchPreserveTitle;
      } else if (batchKind === 'price_delta') {
        payload.priceDelta = Number(batchPriceDelta);
      } else if (batchKind === 'attr_tpl') {
        payload.attributeTemplateId = batchSubTplValue;
      } else if (batchKind === 'color_tpl') {
        payload.colorTemplateId = batchSubTplValue;
      } else if (batchKind === 'price_tpl') {
        payload.priceTemplateId = batchSubTplValue;
      }

      const res = await api.batchUpdateProducts(payload);
      await onRefresh();
      setBatchEditorOpen(false);
      setBatchShopValue('');
      setBatchTemplateValue('');
      setBatchSubTplValue('');
      setBatchPriceDelta('');

      const actionDesc =
        batchKind === 'shop'
          ? '目标店铺'
          : batchKind === 'price_delta' || batchKind === 'price_tpl'
            ? '价格'
            : '模板设置';
      showUndoToast(`已更新 ${res.updatedCount} 款商品的${actionDesc}`, snapshot);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleApproveReview = async (item: ProductItem) => {
    setApprovingId(item.id);
    try {
      await api.approveReviewProduct(item.id);
      await onRefresh();
      toast.success(`已确认复核并单独放行「${item.styleCode}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setApprovingId(null);
    }
  };

  const handleConfirmVerified = async (item: ProductItem) => {
    setApprovingId(item.id);
    try {
      await api.confirmVerifiedProduct(item.id);
      await onRefresh();
      toast.success(`已将「${item.styleCode}」标记为已存草稿`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setApprovingId(null);
    }
  };

  const handleCloneOne = async (item: ProductItem) => {
    setCloningId(item.id);
    try {
      const cloned = await api.cloneProduct(item.id);
      await onRefresh();
      toast.success(`已复制副本「${cloned.styleCode}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCloningId(null);
    }
  };

  const handleDeleteOne = async (item: ProductItem) => {
    const ok = await confirm({
      title: `移除「${item.styleCode} ${item.name}」？`,
      description: '移除后将从工作台删除该记录（不会删除您电脑里的本地原图）。',
      confirmLabel: '确认移除',
      cancelLabel: '保留',
      tone: 'danger',
    });
    if (!ok) return;
    const snapshot = [structuredClone(item)];
    try {
      await api.deleteProduct(item.id);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      await onRefresh();
      showUndoToast(`已移除「${item.styleCode}」`, snapshot);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBatchDelete = async () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    const ok = await confirm({
      title: `批量移除 ${count} 款商品？`,
      description: '将从工作台移除所选商品（不会删除电脑本地原图文件，移除后可立即撤销）。',
      confirmLabel: `确认移除 ${count} 款`,
      cancelLabel: '取消',
      tone: 'danger',
    });
    if (!ok) return;
    const snapshot = structuredClone(selectedProducts);
    setBatchBusy(true);
    try {
      await api.batchDeleteProducts(Array.from(selectedIds));
      setSelectedIds(new Set());
      await onRefresh();
      showUndoToast(`已移除 ${count} 款商品`, snapshot);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleExportExcel = () => {
    if (IS_DEMO_MODE) {
      toast.info('在线演示版不支持导出 Excel 文件，本地运行后可直接下载');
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
    markReviewedOnce();
    setFocusSnapshotIds(ids);
  };

  const handleOpenDetailTracked = (item: ProductItem) => {
    markReviewedOnce();
    onOpenDetail(item);
  };

  const focusCount = filteredSelectedCount > 0 ? filteredSelectedCount : filtered.length;

  const statusTabs: Array<{
    key: WorkbenchFilterKey;
    label: string;
    count: number;
    tone?: 'warn' | 'danger';
  }> = [
    { key: 'all', label: '全部', count: stats.total },
    { key: 'draft_pending', label: '待完善', count: stats.pending },
    {
      key: 'paused_review',
      label: '待复核',
      count: stats.review,
      tone: stats.review > 0 ? 'warn' : undefined,
    },
    { key: 'ready', label: '可提交', count: stats.ready },
    { key: 'in_progress', label: '处理中', count: stats.inProgress },
    {
      key: 'pending_verify',
      label: '待核实',
      count: stats.verify,
      tone: stats.verify > 0 ? 'warn' : undefined,
    },
    { key: 'draft_saved', label: '已存草稿', count: stats.saved },
    ...(stats.failed > 0
      ? [
          {
            key: 'failed' as const,
            label: '保存失败',
            count: stats.failed,
            tone: 'danger' as const,
          },
        ]
      : []),
  ];

  // 简短状态副说明，避免只靠颜色传达问题
  const getStatusSubNote = (item: ProductItem, report: PreflightReport) => {
    const st = getEffectiveStatus(item);
    if (st === 'pending_verify') {
      return {
        text: item.lastError?.includes('规格')
          ? '规格报价待核对'
          : '未收到保存回执',
        cls: 'text-[#995005]',
      };
    }
    if (st === 'paused_review') {
      return { text: '请核对适用机型', cls: 'text-[#995005]' };
    }
    if (st === 'failed' || st === 'paused_auth') {
      return {
        text: item.lastError || '需查看原因并重试',
        cls: 'text-[#b42318]',
      };
    }
    if (report.errors.length > 0) {
      return { text: report.errors[0], cls: 'text-[#b42318]' };
    }
    if (item.detailImages.length === 0) {
      return { text: '缺详情图', cls: 'text-[#995005]' };
    }
    if (item.imageCheckSummary.fixed > 0) {
      return {
        text: `已修图 ${item.imageCheckSummary.fixed} 张`,
        cls: 'text-[#54657a]',
      };
    }
    return { text: '素材齐全', cls: 'text-[#54657a]' };
  };

  const onboardingSteps = useMemo(() => {
    const step1Done = products.length > 0;
    const step2Done = hasReviewedOnce;
    const step3Done = stats.saved > 0 || stats.verify > 0;
    const step4Done =
      !isMockMode || shops.some((s) => Boolean(s.workbenchWindowTitle));
    return [
      {
        id: 'import',
        label: '1. 导入商品素材',
        done: step1Done,
        onClick: onGoImport,
      },
      {
        id: 'review',
        label: '2. 专注审款核对',
        done: step2Done,
        onClick: () => {
          if (filtered.length > 0) openFocusReview();
          else onGoImport();
        },
      },
      {
        id: 'draft',
        label: '3. 试存一次草稿',
        done: step3Done,
        onClick: () => {
          if (filteredReadyIds.length > 0) {
            setSelectedIds(new Set([filteredReadyIds[0]]));
            toast.info('已为你勾选第 1 款可提交商品，点击底部红色「加入草稿队列」即可体验');
          } else if (products[0]) {
            handleOpenDetailTracked(products[0]);
          } else {
            onGoImport();
          }
        },
      },
      {
        id: 'shop',
        label: '4. 绑定店铺窗口',
        done: step4Done,
        onClick: onJumpToLogs,
      },
    ];
  }, [
    products,
    hasReviewedOnce,
    stats.saved,
    stats.verify,
    isMockMode,
    shops,
    filtered.length,
    filteredReadyIds,
    onGoImport,
    onJumpToLogs,
    toast,
  ]);
  const completedOnboardingCount = onboardingSteps.filter((s) => s.done).length;

  return (
    <div className="space-y-3">
      {/* 紧凑单行新手起步清单（随时可收起，不挤占首屏商品列表） */}
      {showOnboardingBar && (
        <div className="rounded-xl bg-white border border-[#dce3ea] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shadow-[0_1px_2px_rgba(19,40,68,0.03)]">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#182336] shrink-0">
              <Compass className="w-3.5 h-3.5 text-[#c52b22]" />
              新手起步 ({completedOnboardingCount}/{onboardingSteps.length})
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {onboardingSteps.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={st.onClick}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border transition-colors ${
                    st.done
                      ? 'bg-[#e3f6ee]/75 border-[#bee9d7] text-[#09694c] font-medium'
                      : 'bg-[#f4f6f9] border-[#dce3ea] text-[#182336] hover:border-[#26598b] hover:bg-[#f2f7fe] font-medium'
                  }`}
                >
                  {st.done && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                  {st.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                className="text-[#215b97] font-semibold hover:underline"
              >
                图文教程
              </button>
            )}
            {onDismissOnboardingBar && (
              <button
                type="button"
                onClick={onDismissOnboardingBar}
                className="p-1 rounded text-[#54657a] hover:text-[#182336] hover:bg-slate-100"
                title="收起新手起步清单"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* 1. 一行带数量的状态筛选标签栏（替代大面积统计卡片，最大化首屏商品行数） */}
      <div className="flex items-center justify-between gap-3 border-b border-[#dfe4ea] overflow-x-auto">
        <div className="flex items-center gap-5 max-[1080px]:gap-3.5 shrink-0">
          {statusTabs.map((t) => {
            const active = statusFilter === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setStatusFilter(t.key)}
                className={`relative h-11 inline-flex items-center gap-1.5 text-[14px] max-[1080px]:text-[13px] whitespace-nowrap transition-colors ${
                  active
                    ? 'text-[#182336] font-semibold'
                    : 'text-[#54657a] hover:text-[#182336] font-medium'
                }`}
              >
                <span>{t.label}</span>
                <em
                  className={`not-italic text-[13px] font-semibold tabular-nums ${
                    t.tone === 'danger'
                      ? 'text-[#c52b22]'
                      : t.tone === 'warn'
                        ? 'text-[#995005]'
                        : active
                          ? 'text-[#182336]'
                          : 'text-[#54657a]'
                  }`}
                >
                  {t.count}
                </em>
                {active && (
                  <span className="absolute left-0 right-0 bottom-0 h-[3px] rounded-t-full bg-[#c52b22]" />
                )}
              </button>
            );
          })}
        </div>

        {statusFilter === 'attention' && (
          <div className="flex items-center gap-2 text-xs text-[#995005] bg-[#fff2cf] px-2.5 py-1 rounded-md shrink-0 mb-1">
            <span>仅看待处理的 {stats.attention} 款</span>
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className="underline font-semibold"
            >
              查看全部
            </button>
          </div>
        )}
      </div>

      {/* 2. 单行清爽工具栏 */}
      <div className="flex items-center justify-between gap-2.5 flex-wrap">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <div className="relative">
            <Search className="w-4 h-4 text-[#54657a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              placeholder="搜索款号或标题"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              className="input-base h-9 pl-9 pr-8 text-[13px] w-[220px] max-[1080px]:w-[185px]"
            />
            {keyword ? (
              <button
                type="button"
                onClick={() => setKeyword('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-[#54657a] hover:text-[#182336]"
                title="清空搜索 (Esc)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-mono text-[#6b7c93] pointer-events-none">
                /
              </kbd>
            )}
          </div>

          <select
            value={shopFilter}
            onChange={(e) => setShopFilter(e.target.value)}
            className="select-base h-9 pl-3 text-[13px]"
          >
            <option value="all">全部店铺</option>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value="__unbound__">未指定店铺</option>
          </select>

          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="select-base h-9 pl-3 text-[13px] max-[1080px]:hidden"
            title="排序方式"
          >
            <option value="updated">最近更新</option>
            <option value="styleCode">款号排序</option>
            <option value="price_asc">拼单价从低到高</option>
            <option value="price_desc">拼单价从高到低</option>
            <option value="sku_desc">规格数从多到少</option>
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openFocusReview}
            disabled={focusCount === 0}
            className="btn-secondary h-9 px-3 rounded-lg text-[13px] font-medium inline-flex items-center gap-1.5 disabled:opacity-45"
            title="键盘流逐款连续审核图片、标题与价格"
          >
            <Focus className="w-4 h-4 text-[#54657a]" />
            专注审款 ({focusCount})
          </button>

          {/* 更多操作收口菜单 */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              className="btn-secondary h-9 w-9 rounded-lg inline-flex items-center justify-center"
              title="更多视图与导出选项"
              aria-label="更多操作"
            >
              <MoreHorizontal className="w-4 h-4 text-[#182336]" />
            </button>
            {moreMenuOpen && (
              <div
                onMouseLeave={() => setMoreMenuOpen(false)}
                className="absolute right-0 mt-1.5 w-48 modal-surface p-1.5 z-30 space-y-0.5 text-[13px] animate-pop-in"
              >
                <button
                  type="button"
                  onClick={() => {
                    setViewMode(viewMode === 'table' ? 'grid' : 'table');
                    setMoreMenuOpen(false);
                  }}
                  className="w-full px-3 py-2 rounded-lg text-left hover:bg-[#f4f6f9] flex items-center gap-2 text-[#182336]"
                >
                  {viewMode === 'table' ? (
                    <>
                      <LayoutGrid className="w-4 h-4 text-[#54657a]" />
                      切换为画廊卡片视图
                    </>
                  ) : (
                    <>
                      <List className="w-4 h-4 text-[#54657a]" />
                      切换为列表视图
                    </>
                  )}
                </button>
                {filteredReadyIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      selectAllReady();
                      setMoreMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-lg text-left hover:bg-[#f4f6f9] flex items-center gap-2 text-[#182336]"
                  >
                    <CheckCheck className="w-4 h-4 text-[#145f9a]" />
                    勾选全部可提交 ({filteredReadyIds.length})
                  </button>
                )}
                {products.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      handleExportExcel();
                      setMoreMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-lg text-left hover:bg-[#f4f6f9] flex items-center gap-2 text-[#182336]"
                  >
                    <Download className="w-4 h-4 text-[#54657a]" />
                    导出表格 (.xlsx)
                  </button>
                )}
                <div className="my-1 border-t border-[#e7ebf0] min-[1081px]:hidden" />
                <div className="px-2 py-1 min-[1081px]:hidden">
                  <div className="text-xs text-[#54657a] mb-1">排序方式</div>
                  <select
                    value={sortKey}
                    onChange={(e) => {
                      setSortKey(e.target.value as SortKey);
                      setMoreMenuOpen(false);
                    }}
                    className="select-base w-full h-8 pl-2 text-xs"
                  >
                    <option value="updated">最近更新</option>
                    <option value="styleCode">款号排序</option>
                    <option value="price_asc">拼单价从低到高</option>
                    <option value="price_desc">拼单价从高到低</option>
                    <option value="sku_desc">规格数从多到少</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. 商品列表 / 画廊视图（6 列高密度响应式布局，960px 零溢出） */}
      {filtered.length === 0 ? (
        <div className="card-surface py-16 text-center space-y-3">
          <div className="text-[#54657a] text-[14px]">
            当前筛选条件下暂无商品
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
                className="btn-secondary h-9 px-4 rounded-lg text-[13px] font-medium"
              >
                查看全部商品
              </button>
            )}
            <button
              type="button"
              onClick={onGoImport}
              className="btn-primary h-9 px-4 rounded-lg text-[13px] font-semibold inline-flex items-center gap-1.5"
            >
              <FolderPlus className="w-4 h-4" />
              导入素材
            </button>
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {filtered.map((item) => {
            const thumb =
              item.mainImages[0]?.processedPath || item.mainImages[0]?.originalPath;
            const checked = selectedIds.has(item.id);
            const range = getProductPriceRange(item);
            const report = preflightMap.get(item.id)!;
            const shop = item.targetShopId ? shopMap.get(item.targetShopId) : undefined;
            const st = getEffectiveStatus(item);
            const hasPriceAnomaly = report.invertedPriceSkuIds.size > 0;

            return (
              <div
                key={item.id}
                ref={(el) => {
                  if (el) rowRefs.current.set(item.id, el);
                  else rowRefs.current.delete(item.id);
                }}
                className={`card-surface overflow-hidden flex flex-col transition-all ${
                  checked ? 'ring-2 ring-[#26598b]/45 bg-[#f2f7fe]/40' : ''
                }`}
              >
                <div
                  onClick={() => onOpenDetail(item)}
                  className="relative aspect-square bg-[#f8fafc] border-b border-[#e7ebf0] p-3 flex items-center justify-center cursor-pointer group"
                >
                  {thumb ? (
                    <img
                      src={fileUrl(thumb)}
                      alt={item.name}
                      className="w-full h-full object-contain rounded-lg transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <span className="text-xs text-[#54657a]">缺少主图</span>
                  )}
                  <div className="absolute top-3 left-3">
                    <AppCheckbox
                      checked={checked}
                      onChange={() => toggleOne(item.id)}
                      ariaLabel={`勾选 ${item.styleCode}`}
                    />
                  </div>
                  <div className="absolute top-3 right-3">
                    <ProductStatusBadge status={st} />
                  </div>
                </div>

                <div className="p-3.5 flex-1 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold text-[#182336] truncate">
                      {item.name}
                    </span>
                    <span className="text-xs font-mono text-[#54657a] shrink-0">
                      {item.styleCode}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDetail(item)}
                    className="text-left text-[13px] text-[#54657a] hover:text-[#182336] line-clamp-2 leading-snug"
                  >
                    {item.title}
                  </button>
                  <div className="mt-auto pt-2.5 border-t border-[#e7ebf0] flex items-center justify-between gap-2">
                    <div className="tabular-nums">
                      <div
                        className={`text-[14px] font-bold ${
                          hasPriceAnomaly ? 'text-[#c52b22]' : 'text-[#182336]'
                        }`}
                      >
                        {range.hasPrice
                          ? range.min === range.max
                            ? `¥${range.min}`
                            : `¥${range.min} – ${range.max}`
                          : '--'}
                      </div>
                      <div className="text-xs text-[#54657a]">
                        {shop?.name || '未指定店铺'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenDetail(item)}
                      className="btn-secondary h-8 px-3 rounded-lg text-xs font-medium"
                    >
                      核对商品
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card-surface overflow-hidden">
          {/* 表头（严格对齐 6 列，窄屏自适应零溢出） */}
          <div className="grid grid-cols-[28px_minmax(220px,1fr)_148px_132px_124px_124px] max-[1080px]:grid-cols-[24px_minmax(180px,1fr)_122px_98px_94px_92px] items-center gap-3 max-[1080px]:gap-2.5 px-4 max-[1080px]:px-3 h-10 bg-[#f9fafc] border-b border-[#e7ebf0] text-xs font-medium text-[#54657a]">
            <div>
              <AppCheckbox
                checked={allFilteredSelected}
                indeterminate={someFilteredSelected}
                onChange={toggleAll}
                title="全选 / 取消全选当前列表"
              />
            </div>
            <div>商品 / 款号</div>
            <div>拼单价与规格</div>
            <div>目标店铺</div>
            <div>状态</div>
            <div className="text-right">操作</div>
          </div>

          {/* 商品行 */}
          <div className="divide-y divide-[#e7ebf0]">
            {filtered.map((item) => {
              const thumb =
                item.mainImages[0]?.processedPath || item.mainImages[0]?.originalPath;
              const range = getProductPriceRange(item);
              const activeVariantCount = item.variants.filter((v) => v.enabled).length;
              const modelCount = getDistinctModelCount(item);
              const shop = item.targetShopId ? shopMap.get(item.targetShopId) : undefined;
              const report = preflightMap.get(item.id)!;
              const st = getEffectiveStatus(item);
              const isBusy = st === 'queued' || st === 'running';
              const isRowPushing = pushingRowId === item.id;
              const isHighlighted = highlightedId === item.id;
              const isChecked = selectedIds.has(item.id);
              const hasPriceAnomaly = report.invertedPriceSkuIds.size > 0;
              const subNote = getStatusSubNote(item, report);
              const lastTask = item.lastTaskId ? taskById.get(item.lastTaskId) : undefined;
              const tpl = item.templateId ? templateMap.get(item.templateId) : undefined;
              const priceTpl = item.priceTemplateId
                ? priceTemplateMap.get(item.priceTemplateId)
                : tpl?.priceTemplateId
                  ? priceTemplateMap.get(tpl.priceTemplateId)
                  : undefined;
              const basePriceInfo = explainBaseGroupPrice({
                template: tpl,
                priceTemplate: priceTpl,
                baseGroupPriceOverride: item.baseGroupPrice,
                costPrice: item.costPrice,
              });

              return (
                <div
                  key={item.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(item.id, el);
                    else rowRefs.current.delete(item.id);
                  }}
                  onClick={() => setHighlightedId(item.id)}
                  className={`grid grid-cols-[28px_minmax(220px,1fr)_148px_132px_124px_124px] max-[1080px]:grid-cols-[24px_minmax(180px,1fr)_122px_98px_94px_92px] items-center gap-3 max-[1080px]:gap-2.5 px-4 max-[1080px]:px-3 min-h-[78px] max-[1080px]:min-h-[72px] py-2.5 transition-colors group ${
                    isChecked
                      ? 'bg-[#f2f7fe]'
                      : isHighlighted
                        ? 'bg-[#f7fafe]'
                        : 'hover:bg-[#f9fbfd]'
                  }`}
                >
                  {/* 1. 复选框 */}
                  <div>
                    <AppCheckbox
                      checked={isChecked}
                      onChange={() => toggleOne(item.id)}
                      ariaLabel={`勾选 ${item.styleCode}`}
                    />
                  </div>

                  {/* 2. 商品 / 款号：商品名加粗，款号次之，完整标题作辅助信息 */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="relative shrink-0"
                      onMouseEnter={(e) => {
                        if (!thumb) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const top = Math.min(
                          Math.max(16, rect.top - 40),
                          window.innerHeight - 280,
                        );
                        const left = Math.min(rect.right + 12, window.innerWidth - 248);
                        setHoverPreview({ src: fileUrl(thumb), item, top, left });
                      }}
                      onMouseLeave={() => setHoverPreview(null)}
                    >
                      {thumb ? (
                        <img
                          src={fileUrl(thumb)}
                          alt={item.name}
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenDetail(item);
                          }}
                          className="w-12 h-12 rounded-[9px] object-contain border border-[#dfe5ed] bg-white p-0.5 cursor-pointer hover:border-[#26598b] transition-colors"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenDetail(item);
                          }}
                          className="w-12 h-12 rounded-[9px] bg-[#f4f6f9] border border-dashed border-[#cfd6de] flex items-center justify-center text-[11px] text-[#54657a]"
                        >
                          缺图
                        </button>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenDetail(item);
                          }}
                          className="text-[14px] font-semibold text-[#182336] hover:text-[#c52b22] truncate text-left"
                        >
                          {item.name}
                        </button>
                        <span className="text-xs font-mono text-[#54657a] shrink-0">
                          {item.styleCode}
                        </span>
                      </div>
                      <div
                        className="text-[13px] text-[#54657a] truncate mt-0.5"
                        title={item.title}
                      >
                        {item.title}
                      </div>
                      {(report.titleOver ||
                        report.invertedPriceSkuIds.size > 0 ||
                        report.bannedWords.length > 0) && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {report.titleOver && (
                            <span className="px-1.5 py-0.5 rounded bg-[#fdecec] text-[#b42318] text-[11px] font-medium">
                              标题超长
                            </span>
                          )}
                          {report.invertedPriceSkuIds.size > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-[#fdecec] text-[#b42318] text-[11px] font-medium">
                              价格异常
                            </span>
                          )}
                          {report.bannedWords.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-[#fff2cf] text-[#995005] text-[11px] font-medium">
                              含极限词
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 3. 拼单价与规格（普通价格深色，异常价格才标红；悬停展示价格构成） */}
                  <div
                    className="tabular-nums min-w-0"
                    title={`${basePriceInfo.label} ¥${basePriceInfo.basePrice}${basePriceInfo.note ? `（${basePriceInfo.note}）` : ''}；点击核对商品查看逐条 SKU 价格明细`}
                  >
                    <div
                      className={`text-[14px] font-semibold truncate ${
                        hasPriceAnomaly ? 'text-[#c52b22]' : 'text-[#182336]'
                      }`}
                    >
                      {range.hasPrice
                        ? range.min === range.max
                          ? `¥${range.min}`
                          : `¥${range.min} – ${range.max}`
                        : '--'}
                    </div>
                    <div className="text-xs text-[#54657a] mt-0.5 truncate">
                      {activeVariantCount} 款 × {modelCount} 机型
                    </div>
                  </div>

                  {/* 4. 目标店铺 */}
                  <div className="text-[13px] text-[#182336] truncate">
                    {shop?.name || <span className="text-[#54657a]">未指定</span>}
                  </div>

                  {/* 5. 状态 + 简短业务副说明 */}
                  <div className="min-w-0">
                    <ProductStatusBadge status={st} />
                    <div
                      className={`text-xs truncate mt-1 ${subNote.cls}`}
                      title={item.lastError || subNote.text}
                    >
                      {subNote.text}
                    </div>
                  </div>

                  {/* 6. 操作区：清晰主操作 + 悬停快捷图标 */}
                  <div
                    className="flex items-center justify-end gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {st === 'paused_review' ? (
                      <button
                        type="button"
                        disabled={approvingId === item.id}
                        onClick={() => void handleApproveReview(item)}
                        className="btn-secondary h-8 px-2.5 rounded-lg text-xs font-semibold text-[#995005] border-[#f2d48f] bg-[#fff9eb] hover:bg-[#fff2cf] whitespace-nowrap inline-flex items-center gap-1"
                        title="已核对机型与标题，单独放行此款进入草稿队列"
                      >
                        <Play className="w-3 h-3" />
                        放行复核
                      </button>
                    ) : st === 'pending_verify' ? (
                      <div className="flex items-center gap-1">
                        {lastTask?.screenshotPath && (
                          <button
                            type="button"
                            onClick={() => setPreviewShot(lastTask.screenshotPath)}
                            className="p-1.5 rounded-lg text-[#995005] hover:bg-[#fff2cf]"
                            title="查看现场截图"
                          >
                            <ImageIcon className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void onOpenDraft(item.targetShopId, item.pddDraftUrl)
                          }
                          className="btn-secondary h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap"
                          title="打开草稿箱核实保存情况与规格报价"
                        >
                          核实草稿
                        </button>
                        <button
                          type="button"
                          disabled={approvingId === item.id}
                          onClick={() => void handleConfirmVerified(item)}
                          className="p-1.5 rounded-lg text-[#087556] hover:bg-[#e3f6ee]"
                          title="我已在草稿箱核实无误，标记为已存草稿"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : st === 'draft_saved' ? (
                      <button
                        type="button"
                        onClick={() =>
                          void onOpenDraft(item.targetShopId, item.pddDraftUrl)
                        }
                        className="btn-secondary h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3 max-[1080px]:hidden" />
                        打开草稿
                      </button>
                    ) : st === 'ready' ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenDetailTracked(item)}
                          className="btn-secondary h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap"
                        >
                          核对商品
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || isRowPushing}
                          onClick={() => void handlePush([item.id])}
                          title="直接存入草稿队列"
                          className="p-1.5 rounded-lg text-[#c52b22] hover:bg-[#ffebe7] disabled:opacity-40 max-[1080px]:hidden"
                        >
                          {isRowPushing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenDetail(item)}
                        className="btn-secondary h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap"
                      >
                        {st === 'failed' ? '排查修改' : '核对商品'}
                      </button>
                    )}

                    {/* 次级快捷图标（常规宽度下悬停显示，保持画面克制） */}
                    <div className="hidden xl:flex items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        disabled={cloningId === item.id}
                        onClick={() => void handleCloneOne(item)}
                        title="复制一份（铺到另一店铺）"
                        className="p-1 rounded text-[#54657a] hover:text-[#182336] hover:bg-slate-100"
                      >
                        <CopyPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteOne(item)}
                        title="移除此商品"
                        className="p-1 rounded text-[#54657a] hover:text-[#c52b22] hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 列表脚标 */}
      {filtered.length > 0 && (
        <div className="flex items-center justify-between text-xs text-[#54657a] px-1">
          <span>
            共 {filtered.length} 款
            {filtered.length !== products.length ? `（总计 ${products.length} 款）` : ''}
          </span>
          <span>仅保存草稿，不会直接开卖</span>
        </div>
      )}

      {/* 4. 批量操作栏：置于工作区底部独立布局空间，永不偏移、永不遮挡商品行 */}
      {selectedIds.size > 0 && (
        <div className="sticky bottom-3 z-20 space-y-2 animate-dock-up">
          {/* 统一两步确认批量修改面板 */}
          {batchEditorOpen && (
            <div className="floating-surface p-4 space-y-3 animate-pop-in">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#182336]" />
                  <h3 className="text-[14px] font-semibold text-[#182336]">
                    批量修改预览（已选 {selectedIds.size} 款）
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setBatchEditorOpen(false)}
                  className="p-1 rounded-lg text-[#54657a] hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={batchKind}
                  onChange={(e) => {
                    setBatchKind(e.target.value as BatchActionKind);
                    setBatchSubTplValue('');
                  }}
                  className="select-base h-9 pl-3 text-[13px] font-medium"
                >
                  <option value="shop">更换目标店铺</option>
                  <option value="price_delta">批量涨价 / 降价</option>
                  <option value="price_tpl">套用价格模板</option>
                  <option value="template">更换商品模板</option>
                  <option value="attr_tpl">套用属性模板</option>
                  <option value="color_tpl">套用颜色模板</option>
                </select>

                {batchKind === 'shop' && (
                  <select
                    value={batchShopValue}
                    onChange={(e) => setBatchShopValue(e.target.value)}
                    className="select-base h-9 pl-3 text-[13px] min-w-[200px]"
                  >
                    <option value="">选择目标店铺...</option>
                    {shops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                    <option value="__clear__">清除店铺绑定</option>
                  </select>
                )}

                {batchKind === 'template' && (
                  <>
                    <select
                      value={batchTemplateValue}
                      onChange={(e) => setBatchTemplateValue(e.target.value)}
                      className="select-base h-9 pl-3 text-[13px] min-w-[220px]"
                    >
                      <option value="">选择商品模板...</option>
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-1.5 text-[13px] text-[#182336] cursor-pointer">
                      <AppCheckbox
                        size="sm"
                        checked={batchPreserveTitle}
                        onChange={() => setBatchPreserveTitle((v) => !v)}
                      />
                      保留原有标题
                    </label>
                  </>
                )}

                {batchKind === 'price_delta' && (
                  <input
                    type="number"
                    step="0.5"
                    value={batchPriceDelta}
                    onChange={(e) => setBatchPriceDelta(e.target.value)}
                    placeholder="输入金额，如 +2 或 -1.5"
                    className="input-base h-9 px-3 text-[13px] w-48 tabular-nums"
                  />
                )}

                {batchKind === 'attr_tpl' && (
                  <select
                    value={batchSubTplValue}
                    onChange={(e) => setBatchSubTplValue(e.target.value)}
                    className="select-base h-9 pl-3 text-[13px] min-w-[220px]"
                  >
                    <option value="">选择商品属性模板...</option>
                    {attributeTemplates.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                )}

                {batchKind === 'color_tpl' && (
                  <select
                    value={batchSubTplValue}
                    onChange={(e) => setBatchSubTplValue(e.target.value)}
                    className="select-base h-9 pl-3 text-[13px] min-w-[220px]"
                  >
                    <option value="">选择产品颜色模板...</option>
                    {colorTemplates.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}

                {batchKind === 'price_tpl' && (
                  <select
                    value={batchSubTplValue}
                    onChange={(e) => setBatchSubTplValue(e.target.value)}
                    className="select-base h-9 pl-3 text-[13px] min-w-[220px]"
                  >
                    <option value="">选择价格模板...</option>
                    {priceTemplates.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* 影响范围预览条 + 确认应用 */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#f4f6f9] border border-[#dce3ea]">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#182336]">
                    {batchPreview.headline}
                  </div>
                  <div className="text-xs text-[#54657a] mt-0.5">
                    {batchPreview.detail}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setBatchEditorOpen(false)}
                    className="btn-secondary h-9 px-3.5 rounded-lg text-[13px] font-medium"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={!batchPreview.ready || batchBusy}
                    onClick={() => void handleConfirmBatchModify()}
                    className="btn-dark h-9 px-4 rounded-lg text-[13px] font-semibold disabled:opacity-45"
                  >
                    {batchBusy ? '应用中...' : `确认应用到 ${selectedIds.size} 款`}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 主批量操作条 */}
          <div className="floating-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-[13px] tabular-nums">
              <span className="font-semibold text-[#182336]">
                已选 {selectedIds.size} 款
              </span>
              {hiddenSelectedCount > 0 && (
                <span className="px-2 py-0.5 rounded bg-[#fff2cf] text-[#995005] text-xs font-medium">
                  含 {hiddenSelectedCount} 款在其他筛选
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedIds(new Set());
                  setBatchEditorOpen(false);
                }}
                className="text-[#54657a] hover:text-[#182336] font-medium"
              >
                取消选择
              </button>
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => void handleBatchDelete()}
                className="text-[#54657a] hover:text-[#c52b22] inline-flex items-center gap-1 font-medium"
              >
                <Trash2 className="w-3.5 h-3.5" />
                移除
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setBatchEditorOpen((v) => !v)}
                className={`btn-secondary h-9 px-3.5 rounded-lg text-[13px] font-medium inline-flex items-center gap-1.5 ${
                  batchEditorOpen ? 'border-[#26598b] bg-[#f2f7fe]' : ''
                }`}
              >
                批量修改
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#54657a] transition-transform ${
                    batchEditorOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <select
                value={pushShopMode}
                onChange={(e) => {
                  setPushShopMode(e.target.value);
                  if (e.target.value !== 'per_product') {
                    onSelectShopId(e.target.value);
                  }
                }}
                className="select-base h-9 pl-3 text-[13px] font-medium max-w-[220px]"
                title="选择批量提交目标店铺策略"
              >
                <option value="per_product">
                  {selectedShopGroups.length > 1
                    ? `按各自店铺提交 · ${selectedShopGroups.length} 家`
                    : selectedShopGroups.length === 1
                      ? `提交至：${selectedShopGroups[0].shopName}`
                      : '按各自绑定店铺提交'}
                </option>
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    统一提交至：{s.name}
                    {pausedShopIds.includes(s.id) ? ' (已暂停)' : ''}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void handlePush()}
                disabled={pushingBatch}
                className="btn-primary h-9 px-4 rounded-lg text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 tabular-nums whitespace-nowrap"
              >
                {pushingBatch ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                {pushingBatch ? '提交中…' : `加入草稿队列 (${selectedIds.size})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 缩略图悬浮预览 */}
      {hoverPreview && viewMode === 'table' && (
        <div
          style={{ top: hoverPreview.top, left: hoverPreview.left }}
          className="fixed z-40 hidden md:block w-56 p-2 modal-surface pointer-events-none animate-pop-in"
        >
          <img
            src={hoverPreview.src}
            alt={hoverPreview.item.name}
            className="w-52 h-52 rounded-lg object-contain bg-[#f8fafc] border border-[#e7ebf0]"
          />
          <div className="mt-1.5 px-1 flex items-center justify-between text-xs text-[#54657a]">
            <span className="font-mono font-semibold text-[#182336]">
              {hoverPreview.item.styleCode}
            </span>
            <span>
              {hoverPreview.item.imageCheckSummary.fixed > 0
                ? `已修图 ${hoverPreview.item.imageCheckSummary.fixed} 张`
                : '主图合规'}
            </span>
          </div>
        </div>
      )}

      {/* 现场截图灯箱（待核实快速查看现场） */}
      {previewShot && (
        <div
          onClick={() => setPreviewShot(null)}
          className="fixed inset-0 z-[75] bg-[#182336]/75 backdrop-blur-xs flex items-center justify-center p-6 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-5xl w-full max-h-[90vh] modal-surface p-3.5 flex flex-col gap-2.5 animate-pop-in"
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-[13px] font-semibold text-[#182336]">
                保存草稿现场截图（按 Esc 关闭）
              </span>
              <button
                type="button"
                onClick={() => setPreviewShot(null)}
                className="p-1.5 rounded-lg text-[#54657a] hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-auto rounded-lg border border-[#dce3ea] bg-[#f8fafc]">
              <img
                src={fileUrl(previewShot)}
                alt="现场截图"
                className="max-w-full rounded-lg mx-auto"
              />
            </div>
          </div>
        </div>
      )}

      {/* 专注审款（连续上架键盘流模式） */}
      {focusSnapshotIds && focusSnapshotIds.length > 0 && (
        <FocusReviewModal
          itemIds={focusSnapshotIds}
          allProducts={products}
          templates={templates}
          priceTemplates={priceTemplates}
          models={models}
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
