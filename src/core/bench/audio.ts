/** Deterministic test signals: the same seed gives every model the same audio. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return h >>> 0;
}

export function pinkNoise(length: number, seed: number): Float32Array {
  const r = rng(seed), out = new Float32Array(length);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < length; i++) {
    const w = r() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
    out[i] = b0 + b1 + b2 + w * 0.1848;
  }
  return out;
}

const power = (x: Float32Array) => { let s = 0; for (const v of x) s += v * v; return s / Math.max(1, x.length); };

export function addNoise(speech: Float32Array, noise: Float32Array, snrDb: number): Float32Array {
  const gain = Math.sqrt(power(speech) / (power(noise) || 1) / 10 ** (snrDb / 10));
  const out = Float32Array.from(speech, (v, i) => v + gain * noise[i % noise.length]!);
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 1) for (let i = 0; i < out.length; i++) out[i]! /= peak;
  return out;
}

/** Several other speakers at once. */
export function babble(length: number, voices: Float32Array[]): Float32Array {
  const out = new Float32Array(length);
  for (const v of voices) {
    const g = 1 / Math.sqrt(power(v) || 1);
    for (let i = 0; i < length; i++) out[i]! += v[i % v.length]! * g;
  }
  return out;
}
