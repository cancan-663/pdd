import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  RefreshCw,
  Wand2,
  CheckCircle2,
  AlertTriangle,
  Save,
  Image as ImageIcon,
  Rocket,
  Check,
  ZoomIn,
} from 'lucide-react';
import type {
  CaseTemplate,
  ImageAsset,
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
  product: ProductItem | null;
  templates: CaseTemplate[];
  shops: Shop[];
  onClose: () => void;
  onUpdated: (item: ProductItem) => void;
  onPushSingle: (product: ProductItem, shopId: string) => Promise<void>;
}

export function ProductDetailDrawer({
  product,
  templates,
  shops,
  onClose,
  onUpdated,
  onPushSingle,
}: Props) {
  const toast = useToast();
  const confirm = useConfirm();

  const [draft, setDraft] = useState<ProductItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [activeTab, setActiveTab] = useState<'sku' | 'images' | 'attrs'>('sku');
  const [skuFilter, setSkuFilter] = useState('');
  const [batchMode, setBatchMode] = useState<'delta' | 'set'>('delta');
  const [batchGroupPrice, setBatchGroupPrice] = useState('');
  const [batchStock, setBatchStock] = useState('');
  const [previewImage, setPreviewImage] = useState<ImageAsset | null>(null);

  const lastSavedSnapshotRef = useRef<string>('');
  const currentIdRef = useRef<string | null>(null);
  const skuInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  useEffect(() => {
    if (!product) {
      currentIdRef.current = null;
      lastSavedSnapshotRef.current = '';
      setDraft(null);
      setPreviewImage(null);
      return;
    }

    if (currentIdRef.current !== product.id) {
      currentIdRef.current = product.id;
      const cloned = structuredClone(product);
      setDraft(cloned);
      lastSavedSnapshotRef.current = JSON.stringify(cloned);
      setSkuFilter('');
      setPreviewImage(null);
    } else {
      // 同一商品因后台轮询更新状态时，只同步服务端状态与错误字段，不覆盖用户正在编辑的草稿
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              status: product.status,
              lastTaskId: product.lastTaskId,
              lastError: product.lastError,
              pddDraftUrl: product.pddDraftUrl,
            }
          : prev,
      );
    }
  }, [product]);

  const isDirty = useMemo(() => {
    if (!draft) return false;
    return JSON.stringify(draft) !== lastSavedSnapshotRef.current;
  }, [draft]);

  const handleSave = useCallback(async (): Promise<ProductItem | null> => {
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
      lastSavedSnapshotRef.current = JSON.stringify(saved);
      onUpdated(saved);
      toast.success('已保存商品标题与 SKU 修改');
      return saved;
    } catch (err) {
      toast.error(
        `保存失败: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    } finally {
      setSaving(false);
    }
  }, [draft, onUpdated, toast]);

  const requestClose = useCallback(async () => {
    if (previewImage) {
      setPreviewImage(null);
      return;
    }
    if (isDirty) {
      const ok = await confirm({
        title: '放弃未保存的修改？',
        description: `当前商品「${draft?.styleCode}」有未保存的编辑内容，直接关闭将丢失本次改动。`,
        confirmLabel: '不保存直接关闭',
        cancelLabel: '继续编辑',
        tone: 'danger',
      });
      if (!ok) return;
    }
    onClose();
  }, [previewImage, isDirty, confirm, draft?.styleCode, onClose]);

  // 键盘快捷键：Esc 关闭，Ctrl+S 保存
  useEffect(() => {
    if (!draft) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void requestClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draft, requestClose, handleSave]);

  if (!draft) return null;

  const activeSkuCount = draft.skus.filter((s) => s.enabled).length;
  const titleStats = calcPddTitleUnits(draft.title);
  const targetShopId = draft.targetShopId || shops[0]?.id || '';

  const handlePushAfterSave = async () => {
    if (!targetShopId) {
      toast.warning('请先选择目标推送店铺');
      return;
    }
    setPushing(true);
    try {
      const payloadProduct = isDirty ? await handleSave() : draft;
      if (!payloadProduct) return;
      await onPushSingle(payloadProduct, targetShopId);
    } finally {
      setPushing(false);
    }
  };

  const handleApplyTemplate = async (
    templateId: string,
    skipConfirm = false,
  ) => {
    if (!templateId) return;
    if (!skipConfirm && isDirty) {
      const ok = await confirm({
        title: '套用新模板并重算？',
        description:
          '套用或重算模板将按规则刷新商品标题及双规格 SKU 价格矩阵，当前未保存的手动调整会被覆盖。',
        confirmLabel: '确认套用重算',
        cancelLabel: '取消',
      });
      if (!ok) return;
    }
    setBusyAction('apply-tpl');
    try {
      const next = await api.applyTemplate(draft.id, {
        templateId,
        preserveCustomTitle: false,
        baseGroupPrice: draft.baseGroupPrice,
      });
      setDraft(next);
      lastSavedSnapshotRef.current = JSON.stringify(next);
      onUpdated(next);
      toast.success('已按模板重算标题和全部双规格 SKU');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction('');
    }
  };

  const handleReprocessImages = async () => {
    setBusyAction('reimg');
    try {
      const next = await api.reprocessImages(draft.id);
      setDraft(next);
      lastSavedSnapshotRef.current = JSON.stringify(next);
      onUpdated(next);
      toast.success('已完成图片合规检查与自动优化');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction('');
    }
  };

  const handleRebuildTitle = async () => {
    setBusyAction('title');
    try {
      const next = await api.rebuildTitle(draft.id);
      setDraft((prev) => (prev ? { ...prev, title: next.title } : prev));
      toast.info('已按模板规则重新生成标题（请点击保存生效）');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction('');
    }
  };

  const toggleVariantEnabled = (variantId: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const current = prev.variants.find((v) => v.id === variantId);
      if (!current) return prev;
      const nextEnabled = !current.enabled;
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

  const filteredSkus = draft.skus.filter((s) => {
    if (!skuFilter.trim()) return true;
    return `${s.variantName} ${s.modelName} ${s.skuCode}`
      .toLowerCase()
      .includes(skuFilter.toLowerCase());
  });

  const allFilteredSkusEnabled =
    filteredSkus.length > 0 && filteredSkus.every((s) => s.enabled);

  const toggleAllFilteredSkus = () => {
    const filteredIds = new Set(filteredSkus.map((s) => s.id));
    const nextEnabled = !allFilteredSkusEnabled;
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        skus: prev.skus.map((s) =>
          filteredIds.has(s.id) ? { ...s, enabled: nextEnabled } : s,
        ),
      };
    });
  };

  const applyBatchPriceAndStock = () => {
    const priceRaw = batchGroupPrice.trim();
    const stockRaw = batchStock.trim();
    const p = priceRaw !== '' ? Number(priceRaw) : null;
    const st = stockRaw !== '' ? Number(stockRaw) : null;

    if (p === null && st === null) {
      toast.warning('请先输入调价数值或批量库存');
      return;
    }

    const matchIds = new Set(
      filteredSkus.filter((s) => s.enabled).map((s) => s.id),
    );
    if (matchIds.size === 0) {
      toast.warning('当前筛选下没有已启用的 SKU');
      return;
    }

    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        skus: prev.skus.map((s) => {
          if (!matchIds.has(s.id)) return s;
          let nextGroup = s.groupPrice;
          let nextSingle = s.singlePrice;
          const diff = Math.max(0, s.singlePrice - s.groupPrice);

          if (p !== null && !Number.isNaN(p)) {
            if (batchMode === 'set' && p > 0) {
              nextGroup = p;
              nextSingle = Math.round((nextGroup + diff) * 100) / 100;
            } else if (batchMode === 'delta') {
              nextGroup = Math.max(
                0.01,
                Math.round((s.groupPrice + p) * 100) / 100,
              );
              nextSingle = Math.round((nextGroup + diff) * 100) / 100;
            }
          }

          return {
            ...s,
            groupPrice: nextGroup,
            singlePrice: nextSingle,
            stock:
              st !== null && !Number.isNaN(st) && st >= 0 ? st : s.stock,
          };
        }),
      };
    });
    toast.success(`已批量调整 ${matchIds.size} 条启用 SKU（记得按 Ctrl+S 保存）`);
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colKey: string,
  ) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const target = skuInputRefs.current.get(`${rowIdx + 1}:${colKey}`);
      target?.focus();
      target?.select();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const target = skuInputRefs.current.get(`${rowIdx - 1}:${colKey}`);
      target?.focus();
      target?.select();
    }
  };

  const isBusyQueue = draft.status === 'queued' || draft.status === 'running';

  return (
    <div
      onClick={() => void requestClose()}
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[2px] animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl bg-white h-full shadow-[-20px_0_60px_-15px_rgba(15,23,42,0.22)] flex flex-col animate-drawer-in"
      >
        {/* Sticky Glass Header */}
        <div className="px-6 py-4 border-b border-slate-200/80 flex items-center justify-between bg-white/90 backdrop-blur-md shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 text-xs font-mono font-semibold">
              {draft.styleCode}
            </span>
            <h2 className="text-base font-semibold text-slate-900 truncate">
              {draft.name}
            </h2>
            <ProductStatusBadge status={draft.status} />
            {isDirty && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-medium whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                未保存修改
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || !isDirty}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-40 transition-colors"
              title="快捷键 Ctrl+S"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? '保存中...' : '保存修改'}
            </button>
            <button
              type="button"
              onClick={() => void handlePushAfterSave()}
              disabled={!targetShopId || pushing || isBusyQueue}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#e02e24] text-white text-xs font-semibold hover:bg-[#c8231a] disabled:opacity-45 shadow-xs transition-colors"
              title={isDirty ? '将自动先保存修改再加入草稿箱队列' : ''}
            >
              <Rocket className="w-3.5 h-3.5" />
              {pushing
                ? '提交中...'
                : isBusyQueue
                  ? '队列处理中'
                  : isDirty
                    ? '保存并推草稿箱'
                    : '推入草稿箱'}
            </button>
            <button
              type="button"
              onClick={() => void requestClose()}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              title="关闭 (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {draft.lastError && (
            <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs leading-relaxed">
              <strong>上次执行异常：</strong>
              {draft.lastError}
            </div>
          )}

          {/* Core Info */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 card-inset p-4">
            <div className="md:col-span-3">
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
                          ? 'text-amber-600'
                          : 'text-slate-500'
                    }`}
                  >
                    等效 {titleStats.units} / {titleStats.maxUnits} 字符（约{' '}
                    {Math.ceil(titleStats.units / 2)} 汉字）
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleRebuildTitle()}
                    disabled={busyAction === 'title' || !draft.templateId}
                    className="inline-flex items-center gap-1 text-xs text-sky-600 hover:text-sky-800 font-medium disabled:opacity-40"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    按模板重生成标题
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className={`w-full px-3.5 py-2 rounded-xl border bg-white text-sm focus:outline-none focus:ring-2 ${
                  titleStats.isOver
                    ? 'border-rose-300 focus:ring-rose-500/25'
                    : 'border-slate-300 focus:ring-slate-900/15'
                }`}
              />
              <div className="h-1 w-full bg-slate-200/70 rounded-full mt-2 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    titleStats.isOver
                      ? 'bg-rose-500'
                      : titleStats.isNear
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  }`}
                  style={{
                    width: `${Math.min(100, (titleStats.units / titleStats.maxUnits) * 100)}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                套用手机壳模板
              </label>
              <select
                value={draft.templateId || ''}
                onChange={(e) => void handleApplyTemplate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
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
                目标推送店铺
              </label>
              <select
                value={draft.targetShopId || ''}
                onChange={(e) =>
                  setDraft({ ...draft, targetShopId: e.target.value || null })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
              >
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                本款基准拼单价（留空按模板）
              </label>
              <div className="flex gap-2">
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
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs tabular-nums"
                />
                {draft.templateId && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleApplyTemplate(draft.templateId!, true)
                    }
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium hover:bg-slate-100 whitespace-nowrap"
                  >
                    重算价格
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div className="border-b border-slate-200 flex gap-6">
            <button
              type="button"
              onClick={() => setActiveTab('sku')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors tabular-nums ${
                activeTab === 'sku'
                  ? 'border-[#e02e24] text-[#e02e24]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              双规格 SKU 矩阵（{activeSkuCount}/{draft.skus.length}）
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('images')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors tabular-nums ${
                activeTab === 'images'
                  ? 'border-[#e02e24] text-[#e02e24]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              图片合规与预览（{draft.imageCheckSummary.total} 张）
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('attrs')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors ${
                activeTab === 'attrs'
                  ? 'border-[#e02e24] text-[#e02e24]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              源文件夹与运营备注
            </button>
          </div>

          {activeTab === 'sku' && (
            <div className="space-y-4">
              {/* Interactive First Spec: Variants */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold text-slate-800">
                    第一规格：款式 / 图案（{draft.variants.length} 种，点击卡片可一键启停该款全机型）
                  </h3>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    已启用 {draft.variants.filter((v) => v.enabled).length} 款
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                  {draft.variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => toggleVariantEnabled(v.id)}
                      className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                        v.enabled
                          ? 'bg-white border-slate-200 hover:border-slate-300 shadow-2xs'
                          : 'bg-slate-100/80 border-slate-200 opacity-55'
                      }`}
                    >
                      {v.imagePath ? (
                        <img
                          src={fileUrl(v.imagePath)}
                          alt={v.name}
                          className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                          <ImageIcon className="w-4 h-4 text-slate-400" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-800 truncate">
                          {v.name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {v.code} {v.priceDelta ? `(+¥${v.priceDelta})` : ''}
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

              {/* SKU Batch Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 card-inset p-3">
                <div className="relative">
                  <input
                    type="text"
                    placeholder="过滤款式、机型或编码（如 Pro Max / 磁吸）..."
                    value={skuFilter}
                    onChange={(e) => setSkuFilter(e.target.value)}
                    className="px-3 py-1.5 pr-7 rounded-lg border border-slate-300 bg-white text-xs w-64"
                  />
                  {skuFilter && (
                    <button
                      type="button"
                      onClick={() => setSkuFilter('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={batchMode}
                    onChange={(e) =>
                      setBatchMode(e.target.value as 'delta' | 'set')
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
                  >
                    <option value="delta">保留差价 · 整体涨/降 (±¥)</option>
                    <option value="set">统一改为固定拼单价</option>
                  </select>
                  <input
                    type="number"
                    step="0.5"
                    placeholder={batchMode === 'delta' ? '如 +2 或 -1' : '固定价'}
                    value={batchGroupPrice}
                    onChange={(e) => setBatchGroupPrice(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs w-28 tabular-nums"
                  />
                  <input
                    type="number"
                    placeholder="批量库存"
                    value={batchStock}
                    onChange={(e) => setBatchStock(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs w-24 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={applyBatchPriceAndStock}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
                  >
                    应用到筛选启用项
                  </button>
                </div>
              </div>

              {/* SKU Matrix Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="max-h-[380px] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 text-slate-600 sticky top-0 z-10">
                      <tr>
                        <th className="py-2.5 px-3 w-14">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={allFilteredSkusEnabled}
                              onChange={toggleAllFilteredSkus}
                            />
                            <span>启用</span>
                          </label>
                        </th>
                        <th className="py-2.5 px-3">款式 / 颜色</th>
                        <th className="py-2.5 px-3">适用机型</th>
                        <th className="py-2.5 px-3 w-28">拼单价(¥)</th>
                        <th className="py-2.5 px-3 w-28">单买价(¥)</th>
                        <th className="py-2.5 px-3 w-24">库存</th>
                        <th className="py-2.5 px-3 w-44">商家编码</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredSkus.map((sku, rIdx) => (
                        <tr
                          key={sku.id}
                          className={sku.enabled ? '' : 'bg-slate-50 opacity-55'}
                        >
                          <td className="py-2 px-3">
                            <input
                              type="checkbox"
                              checked={sku.enabled}
                              onChange={(e) =>
                                updateSkuField(sku.id, 'enabled', e.target.checked)
                              }
                            />
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-800">
                            {sku.variantName}
                          </td>
                          <td className="py-2 px-3 text-slate-600">
                            {sku.modelName}
                          </td>
                          <td className="py-2 px-3">
                            <input
                              ref={(el) => {
                                if (el)
                                  skuInputRefs.current.set(`${rIdx}:group`, el);
                                else skuInputRefs.current.delete(`${rIdx}:group`);
                              }}
                              type="number"
                              step="0.1"
                              value={sku.groupPrice}
                              onKeyDown={(e) =>
                                handleCellKeyDown(e, rIdx, 'group')
                              }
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
                          <td className="py-2 px-3">
                            <input
                              ref={(el) => {
                                if (el)
                                  skuInputRefs.current.set(`${rIdx}:single`, el);
                                else skuInputRefs.current.delete(`${rIdx}:single`);
                              }}
                              type="number"
                              step="0.1"
                              value={sku.singlePrice}
                              onKeyDown={(e) =>
                                handleCellKeyDown(e, rIdx, 'single')
                              }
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
                          <td className="py-2 px-3">
                            <input
                              ref={(el) => {
                                if (el)
                                  skuInputRefs.current.set(`${rIdx}:stock`, el);
                                else skuInputRefs.current.delete(`${rIdx}:stock`);
                              }}
                              type="number"
                              value={sku.stock}
                              onKeyDown={(e) =>
                                handleCellKeyDown(e, rIdx, 'stock')
                              }
                              onChange={(e) =>
                                updateSkuField(
                                  sku.id,
                                  'stock',
                                  Number(e.target.value),
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-200 rounded tabular-nums focus:outline-none focus:border-slate-900"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={sku.skuCode}
                              onChange={(e) =>
                                updateSkuField(sku.id, 'skuCode', e.target.value)
                              }
                              className="w-full px-2 py-1 border border-slate-200 rounded font-mono focus:outline-none focus:border-slate-900"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="text-[11px] text-slate-400 text-right">
                小技巧：在拼单价、单买价、库存框内按 Enter 或 ↓ 可竖向连贯录下一行
              </div>
            </div>
          )}

          {activeTab === 'images' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 card-inset p-3.5">
                <div className="flex items-center gap-4 text-xs tabular-nums">
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                    <CheckCircle2 className="w-4 h-4" />
                    原图合规: {draft.imageCheckSummary.compliant}
                  </span>
                  <span className="inline-flex items-center gap-1 text-sky-700 font-medium">
                    <Wand2 className="w-4 h-4" />
                    自动合规修图: {draft.imageCheckSummary.fixed}
                  </span>
                  {draft.imageCheckSummary.errors > 0 && (
                    <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                      <AlertTriangle className="w-4 h-4" />
                      异常: {draft.imageCheckSummary.errors}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleReprocessImages()}
                  disabled={busyAction === 'reimg'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-xs font-medium hover:bg-slate-100"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {busyAction === 'reimg' ? '处理中...' : '重新检查并合规处理'}
                </button>
              </div>

              {draft.imageCheckSummary.warnings.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs space-y-1">
                  {draft.imageCheckSummary.warnings.map((w, idx) => (
                    <div key={idx}>• {w}</div>
                  ))}
                </div>
              )}

              <div>
                <h4 className="text-xs font-semibold text-slate-800 mb-2">
                  轮播主图（{draft.mainImages.length} 张 · 点击查看大图详情）
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {draft.mainImages.map((img) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setPreviewImage(img)}
                      className="group text-left border border-slate-200 rounded-xl p-2 bg-white space-y-1.5 hover:border-slate-300 hover:shadow-xs transition-all"
                    >
                      <div className="relative">
                        <img
                          src={fileUrl(img.processedPath || img.originalPath)}
                          alt={img.fileName}
                          className="w-full aspect-square object-contain bg-slate-50 rounded-lg border border-slate-100"
                        />
                        <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-1.5 right-1.5 p-1 rounded-md bg-slate-900/75 text-white">
                          <ZoomIn className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <div className="text-xs font-medium truncate text-slate-800">
                        {img.fileName}
                      </div>
                      <div className="text-[11px] text-slate-500 leading-snug">
                        {img.complianceNote || '未检查'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-800 mb-2">
                  详情图（{draft.detailImages.length} 张 · 点击查看大图详情）
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {draft.detailImages.map((img) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setPreviewImage(img)}
                      className="group text-left border border-slate-200 rounded-xl p-2 bg-white space-y-1.5 hover:border-slate-300 hover:shadow-xs transition-all"
                    >
                      <div className="relative">
                        <img
                          src={fileUrl(img.processedPath || img.originalPath)}
                          alt={img.fileName}
                          className="w-full h-36 object-contain bg-slate-50 rounded-lg border border-slate-100"
                        />
                        <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-1.5 right-1.5 p-1 rounded-md bg-slate-900/75 text-white">
                          <ZoomIn className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <div className="text-xs font-medium truncate text-slate-800">
                        {img.fileName}
                      </div>
                      <div className="text-[11px] text-slate-500 leading-snug">
                        {img.complianceNote || '未检查'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'attrs' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  本地素材源文件夹路径
                </label>
                <input
                  type="text"
                  readOnly
                  value={draft.sourceDir}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono text-slate-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  运营备注
                </label>
                <textarea
                  rows={4}
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Image Detail Lightbox */}
      {previewImage && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setPreviewImage(null);
          }}
          className="fixed inset-0 z-[60] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-6 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl w-full bg-white rounded-2xl p-4 shadow-2xl space-y-3 animate-pop-in"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 truncate">
                  {previewImage.fileName}
                </div>
                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                  原图：{previewImage.width}×{previewImage.height} (
                  {Math.round(previewImage.sizeBytes / 1024)}KB)
                  {previewImage.processedWidth &&
                    ` → 合规图：${previewImage.processedWidth}×${previewImage.processedHeight} (${Math.round((previewImage.processedSizeBytes || 0) / 1024)}KB)`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-auto bg-slate-50 rounded-xl border border-slate-200 p-3 flex justify-center">
              <img
                src={fileUrl(
                  previewImage.processedPath || previewImage.originalPath,
                )}
                alt={previewImage.fileName}
                className="max-h-[65vh] object-contain rounded-lg"
              />
            </div>
            <div className="text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-lg">
              {previewImage.complianceNote || '未检查'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
