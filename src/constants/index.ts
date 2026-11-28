import { PrompterSettings, ScriptItem } from '../types';

export const DEFAULT_SETTINGS: PrompterSettings = {
  speed: 185, // Words per minute (matches reference 185 WPM)
  fontSize: 19, // px - crisp readable Plus Jakarta Sans typography
  fontFamily: 'plus-jakarta', // Clean Plus Jakarta Sans teleprompter font
  fontWeight: 600, // Confident semibold base weight; spoken words gain subtle extra weight
  textAlign: 'left', // Left, center, or right teleprompter alignment
  lineHeight: 1.45, // clean readable spacing
  letterSpacing: 0,
  opacity: 96, // percentage
  width: 560, // px - sleek wide Dynamic Island notch proportions (non-square)
  height: 152, // px - sleek notch height
  topOffset: 0, // Docked directly to screen top edge
  displayId: -1, // default primary display
  captureExclusion: true, // Windows SetWindowDisplayAffinity WDA_EXCLUDEFROMCAPTURE
  highlightActiveLine: true,
  showTimeRemaining: true,
  notchGlow: false,
  theme: 'light', // Clean luminous frosted glass as in reference design
  playbackMode: 'voice', // 'manual' | 'voice' - default to Voice Follow as shown in reference
  audioDeviceId: '', // default system mic
  micEnabled: true, // Default mic to ON in voice mode (cuts off completely when toggled off)
  voiceSensitivity: 70, // 70% in reference
  updateSpeed: 300, // 300 ms in reference
  autoSkipAhead: true, // toggle on in reference
  pauseOnSilence: true, // toggle on in reference
  leadWords: 3, // 3 words ahead to offset latency and guide the reader's eyes naturally
  whisperModel: 'tiny', // ultra-fast ~180ms real-time offline model
};

export const SAMPLE_SCRIPTS: ScriptItem[] = [
  {
    id: 'greenchain-demo',
    title: 'GreenChain Demo',
    description: 'Presentation script for GreenChain platform demo.',
    text: `Good afternoon, everyone. I'm Ayaz, and this is GreenChain.

GreenChain is a decentralized infrastructure that connects regenerative agriculture with global corporate liquidity.

The idea behind GreenChain is simple: people who contribute towards environmental sustainability, particularly through tree plantation and reforestation, should be able to generate financial value from their efforts.

We achieve this by leveraging blockchain technology to tokenize carbon credits, making them transparent, traceable, and tradable.

Now, let me walk you through how the platform actually works.`,
    wpm: 185,
  },
  {
    id: 'product-launch',
    title: 'Product Launch',
    description: 'Keynote script for product announcement and pitch.',
    text: `Good morning everyone, and thank you so much for joining us today.

Today, we're unveiling something we've been crafting for months. A tool that completely changes how you communicate on camera.

Notice how natural my eye contact feels right now?
That's because the words are positioned directly below the lens, in a clean, floating Dynamic Island.

No bulky teleprompter glass. No awkward shifting eyes. Just direct, authentic connection with your audience.

Best of all, this teleprompter is completely invisible to screen recordings, Zoom calls, and presentations thanks to native Windows capture exclusion.

Let's dive into the core features and see how it works in real-time.`,
    wpm: 180,
  },
  {
    id: 'q2-update',
    title: 'Q2 Update',
    description: 'Executive briefing excerpt for quarterly earnings.',
    text: `Quick Q2 update: revenue is up 14%, activation reached 68%, and churn is down to 3.1%. We're still two points below our annual target, but early indicators for customer retention look promising.

Across all key segments, product adoption accelerated noticeably following our latest release.

Customer acquisition cost decreased by nine percent, while inbound enterprise inquiries increased by thirty-two percent.

Let's walk through the detailed breakdown and next priorities for the coming sprint.`,
    wpm: 175,
  },
];
