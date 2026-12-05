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
  theme: 'light' | 'dark'; // Clean luminous light or Obsidian dark

  // Voice Follow Settings
  playbackMode: 'manual' | 'voice';
  audioDeviceId: string;
  micEnabled?: boolean; // Controls whether mic hardware is actively capturing
  voiceSensitivity: number; // 1 - 100
  updateSpeed?: number; // Sweep responsiveness in ms (e.g. 150)
  autoSkipAhead?: boolean;
  pauseOnSilence?: boolean;
  leadWords?: number; // Reading eye-lead: words ahead of speech to offset detection latency (default: 3)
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
  error?: string | null;
}

export interface VoiceStreamEvent {
  type: 'speech-state' | 'transcript';
  utteranceId?: number;
  text?: string;
  isSpeaking: boolean;
  isEndpoint?: boolean;
  latencyMs?: number;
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

export interface ElectronAPI {
  isElectron: boolean;
  getDisplays: () => Promise<DisplayInfo[]>;
  getCaptureStatus: () => Promise<CaptureStatus>;
  setCaptureExclusion: (enabled: boolean) => Promise<{ success: boolean; message: string }>;
  getPrompterData: () => Promise<{ script: string; settings: PrompterSettings; isActive?: boolean }>;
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

  // Streaming Voice Recognition (Zipformer2 + Silero VAD)
  getVoiceStatus: () => Promise<VoiceEngineStatus>;
  startVoiceEngine: () => Promise<{ success: boolean; error?: string }>;
  stopVoiceEngine: () => Promise<void>;
  resetVoiceStream: () => Promise<void>;
  sendAudioChunk: (samples16k: Float32Array) => void;
  onVoiceEvent: (callback: (event: VoiceStreamEvent) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
