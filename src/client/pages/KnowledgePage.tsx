import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  FolderOpen,
  FolderSync,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Plus,
  Rocket,
  Tag,
  Palette,
  BadgeDollarSign,
  Loader2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Save,
  X,
} from 'lucide-react';
import type {
  AttributeTemplate,
  CaseTemplate,
  ColorApplyMode,
  ColorTemplate,
  KnowledgeItem,
  KnowledgeSource,
  PriceTemplate,
  Shop,
} from '@shared/types';
import { api, fileUrl } from '../api/client';
import { AppCheckbox } from '../components/AppCheckbox';
import { NumberInput } from '../components/NumberInput';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { cleanLocalPathInput } from '../utils/format';

interface Props {
  templates: CaseTemplate[];
  attributeTemplates: AttributeTemplate[];
  colorTemplates: ColorTemplate[];
  priceTemplates: PriceTemplate[];
  shops: Shop[];
  defaultShopId: string;
  onRefreshAll: () => Promise<void>;
  onJumpToWorkbench: () => void;
  onJumpToTemplates: () => void;
}

export function KnowledgePage({
  templates,
  attributeTemplates,
  colorTemplates,
  priceTemplates,
  shops,
  defaultShopId,
  onRefreshAll,
  onJumpToWorkbench,
  onJumpToTemplates,
}: Props) {
  const toast = useToast();
  const confirm = useConfirm();

  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [items, setItems] = useState<KnowledgeItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [folderPath, setFolderPath] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [useVisionAi, setUseVisionAi] = useState(false);
  const [importing, setImporting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const [keyword, setKeyword] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [brandFilter, setBrandFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // 批量转上架配置
  const [convertOpen, setConvertOpen] = useState(false);
  const [convTemplateId, setConvTemplateId] = useState(templates[0]?.id || '');
  const [convAttrTplId, setConvAttrTplId] = useState('');
  const [convColorTplId, setConvColorTplId] = useState('');
  const [convColorMode, setConvColorMode] = useState<ColorApplyMode>('match_existing');
  const [convPriceTplId, setConvPriceTplId] = useState('');
  const [convShopId, setConvShopId] = useState(defaultShopId || shops[0]?.id || '');
  const [converting, setConverting] = useState(false);

  // 编辑/新建单条知识弹窗
  const [editingItem, setEditingItem] = useState<KnowledgeItem | null>(null);
  const [savingItem, setSavingItem] = useState(false);

  const loadKnowledge = async () => {
    setLoading(true);
    try {
      const [s, it] = await Promise.all([
        api.listKnowledgeSources(),
        api.listKnowledgeItems(),
      ]);
      setSources(s);
      setItems(it);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadKnowledge();
  }, []);

  useEffect(() => {
    if (!convTemplateId && templates[0]?.id) setConvTemplateId(templates[0].id);
  }, [templates, convTemplateId]);

  useEffect(() => {
    if (!convShopId && (defaultShopId || shops[0]?.id)) {
      setConvShopId(defaultShopId || shops[0]?.id);
    }
  }, [defaultShopId, shops, convShopId]);

  const brands = useMemo(
    () => Array.from(new Set(items.map((i) => i.brand).filter(Boolean))),
    [items],
  );

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return items.filter((it) => {
      if (sourceFilter !== 'all' && (it.sourceId || '__manual__') !== sourceFilter) {
        return false;
      }
      if (brandFilter !== 'all' && it.brand !== brandFilter) return false;
      if (!kw) return true;
      return [
        it.styleCode,
        it.name,
        it.brand,
        it.material,
        it.models.join(' '),
        it.colors.join(' '),
        it.sellingPoints.join(' '),
        it.rawText,
      ]
        .join(' ')
        .toLowerCase()
        .includes(kw);
    });
  }, [items, keyword, sourceFilter, brandFilter]);

  const allSelected =
    filtered.length > 0 && filtered.every((i) => selectedIds.has(i.id));

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((i) => i.id)));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePickFolder = async () => {
    setPicking(true);
    try {
      const res = await api.pickFolder();
      if (res.path) setFolderPath(res.path);
    } catch (err) {
      toast.info(err instanceof Error ? err.message : String(err));
    } finally {
      setPicking(false);
    }
  };

  const handleImportFolder = async (overridePath?: string) => {
    const dir = cleanLocalPathInput(overridePath ?? folderPath);
    if (!dir) {
      toast.warning('请先选择或粘贴本地手机壳资料文件夹路径');
      return;
    }
    setFolderPath(dir);
    setImporting(true);
    try {
      const res = await api.importKnowledgeFolder({
        rootDir: dir,
        name: sourceName.trim() || undefined,
        useVisionAi,
      });
      await loadKnowledge();
      setSourceName('');
      toast.success(
        `导入完成：解析 ${res.summary.importedItems} 条手机壳信息（表格 ${res.summary.spreadsheets} 份、文档 ${res.summary.documents} 份、款式目录 ${res.summary.productFolders} 个）${
          res.skippedFiles && res.skippedFiles.length > 0
            ? `，另有 ${res.skippedFiles.length} 个文件被跳过（如 ${res.skippedFiles[0].fileName}：${res.skippedFiles[0].reason}）`
            : ''
        }`,
        { durationMs: res.skippedFiles?.length ? 6500 : 3500 },
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  const handleCreateSample = async () => {
    setImporting(true);
    try {
      const res = await api.createSampleKnowledge(
        cleanLocalPathInput(folderPath) || undefined,
      );
      setFolderPath(res.rootDir);
      toast.success('已生成手机壳知识库示例资料包（含 Excel 报价单、Markdown 卖点与图片目录），正在自动导入...');
      await handleImportFolder(res.rootDir);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
      setImporting(false);
    }
  };

  const handleResyncSource = async (src: KnowledgeSource) => {
    setSyncingId(src.id);
    try {
      const res = await api.resyncKnowledgeSource(src.id);
      await loadKnowledge();
      toast.success(
        `已重新同步「${src.name}」：共提取 ${res.summary.importedItems} 条手机壳信息${
          res.skippedFiles && res.skippedFiles.length > 0
            ? `，跳过 ${res.skippedFiles.length} 个异常/不支持文件`
            : ''
        }`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncingId(null);
    }
  };

  const handleDeleteSource = async (src: KnowledgeSource) => {
    const ok = await confirm({
      title: `移除知识库目录源「${src.name}」？`,
      description: `将同时移除该目录下导入的 ${src.itemCount} 条知识记录（不会删除你的本地磁盘原文件）。`,
      confirmLabel: '确认移除',
      cancelLabel: '取消',
      tone: 'danger',
    });
    if (!ok) return;
    await api.deleteKnowledgeSource(src.id, true);
    await loadKnowledge();
    toast.success('已移除目录源及对应知识记录');
  };

  const handleExtractTemplate = async (kind: 'attribute' | 'color' | 'price') => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      toast.warning('请先勾选至少一条知识库记录');
      return;
    }
    try {
      const res = await api.extractTemplateFromKnowledge({ kind, itemIds: ids });
      await onRefreshAll();
      const label =
        kind === 'attribute'
          ? '商品属性模板'
          : kind === 'color'
            ? '产品颜色模板'
            : '价格模板';
      toast.success(`已沉淀为新的${label}：「${res.template.name}」`, {
        actionLabel: '前往模板中心查看',
        onAction: onJumpToTemplates,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConvertToProducts = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setConverting(true);
    try {
      const res = await api.convertKnowledgeToProducts({
        itemIds: ids,
        templateId: convTemplateId || null,
        attributeTemplateId: convAttrTplId || null,
        colorTemplateId: convColorTplId || null,
        colorApplyMode: convColorMode,
        priceTemplateId: convPriceTplId || null,
        targetShopId: convShopId || null,
      });
      await onRefreshAll();
      setConvertOpen(false);
      setSelectedIds(new Set());
      toast.success(`已将 ${res.products.length} 款手机壳转入上架工作台`, {
        actionLabel: '前往工作台审款',
        onAction: onJumpToWorkbench,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setConverting(false);
    }
  };

  const handleSaveItem = async () => {
    if (!editingItem) return;
    setSavingItem(true);
    try {
      await api.saveKnowledgeItem(editingItem);
      await loadKnowledge();
      setEditingItem(null);
      toast.success('知识条目已保存');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingItem(false);
    }
  };

  const handleNewManualItem = () => {
    const now = new Date().toISOString();
    setEditingItem({
      id: '',
      sourceId: null,
      sourceFile: '手工录入',
      sourceKind: 'manual',
      styleCode: '',
      name: '',
      brand: '苹果',
      models: [],
      colors: [],
      material: '液态硅胶',
      craft: [],
      styles: [],
      sellingPoints: [],
      attributes: { 适用手机品牌: 'Apple/苹果', 材质: '液态硅胶' },
      costPrice: null,
      suggestedPrice: null,
      imagePaths: [],
      rawText: '',
      tags: [],
      enabled: true,
      createdAt: now,
      updatedAt: now,
    });
  };

  const renderSourceIcon = (kind: KnowledgeItem['sourceKind']) => {
    if (kind === 'spreadsheet')
      return <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />;
    if (kind === 'folder_product')
      return <ImageIcon className="w-3.5 h-3.5 text-sky-600" />;
    return <FileText className="w-3.5 h-3.5 text-amber-600" />;
  };

  return (
    <div className="space-y-4">
      {/* 顶部文件夹导入卡片 */}
      <div className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#e02e24]" />
              手机壳知识库（导入文件夹 · 自动解析商品信息 · 赋能 AI 识图写标题与一键上架）
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              递归读取文件夹内的 Excel/CSV 报价单、TXT/Markdown/JSON/Word/PDF 卖点资料及「一款一文件夹」图片目录，自动抽取款号、机型、颜色、材质卖点与拿货价。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleNewManualItem}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              手工录入条目
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleCreateSample()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200/90 text-xs font-semibold hover:bg-amber-100 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              生成并导入示例资料包
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={folderPath}
            onChange={(e) => setFolderPath(e.target.value)}
            onBlur={() => setFolderPath((v) => cleanLocalPathInput(v))}
            placeholder="选择或粘贴本地手机壳资料文件夹，如 D:\供货商手机壳资料库"
            className="input-base flex-1 min-w-[260px] px-3.5 py-2 text-xs font-mono"
          />
          <input
            type="text"
            value={sourceName}
            onChange={(e) => setSourceName(e.target.value)}
            placeholder="资料库备注名（可选）"
            className="input-base w-44 px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={picking || importing}
            onClick={() => void handlePickFolder()}
            className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold"
          >
            {picking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FolderOpen className="w-3.5 h-3.5" />
            )}
            浏览文件夹
          </button>
          <button
            type="button"
            disabled={importing}
            onClick={() => void handleImportFolder()}
            className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
          >
            {importing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FolderSync className="w-3.5 h-3.5" />
            )}
            {importing ? '解析导入中...' : '导入并解析文件夹'}
          </button>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
          <AppCheckbox
            checked={useVisionAi}
            onChange={() => setUseVisionAi((v) => !v)}
          />
          对「一款一文件夹」图片目录开启视觉 AI 辅助提取（需已在「外接 API」中启用视觉模型；未配置时自动使用本地规则）
        </label>

        {/* 已导入目录源 */}
        {sources.length > 0 && (
          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="text-xs font-semibold text-slate-700">
              已绑定的本地资料目录（{sources.length} 个）
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {sources.map((src) => (
                <div
                  key={src.id}
                  className="card-inset p-3 flex items-start justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 truncate">
                      {src.name}
                    </div>
                    <div
                      className="text-[11px] font-mono text-slate-500 truncate mt-0.5"
                      title={src.rootDir}
                    >
                      {src.rootDir}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                      {src.itemCount} 条手机壳档案 · 扫描 {src.fileCount} 文件
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={syncingId === src.id}
                      onClick={() => void handleResyncSource(src)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-sky-700 hover:bg-sky-50"
                      title="重新同步该文件夹"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          syncingId === src.id ? 'animate-spin' : ''
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSource(src)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      title="移除此目录源"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 知识条目检索与批量联动栏 */}
      <div className="card-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜款号 / 品名 / 机型 / 颜色 / 材质卖点..."
                className="input-base w-full pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="select-base pl-2.5 py-1.5 text-xs"
            >
              <option value="all">全部目录源 ({items.length})</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.itemCount})
                </option>
              ))}
              <option value="__manual__">手工录入</option>
            </select>
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="select-base pl-2.5 py-1.5 text-xs"
            >
              <option value="all">全部品牌</option>
              {brands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
          <div className="text-xs text-slate-500">
            显示 <strong className="text-slate-900">{filtered.length}</strong> 条 · 已勾选{' '}
            <strong className="text-rose-600">{selectedIds.size}</strong> 条
          </div>
        </div>

        {/* 勾选后的联动操作条 */}
        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50/80 border border-rose-200/80 text-xs">
            <span className="font-semibold text-rose-900">
              已选 {selectedIds.size} 条知识记录：
            </span>
            <button
              type="button"
              onClick={() => setConvertOpen(true)}
              className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
            >
              <Rocket className="w-3.5 h-3.5" />
              一键转入上架工作台
            </button>
            <button
              type="button"
              onClick={() => void handleExtractTemplate('attribute')}
              className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium"
            >
              <Tag className="w-3.5 h-3.5 text-rose-600" />
              提取为属性模板
            </button>
            <button
              type="button"
              onClick={() => void handleExtractTemplate('color')}
              className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium"
            >
              <Palette className="w-3.5 h-3.5 text-sky-600" />
              提取为颜色模板
            </button>
            <button
              type="button"
              onClick={() => void handleExtractTemplate('price')}
              className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium"
            >
              <BadgeDollarSign className="w-3.5 h-3.5 text-emerald-600" />
              提取为价格模板
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="ml-auto text-slate-500 hover:text-slate-800"
            >
              取消选择
            </button>
          </div>
        )}

        {/* 条目表 */}
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-500">
            正在加载手机壳知识库...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <div className="text-sm font-medium text-slate-700">
              知识库里还没有手机壳信息
            </div>
            <div className="text-xs text-slate-500">
              点击上方「浏览文件夹」导入你的供货商资料包，或点击「生成并导入示例资料包」快速体验。
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2 px-2 w-8">
                    <AppCheckbox checked={allSelected} onChange={toggleAll} />
                  </th>
                  <th className="py-2 px-2">手机壳档案</th>
                  <th className="py-2 px-2">品牌 / 材质</th>
                  <th className="py-2 px-2">适用机型</th>
                  <th className="py-2 px-2">颜色规格</th>
                  <th className="py-2 px-2">拿货价 / 建议价</th>
                  <th className="py-2 px-2">核心卖点</th>
                  <th className="py-2 px-2 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className={`hover:bg-slate-50/80 ${
                      !item.enabled ? 'opacity-55' : ''
                    }`}
                  >
                    <td className="py-2.5 px-2 align-top">
                      <AppCheckbox
                        checked={selectedIds.has(item.id)}
                        onChange={() => toggleOne(item.id)}
                      />
                    </td>
                    <td className="py-2.5 px-2 align-top max-w-[230px]">
                      <div className="flex items-start gap-2">
                        {item.imagePaths[0] ? (
                          <img
                            src={fileUrl(item.imagePaths[0])}
                            alt={item.name}
                            className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                            {renderSourceIcon(item.sourceKind)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">
                            {item.name}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                            {item.styleCode && (
                              <span className="font-mono px-1.5 py-0.2 bg-slate-100 rounded text-slate-700">
                                {item.styleCode}
                              </span>
                            )}
                            <span>
                              {item.sourceKind === 'spreadsheet'
                                ? '表格'
                                : item.sourceKind === 'folder_product'
                                  ? `目录(${item.imagePaths.length}图)`
                                  : item.sourceKind === 'document'
                                    ? '文档'
                                    : '手工'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 align-top">
                      <div className="font-medium text-slate-800">
                        {item.brand || '通用'}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {item.material || '-'}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 align-top max-w-[180px]">
                      <div className="flex flex-wrap gap-1">
                        {item.models.slice(0, 4).map((m) => (
                          <span
                            key={m}
                            className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 text-[10px]"
                          >
                            {m}
                          </span>
                        ))}
                        {item.models.length > 4 && (
                          <span className="text-[10px] text-slate-400">
                            +{item.models.length - 4}
                          </span>
                        )}
                        {item.models.length === 0 && (
                          <span className="text-slate-400">-</span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 align-top max-w-[150px]">
                      <div className="flex flex-wrap gap-1">
                        {item.colors.slice(0, 4).map((c) => (
                          <span
                            key={c}
                            className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px]"
                          >
                            {c}
                          </span>
                        ))}
                        {item.colors.length > 4 && (
                          <span className="text-[10px] text-slate-400">
                            +{item.colors.length - 4}
                          </span>
                        )}
                        {item.colors.length === 0 && (
                          <span className="text-slate-400">-</span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 align-top tabular-nums whitespace-nowrap">
                      <div className="text-slate-700">
                        拿货：
                        <strong>
                          {item.costPrice != null ? `¥${item.costPrice}` : '-'}
                        </strong>
                      </div>
                      <div className="text-[11px] text-emerald-700">
                        建议：
                        {item.suggestedPrice != null
                          ? `¥${item.suggestedPrice}`
                          : '-'}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 align-top max-w-[200px]">
                      <div className="text-[11px] text-slate-600 line-clamp-2">
                        {item.sellingPoints.join(' · ') ||
                          item.rawText.slice(0, 60) ||
                          '-'}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 align-top text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingItem(structuredClone(item))}
                        className="text-sky-700 hover:underline font-medium"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteKnowledgeItem(item.id);
                          await loadKnowledge();
                          toast.success('已删除该知识条目');
                        }}
                        className="text-rose-600 hover:underline"
                      >
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 转入上架工作台配置弹窗 */}
      {convertOpen && (
        <div
          onClick={() => setConvertOpen(false)}
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                将选中的 {selectedIds.size} 条知识库档案转为待上架商品
              </h3>
              <button
                type="button"
                onClick={() => setConvertOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  手机壳上架总模板
                </label>
                <select
                  value={convTemplateId}
                  onChange={(e) => setConvTemplateId(e.target.value)}
                  className="select-base w-full pl-3 py-2 text-xs"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    商品属性模板
                  </label>
                  <select
                    value={convAttrTplId}
                    onChange={(e) => setConvAttrTplId(e.target.value)}
                    className="select-base w-full pl-2 py-1.5 text-xs"
                  >
                    <option value="">沿用总模板绑定</option>
                    {attributeTemplates.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    产品颜色模板
                  </label>
                  <select
                    value={convColorTplId}
                    onChange={(e) => setConvColorTplId(e.target.value)}
                    className="select-base w-full pl-2 py-1.5 text-xs"
                  >
                    <option value="">沿用总模板绑定</option>
                    {colorTemplates.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    价格模板
                  </label>
                  <select
                    value={convPriceTplId}
                    onChange={(e) => setConvPriceTplId(e.target.value)}
                    className="select-base w-full pl-2 py-1.5 text-xs"
                  >
                    <option value="">沿用总模板绑定</option>
                    {priceTemplates.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    颜色应用模式
                  </label>
                  <select
                    value={convColorMode}
                    onChange={(e) =>
                      setConvColorMode(e.target.value as ColorApplyMode)
                    }
                    className="select-base w-full pl-2 py-1.5 text-xs"
                  >
                    <option value="match_existing">智能匹配知识库颜色</option>
                    <option value="match_and_fill">匹配并补齐模板色</option>
                    <option value="replace_all">按模板全量重置</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    目标店铺
                  </label>
                  <select
                    value={convShopId}
                    onChange={(e) => setConvShopId(e.target.value)}
                    className="select-base w-full pl-2 py-1.5 text-xs"
                  >
                    <option value="">暂不指定</option>
                    {shops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConvertOpen(false)}
                className="btn-secondary px-4 py-2 rounded-xl text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={converting}
                onClick={() => void handleConvertToProducts()}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
              >
                {converting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                确认转入工作台
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 知识条目编辑弹窗 */}
      {editingItem && (
        <div
          onClick={() => setEditingItem(null)}
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingItem.id ? '编辑手机壳知识条目' : '手工录入手机壳知识条目'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  款号
                </label>
                <input
                  type="text"
                  value={editingItem.styleCode}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, styleCode: e.target.value })
                  }
                  className="input-base w-full px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  产品名称
                </label>
                <input
                  type="text"
                  value={editingItem.name}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, name: e.target.value })
                  }
                  className="input-base w-full px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  品牌
                </label>
                <input
                  type="text"
                  value={editingItem.brand}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, brand: e.target.value })
                  }
                  className="input-base w-full px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  材质
                </label>
                <input
                  type="text"
                  value={editingItem.material}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, material: e.target.value })
                  }
                  className="input-base w-full px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  拿货成本价 (¥)
                </label>
                <NumberInput
                  allowEmpty
                  min={0}
                  step="0.5"
                  value={editingItem.costPrice}
                  onChange={(val) =>
                    setEditingItem({ ...editingItem, costPrice: val })
                  }
                  className="input-base w-full px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  建议拼单价 (¥)
                </label>
                <NumberInput
                  allowEmpty
                  min={0}
                  step="0.5"
                  value={editingItem.suggestedPrice}
                  onChange={(val) =>
                    setEditingItem({ ...editingItem, suggestedPrice: val })
                  }
                  className="input-base w-full px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-semibold text-slate-600 mb-1">
                  适用机型（逗号分隔）
                </label>
                <input
                  type="text"
                  value={editingItem.models.join(', ')}
                  onChange={(e) =>
                    setEditingItem({
                      ...editingItem,
                      models: e.target.value
                        .split(/[,，、]+/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  className="input-base w-full px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-semibold text-slate-600 mb-1">
                  颜色列表（逗号分隔）
                </label>
                <input
                  type="text"
                  value={editingItem.colors.join(', ')}
                  onChange={(e) =>
                    setEditingItem({
                      ...editingItem,
                      colors: e.target.value
                        .split(/[,，、]+/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  className="input-base w-full px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-semibold text-slate-600 mb-1">
                  核心卖点（逗号分隔，自动注入 AI 识图与写标题参考）
                </label>
                <input
                  type="text"
                  value={editingItem.sellingPoints.join(', ')}
                  onChange={(e) =>
                    setEditingItem({
                      ...editingItem,
                      sellingPoints: e.target.value
                        .split(/[,，、]+/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  className="input-base w-full px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-semibold text-slate-600 mb-1">
                  原始资料全文
                </label>
                <textarea
                  rows={4}
                  value={editingItem.rawText}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, rawText: e.target.value })
                  }
                  className="input-base w-full px-3 py-2"
                />
              </div>
              <label className="col-span-2 inline-flex items-center gap-2 cursor-pointer">
                <AppCheckbox
                  checked={editingItem.enabled}
                  onChange={() =>
                    setEditingItem({
                      ...editingItem,
                      enabled: !editingItem.enabled,
                    })
                  }
                />
                启用该条目参与 AI 识图与自动写标题检索参考
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="btn-secondary px-4 py-2 rounded-xl text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={savingItem}
                onClick={() => void handleSaveItem()}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
              >
                {savingItem ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                保存条目
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
