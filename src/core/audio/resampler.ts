export const SAMPLE_RATE = 16000;

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Streaming windowed-sinc polyphase resampler to 16 kHz with an anti-aliasing filter. */
export class Resampler {
  private readonly up: number;
  private readonly down: number;
  private readonly taps: number;
  private readonly table: Float32Array[];
  private tail: Float32Array;
  /** Position of the next output sample, in 1/up input samples, relative to tail[half]. */
  private pos = 0;
  private readonly half: number;

  constructor(readonly inputRate: number) {
    const g = gcd(SAMPLE_RATE, inputRate);
    this.up = SAMPLE_RATE / g;
    this.down = inputRate / g;
    const cutoff = Math.min(1, SAMPLE_RATE / inputRate) * 0.94;
    this.half = Math.ceil(20 / cutoff);
    this.taps = this.half * 2;
    this.table = Array.from({ length: this.up }, (_, phase) => {
      const row = new Float32Array(this.taps);
      let sum = 0;
      for (let i = 0; i < this.taps; i++) {
        const x = i - this.half + 1 - phase / this.up;
        const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
        const w = Math.abs(x) >= this.half ? 0 : 0.42 + 0.5 * Math.cos((Math.PI * x) / this.half) + 0.08 * Math.cos((2 * Math.PI * x) / this.half);
        row[i] = sinc * w;
        sum += row[i]!;
      }
      for (let i = 0; i < this.taps; i++) row[i]! /= sum;
      return row;
    });
    this.tail = new Float32Array(this.half - 1);
  }

  push(input: Float32Array): Float32Array {
    if (this.inputRate === SAMPLE_RATE) return input;
    const x = new Float32Array(this.tail.length + input.length);
    x.set(this.tail);
    x.set(input, this.tail.length);
    const out = new Float32Array(Math.ceil((x.length * this.up) / this.down) + 1);
    let n = 0;
    for (;;) {
      const base = Math.floor(this.pos / this.up);
      if (base + this.taps > x.length) break;
      const row = this.table[this.pos % this.up]!;
      let sum = 0;
      for (let i = 0; i < this.taps; i++) sum += x[base + i]! * row[i]!;
      out[n++] = sum;
      this.pos += this.down;
    }
    const used = Math.min(x.length, Math.floor(this.pos / this.up));
    this.tail = x.slice(used);
    this.pos -= used * this.up;
    return out.subarray(0, n);
  }

  flush(): Float32Array {
    return this.inputRate === SAMPLE_RATE ? new Float32Array(0) : this.push(new Float32Array(this.half));
  }
}
