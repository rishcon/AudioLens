import { AudioLines, Maximize2, PanelRight, Unplug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { message } from '../app/format';
import '../app/styles.css';
import { command, ready, useSession } from '../app/useSession';
import { Activity } from '../ui/Activity';
import { Cell, Group } from '../ui/kit';
import { connectionText, plural, recordsCount, unseenCount } from '../ui/labels';

function Popup() {
  const { state, error } = useSession();
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => { void chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => setTab(t ?? null)); }, []);
  if (!state) return error ? <p className="error">{error}</p> : null;
  // Opening the popup by the toolbar icon gives access to this one tab.
  const url = tab?.url && /^https?:/.test(tab.url) ? new URL(tab.url) : null;
  const c = state.connection, here = c.state === 'connected' && c.tabId === tab?.id && c.origin === url?.origin, title = tab?.title || url?.host || '';
  // The panel must be opened inside the click itself, before anything asynchronous.
  const panel = () => { if (tab) void chrome.sidePanel.open({ windowId: tab.windowId }).catch((e) => setProblem(message(e))); };
  async function capture() {
    try {
      await ready();
      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab!.id! });
      command({ type: 'capture', streamId, title });
    } catch (e) { setProblem(`Не удалось получить звук вкладки: ${message(e)}`); }
  }
  const unseen = unseenCount(state);
  return (
    <main className="popup-app">
      <header><span className="lamp" data-state={c.state} /><div><h1>{here || !url ? (c.state === 'none' ? 'AudioLens' : c.title || new URL(c.origin).host) : url.host}</h1>
        <p>{!url && c.state === 'connected' ? 'Подключён в другой вкладке' : !url ? 'Откройте сайт с записями и нажмите значок ещё раз' : here ? `${recordsCount(state.records.length)}${unseen ? `, ${plural(unseen, 'новое совпадение', 'новых совпадения', 'новых совпадений')}` : ''}` : c.state === 'none' || c.state === 'closed' ? 'Не подключён' : `${connectionText(c)}: ${new URL(c.origin).host}`}</p></div></header>
      {url && !here && <button type="button" id="connect" className="primary wide" onClick={() => { panel(); command({ type: 'connect', tabId: tab!.id!, origin: url.origin, title }); }}>Подключить</button>}
      <Activity state={state} onOpen={panel} />
      <Group>
        <Cell label={<><PanelRight size={18} strokeWidth={1.75} />Боковая панель</>} onClick={panel} />
        <Cell label={<><Maximize2 size={18} strokeWidth={1.75} />На весь экран</>} onClick={() => { void chrome.tabs.create({ url: chrome.runtime.getURL('app.html') }); }} />
      </Group>
      {(url || here) && <Group note={state.capturing ? undefined : 'Если записи на странице не нашлись: включите запись, и текст пойдёт по ходу речи.'}>
        {state.capturing ? <button type="button" id="stop-capture" className="cell" data-danger="true" onClick={() => command({ type: 'stopCapture' })}><span>Остановить запись звука</span></button>
          : <button type="button" id="capture" className="cell" onClick={capture}><span><AudioLines size={18} strokeWidth={1.75} />Слушать звук вкладки</span></button>}
        {here && <button type="button" id="disconnect" className="cell" data-danger="true" onClick={() => command({ type: 'disconnect' })}><span><Unplug size={18} strokeWidth={1.75} />Отключить сайт</span></button>}
      </Group>}
      {(problem || state.notice) && <p className="error" role="alert">{problem || state.notice}</p>}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Popup />);
