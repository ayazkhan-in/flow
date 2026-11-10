import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  X,
  Video,
  Mic,
  Settings,
  Minus,
  Plus,
} from 'lucide-react';
import { PrompterSettings } from '../types';
import { ScriptMatcher } from '../utils/scriptMatcher';
import { AudioCapture } from '../utils/audioCapture';

interface DynamicIslandPrompterProps {
  script: string;
  settings: PrompterSettings;
  isPreview?: boolean;
  onExit?: () => void;
  onUpdateSettings?: (settings: Partial<PrompterSettings>) => void;
  onStateChange?: (state: {
    isPlaying: boolean;
    currentWordIndex: number;
    totalWords: number;
    progress: number;
    isSpeaking?: boolean;
    audioLevel?: number;
    voiceStatus?: 'idle' | 'listening' | 'transcribing' | 'paused' | 'error';
    matchingStatus?: 'waiting' | 'matched' | 'holding' | 'skipped';
    lastTranscript?: string;
    matchedText?: string;
    whisperLatencyMs?: number;
  }) => void;
}

export const DynamicIslandPrompter: React.FC<DynamicIslandPrompterProps> = ({
  script,
  settings,
  isPreview = false,
  onExit,
  onUpdateSettings,
  onStateChange,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentWordIndex, setCurrentWordIndex] = useState(0);
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const [isMicActive, setIsMicActive] = useState(true);
  const [isCameraActive, setIsCameraActive] = useState(true);

  // Voice Follow state
  const [audioLevel, setAudioLevel] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'listening' | 'transcribing' | 'paused' | 'error'>('idle');
  const [matchingStatus, setMatchingStatus] = useState<'waiting' | 'matched' | 'holding' | 'skipped'>('waiting');
  const [lastTranscript, setLastTranscript] = useState('');
  const [matchedText, setMatchedText] = useState('');
  const [whisperLatencyMs, setWhisperLatencyMs] = useState(0);

  // Clean script text and split into words
  const words = useMemo(() => {
    const raw = script.trim()
      ? script.trim()
      : "Quick Q2 update: revenue is up 14%, activation reached 68%, and churn is down to 3.1%. We're still two points below our annual target, but early indicators look promising.";
    return raw.split(/\s+/).filter(Boolean);
  }, [script]);

  const totalWords = words.length;

  // Script Matcher instance
  const scriptMatcherRef = useRef<ScriptMatcher>(new ScriptMatcher(script));
  useEffect(() => {
    scriptMatcherRef.current.setScript(script);
  }, [script]);

  // Audio capture instance
  const audioCaptureRef = useRef<AudioCapture | null>(null);
  const currentWordIndexRef = useRef(currentWordIndex);
  currentWordIndexRef.current = currentWordIndex;

  // Words per minute timing for Manual mode
  const msPerWord = Math.max((60 / Math.max(settings.speed, 60)) * 1000, 150);

  const containerRef = useRef<HTMLDivElement>(null);
  const activeWordRef = useRef<HTMLSpanElement>(null);

  // Auto-scroll the text container so the currently active word stays in the upper-center view
  useEffect(() => {
    if (activeWordRef.current && containerRef.current) {
      const container = containerRef.current;
      const wordElem = activeWordRef.current;

      const containerRect = container.getBoundingClientRect();
      const wordRect = wordElem.getBoundingClientRect();
      const relativeTop = wordRect.top - containerRect.top;

      // Smooth scroll if word moves beyond the top 2 lines
      if (relativeTop > 44) {
        container.scrollTo({
          top: container.scrollTop + (relativeTop - 18),
          behavior: 'smooth',
        });
      } else if (currentWordIndex === 0) {
        container.scrollTo({
          top: 0,
          behavior: 'smooth',
        });
      }
    }
  }, [currentWordIndex]);

  // Manual Mode playback timer (Only runs when playbackMode === 'manual')
  useEffect(() => {
    if (!isPlaying || settings.playbackMode === 'voice') return;

    const timer = setInterval(() => {
      setCurrentWordIndex((prev) => {
        if (prev < totalWords - 1) {
          return prev + 1;
        } else {
          setIsPlaying(false);
          return prev;
        }
      });
    }, msPerWord);

    return () => clearInterval(timer);
  }, [isPlaying, msPerWord, totalWords, settings.playbackMode]);

  // Handle transcribed audio chunk from Whisper
  const handleAudioChunk = useCallback(async (wavBuffer: Uint8Array) => {
    if (!window.electronAPI?.transcribeAudio) return;

    setVoiceStatus('transcribing');
    try {
      const res = await window.electronAPI.transcribeAudio(wavBuffer);
      if (res.success && res.text) {
        const text = res.text.trim();
        setLastTranscript(text);
        setWhisperLatencyMs(res.latencyMs);

        // Run script matching
        const matchResult = scriptMatcherRef.current.match(text, currentWordIndexRef.current);
        setMatchingStatus(matchResult.status);

        if (matchResult.status === 'matched' || matchResult.status === 'skipped') {
          setCurrentWordIndex(matchResult.newWordIndex);
          setMatchedText(matchResult.matchedText);
        }

        setVoiceStatus('listening');
      } else {
        setVoiceStatus('listening');
      }
    } catch (err: any) {
      console.warn('[Voice Follow] Transcription error:', err);
      setVoiceStatus('error');
    }
  }, []);

  // Voice Follow Audio Capture Lifecycle
  useEffect(() => {
    if (settings.playbackMode !== 'voice' || !isPlaying) {
      if (audioCaptureRef.current) {
        audioCaptureRef.current.stop();
        audioCaptureRef.current = null;
      }
      setAudioLevel(0);
      setIsSpeaking(false);
      setVoiceStatus('paused');
      return;
    }

    // Initialize AudioCapture
    const capture = new AudioCapture({
      onAudioLevel: (lvl) => setAudioLevel(lvl),
      onSpeechStateChange: (speaking) => {
        setIsSpeaking(speaking);
        setVoiceStatus(speaking ? 'listening' : 'paused');
      },
      onAudioChunk: (wav) => {
        handleAudioChunk(wav);
      },
      onError: (errMsg) => {
        console.error('[AudioCapture Error]:', errMsg);
        setVoiceStatus('error');
      },
    });

    // Sensitivity maps 1-100 to threshold ~0.035 - 0.008
    const sensFactor = Math.min(100, Math.max(1, settings.voiceSensitivity || 50));
    capture.vadThreshold = 0.032 - (sensFactor / 100) * 0.022;

    audioCaptureRef.current = capture;
    setVoiceStatus('listening');

    capture.start(settings.audioDeviceId).catch((err) => {
      console.error('[AudioCapture Start Error]:', err);
      setVoiceStatus('error');
    });

    return () => {
      capture.stop();
      if (audioCaptureRef.current === capture) {
        audioCaptureRef.current = null;
      }
    };
  }, [settings.playbackMode, isPlaying, settings.audioDeviceId, settings.voiceSensitivity, handleAudioChunk]);

  // Notify parent of state changes
  useEffect(() => {
    const progress = totalWords > 0 ? (currentWordIndex + 1) / totalWords : 0;
    onStateChange?.({
      isPlaying,
      currentWordIndex,
      totalWords,
      progress,
      isSpeaking,
      audioLevel,
      voiceStatus,
      matchingStatus,
      lastTranscript,
      matchedText,
      whisperLatencyMs,
    });
  }, [
    isPlaying,
    currentWordIndex,
    totalWords,
    isSpeaking,
    audioLevel,
    voiceStatus,
    matchingStatus,
    lastTranscript,
    matchedText,
    whisperLatencyMs,
    onStateChange,
  ]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'KeyR') {
        e.preventDefault();
        handleRestart();
      } else if (e.code === 'ArrowDown' || e.code === 'ArrowRight') {
        e.preventDefault();
        setCurrentWordIndex((p) => Math.min(p + 5, totalWords - 1));
      } else if (e.code === 'ArrowUp' || e.code === 'ArrowLeft') {
        e.preventDefault();
        setCurrentWordIndex((p) => Math.max(p - 5, 0));
      } else if (e.code === 'Escape') {
        e.preventDefault();
        onExit?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [totalWords, onExit]);

  // Listen to IPC actions from Electron
  useEffect(() => {
    if (window.electronAPI?.onActionTriggered) {
      const unsub = window.electronAPI.onActionTriggered((action) => {
        if (action === 'toggle-play') {
          setIsPlaying((p) => !p);
        } else if (action === 'restart') {
          handleRestart();
        } else if (action === 'speed-up') {
          onUpdateSettings?.({ speed: Math.min(settings.speed + 10, 240) });
        } else if (action === 'speed-down') {
          onUpdateSettings?.({ speed: Math.max(settings.speed - 10, 70) });
        }
      });
      return unsub;
    }
  }, [settings.speed, onUpdateSettings]);

  const handleRestart = () => {
    setCurrentWordIndex(0);
    setIsPlaying(false);
    setMatchingStatus('waiting');
    setLastTranscript('');
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const [isHovered, setIsHovered] = useState(false);

  // Compute dynamic height for the 5 audio visualizer bars based on live microphone level
  const isVoiceMode = settings.playbackMode === 'voice';
  const getBarHeight = (baseHeight: number, multiplier: number) => {
    if (!isPlaying) return baseHeight;
    if (isVoiceMode) {
      if (!isSpeaking) return 4;
      return Math.min(13, Math.max(4, Math.round(4 + audioLevel * multiplier)));
    }
    return baseHeight;
  };

  return (
    <div className={`relative flex flex-col items-center justify-start select-none ${isPreview ? 'w-auto' : 'w-full h-full'}`}>
      {/* The Dynamic Island Card */}
      <div
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => {
          setIsHovered(false);
          setShowSettingsPopover(false);
        }}
        className={`relative transition-all duration-150 overflow-hidden flex flex-col justify-between ${
          isPreview
            ? 'shadow-md bg-white text-zinc-900'
            : 'bg-white text-zinc-900 w-full h-full'
        }`}
        style={{
          width: isPreview ? `${settings.width}px` : '100%',
          maxWidth: isPreview ? '95vw' : '100%',
          height: isPreview ? '150px' : '100%',
          backgroundColor: '#ffffff',
          borderBottomLeftRadius: '24px',
          borderBottomRightRadius: '24px',
          borderTopLeftRadius: '0px',
          borderTopRightRadius: '0px',
          border: '1px solid #e4e4e7',
          borderTop: 'none',
          boxShadow: '0 8px 30px rgba(0, 0, 0, 0.08), 0 2px 8px rgba(0, 0, 0, 0.03)',
          padding: '14px 22px 28px 22px',
        }}
      >
        {/* Top Action Icons Row with Blurred White Linear Gradient on Hover */}
        <div
          className={`absolute top-0 left-0 right-0 h-10 px-3 flex items-center justify-between z-30 transition-all duration-200 ${
            isHovered || showSettingsPopover
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          }`}
          style={{
            background: 'linear-gradient(180deg, rgba(255, 255, 255, 0.98) 0%, rgba(255, 255, 255, 0.88) 60%, rgba(255, 255, 255, 0) 100%)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
          }}
        >
          {/* Left: Close icon */}
          <button
            onClick={onExit}
            className="p-1 rounded-full text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100/90 active:scale-95 transition-all cursor-pointer"
            title="Return to script editor (Escape)"
          >
            <X className="w-3.5 h-3.5 stroke-[2.2]" />
          </button>

          {/* Right Icons: Camera, Mic, Settings */}
          <div className="flex items-center space-x-1.5">
            <button
              onClick={() => setIsCameraActive(!isCameraActive)}
              className={`p-1 rounded-full transition-all cursor-pointer ${
                isCameraActive
                  ? 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100/90'
                  : 'text-zinc-300 line-through'
              }`}
              title="Camera status"
            >
              <Video className="w-3.5 h-3.5 stroke-[1.9]" />
            </button>

            {/* Mic Icon: indicates voice follow status without text */}
            <button
              onClick={() => {
                const nextMode = settings.playbackMode === 'voice' ? 'manual' : 'voice';
                onUpdateSettings?.({ playbackMode: nextMode });
              }}
              className={`p-1 rounded-full transition-all cursor-pointer ${
                isVoiceMode
                  ? 'text-blue-600 bg-blue-50/90 hover:bg-blue-100/90 ring-1 ring-blue-500/20'
                  : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100/90'
              }`}
              title={isVoiceMode ? 'Voice Follow Mode Active' : 'Manual Scroll Mode'}
            >
              <Mic className="w-3.5 h-3.5 stroke-[2]" />
            </button>

            <div className="relative">
              <button
                onClick={() => setShowSettingsPopover(!showSettingsPopover)}
                className={`p-1 rounded-full transition-all cursor-pointer ${
                  showSettingsPopover
                    ? 'text-blue-600 bg-blue-50/90'
                    : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100/90'
                }`}
                title="Settings & Quick Tuning"
              >
                <Settings className="w-3.5 h-3.5 stroke-[1.9]" />
              </button>

              {/* Quick Settings Dropdown Popover */}
              {showSettingsPopover && (
                <div
                  className="absolute right-0 top-8 w-56 rounded-xl p-3 shadow-xl z-50 border border-zinc-200 text-xs space-y-2.5 bg-white text-zinc-800 pointer-events-auto"
                  style={{ boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.15)' }}
                >
                  <div className="flex items-center justify-between border-b pb-1.5 border-zinc-100">
                    <span className="font-semibold text-[10px] tracking-wider uppercase text-zinc-400">
                      Quick Tuning
                    </span>
                  </div>

                  {/* Mode switch */}
                  <div>
                    <div className="flex justify-between mb-1.5">
                      <span className="text-zinc-500 text-[11px]">Mode</span>
                      <span className="font-mono font-semibold text-[11px] capitalize">
                        {settings.playbackMode === 'voice' ? 'Voice Follow' : 'Manual'}
                      </span>
                    </div>
                    <div className="flex items-center p-0.5 bg-zinc-100 rounded-lg">
                      <button
                        onClick={() => onUpdateSettings?.({ playbackMode: 'manual' })}
                        className={`flex-1 py-1 rounded text-[11px] font-medium transition-all ${
                          settings.playbackMode === 'manual'
                            ? 'bg-white text-zinc-900 shadow-xs'
                            : 'text-zinc-500 hover:text-zinc-900'
                        }`}
                      >
                        Manual
                      </button>
                      <button
                        onClick={() => onUpdateSettings?.({ playbackMode: 'voice' })}
                        className={`flex-1 py-1 rounded text-[11px] font-medium transition-all ${
                          settings.playbackMode === 'voice'
                            ? 'bg-white text-zinc-900 shadow-xs'
                            : 'text-zinc-500 hover:text-zinc-900'
                        }`}
                      >
                        Voice
                      </button>
                    </div>
                  </div>

                  {/* Speed (if manual) */}
                  {settings.playbackMode === 'manual' && (
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-zinc-500 text-[11px]">Speed</span>
                        <span className="font-mono font-semibold text-[11px]">{settings.speed} WPM</span>
                      </div>
                      <div className="flex items-center space-x-1.5">
                        <button
                          onClick={() => onUpdateSettings?.({ speed: Math.max(settings.speed - 10, 70) })}
                          className="p-1 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-700 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="range"
                          min="80"
                          max="220"
                          step="5"
                          value={settings.speed}
                          onChange={(e) => onUpdateSettings?.({ speed: Number(e.target.value) })}
                          className="w-full accent-blue-600 h-1"
                        />
                        <button
                          onClick={() => onUpdateSettings?.({ speed: Math.min(settings.speed + 10, 240) })}
                          className="p-1 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-700 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Font Size */}
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-zinc-500 text-[11px]">Text Size</span>
                      <span className="font-mono font-semibold text-[11px]">{settings.fontSize}px</span>
                    </div>
                    <input
                      type="range"
                      min="16"
                      max="28"
                      step="1"
                      value={settings.fontSize}
                      onChange={(e) => onUpdateSettings?.({ fontSize: Number(e.target.value) })}
                      className="w-full accent-blue-600 h-1"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Text Presentation Reading Area (Constrained height for reliable auto-scrolling) */}
        <div
          ref={containerRef}
          onClick={() => setIsPlaying(!isPlaying)}
          className="cursor-pointer overflow-hidden transition-all duration-150 flex-1 my-auto"
          style={{
            maxHeight: '84px',
            lineHeight: settings.lineHeight,
            fontSize: `${settings.fontSize}px` passions: undefined,
            letterSpacing: '-0.015em',
          }}
        >
          <div className="flex flex-wrap items-baseline gap-x-[0.28em] gap-y-[0.1em] text-left">
            {words.map((word, idx) => {
              const isPast = idx < currentWordIndex;
              const isCurrent = idx === currentWordIndex;

              return (
                <span
                  key={idx}
                  ref={isCurrent ? activeWordRef : null}
                  className={`transition-all duration-150 inline-block ${
                    isCurrent
                      ? 'text-zinc-950 font-semibold'
                      : isPast
                      ? 'text-zinc-800 font-medium'
                      : 'text-zinc-400 font-normal opacity-60'
                  }`}
                >
                  {word}
                </span>
              );
            })}
          </div>
        </div>

        {/* Bottom Blurred White Gradient with Status / Waveform Pill */}
        {/* On the notch: in Voice Follow mode, only the icon/waveform is displayed without text */}
        <div
          className="absolute bottom-0 left-0 right-0 h-9 flex items-center justify-center z-20 pointer-events-none"
          style={{
            background: 'linear-gradient(0deg, rgba(255, 255, 255, 0.98) 0%, rgba(255, 255, 255, 0.88) 60%, rgba(255, 255, 255, 0) 100%)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            borderBottomLeftRadius: '23px',
            borderBottomRightRadius: '23px',
          }}
        >
          <div
            onClick={() => setIsPlaying(!isPlaying)}
            className="pointer-events-auto cursor-pointer inline-flex items-center space-x-2 py-0.5 px-3 rounded-full transition-colors hover:bg-zinc-100/90 active:scale-95"
          >
            {/* Blue animated waveform bars */}
            <div className="flex items-center space-x-[2.5px] h-3.5">
              <span
                style={{ height: `${getBarHeight(4, 8)}px` }}
                className={`w-[2.5px] bg-blue-600 rounded-full transition-all duration-75 ${
                  isPlaying && !isVoiceMode ? 'pulse-bar-1' : ''
                }`}
              />
              <span
                style={{ height: `${getBarHeight(7, 11)}px` }}
                className={`w-[2.5px] bg-blue-600 rounded-full transition-all duration-75 ${
                  isPlaying && !isVoiceMode ? 'pulse-bar-2' : ''
                }`}
              />
              <span
                style={{ height: `${getBarHeight(11, 14)}px` }}
                className={`w-[2.5px] bg-blue-600 rounded-full transition-all duration-75 ${
                  isPlaying && !isVoiceMode ? 'pulse-bar-3' : ''
                }`}
              />
              <span
                style={{ height: `${getBarHeight(7, 11)}px` }}
                className={`w-[2.5px] bg-blue-600 rounded-full transition-all duration-75 ${
                  isPlaying && !isVoiceMode ? 'pulse-bar-2' : ''
                }`}
              />
              <span
                style={{ height: `${getBarHeight(4, 8)}px` }}
                className={`w-[2.5px] bg-blue-600 rounded-full transition-all duration-75 ${
                  isPlaying && !isVoiceMode ? 'pulse-bar-1' : ''
                }`}
              />
            </div>

            {/* Status Text: Only shown in Manual Scroll mode. In Voice Follow mode, only the icon is shown without text. */}
            {!isVoiceMode && (
              <span className="text-[12px] font-medium tracking-tight text-zinc-600">
                {isPlaying ? 'Pausing with you' : 'Paused • Press Space'}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
