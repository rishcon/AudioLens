import type { AsrWord, TimingKind } from '../asr/types';
import { normalizeText, similarity } from '../text';

const same = (a: string, b: string) => similarity(normalizeText(a), normalizeText(b)) >= 0.6;

/**
 * Joins the words of a chunk to the words already recognized when both cover the same audio around `seam`.
 * Returns how many words to remove from the end of `left` and from the start of `right`.
 */
export function mergeAtSeam(
  left: AsrWord[], right: AsrWord[], seam: number, overlap: number, timing: TimingKind,
): { dropLeft: number; dropRight: number } {
  // Text agreement first: it survives imprecise times. Look only at words that can be inside the overlap.
  // The same word may be timed up to half a second apart in two chunks: context differs at their edges.
  const slack = timing === 'frame' ? 0.7 : 3;
  const l = left.filter((w) => w.end >= seam - overlap / 2 - slack).slice(-12);
  const r = right.filter((w) => w.start <= seam + overlap / 2 + slack).slice(0, 12);
  let best = { size: 0, i: 0, j: 0, shift: Infinity };
  for (let i = 0; i < l.length; i++) {
    for (let j = 0; j < r.length; j++) {
      let n = 0;
      while (i + n < l.length && j + n < r.length && same(l[i + n]!.text, r[j + n]!.text)) n++;
      if (!n) continue;
      // Ends, not starts: the beginning of a word may lie outside the right chunk.
      const shift = Math.abs(l[i]!.end - r[j]!.end);
      if (shift <= slack && (n > best.size || (n === best.size && shift < best.shift))) best = { size: n, i, j, shift };
    }
  }
  if (best.size) {
    // Switch sides in the middle of the common run: words at either chunk edge are the least reliable.
    const keep = Math.ceil(best.size / 2);
    return { dropLeft: l.length - best.i - keep, dropRight: best.j + keep };
  }
  const mid = (w: AsrWord) => (w.start + w.end) / 2;
  return { dropLeft: l.filter((w) => mid(w) >= seam).length, dropRight: r.filter((w) => mid(w) < seam).length };
}
