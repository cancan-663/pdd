const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  globalShortcut,
  screen,
  nativeImage,
  shell,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const PORT = Number(process.env.PORT || 3456);
const DEV_UI_URL = process.env.PDD_ELECTRON_DEV_URL || '';
const BASE_API_URL = `http://127.0.0.1:${PORT}`;
const GLOBAL_SHORTCUT = 'Alt+Shift+P';

const SIDEBAR_WIDTH = 416;
const SIDEBAR_MIN_HEIGHT = 680;
const WORKBENCH_WIDTH = 1360;
const WORKBENCH_HEIGHT = 860;

let mainWindow = null;
let tray = null;
let serverProcess = null;
let dockTimer = null;
let isQuitting = false;
let lastDockSignature = '';

const shellState = {
  isElectron: true,
  mode: process.env.PDD_START_MODE === 'workbench' ? 'workbench' : 'sidebar',
  pinned: true,
  dockToWorkbench: true,
  boundHwnd: null,
  boundWindowTitle: null,
  shortcut: GLOBAL_SHORTCUT,
};

function createTrayIcon() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <rect x="2" y="2" width="28" height="28" rx="8" fill="#e02e24"/>
    <rect x="10" y="6" width="12" height="20" rx="2.5" fill="none" stroke="#ffffff" stroke-width="2.2"/>
    <circle cx="16" cy="22.5" r="1.2" fill="#ffffff"/>
  </svg>`;
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return nativeImage.createFromDataURL(dataUrl).resize({ width: 16, height: 16 });
}

async function isServerHealthy() {
  try {
    const res = await fetch(`${BASE_API_URL}/api/health`, {
      signal: AbortSignal.timeout(1200),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureBackendServer() {
  if (await isServerHealthy()) {
    return;
  }

  const rootDir = path.resolve(__dirname, '..');
  const distServer = path.join(rootDir, 'dist', 'server', 'index.js');
  const useDist = fs.existsSync(distServer);

  const cmd = useDist ? process.execPath : 'node';
  const args = useDist
    ? ['--no-warnings', distServer]
    : ['--no-warnings', path.join(rootDir, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(rootDir, 'src', 'server', 'index.ts')];

  const env = {
    ...process.env,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    ...(useDist ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
  };

  serverProcess = spawn(cmd, args, {
    cwd: rootDir,
    env,
    stdio: 'pipe',
    windowsHide: true,
  });

  serverProcess.stdout?.on('data', (d) => {
    process.stdout.write(`[Server] ${d}`);
  });
  serverProcess.stderr?.on('data', (d) => {
    process.stderr.write(`[Server] ${d}`);
  });

  for (let i = 0; i < 40; i++) {
    if (await isServerHealthy()) return;
    await new Promise((r) => setTimeout(r, 300));
  }
}

function broadcastState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pdd-desktop:state', { ...shellState });
  }
}

function positionDefaultSidebar() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const primary = screen.getPrimaryDisplay().workArea;
  const height = Math.min(Math.max(SIDEBAR_MIN_HEIGHT, primary.height - 48), primary.height);
  const x = Math.max(primary.x, primary.x + primary.width - SIDEBAR_WIDTH - 12);
  const y = primary.y + Math.round((primary.height - height) / 2);
  mainWindow.setMinimumSize(360, 560);
  mainWindow.setBounds({ x, y, width: SIDEBAR_WIDTH, height }, false);
}

function applyWindowMode(mode) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  shellState.mode = mode === 'workbench' ? 'workbench' : 'sidebar';
  lastDockSignature = '';

  if (shellState.mode === 'sidebar') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    mainWindow.setAlwaysOnTop(shellState.pinned, 'floating');
    positionDefaultSidebar();
    void syncDockToWorkbenchOnce();
  } else {
    mainWindow.setAlwaysOnTop(false);
    const primary = screen.getPrimaryDisplay().workArea;
    const width = Math.min(WORKBENCH_WIDTH, primary.width - 40);
    const height = Math.min(WORKBENCH_HEIGHT, primary.height - 40);
    const x = primary.x + Math.round((primary.width - width) / 2);
    const y = primary.y + Math.round((primary.height - height) / 2);
    mainWindow.setMinimumSize(960, 640);
    mainWindow.setBounds({ x, y, width, height }, false);
  }

  broadcastState();
}

async function syncDockToWorkbenchOnce() {
  if (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    shellState.mode !== 'sidebar' ||
    !shellState.dockToWorkbench ||
    !mainWindow.isVisible()
  ) {
    return;
  }

  try {
    const res = await fetch(`${BASE_API_URL}/api/workbench/windows`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return;
    const data = await res.json();
    const windows = Array.isArray(data.windows) ? data.windows : [];
    if (windows.length === 0) return;

    let target = null;
    if (shellState.boundHwnd) {
      target = windows.find((w) => String(w.hwnd) === String(shellState.boundHwnd));
    }
    if (!target && shellState.boundWindowTitle) {
      target = windows.find((w) =>
        String(w.title || '').includes(shellState.boundWindowTitle),
      );
    }
    if (!target) {
      target = windows.find((w) => !w.isMinimized) || windows[0];
    }
    if (!target || target.isMinimized) return;

    if (
      shellState.boundHwnd !== String(target.hwnd) ||
      shellState.boundWindowTitle !== target.title
    ) {
      shellState.boundHwnd = String(target.hwnd);
      shellState.boundWindowTitle = target.title;
      broadcastState();
    }

    const b = target.bounds;
    const targetDisplay = screen.getDisplayMatching({
      x: b.x,
      y: b.y,
      width: Math.max(100, b.width),
      height: Math.max(100, b.height),
    });
    const wa = targetDisplay.workArea;

    // 优先吸附在拼多多商家工作台右侧；若右侧超出屏幕，则贴合屏幕右边缘（浮于工作台右侧边）
    let nextX = b.x + b.width + 6;
    if (nextX + SIDEBAR_WIDTH > wa.x + wa.width) {
      nextX = wa.x + wa.width - SIDEBAR_WIDTH - 6;
    }
    nextX = Math.max(wa.x, nextX);

    const nextHeight = Math.max(
      SIDEBAR_MIN_HEIGHT,
      Math.min(b.height, wa.height - 12),
    );
    const nextY = Math.max(
      wa.y,
      Math.min(b.y, wa.y + wa.height - nextHeight),
    );

    const sig = `${nextX}:${nextY}:${SIDEBAR_WIDTH}:${nextHeight}`;
    if (sig !== lastDockSignature) {
      lastDockSignature = sig;
      mainWindow.setBounds(
        { x: Math.round(nextX), y: Math.round(nextY), width: SIDEBAR_WIDTH, height: Math.round(nextHeight) },
        false,
      );
    }
  } catch {
    // 忽略窗口轮询偶发失败
  }
}

function startDockWatcher() {
  if (dockTimer) clearInterval(dockTimer);
  dockTimer = setInterval(() => {
    void syncDockToWorkbenchOnce();
  }, 1500);
}

function createWindow() {
  const primary = screen.getPrimaryDisplay().workArea;
  const startSidebar = shellState.mode === 'sidebar';

  mainWindow = new BrowserWindow({
    width: startSidebar ? SIDEBAR_WIDTH : Math.min(WORKBENCH_WIDTH, primary.width - 40),
    height: startSidebar
      ? Math.min(Math.max(SIDEBAR_MIN_HEIGHT, primary.height - 48), primary.height)
      : Math.min(WORKBENCH_HEIGHT, primary.height - 40),
    minWidth: startSidebar ? 360 : 960,
    minHeight: startSidebar ? 560 : 640,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#ECEEF1',
    alwaysOnTop: startSidebar && shellState.pinned,
    skipTaskbar: false,
    title: '拼多多手机壳桌面外挂与上架工作台',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (startSidebar) {
    positionDefaultSidebar();
  } else {
    mainWindow.center();
  }

  const startUrl = DEV_UI_URL || `${BASE_API_URL}/?desktop=1&mode=${shellState.mode}`;
  void mainWindow.loadURL(startUrl);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createAppTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('拼多多手机壳桌面外挂 (Alt+Shift+P 呼出)');
  const rebuildMenu = () => {
    const menu = Menu.buildFromTemplate([
      {
        label: '显示吸附侧边栏',
        click: () => {
          if (!mainWindow) createWindow();
          applyWindowMode('sidebar');
          mainWindow.show();
          mainWindow.focus();
        },
      },
      {
        label: '展开完整大工作台',
        click: () => {
          if (!mainWindow) createWindow();
          applyWindowMode('workbench');
          mainWindow.show();
          mainWindow.focus();
        },
      },
      { type: 'separator' },
      {
        label: shellState.pinned ? '✓ 侧边栏置顶' : '侧边栏置顶',
        click: () => {
          shellState.pinned = !shellState.pinned;
          if (mainWindow && shellState.mode === 'sidebar') {
            mainWindow.setAlwaysOnTop(shellState.pinned, 'floating');
          }
          broadcastState();
          rebuildMenu();
        },
      },
      {
        label: shellState.dockToWorkbench ? '✓ 自动吸附拼多多工作台' : '自动吸附拼多多工作台',
        click: () => {
          shellState.dockToWorkbench = !shellState.dockToWorkbench;
          broadcastState();
          rebuildMenu();
          if (shellState.dockToWorkbench) void syncDockToWorkbenchOnce();
        },
      },
      { type: 'separator' },
      {
        label: '退出外挂程序',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
  };
  rebuildMenu();
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) {
      mainWindow.focus();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function registerIpcHandlers() {
  ipcMain.handle('pdd-desktop:get-state', () => ({ ...shellState }));

  ipcMain.handle('pdd-desktop:set-mode', (_e, mode) => {
    applyWindowMode(mode);
    return { ...shellState };
  });

  ipcMain.handle('pdd-desktop:set-pinned', (_e, pinned) => {
    shellState.pinned = Boolean(pinned);
    if (mainWindow && !mainWindow.isDestroyed() && shellState.mode === 'sidebar') {
      mainWindow.setAlwaysOnTop(shellState.pinned, 'floating');
    }
    broadcastState();
    return { ...shellState };
  });

  ipcMain.handle('pdd-desktop:set-dock', (_e, dock) => {
    shellState.dockToWorkbench = Boolean(dock);
    lastDockSignature = '';
    broadcastState();
    if (shellState.dockToWorkbench) {
      void syncDockToWorkbenchOnce();
    }
    return { ...shellState };
  });

  ipcMain.handle('pdd-desktop:bind-window', (_e, payload) => {
    shellState.boundHwnd = payload?.hwnd ? String(payload.hwnd) : null;
    shellState.boundWindowTitle = payload?.title ? String(payload.title) : null;
    lastDockSignature = '';
    broadcastState();
    if (shellState.dockToWorkbench) {
      void syncDockToWorkbenchOnce();
    }
    return { ...shellState };
  });

  ipcMain.handle('pdd-desktop:window-action', (_e, action) => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'hide') mainWindow.hide();
    else if (action === 'quit') {
      isQuitting = true;
      app.quit();
    }
    return true;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    await ensureBackendServer();
    registerIpcHandlers();
    createWindow();
    createAppTray();
    startDockWatcher();

    globalShortcut.register(GLOBAL_SHORTCUT, () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isVisible() && mainWindow.isFocused()) {
        mainWindow.hide();
      } else {
        mainWindow.show();
        mainWindow.focus();
        if (shellState.mode === 'sidebar' && shellState.dockToWorkbench) {
          void syncDockToWorkbenchOnce();
        }
      }
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    if (dockTimer) clearInterval(dockTimer);
    if (serverProcess && !serverProcess.killed) {
      serverProcess.kill();
    }
  });
}
