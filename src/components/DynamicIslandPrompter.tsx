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
import { RangeSlider } from './RangeSlider';

interface DynamicIslandPrompterProps {
  script: string;
  settings: PrompterSettings;
  isPreview?: boolean;
  initialPlaying?: boolean;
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
    voiceLatencyMs?: number;
  }) => void;
}

export const DynamicIslandPrompter: React.FC<DynamicIslandPrompterProps> = ({
  script,
  settings,
  isPreview = false,
  initialPlaying,
  onExit,
  onUpdateSettings,
  onStateChange,
}) => {
  const isDark = settings.theme === 'dark';

  const [isPlaying, setIsPlaying] = useState(initialPlaying ?? !isPreview);
  const [currentWordIndex, setCurrentWordIndex] = useState(0);
  const [targetWordIndex, setTargetWordIndex] = useState(0);
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const [isCameraActive, setIsCameraActive] = useState(true);

  // Voice Follow state (audioLevel is driven via DOM refs to avoid 60fps word-list re-renders)
  const waveformBarRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const isSpeakingRef = useRef(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isModelLoaded, setIsModelLoaded] = useState<boolean>(
    () => isPreview || !window.electronAPI?.getVoiceStatus
  );
  const [isLoadingModel, setIsLoadingModel] = useState(false);
  const isLoadingModelRef = useRef(false);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'listening' | 'transcribing' | 'paused' | 'error'>('idle');
  const [matchingStatus, setMatchingStatus] = useState<'waiting' | 'matched' | 'holding' | 'skipped'>('waiting');
  const [lastTranscript, setLastTranscript] = useState('');
  const [matchedText, setMatchedText] = useState('');
  const [voiceLatencyMs, setVoiceLatencyMs] = useState(0);

  // Clean script text and split into words (no hardcoded demo fallback)
  const words = useMemo(() => {
    const raw = script.trim();
    return raw ? raw.split(/\s+/).filter(Boolean) : [];
  }, [script]);

  const totalWords = words.length;

  const wordsWrapperRef = useRef<HTMLDivElement>(null);
  const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);

  // Script Matcher instance
  const scriptMatcherRef = useRef<ScriptMatcher>(new ScriptMatcher(script));
  useEffect(() => {
    scriptMatcherRef.current.setScript(script);
  }, [script]);

  // Audio capture & decoupled spoken-word cursor refs
  const audioCaptureRef = useRef<AudioCapture | null>(null);
  const currentWordIndexRef = useRef(currentWordIndex);
  currentWordIndexRef.current = currentWordIndex;
  const spokenWordIndexRef = useRef(0);

  // Keep reading lead target in sync if user adjusts leadWords mid-session
  useEffect(() => {
    if (settings.playbackMode === 'voice' && hasMatchedSpeechRef.current && totalWords > 0) {
      const lead = Math.max(0, settings.leadWords ?? 3);
      const nextTarget = Math.min(totalWords - 1, spokenWordIndexRef.current + lead);
      targetWordIndexRef.current = nextTarget;
      setTargetWordIndex(nextTarget);
    }
  }, [settings.leadWords, settings.playbackMode, totalWords]);

  // Words per minute timing for Manual mode
  const msPerWord = Math.max((60 / Math.max(settings.speed, 60)) * 1000, 150);

  const containerRef = useRef<HTMLDivElement>(null);

  // Manual scroll tracking with auto-scroll back
  const isUserScrollingRef = useRef(false);
  const [_isUserScrolling, setIsUserScrolling] = useState(false);
  const scrollResumeTimerRef = useRef<number | null>(null);

  // Sub-pixel smooth RAF sweep & GPU translate3d scroll engine refs
  const floatIndexRef = useRef(0);
  const prevAppliedWordRef = useRef(-1);
  const hasMatchedSpeechRef = useRef(false);
  const floatScrollTopRef = useRef(0);
  const userWheelOffsetRef = useRef(0);
  const isPlayingRef = useRef(isPlaying);
  const targetWordIndexRef = useRef(targetWordIndex);
  const msPerWordRef = useRef(msPerWord);
  const playbackModeRef = useRef(settings.playbackMode);
  const totalWordsRef = useRef(totalWords);
  const isMountedRef = useRef(true);
  const settingsRef = useRef(settings);
  const onUpdateSettingsRef = useRef(onUpdateSettings);
  const onStateChangeRef = useRef(onStateChange);

  settingsRef.current = settings;
  onUpdateSettingsRef.current = onUpdateSettings;
  onStateChangeRef.current = onStateChange;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (scrollResumeTimerRef.current !== null) {
        window.clearTimeout(scrollResumeTimerRef.current);
        scrollResumeTimerRef.current = null;
      }
    };
  }, []);

  // Cached line layout metrics so 120fps tick() performs ZERO DOM layout reads
  const lineMetricsRef = useRef<{
    maxScroll: number;
    lineStart: number[];
    lineLen: number[];
    curIdeal: number[];
    nextIdeal: number[];
  }>({
    maxScroll: 0,
    lineStart: [],
    lineLen: [],
    curIdeal: [],
    nextIdeal: [],
  });

  const measureLineMetrics = useCallback(() => {
    const container = containerRef.current;
    const wrapper = wordsWrapperRef.current;
    const total = wordRefs.current.length;
    if (!container || !wrapper || total === 0) return;

    const maxScroll = Math.max(0, wrapper.scrollHeight - (container.clientHeight - 16));
    const lineStartArr = new Array<number>(total);
    const lineLenArr = new Array<number>(total);
    const curIdealArr = new Array<number>(total);
    const nextIdealArr = new Array<number>(total);
    const anchorOffset = 8;
    const idealScroll = (top: number) => Math.max(0, top - anchorOffset);

    let i = 0;
    const lines: { start: number; end: number; top: number }[] = [];
    while (i < total) {
      const el = wordRefs.current[i];
      if (!el) {
        i++;
        continue;
      }
      const lineTop = el.offsetTop;
      const start = i;
      while (i + 1 < total) {
        const nextEl = wordRefs.current[i + 1];
        if (!nextEl || Math.abs(nextEl.offsetTop - lineTop) > 6) break;
        i++;
      }
      lines.push({ start, end: i, top: lineTop });
      i++;
    }

    for (let l = 0; l < lines.length; l++) {
      const line = lines[l];
      const nextLine = l + 1 < lines.length ? lines[l + 1] : null;
      const curIdeal = idealScroll(line.top);
      const nextIdeal = nextLine ? idealScroll(nextLine.top) : curIdeal;
      const len = line.end - line.start + 1;
      for (let w = line.start; w <= line.end; w++) {
        lineStartArr[w] = line.start;
        lineLenArr[w] = len;
        curIdealArr[w] = curIdeal;
        nextIdealArr[w] = nextIdeal;
      }
    }

    lineMetricsRef.current = {
      maxScroll,
      lineStart: lineStartArr,
      lineLen: lineLenArr,
      curIdeal: curIdealArr,
      nextIdeal: nextIdealArr,
    };
  }, []);

  const wordWeights = useMemo(
    () => words.map((w) => Math.max(0.55, Math.min(1.85, (w.length + 2) / 7))),
    [words]
  );
  const wordWeightsRef = useRef(wordWeights);

  isPlayingRef.current = isPlaying;
  targetWordIndexRef.current = targetWordIndex;
  msPerWordRef.current = msPerWord;
  playbackModeRef.current = settings.playbackMode;
  totalWordsRef.current = totalWords;
  wordWeightsRef.current = wordWeights;

  // Measure line layout metrics whenever typography/dimensions/script change
  useEffect(() => {
    const raf = requestAnimationFrame(() => measureLineMetrics());
    const container = containerRef.current;
    let ro: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measureLineMetrics());
      ro.observe(container);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [
    words,
    settings.fontSize,
    settings.fontFamily,
    settings.fontWeight,
    settings.textAlign,
    settings.lineHeight,
    settings.width,
    settings.height,
    measureLineMetrics,
  ]);

  // Apply spoken / sweeping / upcoming classes directly to DOM word spans without React re-renders
  const syncWordDomClasses = useCallback((activeIdx: number, frac: number, total: number) => {
    const prevIdx = prevAppliedWordRef.current;
    // If jumped backward or large jump, resync all words cleanly
    if (prevIdx === -1 || Math.abs(activeIdx - prevIdx) > 1) {
      for (let i = 0; i < total; i++) {
        const el = wordRefs.current[i];
        if (!el) continue;
        if (i < activeIdx) {
          el.classList.add('is-spoken');
          el.classList.remove('is-sweeping');
          el.style.removeProperty('--word-wipe');
        } else if (i === activeIdx) {
          el.classList.remove('is-spoken');
          el.classList.add('is-sweeping');
          el.style.setProperty('--word-wipe', `${(frac * 100).toFixed(1)}%`);
        } else {
          el.classList.remove('is-spoken', 'is-sweeping');
          el.style.removeProperty('--word-wipe');
        }
      }
      prevAppliedWordRef.current = activeIdx;
      return;
    }

    if (activeIdx > prevIdx) {
      const prevEl = wordRefs.current[prevIdx];
      if (prevEl) {
        prevEl.classList.remove('is-sweeping');
        prevEl.classList.add('is-spoken');
        prevEl.style.removeProperty('--word-wipe');
      }
      prevAppliedWordRef.current = activeIdx;
    }

    const activeEl = wordRefs.current[activeIdx];
    if (activeEl) {
      if (frac >= 0.995 && activeIdx >= total - 1) {
        activeEl.classList.remove('is-sweeping');
        activeEl.classList.add('is-spoken');
        activeEl.style.removeProperty('--word-wipe');
      } else {
        activeEl.classList.remove('is-spoken');
        activeEl.classList.add('is-sweeping');
        activeEl.style.setProperty('--word-wipe', `${(Math.min(1, Math.max(0, frac)) * 100).toFixed(1)}%`);
      }
    }
  }, []);

  // Re-apply word DOM state when script or theme changes
  useEffect(() => {
    prevAppliedWordRef.current = -1;
    const clamped = Math.min(Math.max(0, floatIndexRef.current), Math.max(0, totalWords - 0.001));
    const idx = Math.floor(clamped);
    syncWordDomClasses(idx, clamped - idx, totalWords);
  }, [words, isDark, totalWords, syncWordDomClasses]);

  // 60/120fps unified alphabet-sweep & continuous scroll animation loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const total = totalWordsRef.current;
      if (total > 0) {
        if (isPlayingRef.current) {
          if (playbackModeRef.current === 'manual') {
            const curIdx = Math.min(total - 1, Math.floor(floatIndexRef.current));
            const weight = wordWeightsRef.current[curIdx] || 1;
            const wordsPerSec = 1000 / (msPerWordRef.current * weight);
            const nextFloat = floatIndexRef.current + wordsPerSec * dt;

            if (nextFloat >= total - 0.01) {
              floatIndexRef.current = total - 0.001;
              if (currentWordIndexRef.current !== total - 1) {
                currentWordIndexRef.current = total - 1;
                setCurrentWordIndex(total - 1);
              }
              setIsPlaying(false);
            } else {
              floatIndexRef.current = nextFloat;
              // Track word index silently in ref during active playback to avoid mid-animation React/IPC hitches
              currentWordIndexRef.current = Math.floor(nextFloat);
            }
          } else {
            // Voice follow mode: sweep smoothly across letters toward confirmed target word
            const updateMs = Math.max(50, Math.min(1000, settingsRef.current.updateSpeed ?? 150));
            const speedScale = Math.max(0.55, Math.min(2.6, 220 / updateMs));

            let targetFloat = hasMatchedSpeechRef.current
              ? Math.min(total - 0.001, targetWordIndexRef.current + 0.995)
              : 0;

            // Optional gentle coasting when pauseOnSilence is disabled
            if (
              settingsRef.current.pauseOnSilence === false &&
              hasMatchedSpeechRef.current &&
              !isSpeakingRef.current
            ) {
              const leashMax = Math.min(
                total - 0.001,
                spokenWordIndexRef.current + Math.max(2, (settingsRef.current.leadWords ?? 3) + 3)
              );
              if (floatIndexRef.current < leashMax) {
                const coastWordsPerSec = (1000 / msPerWordRef.current) * 0.55;
                targetFloat = Math.min(leashMax, Math.max(targetFloat, floatIndexRef.current + coastWordsPerSec * dt));
              }
            }

            if (floatIndexRef.current < targetFloat) {
              const remaining = targetFloat - floatIndexRef.current;
              const sweepRate = Math.max(2.8, Math.min(16, remaining * 5.2)) * speedScale;
              floatIndexRef.current = Math.min(targetFloat, floatIndexRef.current + sweepRate * dt);
            } else if (hasMatchedSpeechRef.current && floatIndexRef.current > targetFloat + 0.5) {
              // Smoothly glide backward on confirmed re-read re-sync
              const excess = floatIndexRef.current - targetFloat;
              const backRate = Math.max(4, Math.min(16, excess * 6)) * speedScale;
              floatIndexRef.current = Math.max(targetFloat, floatIndexRef.current - backRate * dt);
            }

            const newInt = Math.min(total - 1, Math.floor(floatIndexRef.current));
            currentWordIndexRef.current = newInt;
            if (newInt >= total - 1 && spokenWordIndexRef.current >= total - 1) {
              setCurrentWordIndex(total - 1);
            }
          }
        }

        const clampedFloat = Math.min(total - 0.001, Math.max(0, floatIndexRef.current));
        const activeIdx = Math.floor(clampedFloat);
        const wordFrac = clampedFloat - activeIdx;
        syncWordDomClasses(activeIdx, wordFrac, total);

        const wrapper = wordsWrapperRef.current;
        if (wrapper) {
          const m = lineMetricsRef.current;
          const maxScroll = m.maxScroll;
          let clampedTarget = 0;

          if (isUserScrollingRef.current) {
            clampedTarget = Math.min(maxScroll, Math.max(0, userWheelOffsetRef.current));
          } else {
            const lineStart = m.lineStart[activeIdx] ?? 0;
            const lineLen = m.lineLen[activeIdx] ?? 1;
            const curIdeal = m.curIdeal[activeIdx] ?? 0;
            const nextIdeal = m.nextIdeal[activeIdx] ?? curIdeal;
            const progressInLine = Math.min(
              1,
              Math.max(0, (activeIdx - lineStart + wordFrac) / lineLen)
            );
            const targetScroll = curIdeal + (nextIdeal - curIdeal) * progressInLine;
            clampedTarget = Math.min(maxScroll, Math.max(0, targetScroll));
            userWheelOffsetRef.current = clampedTarget;
          }

          const diff = clampedTarget - floatScrollTopRef.current;
          if (Math.abs(diff) < 0.08) {
            floatScrollTopRef.current = clampedTarget;
          } else {
            const smoothRate = isUserScrollingRef.current
              ? 14
              : playbackModeRef.current === 'manual'
                ? 10
                : 7.5;
            const alpha = 1 - Math.exp(-smoothRate * dt);
            floatScrollTopRef.current += diff * alpha;
          }

          wrapper.style.transform = `translate3d(0, ${(-floatScrollTopRef.current).toFixed(2)}px, 0)`;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [syncWordDomClasses]);

  // Keep wordRefs array clean
  useEffect(() => {
    wordRefs.current = wordRefs.current.slice(0, words.length);
  }, [words.length]);

  // Handle user mouse wheel or trackpad scroll inside the teleprompter
  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    const wrapper = wordsWrapperRef.current;
    if (container && wrapper) {
      const maxScroll = Math.max(0, wrapper.scrollHeight - (container.clientHeight - 16));
      if (!isUserScrollingRef.current) {
        userWheelOffsetRef.current = floatScrollTopRef.current;
      }
      userWheelOffsetRef.current = Math.max(
        0,
        Math.min(maxScroll, userWheelOffsetRef.current + e.deltaY * 0.65)
      );
    }

    isUserScrollingRef.current = true;
    setIsUserScrolling(true);

    if (scrollResumeTimerRef.current !== null) {
      window.clearTimeout(scrollResumeTimerRef.current);
    }

    // When scrolling stops for 1.8s, smoothly glide back to the active word
    scrollResumeTimerRef.current = window.setTimeout(() => {
      isUserScrollingRef.current = false;
      setIsUserScrolling(false);
      scrollResumeTimerRef.current = null;
    }, 1800);
  }, []);

  // Direct DOM bar height updater (zero React re-renders on audio metering ticks)
  const updateWaveformBars = useCallback((lvl: number, speakingOverride?: boolean) => {
    const speakingNow = speakingOverride !== undefined ? speakingOverride : isSpeakingRef.current;
    const multipliers = [5, 9, 13, 15, 13, 9, 5];
    const baseHeights = [4, 6, 8, 10, 8, 6, 4];
    for (let i = 0; i < multipliers.length; i++) {
      const bar = waveformBarRefs.current[i];
      if (!bar) continue;
      const h = speakingNow
        ? Math.min(14, Math.max(4, Math.round(baseHeights[i] * 0.55 + lvl * multipliers[i])))
        : baseHeights[i];
      bar.style.height = `${h}px`;
    }
  }, []);

  // Ensure local streaming voice engine is loaded (auto-starts cleanly if needed)
  useEffect(() => {
    if (isPreview || settings.playbackMode !== 'voice' || !window.electronAPI?.getVoiceStatus) {
      setIsModelLoaded(true);
      return;
    }
    let cancelled = false;
    window.electronAPI
      .getVoiceStatus()
      .then(async (st) => {
        if (cancelled) return;
        if (st?.running) {
          setIsModelLoaded(true);
          return;
        }
        if (st?.available && window.electronAPI?.startVoiceEngine && !isLoadingModelRef.current) {
          isLoadingModelRef.current = true;
          setIsLoadingModel(true);
          try {
            const res = await window.electronAPI.startVoiceEngine();
            if (!cancelled) {
              setIsModelLoaded(Boolean(res?.success));
              if (!res?.success) setVoiceStatus('error');
            }
          } catch {
            if (!cancelled) {
              setIsModelLoaded(false);
              setVoiceStatus('error');
            }
          } finally {
            isLoadingModelRef.current = false;
            if (!cancelled) setIsLoadingModel(false);
          }
        } else {
          setIsModelLoaded(false);
        }
      })
      .catch(() => {
        if (!cancelled) setIsModelLoaded(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isPreview, settings.playbackMode]);

  // Subscribe to streaming Zipformer2 + Silero VAD events from main process
  useEffect(() => {
    if (
      isPreview ||
      totalWords === 0 ||
      settings.playbackMode !== 'voice' ||
      settings.micEnabled === false ||
      !isModelLoaded ||
      !isPlaying ||
      !window.electronAPI?.onVoiceEvent
    ) {
      return;
    }

    const unsub = window.electronAPI.onVoiceEvent((ev) => {
      if (!isMountedRef.current || !isPlayingRef.current) return;

      if (ev.type === 'speech-state') {
        isSpeakingRef.current = ev.isSpeaking;
        setIsSpeaking(ev.isSpeaking);
        setVoiceStatus(ev.isSpeaking ? 'listening' : 'idle');
        if (!ev.isSpeaking) updateWaveformBars(0, false);
        return;
      }

      if (ev.type === 'transcript' && ev.text) {
        const text = ev.text.trim();
        if (!text) return;

        isSpeakingRef.current = ev.isSpeaking;
        setIsSpeaking(ev.isSpeaking);
        setLastTranscript(text);
        if (typeof ev.latencyMs === 'number') {
          setVoiceLatencyMs(ev.latencyMs);
        }

        const allowSkip = settingsRef.current.autoSkipAhead !== false;
        const matchResult = scriptMatcherRef.current.matchStreaming(
          ev.utteranceId ?? 0,
          text,
          spokenWordIndexRef.current,
          {
            autoSkipAhead: allowSkip,
            isEndpoint: ev.isEndpoint,
          }
        );
        setMatchingStatus(matchResult.status);

        if (matchResult.status === 'matched' || (matchResult.status === 'skipped' && allowSkip)) {
          if (isUserScrollingRef.current) {
            if (scrollResumeTimerRef.current !== null) {
              window.clearTimeout(scrollResumeTimerRef.current);
              scrollResumeTimerRef.current = null;
            }
            isUserScrollingRef.current = false;
            setIsUserScrolling(false);
          }

          // Update true spoken cursor independently of visual reading lead
          spokenWordIndexRef.current = matchResult.newWordIndex;

          const lead = Math.max(0, settingsRef.current.leadWords ?? 3);
          const offsetTarget = Math.min(totalWords - 1, matchResult.newWordIndex + lead);
          hasMatchedSpeechRef.current = true;
          targetWordIndexRef.current = offsetTarget;
          setTargetWordIndex(offsetTarget);
          setMatchedText(matchResult.matchedText);
        }

        setVoiceStatus(ev.isSpeaking ? 'listening' : 'idle');
      }
    });

    return () => {
      unsub?.();
    };
  }, [isPreview, totalWords, settings.playbackMode, settings.micEnabled, isModelLoaded, isPlaying, updateWaveformBars]);

  // Voice Follow Audio Capture Lifecycle (streams 64ms 16kHz PCM frames via AudioWorklet)
  useEffect(() => {
    if (
      isPreview ||
      totalWords === 0 ||
      settings.playbackMode !== 'voice' ||
      settings.micEnabled === false ||
      !isModelLoaded ||
      !isPlaying
    ) {
      if (audioCaptureRef.current) {
        audioCaptureRef.current.stop();
        audioCaptureRef.current = null;
      }
      isSpeakingRef.current = false;
      updateWaveformBars(0, false);
      setIsSpeaking(false);
      setVoiceStatus(settings.micEnabled === false || !isModelLoaded ? 'idle' : 'paused');
      return;
    }

    const capture = new AudioCapture({
      onAudioLevel: (lvl) => updateWaveformBars(lvl),
      onAudioSamples: (samples16k) => {
        window.electronAPI?.sendAudioChunk?.(samples16k);
      },
      onError: (errMsg) => {
        console.error('[AudioCapture Error]:', errMsg);
        setVoiceStatus('error');
      },
    });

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
  }, [isPreview, totalWords, settings.playbackMode, settings.micEnabled, isModelLoaded, isPlaying, settings.audioDeviceId, updateWaveformBars]);

  // Notify parent of meaningful state changes (excludes high-frequency audioLevel)
  useEffect(() => {
    const progress = totalWords > 0 ? (currentWordIndex + 1) / totalWords : 0;
    onStateChangeRef.current?.({
      isPlaying,
      currentWordIndex,
      totalWords,
      progress,
      isSpeaking,
      voiceStatus,
      matchingStatus,
      lastTranscript,
      matchedText,
      voiceLatencyMs,
    });
  }, [
    isPlaying,
    currentWordIndex,
    totalWords,
    isSpeaking,
    voiceStatus,
    matchingStatus,
    lastTranscript,
    matchedText,
    voiceLatencyMs,
  ]);

  const handleExit = useCallback(() => {
    if (audioCaptureRef.current) {
      audioCaptureRef.current.stop();
      audioCaptureRef.current = null;
    }
    isSpeakingRef.current = false;
    updateWaveformBars(0, false);
    setIsSpeaking(false);
    onExit?.();
  }, [onExit, updateWaveformBars]);

  const jumpToWord = useCallback((idx: number) => {
    const clamped = Math.max(0, Math.min(totalWords - 1, idx));
    isUserScrollingRef.current = false;
    setIsUserScrolling(false);
    hasMatchedSpeechRef.current = clamped > 0;
    floatIndexRef.current = clamped;
    spokenWordIndexRef.current = clamped;
    currentWordIndexRef.current = clamped;
    targetWordIndexRef.current = clamped;
    setCurrentWordIndex(clamped);
    setTargetWordIndex(clamped);
    scriptMatcherRef.current.reset();
    window.electronAPI?.resetVoiceStream?.();
    syncWordDomClasses(clamped, 0, totalWords);
  }, [totalWords, syncWordDomClasses]);

  const handleRestart = useCallback(() => {
    isUserScrollingRef.current = false;
    setIsUserScrolling(false);
    hasMatchedSpeechRef.current = false;
    floatIndexRef.current = 0;
    userWheelOffsetRef.current = 0;
    spokenWordIndexRef.current = 0;
    currentWordIndexRef.current = 0;
    targetWordIndexRef.current = 0;
    setCurrentWordIndex(0);
    setTargetWordIndex(0);
    setIsPlaying(false);
    setMatchingStatus('waiting');
    setLastTranscript('');
    setMatchedText('');
    scriptMatcherRef.current.reset();
    window.electronAPI?.resetVoiceStream?.();
    syncWordDomClasses(0, 0, totalWords);
  }, [totalWords, syncWordDomClasses]);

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
        jumpToWord(currentWordIndexRef.current + 5);
      } else if (e.code === 'ArrowUp' || e.code === 'ArrowLeft') {
        e.preventDefault();
        jumpToWord(currentWordIndexRef.current - 5);
      } else if (e.code === 'Escape') {
        e.preventDefault();
        handleExit();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleExit, handleRestart, jumpToWord]);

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
          isSpeakingRef.current = false;
          updateWaveformBars(0, false);
          setIsSpeaking(false);
        } else if (action === 'restart') {
          handleRestart();
        } else if (action === 'speed-up') {
          onUpdateSettingsRef.current?.({
            speed: Math.min((settingsRef.current.speed || 185) + 10, 280),
          });
        } else if (action === 'speed-down') {
          onUpdateSettingsRef.current?.({
            speed: Math.max((settingsRef.current.speed || 185) - 10, 60),
          });
        }
      });
      return unsub;
    }
  }, [handleRestart, updateWaveformBars]);

  const isVoiceMode = settings.playbackMode === 'voice';

  // Resolve current prompter status info (label, subtext, tooltips)
  const statusInfo = useMemo<PrompterStatusInfo>(() => {
    return resolvePrompterStatus({
      isPlaying,
      isVoiceMode,
      micEnabled: settings.micEnabled,
      modelLoaded: isPreview ? true : isModelLoaded,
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
    isPreview,
    settings.micEnabled,
    settings.speed,
    isModelLoaded,
    isSpeaking,
    voiceStatus,
    matchingStatus,
    currentWordIndex,
    totalWords,
    matchedText,
  ]);

  const handleStatusClick = useCallback(async () => {
    if (totalWords === 0) {
      handleExit();
      return;
    }

    // If completed, clicking restarts playback
    if (currentWordIndex >= totalWords - 1) {
      handleRestart();
      setIsPlaying(true);
      return;
    }

    // If voice engine is not loaded yet, load it on demand
    if (isVoiceMode && !isModelLoaded && !isPreview && window.electronAPI?.startVoiceEngine) {
      if (isLoadingModelRef.current) return;
      isLoadingModelRef.current = true;
      setIsLoadingModel(true);
      try {
        const res = await window.electronAPI.startVoiceEngine();
        if (res?.success && isMountedRef.current) {
          setIsModelLoaded(true);
          setIsPlaying(true);
        }
      } finally {
        isLoadingModelRef.current = false;
        if (isMountedRef.current) setIsLoadingModel(false);
      }
      return;
    }

    // If microphone was muted in voice mode, clicking status unmutes it
    if (isVoiceMode && settings.micEnabled === false) {
      onUpdateSettings?.({ micEnabled: true });
      return;
    }

    // Otherwise toggle play / pause
    setIsPlaying((p) => !p);
  }, [
    totalWords,
    currentWordIndex,
    isVoiceMode,
    isModelLoaded,
    isPreview,
    isLoadingModel,
    settings.micEnabled,
    handleExit,
    handleRestart,
    onUpdateSettings,
  ]);

  // Compute dynamic transparency & alpha (default 96% opacity -> 4% transparency)
  const opacityVal = Math.min(100, Math.max(25, settings.opacity ?? 96));
  const alpha = opacityVal / 100;
  const transparencyPercent = 100 - opacityVal;

  const fontFamilyMap: Record<string, string> = {
    'plus-jakarta': "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
    geist: "'Geist', -apple-system, BlinkMacSystemFont, sans-serif",
    inter: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
    system: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  };
  const resolvedFontFamily = fontFamilyMap[settings.fontFamily || 'plus-jakarta'] || fontFamilyMap['plus-jakarta'];
  const resolvedFontWeight = settings.fontWeight || 600;
  const resolvedTextAlign = settings.textAlign || 'left';
  const alignClasses =
    resolvedTextAlign === 'center'
      ? 'justify-center text-center'
      : resolvedTextAlign === 'right'
        ? 'justify-end text-right'
        : 'justify-start text-left';

  // Expand overlay window bounds cleanly while the settings dropdown is open
  useEffect(() => {
    if (isPreview) return;
    window.electronAPI?.setOverlayExpanded?.(showSettingsPopover);
    return () => {
      window.electronAPI?.setOverlayExpanded?.(false);
    };
  }, [showSettingsPopover, isPreview]);

  return (
    <div className={`relative flex flex-col items-center justify-start select-none ${isPreview ? 'w-auto' : 'w-full h-full'}`}>
      {/* 
        Outer group + relative wrapper keeps the rounded notch card clipped cleanly
        while letting the settings dropdown float below it without overflow clipping.
      */}
      <div
        onMouseLeave={() => {
          setShowSettingsPopover(false);
        }}
        className="group relative flex flex-col items-center"
        style={{
          width: isPreview ? `${settings.width || 560}px` : '100%',
          maxWidth: '100%',
        }}
      >
        <div
          className={`relative overflow-hidden flex flex-col justify-between animate-notch-entrance w-full ${
            isDark ? 'text-white' : 'text-zinc-900'
          }`}
          style={{
            height: `${settings.height || 152}px`,
            backgroundColor: isDark ? `rgba(11, 11, 14, ${alpha})` : `rgba(255, 255, 255, ${alpha})`,
            borderTopLeftRadius: '0px',
            borderTopRightRadius: '0px',
            borderBottomLeftRadius: '32px',
            borderBottomRightRadius: '32px',
            boxShadow: isDark
              ? `0 12px 28px -4px rgba(0, 0, 0, ${0.8 * alpha})`
              : `0 10px 28px -6px rgba(0, 0, 0, ${0.14 * alpha})`,
          }}
        >
        {/* =========================================================================
            1. TOP CONTROLS OVERLAY (Hidden at rest so text sits right below webcam)
            ========================================================================= */}
        <div
          className={`absolute top-0 inset-x-0 h-8 px-3.5 pt-1 flex items-center justify-between z-30 transition-all duration-200 ${
            showSettingsPopover
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
          }`}
          style={{
            background: isDark
              ? 'linear-gradient(180deg, rgba(11, 11, 14, 0.94) 0%, rgba(11, 11, 14, 0.72) 72%, rgba(11, 11, 14, 0) 100%)'
              : 'linear-gradient(180deg, rgba(255, 255, 255, 0.96) 0%, rgba(255, 255, 255, 0.78) 72%, rgba(255, 255, 255, 0) 100%)',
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
            <X className="w-3.5 h-3.5 stroke-[2] text-current" />
          </button>

          {/* Right: Camera, Mic mode, Settings */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => setIsCameraActive(!isCameraActive)}
              className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer active:scale-95 ${
                isCameraActive
                  ? isDark
                    ? 'text-zinc-400 hover:text-white hover:bg-zinc-800/80'
                    : 'text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100/90'
                  : isDark
                    ? 'text-zinc-600'
                    : 'text-zinc-300'
              }`}
              title="Camera status"
            >
              <Video className="w-3.5 h-3.5 stroke-[1.8]" />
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
                    ? 'text-sky-400 hover:bg-sky-950/60'
                    : 'text-blue-600 hover:bg-blue-50/90'
                  : isDark
                    ? 'text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800/80'
                    : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100/90'
              }`}
              title={isVoiceMode && settings.micEnabled !== false ? 'Voice Follow Active' : 'Enable Voice Follow'}
            >
              <Mic className="w-3.5 h-3.5 stroke-[1.9]" />
            </button>

            {/* Settings Quick Tuning Dropdown Toggle */}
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
          </div>
        </div>

        {/* =========================================================================
            2. TEXT READING AREA (Sits close to top/webcam; top controls appear on hover)
            ========================================================================= */}
        <div
          ref={containerRef}
          onWheel={handleWheel}
          className={`animate-notch-content overflow-hidden select-none flex-1 min-h-0 w-full px-7 relative cursor-default ${
            resolvedTextAlign === 'center' ? 'text-center' : resolvedTextAlign === 'right' ? 'text-right' : 'text-left'
          }`}
          style={{
            paddingTop: '8px',
            paddingBottom: '12px',
            fontFamily: resolvedFontFamily,
            fontWeight: resolvedFontWeight,
            lineHeight: settings.lineHeight || 1.45,
            fontSize: `${settings.fontSize || 19}px`,
            letterSpacing: '-0.014em',
            maskImage: 'linear-gradient(to bottom, transparent 0%, black 4%, black 85%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 4%, black 85%, transparent 100%)',
          }}
        >
          {words.length > 0 ? (
            <div
              ref={wordsWrapperRef}
              className={`relative flex flex-wrap items-baseline gap-x-[0.38em] gap-y-[0.14em] w-full will-change-transform ${alignClasses}`}
            >
              {words.map((word, idx) => (
                <span
                  key={idx}
                  ref={(el) => {
                    wordRefs.current[idx] = el;
                  }}
                  data-word={word}
                  onClick={() => jumpToWord(idx)}
                  className="prompter-word"
                >
                  {word}
                </span>
              ))}
            </div>
          ) : (
            <div className="w-full h-full flex items-center justify-center text-center px-4">
              <span className={`text-sm font-medium ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                No script text — press Esc to write or paste your script
              </span>
            </div>
          )}
        </div>

        {/* =========================================================================
            3. BOTTOM STATUS & WAVEFORM ROW (Compact, clean & animated reveal)
            ========================================================================= */}
        <div className="animate-notch-content flex items-center justify-center w-full h-7 pb-1 shrink-0 z-20">
          <div
            onClick={handleStatusClick}
            className={`cursor-pointer inline-flex items-center space-x-2 py-0.5 px-2.5 rounded-full transition-colors duration-150 active:scale-95 ${
              isDark ? 'hover:bg-zinc-800/80' : 'hover:bg-zinc-100/80'
            }`}
            title={statusInfo.tooltip}
          >
            {/* Show vertical bars ONLY when microphone is being used */}
            {isVoiceMode && settings.micEnabled !== false && isPlaying && (
              <div className="flex items-center space-x-[2.5px] h-3.5">
                {[4, 6, 9, 11, 9, 6, 4].map((defaultH, i) => (
                  <span
                    key={i}
                    ref={(el) => {
                      waveformBarRefs.current[i] = el;
                    }}
                    style={{ height: `${defaultH}px` }}
                    className={`w-[2px] rounded-full transition-[height] duration-75 ${
                      isDark ? 'bg-sky-400' : 'bg-blue-600'
                    }`}
                  />
                ))}
              </div>
            )}

            {/* Clean Status Text */}
            <span className={`text-[11px] font-medium tracking-tight select-none ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              {isLoadingModel ? 'Starting voice engine...' : statusInfo.label}
            </span>
          </div>
        </div>
        </div>

        {/* =========================================================================
            4. FLOATING QUICK TUNING DROPDOWN (Renders outside card clip)
            ========================================================================= */}
        {showSettingsPopover && (
          <div
            className={`absolute right-3 top-8 w-60 rounded-2xl p-3.5 z-50 text-xs space-y-3 ${
              isDark ? 'bg-[#18181c] text-zinc-100' : 'bg-white text-zinc-900'
            }`}
            style={{
              boxShadow: isDark
                ? '0 16px 36px -6px rgba(0, 0, 0, 0.85)'
                : '0 14px 32px -6px rgba(15, 23, 42, 0.18)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className={`flex-1 inline-flex items-center p-0.5 rounded-xl ${isDark ? 'bg-zinc-800/90' : 'bg-[#eceef2]'}`}>
                <button
                  onClick={() => onUpdateSettings?.({ playbackMode: 'manual' })}
                  className={`flex-1 py-1 rounded-lg text-[11px] font-medium transition-all cursor-pointer ${
                    settings.playbackMode === 'manual'
                      ? isDark
                        ? 'bg-[#323238] text-white shadow-xs'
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
                  className={`flex-1 py-1 rounded-lg text-[11px] font-medium transition-all cursor-pointer inline-flex items-center justify-center gap-1 ${
                    settings.playbackMode === 'voice'
                      ? isDark
                        ? 'bg-[#323238] text-white shadow-xs'
                        : 'bg-white text-zinc-900 shadow-xs'
                      : isDark
                        ? 'text-zinc-400 hover:text-zinc-200'
                        : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                >
                  <span>Voice</span>
                  <span
                    className={`px-1.5 py-[0.5px] rounded-full text-[8px] font-semibold uppercase tracking-wider leading-tight ${
                      isDark
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'bg-blue-500/12 text-blue-600'
                    }`}
                  >
                    Beta
                  </span>
                </button>
              </div>

              <button
                onClick={() => onUpdateSettings?.({ theme: isDark ? 'light' : 'dark' })}
                className={`p-1.5 rounded-xl transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-700'
                    : 'bg-[#eceef2] text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200'
                }`}
                title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              >
                {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
            </div>

            {settings.playbackMode === 'manual' ? (
              <div>
                <div className="flex justify-between mb-1.5">
                  <span className={isDark ? 'text-zinc-400 text-[11px]' : 'text-zinc-500 text-[11px]'}>Speed</span>
                  <span className="font-mono font-semibold text-[11px]">{settings.speed} WPM</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onUpdateSettings?.({ speed: Math.max(settings.speed - 10, 60) })}
                    className={`p-1 rounded-lg cursor-pointer transition-colors ${
                      isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300' : 'bg-[#f2f3f6] hover:bg-zinc-200 text-zinc-700'
                    }`}
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <RangeSlider
                    min={60}
                    max={280}
                    step={5}
                    value={settings.speed}
                    onChange={(e) => onUpdateSettings?.({ speed: Number(e.target.value) })}
                    className="w-full"
                  />
                  <button
                    onClick={() => onUpdateSettings?.({ speed: Math.min(settings.speed + 10, 280) })}
                    className={`p-1 rounded-lg cursor-pointer transition-colors ${
                      isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300' : 'bg-[#f2f3f6] hover:bg-zinc-200 text-zinc-700'
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex justify-between mb-1.5">
                  <span className={isDark ? 'text-zinc-400 text-[11px]' : 'text-zinc-500 text-[11px]'}>Reading Lead</span>
                  <span className="font-mono font-semibold text-[11px]">+{settings.leadWords ?? 3} words</span>
                </div>
                <RangeSlider
                  min={0}
                  max={6}
                  step={1}
                  value={settings.leadWords ?? 3}
                  onChange={(e) => onUpdateSettings?.({ leadWords: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            )}

            <div>
              <div className="flex justify-between mb-1.5">
                <span className={isDark ? 'text-zinc-400 text-[11px]' : 'text-zinc-500 text-[11px]'}>Text Size</span>
                <span className="font-mono font-semibold text-[11px]">{settings.fontSize || 19}px</span>
              </div>
              <RangeSlider
                min={14}
                max={28}
                step={1}
                value={settings.fontSize || 19}
                onChange={(e) => onUpdateSettings?.({ fontSize: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="flex justify-between mb-1.5">
                  <span className={isDark ? 'text-zinc-400 text-[11px]' : 'text-zinc-500 text-[11px]'}>Width</span>
                  <span className="font-mono font-semibold text-[11px]">{settings.width || 560}</span>
                </div>
                <RangeSlider
                  min={420}
                  max={760}
                  step={10}
                  value={settings.width || 560}
                  onChange={(e) => onUpdateSettings?.({ width: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
              <div>
                <div className="flex justify-between mb-1.5">
                  <span className={isDark ? 'text-zinc-400 text-[11px]' : 'text-zinc-500 text-[11px]'}>Height</span>
                  <span className="font-mono font-semibold text-[11px]">{settings.height || 152}</span>
                </div>
                <RangeSlider
                  min={120}
                  max={240}
                  step={4}
                  value={settings.height || 152}
                  onChange={(e) => onUpdateSettings?.({ height: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between mb-1.5">
                <span className={isDark ? 'text-zinc-400 text-[11px]' : 'text-zinc-500 text-[11px]'}>Transparency</span>
                <span className="font-mono font-semibold text-[11px]">{transparencyPercent}%</span>
              </div>
              <RangeSlider
                min={0}
                max={75}
                step={5}
                value={transparencyPercent}
                onChange={(e) => onUpdateSettings?.({ opacity: 100 - Number(e.target.value) })}
                className="w-full"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
