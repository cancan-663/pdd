import { useEffect, useState } from 'react';
import {
  FolderSearch,
  FolderOpen,
  Sparkles,
  Download,
  Info,
  FileSpreadsheet,
  History,
  ChevronDown,
  ChevronUp,
  Loader2,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react';
import type {
  AttributeTemplate,
  CaseTemplate,
  ColorApplyMode,
  ColorTemplate,
  ImageFitMode,
  ImportTitleMode,
  PriceTemplate,
  ScanFolderPreviewItem,
  Shop,
} from '@shared/types';
import { api, IS_DEMO_MODE } from '../api/client';
import { AppCheckbox } from '../components/AppCheckbox';
import { useToast } from '../components/Toast';
import { cleanLocalPathInput } from '../utils/format';

interface Props {
  templates: CaseTemplate[];
  attributeTemplates: AttributeTemplate[];
  colorTemplates: ColorTemplate[];
  priceTemplates: PriceTemplate[];
  shops: Shop[];
  defaultShopId: string;
  onImportDone: () => Promise<void>;
}

const RECENT_DIRS_KEY = 'pdd_lister_recent_import_dirs';

function loadRecentDirs(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_DIRS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 5)
      : [];
  } catch {
    return [];
  }
}

export function ImportPage({
  templates,
  attributeTemplates,
  colorTemplates,
  priceTemplates,
  shops,
  defaultShopId,
  onImportDone,
}: Props) {
  const toast = useToast();
  const [rootDir, setRootDir] = useState('');
  const [recentDirs, setRecentDirs] = useState<string[]>(() => loadRecentDirs());
  const [showGuide, setShowGuide] = useState(() => loadRecentDirs().length === 0);
  const [items, setItems] = useState<ScanFolderPreviewItem[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [templateId, setTemplateId] = useState(templates[0]?.id || '');
  const [attributeTemplateId, setAttributeTemplateId] = useState('');
  const [colorTemplateId, setColorTemplateId] = useState('');
  const [colorApplyMode, setColorApplyMode] = useState<ColorApplyMode>('match_existing');
  const [priceTemplateId, setPriceTemplateId] = useState('');
  const [defaultCostPrice, setDefaultCostPrice] = useState('');
  const [targetShopId, setTargetShopId] = useState(
    defaultShopId || shops[0]?.id || '',
  );
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'overwrite' | 'copy'>('skip');
  const [fitMode, setFitMode] = useState<ImageFitMode>('white');
  const [autoRecognize, setAutoRecognize] = useState(true);
  const [titleGenerateMode, setTitleGenerateMode] =
    useState<ImportTitleMode>('fill_blank');
  const [picking, setPicking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastImportReport, setLastImportReport] = useState<{
    importedCount: number;
    skipped: Array<{ folderPath: string; folderName: string; reason: string }>;
    failed: Array<{ folderPath: string; folderName: string; error: string }>;
  } | null>(null);

  useEffect(() => {
    void api.getDefaultSamplePath().then((r) => {
      setRootDir((prev) => prev || r.path);
    });
  }, []);

  useEffect(() => {
    if (!templateId && templates[0]?.id) setTemplateId(templates[0].id);
  }, [templates, templateId]);

  useEffect(() => {
    if (!targetShopId && (defaultShopId || shops[0]?.id)) {
      setTargetShopId(defaultShopId || shops[0]?.id);
    }
  }, [defaultShopId, shops, targetShopId]);

  const recordRecentDir = (dir: string) => {
    const next = [dir, ...recentDirs.filter((d) => d !== dir)].slice(0, 5);
    setRecentDirs(next);
    try {
      localStorage.setItem(RECENT_DIRS_KEY, JSON.stringify(next));
    } catch {
      // 忽略本地存储空间限制
    }
  };

  const handlePickFolder = async () => {
    setPicking(true);
    try {
      const res = await api.pickFolder();
      if (res.path) {
        setRootDir(res.path);
        await handleScan(res.path);
      }
    } catch (err) {
      toast.info(err instanceof Error ? err.message : String(err));
    } finally {
      setPicking(false);
    }
  };

  const handleScan = async (dirOverride?: string) => {
    const dir = cleanLocalPathInput(dirOverride ?? rootDir);
    if (!dir) {
      toast.warning('请先填写或选择本地素材根目录');
      return;
    }
    setRootDir(dir);
    setScanning(true);
    setError(null);
    try {
      const res = await api.scanImportDir(dir);
      setItems(res.items);
      recordRecentDir(res.rootDir);
      const autoCheck = new Set(
        res.items.filter((i) => !i.alreadyImported).map((i) => i.folderPath),
      );
      setSelectedPaths(autoCheck);
      if (res.items.length === 0) {
        toast.info('该目录下未发现包含图片的手机壳款式文件夹');
      } else {
        toast.success(
          `扫描完成：发现 ${res.items.length} 个款式（默认勾选 ${autoCheck.size} 个未导入款）`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      setItems([]);
    } finally {
      setScanning(false);
    }
  };

  const handleGenerateSample = async () => {
    setError(null);
    setScanning(true);
    try {
      const res = await api.createSampleMaterials(
        cleanLocalPathInput(rootDir) || undefined,
      );
      setRootDir(res.rootDir);
      toast.success('已生成 2 套示例手机壳素材包与 Excel 补充表');
      await handleScan(res.rootDir);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toast.error(msg);
      setScanning(false);
    }
  };

  const handleCommit = async (retryPaths?: string[]) => {
    const targetPaths = retryPaths || Array.from(selectedPaths);
    if (targetPaths.length === 0) {
      toast.warning('请至少勾选 1 个款式文件夹');
      return;
    }
    if (!templateId) {
      toast.warning('请选择要套用的商品模板');
      return;
    }
    setImporting(true);
    setError(null);
    try {
      const parsedCost = Number(defaultCostPrice);
      const res = await api.commitImport({
        folderPaths: targetPaths,
        rootDir: cleanLocalPathInput(rootDir),
        templateId,
        attributeTemplateId: attributeTemplateId || undefined,
        colorTemplateId: colorTemplateId || undefined,
        colorApplyMode,
        priceTemplateId: priceTemplateId || undefined,
        defaultCostPrice:
          Number.isFinite(parsedCost) && parsedCost > 0 ? parsedCost : null,
        targetShopId: targetShopId || null,
        duplicateMode,
        fitMode,
        autoRecognize,
        autoGenerateTitle: titleGenerateMode !== 'keep_original',
        titleGenerateMode,
      });
      const failedList = res.failed || [];
      const skippedList = res.skipped || [];
      const skipNote = res.skippedCount ? `，跳过 ${res.skippedCount} 款` : '';
      if (failedList.length > 0) {
        setLastImportReport({
          importedCount: res.imported.length,
          skipped: skippedList,
          failed: failedList,
        });
        toast.warning(
          `已保留成功导入的 ${res.imported.length} 款${skipNote}，另有 ${failedList.length} 款失败可单独重试`,
        );
      } else {
        setLastImportReport(null);
        toast.success(`成功导入 ${res.imported.length} 款手机壳${skipNote}`);
        await onImportDone();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadTemplate = () => {
    if (IS_DEMO_MODE) {
      toast.info('在线演示版不支持下载模板文件，本地运行 npm start 后可直接下载');
      return;
    }
    window.open('/api/import/excel-template', '_blank');
  };

  const toggleOne = (p: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  };

  const allSelected =
    items.length > 0 && items.every((it) => selectedPaths.has(it.folderPath));
  const someSelected = selectedPaths.size > 0 && !allSelected;
  const hasDuplicates = items.some((it) => it.alreadyImported);

  const toggleAll = () => {
    if (allSelected) {
      setSelectedPaths(new Set());
    } else {
      setSelectedPaths(new Set(items.map((it) => it.folderPath)));
    }
  };

  return (
    <div className="space-y-4">
      <div className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              本地素材批量导入（一款一文件夹）
            </h2>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              自动读取主图、SKU图（文件名即颜色/款式名）、详情图；非 1:1 图片自动无损合规处理，不改动原图文件。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              下载 Excel 补充表模板
            </button>
            <button
              type="button"
              onClick={() => void handleGenerateSample()}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200/90 text-xs font-semibold hover:bg-amber-100 disabled:opacity-50 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              生成测试示例素材
            </button>
          </div>
        </div>

        {/* Scanner Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleScan();
          }}
          className="space-y-2.5"
        >
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={rootDir}
              onChange={(e) => setRootDir(e.target.value)}
              onBlur={() => setRootDir((v) => cleanLocalPathInput(v))}
              placeholder="粘贴本地手机壳素材根目录，例如 D:\手机壳素材\12月新款"
              className="input-base flex-1 min-w-[260px] px-3.5 py-2.5 text-sm font-mono"
            />
            <button
              type="button"
              onClick={() => void handlePickFolder()}
              disabled={picking || scanning}
              className="btn-secondary inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-50"
              title="弹出 Windows 文件夹选择窗口"
            >
              {picking ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FolderOpen className="w-4 h-4" />
              )}
              浏览文件夹
            </button>
            <button
              type="submit"
              disabled={scanning}
              className="btn-dark inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-50"
            >
              {scanning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FolderSearch className="w-4 h-4" />
              )}
              {scanning ? '扫描中...' : '扫描目录'}
            </button>
          </div>

          {recentDirs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1 text-slate-500">
                <History className="w-3.5 h-3.5" />
                最近：
              </span>
              {recentDirs.map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => void handleScan(dir)}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 font-mono text-xs truncate max-w-[280px] transition-colors"
                  title={dir}
                >
                  {dir}
                </button>
              ))}
            </div>
          )}
        </form>

        {/* Collapsible Directory Guide */}
        <div className="card-inset overflow-hidden">
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-slate-700 hover:bg-slate-100/70 transition-colors"
          >
            <span className="inline-flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-slate-500" />
              查看目录规范与 Excel 列名说明
            </span>
            {showGuide ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
            )}
          </button>
          {showGuide && (
            <div className="px-4 pb-3.5 pt-1 border-t border-slate-200/60 text-xs text-slate-600 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="font-mono leading-relaxed bg-white/80 rounded-lg p-3 border border-slate-200/60">
                <div>根目录/</div>
                <div>├── KC101_奶油小熊气囊壳/</div>
                <div>│   ├── 主图/ (01.jpg, 02.jpg...)</div>
                <div>│   ├── SKU图/ (奶油白小熊.jpg, 磁吸透明.jpg...)</div>
                <div>│   └── 详情图/ (01.jpg, 02.jpg...)</div>
                <div>└── 批量补充表.xlsx (可选)</div>
              </div>
              <ul className="space-y-1.5 list-disc list-inside leading-relaxed">
                <li>Windows 右键文件夹「复制文件地址」直接粘贴，系统会自动去除首尾引号</li>
                <li>文件夹名支持「款号_款式名」或直接写款式名，输入后按 Enter 即可扫描</li>
                <li>Excel 支持列：<code>文件夹名 / 款号</code>、<code>标题</code>、<code>拼单价 / 基准价</code>、<code>拿货价</code>、<code>模板</code>、<code>属性模板</code>、<code>颜色模板</code>、<code>价格模板</code>、<code>店铺</code>、<code>备注</code></li>
                <li>若某行在 Excel 中指定了模板或店铺名，将优先覆盖下方默认选项</li>
              </ul>
            </div>
          )}
        </div>

        {error && (
          <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
            {error}
          </div>
        )}

        {lastImportReport && (
          <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#182336]">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  本次导入部分完成：成功 {lastImportReport.importedCount} 款
                  {lastImportReport.skipped.length > 0
                    ? ` · 跳过 ${lastImportReport.skipped.length} 款`
                    : ''}
                  {lastImportReport.failed.length > 0
                    ? ` · 失败 ${lastImportReport.failed.length} 款`
                    : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {lastImportReport.failed.length > 0 && (
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() =>
                      void handleCommit(
                        lastImportReport.failed.map((f) => f.folderPath),
                      )
                    }
                    className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    仅重试失败的 {lastImportReport.failed.length} 款
                  </button>
                )}
                {lastImportReport.importedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void onImportDone()}
                    className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    查看已导入商品
                  </button>
                )}
              </div>
            </div>

            {lastImportReport.failed.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-rose-700">失败项明细：</div>
                <div className="bg-white rounded-lg border border-rose-200/80 divide-y divide-slate-100 max-h-40 overflow-y-auto">
                  {lastImportReport.failed.map((f) => (
                    <div
                      key={f.folderPath}
                      className="px-3 py-2 text-xs flex items-center justify-between gap-3"
                    >
                      <span className="font-mono font-semibold text-slate-800 shrink-0">
                        {f.folderName}
                      </span>
                      <span className="text-rose-700 truncate">{f.error}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {lastImportReport.skipped.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs font-semibold text-slate-700">
                  已跳过项（{lastImportReport.skipped.length} 款）：
                </div>
                <div className="text-xs text-[#54657A]">
                  {lastImportReport.skipped
                    .map((s) => `${s.folderName}（${s.reason}）`)
                    .join('；')}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Preview List */}
      {items.length > 0 && (
        <div className="card-surface overflow-hidden">
          <div className="p-4 border-b border-slate-200/80 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-semibold text-slate-800 tabular-nums">
              扫描到 {items.length} 款（已选 {selectedPaths.size} 项）
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={fitMode}
                onChange={(e) => setFitMode(e.target.value as ImageFitMode)}
                className="select-base pl-2.5 py-1.5 text-xs"
                title="非 1:1 主图/SKU 图的自动处理方式"
              >
                <option value="white">非1:1：补白边</option>
                <option value="edge">非1:1：边缘色填充</option>
                <option value="blur">非1:1：模糊延展</option>
                <option value="cover">非1:1：居中裁剪</option>
              </select>
              {hasDuplicates && (
                <select
                  value={duplicateMode}
                  onChange={(e) =>
                    setDuplicateMode(e.target.value as 'skip' | 'overwrite' | 'copy')
                  }
                  className="select-base pl-2.5 py-1.5 text-xs"
                  title="当勾选的文件夹在工作台已存在时的处理方式"
                >
                  <option value="skip">重复项：跳过</option>
                  <option value="overwrite">重复项：覆盖更新</option>
                  <option value="copy">重复项：另存副本</option>
                </select>
              )}
              <select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="select-base pl-3 py-1.5 text-xs font-medium"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    默认模板：{t.name}
                  </option>
                ))}
              </select>
              <select
                value={targetShopId}
                onChange={(e) => setTargetShopId(e.target.value)}
                className="select-base pl-3 py-1.5 text-xs font-medium"
              >
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    默认店铺：{s.name}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 font-medium px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRecognize}
                  onChange={(e) => setAutoRecognize(e.target.checked)}
                />
                识别型号
              </label>
              <select
                value={titleGenerateMode}
                onChange={(e) =>
                  setTitleGenerateMode(e.target.value as ImportTitleMode)
                }
                className="select-base pl-2.5 py-1.5 text-xs font-medium"
                title="当 Excel 表格中已经填好商品标题时的处理规则"
              >
                <option value="fill_blank">标题：仅补充空白标题（默认）</option>
                <option value="keep_original">标题：保留全部原始标题</option>
                <option value="overwrite_all">标题：重新生成全部标题</option>
              </select>
              <button
                type="button"
                onClick={() => void handleCommit()}
                disabled={importing || selectedPaths.size === 0}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-50 tabular-nums"
              >
                {importing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {importing
                  ? '处理图片并导入中...'
                  : `导入到工作台 (${selectedPaths.size})`}
              </button>
            </div>
          </div>

          {/* 三大子模板独立覆盖 & 成本价配置条 */}
          <div className="px-4 py-2.5 border-b border-slate-200/70 bg-white flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600 shrink-0">
              子模板覆盖（留空沿用总模板绑定）：
            </span>
            <select
              value={attributeTemplateId}
              onChange={(e) => setAttributeTemplateId(e.target.value)}
              className="select-base pl-2.5 py-1 text-xs"
            >
              <option value="">属性模板：沿用总模板</option>
              {attributeTemplates.map((a) => (
                <option key={a.id} value={a.id}>
                  属性：{a.name}
                </option>
              ))}
            </select>
            <select
              value={colorTemplateId}
              onChange={(e) => setColorTemplateId(e.target.value)}
              className="select-base pl-2.5 py-1 text-xs"
            >
              <option value="">颜色模板：沿用总模板</option>
              {colorTemplates.map((c) => (
                <option key={c.id} value={c.id}>
                  颜色：{c.name}
                </option>
              ))}
            </select>
            <select
              value={colorApplyMode}
              onChange={(e) =>
                setColorApplyMode(e.target.value as ColorApplyMode)
              }
              className="select-base pl-2 py-1 text-xs"
              title="颜色模板与本地 SKU 图的结合模式"
            >
              <option value="match_existing">颜色：仅匹配SKU图</option>
              <option value="match_and_fill">颜色：匹配+补齐色</option>
              <option value="replace_all">颜色：按模板重置</option>
            </select>
            <select
              value={priceTemplateId}
              onChange={(e) => setPriceTemplateId(e.target.value)}
              className="select-base pl-2.5 py-1 text-xs"
            >
              <option value="">价格模板：沿用总模板</option>
              {priceTemplates.map((p) => (
                <option key={p.id} value={p.id}>
                  价格：{p.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              step="0.5"
              min="0"
              value={defaultCostPrice}
              onChange={(e) => setDefaultCostPrice(e.target.value)}
              placeholder="统一拿货成本 ¥（可选）"
              className="input-base px-2.5 py-1 text-xs w-36"
              title="搭配成本公式型价格模板使用时自动按拿货价算拼单价"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-xs text-slate-600 font-semibold">
                <tr>
                  <th className="py-2.5 px-4 w-11">
                    <AppCheckbox
                      checked={allSelected}
                      indeterminate={someSelected}
                      onChange={toggleAll}
                      title="全选 / 取消全选"
                    />
                  </th>
                  <th className="py-2.5 px-3">文件夹 / 款号</th>
                  <th className="py-2.5 px-3">图片分布</th>
                  <th className="py-2.5 px-3">Excel 匹配信息</th>
                  <th className="py-2.5 px-3">提示与状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((it) => {
                  const checked = selectedPaths.has(it.folderPath);
                  return (
                    <tr
                      key={it.folderPath}
                      onClick={() => toggleOne(it.folderPath)}
                      className={`cursor-pointer transition-colors ${
                        checked ? 'bg-rose-50/30 hover:bg-rose-50/45' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <AppCheckbox
                          checked={checked}
                          onChange={() => toggleOne(it.folderPath)}
                        />
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">
                          {it.name}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          {it.styleCode} · {it.folderName}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs tabular-nums text-slate-700">
                        主图 <strong>{it.mainImageCount}</strong> 张 · SKU{' '}
                        <strong>{it.skuImageCount}</strong> 张 · 详情{' '}
                        <strong>{it.detailImageCount}</strong> 张
                      </td>
                      <td className="py-3 px-3 text-xs">
                        {it.excelMatched ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              已匹配表格
                              {it.excelBasePrice ? ` · ¥${it.excelBasePrice}` : ''}
                            </span>
                            {(it.excelTemplateName || it.excelShopName) && (
                              <div className="text-slate-600">
                                {it.excelTemplateName && `模板：${it.excelTemplateName} `}
                                {it.excelShopName && `店铺：${it.excelShopName}`}
                              </div>
                            )}
                            {it.excelTitle && (
                              <div className="text-slate-500 truncate max-w-xs">
                                {it.excelTitle}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-500">按默认模板自动生成</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        {it.alreadyImported && (
                          <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-700 mr-1.5 font-medium">
                            工作台已存在
                          </span>
                        )}
                        {it.warnings.map((w, idx) => (
                          <span
                            key={idx}
                            className="inline-block px-2 py-0.5 rounded bg-amber-50 text-amber-800 mr-1"
                          >
                            {w}
                          </span>
                        ))}
                        {!it.alreadyImported && it.warnings.length === 0 && (
                          <span className="text-emerald-700 font-medium">
                            完整可导入
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
