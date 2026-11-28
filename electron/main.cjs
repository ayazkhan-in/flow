const { app, BrowserWindow, ipcMain, screen, globalShortcut, session, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const { execFileSync } = require('child_process');
const fs = require('fs');
const { WhisperManager } = require('./whisperManager.cjs');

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
  micEnabled: true, // microphone active by default in voice mode
  audioDeviceId: '',
  voiceSensitivity: 70,
};
let currentScript = '';
let isOverlayActive = false;
let isOverlayDropdownExpanded = false;

const OVERLAY_CARD_HEIGHT = 152;
const OVERLAY_SHADOW_PAD_X = 16;
const OVERLAY_SHADOW_PAD_BOTTOM = 18;

const distIndexPath = path.join(__dirname, '..', 'dist', 'index.html');
const useDist = fs.existsSync(distIndexPath) && !process.env.VITE_DEV_SERVER_URL;
const devServerUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
const appIconPath = fs.existsSync(path.join(__dirname, '..', 'public', 'flow-app-logo.png'))
  ? path.join(__dirname, '..', 'public', 'flow-app-logo.png')
  : path.join(__dirname, '..', 'dist', 'flow-app-logo.png');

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

  // First apply Electron's built-in content protection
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

    console.log(`[Native] SetWindowDisplayAffinity(HWND=${ptr}, Affinity=${affinity}) -> ${ok}, Verified=${verifiedAffinity}`);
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
  console.log('[Window] Creating mainWindow...');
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
    },
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window-maximize-changed', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window-maximize-changed', false);
  });

  mainWindow.webContents.on('did-finish-load', () => {
    console.log('[Window] mainWindow loaded web content successfully!');
    // Pre-warm hidden overlay window so teleprompter opens with zero delay
    if (!overlayWindow || overlayWindow.isDestroyed()) {
      createOverlayWindow();
    }
  });

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error('[Window] mainWindow failed to load:', code, desc, url);
  });

  if (useDist) {
    console.log('[Window] Loading from file:', distIndexPath);
    mainWindow.loadFile(distIndexPath, {
      query: { view: 'editor' },
    });
  } else {
    console.log('[Window] Loading from dev server:', devServerUrl);
    mainWindow.loadURL(`${devServerUrl}?view=editor`);
  }

  mainWindow.show();
  mainWindow.focus();

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    destroyPrompterTray();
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
    },
  });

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
    // Global pause/resume toggle: Alt+Space
    globalShortcut.register('Alt+Space', () => {
      if (overlayWindow && !overlayWindow.isDestroyed() && isOverlayActive) {
        overlayWindow.webContents.send('prompter-action', 'toggle-play');
      }
    });

    // Global speed increase: Alt+Up
    globalShortcut.register('Alt+Up', () => {
      if (overlayWindow && !overlayWindow.isDestroyed() && isOverlayActive) {
        overlayWindow.webContents.send('prompter-action', 'speed-up');
      }
    });

    // Global speed decrease: Alt+Down
    globalShortcut.register('Alt+Down', () => {
      if (overlayWindow && !overlayWindow.isDestroyed() && isOverlayActive) {
        overlayWindow.webContents.send('prompter-action', 'speed-down');
      }
    });

    // Global restart: Alt+R
    globalShortcut.register('Alt+R', () => {
      if (overlayWindow && !overlayWindow.isDestroyed() && isOverlayActive) {
        overlayWindow.webContents.send('prompter-action', 'restart');
      }
    });

    // Global stop / return to editor: Alt+Escape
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

app.whenReady().then(() => {
  // Grant microphone access without blocking permission prompts
  if (session && session.defaultSession) {
    session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
      if (permission === 'media') return true;
      return true;
    });
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      if (permission === 'media') return callback(true);
      return callback(true);
    });
  }

  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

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
  currentSettings.captureExclusion = enabled;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return applyCaptureExclusion(overlayWindow, enabled);
  }
  return { success: true, message: `Capture exclusion set to ${enabled}` };
});

ipcMain.handle('get-prompter-data', () => {
  return {
    script: currentScript,
    settings: currentSettings,
    isActive: isOverlayActive,
  };
});

ipcMain.handle('start-prompter', (_event, payload) => {
  currentScript = payload.script;
  if (payload.settings) {
    currentSettings = { ...currentSettings, ...payload.settings };
  }
  isOverlayActive = true;

  if (!overlayWindow || overlayWindow.isDestroyed()) {
    createOverlayWindow();
  }

  // Position overlay on selected display
  const { x, y, width, height } = getOverlayBounds();
  overlayWindow.setResizable(true);
  overlayWindow.setBounds({ x, y, width, height });
  overlayWindow.setResizable(false);
  overlayWindow.setAlwaysOnTop(true, 'screen-saver', 1);

  // Apply privacy capture exclusion
  if (currentSettings.captureExclusion !== false) {
    applyCaptureExclusion(overlayWindow, true);
  }

  // Show overlay first, then trigger init so the entrance animation plays on-screen from frame 0
  overlayWindow.show();
  overlayWindow.focus();

  overlayWindow.webContents.send('prompter-init', {
    script: currentScript,
    settings: currentSettings,
  });
  overlayWindow.webContents.send('prompter-active-changed', true);

  registerGlobalHotkeys();
  createPrompterTray();

  // Hide main window after overlay is visible so there's zero blank gap
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('prompter-active-changed', true);
    mainWindow.hide();
  }

  return { success: true };
});

ipcMain.handle('set-preview-overlay', (_event, payload) => {
  const enabled = Boolean(payload?.enabled);
  if (payload?.script !== undefined) currentScript = payload.script;
  if (payload?.settings) currentSettings = { ...currentSettings, ...payload.settings };

  if (!enabled) {
    isOverlayActive = false;
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('prompter-action', 'stop');
      overlayWindow.webContents.send('prompter-active-changed', false);
      overlayWindow.hide();
    }
    return { success: true };
  }

  isOverlayActive = true;
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    createOverlayWindow();
  }

  const { x, y, width, height } = getOverlayBounds();
  overlayWindow.setResizable(true);
  overlayWindow.setBounds({ x, y, width, height });
  overlayWindow.setResizable(false);
  overlayWindow.setAlwaysOnTop(true, 'screen-saver', 1);

  if (currentSettings.captureExclusion !== false) {
    applyCaptureExclusion(overlayWindow, true);
  }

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
  currentSettings = { ...currentSettings, ...newSettings };

  // If overlay is active, adjust its bounds or properties
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    const { x, y, width, height } = getOverlayBounds();
    overlayWindow.setResizable(true);
    overlayWindow.setBounds({ x, y, width, height });
    overlayWindow.setResizable(false);
    overlayWindow.webContents.send('prompter-settings-update', currentSettings);

    if (newSettings.captureExclusion !== undefined) {
      applyCaptureExclusion(overlayWindow, newSettings.captureExclusion);
    }
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    if (newSettings.theme) {
      mainWindow.setBackgroundColor(newSettings.theme === 'dark' ? '#09090b' : '#f5f6f8');
    }
    mainWindow.webContents.send('prompter-settings-update', currentSettings);
  }

  return { success: true };
});

ipcMain.handle('sync-state', (_event, state) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('prompter-state-update', state);
  }
  return { success: true };
});

ipcMain.handle('send-action', (_event, { action, payload }) => {
  if (action === 'stop' || action === 'close-overlay') {
    stopPrompterSession();
  } else if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('prompter-action', action, payload);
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

ipcMain.handle('whisper-stop', () => {
  whisperManager.stop();
  return { success: true };
});

ipcMain.handle('whisper-transcribe', async (_event, wavBuffer, prompt) => {
  return await whisperManager.transcribe(wavBuffer, prompt);
});
