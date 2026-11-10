export interface ParsedLine {
  id: number;
  text: string;
  wordCount: number;
  durationSeconds: number;
  startTime: number;
  endTime: number;
}

export function parseScriptToLines(scriptText: string, wpm: number): ParsedLine[] {
  if (!scriptText || !scriptText.trim()) {
    return [
      {
        id: 0,
        text: 'Type or paste your script in the editor to begin...',
        wordCount: 9,
        durationSeconds: 3.5,
        startTime: 0,
        endTime: 3.5,
      },
    ];
  }

  // Split text by newlines and punctuation while preserving reasonable sentence/clause chunks
  const rawParagraphs = scriptText.split(/\r?\n+/);
  const formattedLines: string[] = [];

  for (const para of rawParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    // If paragraph is long, split into natural speech segments (roughly 6-10 words per line)
    const words = trimmed.split(/\s+/);
    if (words.length <= 11) {
      formattedLines.push(trimmed);
    } else {
      let currentChunk: string[] = [];
      for (const word of words) {
        currentChunk.push(word);
        // Break after punctuation or when reaching 7-10 words
        const hasPunctuation = /[.,!?;:]$/.test(word);
        if ((hasPunctuation && currentChunk.length >= 5) || currentChunk.length >= 9) {
          formattedLines.push(currentChunk.join(' '));
          currentChunk = [];
        }
      }
      if (currentChunk.length > 0) {
        formattedLines.push(currentChunk.join(' '));
      }
    }
  }

  // Calculate timing for each line based on WPM
  // wpm = words per minute -> words per second = wpm / 60
  const wordsPerSecond = Math.max(wpm, 60) / 60;
  let runningTime = 0;

  return formattedLines.map((text, idx) => {
    const wordCount = Math.max(text.trim().split(/\s+/).length, 1);
    // Add extra pause for punctuation at end of line
    const pauseBonus = /[.!?]$/.test(text.trim()) ? 0.35 : /[,;:]$/.test(text.trim()) ? 0.2 : 0.05;
    const durationSeconds = Math.max(wordCount / wordsPerSecond + pauseBonus, 1.2);

    const startTime = runningTime;
    runningTime += durationSeconds;
    const endTime = runningTime;

    return {
      id: idx,
      text,
      wordCount,
      durationSeconds,
      startTime,
      endTime,
    };
  });
}

export function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
