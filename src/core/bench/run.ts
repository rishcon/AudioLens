import type { AsrEngine, AsrWord, LanguageChoice } from '../asr/types';
import { openFile, pcmSource, readAll } from '../audio/source';
import { VAD_FRAME, type SileroVad } from '../audio/vad';
import { align, quantile, scoreKeywords, scoreText, type KeywordCount } from '../metrics/score';
import { runPipeline, type Control } from '../pipeline';
import { normalizeText } from '../text';
import { addNoise, babble, hash, pinkNoise, rng } from './audio';
import type { BenchItem, BenchPlan, BenchReport, ConditionReport, ItemResult, KeywordMode, LongReport, LongTest } from './types';

export const keywordModes: Record<KeywordMode, { forms: boolean; fuzzy: number | null }> = {
  exact: { forms: false, fuzzy: null }, forms: { forms: true, fuzzy: null }, fuzzy: { forms: true, fuzzy: 0.75 },
};

const silent = { onSegment() {}, onProgress() {} };
const zero = (): KeywordCount => ({ expected: 0, missed: 0, reported: 0, false: 0 });
const splitWords = (text: string) => normalizeText(text).split(' ').filter(Boolean);

export async function runBenchmark(
  items: BenchItem[], plan: BenchPlan, engine: AsrEngine, vad: SileroVad, language: LanguageChoice, control: Control,
  wasmBytes: () => number, onItem: (r: ItemResult, done: number, total: number) => void,
): Promise<BenchReport> {
  const bySet = (set: string) => items.filter((i) => i.set === set);
  const load = async (item: BenchItem) => {
    const response = await fetch(plan.baseUrl + item.file);
    if (!response.ok) throw new Error(`Нет тестового файла ${item.file}`);
    return readAll(await openFile(await response.blob()));
  };
  const total = plan.conditions.reduce((n, c) => n + Math.min(c.limit, bySet(c.set).length), 0) + plan.long.length;
  let done = 0;
  const conditions: ConditionReport[] = [];

  // The first runs include JIT warm-up and memory growth: keep them out of the measurements.
  if (items[0]) await runPipeline(pcmSource(await load(items[0])), engine, vad, language, control, silent);

  for (const c of plan.conditions) {
    const set = bySet(c.set), chosen = set.slice(0, c.limit), rows: ItemResult[] = [];
    for (const [index, item] of chosen.entries()) {
      let pcm = await load(item);
      if (c.noise === 'pink') pcm = addNoise(pcm, pinkNoise(pcm.length, hash(item.id)), c.snrDb);
      if (c.noise === 'babble') {
        const voices = await Promise.all([1, 2, 3, 4].map((k) => load(set[(index + k * 5) % set.length]!)));
        pcm = addNoise(pcm, babble(pcm.length, voices), c.snrDb);
      }
      const { segments, timings } = await runPipeline(pcmSource(pcm), engine, vad, language, control, silent);
      const hyp = segments.flatMap((s) => s.words.map((w) => w.text)).join(' ');
      const row: ItemResult = {
        condition: c.id, item: item.id, refs: item.refs, hyp, seconds: timings.audioSeconds, ...scoreText(item.refs, hyp), timings,
        keywords: Object.fromEntries(Object.entries(keywordModes).map(([mode, o]) =>
          [mode, scoreKeywords(item.refs, hyp, plan.keywords[c.set], o)])) as ItemResult['keywords'],
      };
      rows.push(row);
      onItem(row, ++done, total);
    }
    conditions.push(summarize(c.id, c.label, rows));
  }

  const long: LongReport[] = [];
  for (const test of plan.long) {
    long.push(await runLong(test, bySet(test.set), load, engine, vad, language, control, wasmBytes));
    done++;
  }
  return { conditions, long, wasmBytes: wasmBytes() };
}

export function summarize(condition: string, label: string, rows: ItemResult[]): ConditionReport {
  const sum = (f: (r: ItemResult) => number) => rows.reduce((n, r) => n + f(r), 0);
  const keywords = { exact: zero(), forms: zero(), fuzzy: zero() };
  for (const r of rows) for (const mode of Object.keys(keywords) as KeywordMode[]) for (const k of Object.keys(zero()) as (keyof KeywordCount)[]) keywords[mode][k] += r.keywords[mode][k];
  const seconds = sum((r) => r.seconds);
  return {
    condition, label, clips: rows.length, seconds, keywords,
    wer: sum((r) => r.word.errors) / sum((r) => r.word.total), cer: sum((r) => r.char.errors) / sum((r) => r.char.total),
    rtf: sum((r) => r.timings.totalMs) / 1000 / seconds,
  };
}

/** First and last confident speech, independent of the tested recognizer. */
async function speechBounds(pcm: Float32Array, vad: SileroVad): Promise<[number, number]> {
  vad.reset();
  let first = -1, last = 0;
  for (let i = 0; i + VAD_FRAME <= pcm.length; i += VAD_FRAME) {
    if (await vad.process(pcm.slice(i, i + VAD_FRAME)) < 0.5) continue;
    if (first < 0) first = i;
    last = i + VAD_FRAME;
  }
  return first < 0 ? [0, pcm.length] : [first, last];
}

/** Joins known clips into one recording: gives a long file with an exact transcript and known speech times. */
async function runLong(
  test: LongTest, set: BenchItem[], load: (i: BenchItem) => Promise<Float32Array>, engine: AsrEngine, vad: SileroVad,
  language: LanguageChoice, control: Control, wasmBytes: () => number,
): Promise<LongReport> {
  const random = rng(7);
  const clips: { item: BenchItem; pcm: Float32Array; from: number; to: number }[] = [];
  for (const item of set) {
    const pcm = await load(item);
    const [a, b] = await speechBounds(pcm, vad);
    const cut = Math.max(0, a - 1600), end = Math.min(pcm.length, b + 1600);
    clips.push({ item, pcm: pcm.subarray(cut, end), from: a - cut, to: b - cut });
  }
  const parts: Float32Array[] = [];
  const spoken: { item: BenchItem; start: number; end: number }[] = [];
  let length = 0;
  for (let i = 0; length < test.seconds * 16000; i++) {
    const { item, pcm, from, to } = clips[i % clips.length]!;
    spoken.push({ item, start: (length + from) / 16000, end: (length + to) / 16000 });
    parts.push(pcm);
    length += pcm.length;
    const gap = test.gaps !== 'pauses' ? 0 : Math.round((0.3 + random() * 2.2) * 16000);
    parts.push(new Float32Array(gap));
    length += gap;
  }
  const all = new Float32Array(length);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }

  const before = wasmBytes();
  const { segments, timings } = await runPipeline(pcmSource(all), engine, vad, language, control, silent, { usePauses: test.gaps !== 'forced' });
  const after = wasmBytes();

  const hyp: (AsrWord & { norm: string })[] = segments.flatMap((s) => s.words)
    .flatMap((w) => splitWords(w.text).map((norm) => ({ ...w, norm })));
  const ref: { norm: string; clip: number; first: boolean; last: boolean }[] = [];
  spoken.forEach((s, clip) => {
    const words = splitWords(s.item.refs[0]!);
    words.forEach((norm, i) => ref.push({ norm, clip, first: i === 0, last: i === words.length - 1 }));
  });
  const ops = align(ref.map((r) => r.norm), hyp.map((h) => h.norm));
  const wrong = (o: (typeof ops)[number]) => o.ref === null || o.hyp === null || ref[o.ref]!.norm !== hyp[o.hyp]!.norm;

  // Same clips one by one: the difference is the cost of splitting and joining.
  let separateErrors = 0, separateTotal = 0;
  const cache = new Map<string, { errors: number; total: number }>();
  for (const { item } of spoken) {
    let score = cache.get(item.id);
    if (!score) {
      const pcm = clips.find((c) => c.item === item)!.pcm;
      const alone = await runPipeline(pcmSource(pcm), engine, vad, language, control, silent);
      score = scoreText([item.refs[0]!], alone.segments.flatMap((s) => s.words.map((w) => w.text)).join(' ')).word;
      cache.set(item.id, score);
    }
    separateErrors += score.errors; separateTotal += score.total;
  }

  const seams = segments.flatMap((s) => (s.overlapped ? [s.start + 0.8] : []));
  const nearSeam = (t: number) => seams.some((s) => Math.abs(s - t) < 1);
  let duplicates = 0, seamErrors = 0, seamWords = 0, lastTime = 0;
  const notes: string[] = [];
  const note = (kind: string, at: number) => notes.push(`${kind} ${lastTime.toFixed(1)} s: ${hyp.slice(Math.max(0, at - 4), at + 5).map((h) => h.norm).join(' ')}`);
  const startErrors: number[] = [], endErrors: number[] = [];
  for (const o of ops) {
    if (o.hyp !== null) lastTime = (hyp[o.hyp]!.start + hyp[o.hyp]!.end) / 2;
    if (o.ref === null && o.hyp !== null && [hyp[o.hyp - 1]?.norm, hyp[o.hyp + 1]?.norm].includes(hyp[o.hyp]!.norm)) { duplicates++; note('repeat', o.hyp); }
    if (nearSeam(lastTime)) { if (o.ref !== null) seamWords++; if (wrong(o)) { seamErrors++; note(`cut ref=${o.ref === null ? '-' : ref[o.ref]!.norm} hyp=${o.hyp === null ? '-' : hyp[o.hyp]!.norm}`, o.hyp ?? hyp.findIndex((h) => h.start >= lastTime)); } }
    if (o.ref !== null && o.hyp !== null && !wrong(o)) {
      const r = ref[o.ref]!, h = hyp[o.hyp]!, s = spoken[r.clip]!;
      if (r.first) startErrors.push(Math.abs(h.start - s.start));
      if (r.last) endErrors.push(Math.abs(h.end - s.end));
    }
  }
  return {
    id: test.id, label: test.label, seconds: length / 16000, chunks: segments.length, overlappedChunks: seams.length,
    wer: ops.filter(wrong).length / ref.length, werSeparate: separateErrors / separateTotal, duplicates, notes, seamErrors, seamWords,
    startErrorMedian: quantile(startErrors, 0.5), startErrorP90: quantile(startErrors, 0.9), endErrorMedian: quantile(endErrors, 0.5),
    timedWords: startErrors.length + endErrors.length, timing: segments[0]?.timing ?? '-', rtf: timings.totalMs / 1000 / timings.audioSeconds,
    wasmBytesBefore: before, wasmBytesAfter: after,
  };
}
