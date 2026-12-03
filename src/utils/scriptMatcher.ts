/**
 * Script Matcher Module
 * Synchronizes recognized speech text with the teleprompter script.
 * Features:
 * - Intelligent normalization: handles contractions ("we're" -> "were" / "we are"),
 *   numbers ("14%" -> "fourteen percent", "3.1" -> "three point one"), currency, and punctuation.
 * - Robust fuzzy matching: tolerant to stem variations ("accelerate" / "accelerated"),
 *   minor Whisper acoustic typos, and background filler words.
 * - Bounded forward lookahead [current - 2, current + 14]: physically prevents false jumping
 *   to the end of the script from background room noise.
 * - Returns the furthest confirmed spoken word index so the UI can offset reading lead ahead.
 */

export interface ScriptWord {
  raw: string;
  clean: string;
  index: number;
}

export interface MatchResult {
  newWordIndex: number;
  matchedText: string;
  confidence: number;
  status: 'matched' | 'holding' | 'skipped';
}

function normalize(str: string): string {
  return str
    .toLowerCase()
    .replace(/<\/?u>/gi, ' ') // Strip editor underline tags
    .replace(/['’]/g, '') // Strip apostrophes: we're -> were, don't -> dont
    .replace(/%/g, ' percent ')
    .replace(/\$/g, ' dollar ')
    .replace(/&/g, ' and ')
    .replace(/@/g, ' at ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const d: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
    }
  }
  return d[m][n];
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'it', 'in', 'on', 'at', 'to', 'of', 'and', 'or',
  'we', 'i', 'my', 'so', 'as', 'by', 'for', 'with', 'what', 'who', 'this',
  'that', 'be', 'are', 'was', 'were', 'our', 'you', 'your', 'he', 'she', 'they', 'us',
]);

function isSignificant(w: string): boolean {
  return w.length >= 3 && !STOP_WORDS.has(w);
}

const ONES_WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen',
];
const TENS_WORDS = [
  '', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
];

const SPECIAL_NUMBER_WORDS: Record<string, string> = {
  '100': 'hundred',
  '1000': 'thousand',
  'q1': 'q one',
  'q2': 'q two',
  'q3': 'q three',
  'q4': 'q four',
  '1st': 'first',
  '2nd': 'second',
  '3rd': 'third',
  '4th': 'fourth',
  '5th': 'fifth',
};

function numberToSpokenWords(token: string): string | undefined {
  if (SPECIAL_NUMBER_WORDS[token]) return SPECIAL_NUMBER_WORDS[token];
  if (/^\d{1,2}$/.test(token)) {
    const n = parseInt(token, 10);
    if (n < 20) return ONES_WORDS[n];
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    return ones === 0 ? TENS_WORDS[tens] : `${TENS_WORDS[tens]} ${ONES_WORDS[ones]}`;
  }
  return undefined;
}

const COMMON_SYNONYMS: Record<string, string[]> = {
  'okay': ['ok'],
  'ok': ['okay'],
  'percent': ['pct'],
  'were': ['we are'],
  'dont': ['do not'],
  'cant': ['cannot', 'can not'],
  'im': ['i am'],
  'youre': ['you are'],
  'theyre': ['they are'],
  'thats': ['that is'],
};

function wordsMatch(w1: string, w2: string): boolean {
  if (!w1 || !w2) return false;
  if (w1 === w2) return true;

  // Number comparison (e.g. '14' and 'fourteen', '42' and 'forty two')
  const num1 = numberToSpokenWords(w1);
  if (num1 && (num1 === w2 || num1.includes(w2))) return true;
  const num2 = numberToSpokenWords(w2);
  if (num2 && (num2 === w1 || num2.includes(w1))) return true;

  // Synonyms & Contractions
  if (COMMON_SYNONYMS[w1]?.includes(w2) || COMMON_SYNONYMS[w2]?.includes(w1)) return true;

  const minLen = Math.min(w1.length, w2.length);
  const maxLen = Math.max(w1.length, w2.length);

  if (minLen >= 4) {
    // Stemming prefix match (e.g. indicator / indicators, accelerate / accelerated, reach / reached)
    if (w1.startsWith(w2) || w2.startsWith(w1)) {
      if (maxLen - minLen <= 3) return true;
    }

    // Levenshtein fuzzy distance for transcription noise
    const dist = levenshtein(w1, w2);
    if (minLen <= 5 && dist <= 1) return true;
    if (minLen > 5 && dist <= 2) return true;
  }

  return false;
}

export class ScriptMatcher {
  private scriptWords: ScriptWord[] = [];
  private rawScript: string = '';

  constructor(scriptText: string = '') {
    this.setScript(scriptText);
  }

  public setScript(scriptText: string) {
    this.rawScript = scriptText;
    const rawWords = scriptText.trim() ? scriptText.trim().split(/\s+/) : [];
    this.scriptWords = rawWords.map((raw, index) => ({
      raw,
      clean: normalize(raw),
      index,
    }));
  }

  public get totalWords(): number {
    return this.scriptWords.length;
  }

  public getRawWords(): string[] {
    return this.scriptWords.map((w) => w.raw);
  }

  /**
   * Get upcoming text from script to feed as a contextual prompt to Whisper.
   * Feeds context window of surrounding words (~12 words) to condition Whisper's decoder.
   */
  public getPromptContext(currentWordIndex: number, count: number = 12): string {
    const start = Math.max(0, currentWordIndex - 2);
    const end = Math.min(this.scriptWords.length, currentWordIndex + count);
    return this.scriptWords.slice(start, end).map((w) => w.raw).join(' ');
  }

  /**
   * Match a speech recognition transcript against the script starting from currentIndex.
   * Strictly bounded lookahead [currentIndex - 2, currentIndex + 14] prevents false jumps.
   */
  public match(transcript: string, currentWordIndex: number): MatchResult {
    if (!transcript || !transcript.trim() || this.scriptWords.length === 0) {
      return {
        newWordIndex: currentWordIndex,
        matchedText: '',
        confidence: 0,
        status: 'holding',
      };
    }

    const cleanTranscript = normalize(transcript);
    const spokenTokens = cleanTranscript.split(' ').filter(Boolean);
    if (spokenTokens.length === 0) {
      return {
        newWordIndex: currentWordIndex,
        matchedText: '',
        confidence: 0,
        status: 'holding',
      };
    }

    // Bounded search window [currentWordIndex - 2, currentWordIndex + 14]
    // Prevents jumping to distant parts of the script on false noise
    const searchStart = Math.max(0, currentWordIndex - 2);
    const searchEnd = Math.min(this.scriptWords.length, currentWordIndex + 14);

    const matches: { tokenIdx: number; scriptIdx: number; word: ScriptWord; token: string }[] = [];
    for (let t = 0; t < spokenTokens.length; t++) {
      const token = spokenTokens[t];
      for (let s = searchStart; s < searchEnd; s++) {
        const scriptClean = this.scriptWords[s].clean;
        // Check if token matches the clean word or sub-tokens
        if (wordsMatch(token, scriptClean)) {
          matches.push({ tokenIdx: t, scriptIdx: s, word: this.scriptWords[s], token });
        } else if (scriptClean.includes(' ')) {
          // Compound clean tokens like "sixty eight" or "three point one"
          const parts = scriptClean.split(' ');
          if (parts.some((p) => wordsMatch(token, p))) {
            matches.push({ tokenIdx: t, scriptIdx: s, word: this.scriptWords[s], token });
          }
        }
      }
    }

    // Filter forward matches (scriptIdx >= currentWordIndex)
    const forwardMatches = matches.filter((m) => m.scriptIdx >= currentWordIndex);

    if (forwardMatches.length > 0) {
      // 1. Immediate Reading Zone [currentWordIndex, currentWordIndex + 7]
      const immediateMatches = forwardMatches.filter((m) => m.scriptIdx <= currentWordIndex + 7);
      if (immediateMatches.length > 0) {
        let maxIdx = currentWordIndex;
        let sigCount = 0;
        let inOrder = 0;
        let lastIdx = -1;

        for (const m of immediateMatches) {
          if (m.scriptIdx >= lastIdx) {
            inOrder++;
            lastIdx = m.scriptIdx;
            maxIdx = Math.max(maxIdx, m.scriptIdx);
            if (isSignificant(m.token)) {
              sigCount++;
            }
          }
        }

        // Advance if at least 1 significant word matched or 2 in-order words matched
        if (sigCount >= 1 || inOrder >= 2) {
          return {
            newWordIndex: Math.min(this.scriptWords.length - 1, maxIdx),
            matchedText: this.scriptWords[maxIdx]?.raw || '',
            confidence: 0.92,
            status: 'matched',
          };
        }
      }

      // 2. Short Skip Zone [currentWordIndex + 8, currentWordIndex + 14]
      // Requires at least 2 distinct significant words in forward order to confirm intentional skipping
      const skipMatches = forwardMatches.filter((m) => m.scriptIdx > currentWordIndex + 7);
      if (skipMatches.length >= 2) {
        let maxIdx = currentWordIndex;
        let sigCount = 0;
        let inOrder = 0;
        let lastIdx = -1;

        for (const m of skipMatches) {
          if (m.scriptIdx > lastIdx) {
            inOrder++;
            lastIdx = m.scriptIdx;
            maxIdx = Math.max(maxIdx, m.scriptIdx);
            if (isSignificant(m.token)) {
              sigCount++;
            }
          }
        }

        if (sigCount >= 2 && inOrder >= 2) {
          return {
            newWordIndex: Math.min(this.scriptWords.length - 1, maxIdx),
            matchedText: this.scriptWords[maxIdx]?.raw || '',
            confidence: 0.85,
            status: 'skipped',
          };
        }
      }
    }

    // Off-script, noise, or unconfirmed speech -> HOLD POSITION
    return {
      newWordIndex: currentWordIndex,
      matchedText: '',
      confidence: 0,
      status: 'holding',
    };
  }
}
