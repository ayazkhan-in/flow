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
  Droplet,
} from 'lucide-react';
import { PrompterSettings } from '../types';
import { ScriptMatcher } from '../utils/scriptMatcher';
import { AudioCapture } from '../utils/audioCapture';
import { resolvePrompterStatus, PrompterStatusInfo } from '../utils/prompterStatus';
import { RangeSlider } from './RangeSlider';
import { LiquidGlassCanvas } from './LiquidGlassCanvas';

interface DynamicIslandPrompterProps {
  script: string;
  settings: PrompterSettings;
  isPreview?: boolean;
  initialPlaying?: boolean;
  /** Optional static backdrop image for real-time WebGL2 glass refraction in previews */
  glassBackdropSrc?: string;
  glassStageWidth?: number;
  glassStageHeight?: number;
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
  glassBackdropSrc,
  glassStageWidth,
  glassStageHeight,
  onExit,
  onUpdateSettings,
  onStateChange,
}) => {
  const isGlass = settings.theme === 'glass';
  const isDark = settings.theme === 'dark' || isGlass;
  const needsGlassFirstFrame = isGlass && (Boolean(glassBackdropSrc) || (!isPreview && settings.captureExclusion !== false));
  const [glassShaderReady, setGlassShaderReady] = useState(false);
  const [isEntranceReady, setIsEntranceReady] = useState(() => !needsGlassFirstFrame);

  // Reset shader ready flag when switching out of glass mode
  useEffect(() => {
    if (!isGlass) {
      setGlassShaderReady(false);
      setIsEntranceReady(true);
    }
  }, [isGlass]);

  // Wait for the first real WebGL2 glass frame + 1 paint tick so the shader upload never
  // collides with the slide-in animation (safety timeout prevents stalling on cold start).
  useEffect(() => {
    if (isEntranceReady || !needsGlassFirstFrame) return;
    if (glassShaderReady) {
      let innerRaf = 0;
      const outerRaf = requestAnimationFrame(() => {
        innerRaf = requestAnimationFrame(() => {
          setIsEntranceReady(true);
        });
      });
      return () => {
        cancelAnimationFrame(outerRaf);
        if (innerRaf) cancelAnimationFrame(innerRaf);
      };
    }
    const timer = window.setTimeout(() => {
      setIsEntranceReady(true);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [isEntranceReady, needsGlassFirstFrame, glassShaderReady]);

  const [isPlaying, setIsPlaying] = useState(initialPlaying ?? !isPreview);
  const [currentWordIndex, setCurrentWordIndex] = useState(0);
  const [targetWordIndex, setTargetWordIndex] = useState(0);
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const [isCameraActive, setIsCameraActive] = useState(true);

  // Voice Follow state (audioLevel is driven via SVG wave refs to avoid 60fps word-list re-renders)
  const wavePathPrimaryRef = useRef<SVGPathElement | null>(null);
  const wavePathSecondaryRef = useRef<SVGPathElement | null>(null);
  const audioLevelRef = useRef(0);
  const smoothedWaveLevelRef = useRef(0);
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

  // Audio capture & cursor refs
  const audioCaptureRef = useRef<AudioCapture | null>(null);
  const currentWordIndexRef = useRef(currentWordIndex);
  currentWordIndexRef.current = currentWordIndex;
  const scriptRef = useRef(script);
  scriptRef.current = script;

  // Words per minute timing for Manual mode
  const msPerWord = Math.max((60 / Math.max(settings.speed, 60)) * 1000, 150);

  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const showSettingsPopoverRef = useRef(showSettingsPopover);
  showSettingsPopoverRef.current = showSettingsPopover;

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
            // Voice follow mode: sweep smoothly across letters directly to the spoken word
            const targetFloat = hasMatchedSpeechRef.current
              ? Math.min(total - 0.001, targetWordIndexRef.current + 0.995)
              : 0;

            if (floatIndexRef.current < targetFloat) {
              const remaining = targetFloat - floatIndexRef.current;
              const sweepRate = Math.max(3.5, Math.min(18, remaining * 6.5));
              floatIndexRef.current = Math.min(targetFloat, floatIndexRef.current + sweepRate * dt);
            } else if (hasMatchedSpeechRef.current && floatIndexRef.current > targetFloat + 0.5) {
              const excess = floatIndexRef.current - targetFloat;
              const backRate = Math.max(4, Math.min(16, excess * 6));
              floatIndexRef.current = Math.max(targetFloat, floatIndexRef.current - backRate * dt);
            }

            const newInt = Math.min(total - 1, Math.floor(floatIndexRef.current));
            currentWordIndexRef.current = newInt;
            if (newInt >= total - 1 && targetWordIndexRef.current >= total - 1) {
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

  // Update live mic level for the minimal SVG wave (zero React re-renders)
  const updateWaveformBars = useCallback((lvl: number, speakingOverride?: boolean) => {
    const speakingNow = speakingOverride !== undefined ? speakingOverride : isSpeakingRef.current;
    audioLevelRef.current = speakingNow || lvl > 0.04 ? Math.min(1, Math.max(0, lvl)) : 0;
  }, []);

  // Smooth 60/120fps minimal dual-layer sine wave animation (runs only when wave is visible)
  const showVoiceWave = settings.playbackMode === 'voice' && settings.micEnabled !== false && isPlaying;
  useEffect(() => {
    if (!showVoiceWave) {
      smoothedWaveLevelRef.current = 0;
      return;
    }

    let rafId = 0;
    let phase = 0;
    let lastTime = performance.now();
    const width = 34;
    const midY = 7;
    const samples = 24;

    const buildWavePath = (phaseOffset: number, amp: number, freq: number) => {
      let d = '';
      for (let i = 0; i <= samples; i++) {
        const t = i / samples;
        const x = (t * width).toFixed(2);
        // Smooth sin^2 taper so both ends dissolve into a crisp hairline
        const env = Math.sin(t * Math.PI);
        const windowAmp = amp * env * env;
        const y = (midY + Math.sin(t * Math.PI * freq + phase + phaseOffset) * windowAmp).toFixed(2);
        d += i === 0 ? `M${x} ${y}` : `L${x} ${y}`;
      }
      return d;
    };

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const targetLevel = audioLevelRef.current > 0 ? audioLevelRef.current : isSpeakingRef.current ? 0.32 : 0;
      const smoothRate = targetLevel > smoothedWaveLevelRef.current ? 14 : 6;
      smoothedWaveLevelRef.current += (targetLevel - smoothedWaveLevelRef.current) * (1 - Math.exp(-smoothRate * dt));

      const lvl = smoothedWaveLevelRef.current;
      phase -= (2.4 + lvl * 7.5) * dt;

      const primaryAmp = 0.9 + lvl * 4.4;
      const secondaryAmp = 0.55 + lvl * 3.1;

      wavePathPrimaryRef.current?.setAttribute('d', buildWavePath(0, primaryAmp, 3.2));
      wavePathSecondaryRef.current?.setAttribute('d', buildWavePath(1.4, secondaryAmp, 2.4));

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [showVoiceWave]);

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
            const res = await window.electronAPI.startVoiceEngine(scriptRef.current);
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

  // Subscribe to streaming tinyASR events (commit / partial / eou) from main process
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

    const formatWords = (list?: { text: string; join?: boolean }[]) => {
      if (!list || list.length === 0) return '';
      let out = '';
      for (const w of list) {
        if (!w?.text) continue;
        out += out && !w.join ? ` ${w.text}` : w.text;
      }
      return out.trim();
    };

    const applyMatchResult = (matchResult: { newWordIndex: number; matchedText: string; status: 'matched' | 'holding' | 'skipped' }) => {
      setMatchingStatus(matchResult.status);
      if (matchResult.status === 'matched' || matchResult.status === 'skipped') {
        if (isUserScrollingRef.current) {
          if (scrollResumeTimerRef.current !== null) {
            window.clearTimeout(scrollResumeTimerRef.current);
            scrollResumeTimerRef.current = null;
          }
          isUserScrollingRef.current = false;
          setIsUserScrolling(false);
        }
        hasMatchedSpeechRef.current = true;
        targetWordIndexRef.current = matchResult.newWordIndex;
        setTargetWordIndex(matchResult.newWordIndex);
        setMatchedText(matchResult.matchedText);
      }
    };

    const unsub = window.electronAPI.onVoiceEvent((ev) => {
      if (!isMountedRef.current || !isPlayingRef.current) return;

      if (ev.type === 'error') {
        setVoiceStatus('error');
        return;
      }

      if (typeof ev.latencyMs === 'number') {
        setVoiceLatencyMs(ev.latencyMs);
      }

      if (ev.type === 'eou') {
        if ((ev.p ?? 0) > 0.5) {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          updateWaveformBars(0, false);
          setVoiceStatus('listening');
        }
        return;
      }

      if (ev.type === 'commit' && ev.words && ev.words.length > 0) {
        const text = formatWords(ev.words);
        if (text) setLastTranscript(text);
        isSpeakingRef.current = true;
        setIsSpeaking(true);
        setVoiceStatus('transcribing');
        applyMatchResult(scriptMatcherRef.current.applyCommit(ev.words));
        return;
      }

      if (ev.type === 'partial') {
        const open = ev.open || [];
        const tail = ev.tail || [];
        const speaking = open.length > 0 || tail.length > 0;
        isSpeakingRef.current = speaking;
        setIsSpeaking(speaking);
        setVoiceStatus(speaking ? 'transcribing' : 'listening');
        if (!speaking) {
          updateWaveformBars(0, false);
          return;
        }
        const text = formatWords([...open, ...tail]);
        if (text) setLastTranscript(text);
        applyMatchResult(scriptMatcherRef.current.applyPartial(open, tail));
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
    currentWordIndexRef.current = clamped;
    targetWordIndexRef.current = clamped;
    setCurrentWordIndex(clamped);
    setTargetWordIndex(clamped);
    scriptMatcherRef.current.reset(clamped);
    window.electronAPI?.resetVoiceStream?.(scriptRef.current);
    syncWordDomClasses(clamped, 0, totalWords);
  }, [totalWords, syncWordDomClasses]);

  const handleRestart = useCallback(() => {
    isUserScrollingRef.current = false;
    setIsUserScrolling(false);
    hasMatchedSpeechRef.current = false;
    floatIndexRef.current = 0;
    userWheelOffsetRef.current = 0;
    currentWordIndexRef.current = 0;
    targetWordIndexRef.current = 0;
    setCurrentWordIndex(0);
    setTargetWordIndex(0);
    setIsPlaying(false);
    setMatchingStatus('waiting');
    setLastTranscript('');
    setMatchedText('');
    scriptMatcherRef.current.reset(0);
    window.electronAPI?.resetVoiceStream?.(scriptRef.current);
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
        if (showSettingsPopoverRef.current) {
          setShowSettingsPopover(false);
          return;
        }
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
        const res = await window.electronAPI.startVoiceEngine(scriptRef.current);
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
  const frostingVal = Math.min(100, Math.max(0, settings.glassFrosting ?? 40));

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

  // Close Quick Tuning menu cleanly on outside click (never on mouseleave while dragging sliders)
  useEffect(() => {
    if (!showSettingsPopover) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || settingsBtnRef.current?.contains(target)) {
        return;
      }
      setShowSettingsPopover(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [showSettingsPopover]);

  // Expand overlay window bounds cleanly while the settings menu is open (without flapping on toggle)
  const hasSyncedExpandedRef = useRef(false);
  useEffect(() => {
    if (isPreview) return;
    if (!hasSyncedExpandedRef.current && !showSettingsPopover) {
      hasSyncedExpandedRef.current = true;
      return;
    }
    hasSyncedExpandedRef.current = true;
    window.electronAPI?.setOverlayExpanded?.(showSettingsPopover);
  }, [showSettingsPopover, isPreview]);

  useEffect(() => {
    if (isPreview) return;
    return () => {
      window.electronAPI?.setOverlayExpanded?.(false);
    };
  }, [isPreview]);

  return (
    <div className={`relative flex flex-col items-center justify-start select-none ${isPreview ? 'w-auto' : 'w-full h-full'}`}>
      {/*
        Card wrapper keeps explicit width so resizing width/height happens in pure CSS
        inside the fixed expanded overlay canvas while the Quick Tuning menu stays anchored in place.
      */}
      <div
        className="group relative flex flex-col items-center"
        style={{
          width: `${settings.width || 560}px`,
          maxWidth: '100%',
        }}
      >
        <div
          className={`relative overflow-hidden flex flex-col justify-between w-full ${
            isEntranceReady ? 'animate-notch-entrance' : 'opacity-0 pointer-events-none'
          } ${
            isDark ? 'text-white' : 'text-zinc-900'
          } ${isGlass ? 'glass-notch-shell' : ''} ${
            isGlass && !glassShaderReady ? 'glass-notch-fallback' : ''
          }`}
          style={{
            height: `${settings.height || 152}px`,
            ...(isGlass
              ? {
                  ['--glass-alpha' as string]: `${Math.max(0.04, Math.min(0.46, 0.04 + (frostingVal / 100) * 0.40))}`,
                  ['--glass-blur' as string]: `${(frostingVal * 0.1).toFixed(1)}px`,
                  backgroundColor: glassShaderReady ? 'transparent' : undefined,
                }
              : {
                  backgroundColor: isDark ? `rgba(11, 11, 14, ${alpha})` : `rgba(255, 255, 255, ${alpha})`,
                  boxShadow: isDark
                    ? `0 12px 28px -4px rgba(0, 0, 0, ${0.8 * alpha})`
                    : `0 10px 28px -6px rgba(0, 0, 0, ${0.14 * alpha})`,
                }),
            borderTopLeftRadius: '0px',
            borderTopRightRadius: '0px',
            borderBottomLeftRadius: '32px',
            borderBottomRightRadius: '32px',
          }}
        >
        {/* BubuOS-inspired real-time WebGL2 Liquid Glass shader layer */}
        {isGlass && (
          <LiquidGlassCanvas
            width={settings.width || 560}
            height={settings.height || 152}
            cornerRadius={32}
            opacity={opacityVal}
            frosting={frostingVal}
            backdropImageSrc={glassBackdropSrc}
            stageWidth={glassStageWidth}
            stageHeight={glassStageHeight}
            useDesktopCapture={!glassBackdropSrc && !isPreview && settings.captureExclusion !== false}
            onReadyChange={setGlassShaderReady}
          />
        )}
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
            background: isGlass
              ? 'linear-gradient(180deg, rgba(16, 16, 18, 0.54) 0%, rgba(16, 16, 18, 0.24) 72%, rgba(16, 16, 18, 0) 100%)'
              : isDark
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
              ref={settingsBtnRef}
              onClick={() => setShowSettingsPopover((open) => !open)}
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
          className={`animate-notch-content overflow-hidden select-none flex-1 min-h-0 w-full px-7 relative z-10 cursor-default ${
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
            {/* Minimal fluid voice wave indicator (shown only when mic is active) */}
            {showVoiceWave && (
              <svg
                width="34"
                height="14"
                viewBox="0 0 34 14"
                fill="none"
                aria-hidden="true"
                className={`shrink-0 ${isDark ? 'text-sky-400' : 'text-blue-600'}`}
              >
                <path
                  ref={wavePathSecondaryRef}
                  d="M0 7 L34 7"
                  stroke="currentColor"
                  strokeWidth="1.1"
                  strokeOpacity="0.34"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  ref={wavePathPrimaryRef}
                  d="M0 7 L34 7"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeOpacity="0.92"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}

            {/* Clean Status Text */}
            <span className={`text-[11px] font-medium tracking-tight select-none ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              {isLoadingModel ? 'Starting voice engine...' : statusInfo.label}
            </span>
          </div>
        </div>
        </div>

      </div>

      {/* =========================================================================
          4. DETACHED QUICK TUNING MENU
          Anchored to the fixed overlay center (outside the resizing card) so
          dragging Width or Height never moves the sliders under the cursor.
          ========================================================================= */}
      {showSettingsPopover && (
        <div className="absolute inset-x-0 top-10 flex justify-center pointer-events-none z-50">
          <div
            ref={popoverRef}
            className={`animate-popover-in pointer-events-auto w-[272px] rounded-2xl p-4 text-xs ${
              isGlass
                ? 'glass-popover text-zinc-100'
                : isDark
                  ? 'backdrop-blur-xl border bg-[#16161a]/95 border-white/[0.08] text-zinc-100'
                  : 'backdrop-blur-xl border bg-white/95 border-zinc-200/80 text-zinc-900'
            }`}
          style={
            isGlass
              ? undefined
              : {
                  boxShadow: isDark
                    ? '0 22px 48px -12px rgba(0, 0, 0, 0.85), 0 0 0 1px rgba(255, 255, 255, 0.03) inset'
                    : '0 20px 44px -12px rgba(15, 23, 42, 0.22), 0 4px 12px -4px rgba(15, 23, 42, 0.08)',
                }
          }
        >
          {/* Mode + Theme row */}
          <div className="flex items-center gap-2 pb-3.5">
            <div className={`flex-1 inline-flex items-center p-0.5 rounded-xl ${isDark ? 'bg-zinc-900/90 border border-white/[0.05]' : 'bg-zinc-100/90'}`}>
              <button
                onClick={() => onUpdateSettings?.({ playbackMode: 'manual' })}
                className={`flex-1 py-1.5 rounded-[10px] text-[11px] font-medium transition-all cursor-pointer ${
                  settings.playbackMode === 'manual'
                    ? isDark
                      ? 'bg-[#2c2c32] text-white shadow-xs'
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
                className={`flex-1 py-1.5 rounded-[10px] text-[11px] font-medium transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                  settings.playbackMode === 'voice'
                    ? isDark
                      ? 'bg-[#2c2c32] text-white shadow-xs'
                      : 'bg-white text-zinc-900 shadow-xs'
                    : isDark
                      ? 'text-zinc-400 hover:text-zinc-200'
                      : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                <span>Voice</span>
                <span
                  className={`px-1.5 py-[1px] rounded-full text-[8px] font-semibold uppercase tracking-wider leading-none ${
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
              onClick={() => {
                const nextTheme =
                  settings.theme === 'light'
                    ? 'dark'
                    : settings.theme === 'dark'
                      ? 'glass'
                      : 'light';
                onUpdateSettings?.({ theme: nextTheme });
              }}
              className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95 ${
                isGlass
                  ? 'bg-white/12 border border-white/18 text-zinc-100 hover:text-white hover:bg-white/20'
                  : isDark
                    ? 'bg-zinc-900/90 border border-white/[0.05] text-zinc-300 hover:text-white hover:bg-zinc-800'
                    : 'bg-zinc-100/90 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/80'
              }`}
              title={
                settings.theme === 'light'
                  ? 'Switch to Dark Mode'
                  : settings.theme === 'dark'
                    ? 'Switch to Liquid Glass Mode'
                    : 'Switch to Light Mode'
              }
            >
              {isGlass ? (
                <Droplet className="w-3.5 h-3.5" />
              ) : isDark ? (
                <Moon className="w-3.5 h-3.5" />
              ) : (
                <Sun className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <div className={`border-t pt-3.5 space-y-3.5 ${isDark ? 'border-white/[0.06]' : 'border-zinc-200/70'}`}>
            {settings.playbackMode === 'manual' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>Speed</span>
                  <span className={`font-mono tabular-nums text-[11px] font-semibold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    {settings.speed} WPM
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onUpdateSettings?.({ speed: Math.max(settings.speed - 10, 60) })}
                    className={`w-6 h-6 rounded-lg flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                      isDark ? 'bg-zinc-800/90 hover:bg-zinc-700 text-zinc-300' : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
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
                    className={`w-6 h-6 rounded-lg flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                      isDark ? 'bg-zinc-800/90 hover:bg-zinc-700 text-zinc-300' : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>Text Size</span>
                <span className={`font-mono tabular-nums text-[11px] font-semibold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                  {settings.fontSize || 19}px
                </span>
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

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>Width</span>
                  <span className={`font-mono tabular-nums text-[11px] font-semibold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    {settings.width || 560}
                  </span>
                </div>
                <RangeSlider
                  min={420}
                  max={760}
                  step={10}
                  value={Math.min(760, Math.max(420, settings.width || 560))}
                  onChange={(e) => onUpdateSettings?.({ width: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>Height</span>
                  <span className={`font-mono tabular-nums text-[11px] font-semibold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    {settings.height || 152}
                  </span>
                </div>
                <RangeSlider
                  min={120}
                  max={240}
                  step={4}
                  value={Math.min(240, Math.max(120, settings.height || 152))}
                  onChange={(e) => onUpdateSettings?.({ height: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>Transparency</span>
                <span className={`font-mono tabular-nums text-[11px] font-semibold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                  {transparencyPercent}%
                </span>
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

            {isGlass && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>Frosting</span>
                  <span className={`font-mono tabular-nums text-[11px] font-semibold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    {frostingVal}%
                  </span>
                </div>
                <RangeSlider
                  min={0}
                  max={100}
                  step={5}
                  value={frostingVal}
                  onChange={(e) => onUpdateSettings?.({ glassFrosting: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            )}
          </div>
          </div>
        </div>
      )}
    </div>
  );
};
