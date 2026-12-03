/**
 * Prompter Status Registry & Resolver
 * Provides easily customizable status messages, tooltips, indicators, and labels
 * for the Flow Dynamic Island teleprompter.
 */

export type PrompterStatusCode =
  | 'empty_script'      // No script text available
  | 'scrolling'         // Manual auto-scroll is actively running
  | 'manual_paused'     // Manual auto-scroll is paused
  | 'voice_listening'   // Voice mode: mic active, listening for speech
  | 'voice_speaking'    // Voice mode: speech detected, actively tracking
  | 'voice_paused'      // Voice mode: user paused session
  | 'model_unloaded'    // Voice mode: whisper model not loaded yet
  | 'mic_disabled'      // Voice mode: microphone is muted/disabled
  | 'mic_error'         // Audio/mic device error
  | 'completed'         // Script reached the end
  | 'ready';            // Prompt ready to begin

export interface StatusContext {
  isPlaying: boolean;
  isVoiceMode: boolean;
  micEnabled?: boolean;
  modelLoaded?: boolean;
  isSpeaking: boolean;
  voiceStatus: 'idle' | 'listening' | 'transcribing' | 'paused' | 'error';
  matchingStatus: 'waiting' | 'matched' | 'holding' | 'skipped';
  currentWordIndex: number;
  totalWords: number;
  speed?: number;
  matchedText?: string;
  error?: string;
}

export interface PrompterStatusInfo {
  code: PrompterStatusCode;
  label: string;          // Main status label (e.g., "Scrolling", "Listening", "Paused")
  subtext?: string;       // Optional secondary badge / hint
  dotColor?: string;      // Optional dot color
  dotPulse?: boolean;     // Optional dot pulse
  tooltip: string;        // Tooltip for status button
  waveformActive: boolean;// Whether animated waveform bars should animate
}

/**
 * Status definitions registry.
 * Easily modify, reword, or add new status definitions here.
 */
export const PROMPTER_STATUS_REGISTRY: Record<
  PrompterStatusCode,
  (ctx: StatusContext) => PrompterStatusInfo
> = {
  empty_script: () => ({
    code: 'empty_script',
    label: 'No script',
    tooltip: 'Script is empty • Press Esc to add text in the editor',
    waveformActive: false,
  }),

  completed: () => ({
    code: 'completed',
    label: 'Completed',
    tooltip: 'Script completed • Press R to restart or Esc to exit',
    waveformActive: false,
  }),

  mic_disabled: () => ({
    code: 'mic_disabled',
    label: 'Mic Muted',
    tooltip: 'Microphone is turned off • Click to enable microphone',
    waveformActive: false,
  }),

  mic_error: () => ({
    code: 'mic_error',
    label: 'Mic Error',
    tooltip: 'Audio device error • Please check microphone settings',
    waveformActive: false,
  }),

  voice_paused: () => ({
    code: 'voice_paused',
    label: 'Paused',
    tooltip: 'Voice follow paused • Click or press Space to resume listening',
    waveformActive: false,
  }),

  model_unloaded: () => ({
    code: 'model_unloaded',
    label: 'Load voice model',
    tooltip: 'Load the Whisper voice model in the editor to enable speech following',
    waveformActive: false,
  }),

  voice_speaking: () => ({
    code: 'voice_speaking',
    label: 'Following your voice',
    tooltip: 'Voice detected • Tracking speech and scrolling automatically',
    waveformActive: true,
  }),

  voice_listening: () => ({
    code: 'voice_listening',
    label: 'Following your voice',
    tooltip: 'Voice follow active • Speak naturally to scroll',
    waveformActive: true,
  }),

  scrolling: () => ({
    code: 'scrolling',
    label: 'Scrolling',
    tooltip: 'Auto-scrolling • Click or press Space to pause',
    waveformActive: false,
  }),

  manual_paused: () => ({
    code: 'manual_paused',
    label: 'Paused',
    tooltip: 'Prompter paused • Click or press Space to start scrolling',
    waveformActive: false,
  }),

  ready: () => ({
    code: 'ready',
    label: 'Ready',
    tooltip: 'Ready to start • Press Space to begin',
    waveformActive: false,
  }),
};

/**
 * Resolves the active prompter status given the current runtime context.
 * Evaluates conditions in priority order.
 */
export function resolvePrompterStatus(context: StatusContext): PrompterStatusInfo {
  // 0. Empty script
  if (context.totalWords <= 0) {
    return PROMPTER_STATUS_REGISTRY.empty_script(context);
  }

  // 1. Script has completed (reached the last word)
  if (context.currentWordIndex >= context.totalWords - 1) {
    return PROMPTER_STATUS_REGISTRY.completed(context);
  }

  // 2. Voice Follow Mode
  if (context.isVoiceMode) {
    if (context.modelLoaded === false) {
      return PROMPTER_STATUS_REGISTRY.model_unloaded(context);
    }
    if (context.voiceStatus === 'error') {
      return PROMPTER_STATUS_REGISTRY.mic_error(context);
    }
    if (context.micEnabled === false) {
      return PROMPTER_STATUS_REGISTRY.mic_disabled(context);
    }
    if (!context.isPlaying) {
      return PROMPTER_STATUS_REGISTRY.voice_paused(context);
    }
    if (context.isSpeaking || context.voiceStatus === 'transcribing' || context.matchingStatus === 'matched') {
      return PROMPTER_STATUS_REGISTRY.voice_speaking(context);
    }
    return PROMPTER_STATUS_REGISTRY.voice_listening(context);
  }

  // 3. Manual Mode
  if (context.isPlaying) {
    return PROMPTER_STATUS_REGISTRY.scrolling(context);
  }

  return PROMPTER_STATUS_REGISTRY.manual_paused(context);
}
