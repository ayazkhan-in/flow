import React, { useState, useEffect } from 'react';
import {
  Play,
  RotateCcw,
  Sliders,
  ShieldCheck,
  Monitor,
  Type,
  Maximize,
  Clock,
  FileText,
  Sparkles,
  Keyboard,
  Info,
  CheckCircle2,
  AlertCircle,
  Copy,
  Trash2,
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
  const [activeTab, setActiveTab] = useState<'editor' | 'settings'>('editor');
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [captureStatus, setCaptureStatus] = useState<CaptureStatus>({
    supported: true,
    active: true,
    message: 'Windows SetWindowDisplayAffinity ready',
  });
  const [copiedNotice, setCopiedNotice] = useState(false);

  // Load connected displays and capture status from Electron if available
  useEffect(() => {
    if (window.electronAPI) {
      window.electronAPI.getDisplays().then((d) => setDisplays(d)).catch(console.error);
      window.electronAPI.getCaptureStatus().then((s) => setCaptureStatus(s)).catch(console.error);
    }
  }, []);

  // Calculate statistics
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

  return (
    <div className="flex flex-col h-screen w-screen bg-[#09090d] text-zinc-100 overflow-hidden">
      {/* Top Application Bar */}
      <header className="flex items-center justify-between px-6 py-3.5 border-b border-white/[0.08] bg-[#0c0c12]/90 backdrop-blur-md z-10 drag-region">
        {/* App Title & Dynamic Island Brand */}
        <div className="flex items-center space-x-3 no-drag">
          <div className="w-8 h-4 rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-cyan-400 p-[1px] shadow-[0_0_12px_rgba(59,130,246,0.5)]">
            <div className="w-full h-full bg-black rounded-full flex items-center justify-center">
              <div className="w-2 h-1 rounded-full bg-blue-400" />
            </div>
          </div>
          <div>
            <h1 className="font-bold text-sm tracking-tight text-white flex items-center space-x-2">
              <span>Notch Prompter</span>
              <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 font-semibold border border-blue-500/20">
                Island OS
              </span>
            </h1>
          </div>
        </div>

        {/* Windows Privacy Shield Badge */}
        <div className="flex items-center space-x-3 no-drag">
          <div
            className={`flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
              settings.captureExclusion
                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                : 'bg-zinc-800/40 border-zinc-700/30 text-zinc-400'
            }`}
            title="SetWindowDisplayAffinity (WDA_EXCLUDEFROMCAPTURE): Excludes overlay from OBS, Zoom, Teams, and screenshot tools"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">
              {settings.captureExclusion ? 'Capture Exclusion Active' : 'Capture Protection Off'}
            </span>
          </div>

          {/* Primary Action Button: Launch Notch */}
          <button
            onClick={onStartPrompter}
            className="flex items-center space-x-2 px-5 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-xl text-xs font-semibold shadow-lg shadow-blue-600/30 active:scale-95 transition-all"
          >
            <Play className="w-3.5 h-3.5 fill-white" />
            <span>Launch Notch Prompter</span>
            <span className="text-[10px] text-blue-200/70 font-mono ml-1 px-1.5 py-0.5 bg-black/20 rounded">
              Space
            </span>
          </button>
        </div>
      </header>

      {/* Main Content Area: Split View (Editor on Left/Top, Interactive Live Preview & Settings on Right/Bottom) */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Side: Script Editor & Text Tools */}
        <div className="flex-1 flex flex-col border-r border-white/[0.08] bg-[#09090d]">
          {/* Subheader: Presets & Stats */}
          <div className="flex items-center justify-between px-6 py-2.5 bg-zinc-950/60 border-b border-white/[0.05] text-xs text-zinc-400">
            <div className="flex items-center space-x-2">
              <span className="flex items-center space-x-1 text-zinc-300 font-medium">
                <FileText className="w-3.5 h-3.5 text-blue-400" />
                <span>Script Content</span>
              </span>
              <span className="text-zinc-600">|</span>
              {/* Sample Script Quick Selectors */}
              <div className="flex items-center space-x-1">
                <span className="text-[11px] text-zinc-500">Presets:</span>
                {SAMPLE_SCRIPTS.map((sample, idx) => (
                  <button
                    key={idx}
                    onClick={() => loadSample(idx)}
                    className="px-2 py-0.5 rounded text-[11px] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 hover:text-white transition-colors"
                  >
                    {sample.title.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Word & Read Time Stats */}
            <div className="flex items-center space-x-4 text-[11px] font-mono">
              <span className="flex items-center space-x-1">
                <span className="text-zinc-500">Words:</span>
                <span className="text-zinc-200 font-medium">{words}</span>
              </span>
              <span className="flex items-center space-x-1">
                <Clock className="w-3 h-3 text-cyan-400" />
                <span className="text-zinc-200 font-medium">~{formatTime(estimatedSeconds)}</span>
              </span>
              <button
                onClick={() => setScript('')}
                className="text-zinc-500 hover:text-red-400 transition-colors p-1"
                title="Clear script"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Script Textarea */}
          <div className="flex-1 p-6 relative">
            <textarea
              value={script}
              onChange={(e) => setScript(e.target.value)}
              placeholder="Paste or write your speech script here...&#10;&#10;Notch Prompter will automatically arrange your lines for natural eye contact near your webcam or notch."
              className="w-full h-full bg-transparent resize-none font-sans text-base leading-relaxed text-zinc-100 placeholder-zinc-600 focus:outline-none selection:bg-blue-500/30 selection:text-white pr-4"
              spellCheck={false}
            />
          </div>

          {/* Bottom Editor Status & Keyboard Tip */}
          <div className="px-6 py-2.5 bg-zinc-950/90 border-t border-white/[0.05] flex items-center justify-between text-xs text-zinc-500">
            <div className="flex items-center space-x-4">
              <span className="flex items-center space-x-1.5 text-zinc-400">
                <Keyboard className="w-3.5 h-3.5 text-zinc-500" />
                <span className="text-[11px]">
                  When prompter is running: <kbd className="px-1 py-0.5 bg-white/10 rounded text-[10px]">Space</kbd> Pause/Resume,{' '}
                  <kbd className="px-1 py-0.5 bg-white/10 rounded text-[10px]">↑/↓</kbd> Speed,{' '}
                  <kbd className="px-1 py-0.5 bg-white/10 rounded text-[10px]">R</kbd> Restart,{' '}
                  <kbd className="px-1 py-0.5 bg-white/10 rounded text-[10px]">Esc</kbd> Return
                </span>
              </span>
            </div>
            <div className="text-[11px] text-zinc-400">
              Reading pace: <strong className="text-zinc-200">{settings.speed} WPM</strong>
            </div>
          </div>
        </div>

        {/* Right Side: Live Dynamic Island Preview & Customization Inspector */}
        <div className="w-[480px] flex flex-col bg-[#0c0c12]/70 overflow-y-auto">
          {/* Tabs: Live Preview vs Settings */}
          <div className="flex border-b border-white/[0.08] px-6 pt-3 bg-zinc-950/40">
            <button
              onClick={() => setActiveTab('editor')}
              className={`pb-2.5 px-3 text-xs font-semibold border-b-2 transition-all flex items-center space-x-1.5 ${
                activeTab === 'editor'
                  ? 'border-blue-500 text-blue-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Live Island Preview</span>
            </button>
            <button
              onClick={() => setActiveTab('settings')}
              className={`pb-2.5 px-3 text-xs font-semibold border-b-2 transition-all flex items-center space-x-1.5 ${
                activeTab === 'settings'
                  ? 'border-blue-500 text-blue-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Display & Settings</span>
            </button>
          </div>

          {/* Tab 1: Live Interactive Preview */}
          {activeTab === 'editor' && (
            <div className="flex-1 p-6 flex flex-col space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold text-zinc-200 uppercase tracking-wider">
                    Interactive Overlay Preview
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Live simulation of the notch floating below your camera lens.
                  </p>
                </div>
              </div>

              {/* Simulated Desktop Screen with Top Notch */}
              <div className="relative w-full rounded-2xl bg-gradient-to-b from-zinc-900 to-black p-5 border border-white/[0.08] shadow-2xl flex flex-col items-center">
                {/* Simulated Webcam Notch Anchor */}
                <div className="w-3 h-3 rounded-full bg-zinc-800 border border-zinc-700/80 mb-2 flex items-center justify-center shadow-inner">
                  <div className="w-1.5 h-1.5 rounded-full bg-blue-900/60" />
                </div>

                {/* The Dynamic Island Prompter Preview */}
                <div className="w-full">
                  <DynamicIslandPrompter script={script} settings={settings} isPreview={true} />
                </div>

                <div className="mt-3 text-[10px] text-zinc-500 flex items-center space-x-1">
                  <span>Hover to reveal playback buttons, or press Space to test scroll</span>
                </div>
              </div>

              {/* Quick Tune Sliders right under preview */}
              <div className="space-y-4 pt-2">
                <div className="text-xs font-semibold text-zinc-300">Quick Adjustments</div>

                {/* Speed Slider */}
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-zinc-400">Pace / Speech Speed</span>
                    <span className="font-mono text-blue-400 font-semibold">{settings.speed} WPM</span>
                  </div>
                  <input
                    type="range"
                    min="80"
                    max="220"
                    step="5"
                    value={settings.speed}
                    onChange={(e) => handleSettingChange('speed', Number(e.target.value))}
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-600 mt-0.5">
                    <span>Slow (90 WPM)</span>
                    <span>Conversational (140 WPM)</span>
                    <span>Fast (190 WPM)</span>
                  </div>
                </div>

                {/* Font Size Slider */}
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-zinc-400">Text Size</span>
                    <span className="font-mono text-zinc-300">{settings.fontSize} px</span>
                  </div>
                  <input
                    type="range"
                    min="15"
                    max="28"
                    step="1"
                    value={settings.fontSize}
                    onChange={(e) => handleSettingChange('fontSize', Number(e.target.value))}
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                </div>

                {/* Notch Width Slider */}
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-zinc-400">Island Width</span>
                    <span className="font-mono text-zinc-300">{settings.width} px</span>
                  </div>
                  <input
                    type="range"
                    min="400"
                    max="720"
                    step="10"
                    value={settings.width}
                    onChange={(e) => handleSettingChange('width', Number(e.target.value))}
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                </div>
              </div>

              {/* Big Launch Prompt in Panel */}
              <div className="pt-2">
                <button
                  onClick={onStartPrompter}
                  className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-lg shadow-blue-600/20 flex items-center justify-center space-x-2 transition-all active:scale-98"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>Start Floating Teleprompter</span>
                </button>
              </div>
            </div>
          )}

          {/* Tab 2: Full Settings & Privacy Configuration */}
          {activeTab === 'settings' && (
            <div className="flex-1 p-6 space-y-6">
              {/* Windows Screen Capture Privacy Card */}
              <div className="p-4 rounded-xl bg-gradient-to-br from-emerald-950/30 to-zinc-900 border border-emerald-500/20">
                <div className="flex items-start justify-between">
                  <div className="flex items-center space-x-2">
                    <ShieldCheck className="w-5 h-5 text-emerald-400" />
                    <div>
                      <h4 className="text-xs font-semibold text-emerald-200">
                        Windows Screen Capture Privacy
                      </h4>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Uses native <code className="text-emerald-400 text-[10px]">WDA_EXCLUDEFROMCAPTURE</code>
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.captureExclusion}
                    onChange={(e) => handleCaptureExclusionToggle(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500 cursor-pointer mt-1"
                  />
                </div>

                <div className="mt-3 text-[11px] text-zinc-400 leading-normal border-t border-emerald-500/10 pt-2.5">
                  When enabled, the floating notch remains completely visible to your physical eyes, but
                  Windows will omit it from screen recordings, OBS Studio, Microsoft Teams, Zoom, and
                  screenshots.
                </div>

                <div className="mt-2 text-[10px] text-emerald-400/90 font-mono">
                  Status: {captureStatus.message}
                </div>
              </div>

              {/* Display / Monitor Setup */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold text-zinc-200 uppercase tracking-wider flex items-center space-x-1.5">
                  <Monitor className="w-4 h-4 text-blue-400" />
                  <span>Target Monitor</span>
                </h4>
                {displays.length > 0 ? (
                  <select
                    value={settings.displayId}
                    onChange={(e) => handleSettingChange('displayId', Number(e.target.value))}
                    className="w-full bg-zinc-900 border border-white/10 rounded-xl px-3 py-2 text-xs text-zinc-200 focus:outline-none focus:border-blue-500"
                  >
                    <option value={-1}>Primary Display (Auto-detect top notch)</option>
                    {displays.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="text-[11px] text-zinc-500">
                    Primary Display (System default active)
                  </div>
                )}
              </div>

              {/* Geometry & Notch Styling */}
              <div className="space-y-4 pt-2">
                <h4 className="text-xs font-semibold text-zinc-200 uppercase tracking-wider">
                  Dimensions & Aesthetics
                </h4>

                {/* Top Offset Slider */}
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-zinc-400">Top Screen Distance (Offset)</span>
                    <span className="font-mono text-zinc-300">{settings.topOffset} px</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="60"
                    step="2"
                    value={settings.topOffset}
                    onChange={(e) => handleSettingChange('topOffset', Number(e.target.value))}
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                  <span className="text-[10px] text-zinc-500">
                    Set near 6-12px to tuck directly underneath your webcam.
                  </span>
                </div>

                {/* Opacity Slider */}
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-zinc-400">Background Opacity</span>
                    <span className="font-mono text-zinc-300">{settings.opacity}%</span>
                  </div>
                  <input
                    type="range"
                    min="40"
                    max="100"
                    step="2"
                    value={settings.opacity}
                    onChange={(e) => handleSettingChange('opacity', Number(e.target.value))}
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                </div>

                {/* Line Spacing Slider */}
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-zinc-400">Line Spacing</span>
                    <span className="font-mono text-zinc-300">{settings.lineHeight.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min="1.2"
                    max="2.0"
                    step="0.1"
                    value={settings.lineHeight}
                    onChange={(e) => handleSettingChange('lineHeight', Number(e.target.value))}
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                </div>

                {/* Active Line Spotlight toggle */}
                <div className="flex items-center justify-between py-1">
                  <div>
                    <div className="text-xs text-zinc-200">Spotlight Current Line</div>
                    <div className="text-[10px] text-zinc-500">
                      Gently illuminates the spoken line in the center
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.highlightActiveLine}
                    onChange={(e) => handleSettingChange('highlightActiveLine', e.target.checked)}
                    className="w-4 h-4 accent-blue-500 cursor-pointer"
                  />
                </div>

                {/* Notch Glow toggle */}
                <div className="flex items-center justify-between py-1">
                  <div>
                    <div className="text-xs text-zinc-200">Subtle Border Glow</div>
                    <div className="text-[10px] text-zinc-500">
                      Soft premium blue aura around the dynamic island
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.notchGlow}
                    onChange={(e) => handleSettingChange('notchGlow', e.target.checked)}
                    className="w-4 h-4 accent-blue-500 cursor-pointer"
                  />
                </div>
              </div>

              {/* Keyboard Shortcuts Reference Guide */}
              <div className="p-4 rounded-xl bg-zinc-900/60 border border-white/[0.06] space-y-2 text-xs">
                <div className="font-semibold text-zinc-300 flex items-center space-x-1.5">
                  <Keyboard className="w-4 h-4 text-indigo-400" />
                  <span>Keyboard Shortcuts</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                  <div className="flex justify-between bg-black/30 p-1.5 rounded">
                    <span className="text-zinc-400">Play / Pause</span>
                    <kbd className="font-mono bg-white/10 px-1 rounded text-zinc-200">Space</kbd>
                  </div>
                  <div className="flex justify-between bg-black/30 p-1.5 rounded">
                    <span className="text-zinc-400">Restart</span>
                    <kbd className="font-mono bg-white/10 px-1 rounded text-zinc-200">R</kbd>
                  </div>
                  <div className="flex justify-between bg-black/30 p-1.5 rounded">
                    <span className="text-zinc-400">Next Line</span>
                    <kbd className="font-mono bg-white/10 px-1 rounded text-zinc-200">↓</kbd>
                  </div>
                  <div className="flex justify-between bg-black/30 p-1.5 rounded">
                    <span className="text-zinc-400">Previous Line</span>
                    <kbd className="font-mono bg-white/10 px-1 rounded text-zinc-200">↑</kbd>
                  </div>
                  <div className="flex justify-between bg-black/30 p-1.5 rounded col-span-2">
                    <span className="text-zinc-400">Return to Editor</span>
                    <kbd className="font-mono bg-white/10 px-1 rounded text-zinc-200">Esc</kbd>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
