import { ListX, Pause, Play, Square } from 'lucide-react';
import { clock } from '../app/format';
import { command } from '../app/useSession';
import type { SessionState } from '../core/session/types';
import { IconButton, Ring, progressOf } from './kit';
import { recordTitle, recordsCount } from './labels';

/** Processing time per second of sound, from finished recordings; null until something is measured. */
export function measuredRtf(state: SessionState): number | null {
  const l = state.records.filter((r) => r.kind !== 'capture' && r.timings && r.timings.audioSeconds > 3);
  const audio = l.reduce((n, r) => n + r.timings!.audioSeconds, 0);
  return audio ? l.reduce((n, r) => n + r.timings!.totalMs, 0) / 1000 / audio : null;
}

/** What is being recognized now. Time left comes from the speed measured on finished recordings. */
export function Activity({ state, onOpen }: { state: SessionState; onOpen(id: string): void }) {
  const active = state.records.find((r) => r.id === state.active), queue = state.queue;
  if (!active && !queue.length) return null;
  const live = active?.kind === 'capture';
  const rtf = measuredRtf(state);
  const waiting = queue.map((id) => state.records.find((r) => r.id === id)?.duration ?? null);
  const known = waiting.every((d) => d !== null) && (!active || active.duration);
  const left = rtf && known && !live ? (waiting.reduce((n: number, d) => n + d!, 0) + (active ? active.duration! - active.processed : 0)) * rtf : null;
  const loading = state.engine.state === 'loading';
  return (
    <div className="activity" role="status">
      <button type="button" onClick={() => active && onOpen(active.id)}>
        {state.paused && !live ? <span className="mark" data-status="paused"><Pause size={14} /></span> : <Ring value={active && !live ? progressOf(active) : null} size={28} />}
        <span><b>{state.paused && !live ? 'Распознавание на паузе' : loading ? 'Загружается модель' : live ? `Идёт запись звука, ${clock(active!.processed)}` : active ? recordTitle(active) : 'Готовится к работе'}</b>
          <small>{[active && !live && progressOf(active) !== null ? `${Math.round(progressOf(active)! * 100)}%` : null, queue.length ? `ещё ${recordsCount(queue.length)}` : null, left !== null && !state.paused ? (left < 60 ? 'меньше минуты' : `примерно ${Math.round(left / 60)} мин`) : null].filter(Boolean).join(', ') || (live ? 'Текст появляется по ходу речи' : 'Загружается запись')}</small></span>
      </button>
      {live ? <IconButton icon={Square} label="Остановить запись звука" onClick={() => command({ type: 'stopCapture' })} />
        : <IconButton icon={state.paused ? Play : Pause} label={state.paused ? 'Продолжить распознавание' : 'Приостановить распознавание'} onClick={() => command({ type: state.paused ? 'resume' : 'pause' })} />}
      {queue.length > 0 && <IconButton icon={ListX} label="Очистить очередь" onClick={() => command({ type: 'clearQueue' })} />}
    </div>
  );
}
