import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Save,
  Trash2,
  Smartphone,
  Layers,
  Pencil,
  X,
  CopyPlus,
  Download,
  Upload,
  Search,
  Loader2,
  Tag,
  Palette,
  BadgeDollarSign,
} from 'lucide-react';
import type {
  AttributeTemplate,
  CaseTemplate,
  ColorTemplate,
  DeviceModel,
  PriceTemplate,
  ProductItem,
  VariantPriceRule,
} from '@shared/types';
import { api } from '../api/client';
import { AppCheckbox } from '../components/AppCheckbox';
import { NumberInput } from '../components/NumberInput';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import {
  AttributeTemplateEditor,
  ColorTemplateEditor,
  PriceTemplateEditor,
} from '../components/SubTemplateEditors';
import {
  calcPddTitleUnits,
  renderTemplateTitlePreview,
} from '../utils/format';

interface Props {
  isActive: boolean;
  templates: CaseTemplate[];
  attributeTemplates: AttributeTemplate[];
  colorTemplates: ColorTemplate[];
  priceTemplates: PriceTemplate[];
  models: DeviceModel[];
  products: ProductItem[];
  onRefresh: () => Promise<void>;
}

interface AttrRow {
  id: string;
  key: string;
  value: string;
}

const TITLE_TOKENS = [
  { token: '{brand}', label: '品牌词' },
  { token: '{coreModels}', label: '热卖机型' },
  { token: '{material}', label: '材质词' },
  { token: '{style}', label: '风格词' },
  { token: '{name}', label: '款式名' },
  { token: '{styleCode}', label: '款号' },
];

const COMMON_PROMISES = [
  '7天无理由退换',
  '假一赔十',
  '坏单包赔',
  '极速退款',
  '退货包运费',
  '顺丰包邮',
];

function toAttrRows(attrs: Record<string, string>): AttrRow[] {
  return Object.entries(attrs).map(([key, value], idx) => ({
    id: `attr-${idx}-${key}`,
    key,
    value,
  }));
}

function toAttrRecord(rows: AttrRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    const k = r.key.trim();
    if (k) out[k] = r.value;
  }
  return out;
}

export function TemplatesPage({
  isActive,
  templates,
  attributeTemplates,
  colorTemplates,
  priceTemplates,
  models,
  products,
  onRefresh,
}: Props) {
  const toast = useToast();
  const confirm = useConfirm();

  const [subTab, setSubTab] = useState<
    'templates' | 'attributes' | 'colors' | 'prices' | 'models'
  >('templates');
  const [activeId, setActiveId] = useState<string>(templates[0]?.id || '');
  const [form, setForm] = useState<CaseTemplate | null>(null);
  const [attrRows, setAttrRows] = useState<AttrRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [previewSampleId, setPreviewSampleId] = useState('__default__');
  const [tplModelSearch, setTplModelSearch] = useState('');
  const [modelLibSearch, setModelLibSearch] = useState('');

  const lastSavedSnapshotRef = useRef<string>('');
  const loadedIdRef = useRef<string>('');
  const titleInputRef = useRef<HTMLInputElement>(null);
  const importFileRef = useRef<HTMLInputElement>(null);

  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [modelForm, setModelForm] = useState({
    brand: '苹果',
    series: 'iPhone 16 系列',
    name: '',
    code: '',
    priceDelta: 0,
    sortOrder: 100,
  });

  const syncFromTemplate = useCallback((tpl: CaseTemplate) => {
    const cloned = structuredClone(tpl);
    const rows = toAttrRows(cloned.attributes);
    loadedIdRef.current = tpl.id;
    setForm(cloned);
    setAttrRows(rows);
    lastSavedSnapshotRef.current = JSON.stringify({
      ...cloned,
      attributes: toAttrRecord(rows),
    });
  }, []);

  useEffect(() => {
    const found = templates.find((t) => t.id === activeId) || templates[0];
    if (!found) return;
    if (found.id !== activeId) setActiveId(found.id);
    if (loadedIdRef.current !== found.id) syncFromTemplate(found);
  }, [templates, activeId, syncFromTemplate]);

  const currentComparableSnapshot = useMemo(() => {
    if (!form) return '';
    return JSON.stringify({
      ...form,
      attributes: toAttrRecord(attrRows),
    });
  }, [form, attrRows]);

  const isDirty = Boolean(
    form && currentComparableSnapshot !== lastSavedSnapshotRef.current,
  );

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const groupedModels = useMemo(() => {
    const kw = tplModelSearch.trim().toLowerCase();
    const brandMap = new Map<string, Map<string, DeviceModel[]>>();
    for (const m of models) {
      if (
        kw &&
        !`${m.brand} ${m.series} ${m.name} ${m.code}`.toLowerCase().includes(kw)
      ) {
        continue;
      }
      if (!brandMap.has(m.brand)) brandMap.set(m.brand, new Map());
      const seriesMap = brandMap.get(m.brand)!;
      const list = seriesMap.get(m.series || '其他') || [];
      list.push(m);
      seriesMap.set(m.series || '其他', list);
    }
    return Array.from(brandMap.entries()).map(([brand, sMap]) => ({
      brand,
      all: Array.from(sMap.values()).flat(),
      series: Array.from(sMap.entries()),
    }));
  }, [models, tplModelSearch]);

  const filteredModelLib = useMemo(() => {
    const kw = modelLibSearch.trim().toLowerCase();
    if (!kw) return models;
    return models.filter((m) =>
      `${m.brand} ${m.series} ${m.name} ${m.code}`.toLowerCase().includes(kw),
    );
  }, [models, modelLibSearch]);

  const handleSaveTemplate = useCallback(async () => {
    if (!form) return;
    setSaving(true);
    try {
      const payload: CaseTemplate = {
        ...form,
        attributes: toAttrRecord(attrRows),
      };
      const saved = await api.saveTemplate(payload);
      setActiveId(saved.id);
      syncFromTemplate(saved);
      await onRefresh();

      const linkedIds = products
        .filter(
          (p) =>
            p.templateId === saved.id &&
            p.status !== 'queued' &&
            p.status !== 'running',
        )
        .map((p) => p.id);

      if (linkedIds.length > 0) {
        toast.success(
          `模板「${saved.name}」已保存，有 ${linkedIds.length} 款关联商品。`,
          {
            actionLabel: '一键同步重算 SKU（保留标题）',
            onAction: async () => {
              const res = await api.batchUpdateProducts({
                ids: linkedIds,
                templateId: saved.id,
                preserveCustomTitle: true,
              });
              await onRefresh();
              toast.success(`已同步重算 ${res.updatedCount} 款关联商品`);
            },
          },
        );
      } else {
        toast.success(`模板「${saved.name}」已保存`);
      }
    } catch (err) {
      toast.error(
        `保存模板失败：${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setSaving(false);
    }
  }, [form, attrRows, syncFromTemplate, onRefresh, products, toast]);

  useEffect(() => {
    if (!isActive || subTab !== 'templates' || !form) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (isDirty) void handleSaveTemplate();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, subTab, form, isDirty, handleSaveTemplate]);

  const handleSelectTemplate = async (nextTpl: CaseTemplate) => {
    if (nextTpl.id === activeId) return;
    if (isDirty) {
      const ok = await confirm({
        title: '放弃未保存的模板修改？',
        description: `当前模板「${form?.name}」还有未保存的编辑内容，切换后将丢失改动。`,
        confirmLabel: '放弃改动并切换',
        cancelLabel: '继续编辑',
        tone: 'danger',
      });
      if (!ok) return;
    }
    setActiveId(nextTpl.id);
    syncFromTemplate(nextTpl);
  };

  const handleNewTemplate = async () => {
    if (isDirty) {
      const ok = await confirm({
        title: '新建模板前确认',
        description: '当前模板有未保存的编辑，新建将切换到新模板，是否继续？',
        confirmLabel: '放弃并新建',
        cancelLabel: '先保存当前',
        tone: 'danger',
      });
      if (!ok) return;
    }
    const base = templates[0];
    const created = await api.saveTemplate({
      name: '新建手机壳模板',
      categoryPath:
        base?.categoryPath || ['3C数码配件', '手机配件', '手机保护套/壳'],
      attributes: { 适用手机品牌: 'Apple/苹果', 材质: 'TPU软壳' },
      titleTemplate: '适用{brand}{coreModels}{material}{name}防摔手机壳',
      brandLabel: '苹果',
      coreModelsLabel: '16/15/14ProMax',
      materialLabel: '液态硅胶',
      styleLabel: '潮牌',
      skuCodePattern: '{styleCode}-{variantCode}-{modelCode}',
      baseGroupPrice: 16.8,
      singlePriceMarkup: 5,
      defaultStock: 999,
      shippingTemplate: '全国包邮模板',
      deliveryPromise: '48小时内发货',
      servicePromises: ['7天无理由退换', '假一赔十'],
      modelSelections: [],
      variantPriceRules: [{ keyword: '磁吸', priceDelta: 5, codeSuffix: 'MAG' }],
    });
    setActiveId(created.id);
    syncFromTemplate(created);
    await onRefresh();
    toast.success('已创建空白新模板');
  };

  const handleDuplicateTemplate = async () => {
    if (!form) return;
    const { id: _oldId, createdAt: _c, updatedAt: _u, ...rest } = form;
    const created = await api.saveTemplate({
      ...rest,
      name: `${form.name}（副本）`,
      attributes: toAttrRecord(attrRows),
    });
    setActiveId(created.id);
    syncFromTemplate(created);
    await onRefresh();
    toast.success(`已复制模板「${created.name}」（保留全部机型与加价规则）`);
  };

  const handleDeleteTemplate = async () => {
    if (!form) return;
    const ok = await confirm({
      title: `删除模板「${form.name}」？`,
      description: '删除后不可恢复；已使用该模板导入的商品将保留现有 SKU，但无法再按此模板重算。',
      confirmLabel: '确认删除模板',
      cancelLabel: '保留',
      tone: 'danger',
    });
    if (!ok) return;
    await api.deleteTemplate(form.id);
    loadedIdRef.current = '';
    await onRefresh();
    toast.success(`已删除模板「${form.name}」`);
  };

  const insertTitleToken = (token: string) => {
    if (!form) return;
    const el = titleInputRef.current;
    if (el) {
      const start = el.selectionStart ?? form.titleTemplate.length;
      const end = el.selectionEnd ?? form.titleTemplate.length;
      const next =
        form.titleTemplate.slice(0, start) +
        token +
        form.titleTemplate.slice(end);
      setForm({ ...form, titleTemplate: next });
      window.requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + token.length, start + token.length);
      });
    } else {
      setForm({ ...form, titleTemplate: form.titleTemplate + token });
    }
  };

  const toggleModelInTemplate = (modelId: string) => {
    if (!form) return;
    const exists = form.modelSelections.some((s) => s.modelId === modelId);
    setForm({
      ...form,
      modelSelections: exists
        ? form.modelSelections.filter((s) => s.modelId !== modelId)
        : [...form.modelSelections, { modelId }],
    });
  };

  const toggleModelBatch = (list: DeviceModel[], selectAll: boolean) => {
    if (!form) return;
    const idSet = new Set(list.map((m) => m.id));
    if (selectAll) {
      const existing = new Set(form.modelSelections.map((s) => s.modelId));
      const added = list
        .filter((m) => !existing.has(m.id))
        .map((m) => ({ modelId: m.id }));
      setForm({
        ...form,
        modelSelections: [...form.modelSelections, ...added],
      });
    } else {
      setForm({
        ...form,
        modelSelections: form.modelSelections.filter((s) => !idSet.has(s.modelId)),
      });
    }
  };

  const togglePromise = (p: string) => {
    if (!form) return;
    const has = form.servicePromises.includes(p);
    setForm({
      ...form,
      servicePromises: has
        ? form.servicePromises.filter((x) => x !== p)
        : [...form.servicePromises, p],
    });
  };

  const updatePriceRule = (idx: number, patch: Partial<VariantPriceRule>) => {
    if (!form) return;
    setForm({
      ...form,
      variantPriceRules: form.variantPriceRules.map((r, i) =>
        i === idx ? { ...r, ...patch } : r,
      ),
    });
  };

  const handleSaveModel = async () => {
    if (!modelForm.name.trim() || !modelForm.code.trim()) {
      toast.warning('请填写机型规格名称和商家简码');
      return;
    }
    try {
      await api.saveModel({
        id: editingModelId || undefined,
        ...modelForm,
        enabled: true,
      });
      toast.success(
        editingModelId
          ? `已更新机型「${modelForm.name}」`
          : `已新增机型「${modelForm.name}」`,
      );
      setEditingModelId(null);
      setModelForm({
        brand: modelForm.brand,
        series: modelForm.series,
        name: '',
        code: '',
        priceDelta: 0,
        sortOrder: 100,
      });
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteModel = async (m: DeviceModel) => {
    const ok = await confirm({
      title: `删除机型「${m.name}」？`,
      description: '删除后，已勾选该机型的模板在下次重算时将不再生成此机型 SKU。',
      confirmLabel: '确认删除',
      cancelLabel: '取消',
      tone: 'danger',
    });
    if (!ok) return;
    await api.deleteModel(m.id);
    if (editingModelId === m.id) setEditingModelId(null);
    await onRefresh();
    toast.success(`已删除机型「${m.name}」`);
  };

  const handleExportBackup = async () => {
    try {
      const data = await api.exportConfigBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pdd-templates-models-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('已导出模板与机型库配置 JSON');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        templates?: CaseTemplate[];
        attributeTemplates?: AttributeTemplate[];
        colorTemplates?: ColorTemplate[];
        priceTemplates?: PriceTemplate[];
        models?: DeviceModel[];
      };
      const res = await api.importConfigBackup(parsed);
      loadedIdRef.current = '';
      await onRefresh();
      toast.success(
        `导入完成：${res.templateCount} 个总模板、${res.attributeTemplateCount || 0} 个属性模板、${res.colorTemplateCount || 0} 个颜色模板、${res.priceTemplateCount || 0} 个价格模板、${res.modelCount} 个机型`,
      );
    } catch (err) {
      toast.error(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const sampleProduct =
    previewSampleId === '__default__'
      ? null
      : products.find((p) => p.id === previewSampleId) || null;
  const previewTitle = form
    ? renderTemplateTitlePreview(
        form,
        sampleProduct?.name || '奶油小熊气囊壳',
        sampleProduct?.styleCode || 'KC101',
      )
    : '';
  const previewTitleStats = calcPddTitleUnits(previewTitle);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('templates')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'templates'
                ? 'btn-dark'
                : 'btn-secondary'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            手机壳上架模板 ({templates.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('attributes')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'attributes'
                ? 'btn-dark'
                : 'btn-secondary'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            商品属性模板 ({attributeTemplates.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('colors')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'colors'
                ? 'btn-dark'
                : 'btn-secondary'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            产品颜色模板 ({colorTemplates.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('prices')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'prices'
                ? 'btn-dark'
                : 'btn-secondary'
            }`}
          >
            <BadgeDollarSign className="w-3.5 h-3.5" />
            价格模板 ({priceTemplates.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('models')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'models'
                ? 'btn-dark'
                : 'btn-secondary'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            通用手机机型库 ({models.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={importFileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportBackup(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => importFileRef.current?.click()}
            className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
          >
            <Upload className="w-3.5 h-3.5" />
            导入备份
          </button>
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" />
            导出配置
          </button>
        </div>
      </div>

      {subTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-3 card-surface p-3.5 space-y-2 h-fit">
            <button
              type="button"
              onClick={() => void handleNewTemplate()}
              className="btn-dark w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium"
            >
              <Plus className="w-4 h-4" />
              新建空白模板
            </button>
            <div className="space-y-1.5 pt-2">
              {templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void handleSelectTemplate(t)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition-all ${
                    t.id === activeId
                      ? 'bg-rose-50/80 border-rose-200 text-[#c8231a] font-semibold'
                      : 'bg-white border-slate-100 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="truncate">{t.name}</div>
                  <div
                    className={`text-xs mt-0.5 tabular-nums ${
                      t.id === activeId ? 'text-rose-700/80' : 'text-slate-500'
                    }`}
                  >
                    {t.modelSelections.length} 款机型 · ¥{t.baseGroupPrice}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {form && (
            <div className="lg:col-span-9 card-surface p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5 flex-1 min-w-[240px]">
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="flex-1 max-w-md text-base font-semibold text-slate-900 border-b border-transparent hover:border-slate-300 focus:border-slate-900 focus:outline-none py-0.5"
                  />
                  {isDirty && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-medium shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                      未保存
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDuplicateTemplate()}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium"
                    title="复制当前模板（保留全部已选机型与加价规则）"
                  >
                    <CopyPlus className="w-3.5 h-3.5" />
                    复制模板
                  </button>
                  {templates.length > 1 && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteTemplate()}
                      className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                      title="删除当前模板"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSaveTemplate()}
                    disabled={saving || !isDirty}
                    className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-45"
                    title="快捷键 Ctrl+S"
                  >
                    {saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    {saving ? '保存中...' : '保存模板'}
                  </button>
                </div>
              </div>

              {/* 组合绑定三个独立子模板 */}
              <div className="rounded-xl bg-rose-50/50 border border-rose-200/70 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-rose-950">
                    默认组合子模板绑定（导入/侧边栏选此总模板时自动带出，也可按需单独覆盖）
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSubTab('attributes')}
                      className="text-rose-700 hover:underline font-medium"
                    >
                      管理属性模板
                    </button>
                    <span className="text-rose-300">|</span>
                    <button
                      type="button"
                      onClick={() => setSubTab('colors')}
                      className="text-rose-700 hover:underline font-medium"
                    >
                      管理颜色模板
                    </button>
                    <span className="text-rose-300">|</span>
                    <button
                      type="button"
                      onClick={() => setSubTab('prices')}
                      className="text-rose-700 hover:underline font-medium"
                    >
                      管理价格模板
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      默认商品属性模板
                    </label>
                    <select
                      value={form.attributeTemplateId || ''}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          attributeTemplateId: e.target.value || null,
                        })
                      }
                      className="select-base w-full pl-2.5 py-1.5 text-xs bg-white"
                    >
                      <option value="">不绑定（仅用下方基础属性）</option>
                      {attributeTemplates.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      默认产品颜色模板
                    </label>
                    <select
                      value={form.colorTemplateId || ''}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          colorTemplateId: e.target.value || null,
                        })
                      }
                      className="select-base w-full pl-2.5 py-1.5 text-xs bg-white"
                    >
                      <option value="">不绑定（按 SKU 图原名）</option>
                      {colorTemplates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      默认价格模板
                    </label>
                    <select
                      value={form.priceTemplateId || ''}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          priceTemplateId: e.target.value || null,
                        })
                      }
                      className="select-base w-full pl-2.5 py-1.5 text-xs bg-white"
                    >
                      <option value="">不绑定（按下方基准价规则）</option>
                      {priceTemplates.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Title & Variable Chips + Live Preview */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="md:col-span-2 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-700">
                        自动标题拼接模板（点击右侧变量插入光标处）
                      </label>
                      <div className="flex flex-wrap gap-1">
                        {TITLE_TOKENS.map((tk) => (
                          <button
                            key={tk.token}
                            type="button"
                            onClick={() => insertTitleToken(tk.token)}
                            className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium transition-colors"
                            title={`插入 ${tk.token}`}
                          >
                            + {tk.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      ref={titleInputRef}
                      type="text"
                      value={form.titleTemplate}
                      onChange={(e) =>
                        setForm({ ...form, titleTemplate: e.target.value })
                      }
                      className="input-base w-full px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      品牌关键词 ({'{brand}'})
                    </label>
                    <input
                      type="text"
                      value={form.brandLabel}
                      onChange={(e) =>
                        setForm({ ...form, brandLabel: e.target.value })
                      }
                      className="input-base w-full px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      热卖机型词 ({'{coreModels}'})
                    </label>
                    <input
                      type="text"
                      value={form.coreModelsLabel}
                      onChange={(e) =>
                        setForm({ ...form, coreModelsLabel: e.target.value })
                      }
                      className="input-base w-full px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      材质词 ({'{material}'})
                    </label>
                    <input
                      type="text"
                      value={form.materialLabel}
                      onChange={(e) =>
                        setForm({ ...form, materialLabel: e.target.value })
                      }
                      className="input-base w-full px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      风格卖点词 ({'{style}'})
                    </label>
                    <input
                      type="text"
                      value={form.styleLabel}
                      onChange={(e) =>
                        setForm({ ...form, styleLabel: e.target.value })
                      }
                      className="input-base w-full px-3 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <div className="card-inset px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                    <select
                      value={previewSampleId}
                      onChange={(e) => setPreviewSampleId(e.target.value)}
                      className="select-base pl-2 py-1 text-xs"
                    >
                      <option value="__default__">示例：KC101 奶油小熊</option>
                      {products.slice(0, 20).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.styleCode} {p.name}
                        </option>
                      ))}
                    </select>
                    <span className="font-semibold text-slate-900 break-all">
                      {previewTitle}
                    </span>
                  </div>
                  <span
                    className={`font-medium tabular-nums shrink-0 ${
                      previewTitleStats.isOver
                        ? 'text-rose-600 font-semibold'
                        : previewTitleStats.isNear
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {previewTitleStats.units} / {previewTitleStats.maxUnits}（{previewTitleStats.remainingLabel}）
                  </span>
                </div>
              </div>

              {/* Price, Category & Logistics */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 card-inset p-4">
                <div className="col-span-2 md:col-span-4">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    拼多多类目路径（用 &gt; 分隔，自动填表时搜索最后一级）
                  </label>
                  <input
                    type="text"
                    value={form.categoryPath.join(' > ')}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        categoryPath: e.target.value
                          .split('>')
                          .map((s) => s.trim()),
                      })
                    }
                    className="input-base w-full px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    基准拼单价 (¥)
                  </label>
                  <NumberInput
                    min={0.01}
                    step="0.1"
                    value={form.baseGroupPrice}
                    onChange={(val) =>
                      setForm({ ...form, baseGroupPrice: val ?? 9.9 })
                    }
                    className="input-base w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    单买价比拼单高出 (¥)
                  </label>
                  <NumberInput
                    min={0}
                    step="0.5"
                    value={form.singlePriceMarkup}
                    onChange={(val) =>
                      setForm({ ...form, singlePriceMarkup: val ?? 0 })
                    }
                    className="input-base w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    默认库存
                  </label>
                  <NumberInput
                    integer
                    min={0}
                    value={form.defaultStock}
                    onChange={(val) =>
                      setForm({ ...form, defaultStock: val ?? 0 })
                    }
                    className="input-base w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    SKU 编码规则
                  </label>
                  <input
                    type="text"
                    value={form.skuCodePattern}
                    onChange={(e) =>
                      setForm({ ...form, skuCodePattern: e.target.value })
                    }
                    className="input-base w-full px-3 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    模板运费模板名（若店铺已设默认则优先用店铺）
                  </label>
                  <input
                    type="text"
                    value={form.shippingTemplate}
                    onChange={(e) =>
                      setForm({ ...form, shippingTemplate: e.target.value })
                    }
                    className="input-base w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    发货时间承诺
                  </label>
                  <input
                    type="text"
                    value={form.deliveryPromise}
                    onChange={(e) =>
                      setForm({ ...form, deliveryPromise: e.target.value })
                    }
                    className="input-base w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div className="col-span-2 md:col-span-4">
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    服务承诺（点击切换）
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {COMMON_PROMISES.map((p) => {
                      const active = form.servicePromises.includes(p);
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => togglePromise(p)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {p}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Variant Price Rules */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold text-slate-800">
                    款式关键词自动加价规则（匹配 SKU 图文件名）
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        variantPriceRules: [
                          ...form.variantPriceRules,
                          { keyword: '', priceDelta: 3, codeSuffix: '' },
                        ],
                      })
                    }
                    className="text-xs text-sky-700 hover:underline font-medium"
                  >
                    + 新增规则
                  </button>
                </div>
                <div className="space-y-2">
                  {form.variantPriceRules.map((rule, idx) => (
                    <div key={idx} className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        placeholder="关键词，如 磁吸"
                        value={rule.keyword}
                        onChange={(e) =>
                          updatePriceRule(idx, { keyword: e.target.value })
                        }
                        className="input-base px-3 py-1.5 text-xs w-40"
                      />
                      <span className="text-xs text-slate-600">加价 ¥</span>
                      <NumberInput
                        step="0.5"
                        value={rule.priceDelta}
                        onChange={(val) =>
                          updatePriceRule(idx, { priceDelta: val ?? 0 })
                        }
                        className="input-base px-2.5 py-1.5 text-xs w-24"
                      />
                      <span className="text-xs text-slate-600">编码后缀</span>
                      <input
                        type="text"
                        placeholder="如 MAG"
                        value={rule.codeSuffix || ''}
                        onChange={(e) =>
                          updatePriceRule(idx, { codeSuffix: e.target.value })
                        }
                        className="input-base px-2.5 py-1.5 text-xs w-24 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            variantPriceRules: form.variantPriceRules.filter(
                              (_, i) => i !== idx,
                            ),
                          })
                        }
                        className="text-xs text-rose-600 hover:underline"
                      >
                        删除
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Attributes */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold text-slate-800">
                    拼多多手机壳类目属性预设
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setAttrRows((prev) => [
                        ...prev,
                        {
                          id: `attr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          key: '',
                          value: '',
                        },
                      ])
                    }
                    className="text-xs text-sky-700 hover:underline font-medium"
                  >
                    + 添加属性
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {attrRows.map((row) => (
                    <div key={row.id} className="flex gap-1.5 items-center">
                      <input
                        type="text"
                        value={row.key}
                        placeholder="属性名"
                        onChange={(e) =>
                          setAttrRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, key: e.target.value } : r,
                            ),
                          )
                        }
                        className="input-base px-2.5 py-1.5 text-xs w-36 bg-slate-50 font-medium"
                      />
                      <input
                        type="text"
                        value={row.value}
                        placeholder="属性值"
                        onChange={(e) =>
                          setAttrRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? { ...r, value: e.target.value }
                                : r,
                            ),
                          )
                        }
                        className="input-base px-2.5 py-1.5 text-xs flex-1"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setAttrRows((prev) =>
                            prev.filter((r) => r.id !== row.id),
                          )
                        }
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        title="删除该属性"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Applicable Device Models (grouped by brand -> series) */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-800 tabular-nums">
                    勾选本模板包含的适用机型（已选 {form.modelSelections.length} 项，右侧可设单独加价）
                  </h3>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="搜索品牌 / 系列 / 机型..."
                      value={tplModelSearch}
                      onChange={(e) => setTplModelSearch(e.target.value)}
                      className="input-base pl-8 pr-3 py-1 text-xs w-52"
                    />
                  </div>
                </div>

                {groupedModels.map(({ brand, all, series }) => {
                  const selectedInBrand = all.filter((m) =>
                    form.modelSelections.some((s) => s.modelId === m.id),
                  ).length;
                  return (
                    <div key={brand} className="card-inset p-3.5 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-bold text-slate-800 tabular-nums">
                          {brand}（{selectedInBrand}/{all.length}）
                        </div>
                        <div className="flex items-center gap-3 text-xs">
                          <button
                            type="button"
                            onClick={() => toggleModelBatch(all, true)}
                            className="text-sky-700 hover:underline font-medium"
                          >
                            全选{brand}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleModelBatch(all, false)}
                            className="text-slate-600 hover:underline"
                          >
                            清空
                          </button>
                        </div>
                      </div>

                      {series.map(([seriesName, list]) => {
                        const allSeriesSelected = list.every((m) =>
                          form.modelSelections.some((s) => s.modelId === m.id),
                        );
                        return (
                          <div key={seriesName} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs text-slate-600">
                              <span className="font-medium">{seriesName}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  toggleModelBatch(list, !allSeriesSelected)
                                }
                                className="text-slate-500 hover:text-slate-900 underline"
                              >
                                {allSeriesSelected ? '取消本系列' : '全选本系列'}
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                              {list.map((m) => {
                                const sel = form.modelSelections.find(
                                  (s) => s.modelId === m.id,
                                );
                                const checked = Boolean(sel);
                                return (
                                  <div
                                    key={m.id}
                                    onClick={() => toggleModelInTemplate(m.id)}
                                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                                      checked
                                        ? 'bg-white border-rose-300'
                                        : 'bg-white/50 border-slate-200 text-slate-600 hover:bg-white'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 truncate flex-1">
                                      <AppCheckbox
                                        size="sm"
                                        checked={checked}
                                        onChange={() => toggleModelInTemplate(m.id)}
                                      />
                                      <span className="truncate font-medium">
                                        {m.name}
                                      </span>
                                    </div>
                                    {checked && (
                                      <div onClick={(e) => e.stopPropagation()}>
                                        <NumberInput
                                          allowEmpty
                                          step="0.5"
                                          placeholder={`+${m.priceDelta}`}
                                          value={sel?.priceDeltaOverride ?? null}
                                          onChange={(val) =>
                                            setForm({
                                              ...form,
                                              modelSelections:
                                                form.modelSelections.map((s) =>
                                                  s.modelId === m.id
                                                    ? {
                                                        ...s,
                                                        priceDeltaOverride:
                                                          val === null
                                                            ? undefined
                                                            : val,
                                                      }
                                                    : s,
                                                ),
                                            })
                                          }
                                          title="本模板单独加价覆盖 (¥)"
                                          className="w-14 px-1.5 py-0.5 border border-slate-200 rounded text-xs text-right"
                                        />
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'attributes' && (
        <AttributeTemplateEditor
          templates={attributeTemplates}
          products={products}
          onRefresh={onRefresh}
        />
      )}

      {subTab === 'colors' && (
        <ColorTemplateEditor
          templates={colorTemplates}
          products={products}
          onRefresh={onRefresh}
        />
      )}

      {subTab === 'prices' && (
        <PriceTemplateEditor
          templates={priceTemplates}
          products={products}
          onRefresh={onRefresh}
        />
      )}

      {subTab === 'models' && (
        <div className="card-surface p-5 space-y-4">
          <div className="flex flex-wrap items-end gap-2.5 card-inset p-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                品牌
              </label>
              <input
                type="text"
                value={modelForm.brand}
                onChange={(e) =>
                  setModelForm({ ...modelForm, brand: e.target.value })
                }
                className="input-base px-3 py-1.5 text-xs w-24"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                系列
              </label>
              <input
                type="text"
                value={modelForm.series}
                onChange={(e) =>
                  setModelForm({ ...modelForm, series: e.target.value })
                }
                className="input-base px-3 py-1.5 text-xs w-36"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                机型规格名
              </label>
              <input
                type="text"
                placeholder="如 iPhone 16e"
                value={modelForm.name}
                onChange={(e) =>
                  setModelForm({ ...modelForm, name: e.target.value })
                }
                className="input-base px-3 py-1.5 text-xs w-44"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                编码简码
              </label>
              <input
                type="text"
                placeholder="如 IP16E"
                value={modelForm.code}
                onChange={(e) =>
                  setModelForm({ ...modelForm, code: e.target.value })
                }
                className="input-base px-3 py-1.5 text-xs w-28 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                默认加价(¥)
              </label>
              <NumberInput
                step="0.5"
                value={modelForm.priceDelta}
                onChange={(val) =>
                  setModelForm({ ...modelForm, priceDelta: val ?? 0 })
                }
                className="input-base px-3 py-1.5 text-xs w-24"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                排序值
              </label>
              <NumberInput
                integer
                value={modelForm.sortOrder}
                onChange={(val) =>
                  setModelForm({ ...modelForm, sortOrder: val ?? 100 })
                }
                className="input-base px-3 py-1.5 text-xs w-20"
                title="数值越小越靠前"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleSaveModel()}
              className="btn-dark inline-flex items-center gap-1 px-4 py-1.5 rounded-xl text-xs font-medium"
            >
              {editingModelId ? (
                <>
                  <Save className="w-3.5 h-3.5" />
                  保存修改
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  新增机型
                </>
              )}
            </button>
            {editingModelId && (
              <button
                type="button"
                onClick={() => {
                  setEditingModelId(null);
                  setModelForm({
                    brand: '苹果',
                    series: 'iPhone 16 系列',
                    name: '',
                    code: '',
                    priceDelta: 0,
                    sortOrder: 100,
                  });
                }}
                className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs"
              >
                <X className="w-3.5 h-3.5" />
                取消
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-slate-600 tabular-nums">
              共 {filteredModelLib.length} 个机型（按排序值升序）
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="筛选品牌 / 机型 / 简码..."
                value={modelLibSearch}
                onChange={(e) => setModelLibSearch(e.target.value)}
                className="input-base pl-8 pr-3 py-1.5 text-xs w-56"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-600 font-semibold">
                <tr>
                  <th className="py-2.5 px-3 w-16">排序</th>
                  <th className="py-2.5 px-3">品牌</th>
                  <th className="py-2.5 px-3">系列</th>
                  <th className="py-2.5 px-3">机型规格名称</th>
                  <th className="py-2.5 px-3">商家简码</th>
                  <th className="py-2.5 px-3">默认加价</th>
                  <th className="py-2.5 px-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredModelLib.map((m) => (
                  <tr
                    key={m.id}
                    className={
                      editingModelId === m.id ? 'bg-amber-50/40' : 'hover:bg-slate-50'
                    }
                  >
                    <td className="py-2.5 px-3 font-mono text-slate-500 tabular-nums">
                      {m.sortOrder}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-800">{m.brand}</td>
                    <td className="py-2.5 px-3 text-slate-600">{m.series}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">
                      {m.name}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600">
                      {m.code}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums">
                      {m.priceDelta > 0
                        ? `+¥${m.priceDelta}`
                        : m.priceDelta < 0
                          ? `-¥${Math.abs(m.priceDelta)}`
                          : '¥0'}
                    </td>
                    <td className="py-2.5 px-3 text-right space-x-3">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingModelId(m.id);
                          setModelForm({
                            brand: m.brand,
                            series: m.series,
                            name: m.name,
                            code: m.code,
                            priceDelta: m.priceDelta,
                            sortOrder: m.sortOrder,
                          });
                        }}
                        className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium"
                      >
                        <Pencil className="w-3 h-3" />
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteModel(m)}
                        className="text-rose-600 hover:underline font-medium"
                      >
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
