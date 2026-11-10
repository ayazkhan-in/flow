import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Video,
  Mic,
  Settings,
  Play,
  Pause,
  RotateCcw,
  Plus,
  Minus,
  ShieldCheck,
  ChevronRight,
  Sun,
  Moon,
} from 'lucide-react';
import { PrompterSettings } from '../types';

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

  // Clean script text and split into words
  const words = useMemo(() => {
    const raw = script.trim()
      ? script.trim()
      : "Quick Q2 update: revenue is up 14%, activation reached 68%, and churn is down to 3.1%. We're still two points below our annual target, but early indicators look promising.";
    return raw.split(/\s+/).filter(Boolean);
  }, [script]);

  const totalWords = words.length;

  // Words per minute timing
  // e.g. 130 WPM = 130 / 60 words per second -> interval per word = (60 / 130) * 1000 ms
  const msPerWord = Math.max((60 / Math.max(settings.speed, 60)) * 1000, 150);

  const containerRef = useRef<HTMLDivElement>(null);
  const activeWordRef = useRef<HTMLSpanElement>(null);

  // Auto-scroll the text container so the currently active word stays in the upper-center view
  useEffect(() => {
    if (activeWordRef.current && containerRef.current) {
      const container = containerRef.current;
      const wordElem = activeWordRef.current;

      const containerTop = container.offsetTop;
      const wordTop = wordElem.offsetTop;
      const relativeTop = wordTop - containerTop;

      // Smooth scroll if word moves beyond the top 2 lines
      if (relativeTop > 60) {
        container.scrollTo({
          top: relativeTop - 30,
          behavior: 'smooth',
        });
      } else if (relativeTop < 20) {
        container.scrollTo({
          top: 0,
          behavior: 'smooth',
        });
      }
    }
  }, [currentWordIndex]);

  // Main playback timer
  useEffect(() => {
    if (!isPlaying) return;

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
  }, [isPlaying, msPerWord, totalWords]);

  // Notify parent of state changes
  useEffect(() => {
    const progress = totalWords > 0 ? (currentWordIndex + 1) / totalWords : 0;
    onStateChange?.({
      isPlaying,
      currentWordIndex,
      totalWords,
      progress,
    });
  }, [isPlaying, currentWordIndex, totalWords, onStateChange]);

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
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const isDark = settings.theme === 'dark';
  const opacityVal = (settings.opacity || 96) / 100;

  return (
    <div className={`relative flex flex-col items-center justify-start select-none ${isPreview ? 'w-full' : 'w-full h-full'}`}>
      {/* The Dynamic Island Card */}
      <div
        className={`relative transition-all duration-200 overflow-hidden ${
          isPreview
            ? 'rounded-2xl border border-zinc-200 shadow-md bg-white text-zinc-900 w-full'
            : 'rounded-b-[24px] border border-t-0 border-zinc-300/90 shadow-xl bg-white text-zinc-900 w-full h-full'
        }`}
        style={{
          width: isPreview ? '100%' : `${settings.width}px`,
          maxWidth: `${settings.width}px`,
          backgroundColor: '#ffffff',
          padding: '8px 22px 10px 22px',
        }}
      >
        {/* Top Header Row (Close icon on left, Camera, Mic, Settings on right) */}
        <div className="flex items-center justify-between pb-2">
          {/* Left: Close icon */}
          <button
            onClick={onExit}
            className={`p-1 rounded-md transition-colors ${
              isDark ? 'text-zinc-400 hover:text-white hover:bg-white/10' : 'text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
            title="Return to script editor (Escape)"
          >
            <X className="w-4 h-4 stroke-[2.2]" />
          </button>

          {/* Right Icons: Camera, Mic, Settings */}
          <div className="flex items-center space-x-3.5">
            <button
              onClick={() => setIsCameraActive(!isCameraActive)}
              className={`transition-colors p-0.5 ${
                isCameraActive
                  ? isDark ? 'text-zinc-300 hover:text-white' : 'text-zinc-600 hover:text-zinc-900'
                  : 'text-zinc-300 line-through'
              }`}
              title="Camera status"
            >
              <Video className="w-4 h-4 stroke-[1.9]" />
            </button>

            <button
              onClick={() => setIsMicActive(!isMicActive)}
              className={`transition-colors p-0.5 ${
                isMicActive
                  ? 'text-blue-600 hover:text-blue-700'
                  : 'text-zinc-300 line-through'
              }`}
              title="Microphone speech detection active"
            >
              <Mic className="w-4 h-4 stroke-[2]" />
            </button>

            <div className="relative">
              <button
                onClick={() => setShowSettingsPopover(!showSettingsPopover)}
                className={`transition-colors p-0.5 ${
                  showSettingsPopover
                    ? 'text-blue-600'
                    : isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-zinc-900'
                }`}
                title="Settings & Appearance"
              >
                <Settings className="w-4 h-4 stroke-[1.9]" />
              </button>

              {/* Quick Settings Dropdown Popover */}
              {showSettingsPopover && (
                <div
                  className={`absolute right-0 top-7 w-60 rounded-2xl p-3.5 shadow-2xl z-50 border text-xs space-y-3 ${
                    isDark
                      ? 'bg-zinc-900/95 border-zinc-700/80 text-zinc-100'
                      : 'bg-white/95 border-zinc-200 text-zinc-800'
                  }`}
                >
                  <div className="flex items-center justify-between border-b pb-2 border-zinc-200 dark:border-zinc-800">
                    <span className="font-semibold text-[11px] tracking-wide uppercase text-zinc-400">
                      Quick Tuning
                    </span>
                    <button
                      onClick={() =>
                        onUpdateSettings?.({
                          theme: isDark ? 'light' : 'dark',
                        })
                      }
                      className="p-1 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
                      title="Toggle light / dark appearance"
                    >
                      {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-zinc-600" />}
                    </button>
                  </div>

                  {/* Speed */}
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-zinc-500">Speed</span>
                      <span className="font-mono font-semibold">{settings.speed} WPM</span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => onUpdateSettings?.({ speed: Math.max(settings.speed - 10, 70) })}
                        className="p-1 rounded bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200"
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
                        className="w-full accent-blue-600"
                      />
                      <button
                        onClick={() => onUpdateSettings?.({ speed: Math.min(settings.speed + 10, 240) })}
                        className="p-1 rounded bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Font Size */}
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-zinc-500">Text Size</span>
                      <span className="font-mono font-semibold">{settings.fontSize}px</span>
                    </div>
                    <input
                      type="range"
                      min="16"
                      max="32"
                      step="1"
                      value={settings.fontSize}
                      onChange={(e) => onUpdateSettings?.({ fontSize: Number(e.target.value) })}
                      className="w-full accent-blue-600"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Text Presentation Reading Area */}
        <div
          ref={containerRef}
          onClick={() => setIsPlaying(!isPlaying)}
          className="cursor-pointer overflow-hidden transition-all duration-150"
          style={{
            maxHeight: '115px',
            lineHeight: settings.lineHeight,
            fontSize: `${settings.fontSize}px`,
            letterSpacing: '-0.015em',
          }}
        >
          <div className="flex flex-wrap items-baseline gap-x-[0.28em] gap-y-[0.1em] text-left">
            {words.map((word, idx) => {
              const isPast = idx < currentWordIndex;
              const isCurrent = idx === currentWordIndex;
              const isFuture = idx > currentWordIndex;

              return (
                <span
                  key={idx}
                  ref={isCurrent ? activeWordRef : null}
                  className={`transition-all duration-150 inline-block ${
                    isCurrent
                      ? isDark
                        ? 'text-white font-semibold drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]'
                        : 'text-zinc-950 font-semibold'
                      : isPast
                      ? isDark
                        ? 'text-zinc-300 font-medium'
                        : 'text-zinc-900 font-medium'
                      : isDark
                      ? 'text-zinc-500 font-normal opacity-50'
                      : 'text-zinc-400 font-normal opacity-60'
                  }`}
                >
                  {word}
                </span>
              );
            })}
          </div>
        </div>

        {/* Bottom Audio Waveform & Status Indicator Pill */}
        <div className="flex items-center justify-center pt-2.5">
          <div
            onClick={() => setIsPlaying(!isPlaying)}
            className="cursor-pointer inline-flex items-center space-x-2 py-0.5 px-3 rounded-full transition-all hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80"
          >
            {/* Blue animated waveform bars */}
            <div className="flex items-center space-x-[2.5px] h-4">
              <span
                className={`w-[2.5px] bg-blue-600 rounded-full ${
                  isPlaying ? 'animate-wave-1' : 'h-[4px]'
                }`}
              />
              <span
                className={`w-[2.5px] bg-blue-600 rounded-full ${
                  isPlaying ? 'animate-wave-2' : 'h-[7px]'
                }`}
              />
              <span
                className={`w-[2.5px] bg-blue-600 rounded-full ${
                  isPlaying ? 'animate-wave-3' : 'h-[11px]'
                }`}
              />
              <span
                className={`w-[2.5px] bg-blue-600 rounded-full ${
                  isPlaying ? 'animate-wave-2' : 'h-[7px]'
                }`}
              />
              <span
                className={`w-[2.5px] bg-blue-600 rounded-full ${
                  isPlaying ? 'animate-wave-1' : 'h-[4px]'
                }`}
              />
            </div>

            {/* Status Text (e.g. "Pausing with you" as in the reference image) */}
            <span
              className={`text-[12px] font-medium tracking-tight ${
                isDark ? 'text-zinc-400' : 'text-zinc-500'
              }`}
            >
              {isPlaying ? 'Pausing with you' : 'Paused • Press Space'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
