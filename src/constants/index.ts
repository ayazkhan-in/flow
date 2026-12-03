import { PrompterSettings, ScriptItem } from '../types';

export const DEFAULT_SETTINGS: PrompterSettings = {
  speed: 185, // Words per minute
  fontSize: 19, // px - readable Plus Jakarta Sans typography
  fontFamily: 'plus-jakarta',
  fontWeight: 600,
  textAlign: 'left',
  lineHeight: 1.45,
  letterSpacing: 0,
  opacity: 96, // percentage
  width: 560, // px
  height: 152, // px
  topOffset: 0,
  displayId: -1, // default primary display
  captureExclusion: true, // Windows SetWindowDisplayAffinity WDA_EXCLUDEFROMCAPTURE
  highlightActiveLine: true,
  showTimeRemaining: true,
  notchGlow: false,
  theme: 'light',
  playbackMode: 'voice', // 'manual' | 'voice'
  audioDeviceId: '', // system default microphone
  micEnabled: true,
  voiceSensitivity: 70,
  updateSpeed: 300,
  autoSkipAhead: true,
  pauseOnSilence: true,
  leadWords: 3,
  whisperModel: 'tiny',
  analyticsEnabled: true,
};

export function createEmptyScript(id = `script-${Date.now()}`): ScriptItem {
  return {
    id,
    title: 'Untitled Script',
    description: '',
    text: '',
    wpm: DEFAULT_SETTINGS.speed,
  };
}
