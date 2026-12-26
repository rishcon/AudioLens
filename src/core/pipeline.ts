import { annotate, type Helpers } from './annotate/annotate';
import type { WordNote } from './annotate/types';
import type { AsrEngine, AsrWord, LanguageChoice, TimingKind } from './asr/types';
import { mergeAtSeam } from './audio/merge';
import { Segmenter, defaultSegmenter, type AudioChunk, type SegmenterOptions } from './audio/segmenter';
import type { PcmSource } from './audio/source';
import { VAD_FRAME, type SileroVad } from './audio/vad';

/** `note` is added when the whole recording is recognized. */
export interface Word extends AsrWord { note?: WordNote }
export interface Segment { id: number; start: number; end: number; words: Word[]; timing: TimingKind; overlapped: boolean }

export interface Timings { decodeMs: number; vadMs: number; asrMs: number; notesMs: number; totalMs: number; audioSeconds: number; speechSeconds: number }

export interface PipelineEvents {
  /** `trimPrevious` words must be removed from the end of the previous segment. */
  onSegment(segment: Segment, trimPrevious: number): void;
  /** One note for every word, in order. */
  onNotes?(notes: WordNote[]): void;
  onProgress(processedSeconds: number, timings: Timings): void;
}

export class Cancelled extends Error {}

/** Cooperative control: checked between chunks, so a chunk in progress always finishes. */
export class Control {
  private cancelled = false;
  private resume?: () => void;
  private gate?: Promise<void>;
  cancel(): void { this.cancelled = true; this.unpause(); }
  pause(): void { this.gate ??= new Promise((r) => { this.resume = r; }); }
  unpause(): void { this.resume?.(); this.gate = undefined; }
  /** Yields to the event loop so that worker messages are delivered. */
  async check(): Promise<number> {
    await new Promise<void>((r) => setTimeout(r, 0));
    const t = performance.now();
    if (this.gate) await this.gate;
    if (this.cancelled) throw new Cancelled();
    return performance.now() - t;
  }
}

export async function runPipeline(
  source: PcmSource, engine: AsrEngine, vad: SileroVad, language: LanguageChoice, control: Control, events: PipelineEvents,
  segmentation: Partial<SegmenterOptions> = {}, helpers: Helpers = {},
): Promise<{ segments: Segment[]; timings: Timings }> {
  const max = Math.min(defaultSegmenter.maxSeconds, engine.descriptor.maxChunkSeconds);
  const segmenter = new Segmenter({ maxSeconds: max, ...segmentation });
  const segments: Segment[] = [];
  const t: Timings = { decodeMs: 0, vadMs: 0, asrMs: 0, notesMs: 0, totalMs: 0, audioSeconds: 0, speechSeconds: 0 };
  const started = performance.now();
  let paused = 0, samples = 0;
  vad.reset();
  helpers.diarizer?.reset();

  const update = (at: number) => {
    t.audioSeconds = samples / 16000;
    t.totalMs = performance.now() - started - paused;
    events.onProgress(at, { ...t });
  };

  const recognize = async (chunk: AudioChunk) => {
    const at = performance.now();
    const result = await engine.transcribe(chunk.pcm, { language });
    t.asrMs += performance.now() - at;
    t.speechSeconds += chunk.end - chunk.start;
    let words = result.words.map((w) => ({ ...w, start: w.start + chunk.start, end: w.end + chunk.start }));
    let trim = 0;
    const previous = segments.at(-1);
    if (chunk.seam !== null && previous) {
      const { dropLeft, dropRight } = mergeAtSeam(previous.words, words, chunk.seam, defaultSegmenter.overlapSeconds, result.timing);
      trim = dropLeft;
      previous.words = previous.words.slice(0, previous.words.length - dropLeft);
      words = words.slice(dropRight);
    }
    const segment: Segment = { id: segments.length, start: chunk.start, end: chunk.end, words, timing: result.timing, overlapped: chunk.seam !== null };
    segments.push(segment);
    events.onSegment(segment, trim);
    update(chunk.end);
    paused += await control.check();
  };

  const frame = new Float32Array(VAD_FRAME);
  let filled = 0, lastUpdate = 0;
  const feed = async () => {
    const at = performance.now();
    const prob = await vad.process(frame);
    t.vadMs += performance.now() - at;
    if (helpers.diarizer) {
      const voices = performance.now();
      await helpers.diarizer.push(frame, prob >= 0.5);
      t.notesMs += performance.now() - voices;
    }
    const chunk = segmenter.push(frame, prob);
    if (chunk) await recognize(chunk);
  };

  let mark = performance.now();
  for await (const part of source.stream()) {
    t.decodeMs += performance.now() - mark;
    samples += part.length;
    for (let i = 0; i < part.length;) {
      const n = Math.min(VAD_FRAME - filled, part.length - i);
      frame.set(part.subarray(i, i + n), filled);
      filled += n; i += n;
      if (filled === VAD_FRAME) { await feed(); filled = 0; }
    }
    if (performance.now() - lastUpdate > 250) {
      paused += await control.check();
      update(samples / 16000);
      lastUpdate = performance.now();
    }
    mark = performance.now();
  }
  if (filled) { frame.fill(0, filled); await feed(); }
  const last = segmenter.flush();
  if (last) await recognize(last);
  if (events.onNotes && (helpers.diarizer || helpers.punctuator)) {
    const at = performance.now(), words = segments.flatMap((s) => s.words);
    if (words.length) events.onNotes(await annotate(words, helpers));
    t.notesMs += performance.now() - at;
  }
  update(samples / 16000);
  return { segments, timings: { ...t } };
}
