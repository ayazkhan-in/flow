import React, { useState, useEffect } from 'react';
import {
  PenLine,
  Settings as SettingsIcon,
  Play,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Eye,
  Plus,
  Minus,
  Check,
  Monitor,
  Sliders,
  Type,
  Layout,
  HelpCircle,
  Command,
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
  const [activeTab, setActiveTab] = useState<'script' | 'settings'>('script');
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

  const updateSetting = <K extends keyof PrompterSettings>(key: K, value: PrompterSettings[K]) => {
    const updated = { ...settings, [key]: value };
    setSettings(updated);
    if (window.electronAPI) {
      window.electronAPI.updateSettings({ [key]: value });
    }
  };

  const handleCaptureToggle = (enabled: boolean) => {
    updateSetting('captureExclusion', enabled);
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

  return (
    <div className="flex h-screen w-screen bg-[#fbfbfa] text-[#18181b] overflow-hidden select-none font-sans antialiased">
      {/* 1. Left Sidebar (Linear / Things 3 style) */}
      <aside className="w-60 bg-[#f5f4ef] border-r border-[#e8e6df] flex flex-col justify-between p-5 shrink-0 drag-region">
        <div className="space-y-6 no-drag">
          {/* App Branding */}
          <div className="flex items-center space-x-2.5 px-1 py-1 mb-6">
            <div className="w-6 h-6 rounded-md bg-[#18181b] flex items-center justify-center shadow-xs">
              <div className="w-2.5 h-1.5 bg-white rounded-xs" />
            </div>
            <div className="flex items-baseline space-x-1.5">
              <span className="font-semibold text-sm tracking-tight text-[#18181b]">Notch</span>
              <span className="text-[11px] text-[#71717a] font-mono px-1 py-0.5 bg-[#e8e6df] rounded">v1.0</span>
            </div>
          </div>

          {/* Navigation */}
          <nav className="space-y-1.5">
            <button
              onClick={() => setActiveTab('script')}
              className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-lg text-[13px] font-medium transition-all ${
                activeTab === 'script'
                  ? 'bg-[#eae8e1] text-[#18181b] shadow-xs'
                  : 'text-[#71717a] hover:text-[#18181b] hover:bg-[#edece6]'
              }`}
            >
              <PenLine className="w-4 h-4 stroke-[1.8]" />
              <span>Script</span>
            </button>

            <button
              onClick={() => setActiveTab('settings')}
              className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-lg text-[13px] font-medium transition-all ${
                activeTab === 'settings'
                  ? 'bg-[#eae8e1] text-[#18181b] shadow-xs'
                  : 'text-[#71717a] hover:text-[#18181b] hover:bg-[#edece6]'
              }`}
            >
              <SettingsIcon className="w-4 h-4 stroke-[1.8]" />
              <span>Settings</span>
            </button>
          </nav>
        </div>

        {/* Sidebar Footer: System Status */}
        <div className="no-drag border-t border-[#e8e6df] pt-4 px-1">
          <div className="flex items-center space-x-2 text-[11px] text-[#71717a]">
            <span
              className={`w-2 h-2 rounded-full ${
                settings.captureExclusion ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            <span className="font-medium truncate">
              {settings.captureExclusion ? 'Capture Excluded' : 'Protection Off'}
            </span>
          </div>
        </div>
      </aside>

      {/* 2. Main Workspace */}
      <main className="flex-1 flex flex-col bg-[#fbfbfa] overflow-hidden">
        {/* VIEW A: Script Editor */}
        {activeTab === 'script' && (
          <div className="flex-1 flex flex-col p-8 overflow-y-auto max-w-5xl mx-auto w-full">
            {/* Header: Title, Description & Action */}
            <header className="flex items-center justify-between pb-6 mb-6 border-b border-[#e8e6df] shrink-0">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-[#18181b]">Script</h1>
                <p className="text-[13px] text-[#71717a] mt-1">
                  Prepare your speech to read naturally near the camera lens.
                </p>
              </div>

              {/* Action Toolbar on Right */}
              <div className="flex items-center space-x-3">
                {/* Compact Metadata Pill */}
                <div className="flex items-center space-x-3 px-3.5 py-2 bg-white border border-[#e8e6df] rounded-xl text-xs font-mono text-[#71717a] shadow-xs">
                  <span>{words} words</span>
                  <span className="text-[#d4d4d8]">•</span>
                  <span>~{formatTime(estimatedSeconds)}</span>
                  <span className="text-[#d4d4d8]">•</span>
                  <span className="text-[#18181b] font-medium">{settings.speed} WPM</span>
                </div>

                {/* Preview Notch Button */}
                <button
                  onClick={() => setShowPreviewModal(true)}
                  className="flex items-center space-x-2 px-3.5 py-2 bg-white hover:bg-[#f4f3ef] border border-[#e8e6df] text-[#18181b] rounded-xl text-xs font-medium transition-all shadow-xs cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-[#71717a]" />
                  <span>Preview</span>
                </button>

                {/* Start Teleprompter Button */}
                <button
                  onClick={onStartPrompter}
                  className="flex items-center space-x-2.5 px-5 py-2 bg-[#18181b] hover:bg-[#27272a] active:scale-[0.98] text-white rounded-xl text-xs font-semibold transition-all shadow-sm cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Start Teleprompter</span>
                  <kbd className="text-[10px] text-white/80 font-mono px-1.5 py-0.5 bg-white/20 rounded-md">
                    Space
                  </kbd>
                </button>
              </div>
            </header>

            {/* Presets Bar */}
            <section className="mb-5 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-2.5">
                <span className="text-xs text-[#71717a] font-medium">Presets:</span>
                <div className="flex items-center space-x-2">
                  {SAMPLE_SCRIPTS.map((sample, idx) => (
                    <button
                      key={idx}
                      onClick={() => setScript(sample.text)}
                      className={`px-3 py-1.5 text-xs rounded-lg font-medium transition-all border cursor-pointer ${
                        script === sample.text
                          ? 'bg-[#18181b] text-white border-[#18181b] shadow-xs'
                          : 'bg-white hover:bg-[#f4f3ef] text-[#71717a] hover:text-[#18181b] border-[#e8e6df]'
                      }`}
                    >
                      {sample.title}
                    </button>
                  ))}
                </div>
              </div>

              {/* Editor Controls: Font Size & Clear */}
              <div className="flex items-center space-x-2.5">
                <div className="flex items-center space-x-1.5 bg-white border border-[#e8e6df] rounded-lg px-2.5 py-1 text-xs text-[#71717a] shadow-xs">
                  <span className="font-medium text-[11px] text-[#71717a]">Size</span>
                  <button
                    onClick={() => updateSetting('fontSize', Math.max(settings.fontSize - 1, 16))}
                    className="p-1 hover:text-[#18181b] hover:bg-[#f4f3ef] rounded transition-colors cursor-pointer"
                    title="Decrease font size"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="font-mono text-[11px] text-[#18181b] font-medium w-7 text-center">
                    {settings.fontSize}px
                  </span>
                  <button
                    onClick={() => updateSetting('fontSize', Math.min(settings.fontSize + 1, 28))}
                    className="p-1 hover:text-[#18181b] hover:bg-[#f4f3ef] rounded transition-colors cursor-pointer"
                    title="Increase font size"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <button
                  onClick={() => setScript('')}
                  className="flex items-center space-x-1.5 text-xs text-[#71717a] hover:text-red-600 px-2.5 py-1.5 rounded-lg hover:bg-red-50 border border-transparent hover:border-red-100 transition-colors cursor-pointer"
                  title="Clear editor"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            </section>

            {/* Script Text Editor Panel */}
            <div className="panel-card flex-1 p-6 flex flex-col min-h-0 bg-white border border-[#e8e6df] rounded-2xl shadow-xs">
              <textarea
                value={script}
                onChange={(e) => setScript(e.target.value)}
                placeholder="Type or paste your speaking script here...&#10;&#10;When you click Start Teleprompter, this window minimizes and the clean floating Dynamic Island appears right under your camera."
                className="w-full h-full bg-transparent resize-none font-sans text-[16px] leading-[1.75] text-[#18181b] placeholder-[#a1a1aa] focus:outline-none selection:bg-zinc-200"
                spellCheck={false}
              />
            </div>
          </div>
        )}

        {/* VIEW B: Settings (Organised Linear/Raycast style) */}
        {activeTab === 'settings' && (
          <div className="flex-1 p-8 overflow-y-auto max-w-3xl mx-auto w-full space-y-8">
            <header className="pb-6 border-b border-[#e8e6df]">
              <h1 className="text-xl font-semibold tracking-tight text-[#18181b]">Settings</h1>
              <p className="text-[13px] text-[#71717a] mt-0.5">
                Customise teleprompter scrolling, overlay appearance, and privacy.
              </p>
            </header>

            {/* Section 1: Playback & Speed */}
            <section className="space-y-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#71717a]">
                Playback & Scrolling
              </h2>
              <div className="panel-card p-5 space-y-5">
                <div>
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-medium text-[#18181b]">Scrolling Speed</span>
                    <span className="font-mono text-[#18181b] font-medium">{settings.speed} WPM</span>
                  </div>
                  <input
                    type="range"
                    min="80"
                    max="220"
                    step="5"
                    value={settings.speed}
                    onChange={(e) => updateSetting('speed', Number(e.target.value))}
                    className="w-full"
                  />
                  <div className="flex justify-between text-[11px] text-[#71717a] mt-1.5 font-mono">
                    <span>80 WPM (Slow)</span>
                    <span>130 WPM (Normal)</span>
                    <span>220 WPM (Fast)</span>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#f0eeea]">
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-medium text-[#18181b]">Overlay Text Size</span>
                    <span className="font-mono text-[#18181b] font-medium">{settings.fontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min="16"
                    max="28"
                    step="1"
                    value={settings.fontSize}
                    onChange={(e) => updateSetting('fontSize', Number(e.target.value))}
                    className="w-full"
                  />
                </div>
              </div>
            </section>

            {/* Section 2: Overlay Dimensions & Placement */}
            <section className="space-y-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#71717a]">
                Overlay Geometry & Monitor
              </h2>
              <div className="panel-card p-5 space-y-5">
                <div>
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-medium text-[#18181b]">Overlay Card Width</span>
                    <span className="font-mono text-[#18181b] font-medium">{settings.width}px</span>
                  </div>
                  <input
                    type="range"
                    min="320"
                    max="540"
                    step="10"
                    value={settings.width}
                    onChange={(e) => updateSetting('width', Number(e.target.value))}
                    className="w-full"
                  />
                </div>

                <div className="pt-2 border-t border-[#f0eeea]">
                  <label className="text-xs font-medium text-[#18181b] block mb-2">
                    Target Monitor
                  </label>
                  <select
                    value={settings.displayId}
                    onChange={(e) => updateSetting('displayId', Number(e.target.value))}
                    className="w-full bg-[#fbfbfa] border border-[#e8e6df] rounded-lg px-3 py-2 text-xs text-[#18181b] focus:border-[#18181b]"
                  >
                    <option value={-1}>Primary Display (Auto-detect top notch)</option>
                    {displays.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </section>

            {/* Section 3: Privacy & Capture Exclusion */}
            <section className="space-y-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#71717a]">
                Capture Protection (Privacy)
              </h2>
              <div className="panel-card p-5">
                <div className="flex items-start justify-between">
                  <div className="space-y-1 pr-6">
                    <div className="flex items-center space-x-2 text-xs font-medium text-[#18181b]">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>Windows Display Affinity (WDA_EXCLUDEFROMCAPTURE)</span>
                    </div>
                    <p className="text-[12px] text-[#71717a] leading-relaxed">
                      Keeps the floating notch visible to your eyes while Windows excludes it from OBS Studio, Microsoft Teams, Zoom, Discord, and screenshots.
                    </p>
                  </div>
                  <div
                    onClick={() => handleCaptureToggle(!settings.captureExclusion)}
                    className={`toggle-switch shrink-0 ${settings.captureExclusion ? 'active' : ''}`}
                  >
                    <div className="toggle-knob" />
                  </div>
                </div>
              </div>
            </section>

            {/* Section 4: Keyboard Shortcuts Reference */}
            <section className="space-y-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#71717a]">
                Keyboard Shortcuts
              </h2>
              <div className="panel-card divide-y divide-[#f0eeea] text-xs">
                <div className="flex items-center justify-between p-3.5">
                  <span className="text-[#71717a]">Play / Pause Teleprompter</span>
                  <kbd className="font-mono text-[11px] bg-[#f4f3ef] border border-[#e8e6df] px-2 py-0.5 rounded text-[#18181b]">
                    Space
                  </kbd>
                </div>
                <div className="flex items-center justify-between p-3.5">
                  <span className="text-[#71717a]">Restart Script</span>
                  <kbd className="font-mono text-[11px] bg-[#f4f3ef] border border-[#e8e6df] px-2 py-0.5 rounded text-[#18181b]">
                    R
                  </kbd>
                </div>
                <div className="flex items-center justify-between p-3.5">
                  <span className="text-[#71717a]">Jump Forward / Backward (5 words)</span>
                  <kbd className="font-mono text-[11px] bg-[#f4f3ef] border border-[#e8e6df] px-2 py-0.5 rounded text-[#18181b]">
                    ← / →
                  </kbd>
                </div>
                <div className="flex items-center justify-between p-3.5">
                  <span className="text-[#71717a]">Close Notch & Return to Editor</span>
                  <kbd className="font-mono text-[11px] bg-[#f4f3ef] border border-[#e8e6df] px-2 py-0.5 rounded text-[#18181b]">
                    Esc
                  </kbd>
                </div>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Floating Notch Preview Modal */}
      {showPreviewModal && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-xs flex flex-col items-center justify-start pt-0">
          <div className="w-full flex justify-center">
            <DynamicIslandPrompter
              script={script}
              settings={settings}
              isPreview={true}
              onExit={() => setShowPreviewModal(false)}
              onUpdateSettings={(newSettings) => setSettings((p) => ({ ...p, ...newSettings }))}
            />
          </div>
          <div className="mt-4 flex items-center space-x-2">
            <button
              onClick={() => setShowPreviewModal(false)}
              className="text-xs text-white bg-[#18181b] hover:bg-[#27272a] px-4 py-1.5 rounded-lg border border-white/10 shadow-lg font-medium transition-colors"
            >
              Close Preview (Esc)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
