import React, { useState, useEffect } from 'react';
import { PrompterSettings } from './types';
import { DEFAULT_SETTINGS, SAMPLE_SCRIPTS } from './constants';
import { EditorView } from './components/EditorView';
import { OverlayView } from './components/OverlayView';
import { DynamicIslandPrompter } from './components/DynamicIslandPrompter';

export const App: React.FC = () => {
  // Check view query param: ?view=overlay vs default (editor)
  const urlParams = new URLSearchParams(window.location.search);
  const viewParam = urlParams.get('view');

  const [script, setScript] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('notch_prompter_script');
      return saved !== null ? saved : SAMPLE_SCRIPTS[0].text;
    } catch {
      return SAMPLE_SCRIPTS[0].text;
    }
  });

  const [settings, setSettings] = useState<PrompterSettings>(() => {
    try {
      const saved = localStorage.getItem('notch_prompter_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.width && (parsed.width > 460 || parsed.width < 320)) {
          parsed.width = 420;
        }
        return { ...DEFAULT_SETTINGS, ...parsed };
      }
      return DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  // Browser test mode (if not running inside Electron)
  const [browserOverlayMode, setBrowserOverlayMode] = useState<boolean>(false);

  // Save changes to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('notch_prompter_script', script);
    } catch (e) {
      console.warn('LocalStorage script save error', e);
    }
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

  return (
    <>
      <EditorView
        script={script}
        setScript={setScript}
        settings={settings}
        setSettings={setSettings}
        onStartPrompter={handleStartPrompter}
      />

      {/* Browser Overlay Simulation (For Web Preview without native Electron window) */}
      {browserOverlayMode && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex flex-col items-center justify-start pt-0">
          <div className="relative w-full flex justify-center">
            <DynamicIslandPrompter
              script={script}
              settings={settings}
              isPreview={true}
              onExit={() => setBrowserOverlayMode(false)}
              onUpdateSettings={(newSettings) => setSettings((p) => ({ ...p, ...newSettings }))}
            />
          </div>
          <div className="mt-4 text-xs text-white/90 bg-black/60 px-3.5 py-1.5 rounded-full border border-white/20 shadow-lg">
            Press <kbd className="px-1.5 py-0.5 bg-white/20 rounded font-mono text-[10px]">Esc</kbd> to return to editor
          </div>
        </div>
      )}
    </>
  );
};
