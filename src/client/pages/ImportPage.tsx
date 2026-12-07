import { useEffect, useState } from 'react';
import {
  FolderSearch,
  Sparkles,
  CheckSquare,
  Square,
  Download,
  Info,
  FileSpreadsheet,
  History,
} from 'lucide-react';
import type {
  CaseTemplate,
  ScanFolderPreviewItem,
  Shop,
} from '@shared/types';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import { cleanLocalPathInput } from '../utils/format';

interface Props {
  templates: CaseTemplate[];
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
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 4)
      : [];
  } catch {
    return [];
  }
}

export function ImportPage({
  templates,
  shops,
  defaultShopId,
  onImportDone,
}: Props) {
  const toast = useToast();
  const [rootDir, setRootDir] = useState('');
  const [recentDirs, setRecentDirs] = useState<string[]>(() => loadRecentDirs());
  const [items, setItems] = useState<ScanFolderPreviewItem[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [templateId, setTemplateId] = useState(templates[0]?.id || '');
  const [targetShopId, setTargetShopId] = useState(
    defaultShopId || shops[0]?.id || '',
  );
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getDefaultSamplePath().then((r) => {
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
    const next = [dir, ...recentDirs.filter((d) => d !== dir)].slice(0, 4);
    setRecentDirs(next);
    try {
      localStorage.setItem(RECENT_DIRS_KEY, JSON.stringify(next));
    } catch {
      // 忽略本地存储空间限制
    }
  };

  const handleScan = async (dirOverride?: string) => {
    const dir = cleanLocalPathInput(dirOverride ?? rootDir);
    if (!dir) {
      toast.warning('请先填写本地素材根目录路径');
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
          `扫描完成：发现 ${res.items.length} 个款式（已默认勾选 ${autoCheck.size} 个未导入款）`,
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

  const handleCommit = async () => {
    if (selectedPaths.size === 0) {
      toast.warning('请至少勾选 1 个款式文件夹');
      return;
    }
    if (!templateId) {
      toast.warning('请选择要套用的手机壳模板');
      return;
    }
    setImporting(true);
    setError(null);
    try {
      const res = await api.commitImport({
        folderPaths: Array.from(selectedPaths),
        rootDir: cleanLocalPathInput(rootDir),
        templateId,
        targetShopId: targetShopId || null,
      });
      toast.success(
        `成功导入 ${res.imported.length} 款手机壳，已完成图片合规处理与 SKU 生成`,
      );
      await onImportDone();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setImporting(false);
    }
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

  const toggleAll = () => {
    if (allSelected) {
      setSelectedPaths(new Set());
    } else {
      setSelectedPaths(new Set(items.map((it) => it.folderPath)));
    }
  };

  return (
    <div className="space-y-5">
      {/* Guide Card */}
      <div className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              本地素材批量导入（一款一文件夹规范）
            </h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              自动读取主图、SKU图（文件名即颜色/图案规格名）、详情图；非 1:1 比例图自动无损补白边，不改动您的原图文件。
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleGenerateSample()}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200/90 text-xs font-semibold hover:bg-amber-100 disabled:opacity-50 transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            一键生成测试示例素材包
          </button>
        </div>

        <div className="card-inset p-3.5 text-xs text-slate-600 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex items-start gap-2.5">
            <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <div className="font-mono leading-relaxed text-[11px]">
              <div>根目录/</div>
              <div>├── KC101_奶油小熊气囊壳/</div>
              <div>│ ├── 主图/ (01.jpg, 02.jpg...)</div>
              <div>│ ├── SKU图/ (奶油白小熊.jpg, 磁吸透明.jpg...)</div>
              <div>│ └── 详情图/ (01.jpg, 02.jpg...)</div>
              <div>└── 批量补充表.xlsx (可选)</div>
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-800">
              日常导入小技巧：
            </div>
            <ul className="space-y-1 list-disc list-inside leading-relaxed">
              <li>在 Windows 文件夹右键「复制文件地址」直接粘贴即可（系统会自动清除首尾双引号）</li>
              <li>文件夹名支持「款号_款式名」或直接写款式名，输入后按 Enter 直接扫描</li>
              <li>同级目录若有 Excel/CSV，将按文件夹名或款号自动覆写标题与基准拼单价</li>
            </ul>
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
          <div className="flex flex-wrap gap-2.5">
            <input
              type="text"
              value={rootDir}
              onChange={(e) => setRootDir(e.target.value)}
              onBlur={() => setRootDir((v) => cleanLocalPathInput(v))}
              placeholder="粘贴本地手机壳素材根目录，例如 D:\手机壳素材\12月新款"
              className="flex-1 min-w-[280px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
            <button
              type="submit"
              disabled={scanning}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              <FolderSearch className="w-4 h-4" />
              {scanning ? '扫描中...' : '扫描目录'}
            </button>
          </div>

          {recentDirs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1 text-slate-400">
                <History className="w-3 h-3" />
                最近扫描：
              </span>
              {recentDirs.map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => void handleScan(dir)}
                  className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 font-mono truncate max-w-[260px] transition-colors"
                  title={dir}
                >
                  {dir}
                </button>
              ))}
            </div>
          )}
        </form>

        {error && (
          <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
            {error}
          </div>
        )}
      </div>

      {/* Preview List */}
      {items.length > 0 && (
        <div className="card-surface overflow-hidden">
          <div className="p-4 border-b border-slate-200/80 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-semibold text-slate-800 tabular-nums">
              扫描到 {items.length} 个手机壳款式（已选 {selectedPaths.size} 项）
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    套用模板：{t.name}
                  </option>
                ))}
              </select>
              <select
                value={targetShopId}
                onChange={(e) => setTargetShopId(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium"
              >
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    默认店铺：{s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleCommit()}
                disabled={importing || selectedPaths.size === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#e02e24] text-white text-xs font-semibold hover:bg-[#c8231a] disabled:opacity-50 shadow-xs transition-colors tabular-nums"
              >
                <Download className="w-4 h-4" />
                {importing
                  ? '处理图片并导入中...'
                  : `导入到上架工作台 (${selectedPaths.size})`}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-xs text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 w-10">
                    <button
                      type="button"
                      onClick={toggleAll}
                      className="text-slate-500 hover:text-slate-900"
                      title="全选 / 取消全选"
                    >
                      {allSelected ? (
                        <CheckSquare className="w-4 h-4 text-[#e02e24]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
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
                        checked ? 'bg-rose-50/25 hover:bg-rose-50/40' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-[#e02e24]" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400" />
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">
                          {it.name}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          {it.styleCode} · {it.folderName}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs tabular-nums">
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
                            </span>
                            {it.excelBasePrice && (
                              <div className="text-slate-600 tabular-nums">
                                基准拼单价 ¥{it.excelBasePrice}
                              </div>
                            )}
                            {it.excelTitle && (
                              <div className="text-slate-500 truncate max-w-xs">
                                {it.excelTitle}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">
                            按文件夹+模板自动生成
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        {it.alreadyImported && (
                          <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-600 mr-1.5">
                            工作台已存在
                          </span>
                        )}
                        {it.warnings.map((w, idx) => (
                          <span
                            key={idx}
                            className="inline-block px-2 py-0.5 rounded bg-amber-50 text-amber-700 mr-1"
                          >
                            {w}
                          </span>
                        ))}
                        {!it.alreadyImported && it.warnings.length === 0 && (
                          <span className="text-emerald-600 font-medium">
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
