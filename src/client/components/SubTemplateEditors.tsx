import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Save,
  Trash2,
  CopyPlus,
  Loader2,
  ScanEye,
  Calculator,
  Sparkles,
  Palette,
  Tag,
  BadgeDollarSign,
} from 'lucide-react';
import type {
  AttributeFieldInputType,
  AttributeTemplate,
  ColorApplyMode,
  ColorTemplate,
  PriceEndingRule,
  PriceTemplate,
  ProductItem,
} from '@shared/types';
import { PDD_CASE_ATTRIBUTE_PRESETS } from '@shared/catalogPresets';
import { api } from '../api/client';
import { NumberInput } from './NumberInput';
import { AppCheckbox } from './AppCheckbox';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';

const COMMON_PROMISES = [
  '7天无理由退换',
  '假一赔十',
  '坏单包赔',
  '极速退款',
  '退货包运费',
  '顺丰包邮',
];

const ENDING_LABELS: Record<PriceEndingRule, string> = {
  none: '不处理尾数（保留两位）',
  dot8: '统一 .8 结尾（如 16.8）',
  dot9: '统一 .9 结尾（如 16.9）',
  dot99: '统一 .99 结尾（如 16.99）',
  ceil_int: '向上取整元（如 17）',
};

const APPLY_MODE_LABELS: Record<ColorApplyMode, string> = {
  match_existing: '仅匹配已有 SKU 图（规范命名与编码）',
  match_and_fill: '匹配已有 SKU 图 + 补齐缺失颜色',
  replace_all: '按模板全量重置颜色列表',
};

function applyEndingPreview(price: number, rule: PriceEndingRule): number {
  const safe = Math.max(0.01, Math.round(price * 100) / 100);
  if (rule === 'none') return safe;
  if (rule === 'ceil_int') return Math.max(1, Math.ceil(safe));
  const ending = rule === 'dot8' ? 0.8 : rule === 'dot9' ? 0.9 : 0.99;
  const base = Math.floor(safe);
  const cand = Math.round((base + ending) * 100) / 100;
  return cand < safe - 0.5 ? Math.round((base + 1 + ending) * 100) / 100 : Math.max(ending, cand);
}

// ==================== 1. 商品属性模板编辑器 ====================

export function AttributeTemplateEditor({
  templates,
  products,
  onRefresh,
}: {
  templates: AttributeTemplate[];
  products: ProductItem[];
  onRefresh: () => Promise<void>;
}) {
  const toast = useToast();
  const confirm = useConfirm();

  const [activeId, setActiveId] = useState(templates[0]?.id || '');
  const [form, setForm] = useState<AttributeTemplate | null>(null);
  const [saving, setSaving] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [showLogistics, setShowLogistics] = useState(false);

  useEffect(() => {
    const found = templates.find((t) => t.id === activeId) || templates[0];
    if (!found) {
      setForm(null);
      return;
    }
    if (found.id !== activeId) setActiveId(found.id);
    setForm(structuredClone(found));
    setShowLogistics(
      Boolean(
        (found.categoryPath && found.categoryPath.length > 0) ||
          found.shippingTemplate ||
          found.deliveryPromise ||
          (found.servicePromises && found.servicePromises.length > 0),
      ),
    );
  }, [templates, activeId]);

  const handleCreate = async () => {
    const created = await api.saveAttributeTemplate({
      name: '新建商品属性模板',
      description: '',
      brandHint: '苹果',
      fields: [
        { key: '适用手机品牌', value: 'Apple/苹果', required: true, inputType: 'select' },
        { key: '保护套质地', value: '液态硅胶', required: true, inputType: 'select' },
        { key: '材质', value: 'TPU软壳', required: true, inputType: 'select' },
        { key: '款式', value: '全包', required: true, inputType: 'select' },
      ],
    });
    setActiveId(created.id);
    await onRefresh();
    toast.success('已创建空白商品属性模板');
  };

  const handleCaptureFromWorkbench = async () => {
    setCapturing(true);
    try {
      const snap = await api.captureWorkbenchPage({});
      const entries = Object.entries(snap.extractedAttributes || {});
      if (entries.length === 0) {
        toast.warning(
          '已读取工作台当前页，但未提取到已填写的属性字段；请先在拼多多发布页填好属性再抓取',
        );
        return;
      }
      const created = await api.saveAttributeTemplate({
        name: `工作台抓取属性 - ${(snap.goodsTitle || '拼多多发布页').slice(0, 14)}`,
        description: `于 ${new Date().toLocaleString()} 从工作台（${snap.channel.toUpperCase()}）一键抓取`,
        brandHint: entries.find(([k]) => k.includes('品牌'))?.[1] || '',
        fields: entries.map(([key, value]) => ({
          key,
          value,
          required: ['适用手机品牌', '材质', '保护套质地', '款式'].includes(key),
          inputType: 'select' as const,
        })),
      });
      setActiveId(created.id);
      await onRefresh();
      toast.success(`已从工作台抓取 ${entries.length} 项商品属性并存为新模板`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCapturing(false);
    }
  };

  const handleDuplicate = async () => {
    if (!form) return;
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = form;
    const created = await api.saveAttributeTemplate({
      ...rest,
      name: `${form.name}（副本）`,
    });
    setActiveId(created.id);
    await onRefresh();
    toast.success(`已复制属性模板「${created.name}」`);
  };

  const handleDelete = async () => {
    if (!form) return;
    const ok = await confirm({
      title: `删除属性模板「${form.name}」？`,
      description: '已绑定该模板的总模板和商品会自动解除关联，但保留已有商品手工覆写属性。',
      confirmLabel: '确认删除',
      cancelLabel: '取消',
      tone: 'danger',
    });
    if (!ok) return;
    await api.deleteAttributeTemplate(form.id);
    setActiveId('');
    await onRefresh();
    toast.success('已删除属性模板');
  };

  const handleSave = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const saved = await api.saveAttributeTemplate(form);
      await onRefresh();
      const linkedIds = products
        .filter(
          (p) =>
            p.attributeTemplateId === saved.id &&
            p.status !== 'queued' &&
            p.status !== 'running',
        )
        .map((p) => p.id);
      if (linkedIds.length > 0) {
        toast.success(
          `属性模板「${saved.name}」已保存，关联了 ${linkedIds.length} 款未上架商品（推送草稿箱时将自动按新属性填入）。`,
        );
      } else {
        toast.success(`属性模板「${saved.name}」已保存`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const addPresetField = (presetKey: string) => {
    if (!form) return;
    const preset = PDD_CASE_ATTRIBUTE_PRESETS.find((p) => p.key === presetKey);
    if (!preset) return;
    if (form.fields.some((f) => f.key === preset.key)) {
      toast.info(`属性「${preset.key}」已在当前列表中`);
      return;
    }
    setForm({
      ...form,
      fields: [
        ...form.fields,
        {
          key: preset.key,
          value: preset.options[0] || '',
          required: Boolean(preset.required),
          inputType: preset.inputType,
        },
      ],
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div className="lg:col-span-3 card-surface p-3.5 space-y-2 h-fit">
        <button
          type="button"
          onClick={() => void handleCreate()}
          className="btn-dark w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium"
        >
          <Plus className="w-4 h-4" />
          新建属性模板
        </button>
        <button
          type="button"
          disabled={capturing}
          onClick={() => void handleCaptureFromWorkbench()}
          className="btn-secondary w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium disabled:opacity-50"
          title="从已打开的拼多多商家工作台发布页直接提取商品属性保存为模板"
        >
          {capturing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ScanEye className="w-3.5 h-3.5 text-sky-600" />
          )}
          从工作台当前页抓取
        </button>
        <div className="space-y-1.5 pt-2">
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveId(t.id)}
              className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition-all ${
                t.id === activeId
                  ? 'bg-rose-50/80 border-rose-200 text-[#c8231a] font-semibold'
                  : 'bg-white border-slate-100 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="truncate">{t.name}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {t.fields.length} 项属性
                {t.brandHint ? ` · ${t.brandHint}` : ''}
              </div>
            </button>
          ))}
        </div>
      </div>

      {form && (
        <div className="lg:col-span-9 card-surface p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 flex-1 min-w-[240px]">
              <Tag className="w-4 h-4 text-rose-600 shrink-0" />
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="flex-1 max-w-md text-base font-semibold text-slate-900 border-b border-transparent hover:border-slate-300 focus:border-slate-900 focus:outline-none py-0.5"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDuplicate()}
                className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium"
              >
                <CopyPlus className="w-3.5 h-3.5" />
                复制
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                保存属性模板
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                模板用途说明
              </label>
              <input
                type="text"
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder="例如：适用于苹果全系液态硅胶软壳"
                className="input-base w-full px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                适用品牌标签（便于筛选）
              </label>
              <input
                type="text"
                value={form.brandHint}
                onChange={(e) =>
                  setForm({ ...form, brandHint: e.target.value })
                }
                placeholder="苹果 / 华为 / 通用"
                className="input-base w-full px-3 py-1.5 text-xs"
              />
            </div>
          </div>

          {/* 快捷添加常用手机壳属性 */}
          <div className="card-inset p-3.5 space-y-2">
            <div className="text-xs font-semibold text-slate-700">
              点击快速添加拼多多手机壳常用属性字段：
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PDD_CASE_ATTRIBUTE_PRESETS.map((p) => {
                const exists = form.fields.some((f) => f.key === p.key);
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => addPresetField(p.key)}
                    className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                      exists
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {exists ? '✓ ' : '+ '}
                    {p.key}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 属性键值对编辑列表 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800">
                商品属性明细（共 {form.fields.length} 项 · 下拉输入可直接选常用候选值）
              </h3>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    fields: [
                      ...form.fields,
                      { key: '', value: '', required: false, inputType: 'text' },
                    ],
                  })
                }
                className="text-xs text-sky-700 hover:underline font-medium"
              >
                + 新增自定义属性行
              </button>
            </div>
            <div className="space-y-2">
              {form.fields.map((field, idx) => {
                const preset = PDD_CASE_ATTRIBUTE_PRESETS.find(
                  (p) => p.key === field.key,
                );
                const listId = `attr-preset-${idx}`;
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-center bg-slate-50/70 p-2 rounded-xl border border-slate-100"
                  >
                    <input
                      type="text"
                      value={field.key}
                      placeholder="属性名"
                      onChange={(e) =>
                        setForm({
                          ...form,
                          fields: form.fields.map((f, i) =>
                            i === idx ? { ...f, key: e.target.value } : f,
                          ),
                        })
                      }
                      className="input-base col-span-3 px-2.5 py-1.5 text-xs font-medium"
                    />
                    <div className="col-span-4">
                      <input
                        type="text"
                        list={preset ? listId : undefined}
                        value={field.value}
                        placeholder={preset?.placeholder || '属性值（多选用 / 分隔）'}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            fields: form.fields.map((f, i) =>
                              i === idx ? { ...f, value: e.target.value } : f,
                            ),
                          })
                        }
                        className="input-base w-full px-2.5 py-1.5 text-xs"
                      />
                      {preset && (
                        <datalist id={listId}>
                          {preset.options.map((opt) => (
                            <option key={opt} value={opt} />
                          ))}
                        </datalist>
                      )}
                    </div>
                    <select
                      value={field.inputType || 'select'}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          fields: form.fields.map((f, i) =>
                            i === idx
                              ? {
                                  ...f,
                                  inputType: e.target
                                    .value as AttributeFieldInputType,
                                }
                              : f,
                          ),
                        })
                      }
                      className="select-base col-span-2 pl-2 py-1.5 text-xs"
                    >
                      <option value="select">下拉单选</option>
                      <option value="multi_select">多选标签</option>
                      <option value="text">文本输入</option>
                    </select>
                    <label className="col-span-2 inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                      <AppCheckbox
                        checked={Boolean(field.required)}
                        onChange={() =>
                          setForm({
                            ...form,
                            fields: form.fields.map((f, i) =>
                              i === idx ? { ...f, required: !f.required } : f,
                            ),
                          })
                        }
                      />
                      必填项
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          fields: form.fields.filter((_, i) => i !== idx),
                        })
                      }
                      className="col-span-1 text-right text-slate-400 hover:text-rose-600 pr-1"
                    >
                      <Trash2 className="w-3.5 h-3.5 inline" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 可选：附带类目路径与履约项 */}
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <AppCheckbox
                checked={showLogistics}
                onChange={() => {
                  const next = !showLogistics;
                  setShowLogistics(next);
                  if (!next) {
                    setForm({
                      ...form,
                      categoryPath: undefined,
                      shippingTemplate: undefined,
                      deliveryPromise: undefined,
                      servicePromises: undefined,
                    });
                  }
                }}
              />
              附带可选类目路径与运费/服务承诺（不勾选则自动沿用上架总模板或店铺默认）
            </label>

            {showLogistics && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 card-inset p-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    拼多多类目路径（用 &gt; 分隔）
                  </label>
                  <input
                    type="text"
                    value={(form.categoryPath || []).join(' > ')}
                    placeholder="3C数码配件 > 手机配件 > 手机保护套/壳"
                    onChange={(e) =>
                      setForm({
                        ...form,
                        categoryPath: e.target.value
                          .split('>')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="input-base w-full px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    运费模板名称
                  </label>
                  <input
                    type="text"
                    value={form.shippingTemplate || ''}
                    placeholder="全国包邮模板"
                    onChange={(e) =>
                      setForm({ ...form, shippingTemplate: e.target.value })
                    }
                    className="input-base w-full px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    发货时间承诺
                  </label>
                  <input
                    type="text"
                    value={form.deliveryPromise || ''}
                    placeholder="48小时内发货"
                    onChange={(e) =>
                      setForm({ ...form, deliveryPromise: e.target.value })
                    }
                    className="input-base w-full px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    服务承诺
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {COMMON_PROMISES.map((p) => {
                      const active = (form.servicePromises || []).includes(p);
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => {
                            const cur = form.servicePromises || [];
                            setForm({
                              ...form,
                              servicePromises: active
                                ? cur.filter((x) => x !== p)
                                : [...cur, p],
                            });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs border ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200'
                          }`}
                        >
                          {p}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ==================== 2. 产品颜色模板编辑器 ====================

export function ColorTemplateEditor({
  templates,
  products,
  onRefresh,
}: {
  templates: ColorTemplate[];
  products: ProductItem[];
  onRefresh: () => Promise<void>;
}) {
  const toast = useToast();
  const confirm = useConfirm();

  const [activeId, setActiveId] = useState(templates[0]?.id || '');
  const [form, setForm] = useState<ColorTemplate | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const found = templates.find((t) => t.id === activeId) || templates[0];
    if (!found) {
      setForm(null);
      return;
    }
    if (found.id !== activeId) setActiveId(found.id);
    setForm(structuredClone(found));
  }, [templates, activeId]);

  const expandedPreview = useMemo(() => {
    if (!form) return [];
    const colors = form.items.filter((i) => i.enabled && i.name.trim());
    const addons = form.addons.filter((a) => a.enabled && a.name.trim());
    if (addons.length === 0) {
      return colors.map((c) => ({
        label: c.name,
        code: c.code || 'CLR',
        delta: c.priceDelta,
        hex: c.hexColor || '#94a3b8',
      }));
    }
    const list: Array<{ label: string; code: string; delta: number; hex: string }> = [];
    for (const c of colors) {
      for (const a of addons) {
        const sep = a.joinSeparator ?? '-';
        const label = a.name.startsWith('+')
          ? `${c.name}${a.name}`
          : `${c.name}${sep}${a.name}`;
        list.push({
          label,
          code: `${c.code || 'CLR'}${a.codeSuffix || ''}`,
          delta: Math.round((c.priceDelta + a.priceDelta) * 100) / 100,
          hex: c.hexColor || '#94a3b8',
        });
      }
    }
    return list;
  }, [form]);

  const handleCreate = async () => {
    const created = await api.saveColorTemplate({
      name: '新建产品颜色模板',
      description: '',
      defaultApplyMode: 'match_existing',
      items: [
        {
          id: `ci-${Date.now()}-1`,
          name: '暗夜黑',
          aliases: ['黑', '黑色'],
          code: 'BLK',
          hexColor: '#1e293b',
          priceDelta: 0,
          defaultImagePath: null,
          enabled: true,
          sortOrder: 10,
        },
        {
          id: `ci-${Date.now()}-2`,
          name: '奶油白',
          aliases: ['白', '奶白'],
          code: 'WHT',
          hexColor: '#f8f5ee',
          priceDelta: 0,
          defaultImagePath: null,
          enabled: true,
          sortOrder: 20,
        },
      ],
      addons: [],
    });
    setActiveId(created.id);
    await onRefresh();
    toast.success('已创建新产品颜色模板');
  };

  const handleDuplicate = async () => {
    if (!form) return;
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = form;
    const created = await api.saveColorTemplate({
      ...rest,
      name: `${form.name}（副本）`,
    });
    setActiveId(created.id);
    await onRefresh();
    toast.success(`已复制颜色模板「${created.name}」`);
  };

  const handleDelete = async () => {
    if (!form) return;
    const ok = await confirm({
      title: `删除颜色模板「${form.name}」？`,
      description: '已生成的商品 SKU 颜色不受影响，仅解除与该模板的绑定。',
      confirmLabel: '确认删除',
      cancelLabel: '取消',
      tone: 'danger',
    });
    if (!ok) return;
    await api.deleteColorTemplate(form.id);
    setActiveId('');
    await onRefresh();
    toast.success('已删除产品颜色模板');
  };

  const handleSave = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const saved = await api.saveColorTemplate(form);
      await onRefresh();
      const linkedIds = products
        .filter(
          (p) =>
            p.colorTemplateId === saved.id &&
            p.status !== 'queued' &&
            p.status !== 'running',
        )
        .map((p) => p.id);
      if (linkedIds.length > 0) {
        toast.success(
          `颜色模板「${saved.name}」已保存，关联 ${linkedIds.length} 款未上架商品。`,
          {
            actionLabel: '一键同步颜色并重算 SKU',
            onAction: async () => {
              const res = await api.batchUpdateProducts({
                ids: linkedIds,
                colorTemplateId: saved.id,
                colorApplyMode: saved.defaultApplyMode,
                preserveCustomTitle: true,
              });
              await onRefresh();
              toast.success(`已同步更新 ${res.updatedCount} 款商品颜色与 SKU`);
            },
          },
        );
      } else {
        toast.success(`颜色模板「${saved.name}」已保存`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div className="lg:col-span-3 card-surface p-3.5 space-y-2 h-fit">
        <button
          type="button"
          onClick={() => void handleCreate()}
          className="btn-dark w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium"
        >
          <Plus className="w-4 h-4" />
          新建颜色模板
        </button>
        <div className="space-y-1.5 pt-2">
          {templates.map((t) => {
            const activeAddons = t.addons.filter((a) => a.enabled).length;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveId(t.id)}
                className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition-all ${
                  t.id === activeId
                    ? 'bg-rose-50/80 border-rose-200 text-[#c8231a] font-semibold'
                    : 'bg-white border-slate-100 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="truncate">{t.name}</div>
                <div className="flex items-center gap-1 mt-1">
                  {t.items.slice(0, 6).map((c) => (
                    <span
                      key={c.id}
                      className="w-3 h-3 rounded-full border border-slate-300/80 shrink-0"
                      style={{ backgroundColor: c.hexColor || '#cbd5e1' }}
                      title={c.name}
                    />
                  ))}
                  <span className="text-[11px] text-slate-500 ml-1">
                    {t.items.length} 色
                    {activeAddons > 0 ? ` × ${activeAddons} 版本` : ''}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {form && (
        <div className="lg:col-span-9 card-surface p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 flex-1 min-w-[240px]">
              <Palette className="w-4 h-4 text-rose-600 shrink-0" />
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="flex-1 max-w-md text-base font-semibold text-slate-900 border-b border-transparent hover:border-slate-300 focus:border-slate-900 focus:outline-none py-0.5"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDuplicate()}
                className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium"
              >
                <CopyPlus className="w-3.5 h-3.5" />
                复制
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                保存颜色模板
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                模板说明
              </label>
              <input
                type="text"
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder="例如：液态硅胶 6 大热销纯色，匹配 SKU 图文件名"
                className="input-base w-full px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                默认与商品 SKU 图结合模式
              </label>
              <select
                value={form.defaultApplyMode}
                onChange={(e) =>
                  setForm({
                    ...form,
                    defaultApplyMode: e.target.value as ColorApplyMode,
                  })
                }
                className="select-base w-full pl-3 py-1.5 text-xs"
              >
                {(Object.keys(APPLY_MODE_LABELS) as ColorApplyMode[]).map(
                  (mode) => (
                    <option key={mode} value={mode}>
                      {APPLY_MODE_LABELS[mode]}
                    </option>
                  ),
                )}
              </select>
            </div>
          </div>

          {/* 颜色明细表 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800">
                颜色清单（共 {form.items.length} 色 · 别名用于自动匹配本地 SKU 图文件名）
              </h3>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    items: [
                      ...form.items,
                      {
                        id: `ci-${Date.now()}`,
                        name: '',
                        aliases: [],
                        code: '',
                        hexColor: '#94a3b8',
                        priceDelta: 0,
                        defaultImagePath: null,
                        enabled: true,
                        sortOrder: (form.items.length + 1) * 10,
                      },
                    ],
                  })
                }
                className="text-xs text-sky-700 hover:underline font-medium"
              >
                + 添加颜色
              </button>
            </div>

            <div className="space-y-1.5">
              {form.items.map((item, idx) => (
                <div
                  key={item.id}
                  className="grid grid-cols-12 gap-2 items-center bg-slate-50/80 p-2 rounded-xl border border-slate-100"
                >
                  <div className="col-span-1 flex items-center gap-1.5">
                    <AppCheckbox
                      checked={item.enabled}
                      onChange={() =>
                        setForm({
                          ...form,
                          items: form.items.map((x, i) =>
                            i === idx ? { ...x, enabled: !x.enabled } : x,
                          ),
                        })
                      }
                    />
                    <input
                      type="color"
                      value={item.hexColor || '#94a3b8'}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          items: form.items.map((x, i) =>
                            i === idx ? { ...x, hexColor: e.target.value } : x,
                          ),
                        })
                      }
                      className="w-6 h-6 rounded border border-slate-200 cursor-pointer p-0 bg-transparent"
                      title="色块标记"
                    />
                  </div>
                  <input
                    type="text"
                    value={item.name}
                    placeholder="标准颜色名，如 暗夜黑"
                    onChange={(e) =>
                      setForm({
                        ...form,
                        items: form.items.map((x, i) =>
                          i === idx ? { ...x, name: e.target.value } : x,
                        ),
                      })
                    }
                    className="input-base col-span-2 px-2.5 py-1.5 text-xs font-medium"
                  />
                  <input
                    type="text"
                    value={item.aliases.join(', ')}
                    placeholder="别名(逗号分隔)，如 黑, 曜石黑"
                    onChange={(e) =>
                      setForm({
                        ...form,
                        items: form.items.map((x, i) =>
                          i === idx
                            ? {
                                ...x,
                                aliases: e.target.value
                                  .split(/[,，、]+/)
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              }
                            : x,
                        ),
                      })
                    }
                    className="input-base col-span-4 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={item.code}
                    placeholder="编码 BLK"
                    onChange={(e) =>
                      setForm({
                        ...form,
                        items: form.items.map((x, i) =>
                          i === idx
                            ? { ...x, code: e.target.value.toUpperCase() }
                            : x,
                        ),
                      })
                    }
                    className="input-base col-span-2 px-2 py-1.5 text-xs font-mono"
                  />
                  <div className="col-span-2 flex items-center gap-1">
                    <span className="text-[11px] text-slate-500">加价¥</span>
                    <NumberInput
                      step="0.5"
                      value={item.priceDelta}
                      onChange={(val) =>
                        setForm({
                          ...form,
                          items: form.items.map((x, i) =>
                            i === idx ? { ...x, priceDelta: val ?? 0 } : x,
                          ),
                        })
                      }
                      className="input-base w-full px-2 py-1.5 text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        items: form.items.filter((_, i) => i !== idx),
                      })
                    }
                    className="col-span-1 text-right text-slate-400 hover:text-rose-600 pr-1"
                  >
                    <Trash2 className="w-3.5 h-3.5 inline" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 可选附加版本裂变 */}
          <div className="card-inset p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-slate-800">
                  可选：附加版本 / 配件组合裂变（勾选启用后自动按「颜色 × 版本」展开）
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  例如开启「单壳 +0」与「送高清钢化膜 +3」，6 个颜色自动生成 12 个拼多多颜色分类；全部取消勾选则保持纯扁平颜色清单。
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    addons: [
                      ...form.addons,
                      {
                        id: `ca-${Date.now()}`,
                        name: '磁吸款',
                        codeSuffix: 'MAG',
                        priceDelta: 5,
                        joinSeparator: '+',
                        enabled: true,
                      },
                    ],
                  })
                }
                className="text-xs text-sky-700 hover:underline font-medium shrink-0"
              >
                + 新增版本
              </button>
            </div>
            {form.addons.length > 0 && (
              <div className="space-y-1.5">
                {form.addons.map((addon, idx) => (
                  <div
                    key={addon.id}
                    className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-xl border border-slate-200/80"
                  >
                    <AppCheckbox
                      checked={addon.enabled}
                      onChange={() =>
                        setForm({
                          ...form,
                          addons: form.addons.map((a, i) =>
                            i === idx ? { ...a, enabled: !a.enabled } : a,
                          ),
                        })
                      }
                    />
                    <input
                      type="text"
                      value={addon.name}
                      placeholder="版本名，如 单壳 / 送钢化膜"
                      onChange={(e) =>
                        setForm({
                          ...form,
                          addons: form.addons.map((a, i) =>
                            i === idx ? { ...a, name: e.target.value } : a,
                          ),
                        })
                      }
                      className="input-base px-2.5 py-1 text-xs w-36"
                    />
                    <span className="text-[11px] text-slate-500">连接符</span>
                    <input
                      type="text"
                      value={addon.joinSeparator ?? '-'}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          addons: form.addons.map((a, i) =>
                            i === idx
                              ? { ...a, joinSeparator: e.target.value }
                              : a,
                          ),
                        })
                      }
                      className="input-base px-2 py-1 text-xs w-12 text-center font-mono"
                    />
                    <span className="text-[11px] text-slate-500">编码后缀</span>
                    <input
                      type="text"
                      value={addon.codeSuffix}
                      placeholder="FLM"
                      onChange={(e) =>
                        setForm({
                          ...form,
                          addons: form.addons.map((a, i) =>
                            i === idx
                              ? {
                                  ...a,
                                  codeSuffix: e.target.value.toUpperCase(),
                                }
                              : a,
                          ),
                        })
                      }
                      className="input-base px-2 py-1 text-xs w-20 font-mono"
                    />
                    <span className="text-[11px] text-slate-500">加价 ¥</span>
                    <NumberInput
                      step="0.5"
                      value={addon.priceDelta}
                      onChange={(val) =>
                        setForm({
                          ...form,
                          addons: form.addons.map((a, i) =>
                            i === idx ? { ...a, priceDelta: val ?? 0 } : a,
                          ),
                        })
                      }
                      className="input-base px-2 py-1 text-xs w-20"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          addons: form.addons.filter((_, i) => i !== idx),
                        })
                      }
                      className="text-xs text-rose-600 hover:underline ml-auto"
                    >
                      删除
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 展开预览 */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-700">
              实时展开预览（将生成 {expandedPreview.length} 个第一规格颜色分类）：
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2.5 bg-slate-50 rounded-xl border border-slate-100">
              {expandedPreview.map((p, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs text-slate-700"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-slate-300"
                    style={{ backgroundColor: p.hex }}
                  />
                  <span className="font-medium">{p.label}</span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {p.code}
                  </span>
                  {p.delta !== 0 && (
                    <span className="text-[10px] font-semibold text-amber-700">
                      {p.delta > 0 ? `+¥${p.delta}` : `-¥${Math.abs(p.delta)}`}
                    </span>
                  )}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ==================== 3. 价格模板编辑器 ====================

export function PriceTemplateEditor({
  templates,
  products,
  onRefresh,
}: {
  templates: PriceTemplate[];
  products: ProductItem[];
  onRefresh: () => Promise<void>;
}) {
  const toast = useToast();
  const confirm = useConfirm();

  const [activeId, setActiveId] = useState(templates[0]?.id || '');
  const [form, setForm] = useState<PriceTemplate | null>(null);
  const [saving, setSaving] = useState(false);

  // 试算器输入
  const [simCost, setSimCost] = useState(5.5);
  const [simModelName, setSimModelName] = useState('iPhone 17 Pro Max');
  const [simVariantName, setSimVariantName] = useState('暗夜黑+磁吸');

  useEffect(() => {
    const found = templates.find((t) => t.id === activeId) || templates[0];
    if (!found) {
      setForm(null);
      return;
    }
    if (found.id !== activeId) setActiveId(found.id);
    setForm(structuredClone(found));
    setSimCost(found.defaultCostPrice || 5.5);
  }, [templates, activeId]);

  const simResult = useMemo(() => {
    if (!form) return null;
    let base = form.baseGroupPrice;
    if (form.pricingMode === 'cost_formula') {
      const totalCost = Math.max(0.01, simCost + form.shippingCost);
      if (form.costFormulaType === 'margin') {
        const denom = Math.max(0.1, 1 - form.targetMarginRate - form.platformFeeRate);
        base = totalCost / denom + form.fixedProfit;
      } else {
        base = totalCost * form.markupMultiplier + form.fixedProfit;
      }
    }
    let modelDelta = 0;
    for (const r of form.modelTierRules) {
      if (r.keyword.trim() && simModelName.toLowerCase().includes(r.keyword.trim().toLowerCase())) {
        modelDelta += Number(r.priceDelta) || 0;
      }
    }
    let variantDelta = 0;
    for (const r of form.variantPriceRules) {
      if (r.keyword.trim() && simVariantName.toLowerCase().includes(r.keyword.trim().toLowerCase())) {
        variantDelta += Number(r.priceDelta) || 0;
      }
    }
    const groupPrice = applyEndingPreview(base + modelDelta + variantDelta, form.endingRule);
    const rawSingle =
      form.singlePriceMode === 'multiplier'
        ? groupPrice * Math.max(1, form.singlePriceValue)
        : groupPrice + Math.max(0, form.singlePriceValue);
    const singlePrice = Math.max(groupPrice, applyEndingPreview(rawSingle, form.endingRule));
    const rawMarket =
      form.marketPriceMode === 'fixed_add'
        ? groupPrice + Math.max(0, form.marketPriceValue)
        : groupPrice * Math.max(1.1, form.marketPriceValue);
    const marketPrice = Math.max(Math.ceil(singlePrice + 1), Math.ceil(rawMarket));
    const estProfit =
      Math.round(
        (groupPrice * (1 - form.platformFeeRate) - simCost - form.shippingCost) * 100,
      ) / 100;
    return {
      base: Math.round(base * 100) / 100,
      modelDelta,
      variantDelta,
      groupPrice,
      singlePrice,
      marketPrice,
      estProfit,
    };
  }, [form, simCost, simModelName, simVariantName]);

  const handleCreate = async () => {
    const created = await api.savePriceTemplate({
      name: '新建价格模板',
      description: '',
      pricingMode: 'fixed_base',
      baseGroupPrice: 16.8,
      defaultCostPrice: 5,
      shippingCost: 2.5,
      costFormulaType: 'margin',
      markupMultiplier: 2.2,
      fixedProfit: 2,
      targetMarginRate: 0.35,
      platformFeeRate: 0.05,
      singlePriceMode: 'fixed_add',
      singlePriceValue: 6,
      marketPriceMode: 'multiplier',
      marketPriceValue: 2.2,
      useModelDefaultDelta: true,
      modelTierRules: [{ keyword: 'Pro Max', priceDelta: 1 }],
      variantPriceRules: [{ keyword: '磁吸', priceDelta: 5, codeSuffix: 'MAG' }],
      endingRule: 'dot8',
      defaultStock: 999,
    });
    setActiveId(created.id);
    await onRefresh();
    toast.success('已创建新价格模板');
  };

  const handleDuplicate = async () => {
    if (!form) return;
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = form;
    const created = await api.savePriceTemplate({
      ...rest,
      name: `${form.name}（副本）`,
    });
    setActiveId(created.id);
    await onRefresh();
    toast.success(`已复制价格模板「${created.name}」`);
  };

  const handleDelete = async () => {
    if (!form) return;
    const ok = await confirm({
      title: `删除价格模板「${form.name}」？`,
      description: '已生成的商品 SKU 价格保持不变，仅解除绑定。',
      confirmLabel: '确认删除',
      cancelLabel: '取消',
      tone: 'danger',
    });
    if (!ok) return;
    await api.deletePriceTemplate(form.id);
    setActiveId('');
    await onRefresh();
    toast.success('已删除价格模板');
  };

  const handleSave = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const saved = await api.savePriceTemplate(form);
      await onRefresh();
      const linkedIds = products
        .filter(
          (p) =>
            p.priceTemplateId === saved.id &&
            p.status !== 'queued' &&
            p.status !== 'running',
        )
        .map((p) => p.id);
      if (linkedIds.length > 0) {
        toast.success(
          `价格模板「${saved.name}」已保存，关联 ${linkedIds.length} 款未上架商品。`,
          {
            actionLabel: '一键按新策略重算价格',
            onAction: async () => {
              const res = await api.batchUpdateProducts({
                ids: linkedIds,
                priceTemplateId: saved.id,
                preserveCustomTitle: true,
              });
              await onRefresh();
              toast.success(`已按新价格策略重算 ${res.updatedCount} 款商品`);
            },
          },
        );
      } else {
        toast.success(`价格模板「${saved.name}」已保存`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div className="lg:col-span-3 card-surface p-3.5 space-y-2 h-fit">
        <button
          type="button"
          onClick={() => void handleCreate()}
          className="btn-dark w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium"
        >
          <Plus className="w-4 h-4" />
          新建价格模板
        </button>
        <div className="space-y-1.5 pt-2">
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveId(t.id)}
              className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition-all ${
                t.id === activeId
                  ? 'bg-rose-50/80 border-rose-200 text-[#c8231a] font-semibold'
                  : 'bg-white border-slate-100 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="truncate">{t.name}</div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {t.pricingMode === 'cost_formula'
                  ? `成本公式(${t.costFormulaType === 'margin' ? `${Math.round(t.targetMarginRate * 100)}%毛利` : `×${t.markupMultiplier}`})`
                  : `固定基准 ¥${t.baseGroupPrice}`}
                {' · '}
                {t.endingRule === 'none' ? '原价' : t.endingRule.replace('dot', '.')}
              </div>
            </button>
          ))}
        </div>
      </div>

      {form && (
        <div className="lg:col-span-9 card-surface p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 flex-1 min-w-[240px]">
              <BadgeDollarSign className="w-4 h-4 text-rose-600 shrink-0" />
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="flex-1 max-w-md text-base font-semibold text-slate-900 border-b border-transparent hover:border-slate-300 focus:border-slate-900 focus:outline-none py-0.5"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDuplicate()}
                className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium"
              >
                <CopyPlus className="w-3.5 h-3.5" />
                复制
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                保存价格模板
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              策略说明
            </label>
            <input
              type="text"
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
              className="input-base w-full px-3 py-1.5 text-xs"
            />
          </div>

          {/* 双起算模式 */}
          <div className="card-inset p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-700">
                起算模式：
              </span>
              <button
                type="button"
                onClick={() => setForm({ ...form, pricingMode: 'fixed_base' })}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                  form.pricingMode === 'fixed_base'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                固定基准价起算
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, pricingMode: 'cost_formula' })}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                  form.pricingMode === 'cost_formula'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                拿货成本利润公式起算
              </button>
            </div>

            {form.pricingMode === 'fixed_base' ? (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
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
                    心理尾数取整
                  </label>
                  <select
                    value={form.endingRule}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        endingRule: e.target.value as PriceEndingRule,
                      })
                    }
                    className="select-base w-full pl-2.5 py-1.5 text-xs"
                  >
                    {(Object.keys(ENDING_LABELS) as PriceEndingRule[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {ENDING_LABELS[k]}
                        </option>
                      ),
                    )}
                  </select>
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
                      setForm({ ...form, defaultStock: val ?? 999 })
                    }
                    className="input-base w-full px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    公式类型
                  </label>
                  <select
                    value={form.costFormulaType}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        costFormulaType: e.target.value as 'multiplier' | 'margin',
                      })
                    }
                    className="select-base w-full pl-2.5 py-1.5 text-xs"
                  >
                    <option value="margin">目标毛利率反推</option>
                    <option value="multiplier">成本倍率加价</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    默认拿货成本 (¥)
                  </label>
                  <NumberInput
                    min={0}
                    step="0.5"
                    value={form.defaultCostPrice}
                    onChange={(val) =>
                      setForm({ ...form, defaultCostPrice: val ?? 5 })
                    }
                    className="input-base w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    快递/包材成本 (¥)
                  </label>
                  <NumberInput
                    min={0}
                    step="0.2"
                    value={form.shippingCost}
                    onChange={(val) =>
                      setForm({ ...form, shippingCost: val ?? 2.5 })
                    }
                    className="input-base w-full px-3 py-1.5 text-sm"
                  />
                </div>
                {form.costFormulaType === 'margin' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      目标毛利率 (0.35=35%)
                    </label>
                    <NumberInput
                      min={0}
                      step="0.02"
                      value={form.targetMarginRate}
                      onChange={(val) =>
                        setForm({
                          ...form,
                          targetMarginRate: Math.min(0.85, Math.max(0, val ?? 0.35)),
                        })
                      }
                      className="input-base w-full px-3 py-1.5 text-sm"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      成本加价倍率 (×)
                    </label>
                    <NumberInput
                      min={1}
                      step="0.1"
                      value={form.markupMultiplier}
                      onChange={(val) =>
                        setForm({ ...form, markupMultiplier: val ?? 2.2 })
                      }
                      className="input-base w-full px-3 py-1.5 text-sm"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    平台扣点/推广费率
                  </label>
                  <NumberInput
                    min={0}
                    step="0.01"
                    value={form.platformFeeRate}
                    onChange={(val) =>
                      setForm({
                        ...form,
                        platformFeeRate: Math.min(0.4, Math.max(0, val ?? 0.05)),
                      })
                    }
                    className="input-base w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    额外固定加价 (¥)
                  </label>
                  <NumberInput
                    step="0.5"
                    value={form.fixedProfit}
                    onChange={(val) =>
                      setForm({ ...form, fixedProfit: val ?? 0 })
                    }
                    className="input-base w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    心理尾数取整
                  </label>
                  <select
                    value={form.endingRule}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        endingRule: e.target.value as PriceEndingRule,
                      })
                    }
                    className="select-base w-full pl-2.5 py-1.5 text-xs"
                  >
                    {(Object.keys(ENDING_LABELS) as PriceEndingRule[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {ENDING_LABELS[k]}
                        </option>
                      ),
                    )}
                  </select>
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
                      setForm({ ...form, defaultStock: val ?? 999 })
                    }
                    className="input-base w-full px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
            )}

            {/* 单买价 & 市场参考价 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-200/70">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-700 w-20 shrink-0">
                  单买价规则
                </span>
                <select
                  value={form.singlePriceMode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      singlePriceMode: e.target.value as 'fixed_add' | 'multiplier',
                    })
                  }
                  className="select-base pl-2 py-1 text-xs w-28"
                >
                  <option value="fixed_add">拼单价 + ¥</option>
                  <option value="multiplier">拼单价 × 倍</option>
                </select>
                <NumberInput
                  min={0}
                  step="0.5"
                  value={form.singlePriceValue}
                  onChange={(val) =>
                    setForm({ ...form, singlePriceValue: val ?? 5 })
                  }
                  className="input-base px-2.5 py-1 text-xs w-24"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-700 w-20 shrink-0">
                  市场参考价
                </span>
                <select
                  value={form.marketPriceMode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      marketPriceMode: e.target.value as 'fixed_add' | 'multiplier',
                    })
                  }
                  className="select-base pl-2 py-1 text-xs w-28"
                >
                  <option value="multiplier">拼单价 × 倍</option>
                  <option value="fixed_add">拼单价 + ¥</option>
                </select>
                <NumberInput
                  min={0}
                  step="0.1"
                  value={form.marketPriceValue}
                  onChange={(val) =>
                    setForm({ ...form, marketPriceValue: val ?? 2.2 })
                  }
                  className="input-base px-2.5 py-1 text-xs w-24"
                />
              </div>
            </div>
          </div>

          {/* 机型分级加价 & 款式关键词加价 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-800">
                  机型 / 系列分级加价规则
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      modelTierRules: [
                        ...form.modelTierRules,
                        { keyword: '', priceDelta: 2 },
                      ],
                    })
                  }
                  className="text-xs text-sky-700 hover:underline font-medium"
                >
                  + 新增机型规则
                </button>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <AppCheckbox
                  checked={form.useModelDefaultDelta}
                  onChange={() =>
                    setForm({
                      ...form,
                      useModelDefaultDelta: !form.useModelDefaultDelta,
                    })
                  }
                />
                叠加通用机型库中各机型的默认加价
              </label>
              <div className="space-y-1.5">
                {form.modelTierRules.map((rule, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="机型词，如 Pro Max / iPhone 17"
                      value={rule.keyword}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          modelTierRules: form.modelTierRules.map((r, i) =>
                            i === idx ? { ...r, keyword: e.target.value } : r,
                          ),
                        })
                      }
                      className="input-base px-2.5 py-1 text-xs flex-1"
                    />
                    <span className="text-xs text-slate-500">+¥</span>
                    <NumberInput
                      step="0.5"
                      value={rule.priceDelta}
                      onChange={(val) =>
                        setForm({
                          ...form,
                          modelTierRules: form.modelTierRules.map((r, i) =>
                            i === idx ? { ...r, priceDelta: val ?? 0 } : r,
                          ),
                        })
                      }
                      className="input-base px-2 py-1 text-xs w-20"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          modelTierRules: form.modelTierRules.filter(
                            (_, i) => i !== idx,
                          ),
                        })
                      }
                      className="text-xs text-rose-600 hover:underline"
                    >
                      删
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-800">
                  款式 / 配件关键词加价（与颜色版本自动去重）
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      variantPriceRules: [
                        ...form.variantPriceRules,
                        { keyword: '', priceDelta: 4, codeSuffix: '' },
                      ],
                    })
                  }
                  className="text-xs text-sky-700 hover:underline font-medium"
                >
                  + 新增款式规则
                </button>
              </div>
              <div className="space-y-1.5">
                {form.variantPriceRules.map((rule, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      placeholder="关键词，如 磁吸"
                      value={rule.keyword}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          variantPriceRules: form.variantPriceRules.map((r, i) =>
                            i === idx ? { ...r, keyword: e.target.value } : r,
                          ),
                        })
                      }
                      className="input-base px-2.5 py-1 text-xs flex-1"
                    />
                    <span className="text-xs text-slate-500">+¥</span>
                    <NumberInput
                      step="0.5"
                      value={rule.priceDelta}
                      onChange={(val) =>
                        setForm({
                          ...form,
                          variantPriceRules: form.variantPriceRules.map((r, i) =>
                            i === idx ? { ...r, priceDelta: val ?? 0 } : r,
                          ),
                        })
                      }
                      className="input-base px-2 py-1 text-xs w-16"
                    />
                    <input
                      type="text"
                      placeholder="后缀"
                      value={rule.codeSuffix || ''}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          variantPriceRules: form.variantPriceRules.map((r, i) =>
                            i === idx
                              ? { ...r, codeSuffix: e.target.value.toUpperCase() }
                              : r,
                          ),
                        })
                      }
                      className="input-base px-2 py-1 text-xs w-16 font-mono"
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
                      删
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 实时算价试算面板 */}
          {simResult && (
            <div className="rounded-2xl bg-slate-900 text-white p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                <Calculator className="w-4 h-4" />
                价格模板实时试算器
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">
                    模拟拿货成本 (¥)
                  </label>
                  <NumberInput
                    min={0}
                    step="0.5"
                    value={simCost}
                    onChange={(v) => setSimCost(v ?? 0)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">
                    模拟适配机型
                  </label>
                  <input
                    type="text"
                    value={simModelName}
                    onChange={(e) => setSimModelName(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">
                    模拟颜色/款式名
                  </label>
                  <input
                    type="text"
                    value={simVariantName}
                    onChange={(e) => setSimVariantName(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1 text-xs text-white"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-800 text-xs tabular-nums">
                <div>
                  <span className="text-slate-400">基准起算：</span>
                  <span className="font-semibold">¥{simResult.base}</span>
                </div>
                <div>
                  <span className="text-slate-400">最终拼单价：</span>
                  <span className="text-base font-bold text-emerald-400">
                    ¥{simResult.groupPrice}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">单买价：</span>
                  <span className="font-semibold text-sky-300">
                    ¥{simResult.singlePrice}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">市场参考价：</span>
                  <span className="font-semibold text-slate-300">
                    ¥{simResult.marketPrice}
                  </span>
                </div>
                <div className="ml-auto inline-flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span className="text-slate-400">扣费后预估毛利：</span>
                  <span
                    className={`font-bold ${
                      simResult.estProfit > 0 ? 'text-amber-300' : 'text-rose-400'
                    }`}
                  >
                    ¥{simResult.estProfit}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
