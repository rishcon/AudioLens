import { TextSearch } from 'lucide-react';
import { useState } from 'react';
import { clock } from '../app/format';
import { command } from '../app/useSession';
import type { SessionState } from '../core/session/types';
import { Segmented } from './kit';
import { recordTitle } from './labels';
import type { Selection } from './Records';

const typeText = { exact: '', form: 'другая форма слова', fuzzy: 'похожее слово' } as const;

export function Matches({ state, onOpen }: { state: SessionState; onOpen(s: Selection): void }) {
  const [filter, setFilter] = useState<'all' | 'new'>('all');
  const groups = state.records.map((r) => ({ r, list: r.matches.filter((m) => filter === 'all' || !m.seen) })).filter((g) => g.list.length);
  const unseen = state.records.reduce((n, r) => n + r.matches.filter((m) => !m.seen).length, 0);
  const any = state.records.some((r) => r.matches.length);
  if (!any) return <div className="welcome"><span className="glyph"><TextSearch size={30} strokeWidth={1.75} /></span><h2>Совпадений пока нет</h2><p>{state.triggers.length ? 'Они появятся здесь, как только слово прозвучит в распознанной записи.' : 'Добавьте ключевые слова, и расширение отметит места, где они прозвучали.'}</p></div>;
  return (
    <div className="matches">
      <Segmented<'all' | 'new'> label="Какие совпадения показать" items={[['all', 'Все'], ['new', 'Новые', unseen]]} value={filter} onChange={setFilter} />
      {groups.map(({ r, list }) => (
        <section className="group" key={r.id}><h3>{recordTitle(r)}{r.channel && `, ${r.channel}`}</h3>
          <ul className="cells">{list.map((m) => {
            const words = m.excerpt.split(' ');
            return (
              <li key={m.key}><button type="button" className="match" data-unseen={!m.seen} onClick={() => { command({ type: 'seen', id: r.id, key: m.key }); onOpen({ id: r.id, time: m.start }); }}>
                <span className="match-head"><b>{m.trigger}</b><time>{clock(m.start)}</time></span>
                <span>{words.join(' ')}</span>
                {m.type !== 'exact' && <small data-type={m.type}>{typeText[m.type]}{m.type === 'fuzzy' && `, сходство ${Math.round(m.score * 100)}%`}</small>}
              </button></li>
            );
          })}</ul></section>
      ))}
      {!groups.length && <p className="note">Все совпадения просмотрены.</p>}
      {unseen > 0 && <button type="button" className="text-button" onClick={() => state.records.forEach((r) => r.matches.length && command({ type: 'seen', id: r.id, key: null }))}>Отметить все просмотренными</button>}
    </div>
  );
}
