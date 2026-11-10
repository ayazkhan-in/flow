import React, { useState, useEffect } from 'react';
import {
  Play,
  RotateCcw,
  Sliders,
  ShieldCheck,
  Monitor,
  Type,
  Clock,
  FileText,
  Sparkles,
  Keyboard,
  Trash2,
  X,
  Sun,
  Moon,
  ChevronRight,
  SlidersHorizontal,
  Layers,
} from 'lucide-react';
import { PrompterSettings, DisplayInfo, CaptureStatus } from '../types';
import { SAMPLE_SCRIPTS } from '../constants';
import { DynamicIslandPrompter } from './DynamicIslandPrompter';
import { formatTime } from '../utils/scriptParser';

interface EditorViewProps {
  script: string;
  setScript: (s: string) => void;
  settings: PrompterSettings;
  setSettings: React.Dispatch<React.SetStateAction<PrompterSettings>>;
  onStartPrompter: () => void;
}

export const EditorView: React.FC<EditorViewProps> = ({
  script,
  setScript,
  settings,
  setSettings,
  onStartPrompter,
}) => {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [captureStatus, setCaptureStatus] = useState<CaptureStatus>({
    supported: true,
    active: true,
    message: 'Windows SetWindowDisplayAffinity ready',
  });

  useEffect(() => {
    if (window.electronAPI) {
      window.electronAPI.getDisplays().then((d) => setDisplays(d)).catch(console.error);
      window.electronAPI.getCaptureStatus().then((s) => setCaptureStatus(s)).catch(console.error);
    }
  }, []);

  const words = script.trim() ? script.trim().split(/\s+/).length : 0;
  const chars = script.length;
  const estimatedSeconds = Math.round((words / Math.max(settings.speed, 60)) * 60);

  const handleSettingChange = <K extends keyof PrompterSettings>(key: K, value: PrompterSettings[K]) => {
    const updated = { ...settings, [key]: value };
    setSettings(updated);
    if (window.electronAPI) {
      window.electronAPI.updateSettings({ [key]: value });
    }
  };

  const handleCaptureExclusionToggle = (enabled: boolean) => {
    handleSettingChange('captureExclusion', enabled);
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

  const loadSample = (index: number) => {
    setScript(SAMPLE_SCRIPTS[index].text);
  };

  const isDark = settings.theme === 'dark';

  return (
    <div
      className={`flex flex-col h-screen w-screen transition-colors duration-200 overflow-hidden ${
        isDark ? 'bg-[#0f0f13] text-zinc-100' : 'bg-[#f8fafc] text-zinc-900'
      }`}
    >
      {/* Clean Top Navigation Bar */}
      <header
        className={`flex items-center justify-between px-6 py-3 border-b drag-region transition-colors ${
          isDark
            ? 'bg-[#14141a]/95 border-zinc-800/80'
            : 'bg-white/95 border-zinc-200/80 shadow-xs'
        }`}
      >
        {/* Brand & Badge */}
        <div className="flex items-center space-x-3 no-drag">
          <div className="flex items-center space-x-2">
            <div className="w-5 h-3 bg-blue-600 rounded-full flex items-center justify-center shadow-xs">
              <div className="w-1.5 h-1.5 bg-white rounded-full" />
            </div>
            <span className="font-bold text-sm tracking-tight font-sans">Notch Prompter</span>
          </div>

          <span className="text-zinc-300 dark:text-zinc-700">|</span>

          {/* Reading Stats Pill */}
          <div
            className={`hidden sm:flex items-center space-x-3 text-xs px-2.5 py-1 rounded-full font-sans ${
              isDark ? 'bg-zinc-800/70 text-zinc-300' : 'bg-zinc-100 text-zinc-600'
            }`}
          >
            <span>{words} words</span>
            <span>•</span>
            <span>~{formatTime(estimatedSeconds)}</span>
            <span>•</span>
            <span className="font-medium text-blue-600 dark:text-blue-400">{settings.speed} WPM</span>
          </div>
        </div>

        {/* Right Actions: Capture Badge, Settings, Start Prompter */}
        <div className="flex items-center space-x-3 no-drag">
          {/* Native Capture Exclusion Status Badge */}
          <div
            className={`hidden md:flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
              settings.captureExclusion
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50'
                : 'bg-zinc-100 text-zinc-500 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400'
            }`}
            title="Windows SetWindowDisplayAffinity (WDA_EXCLUDEFROMCAPTURE): Excluded from OBS, Zoom, Teams & Screenshots"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Hidden from Capture</span>
          </div>

          {/* Settings Drawer Toggle */}
          <button
            onClick={() => setIsSettingsOpen(!isSettingsOpen)}
            className={`p-2 rounded-xl border transition-colors flex items-center space-x-1.5 text-xs font-medium ${
              isSettingsOpen
                ? 'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-950/40 dark:border-blue-800 dark:text-blue-300'
                : isDark
                ? 'bg-zinc-800/80 border-zinc-700/60 text-zinc-300 hover:bg-zinc-700'
                : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
            }`}
            title="Customise prompter settings"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Settings</span>
          </button>

          {/* Primary Action Button: Launch Prompter */}
          <button
            onClick={onStartPrompter}
            className="flex items-center space-x-2 px-5 py-2 bg-blue-600 hover:bg-blue-700 active:scale-98 text-white rounded-xl text-xs font-semibold shadow-sm transition-all"
          >
            <Play className="w-3.5 h-3.5 fill-white" />
            <span>Start Prompter</span>
            <span className="hidden sm:inline text-[10px] text-blue-200 font-mono ml-1 px-1.5 py-0.5 bg-black/20 rounded">
              Space
            </span>
          </button>
        </div>
      </header>

      {/* Main Body */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left / Center: Interactive Preview & Clean Script Document Editor */}
        <div className="flex-1 flex flex-col overflow-y-auto">
          {/* Upper Section: Live Preview of the Dynamic Island Notch */}
          <div
            className={`pt-6 pb-6 px-8 flex flex-col items-center justify-center border-b transition-colors ${
              isDark ? 'bg-[#121217]/60 border-zinc-800/70' : 'bg-gradient-to-b from-blue-50/50 to-white/80 border-zinc-200/60'
            }`}
          >
            <div className="w-full max-w-2xl flex items-center justify-between mb-2 px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 flex items-center space-x-1.5">
                <Sparkles className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                <span>Live Teleprompter Preview</span>
              </span>
              <span className="text-[11px] text-zinc-600 dark:text-zinc-300">
                Click text or press <kbd className="px-1 py-0.5 bg-zinc-200 dark:bg-zinc-700 rounded text-[10px] font-mono text-zinc-800 dark:text-zinc-200">Space</kbd> to test scroll
              </span>
            </div>

            {/* The Floating Notch Simulation */}
            <div className="w-full max-w-2xl flex justify-center py-2">
              <DynamicIslandPrompter
                script={script}
                settings={settings}
                isPreview={true}
                onUpdateSettings={(newSettings) => setSettings((p) => ({ ...p, ...newSettings }))}
              />
            </div>
          </div>

          {/* Lower Section: Clean Script Document Editor */}
          <div className="flex-1 flex flex-col px-8 py-5 max-w-4xl mx-auto w-full">
            {/* Editor Toolbar with Presets & Clear */}
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800 text-xs">
              <div className="flex items-center space-x-2">
                <span className="text-zinc-600 dark:text-zinc-300 font-medium">Quick Presets:</span>
                {SAMPLE_SCRIPTS.map((sample, idx) => (
                  <button
                    key={idx}
                    onClick={() => loadSample(idx)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                      script === sample.text
                        ? 'bg-blue-600 text-white'
                        : isDark
                        ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                        : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                    }`}
                  >
                    {sample.title}
                  </button>
                ))}
              </div>

              <button
                onClick={() => setScript('')}
                className="flex items-center space-x-1 text-zinc-600 dark:text-zinc-300 hover:text-red-600 dark:hover:text-red-400 transition-colors p-1"
                title="Clear script"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="text-[11px]">Clear</span>
              </button>
            </div>

            {/* Clean Writing Textarea */}
            <div className="flex-1 pt-4 pb-8">
              <textarea
                value={script}
                onChange={(e) => setScript(e.target.value)}
                placeholder="Type or paste your speech script here...&#10;&#10;When you click Start Prompter, this window minimizes and the clean floating Dynamic Island appears at the top of your screen."
                className="w-full h-full bg-transparent resize-none font-sans text-lg leading-relaxed text-zinc-800 dark:text-zinc-100 placeholder-zinc-500 dark:placeholder-zinc-400 focus:outline-none selection:bg-blue-100 dark:selection:bg-blue-900/40"
                spellCheck={false}
              />
            </div>
          </div>
        </div>

        {/* Slide-out Settings Drawer */}
        {isSettingsOpen && (
          <aside
            className={`w-80 border-l p-6 flex flex-col overflow-y-auto shadow-2xl z-20 transition-all ${
              isDark
                ? 'bg-[#14141a] border-zinc-800 text-zinc-100'
                : 'bg-white border-zinc-200 text-zinc-900'
            }`}
          >
            <div className="flex items-center justify-between pb-4 border-b border-zinc-200 dark:border-zinc-800 mb-5">
              <h3 className="font-semibold text-sm">Prompter Settings</h3>
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-6 text-xs">
              {/* Theme Toggle */}
              <div>
                <label className="text-zinc-500 font-medium block mb-2">Appearance</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => handleSettingChange('theme', 'light')}
                    className={`flex items-center justify-center space-x-1.5 py-2 rounded-xl border text-xs font-medium transition-colors ${
                      settings.theme === 'light'
                        ? 'bg-blue-50 border-blue-300 text-blue-700'
                        : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    <span>Luminous</span>
                  </button>
                  <button
                    onClick={() => handleSettingChange('theme', 'dark')}
                    className={`flex items-center justify-center space-x-1.5 py-2 rounded-xl border text-xs font-medium transition-colors ${
                      settings.theme === 'dark'
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    <span>Obsidian</span>
                  </button>
                </div>
              </div>

              {/* Scrolling Speed */}
              <div>
                <div className="flex justify-between mb-1.5">
                  <span className="text-zinc-500 font-medium">Reading Speed</span>
                  <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                    {settings.speed} WPM
                  </span>
                </div>
                <input
                  type="range"
                  min="80"
                  max="220"
                  step="5"
                  value={settings.speed}
                  onChange={(e) => handleSettingChange('speed', Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-zinc-400 mt-1">
                  <span>Relaxed (100)</span>
                  <span>Normal (130)</span>
                  <span>Brisk (180)</span>
                </div>
              </div>

              {/* Font Size */}
              <div>
                <div className="flex justify-between mb-1.5">
                  <span className="text-zinc-500 font-medium">Text Size</span>
                  <span className="font-mono font-semibold">{settings.fontSize}px</span>
                </div>
                <input
                  type="range"
                  min="16"
                  max="30"
                  step="1"
                  value={settings.fontSize}
                  onChange={(e) => handleSettingChange('fontSize', Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              {/* Island Width */}
              <div>
                <div className="flex justify-between mb-1.5">
                  <span className="text-zinc-500 font-medium">Island Width</span>
                  <span className="font-mono font-semibold">{settings.width}px</span>
                </div>
                <input
                  type="range"
                  min="520"
                  max="760"
                  step="10"
                  value={settings.width}
                  onChange={(e) => handleSettingChange('width', Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              {/* Background Opacity */}
              <div>
                <div className="flex justify-between mb-1.5">
                  <span className="text-zinc-500 font-medium">Background Opacity</span>
                  <span className="font-mono font-semibold">{settings.opacity}%</span>
                </div>
                <input
                  type="range"
                  min="70"
                  max="100"
                  step="2"
                  value={settings.opacity}
                  onChange={(e) => handleSettingChange('opacity', Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              {/* Target Monitor */}
              <div>
                <label className="text-zinc-500 font-medium block mb-1.5">Target Display</label>
                <select
                  value={settings.displayId}
                  onChange={(e) => handleSettingChange('displayId', Number(e.target.value))}
                  className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-blue-600 ${
                    isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-100' : 'bg-zinc-50 border-zinc-200 text-zinc-800'
                  }`}
                >
                  <option value={-1}>Primary Display (Auto-detect)</option>
                  {displays.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Screen Capture Privacy (WDA_EXCLUDEFROMCAPTURE) */}
              <div
                className={`p-3.5 rounded-xl border ${
                  isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-emerald-50/50 border-emerald-200'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center space-x-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span className="font-semibold text-xs text-zinc-900 dark:text-zinc-100">
                      Screen Capture Privacy
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.captureExclusion}
                    onChange={(e) => handleCaptureExclusionToggle(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 cursor-pointer"
                  />
                </div>
                <p className="text-[11px] text-zinc-500 mt-2 leading-relaxed">
                  Uses Windows native <code className="text-emerald-700 dark:text-emerald-400 font-mono">WDA_EXCLUDEFROMCAPTURE</code>. The notch remains visible to you on your monitor while being omitted from Zoom, Teams, OBS, and screenshots.
                </p>
              </div>

              {/* Keyboard Shortcuts Cheatsheet */}
              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block mb-2">
                  Shortcuts
                </span>
                <div className="space-y-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <div className="flex justify-between">
                    <span>Play / Pause</span>
                    <kbd className="font-mono bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">Space</kbd>
                  </div>
                  <div className="flex justify-between">
                    <span>Jump Back / Forward</span>
                    <kbd className="font-mono bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">← / →</kbd>
                  </div>
                  <div className="flex justify-between">
                    <span>Restart</span>
                    <kbd className="font-mono bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">R</kbd>
                  </div>
                  <div className="flex justify-between">
                    <span>Exit to Editor</span>
                    <kbd className="font-mono bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">Esc</kbd>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
