const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,

  // Displays
  getDisplays: () => ipcRenderer.invoke('get-displays'),

  // Screen Capture Privacy (WDA_EXCLUDEFROMCAPTURE)
  getCaptureStatus: () => ipcRenderer.invoke('get-capture-status'),
  setCaptureExclusion: (enabled) => ipcRenderer.invoke('set-capture-exclusion', enabled),

  // Prompter control
  getPrompterData: () => ipcRenderer.invoke('get-prompter-data'),
  startPrompter: (payload) => ipcRenderer.invoke('start-prompter', payload),
  stopPrompter: () => ipcRenderer.invoke('stop-prompter'),
  updateSettings: (settings) => ipcRenderer.invoke('update-settings', settings),
  syncState: (state) => ipcRenderer.invoke('sync-state', state),

  // Listeners
  onPrompterInit: (callback) => {
    const subscription = (_event, data) => callback(data);
    ipcRenderer.on('prompter-init', subscription);
    return () => ipcRenderer.removeListener('prompter-init', subscription);
  },
  onStateUpdate: (callback) => {
    const subscription = (_event, state) => callback(state);
    ipcRenderer.on('prompter-state-update', subscription);
    return () => ipcRenderer.removeListener('prompter-state-update', subscription);
  },
  onSettingsUpdate: (callback) => {
    const subscription = (_event, settings) => callback(settings);
    ipcRenderer.on('prompter-settings-update', subscription);
    return () => ipcRenderer.removeListener('prompter-settings-update', subscription);
  },
  onActionTriggered: (callback) => {
    const subscription = (_event, action) => callback(action);
    ipcRenderer.on('prompter-action', subscription);
    return () => ipcRenderer.removeListener('prompter-action', subscription);
  },

  sendAction: (action, payload) => ipcRenderer.invoke('send-action', { action, payload }),

  // Window Management
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  closeApp: () => ipcRenderer.invoke('close-app'),
});
