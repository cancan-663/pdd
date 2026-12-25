const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pddDesktop', {
  isElectron: true,
  getState: () => ipcRenderer.invoke('pdd-desktop:get-state'),
  setMode: (mode) => ipcRenderer.invoke('pdd-desktop:set-mode', mode),
  setPinned: (pinned) => ipcRenderer.invoke('pdd-desktop:set-pinned', pinned),
  setDockToWorkbench: (dock) => ipcRenderer.invoke('pdd-desktop:set-dock', dock),
  bindWorkbenchWindow: (payload) =>
    ipcRenderer.invoke('pdd-desktop:bind-window', payload),
  windowAction: (action) =>
    ipcRenderer.invoke('pdd-desktop:window-action', action),
  onStateChange: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('pdd-desktop:state', listener);
    return () => ipcRenderer.removeListener('pdd-desktop:state', listener);
  },
});
