/** SentencePiece unigram tokenizer: the most probable split of a word into known pieces. */
export class Unigram {
  private readonly ids = new Map<string, number>();
  private readonly scores: number[];
  private readonly longest: number;
  private readonly unknownScore: number;

  constructor(pieces: [string, number][], private readonly unk: number) {
    let longest = 1, min = 0;
    pieces.forEach(([p, s], i) => { if (s < 0) { this.ids.set(p, i); longest = Math.max(longest, p.length); min = Math.min(min, s); } });
    this.scores = pieces.map(([, s]) => s);
    this.longest = longest;
    this.unknownScore = min - 10;
  }

  encode(word: string): { ids: number[]; pieces: string[] } {
    const text = `▁${word}`, n = text.length;
    const best = new Float64Array(n + 1).fill(-Infinity), from = new Int32Array(n + 1), id = new Int32Array(n + 1);
    best[0] = 0;
    for (let i = 0; i < n; i++) {
      if (best[i] === -Infinity) continue;
      for (let j = i + 1; j <= Math.min(n, i + this.longest); j++) {
        const k = this.ids.get(text.slice(i, j));
        const score = k !== undefined ? this.scores[k]! : j === i + 1 ? this.unknownScore : null;
        if (score !== null && best[i]! + score > best[j]!) { best[j] = best[i]! + score; from[j] = i; id[j] = k ?? this.unk; }
      }
    }
    const ids: number[] = [], pieces: string[] = [];
    for (let j = n; j > 0; j = from[j]!) {
      // Neighbouring unknown characters are one unknown piece.
      if (id[j] === this.unk && ids[0] === this.unk) { pieces[0] = text.slice(from[j]!, j) + pieces[0]; continue; }
      ids.unshift(id[j]!); pieces.unshift(text.slice(from[j]!, j));
    }
    return { ids, pieces };
  }
}
