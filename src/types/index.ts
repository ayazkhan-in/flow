export interface ScriptItem {
  id: string;
  title: string;
  description: string;
  text: string;
  wpm?: number;
}

export interface PrompterSettings {
  speed: number; // Words per minute (e.g. 185)
  fontSize: number; // in pixels (e.g. 19)
  fontFamily?: 'plus-jakarta' | 'geist' | 'inter' | 'system'; // Teleprompter typeface
  fontWeight?: number; // Base text weight (400, 500, 600, 700)
  textAlign?: 'left' | 'center' | 'right'; // Teleprompter text alignment
  lineHeight: number; // multiplier (e.g. 1.45)
  letterSpacing: number; // in px (e.g. 0)
  opacity: number; // percentage (40 - 100)
  width: number; // in pixels (380 - 800)
  height?: number; // in pixels (120 - 260)
  topOffset: number; // in pixels from screen top (0 - 60)
  displayId: number; // selected display id
  captureExclusion: boolean; // Windows SetWindowDisplayAffinity WDA_EXCLUDEFROMCAPTURE
  highlightActiveLine: boolean; // spotlight current line
  showTimeRemaining: boolean;
  notchGlow: boolean; // subtle glowing border
  theme: 'light' | 'dark' | 'glass'; // Clean luminous light, Obsidian dark, or BubuOS Liquid Glass
  glassFrosting?: number; // 0 - 100 frosting amount for Liquid Glass theme

  // Voice Follow Settings (powered by tinyASR)
  playbackMode: 'manual' | 'voice';
  audioDeviceId: string;
  micEnabled?: boolean; // Controls whether mic hardware is actively capturing
  analyticsEnabled?: boolean; // Opt-in/out for anonymous PostHog telemetry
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

  // Voice Follow State
  isSpeaking: boolean;
  audioLevel: number; // 0.0 - 1.0
  voiceStatus: 'idle' | 'listening' | 'transcribing' | 'paused' | 'error';
  matchingStatus: 'waiting' | 'matched' | 'holding' | 'skipped';
  lastTranscript: string;
  matchedText: string;
  voiceLatencyMs: number;
}

export interface CaptureStatus {
  supported: boolean;
  active: boolean;
  message: string;
  win32Code?: number;
}

export interface VoiceEngineStatus {
  available: boolean;
  running: boolean;
  loading?: boolean;
  modelLoaded: boolean;
  engineName?: string;
  vadReady?: boolean;
  threads?: number;
  error?: string | null;
}

export interface TinyAsrWordEvent {
  text: string;
  start?: number;
  end?: number;
  join?: boolean;
}

export interface VoiceStreamEvent {
  type: 'commit' | 'partial' | 'replace' | 'eou' | 'error';
  sessionId?: number;
  words?: TinyAsrWordEvent[];
  open?: TinyAsrWordEvent[];
  tail?: TinyAsrWordEvent[];
  at?: number;
  p?: number;
  latencyMs?: number;
  error?: string;
}

export type UpdateStatusKind =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'not-available'
  | 'error'
  | 'unsupported';

export interface UpdateState {
  status: UpdateStatusKind;
  version?: string | null;
  percent?: number;
  error?: string | null;
}

export interface OverlayBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OverlayCaptureContext {
  sourceId: string | null;
  displayBounds: OverlayBounds;
  overlayBounds: OverlayBounds;
  scaleFactor: number;
  captureExclusion: boolean;
}

export interface ElectronAPI {
  isElectron: boolean;
  getDisplays: () => Promise<DisplayInfo[]>;
  getCaptureStatus: () => Promise<CaptureStatus>;
  setCaptureExclusion: (enabled: boolean) => Promise<{ success: boolean; message: string }>;
  getOverlayCaptureContext?: () => Promise<OverlayCaptureContext | null>;
  onOverlayBoundsChanged?: (callback: (bounds: OverlayBounds) => void) => () => void;
  getPrompterData: () => Promise<{ script: string; settings: PrompterSettings; isActive?: boolean; hasPersistedSettings?: boolean }>;
  startPrompter: (payload: { script: string; settings: PrompterSettings }) => Promise<void>;
  stopPrompter: () => Promise<void>;
  setOverlayExpanded?: (expanded: boolean) => Promise<{ success: boolean }>;
  setPreviewOverlay?: (enabled: boolean, payload?: { script?: string; settings?: PrompterSettings }) => Promise<{ success: boolean }>;
  updateSettings: (settings: Partial<PrompterSettings>) => Promise<void>;
  syncState: (state: Partial<PrompterState>) => Promise<void>;
  onPrompterInit: (callback: (data: { script: string; settings: PrompterSettings }) => void) => () => void;
  onStateUpdate: (callback: (state: Partial<PrompterState>) => void) => () => void;
  onSettingsUpdate: (callback: (settings: PrompterSettings) => void) => () => void;
  onActionTriggered: (callback: (action: string) => void) => () => void;
  onPrompterActiveChanged?: (callback: (active: boolean) => void) => () => void;
  sendAction: (action: string, payload?: any) => Promise<void>;
  getAppVersion?: () => Promise<string>;
  getUpdateStatus?: () => Promise<UpdateState>;
  checkForUpdates?: () => Promise<UpdateState>;
  installUpdate?: () => Promise<{ success: boolean }>;
  onUpdateStatus?: (callback: (state: UpdateState) => void) => () => void;
  openExternal?: (url: string) => Promise<boolean>;
  minimizeWindow: () => Promise<void>;
  maximizeWindow?: () => Promise<void>;
  closeApp: () => Promise<void>;
  isWindowMaximized?: () => Promise<boolean>;
  onMaximizeChange?: (callback: (isMaximized: boolean) => void) => () => void;

  // Streaming Voice Recognition (tinyASR WASM + built-in Silero VAD)
  getVoiceStatus: () => Promise<VoiceEngineStatus>;
  startVoiceEngine: (scriptText?: string) => Promise<{ success: boolean; error?: string }>;
  stopVoiceEngine: () => Promise<void>;
  resetVoiceStream: (scriptText?: string) => Promise<void>;
  sendAudioChunk: (samples16k: Float32Array) => void;
  onVoiceEvent: (callback: (event: VoiceStreamEvent) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
