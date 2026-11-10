import React, { useState, useEffect } from 'react';
import {
  PenLine,
  Settings,
  Play,
  RotateCcw,
  ShieldCheck,
  Clock,
  Trash2,
  X,
  Sliders,
  ChevronRight,
  Monitor,
  Eye,
  Type,
  Plus,
  Minus,
  Sparkles,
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
  const [activeNav, setActiveNav] = useState<'script' | 'settings'>('script');
  const [showPreviewModal, setShowPreviewModal] = useState(false);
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
    <div className="flex h-screen w-screen bg-[#f5f4ef] text-[#19191d] overflow-hidden select-none font-sans">
      {/* Clean Left Sidebar */}
      <aside className="w-64 flex flex-col justify-between p-6 border-r border-[#e8e6df] bg-[#f5f4ef] drag-region shrink-0">
        <div className="space-y-7 no-drag">
          {/* Logo & Brand (No Mac dots!) */}
          <div className="flex items-center space-x-3 pt-1">
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#2563eb] to-[#60a5fa] p-[2.5px] shadow-sm flex items-center justify-center">
              <div className="w-full h-full bg-[#f5f4ef] rounded-full flex items-center justify-center">
                <div className="w-3.5 h-3.5 bg-[#2563eb] rounded-full" />
              </div>
            </div>
            <div>
              <span className="font-bold text-xl text-[#19191d] tracking-tight block">Notch</span>
              <span className="text-[11px] text-[#787774] font-medium tracking-wide">
                Teleprompter
              </span>
            </div>
          </div>

          {/* Clean Navigation */}
          <nav className="space-y-1.5 pt-2">
            <button
              onClick={() => setActiveNav('script')}
              className={`w-full flex items-center space-x-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeNav === 'script'
                  ? 'bg-[#eae8e0] text-[#19191d] font-semibold shadow-2xs'
                  : 'text-[#646360] hover:text-[#19191d] hover:bg-[#edece6]'
              }`}
            >
              <PenLine className="w-4 h-4 stroke-[2]" />
              <span>Script</span>
            </button>

            <button
              onClick={() => setActiveNav('settings')}
              className={`w-full flex items-center space-x-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeNav === 'settings'
                  ? 'bg-[#eae8e0] text-[#19191d] font-semibold shadow-2xs'
                  : 'text-[#646360] hover:text-[#19191d] hover:bg-[#edece6]'
              }`}
            >
              <Settings className="w-4 h-4 stroke-[1.9]" />
              <span>Settings</span>
            </button>
          </nav>
        </div>

        {/* Sidebar Bottom: Screen Capture Privacy Card */}
        <div className="no-drag pt-4 border-t border-[#e8e6df]">
          <div className="p-3.5 rounded-xl bg-white border border-[#e8e6df] shadow-2xs space-y-1.5">
            <div className="flex items-center space-x-2 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Capture Protection</span>
            </div>
            <p className="text-[11px] text-[#787774] leading-normal">
              Notch stays hidden from screen shares, OBS & Zoom via native Windows display affinity.
            </p>
          </div>
        </div>
      </aside>

      {/* Main Studio Canvas */}
      <main className="flex-1 flex flex-col px-10 py-8 overflow-y-auto min-w-0">
        {/* Top Header Row with Proper Spacing */}
        <header className="flex items-center justify-between pb-6 mb-2 border-b border-[#e8e6df] shrink-0">
          <div>
            <h1 className="text-2xl font-bold text-[#19191d] tracking-tight">
              {activeNav === 'script' ? 'Script' : 'Settings'}
            </h1>
            <p className="text-xs text-[#787774] mt-0.5">
              {activeNav === 'script'
                ? 'Write or paste your script to scroll right under your camera'
                : 'Configure scrolling speed, dimensions, and display settings'}
            </p>
          </div>

          {/* Action Toolbar on the Right */}
          <div className="flex items-center space-x-3">
            {/* Reading Stats Pill */}
            <div className="flex items-center space-x-2.5 bg-white border border-[#e8e6df] px-4 py-2 rounded-full text-xs text-[#646360] shadow-2xs">
              <span className="font-medium text-[#19191d]">{words} words</span>
              <span>•</span>
              <span className="font-medium text-[#19191d]">~{formatTime(estimatedSeconds)}</span>
              <span>•</span>
              <span className="font-semibold text-blue-600">{settings.speed} WPM</span>
            </div>

            {/* Preview Floating Notch Button */}
            <button
              onClick={() => setShowPreviewModal(true)}
              className="flex items-center space-x-1.5 px-4 py-2 rounded-xl border border-[#e8e6df] bg-white hover:bg-zinc-50 text-xs font-semibold text-[#19191d] shadow-2xs transition-colors"
            >
              <Eye className="w-4 h-4 text-[#787774]" />
              <span>Preview Notch</span>
            </button>

            {/* Primary Start Prompter Button */}
            <button
              onClick={onStartPrompter}
              className="flex items-center space-x-2 px-5 py-2.5 bg-[#1e70eb] hover:bg-[#1760cb] text-white rounded-xl text-xs font-semibold shadow-xs transition-all active:scale-98"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              <span>Start Teleprompter</span>
            </button>
          </div>
        </header>

        {/* View 1: Unified Clean Script Editor */}
        {activeNav === 'script' && (
          <div className="flex-1 flex flex-col pt-2 min-h-0">
            {/* Main Script Card */}
            <div className="studio-card p-6 flex-1 flex flex-col justify-between min-h-0">
              <div className="flex-1 flex flex-col min-h-0">
                {/* Clean Card Toolbar */}
                <div className="flex items-center justify-between pb-4 border-b border-[#f0eee6] shrink-0 text-xs">
                  {/* Presets */}
                  <div className="flex items-center space-x-2">
                    <span className="text-[#787774] font-medium">Presets:</span>
                    {SAMPLE_SCRIPTS.map((sample, idx) => (
                      <button
                        key={idx}
                        onClick={() => loadSample(idx)}
                        className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                          script === sample.text
                            ? 'bg-[#19191d] text-white'
                            : 'bg-[#f5f4ef] hover:bg-[#eae8e0] text-[#19191d]'
                        }`}
                      >
                        {sample.title}
                      </button>
                    ))}
                  </div>

                  {/* Right Tools: Font Size & Clear */}
                  <div className="flex items-center space-x-4">
                    <div className="flex items-center space-x-1.5 bg-[#f5f4ef] px-2.5 py-1 rounded-lg text-xs">
                      <span className="text-[#787774]">Size</span>
                      <button
                        onClick={() => handleSettingChange('fontSize', Math.max(settings.fontSize - 1, 16))}
                        className="px-1 text-[#19191d] font-bold hover:text-blue-600"
                        title="Decrease font size"
                      >
                        A-
                      </button>
                      <span className="font-mono font-semibold text-[#19191d]">{settings.fontSize}px</span>
                      <button
                        onClick={() => handleSettingChange('fontSize', Math.min(settings.fontSize + 1, 28))}
                        className="px-1 text-[#19191d] font-bold hover:text-blue-600"
                        title="Increase font size"
                      >
                        A+
                      </button>
                    </div>

                    <button
                      onClick={() => setScript('')}
                      className="flex items-center space-x-1 text-[#787774] hover:text-red-600 transition-colors py-1"
                      title="Clear script"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>

                {/* Big Clean Script Textarea */}
                <div className="flex-1 pt-4 pb-2 min-h-0">
                  <textarea
                    value={script}
                    onChange={(e) => setScript(e.target.value)}
                    placeholder="Type or paste your speaking script here...&#10;&#10;When you click Start Teleprompter, this window minimizes and the clean floating Dynamic Island appears right under your webcam."
                    className="w-full h-full bg-transparent resize-none font-sans text-[18px] leading-[1.65] text-[#19191d] placeholder-[#a8a69e] focus:outline-none selection:bg-blue-100 pr-3"
                    spellCheck={false}
                  />
                </div>
              </div>

              {/* Bottom Card Footer: Speed Control & Big Launch CTA */}
              <div className="pt-4 border-t border-[#f0eee6] flex items-center justify-between shrink-0">
                {/* Speed Slider in Bottom Bar */}
                <div className="flex items-center space-x-3">
                  <span className="text-xs font-medium text-[#787774]">Speech Pace:</span>
                  <button
                    onClick={() => handleSettingChange('speed', Math.max(settings.speed - 5, 80))}
                    className="p-1 rounded-md bg-[#f5f4ef] hover:bg-[#eae8e0] text-[#19191d]"
                    title="Slow down (-5 WPM)"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono text-xs font-bold text-blue-600 min-w-16 text-center">
                    {settings.speed} WPM
                  </span>
                  <button
                    onClick={() => handleSettingChange('speed', Math.min(settings.speed + 5, 220))}
                    className="p-1 rounded-md bg-[#f5f4ef] hover:bg-[#eae8e0] text-[#19191d]"
                    title="Speed up (+5 WPM)"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] text-[#787774] pl-2 hidden md:inline">
                    (Press Space while floating to pause/resume)
                  </span>
                </div>

                {/* Primary Launch Button */}
                <button
                  onClick={onStartPrompter}
                  className="px-6 py-3 bg-[#19191d] hover:bg-[#2b2b33] text-white rounded-xl text-xs font-semibold shadow-xs flex items-center space-x-2 transition-all active:scale-98"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>Launch Teleprompter Notch</span>
                  <kbd className="text-[10px] text-zinc-400 font-mono ml-1 px-1.5 py-0.5 bg-white/10 rounded">
                    Space
                  </kbd>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* View 2: Settings View */}
        {activeNav === 'settings' && (
          <div className="studio-card p-8 max-w-3xl space-y-7 mt-2">
            <h2 className="text-lg font-bold text-[#19191d] pb-2 border-b border-[#f0eee6]">
              Teleprompter Settings
            </h2>

            {/* Reading Speed Slider */}
            <div>
              <div className="flex justify-between mb-2">
                <span className="text-sm font-medium text-[#19191d]">Reading Speed</span>
                <span className="font-mono font-semibold text-blue-600">{settings.speed} WPM</span>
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
              <div className="flex justify-between text-xs text-[#8c8a85] mt-1">
                <span>Slow (90 WPM)</span>
                <span>Conversational (130 WPM)</span>
                <span>Fast (180 WPM)</span>
              </div>
            </div>

            {/* Font Size & Card Width */}
            <div className="grid grid-cols-2 gap-6 pt-2">
              <div>
                <div className="flex justify-between mb-2">
                  <span className="text-sm font-medium text-[#19191d]">Text Size in Notch</span>
                  <span className="font-mono font-semibold text-[#19191d]">{settings.fontSize}px</span>
                </div>
                <input
                  type="range"
                  min="16"
                  max="28"
                  step="1"
                  value={settings.fontSize}
                  onChange={(e) => handleSettingChange('fontSize', Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between mb-2">
                  <span className="text-sm font-medium text-[#19191d]">Notch Card Width</span>
                  <span className="font-mono font-semibold text-[#19191d]">{settings.width}px</span>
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
            </div>

            {/* Monitor Selection */}
            <div className="pt-2">
              <label className="text-sm font-medium text-[#19191d] block mb-2">Target Monitor</label>
              <select
                value={settings.displayId}
                onChange={(e) => handleSettingChange('displayId', Number(e.target.value))}
                className="w-full bg-[#f5f4ef] border border-[#e8e6df] rounded-xl px-4 py-2.5 text-sm text-[#19191d] focus:outline-none focus:border-blue-600"
              >
                <option value={-1}>Primary Display (Auto-detect top notch)</option>
                {displays.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Screen Capture Privacy (WDA_EXCLUDEFROMCAPTURE) */}
            <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200">
              <div className="flex items-start justify-between">
                <div className="flex items-center space-x-2.5">
                  <ShieldCheck className="w-5 h-5 text-emerald-600" />
                  <div>
                    <div className="text-sm font-bold text-emerald-950">
                      Windows Native Screen Capture Privacy
                    </div>
                    <div className="text-xs text-emerald-700 mt-0.5">
                      Windows <code className="font-mono">SetWindowDisplayAffinity(0x11)</code>
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.captureExclusion}
                  onChange={(e) => handleCaptureExclusionToggle(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 cursor-pointer mt-1"
                />
              </div>
              <p className="text-xs text-emerald-800/80 mt-2.5 leading-relaxed">
                When enabled, the notch stays completely visible to you on your physical display, but
                Windows omits it from OBS Studio, Microsoft Teams, Zoom screen shares, and screenshots.
              </p>
            </div>

            {/* Keyboard Shortcuts Reference */}
            <div className="pt-2 border-t border-[#f0eee6]">
              <span className="text-xs font-bold text-[#787774] uppercase tracking-wider block mb-2.5">
                Keyboard Shortcuts (While Teleprompter is Running)
              </span>
              <div className="grid grid-cols-2 gap-2.5 text-xs text-[#19191d]">
                <div className="flex justify-between bg-[#f5f4ef] p-2 rounded-lg">
                  <span className="text-[#787774]">Play / Pause</span>
                  <kbd className="font-mono bg-white px-2 py-0.5 rounded shadow-2xs font-semibold">Space</kbd>
                </div>
                <div className="flex justify-between bg-[#f5f4ef] p-2 rounded-lg">
                  <span className="text-[#787774]">Restart Script</span>
                  <kbd className="font-mono bg-white px-2 py-0.5 rounded shadow-2xs font-semibold">R</kbd>
                </div>
                <div className="flex justify-between bg-[#f5f4ef] p-2 rounded-lg">
                  <span className="text-[#787774]">Jump Backward / Forward</span>
                  <kbd className="font-mono bg-white px-2 py-0.5 rounded shadow-2xs font-semibold">← / →</kbd>
                </div>
                <div className="flex justify-between bg-[#f5f4ef] p-2 rounded-lg">
                  <span className="text-[#787774]">Close & Return to Editor</span>
                  <kbd className="font-mono bg-white px-2 py-0.5 rounded shadow-2xs font-semibold">Esc</kbd>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Floating Notch Preview Modal */}
      {showPreviewModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex flex-col items-center justify-start pt-0">
          <div className="w-full flex justify-center">
            <DynamicIslandPrompter
              script={script}
              settings={settings}
              isPreview={false}
              onExit={() => setShowPreviewModal(false)}
              onUpdateSettings={(newSettings) => setSettings((p) => ({ ...p, ...newSettings }))}
            />
          </div>
          <div className="mt-4 flex items-center space-x-2">
            <button
              onClick={() => setShowPreviewModal(false)}
              className="text-xs text-white bg-black/80 hover:bg-black px-4 py-2 rounded-full border border-white/20 shadow-lg font-medium transition-colors"
            >
              Close Preview (Esc)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
