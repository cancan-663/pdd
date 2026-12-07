import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Image as ImageIcon,
  Rocket,
  Save,
  Wand2,
  X,
} from 'lucide-react';
import type {
  CaseTemplate,
  ProductItem,
  ProductSku,
  Shop,
} from '@shared/types';
import { api, fileUrl } from '../api/client';
import { ProductStatusBadge } from './StatusBadge';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import { calcPddTitleUnits } from '../utils/format';

interface Props {
  items: ProductItem[];
  initialIndex: number;
  templates: CaseTemplate[];
  shops: Shop[];
  defaultShopId: string;
  onClose: () => void;
  onUpdated: (item: ProductItem) => void;
  onPushSingle: (item: ProductItem, shopId: string) => Promise<void>;
}

export function FocusReviewModal({
  items,
  initialIndex,
  templates,
  shops,
  defaultShopId,
  onClose,
  onUpdated,
  onPushSingle,
}: Props) {
  const toast = useToast();
  const confirm = useConfirm();
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(0, initialIndex), Math.max(0, items.length - 1)),
  );
  const currentItem = items[index] || null;
  const [draft, setDraft] = useState<ProductItem | null>(() =>
    currentItem ? structuredClone(currentItem) : null,
  );
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [batchMode, setBatchMode] = useState<'set' | 'delta'>('delta');
  const [batchPriceVal, setBatchPriceVal] = useState('');
  const [batchStockVal, setBatchStockVal] = useState('');
  const lastSavedJsonRef = useRef<string>(
    currentItem ? JSON.stringify(currentItem) : '',
  );
  const skuInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  useEffect(() => {
    if (!currentItem) return;
    setDraft(structuredClone(currentItem));
    lastSavedJsonRef.current = JSON.stringify(currentItem);
    setActiveImgIdx(0);
  }, [currentItem?.id]);

  const isDirty = useMemo(() => {
    if (!draft) return false;
    return JSON.stringify(draft) !== lastSavedJsonRef.current;
  }, [draft]);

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
      setDraft(saved);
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
        description: `当前款式「${draft?.styleCode}」修改尚未保存，确定放弃修改并退出专注模式吗？`,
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
      if (nextIdx < 0 || nextIdx >= items.length || nextIdx === index) return;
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
    [items.length, index, isDirty, confirm, draft?.styleCode],
  );

  const handleSaveAndPush = useCallback(async () => {
    if (!draft) return;
    const shopId = draft.targetShopId || defaultShopId || shops[0]?.id || '';
    if (!shopId) {
      toast.error('请先选择目标推送店铺');
      return;
    }
    setPushing(true);
    try {
      const saved = isDirty ? await saveDraft() : draft;
      if (!saved) return;
      await onPushSingle(saved, shopId);
      if (index + 1 < items.length) {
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
    toast,
    isDirty,
    saveDraft,
    onPushSingle,
    index,
    items.length,
    onClose,
  ]);

  // 快捷键支持：Esc 退出 / Ctrl+S 保存 / Ctrl+Enter 保存并推入草稿箱 / 左右箭头翻款
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void handleClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveDraft().then((saved) => {
          if (saved) toast.success(`已保存「${saved.styleCode}」`);
        });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleSaveAndPush();
        return;
      }
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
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
  }, [handleClose, saveDraft, handleSaveAndPush, goIndex, index, toast]);

  if (!draft) return null;

  const titleStats = calcPddTitleUnits(draft.title);
  const allGallery = [
    ...draft.mainImages.map((img) => ({
      ...img,
      tag: '主图',
    })),
    ...draft.detailImages.map((img) => ({
      ...img,
      tag: '详情图',
    })),
  ];
  const heroImage = allGallery[activeImgIdx] || allGallery[0];
  const targetShopId = draft.targetShopId || defaultShopId || shops[0]?.id || '';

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
        skus: prev.skus.map((s) =>
          s.id === skuId ? { ...s, [field]: value } : s,
        ),
      };
    });
  };

  const applyBatchAdjust = () => {
    const priceNum = batchPriceVal.trim() !== '' ? Number(batchPriceVal) : null;
    const stockNum = batchStockVal.trim() !== '' ? Number(batchStockVal) : null;
    if (priceNum === null && stockNum === null) {
      toast.warning('请输入要调整的价格或库存数值');
      return;
    }

    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        skus: prev.skus.map((s) => {
          if (!s.enabled) return s;
          let nextGroup = s.groupPrice;
          let nextSingle = s.singlePrice;
          if (priceNum !== null && !Number.isNaN(priceNum)) {
            const diff = Math.max(0, s.singlePrice - s.groupPrice);
            if (batchMode === 'set' && priceNum > 0) {
              nextGroup = priceNum;
              nextSingle = Math.round((nextGroup + diff) * 100) / 100;
            } else if (batchMode === 'delta') {
              nextGroup = Math.max(0.01, Math.round((s.groupPrice + priceNum) * 100) / 100);
              nextSingle = Math.round((nextGroup + diff) * 100) / 100;
            }
          }
          const nextStock =
            stockNum !== null && !Number.isNaN(stockNum) && stockNum >= 0
              ? stockNum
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
    toast.success('已应用到全部启用 SKU（记得按 Ctrl+S 保存）');
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colKey: string,
  ) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = skuInputRefs.current.get(`${rowIdx + 1}:${colKey}`);
      next?.focus();
      next?.select();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = skuInputRefs.current.get(`${rowIdx - 1}:${colKey}`);
      prev?.focus();
      prev?.select();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#F4F5F7] flex flex-col animate-fade-in">
      {/* Studio Top Bar */}
      <header className="h-14 bg-white border-b border-slate-200/80 px-5 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-semibold">
            专注审款
          </span>
          <span className="text-xs font-semibold text-slate-500 tabular-nums">
            第 {index + 1} / {items.length} 款
          </span>
          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-xs font-semibold">
            {draft.styleCode}
          </span>
          <span className="font-semibold text-sm text-slate-900 truncate max-w-xs">
            {draft.name}
          </span>
          <ProductStatusBadge status={draft.status} />
          {isDirty && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              未保存修改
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
              disabled={index >= items.length - 1}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-35"
              title="下一款 (→)"
            >
              下一款
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              void saveDraft().then((s) => {
                if (s) toast.success(`已保存「${s.styleCode}」修改`);
              })
            }
            disabled={saving || !isDirty}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-40"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? '保存中...' : '保存 (Ctrl+S)'}
          </button>

          <button
            type="button"
            onClick={() => void handleSaveAndPush()}
            disabled={pushing || !targetShopId}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#e02e24] text-white text-xs font-semibold hover:bg-[#c8231a] disabled:opacity-45 shadow-xs"
          >
            <Rocket className="w-3.5 h-3.5" />
            {pushing
              ? '提交中...'
              : index + 1 < items.length
                ? '保存并推草稿箱 → 下一款'
                : '保存并推入草稿箱'}
          </button>

          <button
            type="button"
            onClick={() => void handleClose()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-600 hover:bg-slate-50"
            title="退出专注模式 (Esc)"
          >
            <X className="w-4 h-4" />
            退出
          </button>
        </div>
      </header>

      {/* Split Workspace */}
      <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Visual Inspection */}
        <div className="lg:col-span-5 overflow-y-auto p-5 space-y-4 border-r border-slate-200/70 bg-white/50">
          <div className="card-surface p-3.5 space-y-3">
            <div className="aspect-square bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-center overflow-hidden relative">
              {heroImage ? (
                <img
                  src={fileUrl(heroImage.processedPath || heroImage.originalPath)}
                  alt={heroImage.fileName}
                  className="max-w-full max-h-full object-contain"
                />
              ) : (
                <div className="text-slate-400 text-xs flex flex-col items-center gap-2">
                  <ImageIcon className="w-8 h-8" />
                  暂无主图
                </div>
              )}
              {heroImage && (
                <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-slate-900/75 text-white text-[11px] font-medium">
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
                    className={`relative w-14 h-14 rounded-lg overflow-hidden shrink-0 border-2 transition-all ${
                      i === activeImgIdx
                        ? 'border-[#e02e24] ring-2 ring-[#e02e24]/20'
                        : 'border-slate-200 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={fileUrl(img.processedPath || img.originalPath)}
                      alt={img.fileName}
                      className="w-full h-full object-cover bg-slate-50"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Clickable Variants Toggle */}
          <div className="card-surface p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800">
                第一规格：款式开关（点击直接停用/启用对应全部机型）
              </h3>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {draft.variants.filter((v) => v.enabled).length}/{draft.variants.length} 启用
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {draft.variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => toggleVariantEnabled(v.id)}
                  className={`p-2 rounded-xl border text-left flex items-center gap-2 transition-all ${
                    v.enabled
                      ? 'bg-white border-slate-200 hover:border-slate-300 shadow-2xs'
                      : 'bg-slate-100/80 border-slate-200 opacity-55'
                  }`}
                >
                  {v.imagePath ? (
                    <img
                      src={fileUrl(v.imagePath)}
                      alt={v.name}
                      className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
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
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {v.code} {v.priceDelta ? `+¥${v.priceDelta}` : ''}
                    </div>
                  </div>
                  <span
                    className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                      v.enabled
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {v.enabled && <Check className="w-3 h-3" />}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Fast Editing Console */}
        <div className="lg:col-span-7 overflow-y-auto p-5 space-y-4">
          <div className="card-surface p-4 space-y-3.5">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  拼多多商品标题
                </label>
                <div className="flex items-center gap-3">
                  <span
                    className={`text-xs font-medium tabular-nums ${
                      titleStats.isOver
                        ? 'text-rose-600 font-semibold'
                        : titleStats.isNear
                          ? 'text-amber-600'
                          : 'text-slate-500'
                    }`}
                  >
                    等效 {titleStats.units} / {titleStats.maxUnits} 字符（约{' '}
                    {Math.ceil(titleStats.units / 2)} 汉字）
                  </span>
                  {draft.templateId && (
                    <button
                      type="button"
                      onClick={async () => {
                        const updated = await api.rebuildTitle(draft.id);
                        setDraft((prev) =>
                          prev ? { ...prev, title: updated.title } : prev,
                        );
                        toast.info('已按模板规则重生成标题');
                      }}
                      className="inline-flex items-center gap-1 text-xs text-sky-600 hover:text-sky-800 font-medium"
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
                className={`w-full px-3.5 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 ${
                  titleStats.isOver
                    ? 'border-rose-300 focus:ring-rose-500/30 bg-rose-50/30'
                    : 'border-slate-300 focus:ring-slate-900/20 bg-white'
                }`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  目标推送店铺
                </label>
                <select
                  value={targetShopId}
                  onChange={(e) =>
                    setDraft({ ...draft, targetShopId: e.target.value || null })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  套用模板
                </label>
                <select
                  value={draft.templateId || ''}
                  onChange={async (e) => {
                    const tplId = e.target.value;
                    if (!tplId) return;
                    if (isDirty) {
                      const ok = await confirm({
                        title: '切换模板确认',
                        description:
                          '切换模板将按新模板重算标题和全部双规格 SKU 定价，是否继续？',
                        confirmLabel: '确认重算',
                        cancelLabel: '取消',
                      });
                      if (!ok) return;
                    }
                    const next = await api.applyTemplate(draft.id, {
                      templateId: tplId,
                      preserveCustomTitle: false,
                      baseGroupPrice: draft.baseGroupPrice,
                    });
                    setDraft(next);
                    lastSavedJsonRef.current = JSON.stringify(next);
                    onUpdated(next);
                    toast.success('已按新模板重算 SKU 矩阵');
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  本款基准拼单价（留空按模板）
                </label>
                <input
                  type="number"
                  step="0.1"
                  placeholder="沿用模板默认"
                  value={draft.baseGroupPrice ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      baseGroupPrice: e.target.value
                        ? Number(e.target.value)
                        : null,
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Batch SKU Bar + Excel-like SKU Matrix */}
          <div className="card-surface overflow-hidden">
            <div className="p-3 border-b border-slate-200/80 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700">
                SKU 报价明细（按 Enter 竖向快速跳行输入）
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={batchMode}
                  onChange={(e) =>
                    setBatchMode(e.target.value as 'set' | 'delta')
                  }
                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  <option value="delta">整体涨/降 (±¥)</option>
                  <option value="set">统一改为固定价</option>
                </select>
                <input
                  type="number"
                  step="0.5"
                  placeholder={batchMode === 'delta' ? '+2 或 -1' : '拼单价'}
                  value={batchPriceVal}
                  onChange={(e) => setBatchPriceVal(e.target.value)}
                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs w-24 tabular-nums"
                />
                <input
                  type="number"
                  placeholder="批量库存"
                  value={batchStockVal}
                  onChange={(e) => setBatchStockVal(e.target.value)}
                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs w-20 tabular-nums"
                />
                <button
                  type="button"
                  onClick={applyBatchAdjust}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
                >
                  批量应用
                </button>
              </div>
            </div>

            <div className="max-h-[420px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 text-slate-600 sticky top-0 z-10 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3 w-10">启用</th>
                    <th className="py-2 px-3">款式</th>
                    <th className="py-2 px-3">机型</th>
                    <th className="py-2 px-3 w-24">拼单价(¥)</th>
                    <th className="py-2 px-3 w-24">单买价(¥)</th>
                    <th className="py-2 px-3 w-20">库存</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {draft.skus.map((sku, rIdx) => (
                    <tr
                      key={sku.id}
                      className={sku.enabled ? '' : 'bg-slate-50 opacity-50'}
                    >
                      <td className="py-1.5 px-3">
                        <input
                          type="checkbox"
                          checked={sku.enabled}
                          onChange={(e) =>
                            updateSkuField(sku.id, 'enabled', e.target.checked)
                          }
                        />
                      </td>
                      <td className="py-1.5 px-3 font-medium text-slate-800">
                        {sku.variantName}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {sku.modelName}
                      </td>
                      <td className="py-1.5 px-3">
                        <input
                          ref={(el) => {
                            if (el) skuInputRefs.current.set(`${rIdx}:group`, el);
                            else skuInputRefs.current.delete(`${rIdx}:group`);
                          }}
                          type="number"
                          step="0.1"
                          value={sku.groupPrice}
                          onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'group')}
                          onChange={(e) =>
                            updateSkuField(
                              sku.id,
                              'groupPrice',
                              Number(e.target.value),
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded tabular-nums focus:outline-none focus:border-slate-900"
                        />
                      </td>
                      <td className="py-1.5 px-3">
                        <input
                          ref={(el) => {
                            if (el) skuInputRefs.current.set(`${rIdx}:single`, el);
                            else skuInputRefs.current.delete(`${rIdx}:single`);
                          }}
                          type="number"
                          step="0.1"
                          value={sku.singlePrice}
                          onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'single')}
                          onChange={(e) =>
                            updateSkuField(
                              sku.id,
                              'singlePrice',
                              Number(e.target.value),
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded tabular-nums focus:outline-none focus:border-slate-900"
                        />
                      </td>
                      <td className="py-1.5 px-3">
                        <input
                          ref={(el) => {
                            if (el) skuInputRefs.current.set(`${rIdx}:stock`, el);
                            else skuInputRefs.current.delete(`${rIdx}:stock`);
                          }}
                          type="number"
                          value={sku.stock}
                          onKeyDown={(e) => handleCellKeyDown(e, rIdx, 'stock')}
                          onChange={(e) =>
                            updateSkuField(sku.id, 'stock', Number(e.target.value))
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded tabular-nums focus:outline-none focus:border-slate-900"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Keyboard Hints */}
      <footer className="h-9 bg-white border-t border-slate-200/80 px-5 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
        <div className="flex items-center gap-4">
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px]">
              ←
            </kbd>{' '}
            /{' '}
            <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px]">
              →
            </kbd>{' '}
            切换款式
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px]">
              Enter
            </kbd>{' '}
            表格跳下一行同列
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px]">
              Ctrl+S
            </kbd>{' '}
            保存
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px]">
              Ctrl+Enter
            </kbd>{' '}
            保存并推入草稿箱
          </span>
        </div>
        <span>按 Esc 退出专注审款</span>
      </footer>
    </div>
  );
}
