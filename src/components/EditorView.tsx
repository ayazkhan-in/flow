import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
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
  Sun,
  Moon,
  Pencil,
  Clipboard,
  Check,
  Sliders,
  Loader2,
  Cpu,
  Eye,
  RotateCcw,
  CaseSensitive,
  Bold,
  ALargeSmall,
  Timer,
  UnfoldVertical,
  MoveHorizontal,
  MoveVertical,
  Blend,
  AlignLeft,
  AlignCenter,
  AlignRight,
  RefreshCw,
} from 'lucide-react';
import { PrompterSettings, DisplayInfo, CaptureStatus, VoiceEngineStatus, ScriptItem, UpdateState } from '../types';
import { createEmptyScript } from '../constants';
import { AudioCapture } from '../utils/audioCapture';
import { trackEvent } from '../utils/analytics';
import { DynamicIslandPrompter } from './DynamicIslandPrompter';
import { RangeSlider } from './RangeSlider';
import flowLogoBlack from '../assets/flow-logo-black.png';
import flowLogoWhite from '../assets/flow-logo-white.png';
import wallpaperLight from '../assets/wallpaper-light.jpg';
import wallpaperDark from '../assets/wallpaper-dark.jpg';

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
  scripts = [],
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
  const [activeNav, setActiveNav] = useState<'script' | 'settings'>('script');
  const [appVersion, setAppVersion] = useState<string>(
    () => (typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0')
  );
  const [updateState, setUpdateState] = useState<UpdateState>({ status: 'idle' });
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [isTestSpeaking, setIsTestSpeaking] = useState<boolean>(false);
  const [voiceEngineStatus, setVoiceEngineStatus] = useState<VoiceEngineStatus | null>(null);
  const [isLoadingVoiceEngine, setIsLoadingVoiceEngine] = useState<boolean>(false);
  const [voiceEngineLoadError, setVoiceEngineLoadError] = useState<string | null>(null);
  const [isScreenPreviewActive, setIsScreenPreviewActive] = useState<boolean>(false);
  const [previewResetKey, setPreviewResetKey] = useState<number>(0);
  const [previewStageWidth, setPreviewStageWidth] = useState<number>(600);
  const previewStageRef = useRef<HTMLDivElement | null>(null);
  const prompterStartTimeRef = useRef<number | null>(null);
  const vuBarRefs = useRef<(HTMLDivElement | null)[]>([]);
  const lastActiveBarsRef = useRef<number>(-1);

  // UI Dropdowns and Popovers
  const [showFontSizeMenu, setShowFontSizeMenu] = useState<boolean>(false);
  const [showMicMenu, setShowMicMenu] = useState<boolean>(false);
  const [showDocMenu, setShowDocMenu] = useState<boolean>(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [showSidebarMenu, setShowSidebarMenu] = useState<boolean>(false);
  const [openControlPopover, setOpenControlPopover] = useState<
    'font' | 'weight' | 'align' | 'size' | 'speed' | 'lineHeight' | 'width' | 'height' | 'opacity' | null
  >(null);
  const controlToolbarRef = useRef<HTMLDivElement | null>(null);
  const fontSizeMenuRef = useRef<HTMLDivElement | null>(null);
  const micMenuRef = useRef<HTMLDivElement | null>(null);
  const docMenuRef = useRef<HTMLDivElement | null>(null);
  const sidebarMenuRef = useRef<HTMLDivElement | null>(null);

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
    navigator.clipboard?.writeText(targetScript.text || '').catch(() => {});
    setCopiedScriptId(targetScript.id);
    setTimeout(() => {
      setCopiedScriptId(null);
    }, 1800);
    setContextMenu(null);
  };

  const triggerTextDownload = (title: string, content: string) => {
    const safeName = (title || 'script').replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').replace(/\s+/g, '_').trim() || 'script';
    const file = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(file);
    const element = document.createElement('a');
    element.href = url;
    element.download = `${safeName}.txt`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    trackEvent('script_exported');
  };

  const handleExportTxt = (targetScript: ScriptItem) => {
    triggerTextDownload(targetScript.title, targetScript.text || '');
    setContextMenu(null);
  };

  const handleDelete = (targetScript: ScriptItem) => {
    onDeleteScript?.(targetScript.id);
    setContextMenu(null);
  };

  // Close context menu, popovers, or cancel renaming on Escape / outside click
  useEffect(() => {
    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setRenamingScriptId(null);
        setOpenControlPopover(null);
        setShowFontSizeMenu(false);
        setShowMicMenu(false);
        setShowDocMenu(false);
        setShowSidebarMenu(false);
      }
    };
    const handleWindowMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (controlToolbarRef.current && !controlToolbarRef.current.contains(target)) {
        setOpenControlPopover(null);
      }
      if (fontSizeMenuRef.current && !fontSizeMenuRef.current.contains(target)) {
        setShowFontSizeMenu(false);
      }
      if (micMenuRef.current && !micMenuRef.current.contains(target)) {
        setShowMicMenu(false);
      }
      if (docMenuRef.current && !docMenuRef.current.contains(target)) {
        setShowDocMenu(false);
      }
      if (sidebarMenuRef.current && !sidebarMenuRef.current.contains(target)) {
        setShowSidebarMenu(false);
      }
    };
    window.addEventListener('keydown', handleWindowKeyDown);
    window.addEventListener('mousedown', handleWindowMouseDown);
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown);
      window.removeEventListener('mousedown', handleWindowMouseDown);
    };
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
  const currentItem = useMemo(
    () => activeScript || scripts.find((s) => s.id === activeScriptId) || scripts[0] || createEmptyScript('fallback'),
    [activeScript, scripts, activeScriptId]
  );

  const [isPrompterRunning, setIsPrompterRunning] = useState(false);

  const totalBars = 32;

  const updateVuMeter = useCallback((level: number) => {
    const litCount =
      settings.playbackMode === 'voice' && settings.micEnabled
        ? Math.max(0, Math.min(totalBars, Math.round(level * totalBars)))
        : 0;
    if (litCount === lastActiveBarsRef.current) return;
    lastActiveBarsRef.current = litCount;

    const dark = settings.theme === 'dark';
    const offBg = dark ? '#27272a' : '#e5e7eb';
    const onBg = '#22c55e';
    for (let i = 0; i < totalBars; i++) {
      const el = vuBarRefs.current[i];
      if (el) {
        el.style.backgroundColor = i < litCount ? onBg : offBg;
      }
    }
  }, [settings.playbackMode, settings.micEnabled, settings.theme]);

  // Load displays, capture status, whisper status & app version
  useEffect(() => {
    if (window.electronAPI) {
      window.electronAPI.getAppVersion?.().then((v) => {
        if (v) setAppVersion(v);
      }).catch(() => {});
      window.electronAPI.getUpdateStatus?.().then((u) => {
        if (u) setUpdateState(u);
      }).catch(() => {});
      const unsubUpdateStatus = window.electronAPI.onUpdateStatus?.((u) => {
        setUpdateState(u);
      });
      window.electronAPI.getDisplays().then((d) => setDisplays(d)).catch(console.error);
      window.electronAPI.getCaptureStatus().then((s) => setCaptureStatus(s)).catch(console.error);
      window.electronAPI.getVoiceStatus().then((w) => setVoiceEngineStatus(w)).catch(console.error);

      const unsubPrompterActive = window.electronAPI.onPrompterActiveChanged?.((active: boolean) => {
        setIsPrompterRunning(active);
        if (active) {
          prompterStartTimeRef.current = Date.now();
          if (testCaptureRef.current) {
            testCaptureRef.current.stop();
            testCaptureRef.current = null;
            updateVuMeter(0);
            setIsTestSpeaking(false);
          }
        } else {
          setIsScreenPreviewActive(false);
          window.electronAPI?.getVoiceStatus?.().then((w) => setVoiceEngineStatus(w)).catch(() => {});
          if (prompterStartTimeRef.current !== null) {
            const durationSec = Math.max(0, Math.round((Date.now() - prompterStartTimeRef.current) / 1000));
            prompterStartTimeRef.current = null;
            trackEvent('prompter_stopped', { duration_seconds: durationSec });
          }
        }
      });
      return () => {
        unsubPrompterActive?.();
        unsubUpdateStatus?.();
      };
    }
  }, [updateVuMeter]);

  // Auto-clear transient manual update feedback ('not-available', 'error', 'unsupported')
  useEffect(() => {
    if (
      updateState.status === 'not-available' ||
      updateState.status === 'error' ||
      updateState.status === 'unsupported'
    ) {
      const timeout = setTimeout(() => {
        setUpdateState((prev) =>
          prev.status === updateState.status ? { status: 'idle' } : prev
        );
      }, 5000);
      return () => clearTimeout(timeout);
    }
  }, [updateState.status]);

  // Enumerate microphones and listen for device plug/unplug changes
  useEffect(() => {
    let active = true;
    const refreshMics = () => {
      AudioCapture.getMicrophones().then((mics) => {
        if (!active) return;
        setMicrophones(mics);
        if (mics.length > 0) {
          setSettings((prev) => {
            const stillPresent = prev.audioDeviceId && mics.some((m) => m.deviceId === prev.audioDeviceId);
            if (!stillPresent) {
              const nextId = mics[0].deviceId;
              window.electronAPI?.updateSettings({ audioDeviceId: nextId });
              return { ...prev, audioDeviceId: nextId };
            }
            return prev;
          });
        }
      });
    };

    refreshMics();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshMics);
    return () => {
      active = false;
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshMics);
    };
  }, [setSettings]);

  // Local microphone activity monitor for test/preview in EditorView
  useEffect(() => {
    if (settings.playbackMode !== 'voice' || !settings.micEnabled || isPrompterRunning) {
      if (testCaptureRef.current) {
        testCaptureRef.current.stop();
        testCaptureRef.current = null;
      }
      updateVuMeter(0);
      setIsTestSpeaking(false);
      return;
    }

    const capture = new AudioCapture({
      onAudioLevel: (lvl) => {
        updateVuMeter(lvl);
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
  }, [settings.playbackMode, settings.micEnabled, settings.audioDeviceId, settings.voiceSensitivity, isPrompterRunning, updateVuMeter]);

  // Sync theme color on VU meter bars when theme switches while idle
  useEffect(() => {
    lastActiveBarsRef.current = -1;
    updateVuMeter(0);
  }, [settings.theme, updateVuMeter]);

  // Dynamic calculation of words and reading time
  const words = useMemo(() => {
    return script.trim() ? script.trim().split(/\s+/).filter(Boolean).length : 0;
  }, [script]);

  const targetWpm = settings.speed || 185;
  const estimatedSeconds = Math.round((words / Math.max(targetWpm, 60)) * 60);
  const minutes = Math.floor(estimatedSeconds / 60);
  const seconds = estimatedSeconds % 60;
  const timeFormatted = `~${minutes} min ${seconds < 10 ? '0' : ''}${seconds} sec`;

  const updateSettings = useCallback(
    (partial: Partial<PrompterSettings>) => {
      setSettings((prev) => ({ ...prev, ...partial }));
      if (window.electronAPI) {
        window.electronAPI.updateSettings(partial);
      }
    },
    [setSettings]
  );

  const updateSetting = useCallback(
    <K extends keyof PrompterSettings>(key: K, value: PrompterSettings[K]) => {
      updateSettings({ [key]: value } as Partial<PrompterSettings>);
    },
    [updateSettings]
  );

  const handleCaptureToggle = (enabled: boolean) => {
    updateSetting('captureExclusion', enabled);
    trackEvent('capture_exclusion_toggled', { enabled });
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
    if (isScreenPreviewActive) {
      setIsScreenPreviewActive(false);
      window.electronAPI?.setPreviewOverlay?.(false);
    }
    if (testCaptureRef.current) {
      testCaptureRef.current.stop();
      testCaptureRef.current = null;
      updateVuMeter(0);
      setIsTestSpeaking(false);
    }
    onStartPrompter();
  }, [isScreenPreviewActive, onStartPrompter, updateVuMeter]);

  const handleLoadVoiceEngine = useCallback(async () => {
    if (!window.electronAPI?.startVoiceEngine || isLoadingVoiceEngine) return;
    setIsLoadingVoiceEngine(true);
    setVoiceEngineLoadError(null);
    try {
      const res = await window.electronAPI.startVoiceEngine();
      const status = await window.electronAPI.getVoiceStatus();
      setVoiceEngineStatus(status);
      trackEvent('voice_engine_loaded', { success: Boolean(res?.success) });
      if (!res?.success && res?.error) {
        setVoiceEngineLoadError(res.error);
      }
    } catch (err: any) {
      trackEvent('voice_engine_loaded', { success: false });
      setVoiceEngineLoadError(err?.message || 'Failed to load voice engine');
    } finally {
      setIsLoadingVoiceEngine(false);
    }
  }, [isLoadingVoiceEngine]);

  const handleUnloadVoiceEngine = useCallback(async () => {
    if (!window.electronAPI?.stopVoiceEngine) return;
    try {
      await window.electronAPI.stopVoiceEngine();
      const status = await window.electronAPI.getVoiceStatus();
      setVoiceEngineStatus(status);
      setVoiceEngineLoadError(null);
    } catch (err) {
      console.warn('Error unloading voice engine:', err);
    }
  }, []);

  const handleToggleScreenPreview = useCallback(async () => {
    const next = !isScreenPreviewActive;
    setIsScreenPreviewActive(next);
    if (window.electronAPI?.setPreviewOverlay) {
      await window.electronAPI.setPreviewOverlay(next, { script, settings });
    }
  }, [isScreenPreviewActive, script, settings]);

  // Auto-hide floating screen preview if user switches away from Settings tab
  useEffect(() => {
    if (activeNav !== 'settings' && isScreenPreviewActive) {
      setIsScreenPreviewActive(false);
      window.electronAPI?.setPreviewOverlay?.(false);
    }
  }, [activeNav, isScreenPreviewActive]);

  // Keep live teleprompter preview scaled proportionally to any editor window size
  useEffect(() => {
    const el = previewStageRef.current;
    if (!el || activeNav !== 'settings') return;
    const updateWidth = () => {
      setPreviewStageWidth(Math.max(220, el.clientWidth - 24));
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeNav]);

  // Keyboard shortcut listener for Space (start prompter) and Esc
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInteractive = Boolean(
        target &&
          (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(target.tagName) ||
            target.isContentEditable ||
            target.closest('button, a, select, [role="button"], [role="switch"]'))
      );

      if (
        e.code === 'Space' &&
        !isInteractive &&
        !e.repeat &&
        !showShortcutsModal &&
        !contextMenu &&
        !renamingScriptId
      ) {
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
  }, [handleStartPrompterAction, showShortcutsModal, contextMenu, renamingScriptId]);

  // Selected microphone label
  const selectedMicName = useMemo(() => {
    if (!settings.audioDeviceId) return 'System Default';
    const found = microphones.find((m) => m.deviceId === settings.audioDeviceId);
    if (found && found.label) {
      return found.label.length > 20 ? found.label.slice(0, 18) + '...' : found.label;
    }
    return 'System Default';
  }, [settings.audioDeviceId, microphones]);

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
      <aside className="w-[240px] shrink-0 bg-[#f5f6f8] dark:bg-[#111113] flex flex-col justify-between p-4.5 pt-3.5 select-none transition-colors duration-200">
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
              onClick={() => {
                setActiveNav('script');
                trackEvent('nav_tab_viewed', { tab: 'script' });
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition-all duration-150 cursor-pointer active:scale-[0.98] ${
                activeNav === 'script'
                  ? 'bg-[#e6e8ed] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]'
                  : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#eceef2] dark:hover:bg-[#1f1f23]'
              }`}
            >
              <FileText className="w-4 h-4 stroke-[1.9]" />
              <span>Script</span>
            </button>

            <button
              onClick={() => {
                setActiveNav('settings');
                trackEvent('nav_tab_viewed', { tab: 'settings' });
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition-all duration-150 cursor-pointer active:scale-[0.98] ${
                activeNav === 'settings'
                  ? 'bg-[#e6e8ed] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]'
                  : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#eceef2] dark:hover:bg-[#1f1f23]'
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
                className="w-5 h-5 flex items-center justify-center rounded-md text-[#9ca3af] dark:text-[#71717a] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#eceef2] dark:hover:bg-[#1f1f23] transition-colors cursor-pointer"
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
                        ? 'bg-[#e6e8ed] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]'
                        : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#eceef2] dark:hover:bg-[#1f1f23]'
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
                className="w-full flex items-center gap-2 px-3 py-2 text-[13px] font-medium text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#eceef2] dark:hover:bg-[#1f1f23] rounded-lg cursor-pointer transition-all duration-150 active:scale-[0.98] mt-1"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2]" />
                <span>New Script</span>
              </button>
            </div>
          </div>

          {/* Left Sidebar Footer (Protection Status, Minimal Theme Toggle & Options) */}
          <div className="pt-3 space-y-2 mt-auto">
            {/* Capture Exclusion Status Row */}
            <div
              onClick={() => handleCaptureToggle(!settings.captureExclusion)}
              className="flex items-center justify-between px-2 py-1.5 text-xs text-[#374151] dark:text-[#d4d4d8] hover:bg-[#eaecf0] dark:hover:bg-[#1f1f23] rounded-lg cursor-pointer transition-colors"
              title="Toggle hidden from screen capture"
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
            <div className="flex items-center justify-between px-2 py-1.5 text-xs rounded-lg transition-colors hover:bg-[#eceef2] dark:hover:bg-[#1f1f23]">
              <div className="flex items-center gap-2">
                {isDark ? (
                  <Moon className="w-3.5 h-3.5 text-[#52525b] dark:text-[#a1a1aa] stroke-[1.9] transition-transform duration-200" />
                ) : (
                  <Sun className="w-3.5 h-3.5 text-[#52525b] dark:text-[#a1a1aa] stroke-[1.9] transition-transform duration-200" />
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

            {/* Update Banner (shown when checking, downloading, ready, or manual result) */}
            {updateState.status !== 'idle' && (
              <div className="px-2">
                {updateState.status === 'downloaded' ? (
                  <button
                    type="button"
                    onClick={() => window.electronAPI?.installUpdate?.()}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-sky-500/10 hover:bg-sky-500/15 border border-sky-500/25 text-[11px] font-medium text-sky-600 dark:text-sky-400 transition-colors cursor-pointer"
                    title="Restart Flow to install the downloaded update"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        Update {updateState.version ? `v${updateState.version}` : ''} ready
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold underline underline-offset-2">
                      Restart
                    </span>
                  </button>
                ) : updateState.status === 'downloading' || updateState.status === 'available' ? (
                  <div className="px-2.5 py-2 rounded-lg bg-[#eceef2] dark:bg-[#1f1f23] text-[11px] text-[#374151] dark:text-[#d4d4d8]">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="flex items-center gap-1.5 truncate">
                        <Loader2 className="w-3 h-3 animate-spin shrink-0 text-sky-500" />
                        <span className="truncate">
                          Downloading {updateState.version ? `v${updateState.version}` : 'update'}...
                        </span>
                      </span>
                      <span className="font-mono text-[10px] text-[#6b7280] dark:text-[#a1a1aa]">
                        {updateState.percent ?? 0}%
                      </span>
                    </div>
                    <div className="h-1 w-full rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden">
                      <div
                        className="h-full bg-sky-500 transition-all duration-200"
                        style={{ width: `${Math.min(100, Math.max(0, updateState.percent ?? 0))}%` }}
                      />
                    </div>
                  </div>
                ) : updateState.status === 'checking' ? (
                  <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] text-[#6b7280] dark:text-[#a1a1aa]">
                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                    <span>Checking for updates...</span>
                  </div>
                ) : updateState.status === 'not-available' ? (
                  <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                    <Check className="w-3 h-3 shrink-0" />
                    <span>Up to date (v{appVersion})</span>
                  </div>
                ) : (
                  <div
                    className="px-2 py-1 text-[11px] text-amber-600 dark:text-amber-400 truncate"
                    title={updateState.error || 'Unable to check for updates'}
                  >
                    {updateState.error || 'Unable to check for updates'}
                  </div>
                )}
              </div>
            )}

            {/* Version and Three Dots Menu */}
            <div ref={sidebarMenuRef} className="flex items-center justify-between px-2 text-[12px] text-[#9ca3af] dark:text-[#71717a] relative">
              <span className="font-mono">v{appVersion}</span>
              <button
                onClick={() => setShowSidebarMenu(!showSidebarMenu)}
                className="p-1 rounded-md text-[#9ca3af] dark:text-[#71717a] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#eceef2] dark:hover:bg-[#1f1f23] transition-colors cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {/* Sidebar popup menu */}
              {showSidebarMenu && (
                <div className="absolute bottom-7 right-0 w-48 bg-white dark:bg-[#1c1c1f] rounded-xl shadow-lg py-1.5 z-50 text-xs text-[#374151] dark:text-[#d4d4d8]">
                  <button
                    onClick={() => {
                      setShowShortcutsModal(true);
                      setShowSidebarMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#eceef2] dark:hover:bg-[#27272a] flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Keyboard className="w-3.5 h-3.5" />
                    <span>View Shortcuts</span>
                  </button>
                  <button
                    onClick={() => {
                      handleCaptureToggle(!settings.captureExclusion);
                      setShowSidebarMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#eceef2] dark:hover:bg-[#27272a] flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Toggle Protection</span>
                  </button>
                  <button
                    onClick={() => {
                      updateSetting('theme', isDark ? 'light' : 'dark');
                      setShowSidebarMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#eceef2] dark:hover:bg-[#27272a] flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                    <span>Switch to {isDark ? 'Light' : 'Dark'} Mode</span>
                  </button>
                  {window.electronAPI?.checkForUpdates && (
                    <button
                      onClick={() => {
                        setShowSidebarMenu(false);
                        if (updateState.status === 'downloaded') {
                          window.electronAPI?.installUpdate?.();
                        } else {
                          window.electronAPI?.checkForUpdates?.();
                        }
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-[#eceef2] dark:hover:bg-[#27272a] flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${updateState.status === 'checking' ? 'animate-spin' : ''}`} />
                      <span>
                        {updateState.status === 'downloaded'
                          ? `Restart to Install v${updateState.version || ''}`
                          : 'Check for Updates'}
                      </span>
                    </button>
                  )}
                  <div className="h-px bg-[#e6e8ed] dark:bg-[#27272a] my-1" />
                  <div className="px-3 py-1 text-[10px] text-[#9ca3af] dark:text-[#71717a]">
                    Flow v{appVersion} (Windows Native)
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
                className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-[#eceef2] dark:hover:bg-[#1f1f23] text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] cursor-pointer transition-all active:scale-95"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  const idx = scripts.findIndex((s) => s.id === currentItem.id);
                  if (idx >= 0 && idx < scripts.length - 1) onSelectScript?.(scripts[idx + 1].id);
                }}
                className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-[#eceef2] dark:hover:bg-[#1f1f23] text-[#d1d5db] dark:text-[#3f3f46] hover:text-[#18181b] dark:hover:text-[#f4f4f5] cursor-pointer transition-all active:scale-95"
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
            <div ref={docMenuRef} className="relative">
              <button
                onClick={() => setShowDocMenu(!showDocMenu)}
                className="w-7 h-7 flex items-center justify-center rounded-lg text-[#9ca3af] dark:text-[#71717a] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#eceef2] dark:hover:bg-[#1f1f23] transition-colors cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {showDocMenu && (
                <div className="absolute right-0 top-8 w-48 bg-white dark:bg-[#1c1c1f] rounded-xl shadow-lg py-1.5 z-50 text-xs text-[#374151] dark:text-[#d4d4d8]">
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(script).catch(() => {});
                      setShowDocMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#eceef2] dark:hover:bg-[#27272a] flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Full Script</span>
                  </button>
                  <button
                    onClick={() => {
                      triggerTextDownload(currentItem.title, script);
                      setShowDocMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#eceef2] dark:hover:bg-[#27272a] flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export as Text</span>
                  </button>
                  {scripts.length > 1 && (
                    <>
                      <div className="h-px bg-[#e6e8ed] dark:bg-[#27272a] my-1" />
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

        {/* View Switching: Script (default) vs Settings */}
        {activeNav === 'script' && (
          <div className="flex-1 overflow-y-auto">
            <div className="flex flex-col min-h-full px-8 pt-5 pb-10 max-w-[680px] w-full mx-auto">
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
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f2f3f6] dark:bg-[#18181b] text-[12px] font-medium text-[#374151] dark:text-[#d4d4d8]">
                <FileText className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa] stroke-[1.8]" />
                <span>{words} words</span>
              </div>

              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f2f3f6] dark:bg-[#18181b] text-[12px] font-medium text-[#374151] dark:text-[#d4d4d8]">
                <CirclePause className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa] stroke-[1.8]" />
                <span>{timeFormatted}</span>
              </div>

              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f2f3f6] dark:bg-[#18181b] text-[12px] font-medium text-[#374151] dark:text-[#d4d4d8]">
                <AudioWaveform className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa] stroke-[1.8]" />
                <span>{targetWpm} WPM</span>
              </div>
            </div>

            {/* Rich Formatting Toolbar */}
            <div className="bg-[#f2f3f6] dark:bg-[#18181b] rounded-2xl p-1.5 px-3 flex items-center justify-between mb-6 relative transition-colors">
              {/* Left Toolbar Controls */}
              <div className="flex items-center">
                {/* Font Size Selector Dropdown: "Aa 19px v" */}
                <div ref={fontSizeMenuRef} className="relative">
                  <button
                    onClick={() => setShowFontSizeMenu(!showFontSizeMenu)}
                    className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-[#e6e8ed] dark:hover:bg-[#27272a] text-[13px] font-medium text-[#374151] dark:text-[#d4d4d8] cursor-pointer transition-all active:scale-[0.98]"
                  >
                    <span className="font-serif font-bold text-sm">Aa</span>
                    <span>{settings.fontSize || 19}px</span>
                    <ChevronDown className="w-3 h-3 text-[#6b7280] dark:text-[#a1a1aa]" />
                  </button>

                  {/* Font Size Dropdown Popover */}
                  {showFontSizeMenu && (
                    <div className="absolute left-0 top-9 w-24 bg-white dark:bg-[#1c1c1f] rounded-xl shadow-lg py-1 z-50 text-xs text-[#374151] dark:text-[#d4d4d8]">
                      {[14, 15, 16, 17, 18, 19, 20, 22, 24].map((sz) => (
                        <button
                          key={sz}
                          onClick={() => {
                            updateSetting('fontSize', sz);
                            setShowFontSizeMenu(false);
                          }}
                          className={`w-full text-left px-3 py-1.5 hover:bg-[#eceef2] dark:hover:bg-[#27272a] cursor-pointer transition-colors ${
                            (settings.fontSize || 19) === sz ? 'font-bold bg-[#e6e8ed] dark:bg-[#27272a]' : ''
                          }`}
                        >
                          {sz}px
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Vertical Divider */}
                <div className="w-px h-4 bg-[#e2e4e9] dark:bg-[#27272a] mx-2" />

                {/* Text Styles (B, I, U, S) */}
                <div className="flex items-center gap-0.5">
                  <button
                    onClick={() => {
                      setIsBold(!isBold);
                      handleApplyFormat('**');
                    }}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-sm transition-all cursor-pointer active:scale-95 ${
                      isBold ? 'bg-[#e6e8ed] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]' : 'text-[#374151] dark:text-[#d4d4d8] hover:bg-[#eceef2] dark:hover:bg-[#27272a]'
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
                      isItalic ? 'bg-[#e6e8ed] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]' : 'text-[#374151] dark:text-[#d4d4d8] hover:bg-[#eceef2] dark:hover:bg-[#27272a]'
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
                      isUnderline ? 'bg-[#e6e8ed] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]' : 'text-[#374151] dark:text-[#d4d4d8] hover:bg-[#eceef2] dark:hover:bg-[#27272a]'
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
                      isStrikethrough ? 'bg-[#e6e8ed] dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]' : 'text-[#374151] dark:text-[#d4d4d8] hover:bg-[#eceef2] dark:hover:bg-[#27272a]'
                    }`}
                    title="Strikethrough"
                  >
                    S
                  </button>
                </div>

                {/* Vertical Divider */}
                <div className="w-px h-4 bg-[#e2e4e9] dark:bg-[#27272a] mx-2" />

                {/* List Buttons */}
                <div className="flex items-center gap-0.5">
                  <button
                    onClick={handleApplyBullet}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#374151] dark:text-[#d4d4d8] hover:bg-[#eceef2] dark:hover:bg-[#27272a] transition-all cursor-pointer active:scale-95"
                    title="Bulleted List"
                  >
                    <List className="w-4 h-4" />
                  </button>
                  <button
                    onClick={handleApplyNumbering}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#374151] dark:text-[#d4d4d8] hover:bg-[#eceef2] dark:hover:bg-[#27272a] transition-all cursor-pointer active:scale-95"
                    title="Numbered List"
                  >
                    <ListOrdered className="w-4 h-4" />
                  </button>
                  <button
                    onClick={handleApplyChecklist}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#374151] dark:text-[#d4d4d8] hover:bg-[#eceef2] dark:hover:bg-[#27272a] transition-all cursor-pointer active:scale-95"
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
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#eceef2] dark:hover:bg-[#27272a] transition-all cursor-pointer active:scale-95"
                  title="Keyboard Shortcuts"
                >
                  <Keyboard className="w-4 h-4" />
                </button>
                <button
                  onClick={handleStartPrompterAction}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#eceef2] dark:hover:bg-[#27272a] transition-all cursor-pointer active:scale-95"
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
                onChange={(e) => setScript(e.target.value)}
                style={{
                  fontSize: `${settings.fontSize || 19}px`,
                  lineHeight: `${settings.lineHeight || 1.45}`,
                }}
                className="w-full flex-1 min-h-[380px] bg-transparent border-none outline-none resize-none text-[#27272a] dark:text-[#e4e4e7] font-normal leading-relaxed placeholder-[#9ca3af] dark:placeholder-[#52525b] selection:bg-[#dbeafe] dark:selection:bg-[#3f3f46] transition-colors"
                placeholder="Type or paste your presentation script here..."
                spellCheck={false}
              />
            </div>
            </div>
          </div>
        )}

        {/* View B: App Settings */}
        {activeNav === 'settings' && (() => {
          const notchWidth = settings.width || 560;
          const notchHeight = settings.height || 152;
          const previewScale = Math.min(1, previewStageWidth / notchWidth);
          const scaledHeight = Math.round(notchHeight * previewScale) + 28;

          return (
          <div className="flex-1 overflow-y-auto">
            <div className="px-8 py-8 max-w-[680px] w-full mx-auto space-y-5">
            <h2 className="text-xl font-semibold tracking-tight text-[#18181b] dark:text-[#f4f4f5]">Settings</h2>

            {/* Teleprompter Live Preview & Customization */}
            <div className="p-5 rounded-2xl bg-[#f5f6f8] dark:bg-[#151517] space-y-4 transition-colors">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">Teleprompter</h3>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreviewResetKey((k) => k + 1)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-[#232327] text-xs font-medium text-[#374151] dark:text-[#d4d4d8] hover:bg-[#e6e8ed] dark:hover:bg-[#2c2c31] transition-colors cursor-pointer"
                    title="Restart live preview"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Replay</span>
                  </button>
                  {window.electronAPI?.setPreviewOverlay && (
                    <button
                      type="button"
                      onClick={handleToggleScreenPreview}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        isScreenPreviewActive
                          ? 'bg-[#2563eb] hover:bg-[#1d4ed8] dark:bg-sky-500 dark:hover:bg-sky-400 text-white'
                          : 'bg-white dark:bg-[#232327] text-[#374151] dark:text-[#d4d4d8] hover:bg-[#e6e8ed] dark:hover:bg-[#2c2c31]'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{isScreenPreviewActive ? 'Hide Top Overlay' : 'Pin to Top'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Responsive Live Notch Stage with Real Windows 11 Wallpaper Backdrop */}
              <div
                ref={previewStageRef}
                className="relative w-full rounded-xl overflow-visible flex justify-center items-start pt-0 px-3 z-20"
                style={{
                  height: `${scaledHeight}px`,
                }}
              >
                <div className="absolute inset-0 rounded-xl overflow-hidden pointer-events-none">
                  <img
                    src={isDark ? wallpaperDark : wallpaperLight}
                    alt=""
                    className="w-full h-full object-cover object-top select-none transition-opacity duration-200"
                  />
                </div>
                <div
                  className="relative z-10"
                  style={{
                    width: `${notchWidth}px`,
                    height: `${notchHeight}px`,
                    transform: `scale(${previewScale})`,
                    transformOrigin: 'top center',
                  }}
                >
                  <DynamicIslandPrompter
                    key={`settings-preview-${previewResetKey}`}
                    script={script}
                    settings={{ ...settings, playbackMode: 'manual' }}
                    isPreview={true}
                    initialPlaying={true}
                    onUpdateSettings={updateSettings}
                  />
                </div>
              </div>

              {/* Compact Pill Control Toolbars */}
              {(() => {
                const fontOptions = [
                  { id: 'plus-jakarta', label: 'Plus Jakarta', previewFont: "'Plus Jakarta Sans', sans-serif" },
                  { id: 'geist', label: 'Geist', previewFont: "'Geist', sans-serif" },
                  { id: 'inter', label: 'Inter', previewFont: "'Inter', sans-serif" },
                  { id: 'system', label: 'System', previewFont: 'system-ui, sans-serif' },
                ] as const;
                const weightOptions = [
                  { val: 400, label: 'Regular' },
                  { val: 500, label: 'Medium' },
                  { val: 600, label: 'Semibold' },
                  { val: 700, label: 'Bold' },
                ] as const;

                const currentFontId = settings.fontFamily || 'plus-jakarta';
                const currentFontLabel = fontOptions.find((f) => f.id === currentFontId)?.label || 'Plus Jakarta';
                const activeWeight = (settings.fontWeight || 600) >= 700 ? 700 : (settings.fontWeight || 600);
                const currentWeightLabel = weightOptions.find((w) => w.val === activeWeight)?.label || 'Semibold';
                const transparencyPct = 100 - (settings.opacity ?? 96);

                const sliderPopovers: Record<
                  'size' | 'speed' | 'lineHeight' | 'width' | 'height' | 'opacity',
                  {
                    title: string;
                    displayValue: string;
                    min: number;
                    max: number;
                    step: number;
                    value: number;
                    presets: { label: string; value: number }[];
                    onChange: (val: number) => void;
                    alignRight?: boolean;
                  }
                > = {
                  size: {
                    title: 'Font Size',
                    displayValue: `${settings.fontSize || 19}px`,
                    min: 14,
                    max: 28,
                    step: 1,
                    value: settings.fontSize || 19,
                    presets: [
                      { label: '16px', value: 16 },
                      { label: '19px', value: 19 },
                      { label: '22px', value: 22 },
                      { label: '26px', value: 26 },
                    ],
                    onChange: (v) => updateSetting('fontSize', v),
                  },
                  speed: {
                    title: 'Scroll Speed',
                    displayValue: `${settings.speed || 185} WPM`,
                    min: 60,
                    max: 280,
                    step: 5,
                    value: settings.speed || 185,
                    presets: [
                      { label: '130', value: 130 },
                      { label: '160', value: 160 },
                      { label: '185', value: 185 },
                      { label: '220', value: 220 },
                    ],
                    onChange: (v) => updateSetting('speed', v),
                    alignRight: true,
                  },
                  lineHeight: {
                    title: 'Line Height',
                    displayValue: (settings.lineHeight || 1.45).toFixed(2),
                    min: 1.25,
                    max: 1.85,
                    step: 0.05,
                    value: settings.lineHeight || 1.45,
                    presets: [
                      { label: '1.30', value: 1.3 },
                      { label: '1.45', value: 1.45 },
                      { label: '1.60', value: 1.6 },
                      { label: '1.75', value: 1.75 },
                    ],
                    onChange: (v) => updateSetting('lineHeight', v),
                  },
                  width: {
                    title: 'Notch Width',
                    displayValue: `${notchWidth}px`,
                    min: 420,
                    max: 760,
                    step: 10,
                    value: notchWidth,
                    presets: [
                      { label: '460', value: 460 },
                      { label: '560', value: 560 },
                      { label: '640', value: 640 },
                      { label: '720', value: 720 },
                    ],
                    onChange: (v) => updateSetting('width', v),
                  },
                  height: {
                    title: 'Notch Height',
                    displayValue: `${notchHeight}px`,
                    min: 120,
                    max: 240,
                    step: 4,
                    value: notchHeight,
                    presets: [
                      { label: '128', value: 128 },
                      { label: '152', value: 152 },
                      { label: '180', value: 180 },
                      { label: '216', value: 216 },
                    ],
                    onChange: (v) => updateSetting('height', v),
                  },
                  opacity: {
                    title: 'Transparency',
                    displayValue: `${transparencyPct}%`,
                    min: 0,
                    max: 75,
                    step: 5,
                    value: transparencyPct,
                    presets: [
                      { label: '0%', value: 0 },
                      { label: '10%', value: 10 },
                      { label: '25%', value: 25 },
                      { label: '45%', value: 45 },
                    ],
                    onChange: (v) => updateSetting('opacity', 100 - v),
                    alignRight: true,
                  },
                };

                const renderSliderPopover = (
                  key: 'size' | 'speed' | 'lineHeight' | 'width' | 'height' | 'opacity'
                ) => {
                  const cfg = sliderPopovers[key];
                  return (
                    <div
                      className={`absolute top-full mt-2 w-56 rounded-2xl bg-white dark:bg-[#1e1e22] p-3.5 shadow-xl z-40 space-y-3 ${
                        cfg.alignRight ? 'right-0' : 'left-0'
                      }`}
                      style={{
                        boxShadow: isDark
                          ? '0 14px 32px -6px rgba(0, 0, 0, 0.75)'
                          : '0 12px 28px -6px rgba(15, 23, 42, 0.14)',
                      }}
                    >
                      <div className="flex items-center justify-between text-xs font-medium text-[#374151] dark:text-[#d4d4d8]">
                        <span>{cfg.title}</span>
                        <span className="font-mono text-[11px] font-semibold text-[#2563eb] dark:text-sky-400">
                          {cfg.displayValue}
                        </span>
                      </div>
                      <RangeSlider
                        min={cfg.min}
                        max={cfg.max}
                        step={cfg.step}
                        value={cfg.value}
                        onChange={(e) => cfg.onChange(Number(e.target.value))}
                        className="w-full cursor-pointer"
                      />
                      <div className="grid grid-cols-4 gap-1">
                        {cfg.presets.map((preset) => {
                          const selected = Math.abs(cfg.value - preset.value) < 0.001;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => cfg.onChange(preset.value)}
                              className={`py-1 rounded-lg text-[11px] font-mono transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-[#eff6ff] dark:bg-sky-500/20 text-[#2563eb] dark:text-sky-300 font-semibold'
                                  : 'bg-[#f5f6f8] dark:bg-[#27272c] text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                };

                return (
                  <div ref={controlToolbarRef} className="space-y-2 pt-0.5">
                    {/* Bar 1: Font, Weight, Size, Speed */}
                    <div className="bg-white dark:bg-[#1d1d21] rounded-2xl p-1 grid grid-cols-4 items-center">
                      {/* Font Pill */}
                      <div className="relative flex items-center">
                        <button
                          type="button"
                          onClick={() => setOpenControlPopover(openControlPopover === 'font' ? null : 'font')}
                          className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                            openControlPopover === 'font'
                              ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300'
                              : 'text-[#27272a] dark:text-[#e4e4e7] hover:bg-[#f5f6f8] dark:hover:bg-[#26262b]'
                          }`}
                          title="Font family"
                        >
                          <CaseSensitive className="w-4 h-4 text-[#52525b] dark:text-[#a1a1aa] stroke-[1.75] shrink-0" />
                          <span className="truncate">{currentFontLabel}</span>
                          <ChevronDown className="w-3 h-3 text-[#9ca3af] shrink-0" />
                        </button>
                        {openControlPopover === 'font' && (
                          <div
                            className="absolute left-0 top-full mt-2 w-44 rounded-2xl bg-white dark:bg-[#1e1e22] p-1.5 shadow-xl z-40 space-y-0.5"
                            style={{
                              boxShadow: isDark
                                ? '0 14px 32px -6px rgba(0, 0, 0, 0.75)'
                                : '0 12px 28px -6px rgba(15, 23, 42, 0.14)',
                            }}
                          >
                            {fontOptions.map((f) => {
                              const selected = currentFontId === f.id;
                              return (
                                <button
                                  key={f.id}
                                  type="button"
                                  onClick={() => {
                                    updateSetting('fontFamily', f.id);
                                    setOpenControlPopover(null);
                                  }}
                                  style={{ fontFamily: f.previewFont }}
                                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300 font-semibold'
                                      : 'text-[#374151] dark:text-[#d4d4d8] hover:bg-[#f5f6f8] dark:hover:bg-[#27272c]'
                                  }`}
                                >
                                  <span>{f.label}</span>
                                  {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <div className="h-4 w-px bg-[#eaecf0] dark:bg-[#2c2c32] shrink-0" />
                      </div>

                      {/* Weight Pill */}
                      <div className="relative flex items-center">
                        <button
                          type="button"
                          onClick={() => setOpenControlPopover(openControlPopover === 'weight' ? null : 'weight')}
                          className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                            openControlPopover === 'weight'
                              ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300'
                              : 'text-[#27272a] dark:text-[#e4e4e7] hover:bg-[#f5f6f8] dark:hover:bg-[#26262b]'
                          }`}
                          title="Font weight"
                        >
                          <Bold className="w-3.5 h-3.5 text-[#52525b] dark:text-[#a1a1aa] stroke-[2.2] shrink-0" />
                          <span className="truncate">{currentWeightLabel}</span>
                          <ChevronDown className="w-3 h-3 text-[#9ca3af] shrink-0" />
                        </button>
                        {openControlPopover === 'weight' && (
                          <div
                            className="absolute left-0 top-full mt-2 w-40 rounded-2xl bg-white dark:bg-[#1e1e22] p-1.5 shadow-xl z-40 space-y-0.5"
                            style={{
                              boxShadow: isDark
                                ? '0 14px 32px -6px rgba(0, 0, 0, 0.75)'
                                : '0 12px 28px -6px rgba(15, 23, 42, 0.14)',
                            }}
                          >
                            {weightOptions.map((w) => {
                              const selected = activeWeight === w.val;
                              return (
                                <button
                                  key={w.val}
                                  type="button"
                                  onClick={() => {
                                    updateSetting('fontWeight', w.val);
                                    setOpenControlPopover(null);
                                  }}
                                  style={{ fontWeight: w.val }}
                                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300'
                                      : 'text-[#374151] dark:text-[#d4d4d8] hover:bg-[#f5f6f8] dark:hover:bg-[#27272c]'
                                  }`}
                                >
                                  <span>{w.label}</span>
                                  {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <div className="h-4 w-px bg-[#eaecf0] dark:bg-[#2c2c32] shrink-0" />
                      </div>

                      {/* Size Pill */}
                      <div className="relative flex items-center">
                        <button
                          type="button"
                          onClick={() => setOpenControlPopover(openControlPopover === 'size' ? null : 'size')}
                          className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                            openControlPopover === 'size'
                              ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300'
                              : 'text-[#27272a] dark:text-[#e4e4e7] hover:bg-[#f5f6f8] dark:hover:bg-[#26262b]'
                          }`}
                          title="Font size"
                        >
                          <ALargeSmall className="w-4 h-4 text-[#52525b] dark:text-[#a1a1aa] stroke-[1.75] shrink-0" />
                          <span>{settings.fontSize || 19}px</span>
                          <ChevronDown className="w-3 h-3 text-[#9ca3af] shrink-0" />
                        </button>
                        {openControlPopover === 'size' && renderSliderPopover('size')}
                        <div className="h-4 w-px bg-[#eaecf0] dark:bg-[#2c2c32] shrink-0" />
                      </div>

                      {/* Speed Pill */}
                      <div className="relative flex items-center">
                        <button
                          type="button"
                          onClick={() => setOpenControlPopover(openControlPopover === 'speed' ? null : 'speed')}
                          className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                            openControlPopover === 'speed'
                              ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300'
                              : 'text-[#27272a] dark:text-[#e4e4e7] hover:bg-[#f5f6f8] dark:hover:bg-[#26262b]'
                          }`}
                          title="Scroll speed"
                        >
                          <Timer className="w-3.5 h-3.5 text-[#52525b] dark:text-[#a1a1aa] stroke-[1.85] shrink-0" />
                          <span className="truncate">{settings.speed || 185} WPM</span>
                          <ChevronDown className="w-3 h-3 text-[#9ca3af] shrink-0" />
                        </button>
                        {openControlPopover === 'speed' && renderSliderPopover('speed')}
                      </div>
                    </div>

                    {/* Bar 2: Align, Line Height, Width, Height, Transparency */}
                    <div className="bg-white dark:bg-[#1d1d21] rounded-2xl p-1 grid grid-cols-5 items-center">
                      {/* Align Pill */}
                      {(() => {
                        const alignOptions = [
                          { id: 'left', label: 'Left', Icon: AlignLeft },
                          { id: 'center', label: 'Center', Icon: AlignCenter },
                          { id: 'right', label: 'Right', Icon: AlignRight },
                        ] as const;
                        const currentAlign = settings.textAlign || 'left';
                        const activeAlignOpt =
                          alignOptions.find((a) => a.id === currentAlign) || alignOptions[0];
                        const ActiveAlignIcon = activeAlignOpt.Icon;

                        return (
                          <div className="relative flex items-center">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenControlPopover(openControlPopover === 'align' ? null : 'align')
                              }
                              className={`w-full flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                                openControlPopover === 'align'
                                  ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300'
                                  : 'text-[#27272a] dark:text-[#e4e4e7] hover:bg-[#f5f6f8] dark:hover:bg-[#26262b]'
                              }`}
                              title="Text alignment"
                            >
                              <ActiveAlignIcon className="w-3.5 h-3.5 text-[#52525b] dark:text-[#a1a1aa] stroke-[1.85] shrink-0" />
                              <span>{activeAlignOpt.label}</span>
                              <ChevronDown className="w-3 h-3 text-[#9ca3af] shrink-0" />
                            </button>
                            {openControlPopover === 'align' && (
                              <div
                                className="absolute left-0 top-full mt-2 w-36 rounded-2xl bg-white dark:bg-[#1e1e22] p-1.5 shadow-xl z-40 space-y-0.5"
                                style={{
                                  boxShadow: isDark
                                    ? '0 14px 32px -6px rgba(0, 0, 0, 0.75)'
                                    : '0 12px 28px -6px rgba(15, 23, 42, 0.14)',
                                }}
                              >
                                {alignOptions.map((opt) => {
                                  const selected = currentAlign === opt.id;
                                  const IconComp = opt.Icon;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => {
                                        updateSetting('textAlign', opt.id);
                                        setOpenControlPopover(null);
                                      }}
                                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                                        selected
                                          ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300 font-semibold'
                                          : 'text-[#374151] dark:text-[#d4d4d8] hover:bg-[#f5f6f8] dark:hover:bg-[#27272c]'
                                      }`}
                                    >
                                      <span className="inline-flex items-center gap-2">
                                        <IconComp className="w-3.5 h-3.5 shrink-0" />
                                        <span>{opt.label}</span>
                                      </span>
                                      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            <div className="h-4 w-px bg-[#eaecf0] dark:bg-[#2c2c32] shrink-0" />
                          </div>
                        );
                      })()}

                      {/* Line Height Pill */}
                      <div className="relative flex items-center">
                        <button
                          type="button"
                          onClick={() => setOpenControlPopover(openControlPopover === 'lineHeight' ? null : 'lineHeight')}
                          className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                            openControlPopover === 'lineHeight'
                              ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300'
                              : 'text-[#27272a] dark:text-[#e4e4e7] hover:bg-[#f5f6f8] dark:hover:bg-[#26262b]'
                          }`}
                          title="Line height"
                        >
                          <UnfoldVertical className="w-3.5 h-3.5 text-[#52525b] dark:text-[#a1a1aa] stroke-[1.85] shrink-0" />
                          <span>{(settings.lineHeight || 1.45).toFixed(2)}</span>
                          <ChevronDown className="w-3 h-3 text-[#9ca3af] shrink-0" />
                        </button>
                        {openControlPopover === 'lineHeight' && renderSliderPopover('lineHeight')}
                        <div className="h-4 w-px bg-[#eaecf0] dark:bg-[#2c2c32] shrink-0" />
                      </div>

                      {/* Width Pill */}
                      <div className="relative flex items-center">
                        <button
                          type="button"
                          onClick={() => setOpenControlPopover(openControlPopover === 'width' ? null : 'width')}
                          className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                            openControlPopover === 'width'
                              ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300'
                              : 'text-[#27272a] dark:text-[#e4e4e7] hover:bg-[#f5f6f8] dark:hover:bg-[#26262b]'
                          }`}
                          title="Notch width"
                        >
                          <MoveHorizontal className="w-3.5 h-3.5 text-[#52525b] dark:text-[#a1a1aa] stroke-[1.85] shrink-0" />
                          <span>{notchWidth}px</span>
                          <ChevronDown className="w-3 h-3 text-[#9ca3af] shrink-0" />
                        </button>
                        {openControlPopover === 'width' && renderSliderPopover('width')}
                        <div className="h-4 w-px bg-[#eaecf0] dark:bg-[#2c2c32] shrink-0" />
                      </div>

                      {/* Height Pill */}
                      <div className="relative flex items-center">
                        <button
                          type="button"
                          onClick={() => setOpenControlPopover(openControlPopover === 'height' ? null : 'height')}
                          className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                            openControlPopover === 'height'
                              ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300'
                              : 'text-[#27272a] dark:text-[#e4e4e7] hover:bg-[#f5f6f8] dark:hover:bg-[#26262b]'
                          }`}
                          title="Notch height"
                        >
                          <MoveVertical className="w-3.5 h-3.5 text-[#52525b] dark:text-[#a1a1aa] stroke-[1.85] shrink-0" />
                          <span>{notchHeight}px</span>
                          <ChevronDown className="w-3 h-3 text-[#9ca3af] shrink-0" />
                        </button>
                        {openControlPopover === 'height' && renderSliderPopover('height')}
                        <div className="h-4 w-px bg-[#eaecf0] dark:bg-[#2c2c32] shrink-0" />
                      </div>

                      {/* Transparency Pill */}
                      <div className="relative flex items-center">
                        <button
                          type="button"
                          onClick={() => setOpenControlPopover(openControlPopover === 'opacity' ? null : 'opacity')}
                          className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                            openControlPopover === 'opacity'
                              ? 'bg-[#eff6ff] dark:bg-sky-500/15 text-[#2563eb] dark:text-sky-300'
                              : 'text-[#27272a] dark:text-[#e4e4e7] hover:bg-[#f5f6f8] dark:hover:bg-[#26262b]'
                          }`}
                          title="Transparency"
                        >
                          <Blend className="w-3.5 h-3.5 text-[#52525b] dark:text-[#a1a1aa] stroke-[1.85] shrink-0" />
                          <span>{transparencyPct}%</span>
                          <ChevronDown className="w-3 h-3 text-[#9ca3af] shrink-0" />
                        </button>
                        {openControlPopover === 'opacity' && renderSliderPopover('opacity')}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Appearance Theme */}
            <div className="p-5 rounded-2xl bg-[#f5f6f8] dark:bg-[#151517] flex items-center justify-between transition-colors">
              <h3 className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">Theme</h3>
              <div className="flex items-center p-1 bg-[#e6e8ed] dark:bg-[#232327] rounded-xl">
                <button
                  onClick={() => updateSetting('theme', 'light')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    !isDark
                      ? 'bg-white text-[#18181b] shadow-xs'
                      : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5 stroke-[1.9]" />
                  <span>Light</span>
                </button>
                <button
                  onClick={() => updateSetting('theme', 'dark')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    isDark
                      ? 'bg-[#323238] text-white shadow-xs'
                      : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5 stroke-[1.9]" />
                  <span>Dark</span>
                </button>
              </div>
            </div>

            {/* Target Display */}
            <div className="p-5 rounded-2xl bg-[#f5f6f8] dark:bg-[#151517] space-y-3 transition-colors">
              <h3 className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">Display</h3>
              <div className="space-y-1.5">
                {displays.length > 0 ? (
                  displays.map((disp) => {
                    const selected = settings.displayId === disp.id || (settings.displayId === -1 && disp.isPrimary);
                    return (
                      <label
                        key={disp.id}
                        className={`flex items-center justify-between p-3 rounded-xl text-xs cursor-pointer transition-colors ${
                          selected
                            ? 'bg-white dark:bg-[#232327] font-medium text-[#18181b] dark:text-[#f4f4f5]'
                            : 'hover:bg-white/60 dark:hover:bg-[#1e1e22] text-[#6b7280] dark:text-[#a1a1aa]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="radio"
                            name="display"
                            checked={selected}
                            onChange={() => updateSetting('displayId', disp.id)}
                            className="accent-[#2563eb] dark:accent-sky-500"
                          />
                          <span className="text-[#18181b] dark:text-[#f4f4f5]">{disp.label}</span>
                        </div>
                        <span className="text-[11px] font-mono text-[#9ca3af] dark:text-[#71717a]">
                          {disp.bounds.width}×{disp.bounds.height}
                        </span>
                      </label>
                    );
                  })
                ) : (
                  <div className="text-xs text-[#9ca3af] dark:text-[#71717a]">Primary Display</div>
                )}
              </div>
            </div>

            {/* Privacy Capture Exclusion */}
            <div className="p-5 rounded-2xl bg-[#f5f6f8] dark:bg-[#151517] flex items-center justify-between transition-colors">
              <div>
                <h3 className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">Hide from Screen Capture</h3>
                <p className="text-xs text-[#6b7280] dark:text-[#a1a1aa] mt-0.5">
                  Invisible in screen shares, Zoom, and OBS recordings.
                </p>
              </div>
              <div
                onClick={() => handleCaptureToggle(!settings.captureExclusion)}
                className={`w-10 h-6 rounded-full transition-colors cursor-pointer relative shrink-0 ${
                  settings.captureExclusion ? 'bg-[#2563eb] dark:bg-sky-500' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <div
                  className={`w-5 h-5 bg-white rounded-full absolute top-0.5 transition-transform ${
                    settings.captureExclusion ? 'translate-x-4.5' : 'translate-x-0.5'
                  }`}
                />
              </div>
            </div>

            {/* Streaming Voice Engine Status */}
            <div className="p-5 rounded-2xl bg-[#f5f6f8] dark:bg-[#151517] flex items-center justify-between gap-4 transition-colors">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">Voice Engine</h3>
                  <span className="px-1.5 py-[1px] rounded-full text-[9px] font-semibold uppercase tracking-wider bg-blue-500/10 text-blue-600 dark:bg-sky-500/15 dark:text-sky-300">
                    Beta
                  </span>
                </div>
                <p className="text-xs text-[#6b7280] dark:text-[#a1a1aa] mt-0.5">
                  {voiceEngineStatus?.running
                    ? 'Zipformer2 Streaming + Silero VAD ready.'
                    : voiceEngineStatus?.available
                      ? 'Auto-loads on start or preload here for zero delay.'
                      : 'Voice engine model files not found.'}
                </p>
                {voiceEngineLoadError && (
                  <p className="text-[11px] text-red-500 mt-0.5">{voiceEngineLoadError}</p>
                )}
              </div>
              {voiceEngineStatus?.running ? (
                <button
                  type="button"
                  onClick={handleUnloadVoiceEngine}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#232327] text-xs font-medium text-[#374151] dark:text-[#d4d4d8] hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer shrink-0"
                >
                  Unload
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleLoadVoiceEngine}
                  disabled={isLoadingVoiceEngine}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#2563eb] dark:bg-sky-500 text-white text-xs font-medium hover:bg-[#1d4ed8] dark:hover:bg-sky-400 disabled:opacity-60 transition-colors cursor-pointer shrink-0"
                >
                  {isLoadingVoiceEngine ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Loading...</span>
                    </>
                  ) : (
                    <>
                      <Cpu className="w-3.5 h-3.5" />
                      <span>Load Engine</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Anonymous Analytics Opt-Out */}
            <div className="p-5 rounded-2xl bg-[#f5f6f8] dark:bg-[#151517] flex items-center justify-between transition-colors">
              <div>
                <h3 className="font-semibold text-sm text-[#18181b] dark:text-[#f4f4f5]">Anonymous Usage Analytics</h3>
                <p className="text-xs text-[#6b7280] dark:text-[#a1a1aa] mt-0.5">
                  Share anonymous feature usage via PostHog. Scripts and audio are never collected.
                </p>
              </div>
              <div
                onClick={() => {
                  const next = settings.analyticsEnabled === false;
                  if (!next) {
                    trackEvent('analytics_preference_changed', { enabled: false });
                  }
                  updateSetting('analyticsEnabled', next);
                  if (next) {
                    trackEvent('analytics_preference_changed', { enabled: true });
                  }
                }}
                className={`w-10 h-6 rounded-full transition-colors cursor-pointer relative shrink-0 ${
                  settings.analyticsEnabled !== false ? 'bg-[#2563eb] dark:bg-sky-500' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <div
                  className={`w-5 h-5 bg-white rounded-full absolute top-0.5 transition-transform ${
                    settings.analyticsEnabled !== false ? 'translate-x-4.5' : 'translate-x-0.5'
                  }`}
                />
              </div>
            </div>

            {/* Footer Credits */}
            <div className="pt-2 pb-4 text-center text-xs text-[#9ca3af] dark:text-[#71717a]">
              Built by{' '}
              <a
                href="https://ayazkhan.me"
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (window.electronAPI?.openExternal) {
                    e.preventDefault();
                    window.electronAPI.openExternal('https://ayazkhan.me');
                  }
                }}
                className="font-medium text-[#374151] dark:text-[#d4d4d8] hover:text-[#2563eb] dark:hover:text-sky-400 underline underline-offset-2 transition-colors"
              >
                Ayaz
              </a>{' '}
              with Claude (mostly Claude, honestly)
            </div>
            </div>
          </div>
          );
        })()}
      </main>

      {/* =========================================================================
          RIGHT SIDEBAR (Voice Follow Settings, Start Teleprompter CTA, VU Meter, Shortcuts)
          ========================================================================= */}
      <aside className="w-[340px] shrink-0 bg-[#f5f6f8] dark:bg-[#111113] flex flex-col justify-between p-6 pt-3.5 select-none overflow-y-auto transition-colors duration-200">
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
                className="w-8 h-7 flex items-center justify-center rounded-md text-[#71717a] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#e6e8ed] dark:hover:bg-[#1f1f23] transition-colors cursor-pointer"
                title="Minimize"
              >
                <Minus className="w-3.5 h-3.5 stroke-[1.8]" />
              </button>

              {/* Maximize / Restore */}
              <button
                onClick={handleToggleMaximize}
                className="w-8 h-7 flex items-center justify-center rounded-md text-[#71717a] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5] hover:bg-[#e6e8ed] dark:hover:bg-[#1f1f23] transition-colors cursor-pointer"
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
            className={`w-full rounded-2xl py-3.5 px-4 flex items-center justify-between transition-colors cursor-pointer active:scale-[0.985] ${
              isDark
                ? 'bg-sky-500 hover:bg-sky-400 text-white'
                : 'bg-[#2563eb] hover:bg-[#1d4ed8] text-white'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Play className="w-4 h-4 fill-current stroke-[2]" />
              <span className="font-medium text-[14px] tracking-tight">Start Teleprompter</span>
            </div>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded-md font-medium bg-white/15 text-white">
              Space
            </span>
          </button>

          {/* 2. Mode Selector: Segmented Control [Manual | Voice Follow] */}
          <div className="bg-[#e6e8ed] dark:bg-[#1c1c1f] p-1 rounded-2xl flex gap-1 transition-colors">
            {/* Manual Button */}
            <button
              onClick={() => updateSetting('playbackMode', 'manual')}
              className={`flex-1 py-2 text-xs font-medium rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.98] ${
                settings.playbackMode === 'manual'
                  ? 'bg-white dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]'
                  : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5]'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              <span>Manual</span>
            </button>

            {/* Voice Follow Button */}
            <button
              onClick={() => updateSetting('playbackMode', 'voice')}
              className={`flex-1 py-2 px-1.5 text-xs font-medium rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-[0.98] whitespace-nowrap ${
                settings.playbackMode === 'voice'
                  ? 'bg-white dark:bg-[#27272a] text-[#18181b] dark:text-[#f4f4f5]'
                  : 'text-[#6b7280] dark:text-[#a1a1aa] hover:text-[#18181b] dark:hover:text-[#f4f4f5]'
              }`}
            >
              <AudioWaveform className="w-3.5 h-3.5 shrink-0" />
              <span>Voice Follow</span>
              <span
                className={`px-1.5 py-[1px] rounded-full text-[8.5px] font-semibold uppercase tracking-wider leading-tight shrink-0 ${
                  settings.playbackMode === 'voice'
                    ? 'bg-blue-500/12 text-blue-600 dark:bg-sky-500/20 dark:text-sky-300'
                    : 'bg-zinc-300/70 text-zinc-600 dark:bg-zinc-700/80 dark:text-zinc-300'
                }`}
              >
                Beta
              </span>
            </button>
          </div>

          {/* 3 & 4. Microphone Selector & VU Meter (Only shown in Voice Follow mode) */}
          {settings.playbackMode === 'voice' && (
            <>
              <div ref={micMenuRef} className="relative">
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
                        settings.micEnabled ? 'bg-[#2563eb] dark:bg-sky-500' : 'bg-zinc-200 dark:bg-zinc-700'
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
                  <div className="absolute right-0 top-7 w-60 bg-white dark:bg-[#1c1c1f] rounded-xl shadow-lg py-1 z-50 text-xs text-[#374151] dark:text-[#d4d4d8]">
                    {microphones.length > 0 ? (
                      microphones.map((m) => (
                        <button
                          key={m.deviceId}
                          onClick={() => {
                            updateSetting('audioDeviceId', m.deviceId);
                            setShowMicMenu(false);
                          }}
                          className={`w-full text-left px-3 py-1.5 hover:bg-[#eceef2] dark:hover:bg-[#27272a] truncate cursor-pointer transition-colors ${
                            settings.audioDeviceId === m.deviceId ? 'font-bold bg-[#e6e8ed] dark:bg-[#27272a]' : ''
                          }`}
                        >
                          {m.label || `Microphone (${m.deviceId.slice(0, 8)})`}
                        </button>
                      ))
                    ) : (
                      <div className="px-3 py-1.5 text-xs text-[#9ca3af] dark:text-[#71717a]">System Default Microphone</div>
                    )}
                  </div>
                )}
              </div>

              {/* 4. Segmented VU Meter (32 vertical rounded dashes, ref-driven for zero lag) */}
              <div className="w-full flex items-center justify-between gap-[3px] py-1">
                {Array.from({ length: totalBars }).map((_, idx) => (
                  <div
                    key={idx}
                    ref={(el) => {
                      vuBarRefs.current[idx] = el;
                    }}
                    style={{ backgroundColor: isDark ? '#27272a' : '#e5e7eb' }}
                    className="flex-1 h-3.5 rounded-full transition-colors duration-75"
                  />
                ))}
              </div>

              {/* Streaming Voice Engine Loader */}
              <div className="p-3 rounded-xl bg-[#eaecf0] dark:bg-[#18181b] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      voiceEngineStatus?.running
                        ? 'bg-[#22c55e]'
                        : isLoadingVoiceEngine
                          ? 'bg-amber-400 animate-pulse'
                          : 'bg-zinc-400 dark:bg-zinc-600'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-[12px] font-medium text-[#18181b] dark:text-[#f4f4f5] truncate">
                      {voiceEngineStatus?.running
                        ? 'Voice Engine Ready'
                        : isLoadingVoiceEngine
                          ? 'Loading Engine...'
                          : 'Voice Engine Standby'}
                    </div>
                    {voiceEngineLoadError && (
                      <div className="text-[10px] text-red-500 truncate">{voiceEngineLoadError}</div>
                    )}
                  </div>
                </div>
                {voiceEngineStatus?.running ? (
                  <button
                    type="button"
                    onClick={handleUnloadVoiceEngine}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#232327] text-[11px] font-medium text-[#6b7280] dark:text-[#a1a1aa] hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer shrink-0"
                  >
                    Unload
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleLoadVoiceEngine}
                    disabled={isLoadingVoiceEngine}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#2563eb] dark:bg-sky-500 text-white text-[11px] font-medium hover:bg-[#1d4ed8] dark:hover:bg-sky-400 disabled:opacity-60 transition-colors cursor-pointer shrink-0"
                  >
                    {isLoadingVoiceEngine ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Loading</span>
                      </>
                    ) : (
                      <>
                        <Cpu className="w-3 h-3" />
                        <span>Preload</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </>
          )}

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
                <RangeSlider
                  min={10}
                  max={100}
                  value={settings.voiceSensitivity || 70}
                  onChange={(e) => updateSetting('voiceSensitivity', Number(e.target.value))}
                  className="w-full cursor-pointer"
                />
              </div>

              {/* Update Speed */}
              <div>
                <div className="flex items-center justify-between text-xs font-medium text-[#374151] dark:text-[#d4d4d8] mb-2">
                  <span>Update Speed</span>
                  <span>{settings.updateSpeed || 150} ms</span>
                </div>
                <RangeSlider
                  min={50}
                  max={500}
                  step={25}
                  value={Math.min(500, Math.max(50, settings.updateSpeed || 150))}
                  onChange={(e) => updateSetting('updateSpeed', Number(e.target.value))}
                  className="w-full cursor-pointer"
                />
              </div>

              {/* Reading Lead (Words Ahead) */}
              <div>
                <div className="flex items-center justify-between text-xs font-medium text-[#374151] dark:text-[#d4d4d8] mb-1.5">
                  <span>Reading Lead</span>
                  <span className="font-mono text-[11px] text-[#6b7280] dark:text-[#a1a1aa]">+{settings.leadWords ?? 3} words</span>
                </div>
                <RangeSlider
                  min={0}
                  max={6}
                  step={1}
                  value={settings.leadWords ?? 3}
                  onChange={(e) => updateSetting('leadWords', Number(e.target.value))}
                  className="w-full cursor-pointer"
                />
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
                    settings.autoSkipAhead !== false ? 'bg-[#2563eb] dark:bg-sky-500' : 'bg-zinc-200 dark:bg-zinc-700'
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
                    settings.pauseOnSilence !== false ? 'bg-[#2563eb] dark:bg-sky-500' : 'bg-zinc-200 dark:bg-zinc-700'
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
                <RangeSlider
                  min={60}
                  max={280}
                  step={5}
                  value={settings.speed || 185}
                  onChange={(e) => updateSetting('speed', Number(e.target.value))}
                  className="w-full cursor-pointer"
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
                    settings.highlightActiveLine ? 'bg-[#2563eb] dark:bg-sky-500' : 'bg-zinc-200 dark:bg-zinc-700'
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

          {/* 6. Notch Appearance & Transparency Slider */}
          <div className="pt-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#374151] dark:text-[#d4d4d8]">
              <div className="flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa] stroke-[1.8]" />
                <span>Transparency</span>
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#18181b] dark:text-[#f4f4f5]">
                {100 - (settings.opacity ?? 96)}%
              </span>
            </div>
            <RangeSlider
              min={0}
              max={75}
              step={5}
              value={100 - (settings.opacity ?? 96)}
              onChange={(e) => updateSetting('opacity', 100 - Number(e.target.value))}
              className="w-full cursor-pointer"
            />
          </div>
        </div>

        {/* 7. Bottom Shortcuts Card */}
        <div className="bg-[#eaecf0] dark:bg-[#18181b] rounded-2xl p-4 mt-6 space-y-3 transition-colors">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#18181b] dark:text-[#f4f4f5]">
            <Zap className="w-3.5 h-3.5 fill-[#18181b] dark:fill-[#f4f4f5] text-[#18181b] dark:text-[#f4f4f5]" />
            <span>Shortcuts</span>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="bg-white dark:bg-[#232327] text-[#374151] dark:text-[#d4d4d8] font-mono text-[11px] font-medium px-2 py-0.5 rounded-md min-w-[28px] text-center">
                Space
              </span>
              <span className="text-[#6b7280] dark:text-[#a1a1aa]">Play / Pause</span>
            </div>

            <div className="flex items-center justify-between">
              <span className="bg-white dark:bg-[#232327] text-[#374151] dark:text-[#d4d4d8] font-mono text-[11px] font-medium px-2 py-0.5 rounded-md min-w-[28px] text-center">
                ↑
              </span>
              <span className="text-[#6b7280] dark:text-[#a1a1aa]">Faster</span>
            </div>

            <div className="flex items-center justify-between">
              <span className="bg-white dark:bg-[#232327] text-[#374151] dark:text-[#d4d4d8] font-mono text-[11px] font-medium px-2 py-0.5 rounded-md min-w-[28px] text-center">
                ↓
              </span>
              <span className="text-[#6b7280] dark:text-[#a1a1aa]">Slower</span>
            </div>

            <div className="flex items-center justify-between">
              <span className="bg-white dark:bg-[#232327] text-[#374151] dark:text-[#d4d4d8] font-mono text-[11px] font-medium px-2 py-0.5 rounded-md min-w-[28px] text-center">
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
        <div className="fixed inset-0 z-50 bg-black/40 dark:bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#18181b] rounded-2xl shadow-xl p-6 max-w-sm w-full space-y-4">
            <div className="flex items-center justify-between pb-2">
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
                <span className="text-[#6b7280] dark:text-[#a1a1aa]">Play / Pause</span>
                <kbd className="px-2 py-0.5 bg-[#eceef2] dark:bg-[#27272a] text-[#374151] dark:text-[#d4d4d8] rounded text-[11px] font-mono">
                  Space
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6b7280] dark:text-[#a1a1aa]">Exit</span>
                <kbd className="px-2 py-0.5 bg-[#eceef2] dark:bg-[#27272a] text-[#374151] dark:text-[#d4d4d8] rounded text-[11px] font-mono">
                  Esc
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6b7280] dark:text-[#a1a1aa]">Faster</span>
                <kbd className="px-2 py-0.5 bg-[#eceef2] dark:bg-[#27272a] text-[#374151] dark:text-[#d4d4d8] rounded text-[11px] font-mono">
                  ↑
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6b7280] dark:text-[#a1a1aa]">Slower</span>
                <kbd className="px-2 py-0.5 bg-[#eceef2] dark:bg-[#27272a] text-[#374151] dark:text-[#d4d4d8] rounded text-[11px] font-mono">
                  ↓
                </kbd>
              </div>
              <div className="text-[11px] text-[#9ca3af] dark:text-[#71717a] pt-1">
                Global: Alt+Space, Alt+↑, Alt+↓, Alt+Esc
              </div>
            </div>

            <button
              onClick={() => setShowShortcutsModal(false)}
              className="w-full py-2 bg-[#2563eb] hover:bg-[#1d4ed8] dark:bg-sky-500 dark:hover:bg-sky-400 text-white rounded-xl text-xs font-medium cursor-pointer transition-colors active:scale-[0.98]"
            >
              Done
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
              className="fixed w-52 rounded-xl p-1.5 shadow-xl text-xs font-medium select-none bg-white dark:bg-[#18181b] text-[#18181b] dark:text-[#f4f4f5]"
              style={{
                left: `${contextMenu.x}px`,
                top: `${contextMenu.y}px`,
                zIndex: 999999,
                boxShadow: isDark
                  ? '0 14px 32px -4px rgba(0, 0, 0, 0.85)'
                  : '0 10px 26px -4px rgba(0, 0, 0, 0.14)',
              }}
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            >
              {/* Header with script name */}
              <div className="px-2.5 py-1.5 mb-1">
                <div className="font-semibold truncate text-[12px] text-[#18181b] dark:text-[#f4f4f5]">
                  {contextMenu.script.title}
                </div>
              </div>

              {/* Rename */}
              <button
                type="button"
                onClick={() => handleStartRename(contextMenu.script)}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left hover:bg-[#eceef2] dark:hover:bg-[#27272a] transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa]" />
                <span>Rename</span>
              </button>

              {/* Duplicate */}
              <button
                type="button"
                onClick={() => handleDuplicate(contextMenu.script)}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left hover:bg-[#eceef2] dark:hover:bg-[#27272a] transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa]" />
                <span>Duplicate</span>
              </button>

              {/* Copy Text */}
              <button
                type="button"
                onClick={() => handleCopyText(contextMenu.script)}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left hover:bg-[#eceef2] dark:hover:bg-[#27272a] transition-colors cursor-pointer"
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
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left hover:bg-[#eceef2] dark:hover:bg-[#27272a] transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#a1a1aa]" />
                <span>Export (.txt)</span>
              </button>

              {/* Divider */}
              <div className="my-1 h-px bg-[#e6e8ed] dark:bg-[#27272a]" />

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
