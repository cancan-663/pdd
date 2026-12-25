import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CaseTemplate,
  ProductItem,
  WorkbenchCdpEndpoint,
  WorkbenchProbeReport,
  WorkbenchWindowInfo,
} from '../../shared/types.js';
import { SCREENSHOTS_DIR } from '../paths.js';

const DEFAULT_CDP_PORTS = [9222, 9223, 9224, 9229, 9333];

function runPowerShell(
  script: string,
  timeoutMs = 10000,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  if (process.platform !== 'win32') {
    return Promise.resolve({
      ok: false,
      stdout: '',
      stderr: '仅在 Windows 环境支持桌面窗口桥接',
    });
  }
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: String(stdout || '').trim(),
          stderr: String(stderr || '').trim(),
        });
      },
    );
  });
}

function inferShopNameFromWindowTitle(title: string): string {
  const cleaned = title
    .replace(/拼多多商家工作台|拼多多商家后台|Pinduoduo|Merchant|Workbench/gi, '')
    .replace(/^[\s\-—|·:：]+|[\s\-—|·:：]+$/g, '')
    .trim();
  return cleaned || title.trim() || '拼多多商家工作台';
}

/**
 * 枚举 Windows 上当前运行的「拼多多商家工作台」顶层窗口（支持多店铺多窗口）。
 */
export async function enumerateWorkbenchWindows(
  includeAllBrowsers = false,
): Promise<WorkbenchWindowInfo[]> {
  if (process.platform !== 'win32') return [];

  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public class PddWinEnum {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  public class WinItem {
    public string hwnd;
    public int pid;
    public string processName;
    public string title;
    public int x;
    public int y;
    public int width;
    public int height;
    public bool isMinimized;
    public bool isForeground;
  }

  public static List<WinItem> List() {
    var result = new List<WinItem>();
    IntPtr fg = GetForegroundWindow();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (string.IsNullOrEmpty(title)) return true;
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      string procName = "";
      try { procName = Process.GetProcessById((int)pid).ProcessName; } catch {}
      RECT rect;
      GetWindowRect(hWnd, out rect);
      int w = rect.Right - rect.Left;
      int h = rect.Bottom - rect.Top;
      if (w < 200 || h < 150) return true;
      result.Add(new WinItem {
        hwnd = hWnd.ToInt64().ToString(),
        pid = (int)pid,
        processName = procName,
        title = title,
        x = rect.Left,
        y = rect.Top,
        width = w,
        height = h,
        isMinimized = IsIconic(hWnd),
        isForeground = (hWnd == fg)
      });
      return true;
    }, IntPtr.Zero);
    return result;
  }
}
"@
$list = [PddWinEnum]::List()
$list | ConvertTo-Json -Compress
`;

  const res = await runPowerShell(psScript, 8000);
  if (!res.ok || !res.stdout) return [];

  let rawItems: Array<{
    hwnd: string;
    pid: number;
    processName: string;
    title: string;
    x: number;
    y: number;
    width: number;
    height: number;
    isMinimized: boolean;
    isForeground: boolean;
  }> = [];

  try {
    const parsed = JSON.parse(res.stdout);
    rawItems = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  } catch {
    return [];
  }

  const isPddWorkbench = (item: { processName: string; title: string }) => {
    const t = item.title.toLowerCase();
    const p = item.processName.toLowerCase();
    if (
      p.includes('pdd') ||
      p.includes('pinduoduo') ||
      p.includes('mms') ||
      p.includes('workbench')
    ) {
      return true;
    }
    if (
      t.includes('拼多多商家') ||
      t.includes('商家工作台') ||
      t.includes('拼多多') ||
      t.includes('mms.pinduoduo')
    ) {
      // 排除本外挂自身窗口
      if (t.includes('手机壳') && t.includes('上架')) return false;
      return true;
    }
    if (
      includeAllBrowsers &&
      (p === 'chrome' || p === 'msedge') &&
      (t.includes('拼多多') || t.includes('pinduoduo'))
    ) {
      return true;
    }
    return false;
  };

  return rawItems
    .filter(isPddWorkbench)
    .map((item) => ({
      hwnd: String(item.hwnd),
      pid: Number(item.pid),
      processName: String(item.processName || ''),
      title: String(item.title || ''),
      bounds: {
        x: Number(item.x || 0),
        y: Number(item.y || 0),
        width: Number(item.width || 0),
        height: Number(item.height || 0),
      },
      isMinimized: Boolean(item.isMinimized),
      isForeground: Boolean(item.isForeground),
      inferredShopName: inferShopNameFromWindowTitle(item.title),
    }));
}

/**
 * 查找本机安装的「拼多多商家工作台」常见可执行文件路径（只读探测，绝不修改客户端文件）。
 */
export function findPddWorkbenchExecutable(): string | null {
  if (process.platform !== 'win32') return null;

  const localAppData = process.env.LOCALAPPDATA || '';
  const programFiles = process.env.PROGRAMFILES || 'C:\\Program Files';
  const programFilesX86 =
    process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';

  const candidates = [
    path.join(localAppData, 'Programs', 'pdd-workbench', '拼多多商家工作台.exe'),
    path.join(localAppData, 'Programs', 'pdd_mms', '拼多多商家工作台.exe'),
    path.join(localAppData, 'Pinduoduo', 'Workbench', 'PddWorkbench.exe'),
    path.join(localAppData, 'PddMerchant', 'PddMerchant.exe'),
    path.join(programFiles, 'Pinduoduo', '拼多多商家工作台.exe'),
    path.join(programFilesX86, 'Pinduoduo', '拼多多商家工作台.exe'),
    path.join(programFilesX86, 'PddWorkbench', 'PddWorkbench.exe'),
    'D:\\Program Files\\Pinduoduo\\拼多多商家工作台.exe',
  ];

  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      return p;
    }
  }
  return null;
}

/**
 * 使用标准 Chromium 启动参数尝试拉起用户指定的拼多多商家工作台以开启本地 CDP 端口。
 */
export function launchWorkbenchWithCdp(
  exePath: string,
  port = 9222,
): { launched: boolean; message: string } {
  if (!exePath || !fs.existsSync(exePath)) {
    return { launched: false, message: '未找到有效的拼多多商家工作台可执行文件路径' };
  }
  const child = spawn(exePath, [`--remote-debugging-port=${port}`], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  return {
    launched: true,
    message: `已使用 --remote-debugging-port=${port} 启动工作台，请等待窗口加载后点击重新探测`,
  };
}

/**
 * 探测本机开放的 Chromium / CEF 本地调试端口（CDP）。
 */
export async function probeCdpEndpoints(
  extraPorts: number[] = [],
): Promise<WorkbenchCdpEndpoint[]> {
  const ports = Array.from(
    new Set(
      [...DEFAULT_CDP_PORTS, ...extraPorts].filter(
        (p) => Number.isInteger(p) && p > 1024 && p < 65535,
      ),
    ),
  );

  const results = await Promise.all(
    ports.map(async (port): Promise<WorkbenchCdpEndpoint | null> => {
      try {
        const versionRes = await fetch(`http://127.0.0.1:${port}/json/version`, {
          signal: AbortSignal.timeout(700),
        });
        if (!versionRes.ok) return null;
        const versionJson = (await versionRes.json()) as {
          webSocketDebuggerUrl?: string;
        };

        const listRes = await fetch(`http://127.0.0.1:${port}/json/list`, {
          signal: AbortSignal.timeout(700),
        });
        const targets = listRes.ok
          ? ((await listRes.json()) as Array<{
              id?: string;
              type?: string;
              title?: string;
              url?: string;
            }>)
          : [];

        const pddPages = targets
          .filter(
            (t) =>
              t.type === 'page' &&
              (String(t.url || '').includes('pinduoduo.com') ||
                String(t.title || '').includes('拼多多') ||
                String(t.url || '').includes('/mock-pdd/')),
          )
          .map((t) => ({
            id: String(t.id || ''),
            title: String(t.title || '未命名页面'),
            url: String(t.url || ''),
          }));

        return {
          port,
          wsUrl: versionJson.webSocketDebuggerUrl || null,
          targetCount: targets.length,
          pddPages,
        };
      } catch {
        return null;
      }
    }),
  );

  return results.filter((x): x is WorkbenchCdpEndpoint => x !== null);
}

/**
 * 检测本机 Windows .NET UIAutomationClient 是否可用。
 */
export async function checkWindowsUiaAvailable(): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  const res = await runPowerShell(
    'Add-Type -AssemblyName UIAutomationClient; [System.Windows.Automation.AutomationElement]::RootElement.Current.Name',
    5000,
  );
  return res.ok;
}

/**
 * 综合探测本机「拼多多商家工作台」环境，并推荐最佳草稿推送通道。
 */
export async function probeWorkbenchEnvironment(
  extraPorts: number[] = [],
): Promise<WorkbenchProbeReport> {
  const [windows, cdpEndpoints, uiaAvailable] = await Promise.all([
    enumerateWorkbenchWindows(true),
    probeCdpEndpoints(extraPorts),
    checkWindowsUiaAvailable(),
  ]);
  const executablePath = findPddWorkbenchExecutable();
  const diagnostics: string[] = [];

  const hasPddCdp = cdpEndpoints.some((e) => e.pddPages.length > 0);
  if (windows.length > 0) {
    diagnostics.push(
      `检测到 ${windows.length} 个拼多多商家工作台/后台窗口：${windows.map((w) => `「${w.inferredShopName}」`).join('、')}`,
    );
  } else {
    diagnostics.push('当前未检测到正在运行的「拼多多商家工作台」窗口（打开客户端后刷新即可吸附）');
  }

  if (hasPddCdp) {
    const activePorts = cdpEndpoints
      .filter((e) => e.pddPages.length > 0)
      .map((e) => e.port);
    diagnostics.push(
      `已检测到可用 CDP 调试端口（${activePorts.join(', ')}），可使用高速精准页面直连通道填表与抓页`,
    );
  } else if (cdpEndpoints.length > 0) {
    diagnostics.push(
      `检测到本地调试端口 ${cdpEndpoints.map((e) => e.port).join(', ')}，但暂未发现拼多多后台标签页`,
    );
  } else {
    diagnostics.push(
      '未检测到工作台开放 CDP 调试端口（新版客户端可能已屏蔽），将自动支持 Windows UIA 降级通道或独立登录通道',
    );
  }

  if (uiaAvailable) {
    diagnostics.push('Windows UI Automation (UIA) 引擎就绪，支持零侵入桌面级降级读页与自动填表');
  } else {
    diagnostics.push('当前环境暂不可用 Windows UIA 引擎');
  }

  const recommendedChannel: WorkbenchProbeReport['recommendedChannel'] =
    hasPddCdp
      ? 'cdp'
      : windows.length > 0 && uiaAvailable
        ? 'uia'
        : 'browser';

  return {
    platform: process.platform,
    checkedAt: new Date().toISOString(),
    executablePath,
    windows,
    cdpEndpoints,
    uiaAvailable,
    recommendedChannel,
    diagnostics,
  };
}

/**
 * 截取指定 HWND 窗口区域截图（用于 UIA 降级通道留存现场图或视觉识别）。
 */
export async function captureWindowScreenshot(
  hwnd: string,
  outPath: string,
): Promise<string | null> {
  if (process.platform !== 'win32' || !hwnd) return null;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const escapedOut = outPath.replace(/'/g, "''");
  const psScript = `
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class PddShot {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@
$h = [IntPtr]::new([Int64]'${hwnd}')
[PddShot]::ShowWindow($h, 9) | Out-Null
[PddShot]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 250
$rect = New-Object PddShot+RECT
if ([PddShot]::GetWindowRect($h, [ref]$rect)) {
  $w = [Math]::Max(1, $rect.Right - $rect.Left)
  $hgt = [Math]::Max(1, $rect.Bottom - $rect.Top)
  $bmp = New-Object System.Drawing.Bitmap($w, $hgt)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $bmp.Size)
  $bmp.Save('${escapedOut}', [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
  Write-Output 'OK'
}
`;
  const res = await runPowerShell(psScript, 8000);
  return res.ok && fs.existsSync(outPath) ? outPath : null;
}

/**
 * 通过 Windows UI Automation 读取目标拼多多商家工作台窗口内的文本与输入框内容。
 */
export async function readWorkbenchWindowViaUia(hwnd: string): Promise<{
  pageTitle: string;
  goodsTitle: string;
  rawText: string;
  controls: Array<{ controlType: string; name: string; value: string }>;
}> {
  if (process.platform !== 'win32' || !hwnd) {
    return { pageTitle: '', goodsTitle: '', rawText: '', controls: [] };
  }

  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$h = [IntPtr]::new([Int64]'${hwnd}')
$root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
if ($null -eq $root) { Write-Output '{}'; exit 0 }
$all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
$items = New-Object System.Collections.ArrayList
$limit = [Math]::Min($all.Count, 260)
for ($i = 0; $i -lt $limit; $i++) {
  $el = $all.Item($i)
  try {
    $name = [string]$el.Current.Name
    $ctype = $el.Current.ControlType.ProgrammaticName
    $val = ''
    $vp = $null
    if ($el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
      $val = [string]$vp.Current.Value
    }
    if (-not [string]::IsNullOrWhiteSpace($name) -or -not [string]::IsNullOrWhiteSpace($val)) {
      [void]$items.Add([PSCustomObject]@{
        controlType = $ctype
        name = $name.Substring(0, [Math]::Min(120, $name.Length))
        value = $val.Substring(0, [Math]::Min(200, $val.Length))
      })
    }
  } catch {}
}
[PSCustomObject]@{
  pageTitle = [string]$root.Current.Name
  controls = $items
} | ConvertTo-Json -Depth 4 -Compress
`;

  const res = await runPowerShell(psScript, 10000);
  if (!res.ok || !res.stdout) {
    return { pageTitle: '', goodsTitle: '', rawText: '', controls: [] };
  }

  try {
    const data = JSON.parse(res.stdout) as {
      pageTitle?: string;
      controls?: Array<{ controlType: string; name: string; value: string }>;
    };
    const controls = Array.isArray(data.controls) ? data.controls : [];
    const titleEdit = controls.find(
      (c) =>
        c.controlType.includes('Edit') &&
        (c.name.includes('标题') || (c.value && c.value.length >= 8)),
    );
    const rawText = controls
      .map((c) => [c.name, c.value].filter(Boolean).join(': '))
      .filter(Boolean)
      .join('\n')
      .slice(0, 4000);

    return {
      pageTitle: data.pageTitle || '',
      goodsTitle: titleEdit?.value || '',
      rawText,
      controls,
    };
  } catch {
    return { pageTitle: '', goodsTitle: '', rawText: '', controls: [] };
  }
}

export interface UiaDraftFillResult {
  filledFields: string[];
  warnings: string[];
  savedClicked: boolean;
  saveReceiptDetected: boolean;
  skuComplete: boolean;
  skuTotalCount: number;
  skuWarning: string | null;
  captchaDetected: boolean;
  screenshotPath: string | null;
}

/**
 * 降级通道（Windows UIA 桌面自动化）：
 * 零侵入附着到绑定「拼多多商家工作台」窗口，自动检测登录/验证码提示、通过 UIA ValuePattern 填写商品标题、
 * 尝试填写基础报价并点击「保存草稿」按钮，最终保存现场核验截图。
 */
export async function fillDraftViaWindowsUia(params: {
  hwnd: string;
  taskId: string;
  product: ProductItem;
  template: CaseTemplate;
  onStep: (step: string, progress: number, msg?: string) => void;
  onLog: (level: 'info' | 'warn' | 'error' | 'success', msg: string) => void;
}): Promise<UiaDraftFillResult> {
  const { hwnd, taskId, product, template, onStep, onLog } = params;
  onStep('桌面辅助填写：激活拼多多商家工作台窗口', 18);

  const snapshot = await readWorkbenchWindowViaUia(hwnd);
  const joined = `${snapshot.pageTitle}\n${snapshot.rawText}`;
  if (/请拖动滑块|安全验证|扫码登录|账号登录/.test(joined)) {
    const pausedShot = await captureWindowScreenshot(
      hwnd,
      path.join(SCREENSHOTS_DIR, `${taskId}_uia_paused.png`),
    );
    return {
      filledFields: [],
      warnings: ['桌面辅助填写检测到登录页或安全验证弹窗，已暂停等待人工处理'],
      savedClicked: false,
      saveReceiptDetected: false,
      skuComplete: false,
      skuTotalCount: product.skus.filter((s) => s.enabled).length,
      skuWarning: null,
      captchaDetected: true,
      screenshotPath: pausedShot,
    };
  }

  onStep('桌面辅助填写：定位标题框并写入基础信息', 52);

  const activeSkus = product.skus.filter((s) => s.enabled);
  const distinctPrices = new Set(activeSkus.map((s) => s.groupPrice));
  const distinctStocks = new Set(activeSkus.map((s) => s.stock));
  const isSingleUniformSku =
    activeSkus.length <= 1 && distinctPrices.size <= 1 && distinctStocks.size <= 1;
  const shouldFillSinglePriceStock = isSingleUniformSku;

  const defaultPrice =
    activeSkus[0]?.groupPrice ??
    product.baseGroupPrice ??
    template.baseGroupPrice;
  const defaultStock = activeSkus[0]?.stock ?? template.defaultStock;

  const titleB64 = Buffer.from(product.title, 'utf8').toString('base64');
  const priceStr = String(defaultPrice);
  const stockStr = String(defaultStock);
  const allowPriceStockWrite = shouldFillSinglePriceStock ? '$true' : '$false';

  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class PddWinFocus {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@
$h = [IntPtr]::new([Int64]'${hwnd}')
[PddWinFocus]::ShowWindow($h, 9) | Out-Null
[PddWinFocus]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 300

$titleText = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${titleB64}'))
$root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
$filled = New-Object System.Collections.ArrayList
$warnings = New-Object System.Collections.ArrayList
$saved = $false

if ($null -ne $root) {
  $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  $limit = [Math]::Min($all.Count, 360)

  # 1) 查找并填写商品标题输入框
  $titleDone = $false
  for ($i = 0; $i -lt $limit; $i++) {
    $el = $all.Item($i)
    try {
      if ($el.Current.ControlType.ProgrammaticName -like '*Edit*') {
        $nm = [string]$el.Current.Name
        if ($nm -match '标题') {
          $vp = $null
          if ($el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
            $vp.SetValue($titleText)
            [void]$filled.Add('商品标题')
            $titleDone = $true
            break
          }
        }
      }
    } catch {}
  }
  if (-not $titleDone) {
    # 把合规标题放入剪贴板方便人工直接 Ctrl+V
    [System.Windows.Forms.Clipboard]::SetText($titleText)
    [void]$warnings.Add('UIA 树中未暴露标题输入框（工作台可能未开启无障碍渲染），已将合规标题写入系统剪贴板供一键粘贴')
  }

  # 2) 仅在单规格统一报价时写入价格与库存，多规格绝不拿首条报价覆盖全部规格
  if (${allowPriceStockWrite}) {
    for ($i = 0; $i -lt $limit; $i++) {
      $el = $all.Item($i)
      try {
        if ($el.Current.ControlType.ProgrammaticName -like '*Edit*') {
          $nm = [string]$el.Current.Name
          $vp = $null
          if ($nm -match '拼单价|价格' -and $el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
            $vp.SetValue('${priceStr}')
            [void]$filled.Add('拼单价')
          } elseif ($nm -match '库存' -and $el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
            $vp.SetValue('${stockStr}')
            [void]$filled.Add('库存')
          }
        }
      } catch {}
    }
  }

  # 3) 仅触发「保存草稿 / 存草稿 / 暂存草稿」按钮（绝不点击发布上架）
  for ($i = 0; $i -lt $limit; $i++) {
    $el = $all.Item($i)
    try {
      $ctype = $el.Current.ControlType.ProgrammaticName
      $nm = [string]$el.Current.Name
      if (($ctype -like '*Button*' -or $ctype -like '*Text*') -and $nm -match '保存草稿|存草稿|暂存草稿') {
        $ip = $null
        if ($el.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$ip)) {
          $ip.Invoke()
          $saved = $true
          [void]$filled.Add('保存草稿按钮')
          break
        }
      }
    } catch {}
  }
  if (-not $saved) {
    [void]$warnings.Add('未在 UIA 控件树中定位到「保存草稿」按钮，请确认工作台当前处于发布商品编辑页或切换 CDP 通道')
  }
}

[PSCustomObject]@{
  filledFields = $filled
  warnings = $warnings
  savedClicked = $saved
} | ConvertTo-Json -Depth 3 -Compress
`;

  const execRes = await runPowerShell(psScript, 14000);
  let parsed: {
    filledFields?: string[];
    warnings?: string[];
    savedClicked?: boolean;
  } = {};
  try {
    if (execRes.stdout) parsed = JSON.parse(execRes.stdout);
  } catch {
    parsed = {
      filledFields: [],
      warnings: [`UIA 执行输出解析异常：${execRes.stderr || execRes.stdout}`],
      savedClicked: false,
    };
  }

  const skuWarning = !isSingleUniformSku
    ? `已填写基础信息，${activeSkus.length} 条规格报价待核对`
    : null;
  if (skuWarning) {
    onLog('warn', `${skuWarning}（桌面辅助通道不直接覆盖多规格价格与库存，请在草稿箱逐条核对）`);
  }

  for (const w of parsed.warnings || []) {
    onLog('warn', w);
  }
  if ((parsed.filledFields || []).length > 0) {
    onLog('info', `桌面辅助填写已写入字段：${parsed.filledFields!.join('、')}`);
  }

  // 点击保存后必须等待并再次读取窗口文本，确认是否出现真正的平台保存成功回执
  let saveReceiptDetected = false;
  if (parsed.savedClicked) {
    onStep('桌面辅助填写：等待平台确认保存回执', 86);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const afterSnap = await readWorkbenchWindowViaUia(hwnd);
    const afterText = `${afterSnap.pageTitle}\n${afterSnap.rawText}`;
    saveReceiptDetected = /保存草稿成功|已保存至草稿|草稿保存成功|存入草稿箱成功|保存成功/.test(
      afterText,
    );
    if (!saveReceiptDetected) {
      onLog(
        'warn',
        '已点击保存草稿按钮，但未检测到平台保存成功提示，需人工核实草稿箱',
      );
    }
  }

  onStep('桌面辅助填写：留存工作台现场核验截图', 92);
  const shot = await captureWindowScreenshot(
    hwnd,
    path.join(SCREENSHOTS_DIR, `${taskId}_uia_result.png`),
  );

  return {
    filledFields: parsed.filledFields || [],
    warnings: parsed.warnings || [],
    savedClicked: Boolean(parsed.savedClicked),
    saveReceiptDetected,
    skuComplete: isSingleUniformSku,
    skuTotalCount: activeSkus.length,
    skuWarning,
    captchaDetected: false,
    screenshotPath: shot,
  };
}
