import type { Mark, WordNote } from './types';

/** Implemented by Diarizer and Punctuator; tests replace them. */
export interface Helpers {
  diarizer?: { reset(): void; push(pcm: Float32Array, speech: boolean): Promise<void>; assign(words: Timed[]): Promise<(number | null)[]> };
  punctuator?: { run(words: string[]): Promise<{ mark: Mark; upper: boolean }[]> };
}
interface Timed { text: string; start: number; end: number }

/**
 * Punctuation is set on the whole text. Voices and pauses do not cut it: a single word given
 * to the wrong voice would otherwise become a "sentence" of its own.
 * Absorbing such short voices was tried on real calls: it erases true short replies and only adds errors.
 */
export async function annotate(words: Timed[], { diarizer, punctuator }: Helpers): Promise<WordNote[]> {
  const speakers = diarizer ? await diarizer.assign(words) : words.map(() => null);
  const marks = punctuator ? await punctuator.run(words.map((w) => w.text)) : null;
  return speakers.map((speaker, i) => ({ mark: marks?.[i]?.mark ?? '', upper: marks?.[i]?.upper ?? false, speaker }));
}

/** Word as the operator sees it. */
export function shown(w: { text: string; note?: WordNote }): string {
  return w.note ? (w.note.upper ? w.text.charAt(0).toUpperCase() + w.text.slice(1) : w.text) + w.note.mark : w.text;
}
