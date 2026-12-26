import type { ErrorCount, Keyword, KeywordCount } from '../metrics/score';
import type { Timings } from '../pipeline';

export interface BenchItem { id: string; set: 'ru' | 'kk' | 'mixed'; file: string; refs: string[]; seconds: number }
export interface BenchData { items: BenchItem[]; keywords: Record<BenchItem['set'], Keyword[]> }

export type Noise = 'none' | 'pink' | 'babble';
export interface Condition { id: string; label: string; set: BenchItem['set']; noise: Noise; snrDb: number; limit: number }

export interface LongTest { id: string; label: string; set: BenchItem['set']; gaps: 'pauses' | 'none' | 'forced'; seconds: number }

export interface BenchPlan { conditions: Condition[]; long: LongTest[]; keywords: BenchData['keywords']; baseUrl: string }

export type KeywordMode = 'exact' | 'forms' | 'fuzzy';

export interface ItemResult {
  condition: string; item: string; refs: string[]; hyp: string; seconds: number;
  word: ErrorCount; char: ErrorCount; keywords: Record<KeywordMode, KeywordCount>; timings: Timings;
}

export interface ConditionReport {
  condition: string; label: string; clips: number; seconds: number; wer: number; cer: number; rtf: number;
  keywords: Record<KeywordMode, KeywordCount>;
}

export interface LongReport {
  id: string; label: string; seconds: number; chunks: number; overlappedChunks: number;
  /** WER over the joined recording and WER of the very same clips recognized one by one. */
  wer: number; werSeparate: number;
  /** Words repeated right after themselves that the reference does not repeat. */
  duplicates: number;
  /** Recognized words around each repetition and each error at a cut, for analysis (open test data only). */
  notes: string[];
  /** Errors in words closer than 1 s to a forced cut, and how many reference words are there. */
  seamErrors: number; seamWords: number;
  startErrorMedian: number | null; startErrorP90: number | null; endErrorMedian: number | null; timedWords: number;
  timing: string; rtf: number; wasmBytesBefore: number; wasmBytesAfter: number;
}

export interface BenchReport { conditions: ConditionReport[]; long: LongReport[]; wasmBytes: number }
