import React, { useState, useEffect, useCallback, useRef } from 'react';
import { PrompterSettings, ScriptItem } from './types';
import { DEFAULT_SETTINGS, createEmptyScript, createWelcomeScript } from './constants';
import { EditorView } from './components/EditorView';
import { OverlayView } from './components/OverlayView';
import { DynamicIslandPrompter } from './components/DynamicIslandPrompter';
import { initAnalytics, trackEvent, setAnalyticsEnabled } from './utils/analytics';

function loadSavedScripts(): ScriptItem[] {
  try {
    const saved = localStorage.getItem('notch_prompter_scripts');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (item): item is ScriptItem =>
            Boolean(item) &&
            typeof item.id === 'string' &&
            typeof item.title === 'string' &&
            typeof item.text === 'string'
        );
        if (valid.length > 0) {
          return valid;
        }
      }
    }
  } catch {
    // Fall back to a fresh empty script
  }
  return [createWelcomeScript('default-script')];
}

export const App: React.FC = () => {
  // Check view query param: ?view=overlay vs default (editor)
  const urlParams = new URLSearchParams(window.location.search);
  const viewParam = urlParams.get('view');

  const [scripts, setScripts] = useState<ScriptItem[]>(loadSavedScripts);

  const [activeScriptId, setActiveScriptId] = useState<string>(() => {
    try {
      const savedId = localStorage.getItem('notch_prompter_active_script_id');
      const initialScripts = loadSavedScripts();
      if (savedId && initialScripts.some((s) => s.id === savedId)) {
        return savedId;
      }
      return initialScripts[0].id;
    } catch {
      return 'default-script';
    }
  });

  const activeScript = scripts.find((s) => s.id === activeScriptId) || scripts[0];

  const [script, setScript] = useState<string>(() => activeScript?.text ?? '');

  // Sync script state when activeScriptId changes
  useEffect(() => {
    const target = scripts.find((s) => s.id === activeScriptId);
    if (target) {
      setScript(target.text);
    }
  }, [activeScriptId]);

  const [settings, setSettings] = useState<PrompterSettings>(() => {
    try {
      const saved = localStorage.getItem('notch_prompter_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.width === 'number' && Number.isFinite(parsed.width)) {
          parsed.width = Math.min(900, Math.max(380, parsed.width));
        }
        return { ...DEFAULT_SETTINGS, ...parsed };
      }
      return DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  const initialSettingsRef = useRef(settings);

  // Hydrate persisted preferences from Electron main process and keep editor in sync with overlay changes
  useEffect(() => {
    if (viewParam === 'overlay' || !window.electronAPI) return;
    let active = true;

    window.electronAPI
      .getPrompterData()
      .then((data) => {
        if (!active || !data) return;
        if (data.hasPersistedSettings && data.settings) {
          setSettings((prev) => ({ ...prev, ...data.settings }));
        } else {
          // One-time migration of existing localStorage preferences to disk
          window.electronAPI?.updateSettings(initialSettingsRef.current);
        }
      })
      .catch(console.warn);

    const unsubSettings = window.electronAPI.onSettingsUpdate((updated) => {
      if (!active || !updated) return;
      setSettings((prev) => ({ ...prev, ...updated }));
    });

    return () => {
      active = false;
      unsubSettings?.();
    };
  }, [viewParam]);

  // Sync light/dark/glass theme classes on document.documentElement
  useEffect(() => {
    const isGlass = settings.theme === 'glass';
    const isDark = settings.theme === 'dark' || isGlass;
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('glass', isGlass);
    document.documentElement.setAttribute('data-theme', settings.theme || 'light');
  }, [settings.theme]);

  // Initialize PostHog analytics once in the main editor window
  const hasTrackedOpenRef = useRef(false);
  useEffect(() => {
    if (viewParam === 'overlay' || hasTrackedOpenRef.current) return;
    hasTrackedOpenRef.current = true;
    initAnalytics(settings);
    trackEvent('app_opened', {
      theme: settings.theme,
      playback_mode: settings.playbackMode,
      capture_exclusion: settings.captureExclusion,
      script_count: scripts.length,
    });
  }, [viewParam]);

  useEffect(() => {
    if (viewParam === 'overlay') return;
    setAnalyticsEnabled(settings.analyticsEnabled !== false);
  }, [settings.analyticsEnabled, viewParam]);

  // Browser test mode (if not running inside Electron)
  const [browserOverlayMode, setBrowserOverlayMode] = useState<boolean>(false);

  // Save changes to localStorage (debounced to keep typing instantaneous)
  useEffect(() => {
    if (viewParam === 'overlay') return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem('notch_prompter_scripts', JSON.stringify(scripts));
      } catch (e) {
        console.warn('LocalStorage scripts save error', e);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [scripts, viewParam]);

  useEffect(() => {
    if (viewParam === 'overlay') return;
    try {
      localStorage.setItem('notch_prompter_active_script_id', activeScriptId);
    } catch (e) {
      console.warn('LocalStorage activeScriptId save error', e);
    }
  }, [activeScriptId, viewParam]);

  useEffect(() => {
    if (viewParam === 'overlay') return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem('notch_prompter_script', script);
      } catch (e) {
        console.warn('LocalStorage script save error', e);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [script, viewParam]);

  useEffect(() => {
    if (viewParam === 'overlay') return;
    try {
      localStorage.setItem('notch_prompter_settings', JSON.stringify(settings));
    } catch (e) {
      console.warn('LocalStorage settings save error', e);
    }
  }, [settings, viewParam]);

  // If this window was explicitly launched as the overlay window:
  if (viewParam === 'overlay') {
    return <OverlayView />;
  }

  // Handle Start Prompter
  const handleStartPrompter = async () => {
    const wordCount = script.trim() ? script.trim().split(/\s+/).filter(Boolean).length : 0;
    trackEvent('prompter_started', {
      playback_mode: settings.playbackMode,
      word_count: wordCount,
      capture_exclusion: settings.captureExclusion,
      theme: settings.theme,
      mic_enabled: settings.micEnabled !== false,
    });

    if (window.electronAPI) {
      await window.electronAPI.startPrompter({ script, settings });
    } else {
      // In web browser preview, toggle fullscreen top notch simulation
      setBrowserOverlayMode(true);
    }
  };

  const handleUpdateActiveScript = useCallback(
    (updated: Partial<ScriptItem>) => {
      const targetId = activeScript?.id || activeScriptId;
      setScripts((prev) =>
        prev.map((s) => (s.id === targetId ? { ...s, ...updated } : s))
      );
      if (updated.text !== undefined) {
        setScript(updated.text);
      }
    },
    [activeScript?.id, activeScriptId]
  );

  const handleSetScriptText = useCallback(
    (text: string) => {
      setScript(text);
      const targetId = activeScript?.id || activeScriptId;
      setScripts((prev) =>
        prev.map((s) => (s.id === targetId ? { ...s, text } : s))
      );
    },
    [activeScript?.id, activeScriptId]
  );

  const handleSelectScript = (id: string) => {
    setActiveScriptId(id);
    const target = scripts.find((s) => s.id === id);
    if (target) {
      setScript(target.text);
    }
  };

  const handleCreateScript = () => {
    const newId = `script-${Date.now()}`;
    const newScript = createEmptyScript(newId);
    setScripts((prev) => [...prev, newScript]);
    setActiveScriptId(newId);
    setScript('');
    trackEvent('script_created', { total_scripts: scripts.length + 1 });
  };

  const handleDeleteScript = (id: string) => {
    trackEvent('script_deleted', { remaining_scripts: Math.max(1, scripts.length - 1) });
    if (scripts.length <= 1) {
      const newId = `script-${Date.now()}`;
      const freshScript = createEmptyScript(newId);
      setScripts([freshScript]);
      setActiveScriptId(newId);
      setScript('');
      return;
    }
    const remaining = scripts.filter((s) => s.id !== id);
    setScripts(remaining);
    if (activeScriptId === id) {
      const nextScript = remaining[0];
      setActiveScriptId(nextScript.id);
      setScript(nextScript.text);
    }
  };

  const handleDuplicateScript = (id: string) => {
    const target = scripts.find((s) => s.id === id);
    if (!target) return;
    const newId = `script-${Date.now()}`;
    const duplicate: ScriptItem = {
      ...target,
      id: newId,
      title: `${target.title} (Copy)`,
    };
    const index = scripts.findIndex((s) => s.id === id);
    const newScripts = [...scripts];
    newScripts.splice(index + 1, 0, duplicate);
    setScripts(newScripts);
    setActiveScriptId(newId);
    setScript(duplicate.text);
    trackEvent('script_duplicated');
  };

  const handleRenameScript = (id: string, newTitle: string) => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    setScripts((prev) =>
      prev.map((s) => (s.id === id ? { ...s, title: trimmed } : s))
    );
  };

  return (
    <>
      <EditorView
        script={script}
        setScript={handleSetScriptText}
        activeScript={activeScript}
        onUpdateActiveScript={handleUpdateActiveScript}
        scripts={scripts}
        activeScriptId={activeScriptId}
        onSelectScript={handleSelectScript}
        onCreateScript={handleCreateScript}
        onDeleteScript={handleDeleteScript}
        onDuplicateScript={handleDuplicateScript}
        onRenameScript={handleRenameScript}
        settings={settings}
        setSettings={setSettings}
        onStartPrompter={handleStartPrompter}
      />

      {/* Browser Overlay Simulation (For Web Preview without native Electron window) */}
      {browserOverlayMode && (
        <div className="fixed inset-0 z-50 bg-black/45 dark:bg-black/75 flex flex-col items-center justify-start pt-0 backdrop-blur-xs transition-opacity duration-200">
          <div className="relative w-full flex justify-center">
            <DynamicIslandPrompter
              key={`prompter-${browserOverlayMode}`}
              script={script}
              settings={settings}
              isPreview={true}
              onExit={() => setBrowserOverlayMode(false)}
              onUpdateSettings={(newSettings) => setSettings((p) => ({ ...p, ...newSettings }))}
            />
          </div>
          <div className="mt-4 text-xs text-white/90 bg-black/60 px-3.5 py-1.5 rounded-full border border-white/20 shadow-lg backdrop-blur-sm animate-notch-content">
            Press <kbd className="px-1.5 py-0.5 bg-white/20 rounded font-mono text-[10px]">Esc</kbd> to return to editor
          </div>
        </div>
      )}
    </>
  );
};
