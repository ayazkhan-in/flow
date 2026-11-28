import React, { useState, useEffect } from 'react';
import { PrompterSettings, ScriptItem } from './types';
import { DEFAULT_SETTINGS, SAMPLE_SCRIPTS } from './constants';
import { EditorView } from './components/EditorView';
import { OverlayView } from './components/OverlayView';
import { DynamicIslandPrompter } from './components/DynamicIslandPrompter';

export const App: React.FC = () => {
  // Check view query param: ?view=overlay vs default (editor)
  const urlParams = new URLSearchParams(window.location.search);
  const viewParam = urlParams.get('view');

  const [scripts, setScripts] = useState<ScriptItem[]>(() => {
    try {
      const saved = localStorage.getItem('notch_prompter_scripts');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
      return SAMPLE_SCRIPTS;
    } catch {
      return SAMPLE_SCRIPTS;
    }
  });

  const [activeScriptId, setActiveScriptId] = useState<string>(() => {
    try {
      const savedId = localStorage.getItem('notch_prompter_active_script_id');
      const savedScriptsRaw = localStorage.getItem('notch_prompter_scripts');
      if (savedScriptsRaw) {
        const parsed = JSON.parse(savedScriptsRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          if (savedId && parsed.some((s: ScriptItem) => s.id === savedId)) {
            return savedId;
          }
          return parsed[0].id;
        }
      }
      if (savedId && SAMPLE_SCRIPTS.some((s) => s.id === savedId)) {
        return savedId;
      }
      return SAMPLE_SCRIPTS[0].id;
    } catch {
      return SAMPLE_SCRIPTS[0].id;
    }
  });

  const activeScript = scripts.find((s) => s.id === activeScriptId) || scripts[0] || SAMPLE_SCRIPTS[0];

  const [script, setScript] = useState<string>(activeScript.text);

  // Sync script state when activeScriptId changes
  useEffect(() => {
    if (activeScript) {
      setScript(activeScript.text);
    }
  }, [activeScriptId]);

  const [settings, setSettings] = useState<PrompterSettings>(() => {
    try {
      const saved = localStorage.getItem('notch_prompter_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed.width || parsed.width === 420 || parsed.width === 480 || parsed.width > 760 || parsed.width < 380) {
          parsed.width = 560;
        }
        return { ...DEFAULT_SETTINGS, ...parsed };
      }
      return DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  // Sync dark/light theme class on document.documentElement
  useEffect(() => {
    const isDark = settings.theme === 'dark';
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    document.documentElement.setAttribute('data-theme', settings.theme || 'light');
  }, [settings.theme]);

  // Browser test mode (if not running inside Electron)
  const [browserOverlayMode, setBrowserOverlayMode] = useState<boolean>(false);

  // Save changes to localStorage (debounced to keep typing instantaneous)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem('notch_prompter_scripts', JSON.stringify(scripts));
      } catch (e) {
        console.warn('LocalStorage scripts save error', e);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [scripts]);

  useEffect(() => {
    try {
      localStorage.setItem('notch_prompter_active_script_id', activeScriptId);
    } catch (e) {
      console.warn('LocalStorage activeScriptId save error', e);
    }
  }, [activeScriptId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem('notch_prompter_script', script);
      } catch (e) {
        console.warn('LocalStorage script save error', e);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [script]);

  useEffect(() => {
    try {
      localStorage.setItem('notch_prompter_settings', JSON.stringify(settings));
    } catch (e) {
      console.warn('LocalStorage settings save error', e);
    }
  }, [settings]);

  // If this window was explicitly launched as the overlay window:
  if (viewParam === 'overlay') {
    return <OverlayView />;
  }

  // Handle Start Prompter
  const handleStartPrompter = async () => {
    if (window.electronAPI) {
      await window.electronAPI.startPrompter({ script, settings });
    } else {
      // In web browser preview, toggle fullscreen top notch simulation
      setBrowserOverlayMode(true);
    }
  };

  const handleUpdateActiveScript = (updated: Partial<ScriptItem>) => {
    const targetId = activeScript?.id || activeScriptId;
    setScripts((prev) =>
      prev.map((s) => (s.id === targetId ? { ...s, ...updated } : s))
    );
    if (updated.text !== undefined) {
      setScript(updated.text);
    }
  };

  const handleSelectScript = (id: string) => {
    setActiveScriptId(id);
    const target = scripts.find((s) => s.id === id);
    if (target) {
      setScript(target.text);
    }
  };

  const handleCreateScript = () => {
    const newId = `script-${Date.now()}`;
    const newScript: ScriptItem = {
      id: newId,
      title: 'Untitled Script',
      description: '',
      text: '',
      wpm: 185,
    };
    setScripts((prev) => [...prev, newScript]);
    setActiveScriptId(newId);
    setScript('');
  };

  const handleDeleteScript = (id: string) => {
    if (scripts.length <= 1) {
      const newId = `script-${Date.now()}`;
      const freshScript: ScriptItem = {
        id: newId,
        title: 'Untitled Script',
        description: '',
        text: '',
        wpm: 185,
      };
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
        setScript={(text) => {
          setScript(text);
          handleUpdateActiveScript({ text });
        }}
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
