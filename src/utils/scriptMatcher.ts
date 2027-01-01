/**
 * Script Matcher for tinyASR
 *
 * Aligns tinyASR's streaming word events (`commit` and `partial`) directly
 * against the teleprompter script so the highlight follows the exact word
 * being spoken — with no reading-lead offset or legacy ASR workarounds.
 */

export interface TinyAsrWord {
  text: string;
  start?: number;
  end?: number;
  join?: boolean;
}

export interface MatchResult {
  newWordIndex: number;
  matchedText: string;
  status: 'matched' | 'holding' | 'skipped';
}

interface NormalizedScriptWord {
  raw: string;
  clean: string;
  index: number;
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'it', 'in', 'on', 'at', 'to', 'of', 'and', 'or',
  'we', 'i', 'my', 'so', 'as', 'by', 'for', 'with', 'this', 'that', 'be',
  'are', 'was', 'were', 'our', 'you', 'your', 'he', 'she', 'they', 'us',
  'do', 'not', 'but', 'if', 'from', 'have', 'has', 'had',
]);

function normalizeToken(text: string): string {
  return text
    .toLowerCase()
    .replace(/<\/?u>/gi, '')
    .replace(/[’‘']/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function tokenizeWords(words: TinyAsrWord[]): string[] {
  const tokens: string[] = [];
  for (const w of words) {
    if (!w || !w.text) continue;
    const parts = w.text.split(/[\s—–-]+/);
    for (const p of parts) {
      const clean = normalizeToken(p);
      if (clean) tokens.push(clean);
    }
  }
  return tokens;
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;

  let i = 0;
  let j = 0;
  let edits = 0;

  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    edits++;
    if (edits > 1) return false;
    if (a.length > b.length) {
      i++;
    } else if (b.length > a.length) {
      j++;
    } else {
      i++;
      j++;
    }
  }

  return edits + (a.length - i) + (b.length - j) <= 1;
}

function wordsMatch(spoken: string, target: string): boolean {
  if (!spoken || !target) return false;
  if (spoken === target) return true;
  if (spoken.length >= 5 && target.length >= 5) {
    return editDistanceAtMostOne(spoken, target);
  }
  return false;
}

export class ScriptMatcher {
  private scriptWords: NormalizedScriptWord[] = [];
  // Cursor anchored by final `commit` events from tinyASR.
  private committedCursor = 0;

  constructor(scriptText: string = '') {
    this.setScript(scriptText);
  }

  public setScript(scriptText: string) {
    const rawWords = scriptText.trim() ? scriptText.trim().split(/\s+/).filter(Boolean) : [];
    this.scriptWords = rawWords.map((raw, index) => ({
      raw,
      clean: normalizeToken(raw),
      index,
    }));
    this.reset(0);
  }

  public reset(startIndex = 0) {
    this.committedCursor = Math.max(0, Math.min(Math.max(0, this.scriptWords.length - 1), startIndex));
  }

  public get totalWords(): number {
    return this.scriptWords.length;
  }

  /**
   * Advance the anchored cursor using final committed words from tinyASR.
   */
  public applyCommit(words: TinyAsrWord[]): MatchResult {
    const tokens = tokenizeWords(words);
    if (tokens.length === 0 || this.scriptWords.length === 0) {
      return { newWordIndex: this.committedCursor, matchedText: '', status: 'holding' };
    }

    const res = this.alignSequence(tokens, this.committedCursor, true);
    if (res.status !== 'holding') {
      this.committedCursor = res.newWordIndex;
    }
    return res;
  }

  /**
   * Preview the active word using tinyASR's in-flight partial words (`open` + `tail`)
   * without permanently locking the cursor until words are committed.
   */
  public applyPartial(openWords: TinyAsrWord[], tailWords: TinyAsrWord[]): MatchResult {
    const tokens = tokenizeWords([...openWords, ...tailWords]);
    if (tokens.length === 0 || this.scriptWords.length === 0) {
      return { newWordIndex: this.committedCursor, matchedText: '', status: 'holding' };
    }

    return this.alignSequence(tokens, this.committedCursor, false);
  }

  private alignSequence(spokenTokens: string[], fromCursor: number, isCommit: boolean): MatchResult {
    const maxIdx = this.scriptWords.length - 1;
    // Allow slight backward overlap in case tinyASR re-emits words near the boundary.
    const startSearch = Math.max(0, fromCursor - 2);
    const maxForward = isCommit ? Math.max(24, spokenTokens.length + 12) : Math.max(16, spokenTokens.length + 8);
    const endSearch = Math.min(maxIdx, fromCursor + maxForward);

    let cursor = fromCursor;
    let bestIdx = -1;
    let matchedCount = 0;

    // 1. Greedy sequential walk forward from `cursor` (with a small gap allowance for missed/inserted words).
    for (let t = 0; t < spokenTokens.length; t++) {
      const spoken = spokenTokens[t];
      const lookahead = matchedCount === 0 ? Math.min(endSearch, cursor + 4) : Math.min(endSearch, cursor + 4);
      const searchFrom = matchedCount === 0 ? Math.max(startSearch, cursor) : cursor;

      let found = -1;
      for (let s = searchFrom; s <= lookahead; s++) {
        if (wordsMatch(spoken, this.scriptWords[s].clean)) {
          found = s;
          break;
        }
        // Match split compound/brand tokens (e.g. "tiny" + "ASR" -> "tinyASR")
        if (t + 1 < spokenTokens.length && spoken + spokenTokens[t + 1] === this.scriptWords[s].clean) {
          found = s;
          t++;
          break;
        }
      }

      if (found !== -1) {
        bestIdx = found;
        cursor = found + 1;
        matchedCount++;
      }
    }

    // 2. If sequential walk found nothing (e.g., speaker skipped a phrase), look for a 2+ word anchor ahead.
    if (matchedCount === 0 && spokenTokens.length >= 2) {
      for (let s = Math.max(startSearch, fromCursor + 1); s <= endSearch - 1; s++) {
        let localMatches = 0;
        let lastMatchIdx = -1;
        for (let t = 0; t < Math.min(spokenTokens.length, 4); t++) {
          const probe = s + t;
          if (probe > endSearch) break;
          if (wordsMatch(spokenTokens[t], this.scriptWords[probe].clean)) {
            localMatches++;
            lastMatchIdx = probe;
          }
        }
        if (localMatches >= 2) {
          bestIdx = lastMatchIdx;
          matchedCount = localMatches;
          break;
        }
      }
    }

    if (bestIdx === -1 || matchedCount === 0) {
      return { newWordIndex: fromCursor, matchedText: '', status: 'holding' };
    }

    const delta = bestIdx - fromCursor;
    const isSingleStopWord = matchedCount === 1 && STOP_WORDS.has(this.scriptWords[bestIdx].clean);

    // Require stronger confirmation before jumping far ahead, and avoid jumping on a lone stop word.
    if (delta > 3 && matchedCount < 2) {
      return { newWordIndex: fromCursor, matchedText: '', status: 'holding' };
    }
    if (delta > 1 && isSingleStopWord) {
      return { newWordIndex: fromCursor, matchedText: '', status: 'holding' };
    }

    return {
      newWordIndex: Math.min(maxIdx, Math.max(fromCursor, bestIdx)),
      matchedText: this.scriptWords[bestIdx]?.raw || '',
      status: delta > 3 ? 'skipped' : 'matched',
    };
  }
}
