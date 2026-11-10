import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  Layers,
  Settings as SettingsIcon,
  Play,
  Square,
  Minus,
  X,
  Shield,
  ShieldCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Zap,
  Mic,
  MicOff,
  AudioWaveform,
  List,
  ListOrdered,
  CheckSquare,
  Keyboard,
  Maximize2,
  Plus,
  Trash2,
  Crosshair,
  CirclePause,
  Gauge,
  Sparkles,
  Copy,
  Download,
  Info,
  Sun,
  Moon,
  Pencil,
  Clipboard,
  Check,
} from 'lucide-react';
import { PrompterSettings, DisplayInfo, CaptureStatus, PrompterState, WhisperStatus, ScriptItem } from '../types';
import { SAMPLE_SCRIPTS } from '../constants';
import { AudioCapture } from '../utils/audioCapture';
import flowLogoBlack from '../assets/flow-logo-black.png';
import flowLogoWhite from '../assets/flow-logo-white.png';

interface EditorViewProps {
  script: string;
  setScript: (s: string) => void;
  activeScript?: ScriptItem;
  onUpdateActiveScript?: (updated: Partial<ScriptItem>) => void;
  scripts?: ScriptItem[];
  activeScriptId?: string;
  onSelectScript?: (id: string) => void;
  onCreateScript?: () => void;
  onDeleteScript?: (id: string) => void;
  onDuplicateScript?: (id: string) => void;
  onRenameScript?: (id: string, newTitle: string) => void;
  settings: PrompterSettings;
  setSettings: React.Dispatch<React.SetStateAction<PrompterSettings>>;
  onStartPrompter: () => void;
}

export const EditorView: React.FC<EditorViewProps> = ({
  script,
  setScript,
  activeScript,
  onUpdateActiveScript,
  scripts = SAMPLE_SCRIPTS,
  activeScriptId,
  onSelectScript,
  onCreateScript,
  onDeleteScript,
  onDuplicateScript,
  onRenameScript,
  settings,
  setSettings,
  onStartPrompter,
}) => {
  const isDark = settings.theme === 'dark';
  const [activeNav, setActiveNav] = useState<'script' | 'presets' | 'settings'>('script');
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [testAudioLevel, setTestAudioLevel] = useState<number>(0.24); // Resting initial level ~8 bars
  const [isTestSpeaking, setIsTestSpeaking] = useState<boolean>(false);
  const [whisperStatus, setWhisperStatus] = useState<WhisperStatus | null>(null);
  const [liveState, setLiveState] = useState<Partial<PrompterState>>({});

  // UI Dropdowns and Popovers
  const [showFontSizeMenu, setShowFontSizeMenu] = useState<boolean>(false);
  const [showMicMenu, setShowMicMenu] = useState<boolean>(false);
  const [showDocMenu, setShowDocMenu] = useState<boolean>(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [showSidebarMenu, setShowSidebarMenu] = useState<boolean>(false);

  // Script Context Menu & Inline Rename State
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    script: ScriptItem;
  } | null>(null);
  const [renamingScriptId, setRenamingScriptId] = useState<string | null>(null);
  const [renameInputVal, setRenameInputVal] = useState<string>('');
  const [copiedScriptId, setCopiedScriptId] = useState<string | null>(null);

  const handleScriptContextMenu = (e: React.MouseEvent, targetScript: ScriptItem) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 208;
    const menuHeight = 230;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({ x, y, script: targetScript });
  };

  const handleStartRename = (targetScript: ScriptItem) => {
    setRenamingScriptId(targetScript.id);
    setRenameInputVal(targetScript.title);
    setContextMenu(null);
  };

  const handleSaveRename = (targetId: string) => {
    const trimmed = renameInputVal.trim();
    if (trimmed) {
      onRenameScript?.(targetId, trimmed);
      if (activeScriptId === targetId || currentItem.id === targetId) {
        onUpdateActiveScript?.({ title: trimmed });
      }
    }
    setRenamingScriptId(null);
  };

  const handleDuplicate = (targetScript: ScriptItem) => {
    onDuplicateScript?.(targetScript.id);
    setContextMenu(null);
  };

  const handleCopyText = (targetScript: ScriptItem) => {
    navigator.clipboard.writeText(targetScript.text || '');
    setCopiedScriptId(targetScript.id);
    setTimeout(() => {
      setCopiedScriptId(null);
    }, 1800);
    setContextMenu(null);
  };

  const handleExportTxt = (targetScript: ScriptItem) => {
    const element = document.createElement('a');
    const file = new Blob([targetScript.text || ''], { type: 'text/plain' });
    element.href = URL.createObjectURL(file);
    element.download = `${targetScript.title.replace(/\s+/g, '_')}.txt`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    setContextMenu(null);
  };

  const handleDelete = (targetScript: ScriptItem) => {
    onDeleteScript?.(targetScript.id);
    setContextMenu(null);
  };

  // Close context menu or cancel renaming on Escape
  useEffect(() => {
    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setRenamingScriptId(null);
      }
    };
    window.addEventListener('keydown', handleWindowKeyDown);
    return () => window.removeEventListener('keydown', handleWindowKeyDown);
  }, []);

  // Formatting toggles (visual state)
  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [isUnderline, setIsUnderline] = useState(false);
  const [isStrikethrough, setIsStrikethrough] = useState(false);
  const [isMaximized, setIsMaximized] = useState<boolean>(false);

  useEffect(() => {
    if (window.electronAPI?.isWindowMaximized) {
      window.electronAPI.isWindowMaximized().then(setIsMaximized).catch(() => {});
    }
    if (window.electronAPI?.onMaximizeChange) {
      const unsub = window.electronAPI.onMaximizeChange((max) => {
        setIsMaximized(max);
      });
      return () => unsub();
    }
  }, []);

  const handleToggleMaximize = async () => {
    if (window.electronAPI?.maximizeWindow) {
      await window.electronAPI.maximizeWindow();
      if (window.electronAPI.isWindowMaximized) {
        const max = await window.electronAPI.isWindowMaximized();
        setIsMaximized(max);
      }
    } else {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
        setIsMaximized(true);
      } else {
        document.exitFullscreen?.().catch(() => {});
        setIsMaximized(false);
      }
    }
  };

  const [captureStatus, setCaptureStatus] = useState<CaptureStatus>({
    supported: true,
    active: true,
    message: 'Windows SetWindowDisplayAffinity ready',
  });

  const testCaptureRef = useRef<AudioCapture | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Current script item
  const currentItem = activeScript || scripts.find((s) => s.id === activeScriptId) || scripts[0] || SAMPLE_SCRIPTS[0];

  const [isPrompterRunning, setIsPrompterRunning] = useState(false);

  // Load displays, microphones, capture status & whisper status
  useEffect(() => {
    if (window.electronAPI) {
      window.electronAPI.getDisplays().then((d) => setDisplays(d)).catch(console.error);
      window.electronAPI.getCaptureStatus().then((s) => setCaptureStatus(s)).catch(console.error);
      window.electronAPI.getWhisperStatus().then((w) => setWhisperStatus(w)).catch(console.error);

      const unsubState = window.electronAPI.onStateUpdate((s) => {
        setLiveState((prev) => ({ ...prev, ...s }));
      });
      const unsubPrompterActive = (window.electronAPI as any)?.onPrompterActiveChanged?.((active: boolean) => {
        setIsPrompterRunning(active);
        if (active && testCaptureRef.current) {
          testCaptureRef.current.stop();
          testCaptureRef.current = null;
          setTestAudioLevel(0);
          setIsTestSpeaking(false);
        }
      });
      return () => {
        unsubState?.();
        unsubPrompterActive?.();
      };
    }
  }, []);

  // Enumerate microphones
  useEffect(() => {
    AudioCapture.getMicrophones().then((mics) => {
      setMicrophones(mics);
      if (mics.length > 0 && !settings.audioDeviceId) {
        updateSetting('audioDeviceId', mics[0].deviceId);
      }
    });
  }, []);

  // Local microphone activity monitor for test/preview in EditorView
  useEffect(() => {
    if (settings.playbackMode !== 'voice' || !settings.micEnabled || isPrompterRunning) {
      if (testCaptureRef.current) {
        testCaptureRef.current.stop();
        testCaptureRef.current = null;
      }
      setTestAudioLevel(0);
      setIsTestSpeaking(false);
      return;
    }

    const capture = new AudioCapture({
      onAudioLevel: (lvl) => {
        setTestAudioLevel(lvl);
      },
      onSpeechStateChange: (spk) => setIsTestSpeaking(spk),
    });

    const sensFactor = Math.min(100, Math.max(1, settings.voiceSensitivity || 70));
    capture.vadThreshold = 0.035 - (sensFactor / 100) * 0.020;

    capture.start(settings.audioDeviceId).catch(() => {});
    testCaptureRef.current = capture;

    return () => {
      capture.stop();
      if (testCaptureRef.current === capture) {
        testCaptureRef.current = null;
      }
    };
  }, [settings.playbackMode, settings.micEnabled, settings.audioDeviceId, settings.voiceSensitivity, isPrompterRunning]);

  // Dynamic calculation of words and reading time
  const words = useMemo(() => {
    return script.trim() ? script.trim().split(/\s+/).filter(Boolean).length : 0;
  }, [script]);

  const targetWpm = settings.speed || 185;
  const estimatedSeconds = Math.round((words / Math.max(targetWpm, 60)) * 60);
  const minutes = Math.floor(estimatedSeconds / 60);
  const seconds = estimatedSeconds % 60;
  const timeFormatted = `~${minutes} min ${seconds < 10 ? '0' : ''}${seconds} sec`;

  const updateSetting = <K extends keyof PrompterSettings>(key: K, value: PrompterSettings[K]) => {
    const updated = { ...settings, [key]: value };
    setSettings(updated);
    if (window.electronAPI) {
      window.electronAPI.updateSettings({ [key]: value });
    }
  };

  const handleCaptureToggle = (enabled: boolean) => {
    updateSetting('captureExclusion', enabled);
    if (window.electronAPI) {
      window.electronAPI.setCaptureExclusion(enabled).then((res) => {
        setCaptureStatus((prev) => ({
          ...prev,
          active: enabled,
          message: res.message,
        }));
      });
    }
  };

  const handleStartPrompterAction = useCallback(() => {
    if (testCaptureRef.current) {
      testCaptureRef.current.stop();
      testCaptureRef.current = null;
      setTestAudioLevel(0);
      setIsTestSpeaking(false);
    }
    onStartPrompter();
  }, [onStartPrompter]);

  // Keyboard shortcut listener for Space (start prompter) and Esc
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (e.code === 'Space' && !isInput && !e.repeat) {
        e.preventDefault();
        handleStartPrompterAction();
      } else if (e.key === 'Escape') {
        setShowFontSizeMenu(false);
        setShowMicMenu(false);
        setShowDocMenu(false);
        setShowShortcutsModal(false);
        setShowSidebarMenu(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleStartPrompterAction]);

  // Selected microphone label
  const selectedMicName = useMemo(() => {
    if (!settings.audioDeviceId) return 'Default (Realtek)';
    const found = microphones.find((m) => m.deviceId === settings.audioDeviceId);
    if (found && found.label) {
      return found.label.length > 20 ? found.label.slice(0, 18) + '...' : found.label;
    }
    return 'Default (Realtek)';
  }, [settings.audioDeviceId, microphones]);

  // Calculate active bars for 32-segment VU meter
  const audioLevel = liveState.audioLevel !== undefined ? liveState.audioLevel : testAudioLevel;
  const totalBars = 32;
  const activeBarsCount = useMemo(() => {
    if (settings.playbackMode !== 'voice' || !settings.micEnabled) return 0;
    const rawCount = Math.round(audioLevel * totalBars);
    return Math.max(0, Math.min(totalBars, rawCount));
  }, [audioLevel, settings.playbackMode, settings.micEnabled]);

  // Text formatting insertion helper
  const handleApplyFormat = (prefix: string, suffix: string = prefix) => {
    const textarea = editorTextareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selText = script.substring(start, end);
    const replacement = `${prefix}${selText || 'text'}${suffix}`;
    const newText = script.substring(0, start) + replacement + script.substring(end);
    setScript(newText);
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + prefix.length, start + prefix.length + (selText ? selText.length : 4));
    }, 10);
  };

  const handleApplyBullet = () => {
    const textarea = editorTextareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const lines = script.split('\n');
    let charCount = 0;
    const newLines = lines.map((line) => {
      const lineStart = charCount;
      const lineEnd = charCount + line.length;
      charCount += line.length + 1;
      if (start >= lineStart && start <= lineEnd) {
        return line.startsWith('• ') ? line.slice(2) : `• ${line}`;
      }
      return line;
    });
    setScript(newLines.join('\n'));
  };

  const handleApplyNumbering = () => {
    const textarea = editorTextareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const lines = script.split('\n');
    let charCount = 0;
    const newLines = lines.map((line, idx) => {
      const lineStart = charCount;
      const lineEnd = charCount + line.length;
      charCount += line.length + 1;
      if (start >= lineStart && start <= lineEnd) {
        return /^\d+\.\s/.test(line) ? line.replace(/^\d+\.\s/, '') : `${idx + 1}. ${line}`;
      }
      return line;
    });
    setScript(newLines.join('\n'));
  };

  const handleApplyChecklist = () => {
    const textarea = editorTextareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const lines = script.split('\n');
    let charCount = 0;
    const newLines = lines.map((line) => {
      const lineStart = charCount;
      const lineEnd = charCount + line.length;
      charCount += line.length + 1;
      if (start >= lineStart && start <= lineEnd) {
        return line.startsWith('[ ] ') ? line.slice(4) : `[ ] ${line}`;
      }
      return line;
    });
    setScript(newLines.join('\n'));
  };

  return (
    <div className="flex h-screen w-screen bg-[#ffffff] dark:bg-[#09090b] text-[#18181b] dark:text-[#f4f4f5] overflow-hidden select-none font-sans antialiased transition-colors duration-200">
      {/* =========================================================================
          LEFT SIDEBAR (Navigation, Recents, Brand, Protection & Minimal Theme Switch)
          ========================================================================= */}
      <aside className="w-[240px] shrink-0 bg-[#fcfcfb] dark:bg-[#121214] border-r border-[#f0eee9] dark:border-[#27272a] flex flex-col justify-between p-4.5 pt-3.5 select-none transition-colors duration-200">
        <div className="flex flex-col h-full">
          {/* Brand Header & Window Drag Area */}
          <div
            onDoubleClick={handleToggleMaximize}
            className="flex items-center px-1.5 py-1 mb-5 drag-region cursor-default"
          >
            <div className="flex items-center no-drag">
              <img
                src={isDark ? flowLogoWhite : flowLogoBlack}
                alt="Flow"
                className="h-[38px] w-auto max-w-[150px] object-contain object-left select-none pointer-events-none transition-opacity duration-150"
              />
            </div>
          </div>

          {/* Main Navigation Stack */}
          <nav className="space-y-1">
            <button
              onClick={() => setActiveNav('script')}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition-all duration-150 cursor-pointer active:scale-[0.98] ${
                activeNav === 'script'
                  ? 'bg-[#f0eee9] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]'
                  : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23]'
              }`}
            >
              <FileText className="w-4 h-4 stroke-[1.9]" />
              <span>Script</span>
            </button>

            <button
              onClick={() => setActiveNav('presets')}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition-all duration-150 cursor-pointer active:scale-[0.98] ${
                activeNav === 'presets'
                  ? 'bg-[#f0eee9] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]'
                  : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23]'
              }`}
            >
              <Layers className="w-4 h-4 stroke-[1.9]" />
              <span>Presets</span>
            </button>

            <button
              onClick={() => setActiveNav('settings')}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition-all duration-150 cursor-pointer active:scale-[0.98] ${
                activeNav === 'settings'
                  ? 'bg-[#f0eee9] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]'
                  : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23]'
              }`}
            >
              <SettingsIcon className="w-4 h-4 stroke-[1.9]" />
              <span>Settings</span>
            </button>
          </nav>

          {/* Recents Section */}
          <div className="mt-6 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between px-3 pb-2">
              <span className="text-[11px] font-medium text-[#9ca3af] dark:text-[#71717a] uppercase tracking-wider">
                Recents
              </span>
              <button
                type="button"
                onClick={onCreateScript}
                className="w-5 h-5 flex items-center justify-center rounded-md text-[#9ca3af] dark:text-[#71717a] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23] transition-colors cursor-pointer"
                title="Create new script"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2]" />
              </button>
            </div>

            <div className="space-y-0.5 overflow-y-auto flex-1 pr-1">
              {scripts.map((item) => {
                const isActive = item.id === (activeScriptId || currentItem.id);
                const isRenaming = renamingScriptId === item.id;

                if (isRenaming) {
                  return (
                    <div key={item.id} className="px-1 py-0.5">
                      <input
                        type="text"
                        value={renameInputVal}
                        onChange={(e) => setRenameInputVal(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveRename(item.id);
                          if (e.key === 'Escape') setRenamingScriptId(null);
                        }}
                        onBlur={() => handleSaveRename(item.id)}
                        autoFocus
                        className="w-full px-2.5 py-1.5 text-[13px] font-medium rounded-lg border border-blue-500 bg-white dark:bg-[#18181b] text-[#18181b] dark:text-[#f4f4f5] outline-none shadow-xs"
                      />
                    </div>
                  );
                }

                return (
                  <div
                    key={item.id}
                    onClick={() => onSelectScript?.(item.id)}
                    onContextMenu={(e) => handleScriptContextMenu(e, item)}
                    className={`group w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] font-medium transition-all duration-150 cursor-pointer text-left select-none active:scale-[0.99] ${
                      isActive
                        ? 'bg-[#f0eee9] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]'
                        : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23]'
                    }`}
                    title="Right-click for options (Rename, Duplicate, Delete)"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <FileText className="w-3.5 h-3.5 shrink-0 stroke-[1.8] text-[#9ca3af] dark:text-[#71717a]" />
                      <span className="truncate">{item.title}</span>
                    </div>

                    {/* Quick 3-dots more menu button on hover */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleScriptContextMenu(e, item);
                      }}
                      className="opacity-0 group-hover:opacity-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70 p-1 rounded-md transition-opacity text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                      title="Script options"
                    >
                      <MoreHorizontal className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}

              {/* + New Script Button */}
              <button
                type="button"
                onClick={onCreateScript}
                className="w-full flex items-center gap-2 px-3 py-2 text-[13px] font-medium text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23] rounded-lg cursor-pointer transition-all duration-150 active:scale-[0.98] mt-1"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2]" />
                <span>New Script</span>
              </button>
            </div>
          </div>

          {/* Left Sidebar Footer (Protection Status, Minimal Theme Toggle & Options) */}
          <div className="pt-3 border-t border-[#f0eee9] dark:border-[#27272a] space-y-2 mt-auto">
            {/* Capture Exclusion Status Row */}
            <div
              onClick={() => handleCaptureToggle(!settings.captureExclusion)}
              className="flex items-center justify-between px-2 py-1.5 text-xs text-[#374151] dark:text-[#d4d4d8] hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23] rounded-lg cursor-pointer transition-colors"
              title="Click to toggle Windows SetWindowDisplayAffinity capture protection"
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full ${
                    settings.captureExclusion ? 'bg-[#22c55e]' : 'bg-amber-500'
                  }`}
                />
                <span className="font-medium text-[12px]">Capture Excluded</span>
              </div>
              <Shield className="w-4 h-4 text-[#9ca3af] dark:text-[#71717a] stroke-[1.7]" />
            </div>

            {/* Small Minimal Theme Switcher */}
            <div className="flex items-center justify-between px-2 py-1.5 text-xs rounded-lg transition-colors hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23]">
              <div className="flex items-center gap-2">
                {isDark ? (
                  <Moon className="w-3.5 h-3.5 text-sky-400 stroke-[1.9] transition-transform duration-200" />
                ) : (
                  <Sun className="w-3.5 h-3.5 text-amber-500 stroke-[1.9] transition-transform duration-200" />
                )}
                <span className="font-medium text-[12px] text-[#374151] dark:text-[#d4d4d8]">
                  {isDark ? 'Dark mode' : 'Light mode'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => updateSetting('theme', isDark ? 'light' : 'dark')}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  isDark ? 'bg-sky-500' : 'bg-zinc-200'
                }`}
                aria-label="Toggle dark mode"
                title={isDark ? "Switch to light mode" : "Switch to dark mode"}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs ring-0 transition duration-200 ease-in-out ${
                    isDark ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Version and Three Dots Menu */}
            <div className="flex items-center justify-between px-2 text-[12px] text-[#9ca3af] dark:text-[#71717a] relative">
              <span className="font-mono">v1.1.0</span>
              <button
                onClick={() => setShowSidebarMenu(!showSidebarMenu)}
                className="p-1 rounded-md text-[#9ca3af] dark:text-[#71717a] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23] transition-colors cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {/* Sidebar popup menu */}
              {showSidebarMenu && (
                <div className="absolute bottom-7 right-0 w-48 bg-white dark:bg-[#1c1c1f] rounded-xl shadow-lg border border-[#e5e5e0] dark:border-[#2e2e32] py-1.5 z-50 text-xs text-[#374151] dark:text-[#d4d4d8]">
                  <button
                    onClick={() => {
                      setShowShortcutsModal(true);
                      setShowSidebarMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Keyboard className="w-3.5 h-3.5" />
                    <span>View Shortcuts</span>
                  </button>
                  <button
                    onClick={() => {
                      updateSetting('captureExclusion', !settings.captureExclusion);
                      setShowSidebarMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Toggle Protection</span>
                  </button>
                  <button
                    onClick={() => {
                      updateSetting('theme', isDark ? 'light' : 'dark');
                      setShowSidebarMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                    <span>Switch to {isDark ? 'Light' : 'Dark'} Mode</span>
                  </button>
                  <div className="h-px bg-[#f0eee9] dark:bg-[#27272a] my-1" />
                  <div className="px-3 py-1 text-[10px] text-[#9ca3af] dark:text-[#71717a]">
                    Flow v1.1.0 (Windows Native)
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* =========================================================================
          CENTER WORKSPACE (Header breadcrumbs, Document Editor, Formatting Toolbar)
          ========================================================================= */}
      <main className="flex-1 flex flex-col bg-[#ffffff] dark:bg-[#09090b] overflow-hidden min-w-0 transition-colors duration-200">
        {/* Top Header Navigation Row (Breadcrumbs, History Arrows, More Options) */}
        <header
          onDoubleClick={handleToggleMaximize}
          className="flex items-center justify-between px-8 pt-3.5 pb-2 shrink-0 drag-region"
        >
          {/* Breadcrumbs & Navigation Arrows */}
          <div className="flex items-center gap-3 no-drag">
            <div className="flex items-center gap-1 text-[#9ca3af] dark:text-[#71717a]">
              <button
                onClick={() => {
                  const idx = scripts.findIndex((s) => s.id === currentItem.id);
                  if (idx > 0) onSelectScript?.(scripts[idx - 1].id);
                }}
                className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23] text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] cursor-pointer transition-all active:scale-95"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  const idx = scripts.findIndex((s) => s.id === currentItem.id);
                  if (idx >= 0 && idx < scripts.length - 1) onSelectScript?.(scripts[idx + 1].id);
                }}
                className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23] text-[#d1d5db] dark:text-[#3f3f46] hover:text-[#18181b] dark:hover:text-[#f4f4f5] cursor-pointer transition-all active:scale-95"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center text-[13px]">
              <span className="text-[#9ca3af] dark:text-[#71717a]">Scripts</span>
              <span className="text-[#d1d5db] dark:text-[#3f3f46] mx-1.5">/</span>
              <span className="font-semibold text-[#18181b] dark:text-[#f4f4f5] truncate max-w-xs">{currentItem.title}</span>
            </div>
          </div>

          {/* Right Header: More Menu */}
          <div className="flex items-center no-drag">
            <div className="relative">
              <button
                onClick={() => setShowDocMenu(!showDocMenu)}
                className="w-7 h-7 flex items-center justify-center rounded-lg text-[#9ca3af] dark:text-[#71717a] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f4f3ef] dark:hover:bg-[#1f1f23] transition-colors cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {showDocMenu && (
                <div className="absolute right-0 top-8 w-48 bg-white dark:bg-[#1c1c1f] rounded-xl shadow-xl border border-[#e5e5e0] dark:border-[#2e2e32] py-1.5 z-50 text-xs text-[#374151] dark:text-[#d4d4d8]">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(script);
                      setShowDocMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Full Script</span>
                  </button>
                  <button
                    onClick={() => {
                      const blob = new Blob([script], { type: 'text/plain;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${currentItem.title.replace(/\s+/g, '_')}.txt`;
                      a.click();
                      setShowDocMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export as Text</span>
                  </button>
                  {scripts.length > 1 && (
                    <>
                      <div className="h-px bg-[#f0eee9] dark:bg-[#27272a] my-1" />
                      <button
                        onClick={() => {
                          onDeleteScript?.(currentItem.id);
                          setShowDocMenu(false);
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Script</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* View Switching: Script (default) vs Presets vs Settings */}
        {activeNav === 'script' && (
          <div className="flex-1 flex flex-col px-10 pt-4 pb-8 overflow-y-auto max-w-4xl w-full mx-auto">
            {/* Title & Subtitle Section */}
            <div className="mb-4">
              <input
                type="text"
                value={currentItem.title}
                onChange={(e) => onUpdateActiveScript?.({ title: e.target.value })}
                className="text-[32px] font-bold tracking-tight text-[#18181b] dark:text-[#f4f4f5] bg-transparent border-none outline-none w-full leading-tight placeholder-[#9ca3af] dark:placeholder-[#52525b]"
                placeholder="Script Title"
              />
              <input
                type="text"
                value={currentItem.description}
                onChange={(e) => onUpdateActiveScript?.({ description: e.target.value })}
                className="text-[14px] text-[#6b7280] dark:text-[#a1a1aa] font-normal bg-transparent border-none outline-none w-full mt-1.5 placeholder-[#9ca3af] dark:placeholder-[#52525b]"
                placeholder="Presentation script description"
              />
            </div>

            {/* Stat Badges / Pills Row */}
            <div className="flex items-center gap-2 mb-6">
              {/* Words Pill */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#e8e6df] dark:border-[#27272a] bg-[#faf9f6] dark:bg-[#18181b] text-[12px] font-medium text-[#374151] dark:text-[#d4d4d8] shadow-2xs hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors">
                <FileText className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa] stroke-[1.8]" />
                <span>{words} words</span>
              </div>

              {/* Time Estimate Pill */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#e8e6df] dark:border-[#27272a] bg-[#faf9f6] dark:bg-[#18181b] text-[12px] font-medium text-[#374151] dark:text-[#d4d4d8] shadow-2xs hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors">
                <CirclePause className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa] stroke-[1.8]" />
                <span>{timeFormatted}</span>
              </div>

              {/* WPM Pill */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#e8e6df] dark:border-[#27272a] bg-[#faf9f6] dark:bg-[#18181b] text-[12px] font-medium text-[#374151] dark:text-[#d4d4d8] shadow-2xs hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors">
                <AudioWaveform className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa] stroke-[1.8]" />
                <span>{targetWpm} WPM</span>
              </div>
            </div>

            {/* Rich Formatting Toolbar */}
            <div className="border border-[#e8e6df] dark:border-[#27272a] bg-white dark:bg-[#18181b] rounded-2xl p-2 px-3 flex items-center justify-between shadow-2xs mb-6 relative transition-colors">
              {/* Left Toolbar Controls */}
              <div className="flex items-center">
                {/* Font Size Selector Dropdown: "Aa 17px v" */}
                <div className="relative">
                  <button
                    onClick={() => setShowFontSizeMenu(!showFontSizeMenu)}
                    className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] text-[13px] font-medium text-[#374151] dark:text-[#d4d4d8] cursor-pointer transition-all active:scale-[0.98]"
                  >
                    <span className="font-serif font-bold text-sm">Aa</span>
                    <span>{settings.fontSize || 17}px</span>
                    <ChevronDown className="w-3 h-3 text-[#6b7280] dark:text-[#a1a1aa]" />
                  </button>

                  {/* Font Size Dropdown Popover */}
                  {showFontSizeMenu && (
                    <div className="absolute left-0 top-9 w-24 bg-white dark:bg-[#1c1c1f] rounded-xl shadow-lg border border-[#e5e5e0] dark:border-[#2e2e32] py-1 z-50 text-xs text-[#374151] dark:text-[#d4d4d8]">
                      {[14, 15, 16, 17, 18, 20, 22, 24].map((sz) => (
                        <button
                          key={sz}
                          onClick={() => {
                            updateSetting('fontSize', sz);
                            setShowFontSizeMenu(false);
                          }}
                          className={`w-full text-left px-3 py-1.5 hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] cursor-pointer transition-colors ${
                            (settings.fontSize || 17) === sz ? 'font-bold bg-[#f0eee9] dark:bg-[#27272a]' : ''
                          }`}
                        >
                          {sz}px
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Vertical Divider */}
                <div className="w-px h-4 bg-[#e8e6df] dark:bg-[#27272a] mx-2" />

                {/* Text Styles (B, I, U, S) */}
                <div className="flex items-center gap-0.5">
                  <button
                    onClick={() => {
                      setIsBold(!isBold);
                      handleApplyFormat('**');
                    }}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-sm transition-all cursor-pointer active:scale-95 ${
                      isBold ? 'bg-[#f0eee9] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]' : 'text-[#374151] dark:text-[#d4d4d8] hover:bg-[#f4f3ef] dark:hover:bg-[#27272a]'
                    }`}
                    title="Bold"
                  >
                    B
                  </button>

                  <button
                    onClick={() => {
                      setIsItalic(!isItalic);
                      handleApplyFormat('*');
                    }}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center italic font-serif text-sm transition-all cursor-pointer active:scale-95 ${
                      isItalic ? 'bg-[#f0eee9] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]' : 'text-[#374151] dark:text-[#d4d4d8] hover:bg-[#f4f3ef] dark:hover:bg-[#27272a]'
                    }`}
                    title="Italic"
                  >
                    I
                  </button>

                  <button
                    onClick={() => {
                      setIsUnderline(!isUnderline);
                      handleApplyFormat('<u>', '</u>');
                    }}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center underline text-sm transition-all cursor-pointer active:scale-95 ${
                      isUnderline ? 'bg-[#f0eee9] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]' : 'text-[#374151] dark:text-[#d4d4d8] hover:bg-[#f4f3ef] dark:hover:bg-[#27272a]'
                    }`}
                    title="Underline"
                  >
                    U
                  </button>

                  <button
                    onClick={() => {
                      setIsStrikethrough(!isStrikethrough);
                      handleApplyFormat('~~');
                    }}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center line-through text-sm transition-all cursor-pointer active:scale-95 ${
                      isStrikethrough ? 'bg-[#f0eee9] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]' : 'text-[#374151] dark:text-[#d4d4d8] hover:bg-[#f4f3ef] dark:hover:bg-[#27272a]'
                    }`}
                    title="Strikethrough"
                  >
                    S
                  </button>
                </div>

                {/* Vertical Divider */}
                <div className="w-px h-4 bg-[#e8e6df] dark:bg-[#27272a] mx-2" />

                {/* List Buttons */}
                <div className="flex items-center gap-0.5">
                  <button
                    onClick={handleApplyBullet}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#374151] dark:text-[#d4d4d8] hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] transition-all cursor-pointer active:scale-95"
                    title="Bulleted List"
                  >
                    <List className="w-4 h-4" />
                  </button>
                  <button
                    onClick={handleApplyNumbering}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#374151] dark:text-[#d4d4d8] hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] transition-all cursor-pointer active:scale-95"
                    title="Numbered List"
                  >
                    <ListOrdered className="w-4 h-4" />
                  </button>
                  <button
                    onClick={handleApplyChecklist}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#374151] dark:text-[#d4d4d8] hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] transition-all cursor-pointer active:scale-95"
                    title="Task List"
                  >
                    <CheckSquare className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Right Toolbar Controls: Keyboard Shortcuts & Fullscreen Preview */}
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setShowShortcutsModal(true)}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] transition-all cursor-pointer active:scale-95"
                  title="Keyboard Shortcuts"
                >
                  <Keyboard className="w-4 h-4" />
                </button>
                <button
                  onClick={handleStartPrompterAction}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] transition-all cursor-pointer active:scale-95"
                  title="Fullscreen Prompter View"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Script Text Editor Area */}
            <div className="flex-1 flex flex-col">
              <textarea
                ref={editorTextareaRef}
                value={script}
                onChange={(e) => {
                  setScript(e.target.value);
                  onUpdateActiveScript?.({ text: e.target.value });
                }}
                style={{
                  fontSize: `${settings.fontSize || 17}px`,
                  lineHeight: `${settings.lineHeight || 1.7}`,
                }}
                className="w-full flex-1 min-h-[380px] bg-transparent border-none outline-none resize-none text-[#27272a] dark:text-[#e4e4e7] font-normal leading-relaxed placeholder-[#9ca3af] dark:placeholder-[#52525b] selection:bg-[#eae8e1] dark:selection:bg-[#3f3f46] transition-colors"
                placeholder="Type your presentation script here..."
                spellCheck={false}
              />
            </div>
          </div>
        )}

        {/* View B: Presets Gallery */}
        {activeNav === 'presets' && (
          <div className="flex-1 p-10 overflow-y-auto max-w-4xl w-full mx-auto">
            <h2 className="text-2xl font-bold tracking-tight text-[#18181b] dark:text-[#f4f4f5] mb-1">Prompter Presets</h2>
            <p className="text-sm text-[#6b7280] dark:text-[#a1a1aa] mb-6">
              Instant speed, typography, and sensitivity configurations tailored for different presentation formats.
            </p>

            <div className="grid grid-cols-2 gap-4">
              {[
                {
                  name: 'Executive Keynote',
                  desc: 'Paced cadence for high-impact announcements with voice sync.',
                  wpm: 140,
                  fontSize: 20,
                  mode: 'voice',
                  sens: 75,
                },
                {
                  name: 'Fast Pitch / Demo',
                  desc: 'Energetic delivery pace tailored for 3-minute product demos.',
                  wpm: 185,
                  fontSize: 17,
                  mode: 'voice',
                  sens: 70,
                },
                {
                  name: 'Natural Vlog / Creator',
                  desc: 'Comfortable speaking rate with auto-pause on pauses.',
                  wpm: 160,
                  fontSize: 18,
                  mode: 'voice',
                  sens: 65,
                },
                {
                  name: 'Steady Manual Scroll',
                  desc: 'Continuous scroll with spotlighted active line for strict timing.',
                  wpm: 130,
                  fontSize: 22,
                  mode: 'manual',
                  sens: 50,
                },
              ].map((p, i) => (
                <div
                  key={i}
                  className="p-5 rounded-2xl border border-[#e8e6df] dark:border-[#27272a] bg-[#faf9f6] dark:bg-[#18181b] hover:bg-white dark:hover:bg-[#1f1f23] hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">{p.name}</span>
                      <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-[#f0eee9] dark:bg-[#27272a] text-[#374151] dark:text-[#d4d4d8]">
                        {p.wpm} WPM
                      </span>
                    </div>
                    <p className="text-xs text-[#6b7280] dark:text-[#a1a1aa] leading-relaxed mb-4">{p.desc}</p>
                  </div>
                  <button
                    onClick={() => {
                      updateSetting('speed', p.wpm);
                      updateSetting('fontSize', p.fontSize);
                      updateSetting('playbackMode', p.mode as any);
                      updateSetting('voiceSensitivity', p.sens);
                      setActiveNav('script');
                    }}
                    className="w-full py-2 bg-[#18181b] dark:bg-[#27272a] hover:bg-black dark:hover:bg-[#3f3f46] text-white text-xs font-medium rounded-xl transition-all cursor-pointer active:scale-[0.98]"
                  >
                    Apply Preset
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* View C: App Settings */}
        {activeNav === 'settings' && (
          <div className="flex-1 p-10 overflow-y-auto max-w-4xl w-full mx-auto space-y-8">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[#18181b] dark:text-[#f4f4f5] mb-1">Preferences</h2>
              <p className="text-sm text-[#6b7280] dark:text-[#a1a1aa]">
                Configure display targets, appearance, screen-capture protection, and speech recognition models.
              </p>
            </div>

            {/* Appearance Preference */}
            <div className="p-5 rounded-2xl border border-[#e8e6df] dark:border-[#27272a] bg-[#faf9f6] dark:bg-[#18181b] flex items-center justify-between transition-colors">
              <div>
                <h3 className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">Appearance Theme</h3>
                <p className="text-xs text-[#6b7280] dark:text-[#a1a1aa] mt-1 max-w-lg">
                  Switch between luminous clean light mode and deep obsidian dark mode for the app and notch.
                </p>
              </div>
              <div className="flex items-center p-1 bg-[#f0eee9] dark:bg-[#27272a] rounded-xl border border-[#e8e6df] dark:border-zinc-700/60">
                <button
                  onClick={() => updateSetting('theme', 'light')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    !isDark
                      ? 'bg-white text-[#18181b] shadow-xs'
                      : 'text-[#6b7280] hover:text-[#18181b]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5 text-amber-500" />
                  <span>Light</span>
                </button>
                <button
                  onClick={() => updateSetting('theme', 'dark')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    isDark
                      ? 'bg-[#18181b] text-white shadow-xs'
                      : 'text-[#6b7280] hover:text-[#18181b]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5 text-sky-400" />
                  <span>Dark</span>
                </button>
              </div>
            </div>

            {/* Target Display */}
            <div className="p-5 rounded-2xl border border-[#e8e6df] dark:border-[#27272a] bg-[#faf9f6] dark:bg-[#18181b] space-y-4 transition-colors">
              <h3 className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">Display Output</h3>
              <p className="text-xs text-[#6b7280] dark:text-[#a1a1aa]">
                Choose which monitor the Dynamic Island notch docks onto:
              </p>
              <div className="space-y-2">
                {displays.length > 0 ? (
                  displays.map((disp) => (
                    <label
                      key={disp.id}
                      className={`flex items-center justify-between p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                        settings.displayId === disp.id || (settings.displayId === -1 && disp.isPrimary)
                          ? 'border-[#18181b] dark:border-sky-500 bg-white dark:bg-[#121214] font-medium'
                          : 'border-[#e8e6df] dark:border-[#27272a] hover:bg-white dark:hover:bg-[#121214] text-[#6b7280] dark:text-[#a1a1aa]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="display"
                          checked={
                            settings.displayId === disp.id || (settings.displayId === -1 && disp.isPrimary)
                          }
                          onChange={() => updateSetting('displayId', disp.id)}
                          className="accent-[#18181b] dark:accent-sky-500"
                        />
                        <span className="text-[#18181b] dark:text-[#f4f4f5]">{disp.label}</span>
                      </div>
                      <span className="text-[11px] text-[#9ca3af] dark:text-[#71717a]">
                        {disp.bounds.width}x{disp.bounds.height}
                      </span>
                    </label>
                  ))
                ) : (
                  <div className="text-xs text-[#9ca3af] dark:text-[#71717a]">Primary System Display (Docked to top edge)</div>
                )}
              </div>
            </div>

            {/* Windows Privacy & Capture Protection */}
            <div className="p-5 rounded-2xl border border-[#e8e6df] dark:border-[#27272a] bg-[#faf9f6] dark:bg-[#18181b] flex items-center justify-between transition-colors">
              <div>
                <h3 className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">Capture Exclusion (WDA_EXCLUDEFROMCAPTURE)</h3>
                <p className="text-xs text-[#6b7280] dark:text-[#a1a1aa] mt-1 max-w-lg">
                  Hides the teleprompter completely from Zoom, Teams, OBS, and screen recordings via native Windows API.
                </p>
              </div>
              <div
                onClick={() => handleCaptureToggle(!settings.captureExclusion)}
                className={`w-10 h-6 rounded-full transition-colors cursor-pointer relative shrink-0 ${
                  settings.captureExclusion ? 'bg-[#18181b] dark:bg-sky-500' : 'bg-zinc-200 dark:bg-zinc-700'
                }`}
              >
                <div
                  className={`w-5 h-5 bg-white rounded-full absolute top-0.5 transition-transform shadow-xs ${
                    settings.captureExclusion ? 'translate-x-4.5' : 'translate-x-0.5'
                  }`}
                />
              </div>
            </div>

            {/* Whisper Status */}
            <div className="p-5 rounded-2xl border border-[#e8e6df] dark:border-[#27272a] bg-[#faf9f6] dark:bg-[#18181b] space-y-2 transition-colors">
              <h3 className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">Whisper Speech Recognition Model</h3>
              <p className="text-xs text-[#6b7280] dark:text-[#a1a1aa]">
                Status: {whisperStatus?.modelLoaded ? 'Whisper Tiny.en (~180ms Real-Time Inference) Loaded & Active' : 'Embedded Hybrid VAD & Whisper Fallback Active'}
              </p>
            </div>
          </div>
        )}
      </main>

      {/* =========================================================================
          RIGHT SIDEBAR (Voice Follow Settings, Start Teleprompter CTA, VU Meter, Shortcuts)
          ========================================================================= */}
      <aside className="w-[340px] shrink-0 bg-[#fcfcfb] dark:bg-[#121214] border-l border-[#f0eee9] dark:border-[#27272a] flex flex-col justify-between p-6 pt-3.5 select-none overflow-y-auto transition-colors duration-200">
        <div className="space-y-4">
          {/* Top Custom Window Titlebar Controls */}
          <div
            onDoubleClick={handleToggleMaximize}
            className="flex items-center justify-end h-7 -mr-2.5 -mt-1.5 drag-region"
          >
            <div className="flex items-center gap-0.5 no-drag">
              {/* Minimize */}
              <button
                onClick={() => window.electronAPI?.minimizeWindow()}
                className="w-8 h-7 flex items-center justify-center rounded-md text-[#71717a] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f0eee9] dark:hover:bg-[#1f1f23] transition-colors cursor-pointer"
                title="Minimize"
              >
                <Minus className="w-3.5 h-3.5 stroke-[1.8]" />
              </button>

              {/* Maximize / Restore */}
              <button
                onClick={handleToggleMaximize}
                className="w-8 h-7 flex items-center justify-center rounded-md text-[#71717a] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#f0eee9] dark:hover:bg-[#1f1f23] transition-colors cursor-pointer"
                title={isMaximized ? 'Restore' : 'Maximize'}
              >
                {isMaximized ? (
                  <Copy className="w-3 h-3 stroke-[1.8] rotate-180" />
                ) : (
                  <Square className="w-3 h-3 stroke-[1.8]" />
                )}
              </button>

              {/* Close */}
              <button
                onClick={() => window.electronAPI?.closeApp()}
                className="w-8 h-7 flex items-center justify-center rounded-md text-[#71717a] dark:text-[#a1a1aa] hover:text-white hover:bg-[#ef4444] transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-3.5 h-3.5 stroke-[1.8]" />
              </button>
            </div>
          </div>

          {/* 1. Hero Start Teleprompter Button */}
          <button
            onClick={handleStartPrompterAction}
            className={`w-full rounded-2xl py-3.5 px-4 flex items-center justify-between shadow-xs hover:shadow-md transition-all cursor-pointer active:scale-[0.985] ${
              isDark
                ? 'bg-white hover:bg-zinc-100 text-[#18181b]'
                : 'bg-[#18181b] hover:bg-black text-white'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Play className="w-4 h-4 fill-current stroke-[2]" />
              <span className="font-medium text-[14px] tracking-tight">Start Teleprompter</span>
            </div>
            <span
              className={`font-mono text-[11px] px-2 py-0.5 rounded-md font-medium border ${
                isDark
                  ? 'bg-zinc-100 text-[#18181b] border-zinc-300'
                  : 'bg-[#27272a] text-[#d4d4d8] border-zinc-700/60'
              }`}
            >
              Space
            </span>
          </button>

          {/* 2. Mode Selector: Segmented Control [Manual | Voice Follow] */}
          <div className="bg-[#f0eee9] dark:bg-[#1c1c1f] p-1 rounded-2xl flex gap-1 border border-[#e8e6df] dark:border-[#27272a] transition-colors">
            {/* Manual Button */}
            <button
              onClick={() => updateSetting('playbackMode', 'manual')}
              className={`flex-1 py-2 text-xs font-medium rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98] ${
                settings.playbackMode === 'manual'
                  ? 'bg-white dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5] shadow-xs'
                  : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5]'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              <span>Manual</span>
            </button>

            {/* Voice Follow Button */}
            <button
              onClick={() => updateSetting('playbackMode', 'voice')}
              className={`flex-1 py-2 text-xs font-medium rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98] ${
                settings.playbackMode === 'voice'
                  ? 'bg-white dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5] shadow-xs'
                  : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5]'
              }`}
            >
              <AudioWaveform className="w-3.5 h-3.5" />
              <span>Voice Follow</span>
            </button>
          </div>

          {/* 3. Microphone Selector with Cutoff Control */}
          <div className="relative">
            <div className="flex items-center justify-between py-0.5">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => updateSetting('micEnabled', !settings.micEnabled)}
                  className={`flex items-center gap-1.5 px-1 py-0.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    settings.micEnabled
                      ? 'text-[#18181b] dark:text-[#f4f4f5]'
                      : 'text-zinc-400 dark:text-zinc-500 hover:text-zinc-600 dark:hover:text-zinc-400'
                  }`}
                  title={settings.micEnabled ? 'Click to cut off microphone' : 'Click to enable microphone'}
                >
                  {settings.micEnabled ? (
                    <Mic className="w-4 h-4 stroke-[1.9] text-blue-600 dark:text-sky-400" />
                  ) : (
                    <MicOff className="w-4 h-4 stroke-[1.8] text-zinc-400 dark:text-zinc-500" />
                  )}
                  <span>Microphone</span>
                </button>
              </div>

              {/* Device Selector & Hardware Cutoff Switch */}
              <div className="flex items-center gap-2">
                {/* Microphone Dropdown Button */}
                <button
                  onClick={() => setShowMicMenu(!showMicMenu)}
                  className="flex items-center gap-1 text-xs text-[#374151] dark:text-[#d4d4d8] hover:text-[#18181b] dark:hover:text-[#f4f4f5] cursor-pointer transition-colors"
                >
                  <span className="truncate max-w-[110px]">{selectedMicName}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa]" />
                </button>

                {/* Instant Cutoff Switch */}
                <div
                  onClick={() => updateSetting('micEnabled', !settings.micEnabled)}
                  className={`w-9 h-5 rounded-full transition-colors cursor-pointer relative shrink-0 ${
                    settings.micEnabled ? 'bg-[#18181b] dark:bg-sky-500' : 'bg-zinc-200 dark:bg-zinc-700'
                  }`}
                  title={settings.micEnabled ? 'Microphone Active (Click to cut off)' : 'Microphone Cut Off (Clean background audio)'}
                >
                  <div
                    className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-transform shadow-xs ${
                      settings.micEnabled ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </div>
              </div>
            </div>

            {/* Microphone Menu */}
            {showMicMenu && (
              <div className="absolute right-0 top-7 w-60 bg-white dark:bg-[#1c1c1f] rounded-xl shadow-lg border border-[#e5e5e0] dark:border-[#2e2e32] py-1 z-50 text-xs text-[#374151] dark:text-[#d4d4d8]">
                {microphones.length > 0 ? (
                  microphones.map((m) => (
                    <button
                      key={m.deviceId}
                      onClick={() => {
                        updateSetting('audioDeviceId', m.deviceId);
                        setShowMicMenu(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] truncate cursor-pointer transition-colors ${
                        settings.audioDeviceId === m.deviceId ? 'font-bold bg-[#f0eee9] dark:bg-[#27272a]' : ''
                      }`}
                    >
                      {m.label || `Microphone (${m.deviceId.slice(0, 8)})`}
                    </button>
                  ))
                ) : (
                  <div className="px-3 py-1.5 text-xs text-[#9ca3af] dark:text-[#71717a]">Default (Realtek Audio)</div>
                )}
              </div>
            )}
          </div>

          {/* 4. Segmented VU Meter (32 vertical rounded dashes) */}
          <div className="w-full flex items-center justify-between gap-[3px] py-1">
            {Array.from({ length: totalBars }).map((_, idx) => {
              const isLit = idx < activeBarsCount;
              return (
                <div
                  key={idx}
                  className={`flex-1 h-3.5 rounded-full transition-colors duration-150 ${
                    isLit ? 'bg-[#22c55e]' : 'bg-[#e5e7eb] dark:bg-[#27272a]'
                  }`}
                />
              );
            })}
          </div>

          {/* 5. Voice Follow Settings (Or Manual Scroll Settings when in Manual mode) */}
          {settings.playbackMode === 'voice' ? (
            <div className="space-y-4">
              <div className="text-[13px] font-semibold text-[#18181b] dark:text-[#f4f4f5] tracking-tight">
                Voice Follow Settings
              </div>

              {/* Match Sensitivity */}
              <div>
                <div className="flex items-center justify-between text-xs font-medium text-[#374151] dark:text-[#d4d4d8] mb-2">
                  <span>Match Sensitivity</span>
                  <span>{settings.voiceSensitivity || 70}%</span>
                </div>
                <input
                  type="range"
                  min="10"
                  max="100"
                  value={settings.voiceSensitivity || 70}
                  onChange={(e) => updateSetting('voiceSensitivity', Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#18181b] dark:accent-sky-400"
                />
              </div>

              {/* Update Speed */}
              <div>
                <div className="flex items-center justify-between text-xs font-medium text-[#374151] dark:text-[#d4d4d8] mb-2">
                  <span>Update Speed</span>
                  <span>{settings.updateSpeed || 300} ms</span>
                </div>
                <input
                  type="range"
                  min="100"
                  max="1000"
                  step="50"
                  value={settings.updateSpeed || 300}
                  onChange={(e) => updateSetting('updateSpeed', Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#18181b] dark:accent-sky-400"
                />
              </div>

              {/* Reading Lead (Words Ahead) */}
              <div>
                <div className="flex items-center justify-between text-xs font-medium text-[#374151] dark:text-[#d4d4d8] mb-1">
                  <span>Reading Lead (Words Ahead)</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">+{settings.leadWords ?? 3} words</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="6"
                  step="1"
                  value={settings.leadWords ?? 3}
                  onChange={(e) => updateSetting('leadWords', Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#18181b] dark:accent-sky-400"
                />
                <div className="flex justify-between text-[10px] text-[#9ca3af] dark:text-[#71717a] mt-0.5">
                  <span>Exact (0)</span>
                  <span className="text-zinc-600 dark:text-zinc-400 font-medium">3 words (Recommended)</span>
                  <span>Fast (6)</span>
                </div>
              </div>

              {/* Auto skip ahead Switch */}
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2 text-xs font-medium text-[#18181b] dark:text-[#f4f4f5]">
                  <Crosshair className="w-4 h-4 text-[#374151] dark:text-[#a1a1aa] stroke-[1.8]" />
                  <span>Auto skip ahead</span>
                </div>
                <div
                  onClick={() => updateSetting('autoSkipAhead', !settings.autoSkipAhead)}
                  className={`w-9 h-5 rounded-full transition-colors cursor-pointer relative ${
                    settings.autoSkipAhead !== false ? 'bg-[#18181b] dark:bg-sky-500' : 'bg-zinc-200 dark:bg-zinc-700'
                  }`}
                >
                  <div
                    className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-transform shadow-xs ${
                      settings.autoSkipAhead !== false ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </div>
              </div>

              {/* Pause on silence Switch */}
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2 text-xs font-medium text-[#18181b] dark:text-[#f4f4f5]">
                  <CirclePause className="w-4 h-4 text-[#374151] dark:text-[#a1a1aa] stroke-[1.8]" />
                  <span>Pause on silence</span>
                </div>
                <div
                  onClick={() => updateSetting('pauseOnSilence', !settings.pauseOnSilence)}
                  className={`w-9 h-5 rounded-full transition-colors cursor-pointer relative ${
                    settings.pauseOnSilence !== false ? 'bg-[#18181b] dark:bg-sky-500' : 'bg-zinc-200 dark:bg-zinc-700'
                  }`}
                >
                  <div
                    className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-transform shadow-xs ${
                      settings.pauseOnSilence !== false ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </div>
              </div>
            </div>
          ) : (
            /* Manual Mode Settings */
            <div className="space-y-4">
              <div className="text-[13px] font-semibold text-[#18181b] dark:text-[#f4f4f5] tracking-tight">
                Manual Scroll Settings
              </div>

              {/* Speed Slider */}
              <div>
                <div className="flex items-center justify-between text-xs font-medium text-[#374151] dark:text-[#d4d4d8] mb-2">
                  <span>Scroll Speed</span>
                  <span>{settings.speed || 185} WPM</span>
                </div>
                <input
                  type="range"
                  min="60"
                  max="280"
                  step="5"
                  value={settings.speed || 185}
                  onChange={(e) => updateSetting('speed', Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#18181b] dark:accent-sky-400"
                />
              </div>

              {/* Spotlight Line Toggle */}
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2 text-xs font-medium text-[#18181b] dark:text-[#f4f4f5]">
                  <Sparkles className="w-4 h-4 text-[#374151] dark:text-[#a1a1aa] stroke-[1.8]" />
                  <span>Highlight Active Line</span>
                </div>
                <div
                  onClick={() => updateSetting('highlightActiveLine', !settings.highlightActiveLine)}
                  className={`w-9 h-5 rounded-full transition-colors cursor-pointer relative ${
                    settings.highlightActiveLine ? 'bg-[#18181b] dark:bg-sky-500' : 'bg-zinc-200 dark:bg-zinc-700'
                  }`}
                >
                  <div
                    className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-transform shadow-xs ${
                      settings.highlightActiveLine ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 6. Bottom Shortcuts Card */}
        <div className="bg-[#faf9f6] dark:bg-[#18181b] border border-[#f0eee9] dark:border-[#27272a] rounded-2xl p-4 mt-6 space-y-3 transition-colors">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#18181b] dark:text-[#f4f4f5]">
            <Zap className="w-3.5 h-3.5 fill-[#18181b] dark:fill-[#f4f4f5] text-[#18181b] dark:text-[#f4f4f5]" />
            <span>Shortcuts</span>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="bg-[#f0eee9] dark:bg-[#27272a] border border-[#e5e3dc] dark:border-[#3f3f46] text-[#374151] dark:text-[#d4d4d8] font-mono text-[11px] font-medium px-2 py-0.5 rounded-md min-w-[28px] text-center">
                Space
              </span>
              <span className="text-[#6b7280] dark:text-[#a1a1aa]">Play / Pause</span>
            </div>

            <div className="flex items-center justify-between">
              <span className="bg-[#f0eee9] dark:bg-[#27272a] border border-[#e5e3dc] dark:border-[#3f3f46] text-[#374151] dark:text-[#d4d4d8] font-mono text-[11px] font-medium px-2 py-0.5 rounded-md min-w-[28px] text-center">
                ↑
              </span>
              <span className="text-[#6b7280] dark:text-[#a1a1aa]">Faster</span>
            </div>

            <div className="flex items-center justify-between">
              <span className="bg-[#f0eee9] dark:bg-[#27272a] border border-[#e5e3dc] dark:border-[#3f3f46] text-[#374151] dark:text-[#d4d4d8] font-mono text-[11px] font-medium px-2 py-0.5 rounded-md min-w-[28px] text-center">
                ↓
              </span>
              <span className="text-[#6b7280] dark:text-[#a1a1aa]">Slower</span>
            </div>

            <div className="flex items-center justify-between">
              <span className="bg-[#f0eee9] dark:bg-[#27272a] border border-[#e5e3dc] dark:border-[#3f3f46] text-[#374151] dark:text-[#d4d4d8] font-mono text-[11px] font-medium px-2 py-0.5 rounded-md min-w-[28px] text-center">
                Esc
              </span>
              <span className="text-[#6b7280] dark:text-[#a1a1aa]">Stop</span>
            </div>
          </div>
        </div>
      </aside>

      {/* =========================================================================
          KEYBOARD SHORTCUTS MODAL
          ========================================================================= */}
      {showShortcutsModal && (
        <div className="fixed inset-0 z-50 bg-black/40 dark:bg-black/60 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#18181b] rounded-2xl shadow-2xl border border-[#e5e5e0] dark:border-[#27272a] p-6 max-w-sm w-full space-y-4">
            <div className="flex items-center justify-between border-b border-[#f0eee9] dark:border-[#27272a] pb-3">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 fill-[#18181b] dark:fill-[#f4f4f5] text-[#18181b] dark:text-[#f4f4f5]" />
                <h3 className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">Keyboard Shortcuts</h3>
              </div>
              <button
                onClick={() => setShowShortcutsModal(false)}
                className="text-[#9ca3af] dark:text-[#71717a] hover:text-[#18181b] dark:hover:text-[#f4f4f5] p-1 rounded-md cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#6b7280] dark:text-[#a1a1aa]">Toggle Prompter Run</span>
                <kbd className="px-2 py-0.5 bg-[#f0eee9] dark:bg-[#27272a] text-[#374151] dark:text-[#d4d4d8] rounded text-[11px] font-mono border border-[#e5e3dc] dark:border-[#3f3f46]">
                  Space
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6b7280] dark:text-[#a1a1aa]">Exit to Editor</span>
                <kbd className="px-2 py-0.5 bg-[#f0eee9] dark:bg-[#27272a] text-[#374151] dark:text-[#d4d4d8] rounded text-[11px] font-mono border border-[#e5e3dc] dark:border-[#3f3f46]">
                  Esc
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6b7280] dark:text-[#a1a1aa]">Increase Reading Speed</span>
                <kbd className="px-2 py-0.5 bg-[#f0eee9] dark:bg-[#27272a] text-[#374151] dark:text-[#d4d4d8] rounded text-[11px] font-mono border border-[#e5e3dc] dark:border-[#3f3f46]">
                  ↑
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6b7280] dark:text-[#a1a1aa]">Decrease Reading Speed</span>
                <kbd className="px-2 py-0.5 bg-[#f0eee9] dark:bg-[#27272a] text-[#374151] dark:text-[#d4d4d8] rounded text-[11px] font-mono border border-[#e5e3dc] dark:border-[#3f3f46]">
                  ↓
                </kbd>
              </div>
              <div className="h-px bg-[#f0eee9] dark:bg-[#27272a] my-2" />
              <div className="text-[11px] text-[#9ca3af] dark:text-[#71717a] leading-relaxed">
                Global hotkeys (Alt+Space, Alt+Up, Alt+Down, Alt+Escape) remain active even when other apps have focus.
              </div>
            </div>

            <button
              onClick={() => setShowShortcutsModal(false)}
              className="w-full py-2 bg-[#18181b] dark:bg-[#27272a] hover:bg-black dark:hover:bg-[#3f3f46] text-white rounded-xl text-xs font-medium cursor-pointer transition-colors active:scale-[0.98]"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Context Menu for RECENTS script items */}
      {contextMenu &&
        createPortal(
          <div
            className="fixed inset-0 select-none"
            style={{ zIndex: 999998 }}
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu(null);
            }}
          >
            <div
              id="script-context-menu"
              className="fixed w-52 rounded-xl p-1.5 shadow-2xl border text-xs font-medium select-none bg-white dark:bg-[#18181b] border-[#e4e4e7] dark:border-[#27272a] text-[#18181b] dark:text-[#f4f4f5]"
              style={{
                left: `${contextMenu.x}px`,
                top: `${contextMenu.y}px`,
                zIndex: 999999,
                boxShadow: isDark
                  ? '0 16px 36px -4px rgba(0, 0, 0, 0.9), 0 0 0 1px rgba(255, 255, 255, 0.08)'
                  : '0 12px 28px -4px rgba(0, 0, 0, 0.18), 0 0 0 1px rgba(0, 0, 0, 0.04)',
              }}
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            >
              {/* Header with script name */}
              <div className="px-2.5 py-1.5 border-b border-[#f0eee9] dark:border-[#27272a] mb-1">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#9ca3af] dark:text-[#71717a]">
                  Script Options
                </div>
                <div className="font-semibold truncate text-[12px] text-[#18181b] dark:text-[#f4f4f5] mt-0.5">
                  {contextMenu.script.title}
                </div>
              </div>

              {/* Rename */}
              <button
                type="button"
                onClick={() => handleStartRename(contextMenu.script)}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa]" />
                <span>Rename</span>
              </button>

              {/* Duplicate */}
              <button
                type="button"
                onClick={() => handleDuplicate(contextMenu.script)}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa]" />
                <span>Duplicate</span>
              </button>

              {/* Copy Text */}
              <button
                type="button"
                onClick={() => handleCopyText(contextMenu.script)}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] transition-colors cursor-pointer"
              >
                {copiedScriptId === contextMenu.script.id ? (
                  <Check className="w-3.5 h-3.5 text-green-600" />
                ) : (
                  <Clipboard className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa]" />
                )}
                <span>{copiedScriptId === contextMenu.script.id ? 'Copied to Clipboard!' : 'Copy Text'}</span>
              </button>

              {/* Export .txt */}
              <button
                type="button"
                onClick={() => handleExportTxt(contextMenu.script)}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left hover:bg-[#f4f3ef] dark:hover:bg-[#27272a] transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa]" />
                <span>Export (.txt)</span>
              </button>

              {/* Divider */}
              <div className="my-1 border-t border-[#f0eee9] dark:border-[#27272a]" />

              {/* Delete */}
              <button
                type="button"
                onClick={() => handleDelete(contextMenu.script)}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Script</span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
