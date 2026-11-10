import { PrompterSettings } from '../types';

export const DEFAULT_SETTINGS: PrompterSettings = {
  speed: 130, // Words per minute
  fontSize: 22, // px
  lineHeight: 1.45,
  letterSpacing: 0,
  opacity: 96, // percentage
  width: 420, // px - compact sleek dynamic island
  topOffset: 0, // Docked directly to screen top edge
  displayId: -1, // default primary display
  captureExclusion: true, // Windows SetWindowDisplayAffinity WDA_EXCLUDEFROMCAPTURE
  highlightActiveLine: true,
  showTimeRemaining: true,
  notchGlow: false,
  theme: 'light', // Clean luminous frosted glass as in reference design
};

export const SAMPLE_SCRIPTS = [
  {
    title: 'Quick Q2 Update (Reference)',
    description: 'The exact executive briefing excerpt shown in the reference design.',
    text: `Quick Q2 update: revenue is up 14%, activation reached 68%, and churn is down to 3.1%. We're still two points below our annual target, but early indicators for customer retention look promising.

Across all key segments, product adoption accelerated noticeably following our latest release.

Customer acquisition cost decreased by nine percent, while inbound enterprise inquiries increased by thirty-two percent.

Let's walk through the detailed breakdown and next priorities for the coming sprint.`,
  },
  {
    title: 'Product Launch Keynote',
    description: 'Clean introduction for a product announcement or video pitch.',
    text: `Good morning everyone, and thank you so much for joining us today.

Today, we're unveiling something we've been crafting for months. A tool that completely changes how you communicate on camera.

Notice how natural my eye contact feels right now?
That's because the words are positioned directly below the lens, in a clean, floating Dynamic Island.

No bulky teleprompter glass. No awkward shifting eyes. Just direct, authentic connection with your audience.

Best of all, this teleprompter is completely invisible to screen recordings, Zoom calls, and presentations thanks to native Windows capture exclusion.

Let's dive into the core features and see how it works in real-time.`,
  },
  {
    title: 'Short Video Hook & Intro',
    description: 'Punchy 30-second script for YouTube, LinkedIn, or video recording.',
    text: `Stop losing eye contact when recording your videos.

Most creators either memorize their script and stumble, or look down at their notes and lose the audience.

Here is the secret: keep your script within three degrees of your camera lens.

When your script scrolls inside a clean top notch, you look directly into the viewer's eyes.

You sound confident. You look prepared. And your audience stays hooked from the first second to the last.`,
  },
];
