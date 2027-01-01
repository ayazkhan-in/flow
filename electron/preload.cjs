const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,

  // Displays
  getDisplays: () => ipcRenderer.invoke('get-displays'),

  // Screen Capture Privacy (WDA_EXCLUDEFROMCAPTURE)
  getCaptureStatus: () => ipcRenderer.invoke('get-capture-status'),
  setCaptureExclusion: (enabled) => ipcRenderer.invoke('set-capture-exclusion', enabled),
  getOverlayCaptureContext: () => ipcRenderer.invoke('get-overlay-capture-context'),
  onOverlayBoundsChanged: (callback) => {
    const subscription = (_event, bounds) => callback(bounds);
    ipcRenderer.on('overlay-bounds-changed', subscription);
    return () => ipcRenderer.removeListener('overlay-bounds-changed', subscription);
  },

  // Prompter control
  getPrompterData: () => ipcRenderer.invoke('get-prompter-data'),
  startPrompter: (payload) => ipcRenderer.invoke('start-prompter', payload),
  stopPrompter: () => ipcRenderer.invoke('stop-prompter'),
  setOverlayExpanded: (expanded) => ipcRenderer.invoke('set-overlay-expanded', expanded),
  setPreviewOverlay: (enabled, payload = {}) => ipcRenderer.invoke('set-preview-overlay', { enabled, ...payload }),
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
  onPrompterActiveChanged: (callback) => {
    const subscription = (_event, active) => callback(active);
    ipcRenderer.on('prompter-active-changed', subscription);
    return () => ipcRenderer.removeListener('prompter-active-changed', subscription);
  },

  sendAction: (action, payload) => ipcRenderer.invoke('send-action', { action, payload }),

  // Window Management & App Metadata
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  getUpdateStatus: () => ipcRenderer.invoke('get-update-status'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdateStatus: (callback) => {
    const sub = (_event, state) => callback(state);
    ipcRenderer.on('update-status', sub);
    return () => ipcRenderer.removeListener('update-status', sub);
  },
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  maximizeWindow: () => ipcRenderer.invoke('maximize-window'),
  closeApp: () => ipcRenderer.invoke('close-app'),
  isWindowMaximized: () => ipcRenderer.invoke('is-window-maximized'),
  onMaximizeChange: (callback) => {
    const sub = (_e, val) => callback(val);
    ipcRenderer.on('window-maximize-changed', sub);
    return () => ipcRenderer.removeListener('window-maximize-changed', sub);
  },

  // Streaming Voice Follow Engine (tinyASR WASM + built-in Silero VAD)
  getVoiceStatus: () => ipcRenderer.invoke('voice-get-status'),
  startVoiceEngine: (scriptText) => ipcRenderer.invoke('voice-start', scriptText),
  stopVoiceEngine: () => ipcRenderer.invoke('voice-stop'),
  resetVoiceStream: (scriptText) => ipcRenderer.invoke('voice-reset-stream', scriptText),
  sendAudioChunk: (samples16k) => ipcRenderer.send('voice-audio-chunk', samples16k),
  onVoiceEvent: (callback) => {
    const sub = (_event, payload) => callback(payload);
    ipcRenderer.on('voice-event', sub);
    return () => ipcRenderer.removeListener('voice-event', sub);
  },
});
