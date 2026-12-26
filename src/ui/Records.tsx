import { AudioLines, Check, ChevronLeft, Copy, Ellipsis, FolderOpen, ListFilter, Locate, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { clock, number } from '../app/format';
import { command, useTranscript } from '../app/useSession';
import { readPrefs, writePrefs, type View } from '../core/prefs';
import type { AudioRecord, SessionState } from '../core/session/types';
import { normalizeText } from '../core/text';
import { findMatches, type Match } from '../core/triggers/matcher';
import { AutoChoice } from './AutoChoice';
import { Cell, Field, Group, IconButton, Segmented, Sheet, StatusMark, secret } from './kit';
import { recordNumber, recordTime, recordTitle, recordsCount, statusText, titleOrigin } from './labels';
import { Connect } from './Source';
import { Transcript, asPlainText, speakersIn } from './Transcript';

export const NO_CHANNEL = '\0';
export interface Selection { id: string; time: number | null }
const restartable = ['awaiting', 'cancelled', 'error', 'unavailable'];

export function channelsOf(records: AudioRecord[]): [string, number][] {
  const m = new Map<string, number>();
  for (const r of records) m.set(r.channel ?? NO_CHANNEL, (m.get(r.channel ?? NO_CHANNEL) ?? 0) + 1);
  return [...m].sort(([a], [b]) => a.localeCompare(b, 'ru', { numeric: true }));
}
export const channelName = (c: string) => (c === NO_CHANNEL ? 'Канал не определён' : c);

export function OpenFiles() {
  return (
    <label className="icon-button" title="Открыть файлы с компьютера"><FolderOpen size={20} strokeWidth={1.75} />
      <input type="file" multiple aria-label="Открыть файлы с компьютера" accept="audio/*,video/webm,video/mp4,.m4a,.opus,.flac" onChange={(e) => { command({ type: 'files', files: [...(e.target.files ?? [])] }); e.target.value = ''; }} />
    </label>
  );
}

const orders = { page: 'Как на сайте', found: 'Сначала найденные последними', title: 'По названию', longest: 'Сначала длинные', matches: 'Сначала с совпадениями' } as const;
const filters = { all: 'Все', awaiting: 'Не распознанные', working: 'В очереди и в работе', done: 'Готовые', matches: 'С совпадениями', failed: 'С ошибкой' } as const;
type Order = keyof typeof orders;
type Filter = keyof typeof filters;
const passes: Record<Filter, (r: AudioRecord) => boolean> = {
  all: () => true, awaiting: (r) => r.status === 'awaiting' || r.status === 'cancelled', working: (r) => ['queued', 'preparing', 'transcribing', 'paused'].includes(r.status),
  done: (r) => r.status === 'done', matches: (r) => r.matches.length > 0, failed: (r) => r.status === 'error' || r.status === 'unavailable',
};
const compare: Record<Order, (a: AudioRecord, b: AudioRecord) => number> = {
  page: () => 0, found: (a, b) => b.number - a.number, title: (a, b) => recordTitle(a).localeCompare(recordTitle(b), 'ru', { numeric: true }),
  longest: (a, b) => (b.duration ?? 0) - (a.duration ?? 0), matches: (a, b) => b.matches.length - a.matches.length,
};

interface ListProps { state: SessionState; selected: string | null; channel: string | null; onChannel?(c: string | null): void; onSelect(s: Selection): void }

export function RecordList({ state, selected, channel, onChannel, onSelect }: ListProps) {
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState<Order>('page');
  const [filter, setFilter] = useState<Filter>('all');
  const [choosing, setChoosing] = useState(false);
  const channels = useMemo(() => channelsOf(state.records), [state.records]);
  const q = normalizeText(query);
  const shown = state.records.filter((r) => (channel === null || (r.channel ?? NO_CHANNEL) === channel) && passes[filter](r)
    && (!q || normalizeText(`${recordTitle(r)} ${recordNumber(r)} ${r.sourceId ?? ''} ${r.channel ?? ''} ${r.preview}`).includes(q))).sort(compare[order]);
  const waiting = shown.filter((r) => r.status === 'awaiting');
  if (!state.records.length) {
    return (
      <div className="welcome"><span className="glyph"><AudioLines size={30} strokeWidth={1.75} /></span><h2>{state.connection.state === 'connected' ? 'На этой странице записей не видно' : 'Подключите сайт с записями'}</h2>
        {state.connection.state === 'connected' ? <p>Откройте страницу, где есть записи. Если они там есть, а список пуст, нажмите значок AudioLens и выберите «Слушать звук вкладки».</p> : <Connect />}
        <label className="text-button">Или откройте файл с компьютера<input type="file" multiple accept="audio/*,video/webm,video/mp4,.m4a,.opus,.flac" onChange={(e) => { command({ type: 'files', files: [...(e.target.files ?? [])] }); e.target.value = ''; }} /></label>
      </div>
    );
  }
  return (
    <>
      <div className="list-head">
        <label className="search"><Search size={16} /><input {...secret} type="search" aria-label="Поиск записей" placeholder="Поиск" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <IconButton icon={ListFilter} label="Порядок и отбор" badge={filter !== 'all' || order !== 'page'} onClick={() => setChoosing(true)} />
        <OpenFiles />
      </div>
      <AutoChoice state={state} hint={false} />
      {filter !== 'all' && <p className="notice">Показаны: {filters[filter].toLowerCase()}<button type="button" onClick={() => setFilter('all')}>Показать все</button></p>}
      {choosing && <Sheet title="Порядок и отбор" onClose={() => setChoosing(false)}>
        <Group title="Порядок">{(Object.keys(orders) as Order[]).map((k) => <label className="cell" key={k}><span>{orders[k]}</span><input type="radio" name="order" checked={order === k} onChange={() => setOrder(k)} /></label>)}</Group>
        <Group title="Показывать">{(Object.keys(filters) as Filter[]).map((k) => <label className="cell" key={k}><span>{filters[k]}</span><input type="radio" name="filter" checked={filter === k} onChange={() => setFilter(k)} /></label>)}</Group>
      </Sheet>}
      {onChannel && channels.length > 1 && (
        <div className="chips" role="group" aria-label="Каналы">
          <button type="button" aria-pressed={channel === null} onClick={() => onChannel(null)}>Все</button>
          {channels.map(([c, n]) => <button type="button" key={c} aria-pressed={channel === c} onClick={() => onChannel(c)}>{channelName(c)} <span>{n}</span></button>)}
        </div>
      )}
      {waiting.length > 0 && <button type="button" id="enqueue-all" className="primary wide" onClick={() => command({ type: 'enqueue', ids: waiting.map((r) => r.id) })}>Распознать {waiting.length === shown.length ? 'все' : 'остальные'}: {recordsCount(waiting.length)}</button>}
      <ul className="rows">
        {shown.map((r) => {
          const place = state.queue.indexOf(r.id), unseen = r.matches.some((m) => !m.seen);
          const line = r.preview || (r.status === 'done' ? 'Речи нет' : place >= 0 ? `${place + 1}-я в очереди` : r.error ?? statusText[r.status]);
          return (
            <li key={r.id}><button type="button" className="row" aria-current={r.id === selected} data-status={r.status} onClick={() => onSelect({ id: r.id, time: null })}>
              <StatusMark record={r} />
              <span className="row-text"><b>{recordTitle(r)}</b><span data-text={Boolean(r.preview)}>{line}</span>{onChannel && channel === null && channels.length > 1 && <small>{channelName(r.channel ?? NO_CHANNEL)}</small>}</span>
              <span className="row-side">{r.duration ? clock(r.duration) : ''}{r.matches.length > 0 && <span className="badge" data-seen={!unseen} title="Найдено ключевых слов">{r.matches.length}</span>}</span>
            </button></li>
          );
        })}
      </ul>
      {!shown.length && <p className="note">Ничего не нашлось.</p>}
    </>
  );
}

export function Detail({ record: r, state, time, onBack }: { record: AudioRecord; state: SessionState; time: number | null; onBack?(): void }) {
  const { segments, file } = useTranscript(r.id);
  const [query, setQuery] = useState('');
  const [info, setInfo] = useState(false);
  const [wanted, setWanted] = useState<View>(readPrefs().view);
  const player = useRef<HTMLAudioElement>(null);
  const [broken, setBroken] = useState(false);
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file?.name, file?.size, file?.lastModified]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const words = useMemo(() => segments.flatMap((s) => s.words), [segments]);
  const marks = useMemo(() => {
    const map = new Map<number, Match['type'] | 'search'>();
    const rules = state.triggers.filter((t) => t.enabled && (t.channel === null || t.channel === r.channel));
    for (const m of findMatches(words, rules, state.settings.matching)) for (let i = m.from; i <= m.to; i++) if (map.get(i) !== 'exact') map.set(i, m.type);
    if (query.trim()) for (const m of findMatches(words, [{ id: 'q', text: query, enabled: true }], { forms: true, fuzzy: null })) for (let i = m.from; i <= m.to; i++) map.set(i, 'search');
    return map;
  }, [words, state.triggers, state.settings.matching, r.channel, query]);
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => { target.current?.scrollIntoView({ block: 'center' }); }, [time, segments.length > 0]);

  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(null), 2000); return () => clearTimeout(t); }, [copied]);
  const copy = () => { void navigator.clipboard.writeText(asPlainText(segments, view)).then(() => setCopied('yes'), () => setCopied('no')); };

  const own = Boolean(url && !broken), canPlay = own || r.onPage, live = r.kind === 'capture', running = state.active === r.id, id = r.id;
  const seek = (t: number) => {
    const at = Math.max(0, t - 0.2);
    if (own && player.current) { player.current.currentTime = at; void player.current.play(); } else if (r.onPage) command({ type: 'seek', id, time: at });
  };
  const voices = speakersIn(segments), view: View = wanted === 'dialog' && voices < 2 ? 'text' : wanted;
  return (
    <article className="detail" data-status={r.status}>
      <header className="detail-head">
        {onBack && <button type="button" className="back" onClick={onBack}><ChevronLeft size={20} />Записи</button>}
        <div className="detail-tools">
          {r.onPage && <IconButton icon={Locate} label="Показать на сайте" onClick={() => command({ type: 'show', id })} />}
          <IconButton icon={Ellipsis} label="Сведения и действия" onClick={() => setInfo(true)} />
        </div>
      </header>
      <h2>{recordTitle(r)}</h2>
      <p className="meta">{[r.channel ?? 'Канал не определён', r.duration ? clock(r.duration) : null, r.status === 'done' ? null : statusText[r.status]].filter(Boolean).join(' · ')}</p>
      {running && r.duration && <div><progress max={r.duration} value={r.processed} aria-label="Ход распознавания" /><p className="note">{Math.min(100, Math.round((100 * r.processed) / r.duration))}%, обработано {clock(r.processed)} из {clock(r.duration)}</p></div>}
      {r.error && <p className="error" role="alert">{r.error}</p>}
      {restartable.includes(r.status) && !live && <button type="button" className="primary wide" onClick={() => command({ type: 'enqueue', ids: [id] })}>{r.status === 'awaiting' ? 'Распознать' : 'Повторить'}</button>}
      {own && <audio ref={player} controls src={url!} onError={() => setBroken(true)} />}
      {words.length > 0 && <label className="search"><Search size={16} /><input {...secret} type="search" aria-label="Поиск по тексту" placeholder="Найти в тексте" value={query} onChange={(e) => setQuery(e.target.value)} /></label>}
      {words.length > 0 && <div className="view-bar"><Segmented label="Как показать текст" items={[['text', 'Текст'], ...(voices > 1 ? [['dialog', 'Диалог'] as const] : []), ['time', 'По времени']]} value={view} onChange={(v) => { setWanted(v); writePrefs({ view: v }); }} />
        <button type="button" id="copy" className="copy" onClick={copy}>{copied === 'yes' ? <Check size={16} /> : <Copy size={16} strokeWidth={1.75} />}<span aria-live="polite">{copied === 'yes' ? 'Скопировано' : copied === 'no' ? 'Не удалось' : 'Копировать'}</span></button></div>}
      <Transcript segments={segments} view={view} marks={marks} time={time} target={target} canPlay={canPlay} onSeek={seek} />
      {r.status === 'done' && !words.length && <p className="note">Речь в записи не найдена.</p>}
      {words.length > 0 && <p className="note">{canPlay ? '' : live ? 'Звук не сохраняется, прослушать его нельзя. ' : 'Исходной записи сейчас нет на странице, прослушать её нельзя. '}{words.some((w) => w.note) ? 'Знаки препинания и говорящие расставлены автоматически. ' : ''}Возможны ошибки: важное проверяйте на слух.{words.some((w) => w.confidence !== null && w.confidence < 0.6) && ' Подчёркнуты слова, в которых модель не уверена.'}</p>}
      {info && <Info record={r} state={state} onClose={() => setInfo(false)} onRemoved={() => onBack?.()} />}
    </article>
  );
}

function Info({ record: r, state, onClose, onRemoved }: { record: AudioRecord; state: SessionState; onClose(): void; onRemoved(): void }) {
  const id = r.id, queued = r.status === 'queued', running = state.active === id;
  const act = (type: 'top' | 'up' | 'down' | 'cancel') => () => { command({ type, id }); if (type === 'cancel') onClose(); };
  return (
    <Sheet title={recordTitle(r)} onClose={onClose}>
      <Group note={titleOrigin(r)}>
        <Cell label="Номер в расширении">{recordNumber(r)}</Cell>
        {r.sourceId && <Cell label="Номер на сайте">{r.sourceId}</Cell>}
        <Cell label="Время">{recordTime(r)}</Cell>
        {r.channelFrom === 'site' ? <Cell label="Канал" hint="Прочитан на сайте">{r.channel}</Cell>
          : <label className="cell"><span>Канал<small>{r.channel ? 'Указан вручную' : 'Сайт его не сообщил'}</small></span><Field aria-label="Канал записи" placeholder="Не определён" value={r.channel ?? ''} onCommit={(channel) => command({ type: 'setChannel', id, channel })} /></label>}
        {r.status === 'done' && r.timings && r.kind !== 'capture' && <Cell label="Распознано за">{number(r.timings.totalMs / 1000, 1)} с</Cell>}
      </Group>
      <Group>
        {queued && <><Cell label="Распознать следующей" onClick={act('top')} /><Cell label="Выше в очереди" onClick={act('up')} /><Cell label="Ниже в очереди" onClick={act('down')} /></>}
        {(queued || running) && <Cell danger label={running ? 'Прервать распознавание' : 'Убрать из очереди'} onClick={act('cancel')} />}
        <Cell danger label="Удалить из списка" onClick={() => { command({ type: 'remove', id }); onClose(); onRemoved(); }} />
      </Group>
    </Sheet>
  );
}
