import { useCallback, useEffect, useState } from 'react';
import {
  Monitor,
  RefreshCw,
  Rocket,
  CheckCircle2,
  AlertTriangle,
  Link2,
} from 'lucide-react';
import type {
  AutomationChannelMode,
  Shop,
  WorkbenchProbeReport,
} from '@shared/types';
import { api } from '../api/client';
import { useToast } from './Toast';

interface Props {
  shops: Shop[];
  onRefresh: () => Promise<void>;
}

const CHANNEL_MODES: Array<{ value: AutomationChannelMode; label: string }> = [
  { value: 'auto', label: '自动选择（优先直连工作台，其次桌面辅助填写）' },
  { value: 'cdp', label: '仅直连工作台' },
  { value: 'uia', label: '仅桌面辅助填写' },
  { value: 'browser', label: '独立浏览器模式' },
];

export function WorkbenchDiagnosticCard({ shops, onRefresh }: Props) {
  const toast = useToast();
  const [report, setReport] = useState<WorkbenchProbeReport | null>(null);
  const [probing, setProbing] = useState(false);
  const [launching, setLaunching] = useState(false);

  const runProbe = useCallback(async () => {
    setProbing(true);
    try {
      const res = await api.probeWorkbench();
      setReport(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setProbing(false);
    }
  }, [toast]);

  useEffect(() => {
    void runProbe();
  }, [runProbe]);

  const handleLaunchWithCdp = async () => {
    if (!report?.executablePath) {
      toast.warning('未在默认目录检测到拼多多商家工作台.exe，可手动打开工作台或使用 UIA 降级通道');
      return;
    }
    setLaunching(true);
    try {
      const res = await api.launchWorkbenchCdp(report.executablePath, 9222);
      if (res.launched) {
        toast.success(res.message);
        window.setTimeout(() => void runProbe(), 2500);
      } else {
        toast.warning(res.message);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div className="card-surface p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Monitor className="w-4 h-4 text-[#e02e24]" />
            拼多多商家工作台桌面环境探测 &amp; 双通道绑定
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            自动识别电脑上已打开的拼多多商家工作台多店铺窗口，优先使用 CDP 页面直连精准填表，新版受限时无缝降级 Windows UIA 桌面自动化。
          </p>
        </div>

        <div className="flex items-center gap-2">
          {report?.executablePath && (
            <button
              type="button"
              disabled={launching}
              onClick={() => void handleLaunchWithCdp()}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
              title={`以 --remote-debugging-port=9222 启动 ${report.executablePath}`}
            >
              <Rocket className="w-3.5 h-3.5 text-[#e02e24]" />
              {launching ? '启动中...' : '带调试端口拉起工作台'}
            </button>
          )}
          <button
            type="button"
            disabled={probing}
            onClick={() => void runProbe()}
            className="btn-dark inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
            重新探测环境
          </button>
        </div>
      </div>

      {report && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
            <div className="text-[11px] text-slate-500">当前推荐自动上架通道</div>
            <div className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              {report.recommendedChannel === 'cdp' ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#087556]" />
                  工作台直连（推荐）
                </>
              ) : report.recommendedChannel === 'uia' ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#145f9a]" />
                  桌面辅助填写
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-[#995005]" />
                  独立浏览器模式
                </>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              窗口数：{report.windows.length} · CDP 端口：{report.cdpEndpoints.length} · UIA：
              {report.uiaAvailable ? '就绪' : '不可用'}
            </div>
          </div>

          <div className="lg:col-span-2 p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
            <div className="text-[11px] font-semibold text-slate-700">环境诊断说明</div>
            <ul className="space-y-0.5 text-[11px] text-slate-600 list-disc pl-4">
              {report.diagnostics.map((d, idx) => (
                <li key={idx}>{d}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* 每个店铺的通道与工作台窗口绑定 */}
      {shops.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5 text-slate-500" />
            各店铺专属通道与工作台窗口绑定（防多店推错草稿）
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {shops.map((shop) => (
              <div
                key={shop.id}
                className="p-3 rounded-xl border border-slate-200/80 bg-white flex flex-col gap-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 truncate">
                    {shop.name}
                  </span>
                  <span className="text-[11px] text-slate-400 font-mono">
                    {shop.cdpPort ? `CDP:${shop.cdpPort}` : '自动端口'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={shop.automationChannel || 'auto'}
                    onChange={async (e) => {
                      await api.updateShop(shop.id, {
                        automationChannel: e.target.value as AutomationChannelMode,
                      });
                      toast.success(`已更新「${shop.name}」的草稿推送通道`);
                      await onRefresh();
                    }}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px]"
                  >
                    {CHANNEL_MODES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={shop.workbenchWindowTitle || ''}
                    onChange={async (e) => {
                      await api.updateShop(shop.id, {
                        workbenchWindowTitle: e.target.value || null,
                      });
                      toast.success(`已更新「${shop.name}」绑定的工作台窗口`);
                      await onRefresh();
                    }}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px]"
                  >
                    <option value="">自动匹配活跃工作台窗口</option>
                    {(report?.windows || []).map((w) => (
                      <option key={w.hwnd} value={w.title}>
                        {w.inferredShopName} ({w.processName})
                      </option>
                    ))}
                    {shop.workbenchWindowTitle &&
                      !(report?.windows || []).some(
                        (w) => w.title === shop.workbenchWindowTitle,
                      ) && (
                        <option value={shop.workbenchWindowTitle}>
                          已绑定：{shop.workbenchWindowTitle}
                        </option>
                      )}
                  </select>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
