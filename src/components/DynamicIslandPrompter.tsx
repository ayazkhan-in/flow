import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  ExternalLink,
  ShieldCheck,
  ChevronUp,
  ChevronDown,
  SkipBack,
  SkipForward,
  Eye,
} from 'lucide-react';
import { PrompterSettings } from '../types';
import { parseScriptToLines, formatTime, ParsedLine } from '../utils/scriptParser';

interface DynamicIslandPrompterProps {
  script: string;
  settings: PrompterSettings;
  isPreview?: boolean;
  onExit?: () => void;
  onStateChange?: (state: {
    isPlaying: boolean;
    currentLineIndex: number;
    totalLines: number;
    progress: number;
  }) => void;
}

export const DynamicIslandPrompter: React.FC<DynamicIslandPrompterProps> = ({
  script,
  settings,
  isPreview = false,
  onExit,
  onStateChange,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentLineIndex, setCurrentLineIndex] = useState(0);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  // Parse lines based on current speed
  const lines: ParsedLine[] = useMemo(() => {
    return parseScriptToLines(script, settings.speed);
  }, [script, settings.speed]);

  const totalLines = lines.length;
  const totalDuration = useMemo(() => {
    return lines.length > 0 ? lines[lines.length - 1].endTime : 0;
  }, [lines]);

  const animFrameRef = useRef<number | null>(null);
  const lastTimestampRef = useRef<number | null>(null);

  // Sync state upward
  useEffect(() => {
    const progress = totalDuration > 0 ? Math.min(elapsedTime / totalDuration, 1) : 0;
    onStateChange?.({
      isPlaying,
      currentLineIndex,
      totalLines,
      progress,
    });
  }, [isPlaying, currentLineIndex, totalLines, elapsedTime, totalDuration, onStateChange]);

  // Main playback loop
  useEffect(() => {
    if (!isPlaying) {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      lastTimestampRef.current = null;
      return;
    }

    const tick = (now: number) => {
      if (lastTimestampRef.current === null) {
        lastTimestampRef.current = now;
      }
      const deltaSeconds = (now - lastTimestampRef.current) / 1000;
      lastTimestampRef.current = now;

      setElapsedTime((prevTime) => {
        const newTime = prevTime + deltaSeconds;

        // Find which line corresponds to newTime
        const nextIdx = lines.findIndex((line) => newTime >= line.startTime && newTime < line.endTime);

        if (nextIdx !== -1 && nextIdx !== currentLineIndex) {
          setCurrentLineIndex(nextIdx);
        } else if (newTime >= totalDuration && totalDuration > 0) {
          setIsPlaying(false);
          return totalDuration;
        }

        return newTime;
      });

      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [isPlaying, lines, currentLineIndex, totalDuration]);

  // Keyboard handlers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept typing if active element is a textarea or input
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
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        handleNextLine();
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        handlePrevLine();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        onExit?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lines, onExit]);

  // Listen to IPC actions from Electron (e.g. global hotkeys Alt+Space, etc.)
  useEffect(() => {
    if (window.electronAPI?.onActionTriggered) {
      const unsub = window.electronAPI.onActionTriggered((action) => {
        if (action === 'toggle-play') {
          setIsPlaying((p) => !p);
        } else if (action === 'restart') {
          handleRestart();
        } else if (action === 'speed-up') {
          // Handled via settings update
        } else if (action === 'speed-down') {
          // Handled via settings update
        }
      });
      return unsub;
    }
  }, [lines]);

  const handleRestart = () => {
    setElapsedTime(0);
    setCurrentLineIndex(0);
    setIsPlaying(false);
  };

  const handlePrevLine = () => {
    if (currentLineIndex > 0) {
      const targetIdx = currentLineIndex - 1;
      setCurrentLineIndex(targetIdx);
      setElapsedTime(lines[targetIdx].startTime);
    }
  };

  const handleNextLine = () => {
    if (currentLineIndex < totalLines - 1) {
      const targetIdx = currentLineIndex + 1;
      setCurrentLineIndex(targetIdx);
      setElapsedTime(lines[targetIdx].startTime);
    }
  };

  const currentLine = lines[currentLineIndex] || { text: '' };
  const prevLine = currentLineIndex > 0 ? lines[currentLineIndex - 1] : null;
  const nextLine = currentLineIndex < totalLines - 1 ? lines[currentLineIndex + 1] : null;

  const progressPercent = totalDuration > 0 ? (elapsedTime / totalDuration) * 100 : 0;
  const opacityValue = (settings.opacity || 92) / 100;

  return (
    <div
      className="flex flex-col items-center justify-center select-none"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Dynamic Island Capsule */}
      <div
        className={`relative transition-all duration-300 rounded-[28px] overflow-hidden ${
          settings.notchGlow ? 'glass-notch-glow' : 'glass-notch'
        }`}
        style={{
          width: isPreview ? '100%' : `${settings.width}px`,
          maxWidth: `${settings.width}px`,
          backgroundColor: `rgba(10, 10, 14, ${opacityValue})`,
          padding: '10px 18px',
        }}
      >
        {/* Top Status Bar in the Notch */}
        <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 mb-1 px-1 border-b border-white/[0.06] pb-1">
          {/* Left: Speed & Line count */}
          <div className="flex items-center space-x-2">
            <span className="inline-flex items-center space-x-1 bg-white/[0.08] px-1.5 py-0.5 rounded text-[10px] font-semibold text-zinc-200">
              <span>{settings.speed}</span>
              <span className="text-[9px] text-zinc-400 font-sans">WPM</span>
            </span>
            <span className="text-[10px] text-zinc-400">
              Line {currentLineIndex + 1}/{totalLines}
            </span>
          </div>

          {/* Center: Live / Pause Indicator */}
          <div className="flex items-center space-x-1.5">
            <span
              className={`w-2 h-2 rounded-full transition-all duration-300 ${
                isPlaying ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-amber-400'
              }`}
            />
            <span className="text-[10px] uppercase tracking-wider font-semibold text-zinc-300 font-sans">
              {isPlaying ? 'Prompter Live' : 'Paused'}
            </span>
          </div>

          {/* Right: Capture Exclusion Badge & Timer */}
          <div className="flex items-center space-x-2">
            {settings.captureExclusion && (
              <span
                className="inline-flex items-center space-x-0.5 text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded text-[9px] font-medium"
                title="Windows native WDA_EXCLUDEFROMCAPTURE active: Hidden from screen recordings, OBS, Teams & Zoom"
              >
                <ShieldCheck className="w-3 h-3" />
                <span>Private</span>
              </span>
            )}
            <span className="text-[10px] text-zinc-300">
              {formatTime(elapsedTime)} / {formatTime(totalDuration)}
            </span>
          </div>
        </div>

        {/* 3-Line Vertical Reading Zone */}
        <div
          className="relative flex flex-col justify-center items-center text-center overflow-hidden"
          style={{
            height: '76px',
            fontSize: `${settings.fontSize}px`,
            lineHeight: settings.lineHeight,
          }}
        >
          {/* Previous Line (dimmed context) */}
          <div
            className="w-full text-zinc-400 text-xs md:text-sm font-normal truncate opacity-35 transition-all duration-300"
            style={{ fontSize: `${Math.max(settings.fontSize - 6, 12)}px` }}
          >
            {prevLine ? prevLine.text : '• • •'}
          </div>

          {/* Current Focal Line (active speaking line, bright & crisp) */}
          <div className="relative w-full my-0.5 px-3 py-0.5 flex items-center justify-center">
            {settings.highlightActiveLine && (
              <div className="absolute inset-x-2 inset-y-0 bg-blue-500/10 rounded-lg -z-0 border border-blue-400/20 shadow-[inset_0_1px_1px_rgba(255,255,255,0.05)]" />
            )}
            <span className="relative z-10 text-white font-semibold tracking-tight transition-all duration-200 drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]">
              {currentLine.text || 'Script ended'}
            </span>
          </div>

          {/* Next Line (anticipatory reading context) */}
          <div
            className="w-full text-zinc-300 text-xs md:text-sm font-normal truncate opacity-45 transition-all duration-300"
            style={{ fontSize: `${Math.max(settings.fontSize - 5, 12)}px` }}
          >
            {nextLine ? nextLine.text : '• • •'}
          </div>
        </div>

        {/* Subtle Bottom Progress Bar */}
        <div className="w-full bg-white/[0.08] h-[3px] rounded-full overflow-hidden mt-1">
          <div
            className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-150 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Floating Quick Action Overlay (Reveals on Hover) */}
        <div
          className={`absolute inset-0 bg-black/85 backdrop-blur-md rounded-[28px] flex items-center justify-between px-5 transition-opacity duration-200 z-20 ${
            isHovered ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="flex items-center space-x-1.5 text-zinc-300">
            <button
              onClick={handlePrevLine}
              className="p-1.5 hover:bg-white/10 rounded-full transition-colors"
              title="Previous Line (Arrow Up)"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              className="p-2 bg-blue-600 hover:bg-blue-500 text-white rounded-full transition-transform active:scale-95 shadow-lg shadow-blue-600/30"
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-white" />}
            </button>
            <button
              onClick={handleNextLine}
              className="p-1.5 hover:bg-white/10 rounded-full transition-colors"
              title="Next Line (Arrow Down)"
            >
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              onClick={handleRestart}
              className="p-1.5 hover:bg-white/10 rounded-full transition-colors ml-1"
              title="Restart from beginning (R)"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center space-x-2 text-xs text-zinc-300">
            <span className="font-mono bg-white/10 px-2 py-0.5 rounded text-[11px]">
              {settings.speed} WPM
            </span>
            {onExit && (
              <button
                onClick={onExit}
                className="flex items-center space-x-1 px-2.5 py-1 bg-white/10 hover:bg-red-500/20 hover:text-red-300 rounded-lg text-xs font-medium transition-colors"
                title="Return to script editor (Escape)"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Editor</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
