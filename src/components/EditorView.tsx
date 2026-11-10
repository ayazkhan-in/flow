import React, { useState, useEffect } from 'react';
import {
  Home,
  PenLine,
  Calendar,
  Video,
  Settings,
  Sparkles,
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
  FileText,
  CheckCircle2,
  ExternalLink,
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
  const [activeNav, setActiveNav] = useState<'writer' | 'home' | 'recap' | 'recordings' | 'settings'>('writer');
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [captureStatus, setCaptureStatus] = useState<CaptureStatus>({
    supported: true,
    active: true,
    message: 'Windows SetWindowDisplayAffinity ready',
  });

  // Source notes in Left Card
  const [sourceNotes, setSourceNotes] = useState<{ label: string; value: string }[]>([
    { label: 'Revenue', value: '+14%' },
    { label: 'Activation', value: '68%' },
    { label: 'Churn', value: '3.1%' },
  ]);
  const [selectedMeetingTitle, setSelectedMeetingTitle] = useState('Q2 team review');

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

  const handleGenerateScript = () => {
    // Generate natural speech from source notes
    const generated = `Quick Q2 update: revenue is up ${sourceNotes[0]?.value || '14%'}, activation reached ${
      sourceNotes[1]?.value || '68%'
    }, and churn is down to ${
      sourceNotes[2]?.value || '3.1%'
    }. We're still two points below our activation target. This quarter, we're focusing on onboarding so new teams see value.`;
    setScript(generated);
  };

  const loadSample = (index: number) => {
    const s = SAMPLE_SCRIPTS[index];
    setScript(s.text);
    if (index === 0) {
      setSelectedMeetingTitle('Q2 team review');
      setSourceNotes([
        { label: 'Revenue', value: '+14%' },
        { label: 'Activation', value: '68%' },
        { label: 'Churn', value: '3.1%' },
      ]);
    } else if (index === 1) {
      setSelectedMeetingTitle('Product Keynote Demo');
      setSourceNotes([
        { label: 'Eye Contact', value: '100% Direct' },
        { label: 'Positioning', value: 'Top Notch' },
        { label: 'Screen Privacy', value: 'Active' },
      ]);
    } else {
      setSelectedMeetingTitle('Creator Video Hook');
      setSourceNotes([
        { label: 'Hook Duration', value: '30s' },
        { label: 'Viewing Angle', value: '< 3 degrees' },
        { label: 'Retention', value: '+85%' },
      ]);
    }
  };

  return (
    <div className="flex h-screen w-screen bg-[#f5f4ef] text-[#19191d] overflow-hidden select-none font-sans">
      {/* Left Sidebar */}
      <aside className="w-56 flex flex-col justify-between p-5 border-r border-[#e8e6df] bg-[#f5f4ef] drag-region">
        <div className="space-y-6 no-drag">
          {/* Mac-style traffic lights & Notch Brand */}
          <div className="flex items-center space-x-3 pt-1">
            {/* Soft decorative dots */}
            <div className="flex items-center space-x-1.5">
              <span className="w-3 h-3 rounded-full bg-[#ff5f57] border border-[#e0443e]/40 shadow-xs" />
              <span className="w-3 h-3 rounded-full bg-[#febc2e] border border-[#d89e24]/40 shadow-xs" />
              <span className="w-3 h-3 rounded-full bg-[#28c840] border border-[#1aab29]/40 shadow-xs" />
            </div>

            {/* Notch Logo */}
            <div className="flex items-center space-x-2 pl-2">
              <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-[#3b82f6] to-[#60a5fa] p-[2px] shadow-sm flex items-center justify-center">
                <div className="w-full h-full bg-[#f5f4ef] rounded-full flex items-center justify-center">
                  <div className="w-2.5 h-2.5 bg-[#3b82f6] rounded-full" />
                </div>
              </div>
              <span className="font-bold text-lg text-[#19191d] tracking-tight">Notch</span>
            </div>
          </div>

          {/* Navigation Items */}
          <nav className="space-y-1 pt-2">
            <button
              onClick={() => setActiveNav('home')}
              className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeNav === 'home'
                  ? 'bg-[#eae8e0] text-[#19191d] shadow-2xs'
                  : 'text-[#646360] hover:text-[#19191d] hover:bg-[#edece6]'
              }`}
            >
              <Home className="w-4 h-4 stroke-[1.9]" />
              <span>Home</span>
            </button>

            <button
              onClick={() => setActiveNav('writer')}
              className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeNav === 'writer'
                  ? 'bg-[#eae8e0] text-[#19191d] shadow-2xs font-semibold'
                  : 'text-[#646360] hover:text-[#19191d] hover:bg-[#edece6]'
              }`}
            >
              <PenLine className="w-4 h-4 stroke-[2]" />
              <span>Writer</span>
            </button>

            <button
              onClick={() => setActiveNav('recap')}
              className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeNav === 'recap'
                  ? 'bg-[#eae8e0] text-[#19191d] shadow-2xs'
                  : 'text-[#646360] hover:text-[#19191d] hover:bg-[#edece6]'
              }`}
            >
              <Calendar className="w-4 h-4 stroke-[1.9]" />
              <span>Recap</span>
            </button>

            <button
              onClick={() => setActiveNav('recordings')}
              className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeNav === 'recordings'
                  ? 'bg-[#eae8e0] text-[#19191d] shadow-2xs'
                  : 'text-[#646360] hover:text-[#19191d] hover:bg-[#edece6]'
              }`}
            >
              <Video className="w-4 h-4 stroke-[1.9]" />
              <span>Recordings</span>
            </button>
          </nav>
        </div>

        {/* Bottom Sidebar: Settings */}
        <div className="no-drag pt-4 border-t border-[#e8e6df]/80">
          <button
            onClick={() => setActiveNav('settings')}
            className={`w-full flex items-center space-x-3 px-3.5 py-2 rounded-xl text-sm font-medium transition-all ${
              activeNav === 'settings'
                ? 'bg-[#eae8e0] text-[#19191d]'
                : 'text-[#646360] hover:text-[#19191d] hover:bg-[#edece6]'
            }`}
          >
            <Settings className="w-4 h-4 stroke-[1.9]" />
            <span>Settings</span>
          </button>
        </div>
      </aside>

      {/* Main Studio Content Canvas */}
      <main className="flex-1 flex flex-col p-8 overflow-y-auto">
        {/* Top Header Row in Canvas */}
        <div className="flex items-center justify-between pb-6">
          <div>
            <h1 className="text-3xl font-bold text-[#19191d] tracking-tight">
              {activeNav === 'writer'
                ? 'Writer'
                : activeNav === 'home'
                ? 'Welcome Back'
                : activeNav === 'recap'
                ? 'Meeting Recaps'
                : activeNav === 'recordings'
                ? 'Privacy & Recordings'
                : 'Settings'}
            </h1>
          </div>

          {/* Right Header Badges & Start Button */}
          <div className="flex items-center space-x-3">
            {/* Screen Capture Privacy Pill */}
            <div
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                settings.captureExclusion
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                  : 'bg-zinc-100 text-zinc-500 border-zinc-200'
              }`}
              title="Windows native WDA_EXCLUDEFROMCAPTURE active: Screen recordings will not see the teleprompter overlay"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>Capture Protected</span>
            </div>

            {/* Reading Duration Stats Pill */}
            <div className="flex items-center space-x-2 bg-white border border-[#e8e6df] px-3.5 py-1.5 rounded-full text-xs text-[#646360] shadow-2xs">
              <span>{words} words</span>
              <span>•</span>
              <span className="font-medium text-[#19191d]">~{formatTime(estimatedSeconds)}</span>
              <span>•</span>
              <span className="font-semibold text-blue-600">{settings.speed} WPM</span>
            </div>

            {/* Live Preview Button */}
            <button
              onClick={() => setShowPreviewModal(true)}
              className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl border border-[#e8e6df] bg-white hover:bg-zinc-50 text-xs font-medium text-[#19191d] shadow-2xs transition-colors"
            >
              <Eye className="w-3.5 h-3.5 text-zinc-500" />
              <span>Preview Notch</span>
            </button>

            {/* Primary Action Button: Launch Prompter */}
            <button
              onClick={onStartPrompter}
              className="flex items-center space-x-2 px-5 py-2.5 bg-[#1e70eb] hover:bg-[#1760cb] text-white rounded-xl text-xs font-semibold shadow-xs transition-all active:scale-98"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              <span>Start Teleprompter</span>
            </button>
          </div>
        </div>

        {/* View 1: Writer Studio (Matches Image 2 exactly) */}
        {activeNav === 'writer' && (
          <div className="grid grid-cols-2 gap-6 flex-1 items-stretch">
            {/* Left Card: Source text */}
            <div className="studio-card p-6 flex flex-col justify-between">
              <div>
                {/* Card Title */}
                <div className="flex items-center justify-between pb-5 border-b border-[#f0eee6]">
                  <div className="flex items-center space-x-2 text-sm font-semibold text-[#19191d]">
                    <Calendar className="w-4 h-4 text-blue-600" />
                    <span>Source text</span>
                  </div>
                  <span className="text-[11px] font-mono text-[#8c8a85] bg-[#f5f4ef] px-2 py-0.5 rounded-md">
                    .txt
                  </span>
                </div>

                {/* Meeting Context Card (Matches Google Calendar chip in Image 2) */}
                <div className="mt-5 p-3.5 bg-white border border-[#e8e6df] rounded-2xl shadow-2xs flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <div className="w-8 h-8 rounded-lg bg-white border border-[#e8e6df] flex items-center justify-center shadow-xs">
                      <span className="text-[11px] font-bold text-blue-600">31</span>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#8c8a85]">From Google Calendar</div>
                      <div className="text-xs font-bold text-[#19191d]">{selectedMeetingTitle}</div>
                    </div>
                  </div>
                  {/* Google Meet icon indicator */}
                  <div className="w-6 h-6 flex items-center justify-center">
                    <Video className="w-4 h-4 text-emerald-600" />
                  </div>
                </div>

                {/* Notes Section (Q2 Notes list) */}
                <div className="mt-6">
                  <div className="text-base font-bold text-[#19191d] mb-4">
                    {selectedMeetingTitle.split(' ')[0]} notes
                  </div>

                  <div className="space-y-3.5 text-sm">
                    {sourceNotes.map((note, idx) => (
                      <div key={idx} className="flex items-center justify-between py-1 text-[#646360]">
                        <span className="font-normal">{note.label}</span>
                        <span className="font-semibold text-[#19191d] font-mono">{note.value}</span>
                      </div>
                    ))}
                  </div>

                  {/* Preset Pills to quickly load different meeting notes */}
                  <div className="mt-8 pt-4 border-t border-[#f0eee6]">
                    <span className="text-[11px] font-medium text-[#8c8a85] uppercase tracking-wider block mb-2">
                      Load Presets:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {SAMPLE_SCRIPTS.map((s, idx) => (
                        <button
                          key={idx}
                          onClick={() => loadSample(idx)}
                          className="px-2.5 py-1 text-xs rounded-lg bg-[#f5f4ef] hover:bg-[#eae8e0] text-[#19191d] font-medium transition-colors"
                        >
                          {s.title.split(' ')[0]}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Action in Left Card: Generate Script (Matches blue button in Image 2) */}
              <div className="pt-6">
                <button
                  onClick={handleGenerateScript}
                  className="w-full py-3 bg-[#1e70eb] hover:bg-[#1760cb] text-white rounded-xl text-sm font-semibold shadow-xs flex items-center justify-center space-x-2 transition-all active:scale-98"
                >
                  <Sparkles className="w-4 h-4 fill-white" />
                  <span>Generate Script</span>
                </button>
              </div>
            </div>

            {/* Right Card: Generated script Editor (Matches Image 2) */}
            <div className="studio-card p-6 flex flex-col justify-between">
              <div className="flex-1 flex flex-col">
                {/* Card Title */}
                <div className="flex items-center justify-between pb-5 border-b border-[#f0eee6]">
                  <div className="flex items-center space-x-2 text-sm font-semibold text-[#19191d]">
                    <PenLine className="w-4 h-4 text-blue-600" />
                    <span>Generated script</span>
                  </div>
                  <button
                    onClick={() => setScript('')}
                    className="text-[11px] text-[#8c8a85] hover:text-red-600 transition-colors p-1"
                    title="Clear text"
                  >
                    Clear
                  </button>
                </div>

                {/* Script Textarea Editor */}
                <div className="flex-1 pt-5">
                  <textarea
                    value={script}
                    onChange={(e) => setScript(e.target.value)}
                    placeholder="Type or edit your speaking script here..."
                    className="w-full h-full bg-transparent resize-none font-sans text-[17px] leading-[1.65] text-[#19191d] placeholder-[#a8a69e] focus:outline-none selection:bg-blue-100"
                    spellCheck={false}
                  />
                </div>
              </div>

              {/* Bottom Card Launch Prompter CTA */}
              <div className="pt-4 border-t border-[#f0eee6]">
                <button
                  onClick={onStartPrompter}
                  className="w-full py-3.5 bg-[#19191d] hover:bg-[#2b2b33] text-white rounded-xl text-sm font-semibold shadow-xs flex items-center justify-center space-x-2 transition-all active:scale-98"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>Launch Teleprompter Notch</span>
                  <span className="text-[11px] text-zinc-400 font-mono ml-1 px-1.5 py-0.5 bg-white/10 rounded">
                    Space
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* View 2: Settings View */}
        {activeNav === 'settings' && (
          <div className="studio-card p-8 max-w-3xl space-y-7">
            <h2 className="text-xl font-bold text-[#19191d]">Teleprompter Configuration</h2>

            {/* Scrolling Speed */}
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

            {/* Font Size & Width in Grid */}
            <div className="grid grid-cols-2 gap-6 pt-2">
              <div>
                <div className="flex justify-between mb-2">
                  <span className="text-sm font-medium text-[#19191d]">Notch Text Size</span>
                  <span className="font-mono font-semibold text-[#19191d]">{settings.fontSize}px</span>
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

            {/* Target Display Selection */}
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

            {/* Windows Screen Capture Privacy */}
            <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200">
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
                When enabled, the notch stays completely visible to you on your monitor, but Windows omits
                it from OBS Studio, Microsoft Teams, Zoom screen shares, Discord, and screenshots.
              </p>
            </div>
          </div>
        )}

        {/* View 3: Recordings / Privacy View */}
        {activeNav === 'recordings' && (
          <div className="studio-card p-8 max-w-3xl space-y-6">
            <h2 className="text-xl font-bold text-[#19191d]">Screen Recording & Privacy</h2>
            <p className="text-sm text-[#646360] leading-relaxed">
              Notch Prompter is built from the ground up for seamless remote presentations and video recordings.
            </p>
            <div className="p-5 rounded-2xl bg-white border border-[#e8e6df] space-y-3">
              <div className="flex items-center space-x-2 text-sm font-bold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Screen Capture Affinity Active</span>
              </div>
              <div className="text-xs text-[#646360] leading-relaxed">
                Hardware overlay affinity is set to <code className="font-mono text-zinc-800">WDA_EXCLUDEFROMCAPTURE</code>. You can present your slides or share your entire screen without worrying about anyone seeing your script.
              </div>
            </div>
          </div>
        )}

        {/* View 4: Recap / Home view */}
        {(activeNav === 'home' || activeNav === 'recap') && (
          <div className="studio-card p-8 max-w-3xl space-y-6">
            <h2 className="text-xl font-bold text-[#19191d]">Teleprompter Sessions & Recaps</h2>
            <p className="text-sm text-[#646360]">
              Select a script from your library or jump straight to the Writer studio to prepare a new presentation.
            </p>
            <div className="grid grid-cols-2 gap-4">
              {SAMPLE_SCRIPTS.map((s, idx) => (
                <div
                  key={idx}
                  onClick={() => {
                    loadSample(idx);
                    setActiveNav('writer');
                  }}
                  className="p-4 rounded-xl border border-[#e8e6df] hover:border-blue-400 cursor-pointer transition-all hover:shadow-xs bg-white"
                >
                  <div className="font-bold text-sm text-[#19191d]">{s.title}</div>
                  <div className="text-xs text-[#646360] mt-1 line-clamp-2">{s.description}</div>
                  <div className="text-xs font-semibold text-blue-600 mt-3 flex items-center space-x-1">
                    <span>Open in Writer</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </div>
              ))}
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
              className="text-xs text-white bg-black/70 hover:bg-black px-4 py-2 rounded-full border border-white/20 shadow-lg font-medium transition-colors"
            >
              Close Preview (Esc)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
