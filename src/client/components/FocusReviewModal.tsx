import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Image as ImageIcon,
  Rocket,
  Save,
  Wand2,
  X,
  Scissors,
  Link2,
  Loader2,
  AlertTriangle,
  SkipForward,
  Info,
} from 'lucide-react';
import type {
  CaseTemplate,
  DeviceModel,
  PriceTemplate,
  ProductItem,
  ProductSku,
  Shop,
} from '@shared/types';
import { explainSkuPrice } from '@shared/priceExplain';
import { api, fileUrl } from '../api/client';
import { ProductStatusBadge } from './StatusBadge';
import { AppCheckbox } from './AppCheckbox';
import { NumberInput } from './NumberInput';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import {
  calcPddTitleUnits,
  compactPddTitle,
  renderTemplateTitlePreview,
} from '../utils/format';
import { checkProductPreflight } from '../utils/preflight';

interface Props {
  /** 打开弹窗时锁定的 ID 快照，防止推送后筛选列表缩水导致跳款 */
  itemIds: string[];
  allProducts: ProductItem[];
  templates: CaseTemplate[];
  priceTemplates?: PriceTemplate[];
  models?: DeviceModel[];
  shops: Shop[];
  defaultShopId: string;
  onClose: () => void;
  onUpdated: (item: ProductItem) => void;
  onPushSingle: (item: ProductItem, shopId: string) => Promise<void>;
}

export function FocusReviewModal({
  itemIds,
  allProducts,
  templates,
  priceTemplates = [],
  models = [],
  shops,
  defaultShopId,
  onClose,
  onUpdated,
  onPushSingle,
}: Props) {
  const toast = useToast();
  const confirm = useConfirm();

  const [index, setIndex] = useState(0);
  const currentId = itemIds[index] || null;
  const currentItem = useMemo(
    () => (currentId ? allProducts.find((p) => p.id === currentId) || null : null),
    [allProducts, currentId],
  );

  const [draft, setDraft] = useState<ProductItem | null>(() =>
    currentItem ? structuredClone(currentItem) : null,
  );
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [repricing, setRepricing] = useState(false);
  const [skuFilter, setSkuFilter] = useState('');
  const [syncSinglePrice, setSyncSinglePrice] = useState(true);
  const [batchMode, setBatchMode] = useState<'set' | 'delta' | 'ending'>('delta');
  const [batchPriceVal, setBatchPriceVal] = useState('');
  const [batchStockVal, setBatchStockVal] = useState('');
  const [skippedIds, setSkippedIds] = useState<Set<string>>(new Set());
  const [explainSkuId, setExplainSkuId] = useState<string | null>(null);

  const lastSavedJsonRef = useRef<string>(
    currentItem ? JSON.stringify(currentItem) : '',
  );
  const loadedIdRef = useRef<string | null>(currentItem?.id || null);
  const skuInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  useEffect(() => {
    if (!currentItem) return;
    if (loadedIdRef.current !== currentItem.id) {
      loadedIdRef.current = currentItem.id;
      const cloned = structuredClone(currentItem);
      setDraft(cloned);
      lastSavedJsonRef.current = JSON.stringify(cloned);
      setActiveImgIdx(0);
      setSkuFilter('');
    } else {
      // 轮询状态同步不触发 isDirty
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              status: currentItem.status,
              lastTaskId: currentItem.lastTaskId,
              lastError: currentItem.lastError,
              pddDraftUrl: currentItem.pddDraftUrl,
            }
          : prev,
      );
      if (lastSavedJsonRef.current) {
        try {
          const snap = JSON.parse(lastSavedJsonRef.current) as ProductItem;
          lastSavedJsonRef.current = JSON.stringify({
            ...snap,
            status: currentItem.status,
            lastTaskId: currentItem.lastTaskId,
            lastError: currentItem.lastError,
            pddDraftUrl: currentItem.pddDraftUrl,
          });
        } catch {
          // 忽略解析异常
        }
      }
    }
  }, [currentItem]);

  const isDirty = useMemo(() => {
    if (!draft) return false;
    return JSON.stringify(draft) !== lastSavedJsonRef.current;
  }, [draft]);

  const preflight = useMemo(
    () => (draft ? checkProductPreflight(draft) : null),
    [draft],
  );

  const saveDraft = useCallback(async (): Promise<ProductItem | null> => {
    if (!draft) return null;
    setSaving(true);
    try {
      const saved = await api.updateProduct(draft.id, {
        title: draft.title,
        name: draft.name,
        styleCode: draft.styleCode,
        targetShopId: draft.targetShopId,
        baseGroupPrice: draft.baseGroupPrice,
        variants: draft.variants,
        skus: draft.skus,
        attributesOverride: draft.attributesOverride,
        notes: draft.notes,
      });
      setDraft(structuredClone(saved));
      lastSavedJsonRef.current = JSON.stringify(saved);
      onUpdated(saved);
      return saved;
    } catch (err) {
      toast.error(
        `保存失败：${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    } finally {
      setSaving(false);
    }
  }, [draft, onUpdated, toast]);

  const handleClose = useCallback(async () => {
    if (isDirty) {
      const ok = await confirm({
        title: '有未保存的修改',
        description: `当前款式「${draft?.styleCode}」修改尚未保存，确定放弃修改并退出专注审款吗？`,
        confirmLabel: '放弃修改并退出',
        cancelLabel: '继续编辑',
        tone: 'danger',
      });
      if (!ok) return;
    }
    onClose();
  }, [isDirty, confirm, draft?.styleCode, onClose]);

  const goIndex = useCallback(
    async (nextIdx: number) => {
      if (nextIdx < 0 || nextIdx >= itemIds.length || nextIdx === index) return;
      if (isDirty) {
        const ok = await confirm({
          title: '切换款式前未保存',
          description: `款式「${draft?.styleCode}」有未保存修改，切换将丢失改动，是否继续？`,
          confirmLabel: '不保存直接切换',
          cancelLabel: '留在本款',
          tone: 'danger',
        });
        if (!ok) return;
      }
      setIndex(nextIdx);
    },
    [itemIds.length, index, isDirty, confirm, draft?.styleCode],
  );

  const handleSaveAndPush = useCallback(async () => {
    if (!draft) return;
    if (draft.status === 'queued' || draft.status === 'running') {
      toast.info('当前款式已在队列处理中');
      return;
    }
    const shopId = draft.targetShopId || defaultShopId || shops[0]?.id || '';
    if (!shopId) {
      toast.error('请先选择目标推送店铺');
      return;
    }
    if (preflight && preflight.errors.length > 0) {
      const ok = await confirm({
        title: '存在待修复的上架项',
        description: `${preflight.errors.join('；')}。仍要继续推入草稿箱吗？`,
        confirmLabel: '仍要推送',
        cancelLabel: '先去修改',
      });
      if (!ok) return;
    }
    setPushing(true);
    try {
      const saved = isDirty ? await saveDraft() : draft;
      if (!saved) return;
      await onPushSingle(saved, shopId);
      if (index + 1 < itemIds.length) {
        setIndex(index + 1);
      } else {
        onClose();
      }
    } finally {
      setPushing(false);
    }
  }, [
    draft,
    defaultShopId,
    shops,
    preflight,
    confirm,
    toast,
    isDirty,
    saveDraft,
    onPushSingle,
    index,
    itemIds.length,
    onClose,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        void handleClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (isDirty) {
          void saveDraft().then((saved) => {
            if (saved) toast.success(`已保存「${saved.styleCode}」`);
          });
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleSaveAndPush();
        return;
      }
      const target = e.target as HTMLElement | null;
      const inInput =
        target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (!inInput && e.key === 'ArrowLeft') {
        e.preventDefault();
        void goIndex(index - 1);
      } else if (!inInput && e.key === 'ArrowRight') {
        e.preventDefault();
        void goIndex(index + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose, isDirty, saveDraft, handleSaveAndPush, goIndex, index, toast]);

  if (!draft || !preflight) return null;

  const activeTpl = templates.find((t) => t.id === draft.templateId) || null;
  const activePriceTpl =
    priceTemplates.find(
      (p) => p.id === (draft.priceTemplateId || activeTpl?.priceTemplateId || ''),
    ) || null;
  const titleStats = calcPddTitleUnits(draft.title);
  const allGallery = [
    ...draft.mainImages.map((img) => ({ ...img, tag: '主图' })),
    ...draft.detailImages.map((img) => ({ ...img, tag: '详情图' })),
  ];
  const heroImage = allGallery[activeImgIdx] || allGallery[0];
  const targetShopId = draft.targetShopId || defaultShopId || shops[0]?.id || '';
  const isBusyQueue = draft.status === 'queued' || draft.status === 'running';
  const progressPct = Math.round(((index + 1) / itemIds.length) * 100);

  const filteredSkus = draft.skus.filter((s) => {
    if (!skuFilter.trim()) return true;
    return `${s.variantName} ${s.modelName} ${s.skuCode}`
      .toLowerCase()
      .includes(skuFilter.toLowerCase());
  });
  const enabledFilteredCount = filteredSkus.filter((s) => s.enabled).length;
  const allFilteredEnabled =
    filteredSkus.length > 0 && enabledFilteredCount === filteredSkus.length;
  const someFilteredEnabled = enabledFilteredCount > 0 && !allFilteredEnabled;

  const toggleAllFiltered = () => {
    const idSet = new Set(filteredSkus.map((s) => s.id));
    const nextEnabled = !allFilteredEnabled;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            skus: prev.skus.map((s) =>
              idSet.has(s.id) ? { ...s, enabled: nextEnabled } : s,
            ),
          }
        : prev,
    );
  };

  const toggleVariantEnabled = (variantId: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const target = prev.variants.find((v) => v.id === variantId);
      if (!target) return prev;
      const nextEnabled = !target.enabled;
      return {
        ...prev,
        variants: prev.variants.map((v) =>
          v.id === variantId ? { ...v, enabled: nextEnabled } : v,
        ),
        skus: prev.skus.map((s) =>
          s.variantId === variantId ? { ...s, enabled: nextEnabled } : s,
        ),
      };
    });
  };

  const updateSkuField = (
    skuId: string,
    field: keyof ProductSku,
    value: string | number | boolean,
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        skus: prev.skus.map((s) => {
          if (s.id !== skuId) return s;
          if (field === 'groupPrice' && typeof value === 'number' && syncSinglePrice) {
            const diff = Math.max(
              0.01,
              Math.round((s.singlePrice - s.groupPrice) * 100) / 100 ||
                (activeTpl?.singlePriceMarkup ?? 5),
            );
            return {
              ...s,
              groupPrice: value,
              singlePrice: Math.round((value + diff) * 100) / 100,
            };
          }
          return { ...s, [field]: value };
        }),
      };
    });
  };

  const handleRecalcBasePrice = async () => {
    if (!draft.templateId) {
      toast.warning('请先选择模板');
      return;
    }
    const currentTitle = draft.title;
    setRepricing(true);
    try {
      const next = await api.applyTemplate(draft.id, {
        templateId: draft.templateId,
        preserveCustomTitle: true,
        baseGroupPrice: draft.baseGroupPrice,
        resetVariantRules: false,
      });
      lastSavedJsonRef.current = JSON.stringify(next);
      setDraft({ ...structuredClone(next), title: currentTitle });
      onUpdated(next);
      toast.success('已按基准价重算全部 SKU（标题已保留）');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setRepricing(false);
    }
  };

  const applyBatchAdjust = () => {
    const priceNum = batchPriceVal.trim() !== '' ? Number(batchPriceVal) : null;
    const stockNum = batchStockVal.trim() !== '' ? Number(batchStockVal) : null;
    if (priceNum === null && stockNum === null) {
      toast.warning('请输入要调整的价格或库存数值');
      return;
    }
    const idSet = new Set(filteredSkus.filter((s) => s.enabled).map((s) => s.id));
    if (idSet.size === 0) {
      toast.warning('当前筛选下没有已启用的 SKU');
      return;
    }
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        skus: prev.skus.map((s) => {
          if (!idSet.has(s.id)) return s;
          let nextGroup = s.groupPrice;
          let nextSingle = s.singlePrice;
          if (priceNum !== null && Number.isFinite(priceNum)) {
            const diff = Math.max(0.01, s.singlePrice - s.groupPrice);
            if (batchMode === 'set' && priceNum > 0) {
              nextGroup = priceNum;
            } else if (batchMode === 'delta') {
              nextGroup = Math.max(
                0.01,
                Math.round((s.groupPrice + priceNum) * 100) / 100,
              );
            } else if (batchMode === 'ending') {
              const frac =
                priceNum >= 1
                  ? (priceNum % 10) / 10
                  : Math.max(0, Math.min(0.99, priceNum));
              nextGroup = Math.max(
                0.01,
                Math.round((Math.floor(s.groupPrice) + frac) * 100) / 100,
              );
            }
            nextSingle = Math.round((nextGroup + diff) * 100) / 100;
          }
          const nextStock =
            stockNum !== null && Number.isFinite(stockNum) && stockNum >= 0
              ? Math.round(stockNum)
              : s.stock;
          return {
            ...s,
            groupPrice: nextGroup,
            singlePrice: nextSingle,
            stock: nextStock,
          };
        }),
      };
    });
    toast.success(`已应用到 ${idSet.size} 条启用 SKU（按 Ctrl+S 保存）`);
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colKey: string,
  ) => {
    // 中文输入法组词选词阶段按 Enter 不触发跳行
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      skuInputRefs.current.get(`${rowIdx + 1}:${colKey}`)?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      skuInputRefs.current.get(`${rowIdx - 1}:${colKey}`)?.focus();
    }
  };

  const handleSkipForLater = async () => {
    if (!draft) return;
    setSkippedIds((prev) => new Set(prev).add(draft.id));
    toast.info(`已标记「${draft.styleCode}」稍后处理`);
    if (index + 1 < itemIds.length) {
      await goIndex(index + 1);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#F3F4F6] flex flex-col animate-fade-in">
      {/* Studio Top Bar + Progress Hairline */}
      <header className="relative h-14 bg-white border-b border-slate-200/80 px-5 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-semibold shrink-0">
            专注审款
          </span>
          <span className="text-xs font-semibold text-slate-600 tabular-nums shrink-0">
            {index + 1} / {itemIds.length}
          </span>
          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-xs font-semibold shrink-0">
            {draft.styleCode}
          </span>
          <span className="font-semibold text-sm text-slate-900 truncate max-w-xs">
            {draft.name}
          </span>
          <ProductStatusBadge status={draft.status} />
          {skippedIds.has(draft.id) && (
            <span className="px-2 py-0.5 rounded-md bg-[#eef1f6] text-[#455568] text-xs font-medium shrink-0">
              稍后处理
            </span>
          )}
          {skippedIds.size > 0 && !skippedIds.has(draft.id) && (
            <span className="text-xs text-[#54657a] shrink-0 hidden md:inline">
              已跳过 {skippedIds.size} 款
            </span>
          )}
          {isDirty && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-medium shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              未保存
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => void goIndex(index - 1)}
              disabled={index === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-35"
              title="上一款 (←)"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              上一款
            </button>
            <button
              type="button"
              onClick={() => void goIndex(index + 1)}
              disabled={index >= itemIds.length - 1}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-35"
              title="下一款 (→)"
            >
              下一款
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleSkipForLater()}
            className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium"
            title="跳过当前款并标记为稍后处理"
          >
            <SkipForward className="w-3.5 h-3.5 text-[#54657a]" />
            稍后处理
          </button>

          <button
            type="button"
            onClick={() =>
              void saveDraft().then((s) => {
                if (s) toast.success(`已保存「${s.styleCode}」`);
              })
            }
            disabled={saving || !isDirty}
            className="btn-dark inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium disabled:opacity-40"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? '保存中...' : '保存'}
          </button>

          <button
            type="button"
            onClick={() => void handleSaveAndPush()}
            disabled={pushing || !targetShopId || isBusyQueue}
            className="btn-primary inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-45"
          >
            {pushing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Rocket className="w-3.5 h-3.5" />
            )}
            {pushing
              ? '提交中...'
              : isBusyQueue
                ? '处理中'
                : index + 1 < itemIds.length
                  ? '加入队列并下一款'
                  : '加入草稿队列'}
          </button>

          <button
            type="button"
            onClick={() => void handleClose()}
            className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium"
            title="退出专注审款 (Esc)"
          >
            <X className="w-4 h-4" />
            退出
          </button>
        </div>

        {/* Overall review progress bar */}
        <div className="absolute left-0 right-0 bottom-0 h-[2px] bg-slate-100">
          <div
            className="h-full bg-[#e02e24] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      {/* Split Workspace */}
      <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Visual Inspection */}
        <div className="lg:col-span-5 overflow-y-auto p-5 space-y-4 border-r border-slate-200/80 bg-[#ECEEF1]/55">
          <div className="card-surface p-4 space-y-3">
            <div className="aspect-square bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-center overflow-hidden relative p-3">
              {heroImage ? (
                <img
                  src={fileUrl(heroImage.processedPath || heroImage.originalPath)}
                  alt={heroImage.fileName}
                  className="max-w-full max-h-full object-contain rounded-lg shadow-xs"
                />
              ) : (
                <div className="text-slate-400 text-xs flex flex-col items-center gap-2">
                  <ImageIcon className="w-8 h-8" />
                  暂无主图
                </div>
              )}
              {heroImage && (
                <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-md bg-slate-900/75 text-white text-xs font-medium tabular-nums">
                  {heroImage.tag} · {heroImage.processedWidth || heroImage.width}×
                  {heroImage.processedHeight || heroImage.height}
                </span>
              )}
            </div>

            {allGallery.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {allGallery.map((img, i) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setActiveImgIdx(i)}
                    className={`relative w-14 h-14 rounded-lg overflow-hidden shrink-0 border-2 bg-white transition-all ${
                      i === activeImgIdx
                        ? 'border-[#e02e24] ring-2 ring-[#e02e24]/20'
                        : 'border-slate-200 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={fileUrl(img.processedPath || img.originalPath)}
                      alt={img.fileName}
                      className="w-full h-full object-contain"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="card-surface p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800">
                第一规格：款式开关（点击启停对应全机型）
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">
                {draft.variants.filter((v) => v.enabled).length}/{draft.variants.length} 启用
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {draft.variants.map((v) => (
                <div
                  key={v.id}
                  onClick={() => toggleVariantEnabled(v.id)}
                  className={`p-2 rounded-xl border text-left flex items-center gap-2 cursor-pointer transition-all ${
                    v.enabled
                      ? 'bg-white border-slate-200 hover:border-slate-300'
                      : 'bg-slate-100/80 border-slate-200 opacity-55'
                  }`}
                >
                  {v.imagePath ? (
                    <img
                      src={fileUrl(v.imagePath)}
                      alt={v.name}
                      className="w-10 h-10 rounded-lg object-contain bg-white border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                      <ImageIcon className="w-4 h-4 text-slate-400" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {v.name}
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      {v.code} {v.priceDelta ? `+¥${v.priceDelta}` : ''}
                    </div>
                  </div>
                  <AppCheckbox
                    tone="emerald"
                    size="sm"
                    checked={v.enabled}
                    onChange={() => toggleVariantEnabled(v.id)}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Fast Editing Console */}
        <div className="lg:col-span-7 overflow-y-auto p-5 space-y-4">
          {(preflight.errors.length > 0 || preflight.warnings.length > 0) && (
            <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-1">
              {preflight.errors.map((err, i) => (
                <div key={`e-${i}`} className="text-rose-700 font-medium flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {err}
                </div>
              ))}
              {preflight.warnings.map((w, i) => (
                <div key={`w-${i}`} className="text-amber-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  {w}
                </div>
              ))}
            </div>
          )}

          <div className="card-surface p-4 space-y-3.5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  拼多多商品标题
                </label>
                <div className="flex items-center gap-3">
                  <span
                    className={`text-xs font-medium tabular-nums ${
                      titleStats.isOver
                        ? 'text-rose-600 font-semibold'
                        : titleStats.isNear
                          ? 'text-amber-700'
                          : 'text-slate-600'
                    }`}
                  >
                    {titleStats.units} / {titleStats.maxUnits} 字符（{titleStats.remainingLabel}）
                  </span>
                  {titleStats.isOver && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraft({ ...draft, title: compactPddTitle(draft.title, 60) });
                        toast.info('已智能精简至 60 字符以内');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-700 hover:bg-rose-200 text-xs font-semibold"
                    >
                      <Scissors className="w-3 h-3" />
                      精简
                    </button>
                  )}
                  {activeTpl && (
                    <button
                      type="button"
                      onClick={() => {
                        const prevTitle = draft.title;
                        setDraft({
                          ...draft,
                          title: renderTemplateTitlePreview(
                            activeTpl,
                            draft.name,
                            draft.styleCode,
                          ),
                        });
                        toast.info('已按模板重生成标题预览（保存后生效）', {
                          actionLabel: '撤销',
                          onAction: () =>
                            setDraft((cur) => (cur ? { ...cur, title: prevTitle } : cur)),
                        });
                      }}
                      className="inline-flex items-center gap-1 text-xs text-[#215b97] hover:underline font-medium"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      按模板重生成
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className={`input-base w-full px-3.5 py-2 text-sm ${
                  titleStats.isOver ? 'border-rose-300 bg-rose-50/25' : ''
                }`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  目标推送店铺
                </label>
                <select
                  value={draft.targetShopId || ''}
                  onChange={(e) =>
                    setDraft({ ...draft, targetShopId: e.target.value || null })
                  }
                  className="select-base w-full pl-2.5 py-1.5 text-xs"
                >
                  <option value="">-- 按工作台默认店铺 --</option>
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  套用模板
                </label>
                <select
                  value={draft.templateId || ''}
                  onChange={async (e) => {
                    const tplId = e.target.value;
                    if (!tplId) return;
                    const ok = await confirm({
                      title: '切换模板确认',
                      description:
                        '切换模板将按新模板重算全部双规格 SKU 定价（保留当前标题），是否继续？',
                      confirmLabel: '确认重算',
                      cancelLabel: '取消',
                    });
                    if (!ok) return;
                    try {
                      const next = await api.applyTemplate(draft.id, {
                        templateId: tplId,
                        preserveCustomTitle: true,
                        baseGroupPrice: draft.baseGroupPrice,
                        resetVariantRules: true,
                      });
                      setDraft(structuredClone(next));
                      lastSavedJsonRef.current = JSON.stringify(next);
                      onUpdated(next);
                      toast.success('已按新模板重算 SKU 矩阵');
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="select-base w-full pl-2.5 py-1.5 text-xs"
                >
                  <option value="">-- 请选择模板 --</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  本款基准拼单价
                </label>
                <div className="flex gap-1.5">
                  <NumberInput
                    allowEmpty
                    min={0.01}
                    step="0.1"
                    placeholder="沿用模板"
                    value={draft.baseGroupPrice}
                    onChange={(val) => setDraft({ ...draft, baseGroupPrice: val })}
                    className="input-base w-full px-2.5 py-1.5 text-xs"
                  />
                  {draft.templateId && (
                    <button
                      type="button"
                      disabled={repricing}
                      onClick={() => void handleRecalcBasePrice()}
                      className="btn-secondary px-2.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap"
                      title="按基准价重算所有 SKU（保留标题）"
                    >
                      {repricing ? '重算中' : '重算'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Batch SKU Bar + Excel-like SKU Matrix */}
          <div className="card-surface overflow-hidden">
            <div className="p-3 border-b border-slate-200/80 bg-slate-50/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <input
                    type="text"
                    placeholder="过滤款式或机型..."
                    value={skuFilter}
                    onChange={(e) => setSkuFilter(e.target.value)}
                    className="input-base px-2.5 py-1 text-xs w-44"
                  />
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                    <AppCheckbox
                      size="sm"
                      checked={syncSinglePrice}
                      onChange={() => setSyncSinglePrice((v) => !v)}
                    />
                    <Link2 className="w-3 h-3 text-slate-500" />
                    联动单买价
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={batchMode}
                    onChange={(e) =>
                      setBatchMode(e.target.value as 'set' | 'delta' | 'ending')
                    }
                    className="select-base pl-2 py-1 text-xs"
                  >
                    <option value="delta">涨/降 (±¥)</option>
                    <option value="set">固定拼单价</option>
                    <option value="ending">尾数美化</option>
                  </select>
                  <input
                    type="number"
                    step="0.1"
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder={
                      batchMode === 'delta'
                        ? '+2/-1'
                        : batchMode === 'ending'
                          ? '0.9'
                          : '价格'
                    }
                    value={batchPriceVal}
                    onChange={(e) => setBatchPriceVal(e.target.value)}
                    className="input-base px-2 py-1 text-xs w-20 tabular-nums"
                  />
                  <input
                    type="number"
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder="库存"
                    value={batchStockVal}
                    onChange={(e) => setBatchStockVal(e.target.value)}
                    className="input-base px-2 py-1 text-xs w-18 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={applyBatchAdjust}
                    className="btn-dark px-2.5 py-1 rounded-lg text-xs font-medium"
                  >
                    批量应用
                  </button>
                </div>
              </div>
            </div>

            <div className="max-h-[420px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 text-slate-600 sticky top-0 z-10 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3 w-12">
                      <AppCheckbox
                        size="sm"
                        checked={allFilteredEnabled}
                        indeterminate={someFilteredEnabled}
                        onChange={toggleAllFiltered}
                        title="全选 / 取消全选"
                      />
                    </th>
                    <th className="py-2 px-3">款式</th>
                    <th className="py-2 px-3">机型</th>
                    <th className="py-2 px-3 w-26">拼单价(¥)</th>
                    <th className="py-2 px-3 w-26">单买价(¥)</th>
                    <th className="py-2 px-3 w-22">库存</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredSkus.map((sku, rIdx) => {
                    const badPrice = preflight.invertedPriceSkuIds.has(sku.id);
                    const explanation = explainSkuPrice({
                      sku,
                      product: draft,
                      template: activeTpl,
                      priceTemplate: activePriceTpl,
                      models,
                    });
                    const showExplain = explainSkuId === sku.id;
                    return (
                      <tr
                        key={sku.id}
                        className={
                          !sku.enabled
                            ? 'bg-slate-50 opacity-50'
                            : badPrice
                              ? 'bg-rose-50/45'
                              : ''
                        }
                      >
                        <td className="py-1.5 px-3">
                          <AppCheckbox
                            size="sm"
                            checked={sku.enabled}
                            onChange={() =>
                              updateSkuField(sku.id, 'enabled', !sku.enabled)
                            }
                          />
                        </td>
                        <td className="py-1.5 px-3 font-medium text-[#182336]">
                          {sku.variantName}
                        </td>
                        <td className="py-1.5 px-3 text-[#54657a]">
                          <div>{sku.modelName}</div>
                          {showExplain && (
                            <div className="mt-1 p-2 rounded-lg bg-[#f4f6f9] border border-[#dce3ea] text-[11px] text-[#182336] space-y-0.5">
                              <div className="font-semibold">
                                当前拼单价 ¥{explanation.finalGroupPrice.toFixed(2)}
                              </div>
                              {explanation.lines.map((ln, idx) => (
                                <div
                                  key={idx}
                                  className="flex items-center justify-between gap-2 text-[#54657a]"
                                >
                                  <span>{ln.label}</span>
                                  <span className="tabular-nums font-medium text-[#182336]">
                                    {idx === 0
                                      ? `¥${ln.amount.toFixed(2)}`
                                      : `${ln.amount >= 0 ? '+' : '-'}¥${Math.abs(ln.amount).toFixed(2)}`}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 px-3">
                          <div className="flex items-center gap-1">
                            <NumberInput
                              ref={(el) => {
                                if (el) skuInputRefs.current.set(`${rIdx}:group`, el);
                                else skuInputRefs.current.delete(`${rIdx}:group`);
                              }}
                              step="0.1"
                              min={0.01}
                              value={sku.groupPrice}
                              onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'group')}
                              onChange={(val) =>
                                updateSkuField(sku.id, 'groupPrice', val ?? 0)
                              }
                              className={`w-full px-2 py-1 border rounded-lg focus:outline-none focus:border-[#26598b] ${
                                badPrice ? 'border-[#c52b22] bg-white' : 'border-[#cfd6de]'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setExplainSkuId(showExplain ? null : sku.id)
                              }
                              title={explanation.summaryText}
                              className={`p-1 rounded text-[#54657a] hover:text-[#215b97] shrink-0 ${
                                showExplain ? 'bg-[#e6f2ff] text-[#145f9a]' : ''
                              }`}
                            >
                              <Info className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="py-1.5 px-3">
                          <NumberInput
                            ref={(el) => {
                              if (el) skuInputRefs.current.set(`${rIdx}:single`, el);
                              else skuInputRefs.current.delete(`${rIdx}:single`);
                            }}
                            step="0.1"
                            min={0.01}
                            value={sku.singlePrice}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'single')}
                            onChange={(val) =>
                              updateSkuField(sku.id, 'singlePrice', val ?? 0)
                            }
                            className={`w-full px-2 py-1 border rounded-lg focus:outline-none focus:border-slate-900 ${
                              badPrice ? 'border-rose-400 bg-white' : 'border-slate-200'
                            }`}
                          />
                        </td>
                        <td className="py-1.5 px-3">
                          <NumberInput
                            ref={(el) => {
                              if (el) skuInputRefs.current.set(`${rIdx}:stock`, el);
                              else skuInputRefs.current.delete(`${rIdx}:stock`);
                            }}
                            integer
                            min={0}
                            value={sku.stock}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'stock')}
                            onChange={(val) =>
                              updateSkuField(sku.id, 'stock', val ?? 0)
                            }
                            className="w-full px-2 py-1 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Keyboard Hints */}
      <footer className="h-9 bg-white border-t border-slate-200/80 px-5 flex items-center justify-between text-xs text-slate-500 shrink-0">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px]">
              ← / →
            </kbd>{' '}
            切款
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px]">
              Enter
            </kbd>{' '}
            跳下一行
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px]">
              Ctrl+S
            </kbd>{' '}
            保存
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px]">
              Ctrl+Enter
            </kbd>{' '}
            保存并推送
          </span>
        </div>
        <span>按 Esc 退出专注审款</span>
      </footer>
    </div>
  );
}
