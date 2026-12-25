/// <reference types="vite/client" />
import type { DesktopShellState } from '@shared/types';

export interface PddDesktopBridge {
  isElectron: true;
  getState: () => Promise<DesktopShellState>;
  setMode: (mode: 'sidebar' | 'workbench') => Promise<DesktopShellState>;
  setPinned: (pinned: boolean) => Promise<DesktopShellState>;
  setDockToWorkbench: (dock: boolean) => Promise<DesktopShellState>;
  bindWorkbenchWindow: (payload: {
    hwnd: string | null;
    title: string | null;
  }) => Promise<DesktopShellState>;
  windowAction: (
    action: 'minimize' | 'maximize' | 'hide' | 'quit',
  ) => Promise<boolean>;
  onStateChange: (callback: (state: DesktopShellState) => void) => () => void;
}

declare global {
  interface Window {
    pddDesktop?: PddDesktopBridge;
  }
}
