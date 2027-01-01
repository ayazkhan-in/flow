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
  theme: 'glass',
  glassFrosting: 40, // 0 - 100% frosting amount for Liquid Glass theme
  playbackMode: 'voice', // 'manual' | 'voice'
  audioDeviceId: '', // system default microphone
  micEnabled: true,
  analyticsEnabled: true,
};

export function createWelcomeScript(id = 'default-script'): ScriptItem {
  return {
    id,
    title: 'Welcome to Flow',
    description: 'Sample intro script — edit or replace anytime',
    text:
      'Welcome to Flow, your floating Dynamic Island teleprompter. Keep your eyes right near the camera while your script glides smoothly along the top edge of your screen. In Voice Follow mode, Flow listens locally and moves ahead word by word as you speak, or switch to Manual mode to pace yourself at a steady speed. You stay hidden from Zoom, Meet, and OBS recordings automatically while screen capture exclusion is enabled. Press Space to pause, use the arrow keys to adjust speed, and press Escape whenever you want to return to the editor.',
    wpm: DEFAULT_SETTINGS.speed,
  };
}

export function createEmptyScript(id = `script-${Date.now()}`): ScriptItem {
  return {
    id,
    title: 'Untitled Script',
    description: '',
    text: '',
    wpm: DEFAULT_SETTINGS.speed,
  };
}
