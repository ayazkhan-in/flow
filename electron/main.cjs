const { app, BrowserWindow, ipcMain, screen, globalShortcut, session, Tray, Menu, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { WhisperManager } = require('./whisperManager.cjs');

// Ensure only a single instance of Flow runs at once (prevents port & hotkey conflicts)
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

const whisperManager = new WhisperManager();

let mainWindow = null;
let overlayWindow = null;
let tray = null;
let currentSettings = {
  speed: 185,
  fontSize: 19,
  fontFamily: 'plus-jakarta',
  fontWeight: 600,
  textAlign: 'left',
  lineHeight: 1.45,
  letterSpacing: 0,
  opacity: 96,
  width: 560,
  height: 152,
  topOffset: 0,
  displayId: -1,
  captureExclusion: true,
  highlightActiveLine: true,
  showTimeRemaining: true,
  notchGlow: false,
  theme: 'light',
  playbackMode: 'voice', // 'manual' | 'voice'
  micEnabled: true,
  audioDeviceId: '',
  voiceSensitivity: 70,
  updateSpeed: 300,
  autoSkipAhead: true,
  pauseOnSilence: true,
  leadWords: 3,
  whisperModel: 'tiny',
  analyticsEnabled: true,
};
let currentScript = '';
let isOverlayActive = false;
let isOverlayDropdownExpanded = false;

const OVERLAY_CARD_HEIGHT = 152;
const OVERLAY_SHADOW_PAD_X = 16;
const OVERLAY_SHADOW_PAD_BOTTOM = 18;
const MAX_SCRIPT_CHARS = 500_000;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const ALLOWED_ACTIONS = new Set(['stop', 'close-overlay', 'toggle-play', 'restart', 'speed-up', 'speed-down']);

const distIndexPath = path.join(__dirname, '..', 'dist', 'index.html');
const useDist = app.isPackaged || (fs.existsSync(distIndexPath) && !process.env.VITE_DEV_SERVER_URL);
const devServerUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
const distFileUrlPrefix = pathToFileURL(distIndexPath).href;

const appIconCandidates = [
  path.join(__dirname, '..', 'dist', 'flow-app-logo.png'),
  path.join(__dirname, '..', 'public', 'flow-app-logo.png'),
  process.resourcesPath ? path.join(process.resourcesPath, 'flow-app-logo.png') : '',
].filter(Boolean);
const appIconPath = appIconCandidates.find((p) => fs.existsSync(p)) || appIconCandidates[0];

function isAppOriginUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  if (useDist) {
    return rawUrl.startsWith(distFileUrlPrefix);
  }
  try {
    const target = new URL(rawUrl);
    const devOrigin = new URL(devServerUrl);
    return target.origin === devOrigin.origin;
  } catch {
    return false;
  }
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }
  const clean = {};

  if (input.speed !== undefined) clean.speed = clampNum(input.speed, 60, 280, currentSettings.speed);
  if (input.fontSize !== undefined) clean.fontSize = clampNum(input.fontSize, 12, 36, currentSettings.fontSize);
  if (['plus-jakarta', 'geist', 'inter', 'system'].includes(input.fontFamily)) {
    clean.fontFamily = input.fontFamily;
  }
  if (input.fontWeight !== undefined) clean.fontWeight = clampNum(input.fontWeight, 400, 700, currentSettings.fontWeight);
  if (['left', 'center', 'right'].includes(input.textAlign)) {
    clean.textAlign = input.textAlign;
  }
  if (input.lineHeight !== undefined) clean.lineHeight = clampNum(input.lineHeight, 1.1, 2.2, currentSettings.lineHeight);
  if (input.letterSpacing !== undefined) clean.letterSpacing = clampNum(input.letterSpacing, -2, 6, currentSettings.letterSpacing);
  if (input.opacity !== undefined) clean.opacity = clampNum(input.opacity, 25, 100, currentSettings.opacity);
  if (input.width !== undefined) clean.width = clampNum(input.width, 380, 900, currentSettings.width);
  if (input.height !== undefined) clean.height = clampNum(input.height, 115, 280, currentSettings.height);
  if (input.topOffset !== undefined) clean.topOffset = clampNum(input.topOffset, 0, 80, currentSettings.topOffset);
  if (input.displayId !== undefined && Number.isFinite(Number(input.displayId))) {
    clean.displayId = Number(input.displayId);
  }
  if (typeof input.captureExclusion === 'boolean') clean.captureExclusion = input.captureExclusion;
  if (typeof input.highlightActiveLine === 'boolean') clean.highlightActiveLine = input.highlightActiveLine;
  if (typeof input.showTimeRemaining === 'boolean') clean.showTimeRemaining = input.showTimeRemaining;
  if (typeof input.notchGlow === 'boolean') clean.notchGlow = input.notchGlow;
  if (input.theme === 'light' || input.theme === 'dark') clean.theme = input.theme;
  if (input.playbackMode === 'manual' || input.playbackMode === 'voice') clean.playbackMode = input.playbackMode;
  if (typeof input.micEnabled === 'boolean') clean.micEnabled = input.micEnabled;
  if (typeof input.audioDeviceId === 'string') clean.audioDeviceId = input.audioDeviceId.slice(0, 256);
  if (input.voiceSensitivity !== undefined) {
    clean.voiceSensitivity = clampNum(input.voiceSensitivity, 1, 100, currentSettings.voiceSensitivity);
  }
  if (input.updateSpeed !== undefined) {
    clean.updateSpeed = clampNum(input.updateSpeed, 100, 1500, currentSettings.updateSpeed);
  }
  if (typeof input.autoSkipAhead === 'boolean') clean.autoSkipAhead = input.autoSkipAhead;
  if (typeof input.pauseOnSilence === 'boolean') clean.pauseOnSilence = input.pauseOnSilence;
  if (input.leadWords !== undefined) clean.leadWords = clampNum(input.leadWords, 0, 10, currentSettings.leadWords);
  if (input.whisperModel === 'tiny' || input.whisperModel === 'base') clean.whisperModel = input.whisperModel;
  if (typeof input.analyticsEnabled === 'boolean') clean.analyticsEnabled = input.analyticsEnabled;

  return clean;
}

function hardenWebContents(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAppOriginUrl(targetUrl)) {
      event.preventDefault();
      console.warn('[Security] Blocked unexpected navigation to:', targetUrl);
    }
  });
}

let win32AffinityFunc = null;
let win32GetAffinityFunc = null;

try {
  if (process.platform === 'win32') {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    win32AffinityFunc = user32.func('bool __stdcall SetWindowDisplayAffinity(void *hWnd, uint32_t dwAffinity)');
    win32GetAffinityFunc = user32.func('bool __stdcall GetWindowDisplayAffinity(void *hWnd, _Out_ uint32_t *pdwAffinity)');
    console.log('[Native] Win32 SetWindowDisplayAffinity loaded successfully via Koffi');
  }
} catch (e) {
  console.warn('[Native] Could not load Win32 user32 SetWindowDisplayAffinity:', e);
}

function applyCaptureExclusion(win, enable = true) {
  if (!win || win.isDestroyed()) {
    return { supported: false, active: false, message: 'Window not available' };
  }

  try {
    win.setContentProtection(enable);
  } catch (e) {
    console.warn('setContentProtection error:', e.message);
  }

  if (process.platform !== 'win32' || !win32AffinityFunc) {
    return {
      supported: process.platform === 'win32',
      active: enable,
      message: 'Capture exclusion set via Electron setContentProtection',
    };
  }

  try {
    const handle = win.getNativeWindowHandle();
    const koffi = require('koffi');
    const ptr = koffi.decode(handle, 'void *');
    // 0x00000011 is WDA_EXCLUDEFROMCAPTURE (17), 0 is WDA_NONE
    const affinity = enable ? 0x00000011 : 0x00000000;
    const ok = win32AffinityFunc(ptr, affinity);

    let verifiedAffinity = affinity;
    if (win32GetAffinityFunc) {
      const out = [0];
      win32GetAffinityFunc(ptr, out);
      verifiedAffinity = out[0];
    }

    return {
      supported: true,
      active: ok && (verifiedAffinity === 17 || (verifiedAffinity === 0 && !enable)),
      message: ok
        ? `WDA_EXCLUDEFROMCAPTURE Active (Affinity: ${verifiedAffinity})`
        : 'SetWindowDisplayAffinity call returned false',
    };
  } catch (err) {
    console.error('[Native Error] SetWindowDisplayAffinity:', err);
    return {
      supported: true,
      active: false,
      message: `Error: ${err.message}`,
    };
  }
}

function getSelectedDisplay(displayId) {
  const allDisplays = screen.getAllDisplays();
  if (displayId && displayId !== -1) {
    const found = allDisplays.find((d) => d.id === displayId);
    if (found) return found;
  }
  return screen.getPrimaryDisplay();
}

function getOverlayBounds() {
  const display = getSelectedDisplay(currentSettings.displayId);
  const cardWidth = Math.min(Math.max(currentSettings.width || 560, 380), display.bounds.width);
  const cardHeight = Math.min(Math.max(currentSettings.height || OVERLAY_CARD_HEIGHT, 115), 280);
  const width = Math.min(cardWidth + OVERLAY_SHADOW_PAD_X * 2, display.bounds.width);
  const baseHeight = cardHeight + OVERLAY_SHADOW_PAD_BOTTOM;
  const height = isOverlayDropdownExpanded ? Math.max(baseHeight, 360) : baseHeight;
  const x = Math.round(display.bounds.x + (display.bounds.width - width) / 2);
  const y = Math.round(display.bounds.y);
  return { x, y, width, height };
}

function createPrompterTray() {
  if (tray && !tray.isDestroyed()) return;
  try {
    const iconImg = nativeImage.createFromPath(appIconPath).resize({ width: 16, height: 16 });
    tray = new Tray(iconImg);
    tray.setToolTip('Flow — Teleprompter Active');

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Play / Pause (Alt+Space)',
        click: () => {
          if (overlayWindow && !overlayWindow.isDestroyed() && isOverlayActive) {
            overlayWindow.webContents.send('prompter-action', 'toggle-play');
          }
        },
      },
      {
        label: 'Restart Script (Alt+R)',
        click: () => {
          if (overlayWindow && !overlayWindow.isDestroyed() && isOverlayActive) {
            overlayWindow.webContents.send('prompter-action', 'restart');
          }
        },
      },
      {
        label: 'Return to Editor (Alt+Esc)',
        click: () => stopPrompterSession(),
      },
      { type: 'separator' },
      {
        label: 'Quit Flow',
        click: () => {
          whisperManager.stop();
          app.quit();
        },
      },
    ]);

    tray.setContextMenu(contextMenu);
    tray.on('click', () => {
      stopPrompterSession();
    });
  } catch (err) {
    console.warn('[Tray] Failed to create tray icon:', err);
  }
}

function destroyPrompterTray() {
  if (tray && !tray.isDestroyed()) {
    try {
      tray.destroy();
    } catch {}
  }
  tray = null;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 980,
    minHeight: 660,
    title: 'Flow',
    icon: appIconPath,
    backgroundColor: '#f5f6f8',
    frame: false,
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  hardenWebContents(mainWindow);

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window-maximize-changed', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window-maximize-changed', false);
  });

  mainWindow.webContents.on('did-finish-load', () => {
    // Pre-warm hidden overlay window so teleprompter opens with zero delay
    if (!overlayWindow || overlayWindow.isDestroyed()) {
      createOverlayWindow();
    }
  });

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error('[Window] mainWindow failed to load:', code, desc, url);
  });

  if (useDist) {
    mainWindow.loadFile(distIndexPath, {
      query: { view: 'editor' },
    });
  } else {
    mainWindow.loadURL(`${devServerUrl}?view=editor`);
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    destroyPrompterTray();
    whisperManager.stop();
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.close();
    }
  });
}

function createOverlayWindow() {
  const { x, y, width, height } = getOverlayBounds();

  overlayWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    title: 'Flow Overlay',
    icon: appIconPath,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    thickFrame: false,
    show: false,
    backgroundColor: '#00000000',
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  hardenWebContents(overlayWindow);
  overlayWindow.setAlwaysOnTop(true, 'screen-saver', 1);

  if (useDist) {
    overlayWindow.loadFile(distIndexPath, {
      query: { view: 'overlay' },
    });
  } else {
    overlayWindow.loadURL(`${devServerUrl}?view=overlay`);
  }

  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });
}

function registerGlobalHotkeys() {
  unregisterGlobalHotkeys();
  try {
    globalShortcut.register('Alt+Space', () => {
      if (overlayWindow && !overlayWindow.isDestroyed() && isOverlayActive) {
        overlayWindow.webContents.send('prompter-action', 'toggle-play');
      }
    });

    globalShortcut.register('Alt+Up', () => {
      if (overlayWindow && !overlayWindow.isDestroyed() && isOverlayActive) {
        overlayWindow.webContents.send('prompter-action', 'speed-up');
      }
    });

    globalShortcut.register('Alt+Down', () => {
      if (overlayWindow && !overlayWindow.isDestroyed() && isOverlayActive) {
        overlayWindow.webContents.send('prompter-action', 'speed-down');
      }
    });

    globalShortcut.register('Alt+R', () => {
      if (overlayWindow && !overlayWindow.isDestroyed() && isOverlayActive) {
        overlayWindow.webContents.send('prompter-action', 'restart');
      }
    });

    globalShortcut.register('Alt+Escape', () => {
      stopPrompterSession();
    });
  } catch (err) {
    console.warn('Failed to register global shortcuts:', err);
  }
}

function unregisterGlobalHotkeys() {
  globalShortcut.unregister('Alt+Space');
  globalShortcut.unregister('Alt+Up');
  globalShortcut.unregister('Alt+Down');
  globalShortcut.unregister('Alt+R');
  globalShortcut.unregister('Alt+Escape');
}

function stopPrompterSession() {
  isOverlayActive = false;
  isOverlayDropdownExpanded = false;
  unregisterGlobalHotkeys();
  destroyPrompterTray();

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('prompter-action', 'stop');
    overlayWindow.webContents.send('prompter-active-changed', false);
    overlayWindow.hide();
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('prompter-active-changed', false);
    mainWindow.webContents.send('prompter-state-update', { isPlaying: false });
  }
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    // Restrict permissions strictly to microphone ('media') for our app origin only
    if (session && session.defaultSession) {
      session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
        if (!isAppOriginUrl(webContents?.getURL())) return false;
        return permission === 'media';
      });
      session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
        if (!isAppOriginUrl(webContents?.getURL())) return callback(false);
        return callback(permission === 'media');
      });
    }

    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });
}

app.on('will-quit', () => {
  unregisterGlobalHotkeys();
  destroyPrompterTray();
  whisperManager.stop();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Handlers
ipcMain.handle('get-app-version', () => app.getVersion());

ipcMain.handle('open-external', async (_event, targetUrl) => {
  if (typeof targetUrl !== 'string') return false;
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'https:') return false;
    await shell.openExternal(parsed.toString());
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('get-displays', () => {
  const displays = screen.getAllDisplays();
  const primaryId = screen.getPrimaryDisplay().id;
  return displays.map((d, index) => ({
    id: d.id,
    label: `Display ${index + 1}${d.id === primaryId ? ' (Primary)' : ''} - ${d.size.width}x${d.size.height}`,
    bounds: d.bounds,
    isPrimary: d.id === primaryId,
    scaleFactor: d.scaleFactor,
  }));
});

ipcMain.handle('get-capture-status', () => {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return applyCaptureExclusion(overlayWindow, currentSettings.captureExclusion !== false);
  }
  return {
    supported: process.platform === 'win32' && win32AffinityFunc !== null,
    active: currentSettings.captureExclusion !== false,
    message: win32AffinityFunc
      ? 'Windows WDA_EXCLUDEFROMCAPTURE (0x11) Active & Ready'
      : 'Windows Capture Exclusion Ready',
  };
});

ipcMain.handle('set-capture-exclusion', (_event, enabled) => {
  const flag = Boolean(enabled);
  currentSettings.captureExclusion = flag;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return applyCaptureExclusion(overlayWindow, flag);
  }
  return { success: true, message: `Capture exclusion set to ${flag}` };
});

ipcMain.handle('get-prompter-data', () => {
  return {
    script: currentScript,
    settings: currentSettings,
    isActive: isOverlayActive,
  };
});

ipcMain.handle('start-prompter', (_event, payload) => {
  if (payload && typeof payload.script === 'string') {
    currentScript = payload.script.slice(0, MAX_SCRIPT_CHARS);
  } else {
    currentScript = '';
  }
  if (payload && payload.settings) {
    currentSettings = { ...currentSettings, ...sanitizeSettings(payload.settings) };
  }
  isOverlayActive = true;
  isOverlayDropdownExpanded = false;

  if (!overlayWindow || overlayWindow.isDestroyed()) {
    createOverlayWindow();
  }

  const { x, y, width, height } = getOverlayBounds();
  overlayWindow.setResizable(true);
  overlayWindow.setBounds({ x, y, width, height });
  overlayWindow.setResizable(false);
  overlayWindow.setAlwaysOnTop(true, 'screen-saver', 1);

  applyCaptureExclusion(overlayWindow, currentSettings.captureExclusion !== false);

  overlayWindow.show();
  overlayWindow.focus();

  overlayWindow.webContents.send('prompter-init', {
    script: currentScript,
    settings: currentSettings,
  });
  overlayWindow.webContents.send('prompter-active-changed', true);

  registerGlobalHotkeys();
  createPrompterTray();

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('prompter-active-changed', true);
    mainWindow.hide();
  }

  return { success: true };
});

ipcMain.handle('set-preview-overlay', (_event, payload) => {
  const enabled = Boolean(payload?.enabled);
  if (typeof payload?.script === 'string') {
    currentScript = payload.script.slice(0, MAX_SCRIPT_CHARS);
  }
  if (payload?.settings) {
    currentSettings = { ...currentSettings, ...sanitizeSettings(payload.settings) };
  }

  if (!enabled) {
    isOverlayActive = false;
    isOverlayDropdownExpanded = false;
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('prompter-action', 'stop');
      overlayWindow.webContents.send('prompter-active-changed', false);
      overlayWindow.hide();
    }
    return { success: true };
  }

  isOverlayActive = true;
  isOverlayDropdownExpanded = false;
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    createOverlayWindow();
  }

  const { x, y, width, height } = getOverlayBounds();
  overlayWindow.setResizable(true);
  overlayWindow.setBounds({ x, y, width, height });
  overlayWindow.setResizable(false);
  overlayWindow.setAlwaysOnTop(true, 'screen-saver', 1);

  applyCaptureExclusion(overlayWindow, currentSettings.captureExclusion !== false);

  overlayWindow.showInactive();
  overlayWindow.webContents.send('prompter-init', {
    script: currentScript,
    settings: currentSettings,
  });
  overlayWindow.webContents.send('prompter-active-changed', true);

  return { success: true };
});

ipcMain.handle('stop-prompter', () => {
  stopPrompterSession();
  return { success: true };
});

ipcMain.handle('set-overlay-expanded', (_event, expanded) => {
  isOverlayDropdownExpanded = Boolean(expanded);
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    const { x, y, width, height } = getOverlayBounds();
    overlayWindow.setResizable(true);
    overlayWindow.setBounds({ x, y, width, height });
    overlayWindow.setResizable(false);
  }
  return { success: true };
});

ipcMain.handle('update-settings', (_event, newSettings) => {
  const sanitized = sanitizeSettings(newSettings);
  if (Object.keys(sanitized).length === 0) {
    return { success: true };
  }

  currentSettings = { ...currentSettings, ...sanitized };

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    const { x, y, width, height } = getOverlayBounds();
    overlayWindow.setResizable(true);
    overlayWindow.setBounds({ x, y, width, height });
    overlayWindow.setResizable(false);
    overlayWindow.webContents.send('prompter-settings-update', currentSettings);

    if (sanitized.captureExclusion !== undefined) {
      applyCaptureExclusion(overlayWindow, sanitized.captureExclusion);
    }
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    if (sanitized.theme) {
      mainWindow.setBackgroundColor(sanitized.theme === 'dark' ? '#09090b' : '#f5f6f8');
    }
    mainWindow.webContents.send('prompter-settings-update', currentSettings);
  }

  return { success: true };
});

ipcMain.handle('sync-state', (_event, state) => {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return { success: false };
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('prompter-state-update', state);
  }
  return { success: true };
});

ipcMain.handle('send-action', (_event, payload) => {
  const action = payload?.action;
  if (typeof action !== 'string' || !ALLOWED_ACTIONS.has(action)) {
    return { success: false };
  }
  if (action === 'stop' || action === 'close-overlay') {
    stopPrompterSession();
  } else if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('prompter-action', action, payload?.payload);
  }
  return { success: true };
});

ipcMain.handle('is-window-maximized', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow.isMaximized();
  }
  return false;
});

ipcMain.handle('minimize-window', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.minimize();
  }
});

ipcMain.handle('maximize-window', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.handle('close-app', () => {
  whisperManager.stop();
  app.quit();
});

// Whisper Speech Recognition Handlers
ipcMain.handle('whisper-get-status', () => {
  return whisperManager.getStatus();
});

ipcMain.handle('whisper-start', async () => {
  return await whisperManager.start();
});

ipcMain.handle('whisper-stop', async () => {
  await whisperManager.stop();
  return { success: true };
});

ipcMain.handle('whisper-transcribe', async (_event, wavBuffer, prompt) => {
  if (!wavBuffer || typeof wavBuffer.byteLength !== 'number') {
    return { success: false, error: 'Invalid audio payload', text: '', latencyMs: 0 };
  }
  if (wavBuffer.byteLength <= 44 || wavBuffer.byteLength > MAX_AUDIO_BYTES) {
    return { success: false, error: 'Audio payload out of bounds', text: '', latencyMs: 0 };
  }
  const safePrompt = typeof prompt === 'string' ? prompt.slice(0, 512) : '';
  return await whisperManager.transcribe(wavBuffer, safePrompt);
});
