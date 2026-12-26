import type { AsrWord } from './types';

const EOT = 50257;
const FIRST_TIMESTAMP = 50364;

export interface WhisperSegment { tokens: number[]; start: number; end: number }

/** Splits generated ids into timed segments. `timed` is false when the model emitted no closing timestamps. */
export function parseWhisperTokens(ids: number[], duration: number): { segments: WhisperSegment[]; timed: boolean } {
  const segments: WhisperSegment[] = [];
  let tokens: number[] = [], start = 0, timed = false;
  const clamp = (t: number) => Math.min(duration, Math.max(0, t));
  for (const id of ids) {
    if (id >= FIRST_TIMESTAMP) {
      const time = clamp((id - FIRST_TIMESTAMP) * 0.02);
      if (tokens.length) {
        const end = time > start ? time : duration;
        segments.push({ tokens, start, end });
        tokens = []; timed = true;
      }
      start = time;
    } else if (id < EOT) tokens.push(id);
  }
  if (tokens.length) segments.push({ tokens, start, end: duration });
  return { segments, timed };
}

/** Whisper gives segment times only, so word times inside are proportional to text length: approximate. */
export function interpolateWords(text: string, start: number, end: number): AsrWord[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  const total = parts.reduce((n, p) => n + p.length + 1, 0);
  let at = 0;
  return parts.map((p) => {
    const from = start + ((end - start) * at) / total;
    at += p.length + 1;
    return { text: p, start: from, end: start + ((end - start) * at) / total, confidence: null };
  });
}
