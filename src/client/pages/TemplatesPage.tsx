import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Save,
  Trash2,
  Smartphone,
  Layers,
  Check,
  Pencil,
  X,
} from 'lucide-react';
import type {
  CaseTemplate,
  DeviceModel,
  VariantPriceRule,
} from '@shared/types';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import {
  calcPddTitleUnits,
  renderTemplateTitlePreview,
} from '../utils/format';

interface Props {
  isActive: boolean;
  templates: CaseTemplate[];
  models: DeviceModel[];
  onRefresh: () => Promise<void>;
}

interface AttrRow {
  id: string;
  key: string;
  value: string;
}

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
  models,
  onRefresh,
}: Props) {
  const toast = useToast();
  const confirm = useConfirm();

  const [subTab, setSubTab] = useState<'templates' | 'models'>('templates');
  const [activeId, setActiveId] = useState<string>(templates[0]?.id || '');
  const [form, setForm] = useState<CaseTemplate | null>(null);
  const [attrRows, setAttrRows] = useState<AttrRow[]>([]);
  const [saving, setSaving] = useState(false);

  const lastSavedSnapshotRef = useRef<string>('');
  const loadedIdRef = useRef<string>('');

  // 机型录入 / 编辑状态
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
    if (found.id !== activeId) {
      setActiveId(found.id);
    }
    if (loadedIdRef.current !== found.id) {
      syncFromTemplate(found);
    }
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

  const modelsByBrand = useMemo(() => {
    const map = new Map<string, DeviceModel[]>();
    for (const m of models) {
      const list = map.get(m.brand) || [];
      list.push(m);
      map.set(m.brand, list);
    }
    return Array.from(map.entries());
  }, [models]);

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
      toast.success(`模板「${saved.name}」已保存`);
    } catch (err) {
      toast.error(
        `保存模板失败：${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setSaving(false);
    }
  }, [form, attrRows, syncFromTemplate, onRefresh, toast]);

  // Ctrl+S 快捷键保存模板
  useEffect(() => {
    if (!isActive || subTab !== 'templates' || !form) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveTemplate();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, subTab, form, handleSaveTemplate]);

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
      attributes:
        base?.attributes || { 适用手机品牌: 'Apple/苹果', 材质: 'TPU软壳' },
      titleTemplate:
        base?.titleTemplate ||
        '适用{brand}{coreModels}{material}{style}{name}防摔手机壳',
      brandLabel: '苹果',
      coreModelsLabel: 'iPhone16/15/14',
      materialLabel: '防摔软壳',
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
    toast.success('已创建新模板');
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

  const toggleBrandModels = (list: DeviceModel[], selectAll: boolean) => {
    if (!form) return;
    const brandIds = new Set(list.map((m) => m.id));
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
        modelSelections: form.modelSelections.filter(
          (s) => !brandIds.has(s.modelId),
        ),
      });
    }
  };

  const updateModelOverride = (modelId: string, val: string) => {
    if (!form) return;
    setForm({
      ...form,
      modelSelections: form.modelSelections.map((s) =>
        s.modelId === modelId
          ? {
              ...s,
              priceDeltaOverride: val === '' ? undefined : Number(val),
            }
          : s,
      ),
    });
  };

  const addAttrRow = () => {
    setAttrRows((prev) => [
      ...prev,
      {
        id: `attr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        key: '新属性名',
        value: '属性值',
      },
    ]);
  };

  const updatePriceRule = (
    idx: number,
    patch: Partial<VariantPriceRule>,
  ) => {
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
      description: '删除后，已勾选中该机型的模板在下次重算时将不再生成此机型 SKU。',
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

  const previewTitle = form ? renderTemplateTitlePreview(form) : '';
  const previewTitleStats = calcPddTitleUnits(previewTitle);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubTab('templates')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'templates'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white border border-slate-200/80 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Layers className="w-4 h-4" />
            手机壳上架模板 ({templates.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('models')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'models'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white border border-slate-200/80 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            通用手机机型库 ({models.length})
          </button>
        </div>
      </div>

      {subTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Template Sidebar */}
          <div className="lg:col-span-3 card-surface p-3.5 space-y-2 h-fit">
            <button
              type="button"
              onClick={() => void handleNewTemplate()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors"
            >
              <Plus className="w-4 h-4" />
              新建手机壳模板
            </button>
            <div className="space-y-1.5 pt-2">
              {templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void handleSelectTemplate(t)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition-all ${
                    t.id === activeId
                      ? 'bg-rose-50/80 border-rose-200 text-[#e02e24] font-semibold'
                      : 'bg-white border-slate-100 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="truncate">{t.name}</div>
                  <div className="text-[11px] opacity-75 mt-0.5 tabular-nums">
                    {t.modelSelections.length} 款机型 · 基准价 ¥{t.baseGroupPrice}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Template Editor */}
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
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-medium shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                      未保存
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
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
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#e02e24] text-white text-xs font-semibold hover:bg-[#c8231a] disabled:opacity-45 shadow-xs transition-colors"
                    title="快捷键 Ctrl+S"
                  >
                    <Save className="w-4 h-4" />
                    {saving ? '保存中...' : '保存模板 (Ctrl+S)'}
                  </button>
                </div>
              </div>

              {/* Title & Keywords + Live Preview */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      自动标题拼接模板（支持 {'{brand}'} {'{coreModels}'} {'{material}'} {'{style}'} {'{name}'} {'{styleCode}'}）
                    </label>
                    <input
                      type="text"
                      value={form.titleTemplate}
                      onChange={(e) =>
                        setForm({ ...form, titleTemplate: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/15"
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
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-sm"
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
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-sm"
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
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-sm"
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
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>

                {/* Live Preview Box */}
                <div className="card-inset px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <span className="text-slate-500 mr-2">
                      实时效果预览（以「KC101 奶油小熊气囊壳」为例）：
                    </span>
                    <span className="font-semibold text-slate-900">
                      {previewTitle}
                    </span>
                  </div>
                  <span
                    className={`font-medium tabular-nums shrink-0 ${
                      previewTitleStats.isOver
                        ? 'text-rose-600 font-semibold'
                        : previewTitleStats.isNear
                          ? 'text-amber-600'
                          : 'text-emerald-700'
                    }`}
                  >
                    等效 {previewTitleStats.units} / {previewTitleStats.maxUnits} 字符
                  </span>
                </div>
              </div>

              {/* Price & Logistics */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 card-inset p-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    基准拼单价 (¥)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={form.baseGroupPrice}
                    onChange={(e) =>
                      setForm({ ...form, baseGroupPrice: Number(e.target.value) })
                    }
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    单买价比拼单高出 (¥)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={form.singlePriceMarkup}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        singlePriceMarkup: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    默认库存
                  </label>
                  <input
                    type="number"
                    value={form.defaultStock}
                    onChange={(e) =>
                      setForm({ ...form, defaultStock: Number(e.target.value) })
                    }
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm tabular-nums"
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
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    默认运费模板名
                  </label>
                  <input
                    type="text"
                    value={form.shippingTemplate}
                    onChange={(e) =>
                      setForm({ ...form, shippingTemplate: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm"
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
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm"
                  />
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
                    className="text-xs text-sky-600 hover:underline font-medium"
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
                        className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-40"
                      />
                      <span className="text-xs text-slate-500">加价 ¥</span>
                      <input
                        type="number"
                        step="0.5"
                        value={rule.priceDelta}
                        onChange={(e) =>
                          updatePriceRule(idx, {
                            priceDelta: Number(e.target.value),
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs w-24 tabular-nums"
                      />
                      <span className="text-xs text-slate-500">编码后缀</span>
                      <input
                        type="text"
                        placeholder="如 MAG"
                        value={rule.codeSuffix || ''}
                        onChange={(e) =>
                          updatePriceRule(idx, { codeSuffix: e.target.value })
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs w-24 font-mono"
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
                        className="text-xs text-rose-500 hover:underline"
                      >
                        删除
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Attributes (fixed key bug!) */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold text-slate-800">
                    拼多多手机壳类目属性预设
                  </h3>
                  <button
                    type="button"
                    onClick={addAttrRow}
                    className="text-xs text-sky-600 hover:underline font-medium"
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
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs w-36 bg-slate-50 font-medium"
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
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs flex-1"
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

              {/* Applicable Device Models */}
              <div>
                <h3 className="text-xs font-semibold text-slate-800 mb-2 tabular-nums">
                  勾选本模板包含的适用机型（已选 {form.modelSelections.length} 项，右侧可设单独加价覆盖）
                </h3>
                <div className="space-y-3">
                  {modelsByBrand.map(([brand, list]) => {
                    const selectedInBrand = list.filter((m) =>
                      form.modelSelections.some((s) => s.modelId === m.id),
                    ).length;
                    return (
                      <div key={brand} className="card-inset p-3">
                        <div className="flex items-center justify-between mb-2">
                          <div className="text-xs font-bold text-slate-700 tabular-nums">
                            {brand}（{selectedInBrand}/{list.length}）
                          </div>
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() => toggleBrandModels(list, true)}
                              className="text-sky-600 hover:underline font-medium"
                            >
                              全选{brand}
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleBrandModels(list, false)}
                              className="text-slate-500 hover:underline"
                            >
                              清空
                            </button>
                          </div>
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
                                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                                  checked
                                    ? 'bg-white border-rose-300 shadow-2xs'
                                    : 'bg-slate-100/70 border-slate-200 text-slate-500'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => toggleModelInTemplate(m.id)}
                                  className="flex items-center gap-1.5 text-left truncate flex-1"
                                >
                                  <span
                                    className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                      checked
                                        ? 'bg-[#e02e24] border-[#e02e24] text-white'
                                        : 'border-slate-300 bg-white'
                                    }`}
                                  >
                                    {checked && <Check className="w-3 h-3" />}
                                  </span>
                                  <span className="truncate font-medium">
                                    {m.name}
                                  </span>
                                </button>
                                {checked && (
                                  <input
                                    type="number"
                                    step="0.5"
                                    placeholder={`+${m.priceDelta}`}
                                    value={sel?.priceDeltaOverride ?? ''}
                                    onChange={(e) =>
                                      updateModelOverride(m.id, e.target.value)
                                    }
                                    title="本模板单独加价覆盖"
                                    className="w-14 px-1.5 py-0.5 border border-slate-200 rounded text-[11px] text-right tabular-nums"
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'models' && (
        <div className="card-surface p-5 space-y-4">
          <div className="flex flex-wrap items-end gap-2.5 card-inset p-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                品牌
              </label>
              <input
                type="text"
                value={modelForm.brand}
                onChange={(e) =>
                  setModelForm({ ...modelForm, brand: e.target.value })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-24 bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                系列
              </label>
              <input
                type="text"
                value={modelForm.series}
                onChange={(e) =>
                  setModelForm({ ...modelForm, series: e.target.value })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-36 bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                机型规格名
              </label>
              <input
                type="text"
                placeholder="如 iPhone 16e"
                value={modelForm.name}
                onChange={(e) =>
                  setModelForm({ ...modelForm, name: e.target.value })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-44 bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                编码简码
              </label>
              <input
                type="text"
                placeholder="如 IP16E"
                value={modelForm.code}
                onChange={(e) =>
                  setModelForm({ ...modelForm, code: e.target.value })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-28 font-mono bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                默认加价(¥)
              </label>
              <input
                type="number"
                step="0.5"
                value={modelForm.priceDelta}
                onChange={(e) =>
                  setModelForm({
                    ...modelForm,
                    priceDelta: Number(e.target.value),
                  })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-24 bg-white tabular-nums"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleSaveModel()}
              className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
            >
              {editingModelId ? (
                <>
                  <Save className="w-3.5 h-3.5" />
                  保存机型修改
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
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-600 hover:bg-slate-50"
              >
                <X className="w-3.5 h-3.5" />
                取消编辑
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500">
                <tr>
                  <th className="py-2.5 px-3">品牌</th>
                  <th className="py-2.5 px-3">系列</th>
                  <th className="py-2.5 px-3">机型规格名称</th>
                  <th className="py-2.5 px-3">商家简码</th>
                  <th className="py-2.5 px-3">默认加价</th>
                  <th className="py-2.5 px-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {models.map((m) => (
                  <tr
                    key={m.id}
                    className={
                      editingModelId === m.id ? 'bg-amber-50/40' : 'hover:bg-slate-50'
                    }
                  >
                    <td className="py-2.5 px-3 font-medium">{m.brand}</td>
                    <td className="py-2.5 px-3 text-slate-500">{m.series}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">
                      {m.name}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600">
                      {m.code}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums">
                      {m.priceDelta > 0 ? `+¥${m.priceDelta}` : '¥0'}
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
                        className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
                      >
                        <Pencil className="w-3 h-3" />
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteModel(m)}
                        className="text-rose-500 hover:underline"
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
