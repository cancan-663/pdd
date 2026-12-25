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
  ZoomIn,
  ExternalLink,
  Scissors,
  ArrowLeft,
  ArrowRight,
  Star,
  Trash2,
  FolderOpen,
  Copy,
  Pencil,
  Plus,
  Loader2,
  FolderSync,
  Link2,
  Info,
  Play,
} from 'lucide-react';
import type {
  AttributeTemplate,
  CaseTemplate,
  ColorApplyMode,
  ColorTemplate,
  DeviceModel,
  ImageAsset,
  ImageFitMode,
  PriceTemplate,
  ProductItem,
  ProductSku,
  ProductVariant,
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
  product: ProductItem | null;
  templates: CaseTemplate[];
  attributeTemplates: AttributeTemplate[];
  colorTemplates: ColorTemplate[];
  priceTemplates: PriceTemplate[];
  models?: DeviceModel[];
  shops: Shop[];
  onClose: () => void;
  onUpdated: (item: ProductItem) => void;
  onPushSingle: (product: ProductItem, shopId: string) => Promise<void>;
  onOpenDraft: (shopId?: string | null, url?: string | null) => Promise<void>;
}

const FIT_MODE_OPTIONS: Array<{ value: ImageFitMode; label: string }> = [
  { value: 'white', label: '非1:1 自动补白边' },
  { value: 'edge', label: '非1:1 取边缘主色填充' },
  { value: 'blur', label: '非1:1 模糊延展背景' },
  { value: 'cover', label: '非1:1 居中裁剪' },
];

type BatchPriceMode = 'delta' | 'set' | 'percent' | 'ending';

interface AttrRow {
  id: string;
  key: string;
  value: string;
}

export function ProductDetailDrawer({
  product,
  templates,
  attributeTemplates,
  colorTemplates,
  priceTemplates,
  models = [],
  shops,
  onClose,
  onUpdated,
  onPushSingle,
  onOpenDraft,
}: Props) {
  const toast = useToast();
  const confirm = useConfirm();

  const [draft, setDraft] = useState<ProductItem | null>(null);
  const [colorMode, setColorMode] = useState<ColorApplyMode>('match_existing');
  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [activeTab, setActiveTab] = useState<'sku' | 'images' | 'attrs'>('sku');
  const [skuFilter, setSkuFilter] = useState('');
  const [batchMode, setBatchMode] = useState<BatchPriceMode>('delta');
  const [batchGroupPrice, setBatchGroupPrice] = useState('');
  const [batchStock, setBatchStock] = useState('');
  const [syncSinglePrice, setSyncSinglePrice] = useState(true);
  const [fitMode, setFitMode] = useState<ImageFitMode>('white');
  const [previewImage, setPreviewImage] = useState<ImageAsset | null>(null);
  const [previewShowOriginal, setPreviewShowOriginal] = useState(false);
  const [editingVariantId, setEditingVariantId] = useState<string | null>(null);
  const [attrRows, setAttrRows] = useState<AttrRow[]>([]);
  const [explainSkuId, setExplainSkuId] = useState<string | null>(null);

  const lastSavedSnapshotRef = useRef<string>('');
  const currentIdRef = useRef<string | null>(null);
  const skuInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  const serializeForDirty = useCallback((item: ProductItem, rows: AttrRow[]) => {
    const attrs: Record<string, string> = {};
    for (const r of rows) {
      if (r.key.trim()) attrs[r.key.trim()] = r.value;
    }
    return JSON.stringify({ ...item, attributesOverride: attrs });
  }, []);

  const syncSnapshot = useCallback(
    (item: ProductItem) => {
      const cloned = structuredClone(item);
      const rows = Object.entries(cloned.attributesOverride || {}).map(
        ([key, value], idx) => ({ id: `ov-${idx}-${key}`, key, value }),
      );
      setDraft(cloned);
      setAttrRows(rows);
      lastSavedSnapshotRef.current = serializeForDirty(cloned, rows);
    },
    [serializeForDirty],
  );

  useEffect(() => {
    if (!product) {
      currentIdRef.current = null;
      lastSavedSnapshotRef.current = '';
      setDraft(null);
      setAttrRows([]);
      setPreviewImage(null);
      setEditingVariantId(null);
      return;
    }

    if (currentIdRef.current !== product.id) {
      currentIdRef.current = product.id;
      syncSnapshot(product);
      setSkuFilter('');
      setPreviewImage(null);
      setPreviewShowOriginal(false);
      setEditingVariantId(null);
    } else {
      // 后台轮询更新状态时，同步到 draft 同时也同步到 lastSavedSnapshotRef，避免误判“未保存修改”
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
      if (lastSavedSnapshotRef.current) {
        try {
          const snap = JSON.parse(lastSavedSnapshotRef.current) as ProductItem;
          lastSavedSnapshotRef.current = JSON.stringify({
            ...snap,
            status: product.status,
            lastTaskId: product.lastTaskId,
            lastError: product.lastError,
            pddDraftUrl: product.pddDraftUrl,
          });
        } catch {
          // 忽略解析异常
        }
      }
    }
  }, [product, syncSnapshot]);

  const isDirty = useMemo(() => {
    if (!draft) return false;
    return serializeForDirty(draft, attrRows) !== lastSavedSnapshotRef.current;
  }, [draft, attrRows, serializeForDirty]);

  // 刷新或关闭浏览器标签页时提醒未保存改动
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const handleSave = useCallback(async (): Promise<ProductItem | null> => {
    if (!draft) return null;
    setSaving(true);
    try {
      const attributesOverride: Record<string, string> = {};
      for (const r of attrRows) {
        if (r.key.trim()) attributesOverride[r.key.trim()] = r.value;
      }
      const saved = await api.updateProduct(draft.id, {
        title: draft.title,
        name: draft.name,
        styleCode: draft.styleCode,
        attributeTemplateId: draft.attributeTemplateId ?? null,
        colorTemplateId: draft.colorTemplateId ?? null,
        priceTemplateId: draft.priceTemplateId ?? null,
        targetShopId: draft.targetShopId,
        baseGroupPrice: draft.baseGroupPrice,
        costPrice: draft.costPrice ?? null,
        mainImages: draft.mainImages,
        detailImages: draft.detailImages,
        variants: draft.variants,
        skus: draft.skus,
        attributesOverride,
        notes: draft.notes,
      });
      syncSnapshot(saved);
      onUpdated(saved);
      toast.success('已保存商品修改');
      return saved;
    } catch (err) {
      toast.error(
        `保存失败: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    } finally {
      setSaving(false);
    }
  }, [draft, attrRows, syncSnapshot, onUpdated, toast]);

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

  useEffect(() => {
    if (!draft) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void requestClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (isDirty) void handleSave();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draft, isDirty, requestClose, handleSave]);

  const preflight = useMemo(
    () => (draft ? checkProductPreflight(draft) : null),
    [draft],
  );

  if (!draft || !preflight) return null;

  const activeTpl = templates.find((t) => t.id === draft.templateId) || null;
  const activePriceTpl =
    priceTemplates.find(
      (p) => p.id === (draft.priceTemplateId || activeTpl?.priceTemplateId || ''),
    ) || null;
  const activeSkuCount = draft.skus.filter((s) => s.enabled).length;
  const titleStats = calcPddTitleUnits(draft.title);
  const targetShopId = draft.targetShopId || shops[0]?.id || '';
  const isBusyQueue = draft.status === 'queued' || draft.status === 'running';
  const unverified =
    draft.status === 'pending_verify' ||
    (draft.status === 'draft_saved' && Boolean(draft.lastError));

  const handlePushAfterSave = async () => {
    if (!targetShopId) {
      toast.warning('请先选择目标推送店铺');
      return;
    }
    if (preflight.errors.length > 0) {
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
      const payloadProduct = isDirty ? await handleSave() : draft;
      if (!payloadProduct) return;
      await onPushSingle(payloadProduct, targetShopId);
    } finally {
      setPushing(false);
    }
  };

  const handleSwitchTemplate = async (templateId: string) => {
    if (!templateId) return;
    const ok = await confirm({
      title: '切换模板并重算？',
      description:
        '切换模板将按新模板重新生成双规格 SKU 价格与款式加价规则（将保留您当前的自定义标题，如需换标题可点击上方「按模板重生成」）。确定继续？',
      confirmLabel: '确认切换并重算',
      cancelLabel: '取消',
    });
    if (!ok) return;
    setBusyAction('apply-tpl');
    try {
      const next = await api.applyTemplate(draft.id, {
        templateId,
        preserveCustomTitle: true,
        baseGroupPrice: draft.baseGroupPrice,
        resetVariantRules: true,
      });
      syncSnapshot(next);
      onUpdated(next);
      toast.success('已切换模板并重算全部 SKU（原标题已保留）');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction('');
    }
  };

  // 「重算价格」严格只重算 SKU 价格，绝不覆盖用户正在编辑的商品标题
  const handleRecalcPrices = async (overridePriceTplId?: string | null) => {
    if (!draft.templateId) return;
    const currentTitle = draft.title;
    setBusyAction('reprice');
    try {
      const next = await api.applyTemplate(draft.id, {
        templateId: draft.templateId,
        priceTemplateId:
          overridePriceTplId !== undefined
            ? overridePriceTplId
            : (draft.priceTemplateId ?? null),
        costPrice: draft.costPrice ?? null,
        preserveCustomTitle: true,
        baseGroupPrice: draft.baseGroupPrice,
        resetVariantRules: overridePriceTplId !== undefined,
      });
      syncSnapshot(next);
      if (currentTitle !== next.title) {
        setDraft((prev) => (prev ? { ...prev, title: currentTitle } : prev));
      }
      onUpdated(next);
      toast.success('已按最新价格模板与成本重算全部 SKU（标题已保留）');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction('');
    }
  };

  const handleApplyColorTemplate = async (
    nextColorTplId: string,
    mode: ColorApplyMode,
  ) => {
    if (!nextColorTplId || !draft.templateId) return;
    setBusyAction('apply-color');
    try {
      const next = await api.applyTemplate(draft.id, {
        templateId: draft.templateId,
        colorTemplateId: nextColorTplId,
        colorApplyMode: mode,
        applyColorChanges: true,
        priceTemplateId: draft.priceTemplateId ?? null,
        costPrice: draft.costPrice ?? null,
        baseGroupPrice: draft.baseGroupPrice,
        preserveCustomTitle: true,
      });
      syncSnapshot(next);
      onUpdated(next);
      toast.success('已套用产品颜色模板并重新生成双规格 SKU');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction('');
    }
  };

  const handleReprocessImages = async (rescanFolder: boolean) => {
    setBusyAction(rescanFolder ? 'rescan' : 'reimg');
    try {
      const next = await api.reprocessImages(draft.id, {
        fitMode,
        rescanFolder,
      });
      syncSnapshot(next);
      onUpdated(next);
      toast.success(
        rescanFolder
          ? '已同步源文件夹最新图片并完成合规处理'
          : '已按所选策略重新处理全部图片',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction('');
    }
  };

  // 纯前端预览重生成，提供撤销按钮还原原标题
  const handleRebuildTitlePreview = () => {
    if (!activeTpl) {
      toast.warning('请先绑定商品模板');
      return;
    }
    const prevTitle = draft.title;
    const nextTitle = renderTemplateTitlePreview(
      activeTpl,
      draft.name,
      draft.styleCode,
    );
    setDraft((prev) => (prev ? { ...prev, title: nextTitle } : prev));
    toast.info('已按模板重生成标题预览（保存后生效）', {
      actionLabel: '撤销',
      onAction: () =>
        setDraft((cur) => (cur ? { ...cur, title: prevTitle } : cur)),
    });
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

  const updateVariant = (variantId: string, patch: Partial<ProductVariant>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const nextVariants = prev.variants.map((v) =>
        v.id === variantId ? { ...v, ...patch } : v,
      );
      const nextSkus =
        patch.name !== undefined
          ? prev.skus.map((s) =>
              s.variantId === variantId ? { ...s, variantName: patch.name! } : s,
            )
          : prev.skus;
      return { ...prev, variants: nextVariants, skus: nextSkus };
    });
  };

  const addVariant = () => {
    const newId = `v-${Date.now().toString(36)}`;
    const seq = draft.variants.length + 1;
    const newVar: ProductVariant = {
      id: newId,
      name: `新款式${seq}`,
      code: `S${seq}`,
      imageId: null,
      imagePath: draft.mainImages[0]?.processedPath || draft.mainImages[0]?.originalPath || null,
      priceDelta: 0,
      enabled: true,
    };
    const modelEntries = Array.from(
      new Map(
        draft.skus.map((s) => [
          s.modelId,
          { modelId: s.modelId, modelName: s.modelName, modelCode: s.modelCode },
        ]),
      ).values(),
    );
    const base = draft.baseGroupPrice || activeTpl?.baseGroupPrice || 16.8;
    const markup = activeTpl?.singlePriceMarkup ?? 5;
    const stock = activeTpl?.defaultStock ?? 999;
    const addedSkus: ProductSku[] = modelEntries.map((m) => ({
      id: `sku-${newId}-${m.modelCode}`,
      variantId: newId,
      variantName: newVar.name,
      modelId: m.modelId,
      modelName: m.modelName,
      modelCode: m.modelCode,
      skuCode: `${draft.styleCode}-${newVar.code}-${m.modelCode}`,
      groupPrice: base,
      singlePrice: Math.round((base + markup) * 100) / 100,
      stock,
      imagePath: newVar.imagePath,
      enabled: true,
    }));
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            variants: [...prev.variants, newVar],
            skus: [...prev.skus, ...addedSkus],
          }
        : prev,
    );
    setEditingVariantId(newId);
  };

  const removeVariant = (variantId: string) => {
    if (draft.variants.length <= 1) {
      toast.warning('至少保留一个款式');
      return;
    }
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            variants: prev.variants.filter((v) => v.id !== variantId),
            skus: prev.skus.filter((s) => s.variantId !== variantId),
          }
        : prev,
    );
    if (editingVariantId === variantId) setEditingVariantId(null);
  };

  const updateSkuField = (
    skuId: string,
    field: keyof ProductSku,
    value: string | number | boolean | undefined,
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

  const filteredSkus = draft.skus.filter((s) => {
    if (!skuFilter.trim()) return true;
    return `${s.variantName} ${s.modelName} ${s.skuCode}`
      .toLowerCase()
      .includes(skuFilter.toLowerCase());
  });

  const enabledFilteredCount = filteredSkus.filter((s) => s.enabled).length;
  const allFilteredSkusEnabled =
    filteredSkus.length > 0 && enabledFilteredCount === filteredSkus.length;
  const someFilteredSkusEnabled =
    enabledFilteredCount > 0 && !allFilteredSkusEnabled;

  const toggleAllFilteredSkus = () => {
    const filteredIds = new Set(filteredSkus.map((s) => s.id));
    const nextEnabled = !allFilteredSkusEnabled;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            skus: prev.skus.map((s) =>
              filteredIds.has(s.id) ? { ...s, enabled: nextEnabled } : s,
            ),
          }
        : prev,
    );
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
          const diff = Math.max(0.01, s.singlePrice - s.groupPrice);

          if (p !== null && Number.isFinite(p)) {
            if (batchMode === 'set' && p > 0) {
              nextGroup = p;
            } else if (batchMode === 'delta') {
              nextGroup = Math.max(0.01, Math.round((s.groupPrice + p) * 100) / 100);
            } else if (batchMode === 'percent') {
              nextGroup = Math.max(
                0.01,
                Math.round(s.groupPrice * (1 + p / 100) * 100) / 100,
              );
            } else if (batchMode === 'ending') {
              const frac = p >= 1 ? (p % 10) / 10 : Math.max(0, Math.min(0.99, p));
              nextGroup = Math.max(
                0.01,
                Math.round((Math.floor(s.groupPrice) + frac) * 100) / 100,
              );
            }
            nextSingle = Math.round((nextGroup + diff) * 100) / 100;
          }

          return {
            ...s,
            groupPrice: nextGroup,
            singlePrice: nextSingle,
            stock:
              st !== null && Number.isFinite(st) && st >= 0 ? Math.round(st) : s.stock,
          };
        }),
      };
    });
    toast.success(`已批量调整 ${matchIds.size} 条启用 SKU（按 Ctrl+S 保存）`);
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colKey: string,
  ) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      skuInputRefs.current.get(`${rowIdx + 1}:${colKey}`)?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      skuInputRefs.current.get(`${rowIdx - 1}:${colKey}`)?.focus();
    }
  };

  const moveMainImage = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= draft.mainImages.length) return;
    const list = [...draft.mainImages];
    const [moved] = list.splice(idx, 1);
    list.splice(target, 0, moved);
    setDraft({ ...draft, mainImages: list });
  };

  const setMainImageCover = (idx: number) => {
    if (idx <= 0) return;
    const list = [...draft.mainImages];
    const [moved] = list.splice(idx, 1);
    list.unshift(moved);
    setDraft({ ...draft, mainImages: list });
    toast.info('已设为第 1 张主图（记得保存修改）');
  };

  const removeImage = (role: 'main' | 'detail', id: string) => {
    if (role === 'main') {
      setDraft({ ...draft, mainImages: draft.mainImages.filter((i) => i.id !== id) });
    } else {
      setDraft({
        ...draft,
        detailImages: draft.detailImages.filter((i) => i.id !== id),
      });
    }
  };

  return (
    <div
      onClick={() => void requestClose()}
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[2px] animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl bg-white h-full shadow-[-20px_0_60px_-15px_rgba(15,23,42,0.24)] flex flex-col animate-drawer-in"
      >
        {/* Sticky Header */}
        <div className="px-6 py-4 border-b border-slate-200/80 flex items-center justify-between gap-3 bg-white/95 backdrop-blur-md shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 text-xs font-mono font-semibold shrink-0">
              {draft.styleCode}
            </span>
            <h2 className="text-base font-semibold text-slate-900 truncate">
              {draft.name}
            </h2>
            <ProductStatusBadge status={draft.status} unverified={unverified} />
            {isDirty && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-medium whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                未保存
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {draft.status === 'paused_review' && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await api.approveReviewProduct(draft.id);
                    if (res.product) {
                      syncSnapshot(res.product);
                      onUpdated(res.product);
                    }
                    toast.success(`已确认复核并放行「${draft.styleCode}」`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : String(err));
                  }
                }}
                className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#995005] border-[#f2d48f] bg-[#fff9eb]"
              >
                <Play className="w-3.5 h-3.5" />
                放行复核
              </button>
            )}
            {unverified && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const updated = await api.confirmVerifiedProduct(draft.id);
                    syncSnapshot(updated);
                    onUpdated(updated);
                    toast.success('已标记为已存草稿');
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : String(err));
                  }
                }}
                className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#09694c] border-[#bee9d7] bg-[#e3f6ee]"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                标记已核实
              </button>
            )}
            {draft.pddDraftUrl && (
              <button
                type="button"
                onClick={() => void onOpenDraft(draft.targetShopId, draft.pddDraftUrl)}
                className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                打开草稿箱
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || !isDirty}
              className="btn-dark inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium disabled:opacity-40"
              title="快捷键 Ctrl+S"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {saving ? '保存中...' : '保存修改'}
            </button>
            <button
              type="button"
              onClick={() => void handlePushAfterSave()}
              disabled={!targetShopId || pushing || isBusyQueue}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-45"
              title={isDirty ? '将自动先保存修改再加入草稿队列' : ''}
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
                  : isDirty
                    ? '保存并加入队列'
                    : draft.status === 'draft_saved'
                      ? '再次存入草稿'
                      : '加入草稿队列'}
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
            <div
              className={`px-4 py-3 rounded-xl border text-xs leading-relaxed ${
                unverified
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <strong>{unverified ? '待核实提醒：' : '上次执行异常：'}</strong>
              {draft.lastError}
            </div>
          )}

          {(preflight.errors.length > 0 || preflight.warnings.length > 0) && (
            <div className="px-4 py-2.5 rounded-xl bg-amber-50/80 border border-amber-200/90 text-xs space-y-1">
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

          {/* Core Info */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 card-inset p-4">
            <div className="md:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  拼多多商品标题
                </label>
                <div className="flex flex-wrap items-center gap-3">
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
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 hover:bg-rose-200 text-xs font-semibold"
                    >
                      <Scissors className="w-3 h-3" />
                      一键精简
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleRebuildTitlePreview}
                    disabled={!draft.templateId}
                    className="inline-flex items-center gap-1 text-xs text-sky-700 hover:text-sky-900 font-medium disabled:opacity-40"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    按模板重生成
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className={`input-base w-full px-3.5 py-2 text-sm ${
                  titleStats.isOver ? 'border-rose-300 bg-rose-50/20' : ''
                }`}
              />
              <div className="h-1 w-full bg-slate-200/80 rounded-full mt-2 overflow-hidden">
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
                disabled={busyAction === 'apply-tpl'}
                onChange={(e) => void handleSwitchTemplate(e.target.value)}
                className="select-base w-full pl-3 py-2 text-xs"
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
                className="select-base w-full pl-3 py-2 text-xs"
              >
                <option value="">-- 推送时按工作台所选 --</option>
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                本款基准拼单价（留空按价格模板）
              </label>
              <div className="flex gap-2">
                <NumberInput
                  allowEmpty
                  min={0.01}
                  step="0.1"
                  placeholder="沿用价格模板"
                  value={draft.baseGroupPrice}
                  onChange={(val) => setDraft({ ...draft, baseGroupPrice: val })}
                  className="input-base w-full px-3 py-2 text-xs"
                />
                {draft.templateId && (
                  <button
                    type="button"
                    disabled={busyAction === 'reprice'}
                    onClick={() => void handleRecalcPrices()}
                    className="btn-secondary inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap"
                    title="仅重算 SKU 价格，不会覆盖当前标题"
                  >
                    {busyAction === 'reprice' && (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    )}
                    重算价格
                  </button>
                )}
              </div>
            </div>

            {/* 三大独立子模板 & 拿货成本价 */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                商品属性模板
              </label>
              <select
                value={draft.attributeTemplateId || ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    attributeTemplateId: e.target.value || null,
                  })
                }
                className="select-base w-full pl-3 py-2 text-xs"
              >
                <option value="">-- 沿用总模板属性 --</option>
                {attributeTemplates.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                价格模板 & 拿货成本 (¥)
              </label>
              <div className="flex gap-1.5">
                <select
                  value={draft.priceTemplateId || ''}
                  onChange={(e) => {
                    const nextId = e.target.value || null;
                    setDraft({ ...draft, priceTemplateId: nextId });
                    if (nextId) void handleRecalcPrices(nextId);
                  }}
                  className="select-base flex-1 min-w-0 pl-2.5 py-2 text-xs"
                >
                  <option value="">沿用总模板</option>
                  {priceTemplates.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <NumberInput
                  allowEmpty
                  min={0}
                  step="0.5"
                  placeholder="成本¥"
                  value={draft.costPrice ?? null}
                  onChange={(val) => setDraft({ ...draft, costPrice: val })}
                  className="input-base w-20 px-2 py-2 text-xs"
                  title="本款拿货成本价（搭配成本公式型价格模板使用）"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                产品颜色模板（可选重排/裂变）
              </label>
              <div className="flex gap-1.5">
                <select
                  value={draft.colorTemplateId || ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      colorTemplateId: e.target.value || null,
                    })
                  }
                  className="select-base flex-1 min-w-0 pl-2.5 py-2 text-xs"
                >
                  <option value="">-- 不套用 --</option>
                  {colorTemplates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={colorMode}
                  onChange={(e) =>
                    setColorMode(e.target.value as ColorApplyMode)
                  }
                  className="select-base w-24 pl-1.5 py-2 text-[11px]"
                >
                  <option value="match_existing">匹配图</option>
                  <option value="match_and_fill">补齐色</option>
                  <option value="replace_all">全重置</option>
                </select>
                {draft.colorTemplateId && (
                  <button
                    type="button"
                    disabled={busyAction === 'apply-color'}
                    onClick={() =>
                      void handleApplyColorTemplate(
                        draft.colorTemplateId!,
                        colorMode,
                      )
                    }
                    className="btn-secondary px-2.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap"
                  >
                    {busyAction === 'apply-color' ? '应用中' : '应用色板'}
                  </button>
                )}
              </div>
            </div>

            {draft.knowledgeRefs && draft.knowledgeRefs.length > 0 && (
              <div className="md:col-span-3 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                <strong>知识库参考关联：</strong>
                {draft.knowledgeRefs
                  .map((r) => `${r.styleCode ? `[${r.styleCode}] ` : ''}${r.name}（${r.matchedReasons.join('、')}）`)
                  .join(' ； ')}
              </div>
            )}
          </div>

          {/* Tabs */}
          <div className="border-b border-slate-200 flex gap-6">
            <button
              type="button"
              onClick={() => setActiveTab('sku')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors tabular-nums ${
                activeTab === 'sku'
                  ? 'border-[#e02e24] text-[#d4261c]'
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
                  ? 'border-[#e02e24] text-[#d4261c]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              图片排序与合规（{draft.mainImages.length + draft.detailImages.length} 张）
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('attrs')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors ${
                activeTab === 'attrs'
                  ? 'border-[#e02e24] text-[#d4261c]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              基本信息、属性覆写与备注
            </button>
          </div>

          {activeTab === 'sku' && (
            <div className="space-y-4">
              {/* First Spec: Variants (editable) */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold text-slate-800">
                    第一规格：款式 / 图案（{draft.variants.filter((v) => v.enabled).length}/{draft.variants.length} 启用）
                  </h3>
                  <button
                    type="button"
                    onClick={addVariant}
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    新增款式
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {draft.variants.map((v) => {
                    const isEditing = editingVariantId === v.id;
                    return (
                      <div
                        key={v.id}
                        className={`p-2.5 rounded-xl border transition-all ${
                          v.enabled
                            ? 'bg-white border-slate-200 hover:border-slate-300'
                            : 'bg-slate-100/80 border-slate-200 opacity-60'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <AppCheckbox
                            tone="emerald"
                            checked={v.enabled}
                            onChange={() => toggleVariantEnabled(v.id)}
                            title="一键启停该款全部机型"
                          />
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
                            <div className="text-xs font-semibold text-slate-800 truncate">
                              {v.name}
                            </div>
                            <div className="text-xs text-slate-500 font-mono tabular-nums">
                              {v.code} {v.priceDelta ? `(+¥${v.priceDelta})` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingVariantId(isEditing ? null : v.id)
                            }
                            className="p-1 rounded-md text-slate-400 hover:text-slate-800 hover:bg-slate-100"
                            title="编辑款式名、编码与加价"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeVariant(v.id)}
                            className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            title="删除该款式"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {isEditing && (
                          <div className="mt-2.5 pt-2 border-t border-slate-100 grid grid-cols-3 gap-1.5 text-xs">
                            <input
                              type="text"
                              value={v.name}
                              placeholder="款式名"
                              onChange={(e) =>
                                updateVariant(v.id, { name: e.target.value })
                              }
                              className="input-base col-span-3 px-2 py-1 text-xs"
                            />
                            <input
                              type="text"
                              value={v.code}
                              placeholder="编码"
                              onChange={(e) =>
                                updateVariant(v.id, {
                                  code: e.target.value.toUpperCase(),
                                })
                              }
                              className="input-base col-span-2 px-2 py-1 text-xs font-mono"
                            />
                            <NumberInput
                              step="0.5"
                              placeholder="加价"
                              value={v.priceDelta}
                              onChange={(val) =>
                                updateVariant(v.id, { priceDelta: val ?? 0 })
                              }
                              className="input-base px-2 py-1 text-xs"
                              title="相对基准价加价 (¥)"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* SKU Batch Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 card-inset p-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative">
                    <input
                      type="text"
                      placeholder="过滤款式、机型或编码..."
                      value={skuFilter}
                      onChange={(e) => setSkuFilter(e.target.value)}
                      className="input-base px-3 py-1.5 pr-7 text-xs w-52"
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
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                    <AppCheckbox
                      size="sm"
                      checked={syncSinglePrice}
                      onChange={() => setSyncSinglePrice((v) => !v)}
                    />
                    <Link2 className="w-3.5 h-3.5 text-slate-500" />
                    改拼单价联动单买价
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={batchMode}
                    onChange={(e) =>
                      setBatchMode(e.target.value as BatchPriceMode)
                    }
                    className="select-base pl-2.5 py-1.5 text-xs"
                  >
                    <option value="delta">整体涨/降 (±¥)</option>
                    <option value="percent">按比例涨/降 (±%)</option>
                    <option value="set">统一固定拼单价</option>
                    <option value="ending">尾数美化 (如 0.9)</option>
                  </select>
                  <input
                    type="number"
                    step="0.1"
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder={
                      batchMode === 'delta'
                        ? '+2 或 -1'
                        : batchMode === 'percent'
                          ? '+10 或 -5'
                          : batchMode === 'ending'
                            ? '0.9 / 0.8'
                            : '固定价'
                    }
                    value={batchGroupPrice}
                    onChange={(e) => setBatchGroupPrice(e.target.value)}
                    className="input-base px-2.5 py-1.5 text-xs w-24 tabular-nums"
                  />
                  <input
                    type="number"
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder="批量库存"
                    value={batchStock}
                    onChange={(e) => setBatchStock(e.target.value)}
                    className="input-base px-2.5 py-1.5 text-xs w-22 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={applyBatchPriceAndStock}
                    className="btn-dark px-3 py-1.5 rounded-xl text-xs font-medium"
                  >
                    应用到启用项
                  </button>
                </div>
              </div>

              {/* SKU Matrix Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="max-h-[380px] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 text-slate-600 sticky top-0 z-10 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 w-16">
                          <div className="inline-flex items-center gap-1.5">
                            <AppCheckbox
                              size="sm"
                              checked={allFilteredSkusEnabled}
                              indeterminate={someFilteredSkusEnabled}
                              onChange={toggleAllFilteredSkus}
                              title="全选 / 取消全选当前筛选 SKU"
                            />
                            <span>启用</span>
                          </div>
                        </th>
                        <th className="py-2.5 px-3">款式 / 颜色</th>
                        <th className="py-2.5 px-3">适用机型</th>
                        <th className="py-2.5 px-3 w-24">拼单价(¥)</th>
                        <th className="py-2.5 px-3 w-24">单买价(¥)</th>
                        <th className="py-2.5 px-3 w-24">参考价(¥)</th>
                        <th className="py-2.5 px-3 w-20">库存</th>
                        <th className="py-2.5 px-3 w-40">商家编码</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredSkus.map((sku, rIdx) => {
                        const badPrice = preflight.invertedPriceSkuIds.has(sku.id);
                        const dupCode = preflight.duplicateSkuIds.has(sku.id);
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
                                ? 'bg-slate-50 opacity-55'
                                : badPrice
                                  ? 'bg-rose-50/45'
                                  : ''
                            }
                          >
                            <td className="py-2 px-3">
                              <AppCheckbox
                                size="sm"
                                checked={sku.enabled}
                                onChange={() =>
                                  updateSkuField(sku.id, 'enabled', !sku.enabled)
                                }
                              />
                            </td>
                            <td className="py-2 px-3 font-medium text-[#182336]">
                              {sku.variantName}
                            </td>
                            <td className="py-2 px-3 text-[#54657a]">
                              <div>{sku.modelName}</div>
                              {showExplain && (
                                <div className="mt-1 p-2 rounded-lg bg-[#f4f6f9] border border-[#dce3ea] text-[11px] space-y-0.5">
                                  <div className="font-semibold text-[#182336]">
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
                            <td className="py-2 px-3">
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
                            <td className="py-2 px-3">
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
                            <td className="py-2 px-3">
                              <NumberInput
                                allowEmpty
                                step="1"
                                min={0.01}
                                value={sku.marketPrice ?? null}
                                onChange={(val) =>
                                  updateSkuField(
                                    sku.id,
                                    'marketPrice',
                                    val ?? undefined,
                                  )
                                }
                                className="w-full px-2 py-1 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                              />
                            </td>
                            <td className="py-2 px-3">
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
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                value={sku.skuCode}
                                title={dupCode ? '商家编码与同商品其他 SKU 重复' : ''}
                                onChange={(e) =>
                                  updateSkuField(sku.id, 'skuCode', e.target.value)
                                }
                                className={`w-full px-2 py-1 border rounded-lg font-mono focus:outline-none focus:border-slate-900 ${
                                  dupCode ? 'border-amber-400 bg-amber-50/40' : 'border-slate-200'
                                }`}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="text-xs text-slate-500 text-right">
                小技巧：在拼单价、单买价、库存框内按 Enter 或 ↑/↓ 可竖向连贯录下一行，滚轮不会误改数值
              </div>
            </div>
          )}

          {activeTab === 'images' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 card-inset p-3.5">
                <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                    <CheckCircle2 className="w-4 h-4" />
                    原图合规: {draft.imageCheckSummary.compliant}
                  </span>
                  <span className="inline-flex items-center gap-1 text-sky-700 font-medium">
                    <Wand2 className="w-4 h-4" />
                    自动修图: {draft.imageCheckSummary.fixed}
                  </span>
                  {draft.imageCheckSummary.errors > 0 && (
                    <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                      <AlertTriangle className="w-4 h-4" />
                      异常: {draft.imageCheckSummary.errors}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={fitMode}
                    onChange={(e) => setFitMode(e.target.value as ImageFitMode)}
                    className="select-base pl-3 py-1.5 text-xs"
                  >
                    {FIT_MODE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleReprocessImages(false)}
                    disabled={Boolean(busyAction)}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${busyAction === 'reimg' ? 'animate-spin' : ''}`}
                    />
                    重新修图
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReprocessImages(true)}
                    disabled={Boolean(busyAction)}
                    className="btn-dark inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
                    title="重新扫描本地源文件夹，把新加或替换的图片同步进来"
                  >
                    <FolderSync
                      className={`w-3.5 h-3.5 ${busyAction === 'rescan' ? 'animate-spin' : ''}`}
                    />
                    同步文件夹新图
                  </button>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-800 mb-2">
                  轮播主图（{draft.mainImages.length} 张 · 第 1 张为首图，支持调序/删除，修改后请保存）
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {draft.mainImages.map((img, idx) => (
                    <div
                      key={img.id}
                      className="group border border-slate-200 rounded-xl p-2 bg-white space-y-1.5 hover:border-slate-300 transition-all"
                    >
                      <div
                        onClick={() => {
                          setPreviewShowOriginal(false);
                          setPreviewImage(img);
                        }}
                        className="relative cursor-pointer"
                      >
                        <img
                          src={fileUrl(img.processedPath || img.originalPath)}
                          alt={img.fileName}
                          className="w-full aspect-square object-contain bg-slate-50 rounded-lg border border-slate-100"
                        />
                        {idx === 0 && (
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#e02e24] text-white text-[11px] font-semibold">
                            首图
                          </span>
                        )}
                        <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-1.5 right-1.5 p-1 rounded-md bg-slate-900/75 text-white">
                          <ZoomIn className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 pt-0.5">
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveMainImage(idx, -1)}
                            className="p-1 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                            title="左移"
                          >
                            <ArrowLeft className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draft.mainImages.length - 1}
                            onClick={() => moveMainImage(idx, 1)}
                            className="p-1 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                            title="右移"
                          >
                            <ArrowRight className="w-3 h-3" />
                          </button>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => setMainImageCover(idx)}
                              className="p-1 rounded text-amber-600 hover:bg-amber-50"
                              title="设为首图"
                            >
                              <Star className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeImage('main', img.id)}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          title="从本商品移除此图（不删原文件）"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="text-xs font-medium truncate text-slate-800">
                        {img.fileName}
                      </div>
                      <div className="text-[11px] text-slate-500 leading-snug line-clamp-2">
                        {img.complianceNote || '未检查'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-800 mb-2">
                  详情图（{draft.detailImages.length} 张 · 点击查看大图）
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {draft.detailImages.map((img) => (
                    <div
                      key={img.id}
                      className="group border border-slate-200 rounded-xl p-2 bg-white space-y-1.5 hover:border-slate-300 transition-all"
                    >
                      <div
                        onClick={() => {
                          setPreviewShowOriginal(false);
                          setPreviewImage(img);
                        }}
                        className="relative cursor-pointer"
                      >
                        <img
                          src={fileUrl(img.processedPath || img.originalPath)}
                          alt={img.fileName}
                          className="w-full h-36 object-contain bg-slate-50 rounded-lg border border-slate-100"
                        />
                        <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-1.5 right-1.5 p-1 rounded-md bg-slate-900/75 text-white">
                          <ZoomIn className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <div className="text-xs font-medium truncate text-slate-800">
                          {img.fileName}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeImage('detail', img.id)}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                          title="移除此详情图"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-500 leading-snug line-clamp-2">
                        {img.complianceNote || '未检查'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'attrs' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    款号（styleCode）
                  </label>
                  <input
                    type="text"
                    value={draft.styleCode}
                    onChange={(e) =>
                      setDraft({ ...draft, styleCode: e.target.value })
                    }
                    className="input-base w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    款式短名称（name）
                  </label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="input-base w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  本地素材源文件夹路径
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={draft.sourceDir}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono text-slate-600"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(draft.sourceDir);
                      toast.info('已复制源文件夹路径');
                    }}
                    className="btn-secondary inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    复制
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await api.openFolder(draft.sourceDir);
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : String(err));
                      }
                    }}
                    className="btn-secondary inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium shrink-0"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    打开目录
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-slate-700">
                    本款类目属性覆写（会覆盖模板中的同名属性）
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setAttrRows((prev) => [
                        ...prev,
                        { id: `ov-${Date.now()}`, key: '', value: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    添加覆写属性
                  </button>
                </div>
                {attrRows.length === 0 ? (
                  <div className="card-inset px-3.5 py-3 text-xs text-slate-500">
                    当前完全沿用模板预设属性
                    {activeTpl
                      ? `（${Object.entries(activeTpl.attributes)
                          .slice(0, 4)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(' · ')}）`
                      : ''}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {attrRows.map((row) => (
                      <div key={row.id} className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="属性名，如 材质"
                          value={row.key}
                          onChange={(e) =>
                            setAttrRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, key: e.target.value } : r,
                              ),
                            )
                          }
                          className="input-base px-3 py-1.5 text-xs w-44 bg-slate-50 font-medium"
                        />
                        <input
                          type="text"
                          placeholder="属性值，如 亚克力硬壳"
                          value={row.value}
                          onChange={(e) =>
                            setAttrRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? { ...r, value: e.target.value }
                                  : r,
                              ),
                            )
                          }
                          className="input-base px-3 py-1.5 text-xs flex-1"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setAttrRows((prev) => prev.filter((r) => r.id !== row.id))
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  运营备注
                </label>
                <textarea
                  rows={4}
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  className="input-base w-full px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Image Detail Lightbox with Original/Processed toggle */}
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
              <div className="flex items-center gap-2 shrink-0">
                {previewImage.processedPath &&
                  previewImage.processedPath !== previewImage.originalPath && (
                    <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-100 text-xs">
                      <button
                        type="button"
                        onClick={() => setPreviewShowOriginal(false)}
                        className={`px-2.5 py-1 rounded-md font-medium ${
                          !previewShowOriginal
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600'
                        }`}
                      >
                        合规图
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewShowOriginal(true)}
                        className={`px-2.5 py-1 rounded-md font-medium ${
                          previewShowOriginal
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600'
                        }`}
                      >
                        原图
                      </button>
                    </div>
                  )}
                <button
                  type="button"
                  onClick={() => setPreviewImage(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="max-h-[70vh] overflow-auto bg-slate-100/80 rounded-xl border border-slate-200 p-3 flex justify-center">
              <img
                src={fileUrl(
                  previewShowOriginal
                    ? previewImage.originalPath
                    : previewImage.processedPath || previewImage.originalPath,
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
