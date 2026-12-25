import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Upload,
  Send,
  Maximize2,
  Pin,
  PinOff,
  Magnet,
  RefreshCw,
  ScanEye,
  CheckCircle2,
  AlertTriangle,
  PlusCircle,
  X,
  Minus,
  Smartphone,
  Loader2,
  Save,
  Monitor,
  ChevronRight,
  ChevronDown,
  ImagePlus,
  Scissors,
  Check,
  RotateCcw,
  FileText,
  Info,
  HelpCircle,
} from 'lucide-react';
import type {
  AttributeTemplate,
  CaseRecognitionResult,
  CaseTemplate,
  ColorApplyMode,
  ColorTemplate,
  DesktopShellState,
  DeviceModel,
  ModelSelectionMode,
  PriceTemplate,
  ProductItem,
  RecognizedModelMatch,
  Shop,
  TitleCandidate,
  WorkbenchProbeReport,
} from '@shared/types';
import { explainBaseGroupPrice } from '@shared/priceExplain';
import { api, fileUrl } from '../api/client';
import { calcPddTitleUnits, compactPddTitle } from '../utils/format';
import { useToast } from '../components/Toast';

export interface AttachedImage {
  id: string;
  fileName: string;
  previewUrl: string;
  base64DataUrl?: string;
  localPath?: string;
}

export interface LastPricingMemory {
  basePrice: string;
  costPrice: string;
  sourceLabel: string;
}

export interface SidebarDraftState {
  images: AttachedImage[];
  supplierText: string;
  templateId: string;
  attrTplId: string;
  colorTplId: string;
  colorMode: ColorApplyMode;
  priceTplId: string;
  basePrice: string;
  costPrice: string;
  pricingCopiedFrom: string | null;
  lastSubmittedPricing: LastPricingMemory | null;
  recognition: CaseRecognitionResult | null;
  recognitionStale: boolean;
  reviewConfirmed: boolean;
  modelSelectionMode: ModelSelectionMode;
  selectedModelIds: string[];
  unregisteredModels: RecognizedModelMatch[];
  titleCandidates: TitleCandidate[];
  titleProvider: string;
  finalTitle: string;
  productName: string;
  inputCollapsed: boolean;
  lastQueuedProductId: string | null;
}

export function createInitialSidebarDraft(defaultTemplateId = ''): SidebarDraftState {
  return {
    images: [],
    supplierText: '',
    templateId: defaultTemplateId,
    attrTplId: '',
    colorTplId: '',
    colorMode: 'match_existing',
    priceTplId: '',
    basePrice: '',
    costPrice: '',
    pricingCopiedFrom: null,
    lastSubmittedPricing: null,
    recognition: null,
    recognitionStale: false,
    reviewConfirmed: false,
    modelSelectionMode: 'auto',
    selectedModelIds: [],
    unregisteredModels: [],
    titleCandidates: [],
    titleProvider: '',
    finalTitle: '',
    productName: '',
    inputCollapsed: false,
    lastQueuedProductId: null,
  };
}

interface Props {
  draft: SidebarDraftState;
  onDraftChange: React.Dispatch<React.SetStateAction<SidebarDraftState>>;
  shops: Shop[];
  templates: CaseTemplate[];
  attributeTemplates: AttributeTemplate[];
  colorTemplates: ColorTemplate[];
  priceTemplates: PriceTemplate[];
  models: DeviceModel[];
  selectedShopId: string;
  onSelectShopId: (shopId: string) => void;
  desktopState: DesktopShellState;
  onSwitchToWorkbench: (
    initialNav?: 'workbench' | 'api_hub' | 'shops' | 'knowledge' | 'templates',
  ) => void;
  onTogglePinned: () => void;
  onToggleDock: () => void;
  onBindWindow: (hwnd: string | null, title: string | null) => void;
  onPushSingle: (item: ProductItem, shopId: string) => Promise<void>;
  onRefreshAll: () => Promise<void>;
  onOpenGuide?: () => void;
  isMockMode: boolean;
}

const MAX_IMAGES_PER_BATCH = 6;
const MAX_TOTAL_IMAGES = 8;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.readAsDataURL(file);
  });
}

export function SidebarAssistant({
  draft,
  onDraftChange,
  shops,
  templates,
  attributeTemplates,
  colorTemplates,
  priceTemplates,
  models,
  selectedShopId,
  onSelectShopId,
  desktopState,
  onSwitchToWorkbench,
  onTogglePinned,
  onToggleDock,
  onBindWindow,
  onPushSingle,
  onRefreshAll,
  onOpenGuide,
  isMockMode,
}: Props) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const titleInputRef = useRef<HTMLTextAreaElement | null>(null);
  const modelSectionRef = useRef<HTMLElement | null>(null);
  const imagesCountRef = useRef(draft.images.length);
  imagesCountRef.current = draft.images.length;

  const [probe, setProbe] = useState<WorkbenchProbeReport | null>(null);
  const [probing, setProbing] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [recognizing, setRecognizing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [registeringModel, setRegisteringModel] = useState<string | null>(null);

  const [showAllCandidates, setShowAllCandidates] = useState(false);
  const [showPriceDetail, setShowPriceDetail] = useState(false);
  const [showMoreSettings, setShowMoreSettings] = useState(false);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [modelPickerSearch, setModelPickerSearch] = useState('');
  const [showWindowBind, setShowWindowBind] = useState(false);
  const [hideQuickTip, setHideQuickTip] = useState(() => {
    try {
      return localStorage.getItem('pdd_lister_sidebar_tip_hidden_v1') === '1';
    } catch {
      return false;
    }
  });

  const patchDraft = useCallback(
    (patch: Partial<SidebarDraftState>) => {
      onDraftChange((prev) => ({ ...prev, ...patch }));
    },
    [onDraftChange],
  );

  useEffect(() => {
    if (!draft.templateId && templates[0]?.id) {
      patchDraft({ templateId: templates[0].id });
    }
  }, [templates, draft.templateId, patchDraft]);

  const runProbe = useCallback(async () => {
    setProbing(true);
    try {
      const report = await api.probeWorkbench();
      setProbe(report);
    } catch {
      // 静默容错
    } finally {
      setProbing(false);
    }
  }, []);

  useEffect(() => {
    void runProbe();
  }, [runProbe]);

  // 准确计算实际添加数与超限张数（P1-4）并标记旧识别过期（P1-1）
  const appendFiles = useCallback(
    async (files: FileList | File[]) => {
      const imgFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (imgFiles.length === 0) return;

      const currentCount = imagesCountRef.current;
      const remainingSlots = Math.max(0, MAX_TOTAL_IMAGES - currentCount);
      if (remainingSlots === 0) {
        toast.warning(`已达图片上限（当前 ${MAX_TOTAL_IMAGES}/${MAX_TOTAL_IMAGES}），请先删除部分图片再添加`);
        return;
      }

      const toReadCount = Math.min(imgFiles.length, MAX_IMAGES_PER_BATCH, remainingSlots);
      const ignoredCount = imgFiles.length - toReadCount;
      const added: AttachedImage[] = [];

      for (const f of imgFiles.slice(0, toReadCount)) {
        const dataUrl = await readFileAsDataUrl(f);
        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          fileName: f.name || `paste_${Date.now()}.png`,
          previewUrl: dataUrl,
          base64DataUrl: dataUrl,
        });
      }

      onDraftChange((prev) => {
        const nextImages = [...prev.images, ...added].slice(0, MAX_TOTAL_IMAGES);
        return {
          ...prev,
          images: nextImages,
          recognitionStale: Boolean(prev.recognition),
          lastQueuedProductId: null,
        };
      });

      const finalTotal = Math.min(MAX_TOTAL_IMAGES, currentCount + added.length);
      if (ignoredCount > 0) {
        toast.warning(
          `已添加 ${added.length} 张，另外 ${ignoredCount} 张超出上限（当前 ${finalTotal}/${MAX_TOTAL_IMAGES}）`,
        );
      } else {
        toast.success(`已添加 ${added.length} 张图片（当前 ${finalTotal}/${MAX_TOTAL_IMAGES}）`);
      }
    },
    [onDraftChange, toast],
  );

  // 全局 Ctrl+V 剪贴板贴图监听
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imgFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imgFiles.push(f);
        }
      }
      if (imgFiles.length > 0) {
        e.preventDefault();
        void appendFiles(imgFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [appendFiles]);

  const handleCaptureWorkbenchPage = async () => {
    setCapturing(true);
    try {
      const snap = await api.captureWorkbenchPage({
        shopId: selectedShopId || null,
        hwnd: desktopState.boundHwnd,
      });
      const snappedImgs: AttachedImage[] = snap.localCachedImages.map(
        (localPath, idx) => ({
          id: `snap-${Date.now()}-${idx}`,
          fileName: `商品抓图_${idx + 1}.jpg`,
          previewUrl: fileUrl(localPath),
          localPath,
        }),
      );
      const mergedText = [
        snap.goodsTitle ? `当前标题：${snap.goodsTitle}` : '',
        snap.existingSpecs.length > 0
          ? `页面已有规格：${snap.existingSpecs.slice(0, 15).join('、')}`
          : '',
        snap.rawText ? snap.rawText.slice(0, 600) : '',
      ]
        .filter(Boolean)
        .join('\n');

      onDraftChange((prev) => ({
        ...prev,
        images: [...snappedImgs, ...prev.images].slice(0, MAX_TOTAL_IMAGES),
        supplierText: mergedText || prev.supplierText,
        recognitionStale: Boolean(prev.recognition),
        inputCollapsed: false,
        lastQueuedProductId: null,
      }));
      toast.success(`已从当前商品读取素材（${snap.localCachedImages.length} 张图）`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCapturing(false);
    }
  };

  const handleRecognizeAndTitle = async () => {
    if (recognizing) return;
    if (draft.images.length === 0 && !draft.supplierText.trim()) {
      toast.warning('请先添加商品图片、粘贴文案或从当前商品读取');
      return;
    }
    setRecognizing(true);
    try {
      const rec = await api.recognizeCase({
        images: draft.images.map((img) => ({
          base64DataUrl: img.base64DataUrl,
          filePath: img.localPath,
        })),
        text: draft.supplierText,
        fileNames: draft.images.map((img) => img.fileName),
      });

      const matchedTpl =
        templates.find((t) => t.brandLabel === rec.detectedBrand) ||
        templates.find((t) => t.id === draft.templateId) ||
        templates[0];

      const titleOut = await api.generateTitles({
        recognition: rec,
        productName: rec.suggestedName,
        brand: rec.detectedBrand,
        templateId: matchedTpl?.id,
      });

      const matchedIds = rec.matchedModels
        .map((m) => m.modelId)
        .filter((id): id is string => Boolean(id));

      onDraftChange((prev) => ({
        ...prev,
        recognition: rec,
        recognitionStale: false,
        reviewConfirmed: false,
        productName: rec.suggestedName,
        costPrice:
          prev.costPrice || (rec.suggestedCostPrice ? String(rec.suggestedCostPrice) : ''),
        modelSelectionMode: matchedIds.length > 0 ? 'auto' : 'template',
        selectedModelIds: matchedIds,
        unregisteredModels: rec.unregisteredModels,
        templateId: matchedTpl?.id || prev.templateId,
        titleCandidates: titleOut.candidates,
        titleProvider: titleOut.providerName,
        finalTitle: titleOut.candidates[0]?.title || prev.finalTitle,
        inputCollapsed: true,
        lastQueuedProductId: null,
      }));
      setShowAllCandidates(false);

      toast.success(
        `识别完成：已匹配 ${rec.matchedModels.length} 个机型，生成 ${titleOut.candidates.length} 条备选标题`,
      );
    } catch (err) {
      toast.error(`识别失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRecognizing(false);
    }
  };

  const handleRegisterUnregistered = async (m: RecognizedModelMatch) => {
    setRegisteringModel(m.modelName);
    try {
      const res = await api.registerUnregisteredModel({ model: m });
      onDraftChange((prev) => ({
        ...prev,
        unregisteredModels: prev.unregisteredModels.filter(
          (item) => item.modelName !== m.modelName,
        ),
        selectedModelIds: prev.selectedModelIds.includes(res.model.id)
          ? prev.selectedModelIds
          : [...prev.selectedModelIds, res.model.id],
      }));
      await onRefreshAll();
      toast.success(`「${res.model.name}」已加入常用机型库`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setRegisteringModel(null);
    }
  };

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === draft.templateId) || templates[0] || null,
    [templates, draft.templateId],
  );

  const activePriceTemplate = useMemo(() => {
    const pid = draft.priceTplId || activeTemplate?.priceTemplateId || null;
    return pid ? priceTemplates.find((p) => p.id === pid) || null : null;
  }, [draft.priceTplId, activeTemplate, priceTemplates]);

  const activeColorTemplate = useMemo(() => {
    const cid = draft.colorTplId || activeTemplate?.colorTemplateId || null;
    return cid ? colorTemplates.find((c) => c.id === cid) || null : null;
  }, [draft.colorTplId, activeTemplate, colorTemplates]);

  const selectedShop = shops.find((s) => s.id === selectedShopId) || shops[0];
  const titleUnitInfo = calcPddTitleUnits(draft.finalTitle);

  // 实时计算最终生效的机型列表、预计款式数、预计 SKU 数与价格区间
  const effectiveModelList = useMemo(() => {
    const modelMap = new Map(models.map((m) => [m.id, m]));
    if (draft.modelSelectionMode === 'manual') {
      return draft.selectedModelIds
        .map((id) => modelMap.get(id))
        .filter((m): m is DeviceModel => Boolean(m && m.enabled));
    }
    if (draft.modelSelectionMode === 'template') {
      return (activeTemplate?.modelSelections || [])
        .map((s) => modelMap.get(s.modelId))
        .filter((m): m is DeviceModel => Boolean(m && m.enabled));
    }
    // auto 模式
    if (draft.selectedModelIds.length > 0) {
      return draft.selectedModelIds
        .map((id) => modelMap.get(id))
        .filter((m): m is DeviceModel => Boolean(m && m.enabled));
    }
    return (activeTemplate?.modelSelections || [])
      .map((s) => modelMap.get(s.modelId))
      .filter((m): m is DeviceModel => Boolean(m && m.enabled));
  }, [models, draft.modelSelectionMode, draft.selectedModelIds, activeTemplate]);

  const unregisteredActiveCount =
    draft.modelSelectionMode === 'template' ? 0 : draft.unregisteredModels.length;
  const effectiveModelCount = effectiveModelList.length + unregisteredActiveCount;

  const estimatedVariantCount = useMemo(() => {
    if (activeColorTemplate) {
      const enabledColors = activeColorTemplate.items.filter((i) => i.enabled).length;
      const enabledAddons = Math.max(
        1,
        (activeColorTemplate.addons || []).filter((a) => a.enabled).length,
      );
      if (draft.colorMode === 'replace_all' && enabledColors > 0) {
        return enabledColors * enabledAddons;
      }
    }
    const recColors = draft.recognition?.colors.length || 0;
    return Math.max(1, Math.min(4, recColors));
  }, [activeColorTemplate, draft.colorMode, draft.recognition?.colors.length]);

  const estimatedSkuCount = estimatedVariantCount * effectiveModelCount;

  // 智能价格解释
  const priceOverview = useMemo(() => {
    const parsedBase = Number(draft.basePrice);
    const parsedCost = Number(draft.costPrice);
    const baseInfo = explainBaseGroupPrice({
      template: activeTemplate,
      priceTemplate: activePriceTemplate,
      baseGroupPriceOverride:
        Number.isFinite(parsedBase) && parsedBase > 0 ? parsedBase : null,
      costPrice: Number.isFinite(parsedCost) && parsedCost > 0 ? parsedCost : null,
    });
    const modelDeltas = effectiveModelList.map((m) => Number(m.priceDelta) || 0);
    const minModelDelta = modelDeltas.length ? Math.min(...modelDeltas) : 0;
    const maxModelDelta = modelDeltas.length ? Math.max(...modelDeltas) : 0;
    const minPrice = Math.max(0.01, Math.round((baseInfo.basePrice + minModelDelta) * 100) / 100);
    const maxPrice = Math.max(0.01, Math.round((baseInfo.basePrice + maxModelDelta) * 100) / 100);
    return {
      ...baseInfo,
      minModelDelta,
      maxModelDelta,
      minPrice,
      maxPrice,
      rangeText:
        minPrice === maxPrice
          ? `¥${minPrice.toFixed(2)}`
          : `¥${minPrice.toFixed(2)}～¥${maxPrice.toFixed(2)}`,
    };
  }, [draft.basePrice, draft.costPrice, activeTemplate, activePriceTemplate, effectiveModelList]);

  // 机型存在疑问判定（低置信度 / 存在未收录新机型 / 需复核提示）
  const uncertainModelCount = useMemo(() => {
    if (!draft.recognition) return 0;
    const lowConfMatched = draft.recognition.matchedModels.filter(
      (m) => m.confidence < 0.78,
    ).length;
    return lowConfMatched + draft.unregisteredModels.length;
  }, [draft.recognition, draft.unregisteredModels.length]);

  const needsModelReview = Boolean(
    draft.recognition &&
      !draft.reviewConfirmed &&
      (draft.recognition.needsReview ||
        uncertainModelCount > 0 ||
        draft.unregisteredModels.length > 0),
  );

  // 保存 / 提交入队（严格清空下一款手动价格与成本，记录为可选“沿用上款报价”，杜绝 P0-2 串价！）
  const handleSubmit = async (pushNow: boolean) => {
    if (submitting || recognizing) return;
    if (!draft.finalTitle.trim() && draft.images.length === 0 && !draft.supplierText.trim()) {
      toast.warning('请先添加商品素材或输入商品标题');
      return;
    }
    const targetShop = selectedShopId || shops[0]?.id;
    if (pushNow && !targetShop) {
      toast.warning('请先选择目标店铺');
      return;
    }
    if (pushNow && draft.images.length === 0) {
      toast.warning('缺少商品主图，请先补充主图后再加入草稿队列（或先「存到工作台」）');
      fileInputRef.current?.click();
      return;
    }
    if (pushNow && (!draft.finalTitle.trim() || titleUnitInfo.isOver)) {
      toast.warning(
        titleUnitInfo.isOver
          ? '商品标题超出 60 字符上限，请精简后再加入草稿队列'
          : '请先填写商品标题',
      );
      titleInputRef.current?.focus();
      return;
    }
    if (pushNow && effectiveModelCount === 0) {
      toast.warning('尚未选择任何适用机型，请先选择机型或切换为「模板机型」');
      modelSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setSubmitting(true);
    try {
      const parsedPrice = Number(draft.basePrice);
      const parsedCost = Number(draft.costPrice);
      const created = await api.quickCreateProduct({
        images: draft.images.map((img) => ({
          fileName: img.fileName,
          base64DataUrl: img.base64DataUrl,
          localPath: img.localPath,
          role: 'main',
        })),
        text: draft.supplierText,
        title: draft.finalTitle.trim() || undefined,
        productName: draft.productName.trim() || undefined,
        templateId: draft.templateId || null,
        attributeTemplateId: draft.attrTplId || undefined,
        colorTemplateId: draft.colorTplId || undefined,
        colorApplyMode: draft.colorMode,
        priceTemplateId: draft.priceTplId || undefined,
        targetShopId: targetShop || null,
        baseGroupPrice:
          Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : null,
        costPrice:
          Number.isFinite(parsedCost) && parsedCost > 0 ? parsedCost : null,
        modelSelectionMode: draft.modelSelectionMode,
        selectedModelIds:
          draft.modelSelectionMode === 'manual'
            ? draft.selectedModelIds
            : draft.modelSelectionMode === 'auto' && draft.selectedModelIds.length > 0
              ? draft.selectedModelIds
              : undefined,
        unregisteredModels:
          draft.modelSelectionMode === 'template' ? [] : draft.unregisteredModels,
        recognitionResult: draft.recognition
          ? {
              ...draft.recognition,
              needsReview: draft.reviewConfirmed ? false : draft.recognition.needsReview,
            }
          : null,
        titleCandidates: draft.titleCandidates,
        autoRecognize: !draft.recognition,
        autoGenerateTitle: draft.titleCandidates.length === 0,
        allowPartialDraft: true,
      });

      await onRefreshAll();

      if (pushNow && targetShop) {
        await onPushSingle(created, targetShop);
      } else {
        const statusHint =
          created.status === 'ready' ? '（可提交）' : '（待完善，可在工作台补齐）';
        toast.success(`「${created.styleCode}」已存到工作台${statusHint}`);
      }

      // 另起一款：默认清空价格与成本防串款，仅记忆为可选“沿用上款报价”
      const hadManualPrice = Boolean(draft.basePrice.trim() || draft.costPrice.trim());
      const nextMemory: LastPricingMemory | null = hadManualPrice
        ? {
            basePrice: draft.basePrice.trim(),
            costPrice: draft.costPrice.trim(),
            sourceLabel: draft.productName.trim() || created.styleCode,
          }
        : draft.lastSubmittedPricing;

      onDraftChange((prev) => ({
        ...createInitialSidebarDraft(prev.templateId),
        attrTplId: prev.attrTplId,
        colorTplId: prev.colorTplId,
        colorMode: prev.colorMode,
        priceTplId: prev.priceTplId,
        lastSubmittedPricing: nextMemory,
        lastQueuedProductId: pushNow ? created.id : null,
      }));
      setShowAllCandidates(false);
      setShowPriceDetail(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  // 计算动态单一主按钮状态（对照设计稿与评审 7 阶段规范）
  type PrimaryStage =
    | 'view_progress'
    | 'add_material'
    | 'recognize'
    | 'recognizing'
    | 'add_main_image'
    | 'fix_title'
    | 'review_models'
    | 'enqueue';

  const primaryAction = useMemo((): {
    stage: PrimaryStage;
    label: string;
    disabled: boolean;
    icon: React.ReactNode;
    onClick: () => void;
  } => {
    if (recognizing) {
      return {
        stage: 'recognizing',
        label: '正在识别…',
        disabled: true,
        icon: <Loader2 className="w-4 h-4 animate-spin" />,
        onClick: () => {},
      };
    }
    const hasMaterial = draft.images.length > 0 || Boolean(draft.supplierText.trim());
    if (draft.lastQueuedProductId && !hasMaterial && !draft.finalTitle.trim()) {
      return {
        stage: 'view_progress',
        label: '查看处理进度',
        disabled: false,
        icon: <Maximize2 className="w-4 h-4" />,
        onClick: () => onSwitchToWorkbench('shops'),
      };
    }
    if (!hasMaterial && !draft.finalTitle.trim()) {
      return {
        stage: 'add_material',
        label: '添加商品素材',
        disabled: false,
        icon: <Upload className="w-4 h-4" />,
        onClick: () => {
          patchDraft({ inputCollapsed: false });
          fileInputRef.current?.click();
        },
      };
    }
    if (hasMaterial && (!draft.recognition || draft.recognitionStale)) {
      return {
        stage: 'recognize',
        label: draft.recognitionStale ? '重新识别机型并拟标题' : '识别机型并拟标题',
        disabled: false,
        icon: <Sparkles className="w-4 h-4" />,
        onClick: () => void handleRecognizeAndTitle(),
      };
    }
    if (draft.images.length === 0) {
      return {
        stage: 'add_main_image',
        label: '补充主图',
        disabled: false,
        icon: <ImagePlus className="w-4 h-4" />,
        onClick: () => {
          patchDraft({ inputCollapsed: false });
          fileInputRef.current?.click();
        },
      };
    }
    if (!draft.finalTitle.trim() || titleUnitInfo.isOver) {
      return {
        stage: 'fix_title',
        label: titleUnitInfo.isOver ? '精简商品标题' : '填写商品标题',
        disabled: false,
        icon: <Scissors className="w-4 h-4" />,
        onClick: () => {
          if (titleUnitInfo.isOver) {
            patchDraft({ finalTitle: compactPddTitle(draft.finalTitle, 60) });
            toast.info('已自动精简至 60 字符以内');
          } else {
            titleInputRef.current?.focus();
          }
        },
      };
    }
    if (effectiveModelCount === 0 || needsModelReview) {
      return {
        stage: 'review_models',
        label: effectiveModelCount === 0 ? '选择适用机型' : '核对适用机型',
        disabled: false,
        icon: <AlertTriangle className="w-4 h-4" />,
        onClick: () => {
          modelSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          if (effectiveModelCount === 0) {
            setShowModelPicker(true);
            toast.info('请先勾选至少 1 个机型，或切换到「模板机型」');
          } else {
            patchDraft({ reviewConfirmed: true });
            toast.success('已确认当前适用机型，可直接加入草稿队列');
          }
        },
      };
    }
    return {
      stage: 'enqueue',
      label: submitting ? '正在加入队列…' : '加入草稿队列',
      disabled: submitting,
      icon: submitting ? (
        <Loader2 className="w-4 h-4 animate-spin" />
      ) : (
        <Send className="w-4 h-4" />
      ),
      onClick: () => void handleSubmit(true),
    };
  }, [
    recognizing,
    draft,
    titleUnitInfo.isOver,
    effectiveModelCount,
    needsModelReview,
    submitting,
    onSwitchToWorkbench,
    patchDraft,
    toast,
  ]);

  const channelTag = isMockMode
    ? { label: '演练', cls: 'bg-[#fff2cf] text-[#995005] border-[#f2d48f]' }
    : probe?.recommendedChannel === 'cdp'
      ? { label: '直连工作台', cls: 'bg-[#e3f6ee] text-[#09694c] border-[#bee9d7]' }
      : probe?.recommendedChannel === 'uia'
        ? { label: '桌面辅助填写', cls: 'bg-[#e6f2ff] text-[#145f9a] border-[#c8e1fb]' }
        : { label: '独立浏览器模式', cls: 'bg-[#eef1f6] text-[#455568] border-[#dce3ea]' };

  const pickerModels = useMemo(() => {
    const kw = modelPickerSearch.trim().toLowerCase();
    return models
      .filter((m) => m.enabled)
      .filter((m) => {
        if (!kw) return true;
        return `${m.brand} ${m.series} ${m.name} ${m.code}`.toLowerCase().includes(kw);
      })
      .slice(0, 36);
  }, [models, modelPickerSearch]);

  const materialSnippet = useMemo(() => {
    const firstLine = draft.supplierText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    if (firstLine && draft.images.length > 0) {
      return `${firstLine.slice(0, 22)}${firstLine.length > 22 ? '…' : ''} · 已添加 ${draft.images.length} 张图片`;
    }
    if (firstLine) return firstLine.slice(0, 32);
    if (draft.images.length > 0) return `已添加 ${draft.images.length} 张商品图片`;
    return '尚未添加图片或文案';
  }, [draft.supplierText, draft.images.length]);

  const toggleManualModel = (modelId: string) => {
    onDraftChange((prev) => {
      const baseIds =
        prev.modelSelectionMode === 'template'
          ? (activeTemplate?.modelSelections || []).map((s) => s.modelId)
          : prev.selectedModelIds;
      const exists = baseIds.includes(modelId);
      const nextIds = exists
        ? baseIds.filter((id) => id !== modelId)
        : [...baseIds, modelId];
      return {
        ...prev,
        modelSelectionMode: 'manual',
        selectedModelIds: nextIds,
        reviewConfirmed: true,
      };
    });
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#f4f6f9] text-[#182336] overflow-hidden">
      {/* 隐藏文件选择器（任何阶段点击添加素材/补充主图都可直接唤起） */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void appendFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* 顶部简洁控制栏 */}
      <header
        className="h-12 px-3.5 bg-white border-b border-[#e4e9ef] flex items-center justify-between gap-2 shrink-0 select-none"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-[7px] bg-[#c52b22] flex items-center justify-center text-white shrink-0">
            <Smartphone className="w-3.5 h-3.5" />
          </div>
          <span className="font-semibold text-[14px] text-[#182336] truncate">
            手机壳助手
          </span>
          <span
            className={`px-2 py-0.5 rounded-md text-xs font-medium border shrink-0 ${channelTag.cls}`}
          >
            {channelTag.label}
          </span>
        </div>

        <div
          className="flex items-center gap-1 shrink-0"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          {desktopState.isElectron && (
            <>
              <button
                type="button"
                onClick={onToggleDock}
                className={`p-1.5 rounded-lg transition-colors ${
                  desktopState.dockToWorkbench
                    ? 'bg-[#ffebe7] text-[#c52b22]'
                    : 'text-[#54657a] hover:bg-slate-100'
                }`}
                title={
                  desktopState.dockToWorkbench
                    ? '已开启自动吸附工作台（点击关闭）'
                    : '开启自动吸附拼多多工作台右侧'
                }
              >
                <Magnet className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onTogglePinned}
                className={`p-1.5 rounded-lg transition-colors ${
                  desktopState.pinned
                    ? 'bg-[#182336] text-white'
                    : 'text-[#54657a] hover:bg-slate-100'
                }`}
                title={desktopState.pinned ? '已置顶（点击取消）' : '窗口置顶'}
              >
                {desktopState.pinned ? (
                  <Pin className="w-3.5 h-3.5" />
                ) : (
                  <PinOff className="w-3.5 h-3.5" />
                )}
              </button>
            </>
          )}
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              className="p-1.5 rounded-lg text-[#54657a] hover:bg-slate-100 hover:text-[#c52b22] transition-colors"
              title="打开新手指导"
              aria-label="打开新手指导"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onSwitchToWorkbench('workbench')}
            className="btn-secondary h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1"
            title="切换为完整批量工作台"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[#54657a]" />
            展开工作台
          </button>
          {desktopState.isElectron && (
            <>
              <button
                type="button"
                onClick={() => void window.pddDesktop?.windowAction('minimize')}
                className="p-1.5 rounded-lg text-[#54657a] hover:bg-slate-100"
                title="最小化"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void window.pddDesktop?.windowAction('hide')}
                className="p-1.5 rounded-lg text-[#54657a] hover:bg-rose-50 hover:text-[#c52b22]"
                title="隐藏到托盘 (Alt+Shift+P 呼出)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </header>

      {/* 目标店铺条（始终醒目防串店） */}
      <div className="px-3.5 py-2.5 bg-white border-b border-[#e4e9ef] shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <select
              value={selectedShopId}
              onChange={(e) => onSelectShopId(e.target.value)}
              className="select-base h-8 pl-2.5 pr-7 text-[13px] font-semibold text-[#182336] max-w-[230px] truncate"
              title="选择存入草稿的目标店铺"
            >
              {shops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowWindowBind((v) => !v)}
              className={`p-1.5 rounded-lg border text-xs transition-colors ${
                showWindowBind || desktopState.boundHwnd
                  ? 'border-[#c8e1fb] bg-[#e6f2ff] text-[#145f9a]'
                  : 'border-[#dce3ea] bg-white text-[#54657a] hover:bg-slate-50'
              }`}
              title="绑定电脑上的拼多多商家工作台窗口"
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
          </div>
          <span className="text-xs text-[#54657a] shrink-0">
            {isMockMode ? '本次仅演练' : '仅存草稿'}
          </span>
        </div>

        {showWindowBind && (
          <div className="flex items-center gap-1.5 pt-1">
            {probe && probe.windows.length > 0 ? (
              <select
                value={desktopState.boundHwnd || ''}
                onChange={(e) => {
                  const win = probe.windows.find((w) => w.hwnd === e.target.value);
                  onBindWindow(win?.hwnd || null, win?.title || null);
                  if (win && selectedShop) {
                    void api
                      .updateShop(selectedShop.id, {
                        workbenchWindowTitle: win.title,
                      })
                      .then(() => onRefreshAll());
                    toast.success(`已将「${selectedShop.name}」绑定到窗口「${win.inferredShopName}」`);
                  }
                }}
                className="select-base flex-1 min-w-0 h-8 pl-2.5 text-xs"
              >
                <option value="">请选择「{selectedShop?.name}」对应窗口...</option>
                {probe.windows.map((w) => (
                  <option key={w.hwnd} value={w.hwnd}>
                    {w.inferredShopName} ({w.processName})
                  </option>
                ))}
              </select>
            ) : (
              <span className="flex-1 text-xs text-[#54657a] truncate">
                未发现拼多多工作台窗口，打开后点右侧刷新
              </span>
            )}
            <button
              type="button"
              onClick={() => void runProbe()}
              disabled={probing}
              className="btn-secondary h-8 px-2 rounded-lg text-xs"
              title="刷新检测工作台窗口"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        )}
      </div>

      {/* 主操作内容流 */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {/* 空态轻量新手 3 步指引卡（添加素材后自动隐藏，也可随时关闭） */}
        {!hideQuickTip &&
          draft.images.length === 0 &&
          !draft.supplierText.trim() &&
          !draft.finalTitle.trim() &&
          !draft.recognition && (
            <section className="rounded-xl bg-[#f2f7fe] border border-[#c8e1fb] px-3.5 py-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-[#145f9a] inline-flex items-center gap-1.5">
                  <HelpCircle className="w-4 h-4 shrink-0" />
                  3 步完成单款存草稿
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setHideQuickTip(true);
                    try {
                      localStorage.setItem('pdd_lister_sidebar_tip_hidden_v1', '1');
                    } catch {
                      // ignore
                    }
                  }}
                  className="p-0.5 rounded text-[#54657a] hover:text-[#182336]"
                  title="以后不再显示"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <ol className="text-xs text-[#182336] space-y-1 pl-4 list-decimal leading-relaxed">
                <li>拖入 / 粘贴商品图或供货商文案（也可从当前商品读取）</li>
                <li>点下方红按钮自动匹配机型并拟标题，顺手核对拼单价</li>
                <li>点「加入草稿队列」，只存草稿箱绝不直接开卖</li>
              </ol>
              {onOpenGuide && (
                <button
                  type="button"
                  onClick={onOpenGuide}
                  className="text-xs font-semibold text-[#215b97] hover:underline"
                >
                  查看完整图文新手指导 →
                </button>
              )}
            </section>
          )}

        {/* 1. 素材区：识别完成后自动折叠为一行摘要，让位于核心核对项 */}
        {draft.inputCollapsed && draft.recognition ? (
          <section className="card-surface px-3.5 py-3 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {draft.images[0] ? (
                <img
                  src={draft.images[0].previewUrl}
                  alt="主图"
                  className="w-10 h-10 rounded-lg object-cover border border-[#dce3ea] shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-lg bg-[#f4f6f9] border border-[#dce3ea] flex items-center justify-center text-[#54657a] shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-[#182336] truncate">
                  {draft.images.length > 0 ? '供货商素材与图片' : '供货商文案'}
                </div>
                <div className="text-xs text-[#54657a] truncate mt-0.5">
                  {materialSnippet}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => patchDraft({ inputCollapsed: false })}
              className="text-[13px] font-medium text-[#215b97] hover:underline inline-flex items-center gap-0.5 shrink-0"
            >
              修改素材
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </section>
        ) : (
          <section className="card-surface p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-[#182336]">
                添加商品素材
              </h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCaptureWorkbenchPage()}
                  disabled={capturing}
                  className="btn-secondary h-7 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1"
                  title="读取拼多多工作台当前打开的商品图与文本"
                >
                  {capturing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ScanEye className="w-3.5 h-3.5 text-[#c52b22]" />
                  )}
                  从当前商品读取
                </button>
                {draft.recognition && (
                  <button
                    type="button"
                    onClick={() => patchDraft({ inputCollapsed: true })}
                    className="text-xs text-[#215b97] hover:underline px-1"
                  >
                    收起
                  </button>
                )}
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files?.length) {
                  void appendFiles(e.dataTransfer.files);
                }
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-lg border-2 border-dashed p-3 text-center cursor-pointer transition-colors ${
                dragOver
                  ? 'border-[#c52b22] bg-[#ffebe7]/50'
                  : 'border-[#cfd6de] hover:border-[#26598b] bg-[#f8fafc]'
              }`}
            >
              <div className="text-[13px] font-medium text-[#182336]">
                拖拽商品图片到这里，或按{' '}
                <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#cfd6de] font-mono text-xs">
                  Ctrl+V
                </kbd>{' '}
                粘贴截图
              </div>
              <div className="text-xs text-[#54657a] mt-1">
                最多保留 {MAX_TOTAL_IMAGES} 张（当前 {draft.images.length}/{MAX_TOTAL_IMAGES}），自动补白边成方图
              </div>
            </div>

            {draft.images.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {draft.images.map((img, idx) => (
                  <div
                    key={img.id}
                    className="relative w-14 h-14 rounded-lg overflow-hidden border border-[#dce3ea] bg-white group"
                  >
                    <img
                      src={img.previewUrl}
                      alt={img.fileName}
                      className="w-full h-full object-cover"
                    />
                    {idx === 0 && (
                      <span className="absolute bottom-0 inset-x-0 bg-[#182336]/75 text-white text-[10px] text-center leading-4">
                        主图
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={`移除 ${img.fileName}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDraftChange((prev) => ({
                          ...prev,
                          images: prev.images.filter((x) => x.id !== img.id),
                          recognitionStale: Boolean(prev.recognition),
                        }));
                      }}
                      className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-[#182336]/80 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <textarea
              value={draft.supplierText}
              onChange={(e) =>
                onDraftChange((prev) => ({
                  ...prev,
                  supplierText: e.target.value,
                  recognitionStale: Boolean(prev.recognition),
                  lastQueuedProductId: null,
                }))
              }
              rows={2}
              placeholder="粘贴供货商文案或适用机型（例如：适用苹果 16 Pro 奶油白液态硅胶防摔壳）"
              className="input-base w-full px-3 py-2 text-[13px] resize-none"
            />
          </section>
        )}

        {/* 素材变动失效警示（P1-1：换图或改文案后不得悄悄沿用旧结果） */}
        {draft.recognition && draft.recognitionStale && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#fff2cf] border border-[#f2d48f] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[#995005] font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>图片或文案已修改，请重新识别以免沿用旧款机型</span>
            </div>
            <button
              type="button"
              disabled={recognizing}
              onClick={() => void handleRecognizeAndTitle()}
              className="btn-secondary h-7 px-2.5 rounded-lg text-xs font-semibold shrink-0"
            >
              重新识别
            </button>
          </div>
        )}

        {/* 2. 适用机型核对卡（弱化置信度数字，转为业务提示 + 3 种机型模式） */}
        {(draft.recognition || draft.modelSelectionMode === 'manual') && (
          <section ref={modelSectionRef} className="card-surface p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-[#182336]">
                适用机型
              </h3>
              {needsModelReview ? (
                <span className="px-2 py-0.5 rounded-md bg-[#fff2cf] text-[#995005] text-xs font-medium">
                  另有 {Math.max(1, uncertainModelCount)} 款待核对
                </span>
              ) : effectiveModelCount > 0 ? (
                <span className="px-2 py-0.5 rounded-md bg-[#e3f6ee] text-[#09694c] text-xs font-medium">
                  已匹配 {effectiveModelCount} 个机型
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-md bg-[#fdecec] text-[#b42318] text-xs font-medium">
                  未选机型
                </span>
              )}
            </div>

            {/* 机型来源三选一：识别机型 / 模板机型 / 手动选择 */}
            <div className="inline-flex p-0.5 rounded-lg bg-[#eef1f6] text-xs w-full">
              {(
                [
                  { id: 'auto', label: '识别机型' },
                  { id: 'template', label: '模板机型' },
                  { id: 'manual', label: '手动选择' },
                ] as Array<{ id: ModelSelectionMode; label: string }>
              ).map((tab) => {
                const active = draft.modelSelectionMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      if (tab.id === 'auto') {
                        const matched =
                          draft.recognition?.matchedModels
                            .map((m) => m.modelId)
                            .filter((id): id is string => Boolean(id)) || [];
                        patchDraft({
                          modelSelectionMode: 'auto',
                          selectedModelIds: matched,
                        });
                      } else if (tab.id === 'template') {
                        patchDraft({
                          modelSelectionMode: 'template',
                          reviewConfirmed: true,
                        });
                      } else {
                        patchDraft({
                          modelSelectionMode: 'manual',
                          selectedModelIds:
                            draft.modelSelectionMode === 'template'
                              ? (activeTemplate?.modelSelections || []).map((s) => s.modelId)
                              : draft.selectedModelIds,
                        });
                      }
                    }}
                    className={`flex-1 py-1.5 rounded-md font-medium transition-colors ${
                      active
                        ? 'bg-white text-[#182336] font-semibold shadow-2xs'
                        : 'text-[#54657a] hover:text-[#182336]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* 机型标签展示 */}
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {effectiveModelList.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggleManualModel(m.id)}
                  title="点击取消该机型"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#edf3fb] text-[#214e7b] text-xs font-medium hover:bg-[#dce9f8] transition-colors"
                >
                  <Check className="w-3 h-3" />
                  {m.name}
                </button>
              ))}
              {draft.modelSelectionMode !== 'template' &&
                draft.unregisteredModels.map((um) => (
                  <span
                    key={um.modelName}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#fff2cf] text-[#995005] text-xs font-medium"
                  >
                    {um.modelName}
                    <button
                      type="button"
                      disabled={registeringModel === um.modelName}
                      onClick={() => void handleRegisterUnregistered(um)}
                      className="underline font-semibold hover:text-[#182336]"
                      title="加入常用机型库"
                    >
                      <PlusCircle className="w-3.5 h-3.5 inline" />
                    </button>
                  </span>
                ))}
              <button
                type="button"
                onClick={() => setShowModelPicker((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#cfd6de] bg-white text-[#182336] text-xs font-medium hover:bg-[#f7f9fc]"
              >
                + 添加机型
              </button>
              {effectiveModelCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    patchDraft({
                      modelSelectionMode: 'manual',
                      selectedModelIds: [],
                      unregisteredModels: [],
                    });
                    toast.info('已清空当前机型选择（不会自动回退到识别机型）');
                  }}
                  className="px-2 py-1 text-xs text-[#54657a] hover:text-[#c52b22]"
                >
                  清空
                </button>
              )}
            </div>

            {showModelPicker && (
              <div className="p-2.5 rounded-lg bg-[#f8fafc] border border-[#dce3ea] space-y-2">
                <input
                  type="text"
                  value={modelPickerSearch}
                  onChange={(e) => setModelPickerSearch(e.target.value)}
                  placeholder="搜索型号，如 16 Pro、Mate 70..."
                  className="input-base w-full h-8 px-2.5 text-xs"
                />
                <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                  {pickerModels.map((m) => {
                    const checked = effectiveModelList.some((x) => x.id === m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleManualModel(m.id)}
                        className={`px-2 py-0.5 rounded text-xs border transition-colors ${
                          checked
                            ? 'bg-[#26598b] text-white border-[#26598b]'
                            : 'bg-white text-[#182336] border-[#d5dbe3] hover:bg-slate-50'
                        }`}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-xs text-[#54657a] pt-0.5">
              <span className="tabular-nums">
                预计生成 <strong className="text-[#182336]">{estimatedVariantCount} 款 × {effectiveModelCount} 机型 = {estimatedSkuCount} 条规格</strong>
              </span>
              {needsModelReview && (
                <button
                  type="button"
                  onClick={() => patchDraft({ reviewConfirmed: true })}
                  className="text-[#215b97] font-semibold hover:underline"
                >
                  确认机型无误
                </button>
              )}
            </div>
          </section>
        )}

        {/* 3. 商品标题卡 */}
        <section className="card-surface p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-[#182336]">商品标题</h3>
            {draft.titleCandidates.length > 1 && (
              <button
                type="button"
                onClick={() => setShowAllCandidates((v) => !v)}
                className="text-[13px] font-medium text-[#215b97] hover:underline inline-flex items-center gap-0.5"
              >
                {showAllCandidates
                  ? '收起备选标题'
                  : `查看另外 ${draft.titleCandidates.length - 1} 条`}
                {showAllCandidates ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>

          {showAllCandidates && draft.titleCandidates.length > 0 && (
            <div className="space-y-1.5 pb-1">
              {draft.titleCandidates.map((cand) => {
                const selected = draft.finalTitle === cand.title;
                return (
                  <button
                    key={cand.id}
                    type="button"
                    onClick={() => {
                      patchDraft({ finalTitle: cand.title });
                      setShowAllCandidates(false);
                    }}
                    className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                      selected
                        ? 'bg-[#ffebe7]/60 border-[#c52b22]'
                        : 'bg-[#f8fafc] border-[#dce3ea] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="text-xs font-semibold text-[#c52b22]">
                        {cand.styleLabel}
                      </span>
                      <span className="text-xs text-[#54657a] tabular-nums">
                        {cand.units}/60
                      </span>
                    </div>
                    <div className="text-[13px] text-[#182336] leading-snug">
                      {cand.title}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <textarea
            ref={titleInputRef}
            value={draft.finalTitle}
            onChange={(e) => patchDraft({ finalTitle: e.target.value })}
            rows={2}
            placeholder="识别后自动生成商品标题，也可直接输入编辑（上限 60 字符）"
            className={`input-base w-full px-3 py-2 text-[14px] leading-relaxed resize-none ${
              titleUnitInfo.isOver ? 'border-[#c52b22] bg-rose-50/30' : ''
            }`}
          />

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#54657a]">
              {titleUnitInfo.isOver ? (
                <button
                  type="button"
                  onClick={() => {
                    patchDraft({ finalTitle: compactPddTitle(draft.finalTitle, 60) });
                    toast.info('已精简至 60 字符以内');
                  }}
                  className="text-[#c52b22] font-semibold hover:underline inline-flex items-center gap-1"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  超出上限，点击精简
                </button>
              ) : (
                '可直接编辑'
              )}
            </span>
            <span
              className={`font-medium tabular-nums inline-flex items-center gap-1 ${
                titleUnitInfo.isOver
                  ? 'text-[#c52b22] font-semibold'
                  : draft.finalTitle.trim()
                    ? 'text-[#087556]'
                    : 'text-[#54657a]'
              }`}
            >
              {draft.finalTitle.trim() && !titleUnitInfo.isOver && (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              {titleUnitInfo.units} / 60
            </span>
          </div>
        </section>

        {/* 4. 拼单价与智能价格解释卡 */}
        <section className="card-surface p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-[#182336]">拼单价</h3>
            <button
              type="button"
              onClick={() => setShowPriceDetail((v) => !v)}
              className="text-[13px] font-medium text-[#215b97] hover:underline inline-flex items-center gap-0.5"
            >
              模板与加价明细
              {showPriceDetail ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div className="text-[22px] font-bold text-[#182336] tabular-nums tracking-tight">
              {priceOverview.rangeText}
            </div>
            <div className="text-xs text-[#54657a] text-right truncate">
              {priceOverview.label} ¥{priceOverview.basePrice.toFixed(2)}
              {priceOverview.maxModelDelta > 0
                ? ` + 机型最高 ¥${priceOverview.maxModelDelta}`
                : ''}
            </div>
          </div>

          {/* 显式沿用上款报价入口（默认清空防错价，沿用时明标来源） */}
          {draft.pricingCopiedFrom && (
            <div className="px-2.5 py-1.5 rounded-lg bg-[#e6f2ff] text-[#145f9a] text-xs flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1">
                <Info className="w-3.5 h-3.5 shrink-0" />
                已沿用上款（{draft.pricingCopiedFrom}）报价
              </span>
              <button
                type="button"
                onClick={() =>
                  patchDraft({ basePrice: '', costPrice: '', pricingCopiedFrom: null })
                }
                className="underline font-medium shrink-0"
              >
                清除
              </button>
            </div>
          )}

          {!draft.basePrice &&
            !draft.costPrice &&
            draft.lastSubmittedPricing && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#f8fafc] border border-[#e4e9ef] text-xs">
                <span className="text-[#54657a] truncate">
                  上款已设：
                  {draft.lastSubmittedPricing.basePrice
                    ? `拼单 ¥${draft.lastSubmittedPricing.basePrice}`
                    : ''}
                  {draft.lastSubmittedPricing.basePrice &&
                  draft.lastSubmittedPricing.costPrice
                    ? ' · '
                    : ''}
                  {draft.lastSubmittedPricing.costPrice
                    ? `成本 ¥${draft.lastSubmittedPricing.costPrice}`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    patchDraft({
                      basePrice: draft.lastSubmittedPricing!.basePrice,
                      costPrice: draft.lastSubmittedPricing!.costPrice,
                      pricingCopiedFrom: draft.lastSubmittedPricing!.sourceLabel,
                    })
                  }
                  className="text-[#215b97] font-semibold hover:underline inline-flex items-center gap-1 shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  沿用上款报价
                </button>
              </div>
            )}

          {showPriceDetail && (
            <div className="pt-2 border-t border-[#e4e9ef] space-y-2.5">
              {/* 智能价格解释明细 */}
              <div className="p-2.5 rounded-lg bg-[#f8fafc] border border-[#e4e9ef] text-xs space-y-1">
                <div className="font-semibold text-[#182336]">当前价格构成说明</div>
                <div className="flex justify-between text-[#54657a]">
                  <span>{priceOverview.label}</span>
                  <span className="font-medium text-[#182336] tabular-nums">
                    ¥{priceOverview.basePrice.toFixed(2)}
                  </span>
                </div>
                {priceOverview.note && (
                  <div className="text-[#54657a]">公式：{priceOverview.note}</div>
                )}
                {priceOverview.maxModelDelta > 0 && (
                  <div className="flex justify-between text-[#54657a]">
                    <span>高端机型分级加价</span>
                    <span className="font-medium text-[#182336] tabular-nums">
                      +¥{priceOverview.minModelDelta} ～ +¥{priceOverview.maxModelDelta}
                    </span>
                  </div>
                )}
                {activeTemplate && activeTemplate.variantPriceRules.length > 0 && (
                  <div className="text-[#54657a]">
                    款式加价规则：
                    {activeTemplate.variantPriceRules
                      .slice(0, 3)
                      .map((r) => `${r.keyword}+¥${r.priceDelta}`)
                      .join(' / ')}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-[#54657a] mb-1">
                    商品模板
                  </label>
                  <select
                    value={draft.templateId}
                    onChange={(e) => patchDraft({ templateId: e.target.value })}
                    className="select-base w-full h-9 pl-2.5 text-xs"
                  >
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#54657a] mb-1">
                    本款手动拼单价
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={draft.basePrice}
                    onChange={(e) =>
                      patchDraft({
                        basePrice: e.target.value,
                        pricingCopiedFrom: null,
                      })
                    }
                    placeholder={`留空按模板 ¥${activeTemplate?.baseGroupPrice ?? 16.8}`}
                    className="input-base w-full h-9 px-2.5 text-xs tabular-nums"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowMoreSettings((v) => !v)}
                className="text-xs font-medium text-[#215b97] hover:underline inline-flex items-center gap-1"
              >
                {showMoreSettings ? '收起更多商品设置' : '更多商品设置'}
                {showMoreSettings ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>

              {showMoreSettings && (
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={draft.attrTplId}
                    onChange={(e) => patchDraft({ attrTplId: e.target.value })}
                    className="select-base h-8 pl-2 text-xs"
                  >
                    <option value="">属性：沿用商品模板</option>
                    {attributeTemplates.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={draft.colorTplId}
                    onChange={(e) => patchDraft({ colorTplId: e.target.value })}
                    className="select-base h-8 pl-2 text-xs"
                  >
                    <option value="">颜色：沿用商品模板</option>
                    {colorTemplates.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={draft.priceTplId}
                    onChange={(e) => patchDraft({ priceTplId: e.target.value })}
                    className="select-base h-8 pl-2 text-xs"
                  >
                    <option value="">价格：沿用商品模板</option>
                    {priceTemplates.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.5"
                    value={draft.costPrice}
                    onChange={(e) =>
                      patchDraft({
                        costPrice: e.target.value,
                        pricingCopiedFrom: null,
                      })
                    }
                    placeholder="拿货成本 ¥"
                    className="input-base h-8 px-2.5 text-xs tabular-nums"
                  />
                  {draft.colorTplId && (
                    <select
                      value={draft.colorMode}
                      onChange={(e) =>
                        patchDraft({ colorMode: e.target.value as ColorApplyMode })
                      }
                      className="select-base col-span-2 h-8 pl-2 text-xs"
                    >
                      <option value="match_existing">颜色模式：匹配已有配色</option>
                      <option value="match_and_fill">颜色模式：匹配并补齐模板色</option>
                      <option value="replace_all">颜色模式：按模板全量替换</option>
                    </select>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* 底部固定区：自然核对条 + 唯一次按钮 + 唯一动态红色主按钮 */}
      <footer className="px-4 py-3 bg-white border-t border-[#dfe5ed] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2 text-[13px]">
          <span className="font-semibold text-[#182336] truncate tabular-nums">
            目标店铺 · {selectedShop?.name || '未选店铺'} ｜ {estimatedSkuCount} 个规格 ｜ {priceOverview.rangeText}
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={submitting || recognizing}
            onClick={() => void handleSubmit(false)}
            className="btn-secondary h-[42px] px-3.5 rounded-lg text-[14px] font-medium inline-flex items-center gap-1.5 shrink-0 disabled:opacity-45"
            title="保存到工作台，稍后批量核对或提交"
          >
            <Save className="w-4 h-4 text-[#54657a]" />
            存到工作台
          </button>
          <button
            type="button"
            disabled={primaryAction.disabled}
            onClick={primaryAction.onClick}
            className="btn-primary flex-1 h-[42px] rounded-lg text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {primaryAction.icon}
            {primaryAction.label}
          </button>
        </div>
      </footer>
    </div>
  );
}
