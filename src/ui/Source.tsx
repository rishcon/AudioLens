import { Crosshair, Globe } from 'lucide-react';
import { command } from '../app/useSession';
import type { SessionState } from '../core/session/types';
import { AutoChoice } from './AutoChoice';
import { Cell, Field, Group, Sheet } from './kit';
import { connectionText } from './labels';

export const hostOf = (s: SessionState) => (s.connection.state === 'none' ? null : new URL(s.connection.origin).host);

export function SourceButton({ state, onOpen }: { state: SessionState; onOpen(): void }) {
  const c = state.connection;
  return (
    <button type="button" className="source-button" data-state={c.state} onClick={onOpen}>
      <span className="lamp" /><span><b>{hostOf(state) ?? 'Сайт не подключён'}</b><small>{c.state === 'connected' ? (c.title || connectionText(c)) : c.state === 'none' ? 'Как подключить' : connectionText(c)}</small></span>
    </button>
  );
}

export function ChannelChoice({ state }: { state: SessionState }) {
  const s = state.settings, connected = state.connection.state === 'connected';
  return (
    <Group title="Канал" note={s.channelRule ? 'Название читается с этого места страницы. Если выбрано не то, укажите заново.' : 'Щёлкните один раз по названию открытого канала на сайте. Дальше расширение будет читать его само.'}>
      <Cell label={state.picking ? 'Щёлкните по названию на сайте' : s.channelRule ? 'Указать другое место' : 'Показать название на сайте'} hint={s.channelRule ? `Сейчас: ${s.channelRule.sample}` : connected ? undefined : 'Сначала подключите сайт'} onClick={connected ? () => command({ type: 'pickChannel' }) : undefined}><Crosshair size={18} strokeWidth={1.75} /></Cell>
      {s.channelRule && <Cell danger label="Не читать канал со страницы" onClick={() => command({ type: 'settings', patch: { channelRule: null } })} />}
      {!s.channelRule && <label className="cell"><span>Или впишите вручную</span><Field id="current-channel" aria-label="Открытый канал" placeholder="Не указан" value={s.currentChannel ?? ''} onCommit={(v) => command({ type: 'settings', patch: { currentChannel: v || null } })} /></label>}
    </Group>
  );
}

export function SourceSheet({ state, onClose }: { state: SessionState; onClose(): void }) {
  const c = state.connection, live = c.state === 'connected' || c.state === 'waiting';
  return (
    <Sheet title="Источник записей" onClose={onClose}>
      {c.state !== 'none' && (
        <Group><Cell label={c.title || hostOf(state)} hint={c.origin}><span className="state" data-state={c.state}>{connectionText(c)}</span></Cell>
          {live && <Cell danger label="Отключить сайт" onClick={() => command({ type: 'disconnect' })} />}</Group>
      )}
      {!live && <Connect />}
      {live && <ChannelChoice state={state} />}
      {live && <Group title="Распознавание записей"><div className="cell"><AutoChoice state={state} /></div></Group>}
    </Sheet>
  );
}

export function Connect() {
  return (
    <ol className="howto">
      <li><Globe size={18} strokeWidth={1.75} />Откройте вкладку с записями</li>
      <li><img src="./icons/48.png" alt="" width={18} height={18} />Нажмите значок AudioLens справа от адресной строки</li>
      <li><span className="step-dot" />Выберите «Подключить»</li>
    </ol>
  );
}
