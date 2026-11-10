import { PrompterSettings } from '../types';

export const DEFAULT_SETTINGS: PrompterSettings = {
  speed: 135, // WPM
  fontSize: 19, // px
  lineHeight: 1.5,
  letterSpacing: 0,
  opacity: 92, // %
  width: 540, // px
  topOffset: 12, // px
  displayId: -1, // default primary
  captureExclusion: true, // WDA_EXCLUDEFROMCAPTURE
  highlightActiveLine: true,
  showTimeRemaining: true,
  notchGlow: true,
};

export const SAMPLE_SCRIPTS = [
  {
    title: 'Product Launch Keynote',
    description: 'Crisp introduction for a new product announcement or feature demo.',
    text: `Good morning everyone, and thank you so much for joining us today.

Today, we're unveiling something we've been crafting for months. A tool that completely changes how you communicate on camera.

Notice how natural my eye contact feels right now?
That's because the words are positioned directly below the lens, in a compact, floating Dynamic Island.

No bulky teleprompter glass. No awkward shifting eyes. Just direct, authentic connection with your audience.

Best of all, this teleprompter is completely invisible to screen recordings, Zoom calls, and presentations thanks to native Windows capture exclusion.

Let's dive into the core features and see how it works in real-time.`,
  },
  {
    title: 'Short Video Hook & Intro',
    description: 'Punchy 30-second script for YouTube, LinkedIn, or social media.',
    text: `Stop losing eye contact when recording your videos.

Most creators either memorize their script and stumble, or look down at their notes and lose the audience.

Here is the secret: keep your script within three degrees of your camera lens.

When your script scrolls inside a tiny top notch, you look directly into the viewer's eyes.

You sound confident. You look prepared. And your audience stays hooked from the first second to the last.`,
  },
  {
    title: 'Executive Briefing & Update',
    description: 'Professional quarterly update or team briefing template.',
    text: `Welcome team to our quarterly review.

I want to start by congratulating everyone on delivering an outstanding set of results this past quarter.

Our revenue grew by twenty-four percent, while customer satisfaction reached an all-time high of ninety-six percent.

Over the next thirty minutes, we will review our three major strategic pillars for the upcoming half of the year.

First, accelerating our core platform reliability. Second, expanding our enterprise integrations. And third, investing heavily in user-centric innovation.

Thank you again for your dedication and focus. Now let's jump into the details.`,
  },
];
