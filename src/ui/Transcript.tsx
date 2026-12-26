import { clock } from '../app/format';
import { shown } from '../core/annotate/annotate';
import type { Segment, Word } from '../core/pipeline';
import type { View } from '../core/prefs';
import type { MatchType } from '../core/triggers/matcher';

export type Highlights = Map<number, MatchType | 'search'>;
interface Props { segments: Segment[]; view: View; marks: Highlights; time: number | null; target: React.RefObject<HTMLDivElement | null>; canPlay: boolean; onSeek(t: number): void }
interface Block { from: number; words: Word[]; speaker: number | null }

export const speakersIn = (segments: Segment[]) => new Set(segments.flatMap((s) => s.words.map((w) => w.note?.speaker ?? null)).filter((x) => x !== null)).size;

const LONG = 150;
/** Whole text: one flow, only a very long one is divided, at the end of a sentence. Dialogue: a block for every change of voice. */
export function blocksOf(words: Word[], view: View): Block[] {
  const out: Block[] = [];
  words.forEach((w, i) => {
    const block = out.at(-1), speaker = w.note?.speaker ?? null;
    const fresh = !block || (view === 'dialog' ? speaker !== block.speaker : block.words.length >= LONG && /[.?]$/.test(shown(words[i - 1]!)));
    if (fresh) out.push({ from: i, words: [w], speaker }); else block.words.push(w);
  });
  return out;
}

function layout(segments: Segment[], view: View): Block[] {
  if (view !== 'time') return blocksOf(segments.flatMap((s) => s.words), view);
  let n = 0;
  return segments.filter((s) => s.words.length).map((s) => { const b = { from: n, words: s.words, speaker: null }; n += s.words.length; return b; });
}
const voiceName = (speaker: number | null) => (speaker === null ? 'Голос не определён' : `Говорящий ${speaker + 1}`);

/** What the copy button gives: the same layout as on the screen. */
export function asPlainText(segments: Segment[], view: View): string {
  return layout(segments, view).map(({ words, speaker }) => {
    const text = words.map(shown).join(' ');
    return view === 'text' ? text : view === 'dialog' ? `${voiceName(speaker)}: ${text}` : `${clock(words[0]!.start)} ${text}`;
  }).join(view === 'text' ? '\n\n' : '\n');
}

export function Transcript({ segments, view, marks, time, target, canPlay, onSeek }: Props) {
  const blocks = layout(segments, view);
  const two = view === 'dialog' && speakersIn(segments) === 2;
  return (
    <div className="transcript" data-view={view} data-two={two}>
      {blocks.map(({ from, words, speaker }, k) => {
        const start = words[0]!.start, end = words.at(-1)!.end, here = time !== null && time >= start - 0.01 && time <= end;
        const button = <button type="button" className="time" disabled={!canPlay} title={canPlay ? 'Слушать с этого места' : undefined} onClick={() => onSeek(start)}>{clock(start)}</button>;
        return (
          <div key={k} className="segment" ref={here ? target : undefined} data-here={here} data-speaker={speaker === null ? undefined : speaker % 6}>
            {view === 'dialog' && <header><b>{voiceName(speaker)}</b>{button}</header>}
            {view === 'time' && button}
            <p>{words.map((w, i) => {
              const m = marks.get(from + i), low = w.confidence !== null && w.confidence < 0.6;
              return <span key={i}><span className={`${m ? `hit ${m}` : ''} ${low ? 'low' : ''}`} title={low ? 'Распознано неуверенно' : undefined}>{shown(w)}</span> </span>;
            })}</p>
          </div>
        );
      })}
    </div>
  );
}
