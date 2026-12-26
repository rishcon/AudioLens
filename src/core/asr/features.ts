/** Log-mel front ends matching the ones the CTC models were trained with. */
export interface Features { data: Float32Array; mels: number; frames: number; validFrames: number }

/** Real-input power spectrum for sizes p * 2^k with a small p (320 = 5*64, 512 = 1*512). */
export class PowerSpectrum {
  private readonly p: number;
  private readonly m: number;
  private readonly rev: Uint16Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly re: Float64Array[];
  private readonly im: Float64Array[];

  constructor(readonly n: number) {
    let m = 1;
    while (n % (m * 2) === 0) m *= 2;
    this.m = m;
    this.p = n / m;
    this.rev = new Uint16Array(m);
    for (let i = 0, bits = Math.log2(m); i < m; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = Float64Array.from({ length: n }, (_, i) => Math.cos((2 * Math.PI * i) / n));
    this.sin = Float64Array.from({ length: n }, (_, i) => -Math.sin((2 * Math.PI * i) / n));
    this.re = Array.from({ length: this.p }, () => new Float64Array(m));
    this.im = Array.from({ length: this.p }, () => new Float64Array(m));
  }

  compute(x: Float64Array, out: Float64Array): void {
    const { n, p, m, rev, cos, sin } = this;
    for (let r = 0; r < p; r++) {
      const re = this.re[r]!, im = this.im[r]!;
      for (let i = 0; i < m; i++) { re[rev[i]!] = x[i * p + r]!; im[i] = 0; }
      for (let size = 2; size <= m; size *= 2) {
        const half = size / 2, step = n / size;
        for (let i = 0; i < m; i += size) {
          for (let j = 0; j < half; j++) {
            const c = cos[j * step]!, s = sin[j * step]!, a = i + j, b = a + half;
            const tr = re[b]! * c - im[b]! * s, ti = re[b]! * s + im[b]! * c;
            re[b] = re[a]! - tr; im[b] = im[a]! - ti;
            re[a] = re[a]! + tr; im[a] = im[a]! + ti;
          }
        }
      }
    }
    for (let k = 0; k <= n / 2; k++) {
      let sr = 0, si = 0;
      for (let r = 0; r < p; r++) {
        const w = (r * k) % n, a = this.re[r]![k % m]!, b = this.im[r]![k % m]!;
        sr += a * cos[w]! - b * sin[w]!;
        si += a * sin[w]! + b * cos[w]!;
      }
      out[k] = sr * sr + si * si;
    }
  }
}

const htk = { to: (f: number) => 2595 * Math.log10(1 + f / 700), from: (m: number) => 700 * (10 ** (m / 2595) - 1) };
const slaney = {
  to: (f: number) => (f < 1000 ? (f * 3) / 200 : 15 + (Math.log(f / 1000) * 27) / Math.log(6.4)),
  from: (m: number) => (m < 15 ? (m * 200) / 3 : 1000 * Math.exp(((m - 15) * Math.log(6.4)) / 27)),
};

interface Band { from: number; weights: Float64Array }

function melBands(nFft: number, mels: number, kind: 'htk' | 'slaney'): Band[] {
  const scale = kind === 'htk' ? htk : slaney;
  const top = scale.to(8000);
  const edges = Array.from({ length: mels + 2 }, (_, i) => scale.from((top * i) / (mels + 1)));
  const bins = nFft / 2 + 1;
  return Array.from({ length: mels }, (_, i) => {
    const [lo, mid, hi] = [edges[i]!, edges[i + 1]!, edges[i + 2]!];
    const norm = kind === 'slaney' ? 2 / (hi - lo) : 1;
    const all = Array.from({ length: bins }, (_, k) => {
      const f = (k * 16000) / nFft;
      return Math.max(0, Math.min((f - lo) / (mid - lo), (hi - f) / (hi - mid))) * norm;
    });
    let from = all.findIndex((w) => w > 0);
    if (from < 0) from = 0;
    let to = bins;
    while (to > from + 1 && all[to - 1] === 0) to--;
    return { from, weights: Float64Array.from(all.slice(from, to)) };
  });
}

function hann(length: number, periodic: boolean): Float64Array {
  const d = periodic ? length : length - 1;
  return Float64Array.from({ length }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / d));
}

const HOP = 160;

function logMel(
  frames: number, mels: number, nFft: number, bands: Band[],
  fill: (frame: number, buffer: Float64Array) => void, log: (x: number) => number,
): Float32Array {
  const fft = new PowerSpectrum(nFft);
  const buffer = new Float64Array(nFft), power = new Float64Array(nFft / 2 + 1);
  const data = new Float32Array(mels * frames);
  for (let t = 0; t < frames; t++) {
    fill(t, buffer);
    fft.compute(buffer, power);
    for (let b = 0; b < mels; b++) {
      const { from, weights } = bands[b]!;
      let sum = 0;
      for (let k = 0; k < weights.length; k++) sum += weights[k]! * power[from + k]!;
      data[b * frames + t] = log(sum);
    }
  }
  return data;
}

let gigaBands: Band[] | undefined;
let nemoBands: Band[] | undefined;

export function gigaamFeatures(pcm: Float32Array): Features {
  const nFft = 320, mels = 64;
  gigaBands ??= melBands(nFft, mels, 'htk');
  const window = hann(nFft, true);
  const frames = Math.max(1, Math.floor((pcm.length - nFft) / HOP) + 1);
  const data = logMel(frames, mels, nFft, gigaBands, (t, buf) => {
    for (let i = 0; i < nFft; i++) buf[i] = (pcm[t * HOP + i] ?? 0) * window[i]!;
  }, (x) => Math.log(Math.min(1e9, Math.max(1e-9, x))));
  return { data, mels, frames, validFrames: frames };
}

export function nemoFeatures(pcm: Float32Array): Features {
  const nFft = 512, win = 400, mels = 80, offset = (nFft - win) / 2;
  nemoBands ??= melBands(nFft, mels, 'slaney');
  const window = hann(win, false);
  const sample = (i: number) => (i < 0 || i >= pcm.length ? 0 : pcm[i]! - 0.97 * (i > 0 ? pcm[i - 1]! : 0));
  const frames = Math.floor(pcm.length / HOP) + 1;
  const validFrames = Math.floor(pcm.length / HOP);
  const data = logMel(frames, mels, nFft, nemoBands, (t, buf) => {
    buf.fill(0);
    const start = t * HOP - nFft / 2 + offset;
    for (let i = 0; i < win; i++) buf[offset + i] = sample(start + i) * window[i]!;
  }, (x) => Math.log(x + 2 ** -24));
  for (let b = 0; b < mels; b++) {
    const row = data.subarray(b * frames, (b + 1) * frames);
    let mean = 0, variance = 0;
    for (let t = 0; t < validFrames; t++) mean += row[t]!;
    mean /= validFrames;
    for (let t = 0; t < validFrames; t++) variance += (row[t]! - mean) ** 2;
    const std = Math.sqrt(variance / Math.max(1, validFrames - 1)) + 1e-5;
    for (let t = 0; t < frames; t++) row[t] = t < validFrames ? (row[t]! - mean) / std : 0;
  }
  return { data, mels, frames, validFrames };
}

let voiceBands: Band[] | undefined;
/** Kaldi filter bank used by the voice print model: 25 ms Hamming window, pre-emphasis, mean removed. Row = frame. */
export function voiceFeatures(pcm: Float32Array): { data: Float32Array; frames: number; mels: number } | null {
  const win = 400, nFft = 512, mels = 80, frames = 1 + Math.floor((pcm.length - win) / HOP);
  if (frames < 9) return null;
  if (!voiceBands) {
    const mel = (f: number) => 1127 * Math.log(1 + f / 700), lo = mel(20), step = (mel(8000) - lo) / (mels + 1);
    voiceBands = Array.from({ length: mels }, (_, i) => {
      const a = lo + i * step, weights = Float64Array.from({ length: nFft / 2 + 1 }, (_, k) => { const m = mel((k * 16000) / nFft); return Math.max(0, Math.min((m - a) / step, (a + 2 * step - m) / step)); });
      const from = weights.findIndex((x) => x > 0), to = weights.findLastIndex((x) => x > 0) + 1;
      return { from: Math.max(0, from), weights: weights.slice(Math.max(0, from), to) };
    });
  }
  const fft = new PowerSpectrum(nFft), buffer = new Float64Array(nFft), power = new Float64Array(nFft / 2 + 1), data = new Float32Array(frames * mels), mean = new Float64Array(mels);
  for (let t = 0; t < frames; t++) {
    let dc = 0;
    for (let i = 0; i < win; i++) dc += pcm[t * HOP + i]!;
    dc /= win;
    for (let i = 0; i < win; i++) {
      const x = (pcm[t * HOP + i]! - dc) * 32768, before = i ? (pcm[t * HOP + i - 1]! - dc) * 32768 : x;
      buffer[i] = (x - 0.97 * before) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (win - 1)));
    }
    fft.compute(buffer, power);
    for (let b = 0; b < mels; b++) {
      const { from, weights } = voiceBands[b]!;
      let s = 0;
      for (let k = 0; k < weights.length; k++) s += weights[k]! * power[from + k]!;
      mean[b]! += data[t * mels + b] = Math.log(Math.max(s, 1.19e-7));
    }
  }
  for (let i = 0; i < data.length; i++) data[i]! -= mean[i % mels]! / frames;
  return { data, frames, mels };
}
