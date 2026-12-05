/**
 * Streaming Script Alignment Engine
 * Synchronizes real-time streaming speech tokens with the teleprompter script.
 *
 * Design:
 * - Rich spoken-form expansion: contractions ("we're" -> "we are" / "were"),
 *   numbers ("14%" -> "fourteen percent", "2026" -> "twenty twenty six"), currencies, ordinals.
 * - Phonetic consonant-skeleton + Levenshtein fuzzy matching for homophones,
 *   proper nouns, and minor ASR acoustic variations.
 * - Semi-Global Monotonic Dynamic Programming (Needleman-Wunsch variant) over
 *   the trailing utterance window against a bounded script window around the
 *   true spoken word cursor (decoupled from visual eye-lead offset).
 * - Instant partial-word prefix matching at the active frontier for sub-150ms feel.
 * - Strict anti-jump guard for skip-ahead and hysteresis for backward re-sync.
 */

export interface ScriptWord {
  raw: string;
  clean: string;
  spokenAlts: string[][];
  index: number;
}

export interface MatchOptions {
  utteranceId?: number;
  autoSkipAhead?: boolean;
  isEndpoint?: boolean;
}

export interface MatchResult {
  newWordIndex: number;
  matchedText: string;
  confidence: number;
  status: 'matched' | 'holding' | 'skipped';
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'it', 'in', 'on', 'at', 'to', 'of', 'and', 'or',
  'we', 'i', 'my', 'so', 'as', 'by', 'for', 'with', 'what', 'who', 'this',
  'that', 'be', 'are', 'was', 'were', 'our', 'you', 'your', 'he', 'she',
  'they', 'us', 'do', 'not', 'but', 'if', 'from', 'have', 'has', 'had',
]);

function isSignificant(w: string): boolean {
  return w.length >= 3 && !STOP_WORDS.has(w);
}

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen',
];

const TENS = [
  '', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
];

const ORDINALS: Record<string, string> = {
  '1st': 'first',
  '2nd': 'second',
  '3rd': 'third',
  '4th': 'fourth',
  '5th': 'fifth',
  '6th': 'sixth',
  '7th': 'seventh',
  '8th': 'eighth',
  '9th': 'ninth',
  '10th': 'tenth',
  '11th': 'eleventh',
  '12th': 'twelfth',
};

const CONTRACTIONS: Record<string, string[][]> = {
  "we're": [['we', 'are'], ['were']],
  "i'm": [['i', 'am'], ['im']],
  "you're": [['you', 'are'], ['youre']],
  "they're": [['they', 'are'], ['theyre']],
  "it's": [['it', 'is'], ['its']],
  "that's": [['that', 'is'], ['thats']],
  "what's": [['what', 'is'], ['whats']],
  "there's": [['there', 'is'], ['theres']],
  "here's": [['here', 'is'], ['heres']],
  "don't": [['do', 'not'], ['dont']],
  "can't": [['cannot'], ['can', 'not'], ['cant']],
  "won't": [['will', 'not'], ['wont']],
  "didn't": [['did', 'not'], ['didnt']],
  "doesn't": [['does', 'not'], ['doesnt']],
  "isn't": [['is', 'not'], ['isnt']],
  "aren't": [['are', 'not'], ['arent']],
  "wasn't": [['was', 'not'], ['wasnt']],
  "weren't": [['were', 'not'], ['werent']],
  "haven't": [['have', 'not'], ['havent']],
  "hasn't": [['has', 'not'], ['hasnt']],
  "couldn't": [['could', 'not'], ['couldnt']],
  "wouldn't": [['would', 'not'], ['wouldnt']],
  "shouldn't": [['should', 'not'], ['shouldnt']],
  "i've": [['i', 'have'], ['ive']],
  "we've": [['we', 'have'], ['weve']],
  "you've": [['you', 'have'], ['youve']],
  "they've": [['they', 'have'], ['theyve']],
  "i'll": [['i', 'will'], ['ill']],
  "we'll": [['we', 'will'], ['well']],
  "you'll": [['you', 'will'], ['youll']],
  "they'll": [['they', 'will'], ['theyll']],
  "it'll": [['it', 'will'], ['itll']],
  "let's": [['let', 'us'], ['lets']],
};

const WORD_SYNONYMS: Record<string, string[]> = {
  okay: ['ok'],
  ok: ['okay'],
  percent: ['pct'],
  versus: ['vs'],
  vs: ['versus'],
  doctor: ['dr'],
  mister: ['mr'],
  plus: ['and'],
};

function intToWords(n: number): string[] {
  if (!Number.isFinite(n) || n < 0 || n > 9999) return [String(n)];
  if (n < 20) return [ONES[n]];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const o = n % 10;
    return o === 0 ? [TENS[t]] : [TENS[t], ONES[o]];
  }
  if (n < 1000) {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    return rem === 0 ? [ONES[h], 'hundred'] : [ONES[h], 'hundred', ...intToWords(rem)];
  }
  // 1000..9999 (e.g. 2026 -> "twenty twenty six" or "two thousand twenty six")
  const th = Math.floor(n / 1000);
  const rem = n % 1000;
  return rem === 0 ? [ONES[th], 'thousand'] : [ONES[th], 'thousand', ...intToWords(rem)];
}

function normalizeBasic(str: string): string {
  return str
    .toLowerCase()
    .replace(/<\/?u>/gi, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/%/g, ' percent ')
    .replace(/&/g, ' and ')
    .replace(/@/g, ' at ')
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9'\s.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function expandRawWordToAlts(raw: string): string[][] {
  const lower = raw
    .toLowerCase()
    .replace(/<\/?u>/gi, '')
    .replace(/[’‘]/g, "'")
    .replace(/^[^a-z0-9$%]+|[^a-z0-9$%]+$/g, '');

  if (!lower) return [['']];

  // Contractions (check before stripping apostrophe)
  if (CONTRACTIONS[lower]) {
    return CONTRACTIONS[lower];
  }

  // Ordinals
  if (ORDINALS[lower]) {
    return [[ORDINALS[lower]], [lower]];
  }

  // Currency like $42 or $2.5M
  const isDollar = lower.startsWith('$');
  const isPercent = lower.endsWith('%');
  const core = lower.replace(/^\$/, '').replace(/%$/, '');

  if (/^\d+(\.\d+)?[kmb]?$/.test(core)) {
    const suffix = core.endsWith('k')
      ? 'thousand'
      : core.endsWith('m')
        ? 'million'
        : core.endsWith('b')
          ? 'billion'
          : '';
    const numStr = suffix ? core.slice(0, -1) : core;
    const alts: string[][] = [];

    if (numStr.includes('.')) {
      const [intPart, fracPart] = numStr.split('.');
      const tokens = [
        ...intToWords(parseInt(intPart, 10)),
        'point',
        ...fracPart.split('').map((d) => ONES[parseInt(d, 10)] || d),
      ];
      if (suffix) tokens.push(suffix);
      if (isDollar) tokens.push('dollars');
      if (isPercent) tokens.push('percent');
      alts.push(tokens);
    } else {
      const n = parseInt(numStr, 10);
      const baseTokens = intToWords(n);
      if (suffix) baseTokens.push(suffix);
      if (isDollar) baseTokens.push('dollars');
      if (isPercent) baseTokens.push('percent');
      alts.push(baseTokens);

      // Year pronunciation (e.g. 2026 -> "twenty twenty six")
      if (!suffix && !isDollar && !isPercent && n >= 1900 && n <= 2099) {
        const hi = Math.floor(n / 100);
        const lo = n % 100;
        const yearTokens = lo === 0
          ? [...intToWords(hi), 'hundred']
          : lo < 10
            ? [...intToWords(hi), 'oh', ONES[lo]]
            : [...intToWords(hi), ...intToWords(lo)];
        alts.push(yearTokens);
      }
    }
    alts.push([core]);
    return alts;
  }

  // Hyphenated or compound words (e.g. "real-time", "ai-powered")
  const cleaned = normalizeBasic(lower.replace(/'/g, '')).replace(/[.-]/g, ' ').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length > 0) {
    const alts = [parts];
    if (parts.length > 1) {
      alts.push([parts.join('')]);
    }
    return alts;
  }

  return [['']];
}

/**
 * Lightweight phonetic consonant skeleton for fast homophone/typo matching.
 * e.g. "nvidia" -> "nvd", "knight" -> "nt", "cache" -> "ks", "flow" -> "fl"
 */
function phoneticSkeleton(word: string): string {
  if (word.length <= 2) return word;
  let s = word
    .toLowerCase()
    .replace(/^kn/, 'n')
    .replace(/^gn/, 'n')
    .replace(/^wr/, 'r')
    .replace(/^wh/, 'w')
    .replace(/^ph/, 'f')
    .replace(/ph/g, 'f')
    .replace(/ght/g, 't')
    .replace(/ck/g, 'k')
    .replace(/sh|ch|tch/g, 'x')
    .replace(/qu/g, 'kw')
    .replace(/c([eiy])/g, 's$1')
    .replace(/c/g, 'k')
    .replace(/z/g, 's');

  const first = s[0];
  const rest = s.slice(1).replace(/[aeiouyhw]/g, '');
  const collapsed = (first + rest).replace(/(.)\1+/g, '$1');
  return collapsed;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 3) return Math.abs(m - n);

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

function tokenSimilarity(spoken: string, target: string, allowPartialPrefix: boolean): number {
  if (!spoken || !target) return -1.5;
  if (spoken === target) return isSignificant(target) ? 3.4 : 3.0;

  if (WORD_SYNONYMS[spoken]?.includes(target) || WORD_SYNONYMS[target]?.includes(spoken)) {
    return 3.0;
  }

  // Partial prefix match at the live streaming frontier (e.g. "NIGHTFA" -> "nightfall")
  if (allowPartialPrefix && spoken.length >= 3 && target.startsWith(spoken)) {
    return 1.8;
  }

  const minLen = Math.min(spoken.length, target.length);
  const maxLen = Math.max(spoken.length, target.length);

  if (minLen >= 4) {
    // Prefix stem match (accelerate / accelerated, indicator / indicators)
    if ((spoken.startsWith(target) || target.startsWith(spoken)) && maxLen - minLen <= 3) {
      return 2.4;
    }

    const dist = levenshtein(spoken, target);
    if (dist === 1) return 2.3;
    if (minLen >= 6 && dist <= 2) return 1.6;
  }

  // Phonetic skeleton match (homophones / proper-noun ASR guesses)
  if (minLen >= 3) {
    const sk1 = phoneticSkeleton(spoken);
    const sk2 = phoneticSkeleton(target);
    if (sk1.length >= 2 && sk1 === sk2 && Math.abs(spoken.length - target.length) <= 3) {
      return 2.1;
    }
  }

  return -1.5;
}

interface FlatScriptToken {
  token: string;
  alts: string[];
  scriptIdx: number;
  significant: boolean;
}

export class ScriptMatcher {
  private scriptWords: ScriptWord[] = [];
  private lastUtteranceId: number = -1;
  private matchedUpToTokenCount: number = 0;

  constructor(scriptText: string = '') {
    this.setScript(scriptText);
  }

  public setScript(scriptText: string) {
    const rawWords = scriptText.trim() ? scriptText.trim().split(/\s+/).filter(Boolean) : [];
    this.scriptWords = rawWords.map((raw, index) => ({
      raw,
      clean: normalizeBasic(raw.replace(/'/g, '')),
      spokenAlts: expandRawWordToAlts(raw),
      index,
    }));
    this.reset();
  }

  public reset() {
    this.lastUtteranceId = -1;
    this.matchedUpToTokenCount = 0;
  }

  public get totalWords(): number {
    return this.scriptWords.length;
  }

  public getRawWords(): string[] {
    return this.scriptWords.map((w) => w.raw);
  }

  /**
   * Align a live streaming transcript (which grows word-by-word within an utteranceId)
   * against the script starting around currentSpokenIndex.
   */
  public matchStreaming(
    utteranceId: number,
    transcript: string,
    currentSpokenIndex: number,
    options: MatchOptions = {}
  ): MatchResult {
    if (!transcript || !transcript.trim() || this.scriptWords.length === 0) {
      return {
        newWordIndex: currentSpokenIndex,
        matchedText: '',
        confidence: 0,
        status: 'holding',
      };
    }

    const cleanTranscript = normalizeBasic(transcript.replace(/'/g, ''));
    const allSpokenTokens = cleanTranscript.split(' ').filter(Boolean);
    if (allSpokenTokens.length === 0) {
      return {
        newWordIndex: currentSpokenIndex,
        matchedText: '',
        confidence: 0,
        status: 'holding',
      };
    }

    if (utteranceId !== this.lastUtteranceId) {
      this.lastUtteranceId = utteranceId;
      this.matchedUpToTokenCount = 0;
    }

    // Use a trailing context window of the latest up to 10 tokens (or all tokens since last anchor + 3 overlap)
    const contextStart = Math.max(0, Math.min(allSpokenTokens.length - 10, Math.max(0, this.matchedUpToTokenCount - 3)));
    const spokenTokens = allSpokenTokens.slice(contextStart);

    const autoSkipAhead = options.autoSkipAhead !== false;
    const forwardReach = autoSkipAhead ? 16 : 6;
    const winStart = Math.max(0, currentSpokenIndex - 8);
    const winEnd = Math.min(this.scriptWords.length - 1, currentSpokenIndex + forwardReach);

    // Build flattened expected script token sequence for DP alignment
    const flatTokens: FlatScriptToken[] = [];
    for (let s = winStart; s <= winEnd; s++) {
      const sw = this.scriptWords[s];
      const primary = sw.spokenAlts[0] || [''];
      const secondaryFirstTokens = sw.spokenAlts.slice(1).map((a) => a[0]).filter(Boolean);
      for (let p = 0; p < primary.length; p++) {
        const tok = primary[p];
        if (!tok) continue;
        flatTokens.push({
          token: tok,
          alts: p === 0 ? secondaryFirstTokens : [],
          scriptIdx: s,
          significant: isSignificant(tok),
        });
      }
    }

    if (flatTokens.length === 0) {
      return {
        newWordIndex: currentSpokenIndex,
        matchedText: '',
        confidence: 0,
        status: 'holding',
      };
    }

    const m = spokenTokens.length;
    const n = flatTokens.length;

    // Semi-global monotonic DP:
    // Free start gap in script (row 0 = proximity bias so aligning right near currentSpokenIndex wins ties)
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
    const bt: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
    // bt codes: 1 = diag (match/sub), 2 = up (skip spoken token), 3 = left (skip script token)

    for (let j = 0; j <= n; j++) {
      if (j > 0) {
        const idx = flatTokens[j - 1].scriptIdx;
        // Gentle bias to start aligning right at currentSpokenIndex or +1
        if (idx === currentSpokenIndex || idx === currentSpokenIndex + 1) {
          dp[0][j] = 0.45;
        } else if (idx > currentSpokenIndex + 5) {
          dp[0][j] = -0.35;
        }
      }
    }

    for (let i = 1; i <= m; i++) {
      dp[i][0] = dp[i - 1][0] - 0.65;
      bt[i][0] = 2;
    }

    const isLastTokenFinal = !options.isEndpoint;

    for (let i = 1; i <= m; i++) {
      const spoken = spokenTokens[i - 1];
      const isLiveTip = isLastTokenFinal && i === m;

      for (let j = 1; j <= n; j++) {
        const ft = flatTokens[j - 1];
        const allowPrefix = isLiveTip && ft.scriptIdx <= currentSpokenIndex + 5;

        let sim = tokenSimilarity(spoken, ft.token, allowPrefix);
        if (sim < 2.0 && ft.alts.length > 0) {
          for (const alt of ft.alts) {
            const altSim = tokenSimilarity(spoken, alt, allowPrefix);
            if (altSim > sim) sim = altSim;
          }
        }

        const diag = dp[i - 1][j - 1] + sim;
        const skipSpoken = dp[i - 1][j] - 0.6;
        const skipScriptPenalty = ft.significant ? 1.15 : 0.65;
        const skipScript = dp[i][j - 1] - skipScriptPenalty;

        if (diag >= skipSpoken && diag >= skipScript) {
          dp[i][j] = diag;
          bt[i][j] = 1;
        } else if (skipSpoken >= skipScript) {
          dp[i][j] = skipSpoken;
          bt[i][j] = 2;
        } else {
          dp[i][j] = skipScript;
          bt[i][j] = 3;
        }
      }
    }

    // Find best ending column at row m (or row m-1 if trailing token is tiny partial noise)
    let bestRow = m;
    let bestCol = 0;
    let bestScore = -Infinity;

    for (let j = 1; j <= n; j++) {
      if (dp[m][j] > bestScore) {
        bestScore = dp[m][j];
        bestCol = j;
      }
    }
    if (m >= 2 && spokenTokens[m - 1].length <= 2) {
      for (let j = 1; j <= n; j++) {
        if (dp[m - 1][j] > bestScore + 0.4) {
          bestScore = dp[m - 1][j];
          bestCol = j;
          bestRow = m - 1;
        }
      }
    }

    if (bestCol === 0 || bestScore <= 0) {
      return {
        newWordIndex: currentSpokenIndex,
        matchedText: '',
        confidence: 0,
        status: 'holding',
      };
    }

    // Backtrack to count genuine matched words and find the exact last matched script index
    let r = bestRow;
    let c = bestCol;
    let matchedCount = 0;
    let sigMatchedCount = 0;
    let lastMatchedScriptIdx = -1;
    let firstMatchedScriptIdx = -1;

    while (r > 0 && c > 0) {
      const move = bt[r][c];
      if (move === 1) {
        const spoken = spokenTokens[r - 1];
        const ft = flatTokens[c - 1];
        const allowPrefix = isLastTokenFinal && r === m && ft.scriptIdx <= currentSpokenIndex + 5;
        let sim = tokenSimilarity(spoken, ft.token, allowPrefix);
        if (sim < 2.0 && ft.alts.length > 0) {
          for (const alt of ft.alts) {
            sim = Math.max(sim, tokenSimilarity(spoken, alt, allowPrefix));
          }
        }
        if (sim > 0) {
          matchedCount++;
          if (ft.significant) sigMatchedCount++;
          if (lastMatchedScriptIdx === -1) lastMatchedScriptIdx = ft.scriptIdx;
          firstMatchedScriptIdx = ft.scriptIdx;
        }
        r--;
        c--;
      } else if (move === 2) {
        r--;
      } else {
        c--;
      }
    }

    if (lastMatchedScriptIdx === -1 || matchedCount === 0) {
      return {
        newWordIndex: currentSpokenIndex,
        matchedText: '',
        confidence: 0,
        status: 'holding',
      };
    }

    const delta = lastMatchedScriptIdx - currentSpokenIndex;

    // 1. Immediate forward zone [0 .. +5]
    if (delta >= 0 && delta <= 5) {
      const isDirectNext =
        (delta <= 1 && bestScore >= 1.75) ||
        (delta === 2 && sigMatchedCount >= 1 && bestScore >= 2.2);
      const isConfirmed =
        (sigMatchedCount >= 1 && bestScore >= 2.2) ||
        (matchedCount >= 2 && bestScore >= 3.2);

      if (isDirectNext || isConfirmed) {
        this.matchedUpToTokenCount = allSpokenTokens.length;
        return {
          newWordIndex: Math.min(this.scriptWords.length - 1, lastMatchedScriptIdx),
          matchedText: this.scriptWords[lastMatchedScriptIdx]?.raw || '',
          confidence: Math.min(0.99, 0.7 + bestScore * 0.04),
          status: 'matched',
        };
      }
    }

    // 2. Skip-ahead zone [+6 .. +16] (strict multi-word confirmation required)
    if (delta > 5 && autoSkipAhead) {
      if ((matchedCount >= 2 && sigMatchedCount >= 2 && bestScore >= 4.5) ||
          (matchedCount >= 3 && sigMatchedCount >= 1 && bestScore >= 5.2)) {
        this.matchedUpToTokenCount = allSpokenTokens.length;
        return {
          newWordIndex: Math.min(this.scriptWords.length - 1, lastMatchedScriptIdx),
          matchedText: this.scriptWords[lastMatchedScriptIdx]?.raw || '',
          confidence: 0.88,
          status: 'skipped',
        };
      }
    }

    // 3. Backward re-sync [-4 .. -1] (requires >= 3 sequential words to avoid repeat jitter)
    if (delta < 0 && firstMatchedScriptIdx >= winStart) {
      if (matchedCount >= 3 && sigMatchedCount >= 2 && bestScore >= 5.5) {
        this.matchedUpToTokenCount = allSpokenTokens.length;
        return {
          newWordIndex: Math.max(0, lastMatchedScriptIdx),
          matchedText: this.scriptWords[lastMatchedScriptIdx]?.raw || '',
          confidence: 0.85,
          status: 'matched',
        };
      }
    }

    return {
      newWordIndex: currentSpokenIndex,
      matchedText: '',
      confidence: 0,
      status: 'holding',
    };
  }

  /**
   * Backwards-compatible wrapper for stateless single-transcript matching
   */
  public match(transcript: string, currentWordIndex: number): MatchResult {
    return this.matchStreaming(0, transcript, currentWordIndex, { isEndpoint: true });
  }
}
