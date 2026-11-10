import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  X,
  Video,
  Mic,
  Settings,
  Minus,
  Plus,
  Sun,
  Moon,
} from 'lucide-react';
import { PrompterSettings } from '../types';
import { ScriptMatcher } from '../utils/scriptMatcher';
import { AudioCapture } from '../utils/audioCapture';
import { resolvePrompterStatus, PrompterStatusInfo } from '../utils/prompterStatus';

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
  const isDark = settings.theme === 'dark';

  const [isPlaying, setIsPlaying] = useState(!isPreview);
  const [currentWordIndex, setCurrentWordIndex] = useState(0);
  const [targetWordIndex, setTargetWordIndex] = useState(0);
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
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
      : "Good afternoon, everyone. I'm Ayaz, and this is GreenChain. GreenChain is a decentralized infrastructure that connects regenerative agriculture with global corporate liquidity.";
    return raw.split(/\s+/).filter(Boolean);
  }, [script]);

  const totalWords = words.length;

  // Natural phrasing groups for speech guidance (~3-4 words per group, breaking at punctuation)
  const wordGroups = useMemo<{ index: number; startIndex: number; endIndex: number }[]>(() => {
    if (words.length === 0) return [];
    const groups: { index: number; startIndex: number; endIndex: number }[] = [];
    let currentStart = 0;

    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const count = i - currentStart + 1;
      const isSentenceEnd = /[.!?:]$/.test(word);
      const isClauseEnd = /[,;—]$/.test(word);

      // Break on sentence punctuation (.!?), or clause boundary if at least 3 words, or when group reaches 4 words
      const shouldBreak =
        isSentenceEnd ||
        (isClauseEnd && count >= 3) ||
        count >= 4 ||
        i === words.length - 1;

      if (shouldBreak) {
        groups.push({
          index: groups.length,
          startIndex: currentStart,
          endIndex: i,
        });
        currentStart = i + 1;
      }
    }

    return groups;
  }, [words]);

  const activeGroupIndex = useMemo(() => {
    if (wordGroups.length === 0) return 0;
    const idx = wordGroups.findIndex(
      (g) => currentWordIndex >= g.startIndex && currentWordIndex <= g.endIndex
    );
    return idx !== -1 ? idx : wordGroups.length - 1;
  }, [wordGroups, currentWordIndex]);

  const activeGroup = wordGroups[activeGroupIndex] || { index: 0, startIndex: 0, endIndex: 0 };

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

  // Manual scroll tracking with auto-scroll back
  const isUserScrollingRef = useRef(false);
  const [_isUserScrolling, setIsUserScrolling] = useState(false);
  const scrollResumeTimerRef = useRef<number | null>(null);

  // Smoothly scroll the container when the active group moves to a new line
  const scrollToActiveGroup = useCallback(() => {
    if (!containerRef.current || !activeWordRef.current) return;
    const container = containerRef.current;
    const activeElem = activeWordRef.current;

    const containerRect = container.getBoundingClientRect();
    const activeRect = activeElem.getBoundingClientRect();
    const relativeTop = activeRect.top - containerRect.top;

    // Only scroll when moving onto a new line (relativeTop > 32 or < -4)
    // This keeps the prompter rock steady while reading words across the current line!
    if (relativeTop > 32 || relativeTop < -4) {
      const targetScrollTop = container.scrollTop + relativeTop - 8;
      container.scrollTo({
        top: Math.max(0, targetScrollTop),
        behavior: 'smooth',
      });
    }
  }, []);

  // Auto-scroll the text container when active group or word changes (disabled during manual user scroll)
  useEffect(() => {
    if (isUserScrollingRef.current) return;
    scrollToActiveGroup();
  }, [activeGroupIndex, currentWordIndex, scrollToActiveGroup]);

  // Handle user mouse wheel or trackpad scroll inside the teleprompter
  const handleWheel = useCallback((_e: React.WheelEvent<HTMLDivElement>) => {
    isUserScrollingRef.current = true;
    setIsUserScrolling(true);

    if (scrollResumeTimerRef.current !== null) {
      window.clearTimeout(scrollResumeTimerRef.current);
    }

    // When scrolling stops for 1.8s, automatically scroll back to active group!
    scrollResumeTimerRef.current = window.setTimeout(() => {
      isUserScrollingRef.current = false;
      setIsUserScrolling(false);
      scrollResumeTimerRef.current = null;
      scrollToActiveGroup();
    }, 1800);
  }, [scrollToActiveGroup]);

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

  // Voice Follow mode smooth animator:
  // Strictly speech-driven: ONLY advances towards targetWordIndex confirmed by speech matching.
  useEffect(() => {
    if (settings.playbackMode !== 'voice' || !isPlaying) return;
    if (settings.pauseOnSilence && !isSpeaking && currentWordIndex === targetWordIndex) return;
    if (currentWordIndex >= targetWordIndex) return;

    const distance = targetWordIndex - currentWordIndex;
    const stepDuration = Math.max(45, Math.min(100, Math.round(220 / Math.max(1, distance))));
    const timer = setTimeout(() => {
      setCurrentWordIndex((prev) => Math.min(prev + 1, targetWordIndex));
    }, stepDuration);

    return () => clearTimeout(timer);
  }, [currentWordIndex, targetWordIndex, settings.playbackMode, settings.pauseOnSilence, isPlaying, isSpeaking]);

  // Single-flight serialized transcription queue: prevents requests from colliding on whisper-server
  const isTranscribingRef = useRef(false);
  const pendingChunkRef = useRef<{ wav: Uint8Array; prompt: string } | null>(null);

  const processAudioChunk = useCallback(async (wavBuffer: Uint8Array, promptContext: string) => {
    if (!window.electronAPI?.transcribeAudio) return;

    if (isTranscribingRef.current) {
      pendingChunkRef.current = { wav: wavBuffer, prompt: promptContext };
      return;
    }

    isTranscribingRef.current = true;
    setVoiceStatus('transcribing');

    try {
      const res = await window.electronAPI.transcribeAudio(wavBuffer, promptContext);
      if (res.success && res.text) {
        const text = res.text.trim();
        setLastTranscript(text);
        setWhisperLatencyMs(res.latencyMs);

        const matchResult = scriptMatcherRef.current.match(text, currentWordIndexRef.current);
        setMatchingStatus(matchResult.status);

        const allowSkip = settings.autoSkipAhead !== false;
        if (matchResult.status === 'matched' || (matchResult.status === 'skipped' && allowSkip)) {
          if (isUserScrollingRef.current) {
            if (scrollResumeTimerRef.current !== null) {
              window.clearTimeout(scrollResumeTimerRef.current);
              scrollResumeTimerRef.current = null;
            }
            isUserScrollingRef.current = false;
            setIsUserScrolling(false);
          }

          // Eye-lead offset: keeps reading focus 3 words ahead to guide eye flow
          const lead = Math.max(0, settings.leadWords ?? 3);
          const offsetTarget = Math.min(totalWords - 1, matchResult.newWordIndex + lead);
          setTargetWordIndex(offsetTarget);
          setMatchedText(matchResult.matchedText);

          // Smoothly scroll back to the active word group
          requestAnimationFrame(() => {
            scrollToActiveGroup();
          });
        }

        setVoiceStatus('listening');
      } else {
        setVoiceStatus('listening');
      }
    } catch (err: any) {
      console.warn('[Voice Follow] Transcription error:', err);
      setVoiceStatus('error');
    } finally {
      isTranscribingRef.current = false;

      // Process any audio chunk that arrived while inference was in flight
      if (pendingChunkRef.current) {
        const next = pendingChunkRef.current;
        pendingChunkRef.current = null;
        const freshPrompt = scriptMatcherRef.current.getPromptContext(currentWordIndexRef.current, 12);
        processAudioChunk(next.wav, freshPrompt);
      }
    }
  }, [settings.autoSkipAhead, settings.leadWords, totalWords, scrollToActiveGroup]);

  // Handle transcribed audio chunk from Whisper
  const handleAudioChunk = useCallback((wavBuffer: Uint8Array) => {
    const promptContext = scriptMatcherRef.current.getPromptContext(currentWordIndexRef.current, 12);
    processAudioChunk(wavBuffer, promptContext);
  }, [processAudioChunk]);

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

    const capture = new AudioCapture({
      onAudioLevel: (lvl) => setAudioLevel(lvl),
      onSpeechStateChange: (speaking) => {
        setIsSpeaking(speaking);
        setVoiceStatus(speaking ? 'listening' : 'idle');
      },
      onAudioChunk: (wav) => {
        handleAudioChunk(wav);
      },
      onError: (errMsg) => {
        console.error('[AudioCapture Error]:', errMsg);
        setVoiceStatus('error');
      },
    });

    const sensFactor = Math.min(100, Math.max(1, settings.voiceSensitivity || 70));
    capture.vadThreshold = 0.035 - (sensFactor / 100) * 0.020;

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

  const handleExit = useCallback(() => {
    if (audioCaptureRef.current) {
      audioCaptureRef.current.stop();
      audioCaptureRef.current = null;
    }
    setAudioLevel(0);
    setIsSpeaking(false);
    onExit?.();
  }, [onExit]);

  const handleRestart = useCallback(() => {
    setCurrentWordIndex(0);
    setTargetWordIndex(0);
    setIsPlaying(false);
    setMatchingStatus('waiting');
    setLastTranscript('');
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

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
        handleExit();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [totalWords, handleExit, handleRestart]);

  // Listen to IPC actions from Electron
  useEffect(() => {
    if (window.electronAPI?.onActionTriggered) {
      const unsub = window.electronAPI.onActionTriggered((action) => {
        if (action === 'toggle-play') {
          setIsPlaying((p) => !p);
        } else if (action === 'stop') {
          if (audioCaptureRef.current) {
            audioCaptureRef.current.stop();
            audioCaptureRef.current = null;
          }
          setIsPlaying(false);
          setAudioLevel(0);
          setIsSpeaking(false);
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
  }, [settings.speed, onUpdateSettings, handleRestart]);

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

  // Resolve current prompter status info (label, subtext, dot indicator, tooltips)
  const statusInfo = useMemo<PrompterStatusInfo>(() => {
    return resolvePrompterStatus({
      isPlaying,
      isVoiceMode,
      micEnabled: settings.micEnabled,
      isSpeaking,
      voiceStatus,
      matchingStatus,
      currentWordIndex,
      totalWords,
      speed: settings.speed,
      matchedText,
    });
  }, [
    isPlaying,
    isVoiceMode,
    settings.micEnabled,
    settings.speed,
    isSpeaking,
    voiceStatus,
    matchingStatus,
    currentWordIndex,
    totalWords,
    matchedText,
  ]);

  const handleStatusClick = useCallback(() => {
    // If completed, clicking restarts playback
    if (totalWords > 0 && currentWordIndex >= totalWords - 1) {
      handleRestart();
      setIsPlaying(true);
      return;
    }

    // If microphone was muted in voice mode, clicking status unmutes it
    if (isVoiceMode && settings.micEnabled === false) {
      onUpdateSettings?.({ micEnabled: true });
      return;
    }

    // Otherwise toggle play / pause
    setIsPlaying((p) => !p);
  }, [totalWords, currentWordIndex, isVoiceMode, settings.micEnabled, handleRestart, onUpdateSettings]);

  return (
    <div className={`relative flex flex-col items-center justify-start select-none ${isPreview ? 'w-auto' : 'w-full h-full'}`}>
      {/* 
        The Dynamic Island Card:
        Engineered with smooth hardware-accelerated entrance animation:
        Appears from top, expands in width and size, then reveals text inside.
        Full Light Mode & Obsidian Dark Mode support.
      */}
      <div
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => {
          setIsHovered(false);
          setShowSettingsPopover(false);
        }}
        className={`relative overflow-hidden flex flex-col justify-between animate-notch-entrance transition-colors duration-200 ${
          isPreview
            ? isDark
              ? 'shadow-2xl bg-[#09090b] text-white'
              : 'shadow-xl bg-white text-zinc-900'
            : isDark
              ? 'bg-[#09090b] text-white w-full h-full shadow-2xl'
              : 'bg-white text-zinc-900 w-full h-full shadow-2xl'
        }`}
        style={{
          width: isPreview ? `${settings.width || 420}px` : '100%',
          maxWidth: isPreview ? '95vw' : '100%',
          height: isPreview ? '150px' : '100%',
          backgroundColor: isDark ? '#09090b' : '#ffffff',
          borderTopLeftRadius: '0px',
          borderTopRightRadius: '0px',
          borderBottomLeftRadius: '32px',
          borderBottomRightRadius: '32px',
          border: isDark ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid #e4e4e7',
          borderTop: 'none',
          boxShadow: isDark
            ? '0 20px 48px -4px rgba(0, 0, 0, 0.85), 0 0 0 1px rgba(255, 255, 255, 0.08)'
            : '0 16px 36px -4px rgba(0, 0, 0, 0.16), 0 4px 12px -2px rgba(0, 0, 0, 0.06)',
          padding: '6px 18px 8px 18px',
        }}
      >
        {/* =========================================================================
            1. TOP HOVER CONTROLS ROW (Zero layout space, strictly visible only on hover)
            ========================================================================= */}
        <div
          className={`absolute top-0 left-0 right-0 h-8 px-3 flex items-center justify-between z-30 transition-opacity duration-150 ${
            isHovered || showSettingsPopover
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          }`}
          style={{
            background: isDark
              ? 'linear-gradient(180deg, rgba(9, 9, 11, 0.94) 0%, rgba(9, 9, 11, 0.6) 75%, rgba(9, 9, 11, 0) 100%)'
              : 'linear-gradient(180deg, rgba(255, 255, 255, 0.92) 0%, rgba(255, 255, 255, 0.5) 75%, rgba(255, 255, 255, 0) 100%)',
          }}
        >
          {/* Left: Exit/Close button */}
          <button
            onClick={handleExit}
            className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer active:scale-95 ${
              isDark
                ? 'text-zinc-400 hover:text-white hover:bg-zinc-800/80'
                : 'text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100/90'
            }`}
            title="Return to script editor (Esc)"
          >
            <X className="w-3.5 h-3.5 stroke-[2.2] text-current" />
          </button>

          {/* Right: Camera, Mic mode, Settings */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => setIsCameraActive(!isCameraActive)}
              className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer active:scale-95 ${
                isCameraActive
                  ? isDark
                    ? 'text-zinc-300 hover:text-white hover:bg-zinc-800/80'
                    : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100/90'
                  : isDark
                    ? 'text-zinc-600'
                    : 'text-zinc-300'
              }`}
              title="Camera status"
            >
              <Video className="w-3.5 h-3.5 stroke-[1.9]" />
            </button>

            {/* Mic mode indicator button */}
            <button
              onClick={() => {
                if (settings.playbackMode !== 'voice' || settings.micEnabled === false) {
                  onUpdateSettings?.({ playbackMode: 'voice', micEnabled: true });
                } else {
                  onUpdateSettings?.({ playbackMode: 'manual' });
                }
              }}
              className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer active:scale-95 ${
                isVoiceMode && settings.micEnabled !== false
                  ? isDark
                    ? 'text-sky-400 bg-sky-950/60 hover:bg-sky-900/60'
                    : 'text-blue-600 bg-blue-50/90 hover:bg-blue-100/90'
                  : isDark
                    ? 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/80'
                    : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100/90'
              }`}
              title={isVoiceMode && settings.micEnabled !== false ? 'Voice Follow Active' : 'Enable Voice Follow'}
            >
              <Mic className="w-3.5 h-3.5 stroke-[2]" />
            </button>

            {/* Settings Quick Tuning Popover */}
            <div className="relative">
              <button
                onClick={() => setShowSettingsPopover(!showSettingsPopover)}
                className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer active:scale-95 ${
                  showSettingsPopover
                    ? isDark
                      ? 'text-sky-400 bg-sky-950/60'
                      : 'text-blue-600 bg-blue-50/90'
                    : isDark
                      ? 'text-zinc-400 hover:text-white hover:bg-zinc-800/80'
                      : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100/90'
                }`}
                title="Quick Tuning"
              >
                <Settings className="w-3.5 h-3.5 stroke-[1.9]" />
              </button>

              {showSettingsPopover && (
                <div
                  className={`absolute right-0 top-8 w-60 rounded-xl p-3 shadow-2xl z-50 text-xs space-y-2.5 transition-all ${
                    isDark
                      ? 'bg-[#18181b] border border-zinc-700/80 text-zinc-200'
                      : 'bg-white border border-zinc-200 text-zinc-800'
                  }`}
                  style={{
                    boxShadow: isDark
                      ? '0 16px 36px -4px rgba(0, 0, 0, 0.9), 0 0 0 1px rgba(255, 255, 255, 0.08)'
                      : '0 12px 28px -4px rgba(0, 0, 0, 0.2)',
                  }}
                >
                  <div className={`flex items-center justify-between border-b pb-1.5 ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                    <span className={`font-semibold text-[10px] tracking-wider uppercase ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                      Quick Tuning
                    </span>
                    <button
                      onClick={() => onUpdateSettings?.({ theme: isDark ? 'light' : 'dark' })}
                      className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                        isDark
                          ? 'bg-zinc-800 text-sky-400 hover:bg-zinc-700'
                          : 'bg-zinc-100 text-amber-600 hover:bg-zinc-200'
                      }`}
                      title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
                    >
                      {isDark ? <Sun className="w-3 h-3" /> : <Moon className="w-3 h-3" />}
                      <span>{isDark ? 'Light' : 'Dark'}</span>
                    </button>
                  </div>

                  {/* Mode switch */}
                  <div>
                    <div className="flex justify-between mb-1.5">
                      <span className={isDark ? "text-zinc-400 text-[11px]" : "text-zinc-500 text-[11px]"}>Mode</span>
                      <span className="font-mono font-semibold text-[11px] capitalize">
                        {settings.playbackMode === 'voice' ? 'Voice Follow' : 'Manual'}
                      </span>
                    </div>
                    <div className={`flex items-center p-0.5 rounded-lg ${isDark ? 'bg-zinc-800/80' : 'bg-zinc-100'}`}>
                      <button
                        onClick={() => onUpdateSettings?.({ playbackMode: 'manual' })}
                        className={`flex-1 py-1 rounded text-[11px] font-medium transition-all ${
                          settings.playbackMode === 'manual'
                            ? isDark
                              ? 'bg-zinc-700 text-white shadow-xs'
                              : 'bg-white text-zinc-900 shadow-xs'
                            : isDark
                              ? 'text-zinc-400 hover:text-zinc-200'
                              : 'text-zinc-500 hover:text-zinc-900'
                        }`}
                      >
                        Manual
                      </button>
                      <button
                        onClick={() => onUpdateSettings?.({ playbackMode: 'voice', micEnabled: true })}
                        className={`flex-1 py-1 rounded text-[11px] font-medium transition-all ${
                          settings.playbackMode === 'voice'
                            ? isDark
                              ? 'bg-zinc-700 text-white shadow-xs'
                              : 'bg-white text-zinc-900 shadow-xs'
                            : isDark
                              ? 'text-zinc-400 hover:text-zinc-200'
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
                        <span className={isDark ? "text-zinc-400 text-[11px]" : "text-zinc-500 text-[11px]"}>Speed</span>
                        <span className="font-mono font-semibold text-[11px]">{settings.speed} WPM</span>
                      </div>
                      <div className="flex items-center space-x-1.5">
                        <button
                          onClick={() => onUpdateSettings?.({ speed: Math.max(settings.speed - 10, 70) })}
                          className={`p-1 rounded cursor-pointer transition-colors ${
                            isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300' : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                          }`}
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
                          className="w-full accent-blue-600 dark:accent-sky-400 h-1"
                        />
                        <button
                          onClick={() => onUpdateSettings?.({ speed: Math.min(settings.speed + 10, 240) })}
                          className={`p-1 rounded cursor-pointer transition-colors ${
                            isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300' : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                          }`}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Reading Lead (if voice mode) */}
                  {settings.playbackMode === 'voice' && (
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className={isDark ? "text-zinc-400 text-[11px]" : "text-zinc-500 text-[11px]"}>Reading Lead</span>
                        <span className="font-mono font-semibold text-[11px] text-emerald-500">+{settings.leadWords ?? 3} words</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="6"
                        step="1"
                        value={settings.leadWords ?? 3}
                        onChange={(e) => onUpdateSettings?.({ leadWords: Number(e.target.value) })}
                        className="w-full accent-blue-600 dark:accent-sky-400 h-1"
                      />
                    </div>
                  )}

                  {/* Text Size */}
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className={isDark ? "text-zinc-400 text-[11px]" : "text-zinc-500 text-[11px]"}>Text Size</span>
                      <span className="font-mono font-semibold text-[11px]">{settings.fontSize || 18}px</span>
                    </div>
                    <input
                      type="range"
                      min="15"
                      max="28"
                      step="1"
                      value={settings.fontSize || 18}
                      onChange={(e) => onUpdateSettings?.({ fontSize: Number(e.target.value) })}
                      className="w-full accent-blue-600 dark:accent-sky-400 h-1"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* =========================================================================
            2. TEXT READING AREA (Directly at top, scrollable, glowing 2px underline)
               Smoothly reveals with staggered animation once the notch has grown!
            ========================================================================= */}
        <div
          ref={containerRef}
          onWheel={handleWheel}
          className="animate-notch-content no-scrollbar overflow-y-auto select-none transition-all duration-150 flex-1 w-full px-2 relative text-center cursor-default pt-1 pb-2"
          style={{
            maxHeight: '105px',
            lineHeight: settings.lineHeight || 1.45,
            fontSize: `${settings.fontSize || 18}px`,
            letterSpacing: '-0.012em',
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
          }}
        >
          <div className="flex flex-wrap items-baseline justify-center gap-x-[0.28em] gap-y-[0.18em] text-center w-full">
            {words.map((word, idx) => {
              const isPast = idx < activeGroup.startIndex;
              const isInActiveGroup = idx >= activeGroup.startIndex && idx <= activeGroup.endIndex;

              return (
                <span
                  key={idx}
                  ref={isInActiveGroup && idx === activeGroup.startIndex ? activeWordRef : null}
                  className={`prompter-word transition-colors duration-150 ${
                    isInActiveGroup
                      ? isDark
                        ? 'text-white font-bold'
                        : 'text-[#09090b] font-bold'
                      : isPast
                      ? isDark
                        ? 'text-[#d4d4d8] font-medium'
                        : 'text-[#3f3f46] font-medium'
                      : isDark
                        ? 'text-[#71717a] font-normal opacity-45'
                        : 'text-[#9ca3af] font-normal opacity-50'
                  }`}
                >
                  {word}
                  <span className={`prompter-word-line ${isInActiveGroup ? 'active' : ''}`} />
                </span>
              );
            })}
          </div>
        </div>

        {/* =========================================================================
            3. BOTTOM STATUS & WAVEFORM ROW (Compact, clean & animated reveal)
            ========================================================================= */}
        <div className="animate-notch-content flex items-center justify-center w-full h-5 shrink-0 z-20">
          <div
            onClick={handleStatusClick}
            className={`cursor-pointer inline-flex items-center space-x-2 py-0.5 px-2.5 rounded-full transition-all duration-150 active:scale-95 ${
              isDark ? 'hover:bg-zinc-800/80' : 'hover:bg-zinc-100'
            }`}
            title={statusInfo.tooltip}
          >
            {/* Show vertical bars ONLY when microphone is being used */}
            {isVoiceMode && settings.micEnabled !== false && isPlaying && (
              <div className="flex items-center space-x-[2px] h-3">
                <span
                  style={{ height: `${getBarHeight(4, 8)}px` }}
                  className={`w-[2px] rounded-full transition-all duration-75 ${
                    isDark ? 'bg-sky-400' : 'bg-blue-600'
                  }`}
                />
                <span
                  style={{ height: `${getBarHeight(6, 10)}px` }}
                  className={`w-[2px] rounded-full transition-all duration-75 ${
                    isDark ? 'bg-sky-400' : 'bg-blue-600'
                  }`}
                />
                <span
                  style={{ height: `${getBarHeight(9, 12)}px` }}
                  className={`w-[2px] rounded-full transition-all duration-75 ${
                    isDark ? 'bg-sky-400' : 'bg-blue-600'
                  }`}
                />
                <span
                  style={{ height: `${getBarHeight(6, 10)}px` }}
                  className={`w-[2px] rounded-full transition-all duration-75 ${
                    isDark ? 'bg-sky-400' : 'bg-blue-600'
                  }`}
                />
                <span
                  style={{ height: `${getBarHeight(4, 8)}px` }}
                  className={`w-[2px] rounded-full transition-all duration-75 ${
                    isDark ? 'bg-sky-400' : 'bg-blue-600'
                  }`}
                />
              </div>
            )}

            {/* Clean Status Text */}
            <span className={`text-[11px] font-medium tracking-tight select-none ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
              {statusInfo.label}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
