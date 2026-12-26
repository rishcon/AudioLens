import { SAMPLE_RATE } from './resampler';
import { VAD_FRAME } from './vad';

export interface AudioChunk {
  pcm: Float32Array;
  /** Seconds from the start of the recording. */
  start: number;
  end: number;
  /** Set when speech was cut without a pause: the chunk overlaps its left neighbour around this time. */
  seam: number | null;
}

export interface SegmenterOptions {
  maxSeconds: number;
  /** Low on purpose: quiet speech dropped here is a keyword that can never be found. */
  threshold: number;
  minSeconds: number;
  pauseSeconds: number;
  padSeconds: number;
  overlapSeconds: number;
  /** Tests only: false ignores every pause, so each cut goes through speech and needs joining. */
  usePauses: boolean;
}

export const defaultSegmenter: SegmenterOptions = {
  maxSeconds: 22, threshold: 0.2, minSeconds: 6, pauseSeconds: 0.7, padSeconds: 0.3, overlapSeconds: 1.6, usePauses: true,
};

/** Turns a PCM stream into bounded chunks, cutting in pauses and only overlapping when there is no pause. */
export class Segmenter {
  private pcm = new Float32Array(0);
  private probs: number[] = [];
  /** Absolute index of the first buffered frame. */
  private base = 0;
  private start = -1;
  private lastSpeech = -1;
  private seam: number | null = null;
  private readonly o: SegmenterOptions;
  private readonly f = (s: number) => Math.round((s * SAMPLE_RATE) / VAD_FRAME);

  constructor(options: Partial<SegmenterOptions> = {}) { this.o = { ...defaultSegmenter, ...options }; }

  get bufferedBytes(): number { return this.pcm.byteLength; }

  push(frame: Float32Array, prob: number): AudioChunk | null {
    const used = this.probs.length * VAD_FRAME;
    if (used + VAD_FRAME > this.pcm.length) {
      const grown = new Float32Array(Math.max(16 * VAD_FRAME, this.pcm.length * 2));
      grown.set(this.pcm.subarray(0, used));
      this.pcm = grown;
    }
    this.pcm.set(frame, used);
    this.probs.push(prob);
    const now = this.base + this.probs.length - 1;
    const pad = this.f(this.o.padSeconds);
    if (prob >= this.o.threshold) {
      if (this.start < 0) this.start = Math.max(this.base, now - pad);
      this.lastSpeech = now;
    }
    if (this.start < 0) { this.drop(now - pad); return null; }

    const length = now - this.start + 1, silence = now - this.lastSpeech;
    const longEnough = length >= this.f(this.o.minSeconds);
    if (this.o.usePauses && ((longEnough && silence >= this.f(this.o.pauseSeconds)) || silence >= this.f(2))) {
      return this.emit(Math.min(now, this.lastSpeech + pad) + 1, null);
    }
    if (length < this.f(this.o.maxSeconds)) return null;

    // No long pause: use the quietest short pause in the second half, otherwise cut with an overlap.
    const from = this.start + (length >> 1);
    let cut = -1, best = Infinity;
    for (let i = from; i < now - 3; i++) {
      let p = 0;
      for (let k = -2; k <= 2; k++) p = Math.max(p, this.probs[i + k - this.base]!);
      if (p <= best) { best = p; cut = i; }
    }
    if (this.o.usePauses && best < this.o.threshold) return this.emit(cut, null, cut);
    const half = this.f(this.o.overlapSeconds / 2);
    cut = this.o.usePauses ? this.quietest(now - this.f(6), now - half) : now - half;
    return this.emit(cut + half, ((cut + 0.5) * VAD_FRAME) / SAMPLE_RATE, cut - half);
  }

  flush(): AudioChunk | null {
    if (this.start < 0) return null;
    const end = this.base + this.probs.length;
    return this.emit(Math.min(end, this.lastSpeech + this.f(this.o.padSeconds) + 1), null);
  }

  private quietest(from: number, to: number): number {
    let best = Infinity, at = to;
    for (let i = from; i <= to; i++) {
      let e = 0;
      for (let k = (i - this.base) * VAD_FRAME, z = k + VAD_FRAME; k < z; k++) e += this.pcm[k]! ** 2;
      if (e < best) { best = e; at = i; }
    }
    return at;
  }

  private emit(end: number, nextSeam: number | null, nextStart = -1): AudioChunk {
    const chunk: AudioChunk = {
      pcm: this.pcm.slice((this.start - this.base) * VAD_FRAME, (end - this.base) * VAD_FRAME),
      start: (this.start * VAD_FRAME) / SAMPLE_RATE, end: (end * VAD_FRAME) / SAMPLE_RATE, seam: this.seam,
    };
    this.seam = nextSeam;
    this.start = nextStart;
    if (nextStart >= 0) {
      this.lastSpeech = Math.max(this.lastSpeech, nextStart);
      this.drop(nextStart);
    } else this.drop(Math.max(end, this.base + this.probs.length - this.f(this.o.padSeconds)));
    return chunk;
  }

  private drop(to: number): void {
    const n = to - this.base;
    // Shift rarely: copying on each frame would be quadratic.
    if (n < 64 && !(this.start === to)) return;
    if (n <= 0) return;
    this.pcm.copyWithin(0, n * VAD_FRAME, this.probs.length * VAD_FRAME);
    this.probs.splice(0, n);
    this.base = to;
  }
}
