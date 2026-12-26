import { normalizeText, similarity } from '../text';

export type MatchType = 'exact' | 'form' | 'fuzzy';

export interface Trigger { id: string; text: string; enabled: boolean }

export interface MatchOptions {
  /** Also match other forms: longer words ("келісім" → "келісімшарт"), Russian endings ("авария" → "аварию"), Kazakh voicing ("мектеп" → "мектебі"). */
  forms: boolean;
  /** Minimal similarity 0..1, or null to disable fuzzy matching. */
  fuzzy: number | null;
}

export interface TimedWord { text: string; start: number; end: number }

export interface Match { triggerId: string; type: MatchType; score: number; from: number; to: number; start: number; end: number }

const MIN_FORM = 4;
const MIN_FUZZY = 4;

/** Endings of Russian nouns and adjectives, longest first. */
const ENDINGS = 'иями ями ами ыми ими ого его ому ему ием иям иях ией ия ию ии ие ий ый ой ей ая яя ое ее ые ую юю ою ею ью ом ем ам ям ах ях ов ев ым им ых их а я о е ы и у ю ь й'.split(' ');
const VOICED: Record<string, string> = { п: 'б', к: 'г', қ: 'ғ' };

function isForm(want: string, got: string): boolean {
  if (want.length < MIN_FORM) return false;
  if (got.startsWith(want)) return true;
  const voiced = VOICED[want.at(-1)!];
  if (voiced && got.startsWith(want.slice(0, -1) + voiced) && /^[ыі]/.test(got.slice(want.length))) return true;
  const ending = ENDINGS.find((e) => want.endsWith(e) && want.length - e.length >= MIN_FORM);
  if (!ending) return false;
  const stem = want.slice(0, -ending.length);
  return got.startsWith(stem) && (got === stem || ENDINGS.includes(got.slice(stem.length)));
}

function compare(want: string, got: string, o: MatchOptions): { type: MatchType; score: number } | null {
  if (want === got) return { type: 'exact', score: 1 };
  if (o.forms && isForm(want, got)) return { type: 'form', score: similarity(want, got) };
  if (o.fuzzy !== null && want.length >= MIN_FUZZY) {
    const score = similarity(want, got);
    if (score >= o.fuzzy) return { type: 'fuzzy', score };
  }
  return null;
}

const rank: Record<MatchType, number> = { exact: 0, form: 1, fuzzy: 2 };

/** Finds keywords and phrases. A phrase is as weak as its weakest word. */
export function findMatches(words: TimedWord[], triggers: Trigger[], options: MatchOptions): Match[] {
  // One displayed word may normalize to several ("кое-что").
  const tokens = words.flatMap((w, index) => normalizeText(w.text).split(' ').filter(Boolean).map((text) => ({ text, index })));
  const found: Match[] = [];
  for (const trigger of triggers) {
    const want = normalizeText(trigger.text).split(' ').filter(Boolean);
    if (!trigger.enabled || !want.length) continue;
    for (let i = 0; i + want.length <= tokens.length; i++) {
      let type: MatchType = 'exact', score = 1, ok = true;
      for (let k = 0; k < want.length && ok; k++) {
        const hit = compare(want[k]!, tokens[i + k]!.text, options);
        if (!hit) ok = false;
        else { if (rank[hit.type] > rank[type]) type = hit.type; score = Math.min(score, hit.score); }
      }
      if (!ok) continue;
      const from = tokens[i]!.index, to = tokens[i + want.length - 1]!.index;
      found.push({ triggerId: trigger.id, type, score, from, to, start: words[from]!.start, end: words[to]!.end });
    }
  }
  return found.sort((a, b) => a.from - b.from);
}
