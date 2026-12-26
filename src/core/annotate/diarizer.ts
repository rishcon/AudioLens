import * as ort from 'onnxruntime-web/wasm';
import { voiceFeatures } from '../asr/features';
import { clusterVoices, type VoicePrint } from './cluster';

const DIR = 'models/speakers/';
const RATE = 16000, WINDOW = 10, HOP = 5, N = WINDOW * RATE, VOICES = 3;
/** More speech does not make the voice print better (docs/models.md), only slower. */
const PRINT_SAMPLES = 4 * RATE;
/** Which of up to three voices are active in each class of the segmentation model. */
const CLASSES = [[], [0], [1], [2], [0, 1], [0, 2], [1, 2]];

/** Tells voices apart inside one recording. Does not know who they are and keeps nothing between recordings. */
export class Diarizer {
  private buffer = new Float32Array(N);
  private filled = 0;
  private start = 0;
  private heard = false;
  private windows: { start: number; active: Uint8Array; frames: number }[] = [];
  private prints: VoicePrint[] = [];

  private constructor(private readonly segmentation: ort.InferenceSession, private readonly voice: ort.InferenceSession) {}

  static async load(baseUrl: string): Promise<Diarizer> {
    const open = (f: string) => ort.InferenceSession.create(`${baseUrl}${DIR}${f}`, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return new Diarizer(await open('segmentation.onnx'), await open('voice.onnx'));
  }

  reset(): void { this.buffer = new Float32Array(N); this.filled = this.start = 0; this.heard = false; this.windows = []; this.prints = []; }

  /** Sound in order, any size. `speech` = the voice detector heard something in it. */
  async push(pcm: Float32Array, speech: boolean): Promise<void> {
    this.heard ||= speech;
    for (let i = 0; i < pcm.length;) {
      const k = Math.min(N - this.filled, pcm.length - i);
      this.buffer.set(pcm.subarray(i, i + k), this.filled);
      this.filled += k; i += k;
      if (this.filled < N) break;
      await this.window();
      this.buffer.copyWithin(0, HOP * RATE);
      this.filled -= HOP * RATE;
      this.start += HOP;
      this.heard = speech;
    }
  }

  private async window(): Promise<void> {
    if (!this.heard) return;
    const out = await this.segmentation.run({ input_values: new ort.Tensor('float32', this.buffer.slice(), [1, 1, N]) });
    const { data, dims } = out.logits!, frames = dims[1]!, logits = data as Float32Array;
    const active = new Uint8Array(frames * VOICES), alone = new Int32Array(VOICES), any = new Int32Array(VOICES);
    for (let f = 0; f < frames; f++) {
      let best = 0;
      for (let c = 1; c < 7; c++) if (logits[f * 7 + c]! > logits[f * 7 + best]!) best = c;
      const voices = CLASSES[best]!;
      for (const v of voices) { active[f * VOICES + v] = 1; any[v]!++; if (voices.length === 1) alone[v]!++; }
    }
    out.logits!.dispose();
    const index = this.windows.push({ start: this.start, active, frames }) - 1, second = frames / WINDOW;
    for (let v = 0; v < VOICES; v++) {
      const strict = alone[v]! > second, seconds = (strict ? alone[v]! : any[v]!) / second;
      if (seconds < 0.4) continue;
      const only = new Float32Array(N);
      let n = 0;
      for (let f = 0; f < frames && n < PRINT_SAMPLES; f++) {
        const a = active.subarray(f * VOICES, (f + 1) * VOICES);
        if (!a[v] || (strict && a[0]! + a[1]! + a[2]! > 1)) continue;
        const from = Math.floor((f * N) / frames), to = Math.floor(((f + 1) * N) / frames);
        only.set(this.buffer.subarray(from, to), n);
        n += to - from;
      }
      const x = voiceFeatures(only.subarray(0, Math.min(n, PRINT_SAMPLES)));
      if (!x) continue;
      const r = await this.voice.run({ input_features: new ort.Tensor('float32', x.data, [1, x.frames, x.mels]) });
      const vector = Float32Array.from(r.last_hidden_state!.data as Float32Array), length = Math.hypot(...vector);
      r.last_hidden_state!.dispose();
      this.prints.push({ window: index, voice: v, vector: vector.map((y) => y / length), seconds });
    }
  }

  /** Speaker of every word, numbered in order of appearance; null everywhere when there is only one voice. */
  async assign(words: { start: number; end: number }[]): Promise<(number | null)[]> {
    if (this.filled > HOP * RATE || !this.windows.length) { this.buffer.fill(0, this.filled); await this.window(); }
    const none = words.map(() => null), label = clusterVoices(this.prints);
    if (new Set(label).size < 2) return none;
    const at = new Map(this.prints.map((p, i) => [p.window * VOICES + p.voice, label[i]!]));
    const order = new Map<number, number>();
    let previous: number | null = null;
    return words.map((w) => {
      const votes = new Map<number, number>();
      const from = Math.max(0, w.start - 0.05), to = Math.max(w.end, w.start + 0.1) + 0.05;
      // Only windows that can contain this moment.
      this.windows.forEach((win, i) => {
        if (win.start + WINDOW < from || win.start > to) return;
        const rate = win.frames / WINDOW, a = Math.max(0, Math.floor((from - win.start) * rate)), b = Math.min(win.frames, Math.ceil((to - win.start) * rate));
        for (let v = 0; v < VOICES; v++) {
          const who = at.get(i * VOICES + v);
          if (who === undefined) continue;
          for (let f = a; f < b; f++) if (win.active[f * VOICES + v]) votes.set(who, (votes.get(who) ?? 0) + 1);
        }
      });
      const best = [...votes].sort((x, y) => y[1] - x[1])[0]?.[0] ?? previous;
      if (best === null) return null;
      previous = best;
      if (!order.has(best)) order.set(best, order.size);
      return order.get(best)!;
    });
  }
}
