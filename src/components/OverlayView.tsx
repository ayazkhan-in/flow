import React, { useState, useEffect } from 'react';
import { PrompterSettings } from '../types';
import { DEFAULT_SETTINGS } from '../constants';
import { DynamicIslandPrompter } from './DynamicIslandPrompter';

export const OverlayView: React.FC = () => {
  const [script, setScript] = useState<string>('');
  const [settings, setSettings] = useState<PrompterSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    // Try to load any cached script/settings from localStorage first
    try {
      const savedScript = localStorage.getItem('notch_prompter_script');
      const savedSettings = localStorage.getItem('notch_prompter_settings');
      if (savedScript) setScript(savedScript);
      if (savedSettings) setSettings(JSON.parse(savedSettings));
    } catch (e) {
      console.warn('Could not read cached script/settings:', e);
    }

    // Listen for prompter-init IPC and fetch current prompter data from Electron
    if (window.electronAPI) {
      window.electronAPI.getPrompterData().then((data) => {
        if (data.script) setScript(data.script);
        if (data.settings) setSettings((prev) => ({ ...prev, ...data.settings }));
      }).catch(console.warn);

      const unsubInit = window.electronAPI.onPrompterInit((data) => {
        if (data.script) setScript(data.script);
        if (data.settings) setSettings((prev) => ({ ...prev, ...data.settings }));
      });

      const unsubSettings = window.electronAPI.onSettingsUpdate((newSettings) => {
        setSettings((prev) => ({ ...prev, ...newSettings }));
      });

      return () => {
        unsubInit?.();
        unsubSettings?.();
      };
    }
  }, []);

  const handleExit = () => {
    if (window.electronAPI) {
      window.electronAPI.stopPrompter();
    }
  };

  const handleStateChange = (state: {
    isPlaying: boolean;
    currentLineIndex: number;
    totalLines: number;
    progress: number;
  }) => {
    if (window.electronAPI) {
      window.electronAPI.syncState(state);
    }
  };

  return (
    <div className="w-screen h-screen flex flex-col items-center justify-start pt-1 bg-transparent overflow-hidden drag-region">
      <div className="no-drag">
        <DynamicIslandPrompter
          script={script}
          settings={settings}
          isPreview={false}
          onExit={handleExit}
          onStateChange={handleStateChange}
        />
      </div>
    </div>
  );
};
