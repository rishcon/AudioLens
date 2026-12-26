import { editDistance, normalizeText } from '../text';
import { findMatches, type MatchOptions, type Trigger } from '../triggers/matcher';

export type Op = { ref: number | null; hyp: number | null };

/** Minimal word alignment; `ref`/`hyp` are word indexes, null means insertion/deletion. */
export function align(ref: string[], hyp: string[]): Op[] {
  const w = hyp.length + 1;
  const d = new Uint32Array((ref.length + 1) * w);
  for (let j = 0; j < w; j++) d[j] = j;
  for (let i = 1; i <= ref.length; i++) {
    d[i * w] = i;
    for (let j = 1; j < w; j++) {
      d[i * w + j] = Math.min(d[(i - 1) * w + j]! + 1, d[i * w + j - 1]! + 1, d[(i - 1) * w + j - 1]! + (ref[i - 1] === hyp[j - 1] ? 0 : 1));
    }
  }
  const ops: Op[] = [];
  let i = ref.length, j = hyp.length;
  while (i || j) {
    const here = d[i * w + j]!;
    if (i && j && here === d[(i - 1) * w + j - 1]! + (ref[i - 1] === hyp[j - 1] ? 0 : 1)) ops.push({ ref: --i, hyp: --j });
    else if (i && here === d[(i - 1) * w + j]! + 1) ops.push({ ref: --i, hyp: null });
    else ops.push({ ref: null, hyp: --j });
  }
  return ops.reverse();
}

export interface ErrorCount { errors: number; total: number }
export interface TextScore { word: ErrorCount; char: ErrorCount }

/** With several accepted references the closest one is used, for every model alike. */
export function scoreText(refs: string[], hyp: string): TextScore {
  const h = normalizeText(hyp);
  const all = refs.map((ref) => {
    const r = normalizeText(ref), words = r.split(' ').filter(Boolean);
    return {
      word: { errors: editDistance(words, h.split(' ').filter(Boolean)), total: words.length },
      char: { errors: editDistance([...r], [...h]), total: r.length },
    };
  });
  return all.reduce((a, b) => (b.word.errors / b.word.total < a.word.errors / a.word.total ? b : a));
}

export interface Keyword { id: string; variants: string[] }
export interface KeywordCount { expected: number; missed: number; reported: number; false: number }

const asWords = (text: string) => normalizeText(text).split(' ').filter(Boolean).map((t, i) => ({ text: t, start: i, end: i + 1 }));

/**
 * Per clip and keyword. Missed: spoken (exactly in a reference) but not reported.
 * False: reported although the same matching rule finds nothing in any reference.
 */
export function scoreKeywords(refs: string[], hyp: string, keywords: Keyword[], options: MatchOptions): KeywordCount {
  const count: KeywordCount = { expected: 0, missed: 0, reported: 0, false: 0 };
  const strict: MatchOptions = { forms: false, fuzzy: null };
  const refWords = refs.map(asWords), hypWords = asWords(hyp);
  for (const k of keywords) {
    const triggers: Trigger[] = k.variants.map((text, i) => ({ id: String(i), text, enabled: true }));
    const n = (words: typeof hypWords, o: MatchOptions) => new Set(findMatches(words, triggers, o).map((m) => m.from)).size;
    const expected = Math.max(...refWords.map((r) => n(r, strict)));
    const allowed = Math.max(...refWords.map((r) => n(r, options)));
    const got = n(hypWords, options);
    count.expected += expected;
    count.missed += Math.max(0, expected - got);
    count.reported += got;
    count.false += Math.max(0, got - allowed);
  }
  return count;
}

export const quantile = (values: number[], q: number): number | null => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};
