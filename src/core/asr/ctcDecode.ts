import type { AsrWord } from './types';

export interface Vocab { tokens: string[]; blank: number }

/** `<token> <id>` per line; a line without a token means the space character. */
export function parseVocab(text: string): Vocab {
  const tokens: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const cut = line.lastIndexOf(' ');
    tokens[Number(line.slice(cut + 1))] = (line.slice(0, cut) || ' ').replaceAll('\u2581', ' ');
  }
  const blank = tokens.findIndex((t) => t === '<blk>' || t === '<blank>');
  return { tokens, blank: blank < 0 ? tokens.length - 1 : blank };
}

/** Greedy CTC decoding. Word times come directly from the frames that emitted its tokens. */
export function ctcGreedy(
  logProbs: Float32Array, frames: number, classes: number, vocab: Vocab, frameSeconds: number,
): AsrWord[] {
  const words: AsrWord[] = [];
  let text = '', first = 0, last = 0, score = 0, count = 0, prev = -1;
  const flush = () => {
    if (text) words.push({ text, start: first * frameSeconds, end: (last + 1) * frameSeconds, confidence: score / count });
    text = ''; score = 0; count = 0;
  };
  for (let t = 0; t < frames; t++) {
    let best = 0, bestScore = -Infinity;
    for (let c = 0, o = t * classes; c < classes; c++) if (logProbs[o + c]! > bestScore) { bestScore = logProbs[o + c]!; best = c; }
    if (best === prev) { if (best !== vocab.blank && text) last = t; continue; }
    prev = best;
    if (best === vocab.blank) continue;
    const token = vocab.tokens[best] ?? '';
    if (token.startsWith(' ')) flush();
    const piece = token.trim();
    if (!piece || piece === '<unk>') continue;
    if (!text) first = t;
    text += piece; last = t; score += Math.exp(bestScore); count++;
  }
  flush();
  return words;
}
