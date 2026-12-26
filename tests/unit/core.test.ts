import { piecesSource } from '../../src/core/audio/source';
import { describe, expect, it } from 'vitest';
import { ctcGreedy, parseVocab } from '../../src/core/asr/ctcDecode';
import type { AsrWord } from '../../src/core/asr/types';
import { interpolateWords, parseWhisperTokens } from '../../src/core/asr/whisperDecode';
import { mergeAtSeam } from '../../src/core/audio/merge';
import { Resampler } from '../../src/core/audio/resampler';
import { Segmenter, type AudioChunk } from '../../src/core/audio/segmenter';
import { align, scoreKeywords, scoreText } from '../../src/core/metrics/score';
import { normalizeText } from '../../src/core/text';
import { findMatches } from '../../src/core/triggers/matcher';

const words = (text: string, start = 0, step = 0.5): AsrWord[] =>
  text.split(' ').map((t, i) => ({ text: t, start: start + i * step, end: start + i * step + step * 0.8, confidence: 1 }));

describe('resampler', () => {
  for (const rate of [8000, 22050, 44100, 48000]) {
    it(`${rate} Hz: keeps length, a passband tone and does not depend on block size`, () => {
      const input = Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / rate));
      const run = (block: number) => {
        const r = new Resampler(rate), out: number[] = [];
        for (let i = 0; i < input.length; i += block) out.push(...r.push(input.subarray(i, i + block)));
        out.push(...r.flush());
        return out;
      };
      const a = run(1024), b = run(777);
      expect(Math.abs(a.length - 16000)).toBeLessThanOrEqual(1);
      expect(b).toEqual(a);
      for (let i = 1000; i < 15000; i += 97) expect(a[i]).toBeCloseTo(Math.sin((2 * Math.PI * 1000 * i) / 16000), 2);
    });
  }
  it('removes what would alias', () => {
    const r = new Resampler(48000);
    const out = r.push(Float32Array.from({ length: 48000 }, (_, i) => Math.sin((2 * Math.PI * 11000 * i) / 48000)));
    expect(Math.max(...out.subarray(1000, 14000).map(Math.abs))).toBeLessThan(0.01);
  });
});

describe('segmenter', () => {
  const run = (probs: number[]) => {
    const s = new Segmenter(), out: AudioChunk[] = [];
    probs.forEach((p, i) => { const c = s.push(new Float32Array(512).fill(i), p); if (c) out.push(c); });
    const last = s.flush();
    if (last) out.push(last);
    return out;
  };
  const seconds = (n: number, p: number) => Array<number>(Math.round(n * 31.25)).fill(p);
  const consistent = (c: AudioChunk) => {
    expect(c.pcm[0]! * 0.032).toBeCloseTo(c.start, 3);
    expect(c.pcm.length / 16000).toBeCloseTo(c.end - c.start, 3);
  };

  it('returns nothing for silence', () => expect(run(seconds(120, 0.01))).toEqual([]));
  it('covers speech around a pause without overlap', () => {
    const chunks = run([...seconds(3, 0), ...seconds(8, 1), ...seconds(3, 0), ...seconds(2, 1), ...seconds(5, 0)]);
    expect(chunks.map((c) => c.seam)).toEqual([null, null]);
    expect(chunks[0]!.start).toBeLessThan(3); expect(chunks[0]!.end).toBeGreaterThan(11);
    expect(chunks[1]!.start).toBeLessThan(14); expect(chunks[1]!.end).toBeGreaterThan(16);
    chunks.forEach(consistent);
  });
  it('cuts endless speech with an overlap and loses no audio', () => {
    const chunks = run(seconds(100, 1));
    expect(chunks.length).toBeGreaterThan(4);
    chunks.forEach((c, i) => {
      consistent(c);
      expect(c.end - c.start).toBeLessThanOrEqual(22.1);
      if (i) { expect(c.start).toBeLessThan(chunks[i - 1]!.end); expect(c.seam).toBeGreaterThan(c.start); expect(c.seam).toBeLessThan(chunks[i - 1]!.end); }
    });
    expect(chunks.at(-1)!.end).toBeCloseTo(100, 0);
  });
  it('every sample of every chunk is at its true time', () => {
    for (const usePauses of [true, false]) {
      const s = new Segmenter({ usePauses }), out: AudioChunk[] = [];
      const add = (c: AudioChunk | null) => { if (c) out.push(c); };
      for (let i = 0; i < 6000; i++) add(s.push(Float32Array.from({ length: 512 }, (_, k) => i * 512 + k), i % 700 < 40 || i % 97 < 6 ? 0.05 : 0.9));
      add(s.flush());
      expect(out.length).toBeGreaterThan(6);
      for (const c of out) for (let i = 0; i < c.pcm.length; i++) if (c.pcm[i] !== Math.round(c.start * 16000) + i) throw new Error(`chunk ${c.start} sample ${i}: ${c.pcm[i]}`);
    }
  });
  it('prefers a short pause to an overlap', () => {
    const chunks = run([...seconds(15, 1), ...seconds(0.3, 0), ...seconds(15, 1)]);
    expect(chunks.map((c) => c.seam)).toEqual([null, null]);
    expect(chunks[1]!.start).toBeGreaterThan(14.9); expect(chunks[1]!.start).toBeLessThan(15.4);
    expect(chunks[1]!.start).toBeCloseTo(chunks[0]!.end, 3);
  });
});

describe('merge', () => {
  const join = (l: AsrWord[], r: AsrWord[], seam: number, timing: 'frame' | 'segment' = 'frame') => {
    const { dropLeft, dropRight } = mergeAtSeam(l, r, seam, 1.6, timing);
    return [...l.slice(0, l.length - dropLeft), ...r.slice(dropRight)].map((w) => w.text).join(' ');
  };
  it('removes the repeated part', () => expect(join(words('а б в г д е'), words('г д е ж з', 1.5), 2.2)).toBe('а б в г д е ж з'));
  it('tolerates a damaged edge word', () => expect(join(words('один два три четы'), words('три четыре пять', 1), 1.4)).toBe('один два три четыре пять'));
  it('keeps words that are really said twice', () => expect(join(words('да да'), words('да нет', 0.5), 0.7)).toBe('да да нет'));
  it('does not repeat a long word whose beginning is outside the right chunk', () => {
    const w = (text: string, start: number, end: number): AsrWord => ({ text, start, end, confidence: 1 });
    expect(join([w('всех', 0.2, 0.5), w('функциональных', 0.6, 1.6)], [w('функциональных', 1.0, 1.64), w('подразделениях', 1.8, 2.6)], 1.2)).toBe('всех функциональных подразделениях');
  });
  it('joins copies timed differently (real case)', () => {
    const w = (text: string, start: number, end: number): AsrWord => ({ text, start, end, confidence: 1 });
    expect(join([w('автоматизированной', 141.94, 142.9), w('системой', 142.98, 143.38), w('на', 143.5, 143.58), w('самых', 143.66, 143.86), w('разных', 143.94, 144.22)],
      [w('системой', 143.37, 143.77), w('на', 143.85, 143.93), w('самых', 144.01, 144.21), w('разных', 144.29, 144.57), w('языках', 144.65, 144.93)], 143.5))
      .toBe('автоматизированной системой на самых разных языках');
  });
  it('works with imprecise times', () => expect(join(words('мен бүгін қалаға бардым'), words('қалаға бардым деді', 1.9), 1.8, 'segment')).toBe('мен бүгін қалаға бардым деді'));
});

describe('ctc', () => {
  it('collapses repeats, honours blanks and times words by frames', () => {
    const vocab = parseVocab('  0\nа 1\nб 2\n<blk> 3\n');
    const path = [3, 1, 1, 3, 1, 0, 0, 2, 3, 3];
    const lp = new Float32Array(path.length * 4).fill(-9);
    path.forEach((c, t) => { lp[t * 4 + c] = 0; });
    const out = ctcGreedy(lp, path.length, 4, vocab, 0.04);
    expect(out.map((w) => w.text)).toEqual(['аа', 'б']);
    expect(out[0]).toMatchObject({ start: 0.04, end: 0.2, confidence: 1 });
    expect(out[1]!.start).toBeCloseTo(0.28);
  });
  it('reads sentencepiece vocabularies', () => expect(parseVocab('▁мен 0\nің 1\n<blk> 2')).toEqual({ tokens: [' мен', 'ің', '<blk>'], blank: 2 }));
});

describe('whisper tokens', () => {
  it('splits by timestamps', () => {
    const { segments, timed } = parseWhisperTokens([50258, 50263, 50359, 50364, 10, 11, 50464, 50464, 12, 50257], 5);
    expect(timed).toBe(true);
    expect(segments).toEqual([{ tokens: [10, 11], start: 0, end: 2 }, { tokens: [12], start: 2, end: 5 }]);
  });
  it('spreads words over the segment', () => expect(interpolateWords(' аб вг ', 1, 3).map((w) => [w.start, w.end])).toEqual([[1, 2], [2, 3]]));
});

it('sound received in pieces reads the same as whole', async () => {
  const whole = Uint8Array.from({ length: 1000 }, (_, i) => i % 251), cuts = [0, 1, 300, 300, 777, 1000];
  const read = (piecesSource(cuts.slice(1).map((c, i) => whole.slice(cuts[i], c))) as unknown as { _options: { read(a: number, b: number): Uint8Array } })._options.read;
  for (const [a, b] of [[0, 1000], [0, 1], [1, 300], [299, 301], [250, 900], [999, 1000]]) expect([...read(a!, b!)]).toEqual([...whole.slice(a, b)]);
});
describe('triggers', () => {
  const t = (text: string) => [{ id: text, text, enabled: true }];
  const w = words('На Втором этаже, произошла АВАРИЯ! Келісімшарт кеңсе');
  it('ignores case and punctuation', () => expect(findMatches(w, t('авария'), { forms: false, fuzzy: null })).toMatchObject([{ type: 'exact', from: 4, start: 2 }]));
  it('finds phrases', () => expect(findMatches(w, t('втором этаже'), { forms: false, fuzzy: null })).toMatchObject([{ from: 1, to: 2 }]));
  it('finds longer forms only when asked', () => {
    expect(findMatches(w, t('келісім'), { forms: false, fuzzy: null })).toEqual([]);
    expect(findMatches(w, t('келісім'), { forms: true, fuzzy: null })).toMatchObject([{ type: 'form' }]);
  });
  it('marks fuzzy matches', () => {
    expect(findMatches(w, t('аварию'), { forms: false, fuzzy: 0.8 })).toMatchObject([{ type: 'fuzzy' }]);
    expect(findMatches(w, t('аварию'), { forms: false, fuzzy: 0.9 })).toEqual([]);
  });
  it('finds changed endings, not other words', () => {
    const hit = (k: string, w: string) => findMatches([{ text: w, start: 0, end: 1 }], t(k), { forms: true, fuzzy: null }).length === 1;
    for (const [k, w] of [['авария', 'аварию'], ['авария', 'аварий'], ['психология', 'психологию'], ['система', 'системы'], ['срочный', 'срочного'], ['аварию', 'авария'], ['труба', 'труб'], ['мектеп', 'мектебі'], ['тарақ', 'тарағы'], ['договор', 'договора']]) expect([k, w, hit(k!, w!)]).toEqual([k, w, true]);
    for (const [k, w] of [['авария', 'авиация'], ['система', 'систолический'], ['труба', 'трубный'], ['қала', 'қалды'], ['мектеп', 'мектен']]) expect([k, w, hit(k!, w!)]).toEqual([k, w, false]);
  });
  it('respects disabled triggers', () => expect(findMatches(w, [{ id: '1', text: 'авария', enabled: false }], { forms: true, fuzzy: 0.5 })).toEqual([]));
});

describe('metrics', () => {
  it('normalizes', () => expect(normalizeText('Ещё  кое-что, «Қазақ»!')).toBe('еще кое что қазақ'));
  it('counts word errors and picks the closest reference', () => {
    expect(scoreText(['а б в г'], 'а в г д').word).toEqual({ errors: 2, total: 4 });
    expect(scoreText(['кароче да', 'короче да'], 'короче да').word.errors).toBe(0);
    expect(scoreText(['а б'], '').word).toEqual({ errors: 2, total: 2 });
  });
  it('aligns', () => expect(align(['а', 'б', 'в'], ['а', 'в', 'в'])).toEqual([{ ref: 0, hyp: 0 }, { ref: 1, hyp: 1 }, { ref: 2, hyp: 2 }]));
  it('counts missed and false keywords', () => {
    const k = ['авария', 'ремонт', 'пожар'].map((id) => ({ id, variants: [id] }));
    expect(scoreKeywords(['авария и ремонт'], 'авария и пожар', k, { forms: false, fuzzy: null })).toEqual({ expected: 2, missed: 1, reported: 2, false: 1 });
  });
});
