export interface PrompterSettings {
  speed: number; // Words per minute (e.g. 140) or pixels/sec equivalent
  fontSize: number; // in pixels (e.g. 20)
  lineHeight: number; // multiplier (e.g. 1.5)
  letterSpacing: number; // in px (e.g. 0)
  opacity: number; // percentage (40 - 100)
  width: number; // in pixels (380 - 800)
  topOffset: number; // in pixels from screen top (0 - 60)
  displayId: number; // selected display id
  captureExclusion: boolean; // Windows SetWindowDisplayAffinity WDA_EXCLUDEFROMCAPTURE
  highlightActiveLine: boolean; // spotlight current line
  showTimeRemaining: boolean;
  notchGlow: boolean; // subtle glowing border
  theme: 'light' | 'dark'; // Clean luminous light or Obsidian dark
}

export interface DisplayInfo {
  id: number;
  label: string;
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  isPrimary: boolean;
  scaleFactor: number;
}

export interface PrompterState {
  isPlaying: boolean;
  progress: number; // 0.0 - 1.0
  currentLineIndex: number;
  totalLines: number;
  elapsedSeconds: number;
  totalEstimatedSeconds: number;
}

export interface CaptureStatus {
  supported: boolean;
  active: boolean;
  message: string;
  win32Code?: number;
}

export interface ElectronAPI {
  isElectron: boolean;
  getDisplays: () => Promise<DisplayInfo[]>;
  getCaptureStatus: () => Promise<CaptureStatus>;
  setCaptureExclusion: (enabled: boolean) => Promise<{ success: boolean; message: string }>;
  getPrompterData: () => Promise<{ script: string; settings: PrompterSettings }>;
  startPrompter: (payload: { script: string; settings: PrompterSettings }) => Promise<void>;
  stopPrompter: () => Promise<void>;
  updateSettings: (settings: Partial<PrompterSettings>) => Promise<void>;
  syncState: (state: Partial<PrompterState>) => Promise<void>;
  onPrompterInit: (callback: (data: { script: string; settings: PrompterSettings }) => void) => () => void;
  onStateUpdate: (callback: (state: Partial<PrompterState>) => void) => () => void;
  onSettingsUpdate: (callback: (settings: PrompterSettings) => void) => () => void;
  onActionTriggered: (callback: (action: string) => void) => () => void;
  sendAction: (action: string, payload?: any) => Promise<void>;
  minimizeWindow: () => Promise<void>;
  closeApp: () => Promise<void>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
