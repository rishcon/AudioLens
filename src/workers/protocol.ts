import type { LanguageChoice, ModelDescriptor } from '../core/asr/types';
import type { WordNote } from '../core/annotate/types';
import type { Sound } from '../core/audio/source';
import type { Segment, Timings } from '../core/pipeline';
import type { BenchItem, BenchPlan, BenchReport, ItemResult } from '../core/bench/types';

export interface Extras { punctuation: boolean; speakers: boolean }

export type Request =
  | { type: 'load'; model: ModelDescriptor; threads: number; baseUrl: string }
  | { type: 'transcribe'; file: Sound; language: LanguageChoice; extras: Extras }
  | { type: 'transcribeLive'; language: LanguageChoice; extras: Extras }
  | { type: 'pcm'; data: Float32Array } | { type: 'pcmEnd' }
  | { type: 'benchmark'; items: BenchItem[]; plan: BenchPlan; language: LanguageChoice }
  | { type: 'pause' } | { type: 'resume' } | { type: 'cancel' };

export interface MemoryUse { wasmBytes: number }

export type Reply =
  | { type: 'loaded'; loadMs: number; threads: number; memory: MemoryUse }
  | { type: 'opened'; duration: number | null }
  | { type: 'segment'; segment: Segment; trimPrevious: number }
  | { type: 'notes'; notes: WordNote[] }
  | { type: 'extrasFailed' }
  | { type: 'progress'; processed: number; timings: Timings; memory: MemoryUse }
  | { type: 'done'; timings: Timings; memory: MemoryUse }
  | { type: 'benchItem'; result: ItemResult; done: number; total: number }
  | { type: 'benchDone'; report: BenchReport }
  | { type: 'cancelled' }
  | { type: 'error'; message: string };
