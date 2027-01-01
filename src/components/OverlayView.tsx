import React, { useState, useEffect, useCallback } from 'react';
import { PrompterSettings } from '../types';
import { DEFAULT_SETTINGS } from '../constants';
import { DynamicIslandPrompter } from './DynamicIslandPrompter';

export const OverlayView: React.FC = () => {
  const [script, setScript] = useState<string>('');
  const [settings, setSettings] = useState<PrompterSettings>(DEFAULT_SETTINGS);
  const [sessionKey, setSessionKey] = useState<number>(0);
  const [isVisible, setIsVisible] = useState<boolean>(!window.electronAPI);

  // Sync light/dark/glass theme classes on document.documentElement
  useEffect(() => {
    const isGlass = settings.theme === 'glass';
    const isDark = settings.theme === 'dark' || isGlass;
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('glass', isGlass);
    document.documentElement.setAttribute('data-theme', settings.theme || 'light');
  }, [settings.theme]);

  useEffect(() => {
    // Load cached script/settings from localStorage
    try {
      const savedScript = localStorage.getItem('notch_prompter_script');
      const savedSettings = localStorage.getItem('notch_prompter_settings');
      if (savedScript !== null) setScript(savedScript);
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings);
        if (typeof parsed.width === 'number' && Number.isFinite(parsed.width)) {
          parsed.width = Math.min(900, Math.max(380, parsed.width));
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
        .then((data: { script?: string; settings?: PrompterSettings; isActive?: boolean }) => {
          if (data.script !== undefined) setScript(data.script);
          if (data.settings) setSettings((prev) => ({ ...prev, ...data.settings }));
          if (data.isActive) {
            setIsVisible(true);
          }
        })
        .catch(console.warn);

      const unsubInit = window.electronAPI.onPrompterInit((data) => {
        if (data.script !== undefined) setScript(data.script);
        if (data.settings) setSettings((prev) => ({ ...prev, ...data.settings }));
        setIsVisible(true);
        setSessionKey((k) => k + 1);
      });

      const unsubActive = window.electronAPI.onPrompterActiveChanged?.((active) => {
        if (!active) {
          setIsVisible(false);
        }
      });

      const unsubSettings = window.electronAPI.onSettingsUpdate((newSettings) => {
        setSettings((prev) => ({ ...prev, ...newSettings }));
      });

      return () => {
        unsubInit?.();
        unsubActive?.();
        unsubSettings?.();
      };
    }
  }, []);

  const handleExit = useCallback(() => {
    if (window.electronAPI) {
      window.electronAPI.stopPrompter();
    }
  }, []);

  const handleUpdateSettings = useCallback((newSettings: Partial<PrompterSettings>) => {
    setSettings((prev) => ({ ...prev, ...newSettings }));
    if (window.electronAPI) {
      window.electronAPI.updateSettings(newSettings);
    }
  }, []);

  const handleStateChange = useCallback((state: {
    isPlaying: boolean;
    currentWordIndex: number;
    totalWords: number;
    progress: number;
  }) => {
    if (window.electronAPI) {
      window.electronAPI.syncState(state);
    }
  }, []);

  return (
    <div className="w-full h-full flex flex-col items-center justify-start bg-transparent overflow-hidden drag-region px-[16px] pb-[18px]">
      <div className="no-drag w-full h-full flex justify-center">
        {isVisible && (
          <DynamicIslandPrompter
            key={`notch-${sessionKey}`}
            script={script}
            settings={settings}
            isPreview={false}
            onExit={handleExit}
            onUpdateSettings={handleUpdateSettings}
            onStateChange={handleStateChange}
          />
        )}
      </div>
    </div>
  );
};
