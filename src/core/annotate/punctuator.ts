import * as ort from 'onnxruntime-web/wasm';
import type { Mark } from './types';
import { Unigram } from './unigram';

const DIR = 'models/punctuation/';
const EDGE = 20;
interface Vocab { pieces: [string, number][]; unk: number; bos: number; eos: number; max: number; marks: Mark[] }

/** Restores commas, sentence ends and capitals in recognized text (Russian, Kazakh and mixed). */
export class Punctuator {
  private constructor(private readonly session: ort.InferenceSession, private readonly words: Unigram, private readonly vocab: Vocab) {}

  static async load(baseUrl: string): Promise<Punctuator> {
    const vocab = await fetch(`${baseUrl}${DIR}vocab.json`).then((r) => r.json()) as Vocab;
    const session = await ort.InferenceSession.create(`${baseUrl}${DIR}model.int8.onnx`, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return new Punctuator(session, new Unigram(vocab.pieces, vocab.unk), vocab);
  }

  async run(words: string[]): Promise<{ mark: Mark; upper: boolean }[]> {
    const { bos, eos, max, marks } = this.vocab;
    const parts = words.map((w) => this.words.encode(w.toLowerCase()));
    const out: { mark: Mark; upper: boolean }[] = [];
    // Long text goes in overlapping windows; the edges of a window lack context and are taken from its neighbour.
    for (let start = 0; out.length < words.length;) {
      let end = start, size = 0;
      while (end < words.length && (size + parts[end]!.ids.length <= max || end === start)) size += parts[end++]!.ids.length;
      const ids = [bos, ...parts.slice(start, end).flatMap((p) => p.ids).slice(0, max), eos];
      const r = await this.session.run({ input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]) });
      const post = r.post_preds!.data as BigInt64Array, cap = r.cap_preds!.data as Uint8Array, width = r.cap_preds!.dims[2]!;
      let keep = end;
      if (end < words.length) for (let left = 0; keep > start + 1 && left < EDGE;) left += parts[--keep]!.ids.length;
      let at = 1;
      for (let i = start; i < keep; i++) {
        const p = parts[i]!, last = Math.min(at + p.ids.length, ids.length - 1) - 1;
        if (i >= out.length) {
          const alone = p.pieces[0] === '▁' && p.ids.length > 1;
          out.push({ mark: marks[Number(post[last])] ?? '', upper: Boolean(cap[alone ? (at + 1) * width : at * width + 1]) });
        }
        at += p.ids.length;
      }
      for (const t of Object.values(r)) t.dispose();
      let back = keep;
      for (let left = 0; back > start + 1 && left < EDGE;) left += parts[--back]!.ids.length;
      start = back;
    }
    return out;
  }
}
