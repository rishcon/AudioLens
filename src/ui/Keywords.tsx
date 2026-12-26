import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { command } from '../app/useSession';
import type { SessionState, TriggerRule } from '../core/session/types';
import { Field, Group, IconButton, Switch, secret } from './kit';

export function Keywords({ state, plain = false }: { state: SessionState; plain?: boolean }) {
  const [text, setText] = useState('');
  const [channel, setChannel] = useState('');
  const { matching } = state.settings;
  const channels = [...new Set([...state.records.map((r) => r.channel), ...state.triggers.map((t) => t.channel), state.settings.currentChannel])].filter((c): c is string => Boolean(c)).sort();
  const save = (triggers: TriggerRule[]) => command({ type: 'triggers', triggers });
  const match = (p: Partial<typeof matching>) => command({ type: 'settings', patch: { matching: { ...matching, ...p } } });
  const edit = (id: string, p: Partial<TriggerRule>) => save(state.triggers.map((t) => (t.id === id ? { ...t, ...p } : t)));
  function add() {
    const scope = channel || null, have = new Set(state.triggers.filter((t) => t.channel === scope).map((t) => t.text.toLowerCase()));
    const fresh = [...new Set(text.split(/[\n,;]/).map((s) => s.trim()).filter((s) => s && !have.has(s.toLowerCase())))];
    save([...fresh.map((t) => ({ id: crypto.randomUUID(), text: t, enabled: true, channel: scope })), ...state.triggers]);
    setText('');
  }
  return (
    <div className="stack">
      <section className="composer">
        <textarea {...secret} id="new-triggers" aria-label="Новые ключевые слова" rows={2} value={text} placeholder="авария, срочный ремонт, келісімшарт" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && text.trim()) { e.preventDefault(); add(); } }} />
        <div>{channels.length > 0 ? <select autoComplete="off" aria-label="Где искать" value={channel} onChange={(e) => setChannel(e.target.value)}><option value="">Во всех каналах</option>{channels.map((c) => <option key={c}>{c}</option>)}</select> : <span className="note">Слова и фразы через запятую</span>}
          <button type="button" id="add-triggers" className="primary" disabled={!text.trim()} onClick={add}>Добавить</button></div>
      </section>
      {state.triggers.length > 0 && (
        <Group title="Ищем" note="Слова хранятся до закрытия браузера.">
          {state.triggers.map((t) => (
            <div className="cell keyword" key={t.id}>
              <span><Field aria-label="Ключевое слово" value={t.text} onCommit={(v) => { if (v) edit(t.id, { text: v }); }} />{t.channel && <small>{t.channel}</small>}</span>
              <input type="checkbox" role="switch" aria-label={`Искать «${t.text}»`} checked={t.enabled} onChange={(e) => edit(t.id, { enabled: e.target.checked })} />
              <IconButton icon={Trash2} label={`Удалить «${t.text}»`} onClick={() => save(state.triggers.filter((x) => x.id !== t.id))} />
            </div>
          ))}
        </Group>
      )}
      {!plain && (
        <Group title="Как искать">
          <Switch label="Другие окончания" hint="«авария» найдёт и «аварию»" checked={matching.forms} onChange={(forms) => match({ forms })} />
          <Switch label="Похожие слова" hint="Меньше пропусков, но больше лишнего" checked={matching.fuzzy !== null} onChange={(on) => match({ fuzzy: on ? 0.75 : null })} />
          {matching.fuzzy !== null && <label className="cell"><span>Сходство от {Math.round(matching.fuzzy * 100)}%</span><input type="range" min={60} max={95} step={5} value={matching.fuzzy * 100} onChange={(e) => match({ fuzzy: Number(e.target.value) / 100 })} /></label>}
        </Group>
      )}
    </div>
  );
}
