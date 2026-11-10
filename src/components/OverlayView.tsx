import React, { useState, useEffect } from 'react';
import { PrompterSettings } from '../types';
import { DEFAULT_SETTINGS } from '../constants';
import { DynamicIslandPrompter } from './DynamicIslandPrompter';

export const OverlayView: React.FC = () => {
  const [script, setScript] = useState<string>('');
  const [settings, setSettings] = useState<PrompterSettings>(DEFAULT_SETTINGS);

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

  useEffect(() => {
    // Load cached script/settings from localStorage
    try {
      const savedScript = localStorage.getItem('notch_prompter_script');
      const savedSettings = localStorage.getItem('notch_prompter_settings');
      if (savedScript) setScript(savedScript);
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings);
        if (parsed.width && (parsed.width > 460 || parsed.width < 320)) {
          parsed.width = 420;
        }
        setSettings({ ...DEFAULT_SETTINGS, ...parsed });
      }
    } catch (e) {
      console.warn('Could not read cached script/settings:', e);
    }

    // Listen for prompter-init IPC and fetch current prompter data from Electron
    if (window.electronAPI) {
      window.electronAPI
        .getPrompterData()
        .then((data) => {
          if (data.script) setScript(data.script);
          if (data.settings) setSettings((prev) => ({ ...prev, ...data.settings }));
        })
        .catch(console.warn);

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

  const handleUpdateSettings = (newSettings: Partial<PrompterSettings>) => {
    setSettings((prev) => ({ ...prev, ...newSettings }));
    if (window.electronAPI) {
      window.electronAPI.updateSettings(newSettings);
    }
  };

  const handleStateChange = (state: {
    isPlaying: boolean;
    currentWordIndex: number;
    totalWords: number;
    progress: number;
  }) => {
    if (window.electronAPI) {
      window.electronAPI.syncState(state);
    }
  };

  return (
    <div className="w-full h-full flex flex-col items-center justify-start bg-transparent overflow-hidden drag-region">
      <div className="no-drag w-full h-full flex justify-center">
        <DynamicIslandPrompter
          key={`notch-${settings.theme}`}
          script={script}
          settings={settings}
          isPreview={false}
          onExit={handleExit}
          onUpdateSettings={handleUpdateSettings}
          onStateChange={handleStateChange}
        />
      </div>
    </div>
  );
};
