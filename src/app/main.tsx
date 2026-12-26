import { AudioLines, Gauge, Hash, Settings2, Stethoscope, TextSearch, Type, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadModelList } from '../core/asr/registry';
import type { ModelDescriptor } from '../core/asr/types';
import { readPrefs } from '../core/prefs';
import { Activity } from '../ui/Activity';
import { Keywords } from '../ui/Keywords';
import { unseenCount } from '../ui/labels';
import { Matches } from '../ui/Matches';
import { Detail, RecordList, channelName, channelsOf, type Selection } from '../ui/Records';
import { Settings } from '../ui/Settings';
import { Setup } from '../ui/Setup';
import { SourceButton, SourceSheet } from '../ui/Source';
import { BenchmarkView } from './BenchmarkView';
import { DiagnosticsView } from './DiagnosticsView';
import { message } from './format';
import { EngineSession, baseUrl } from './session';
import { command, useSession } from './useSession';
import './styles.css';

type Tab = 'records' | 'matches' | 'keywords' | 'settings' | 'benchmark' | 'diagnostics';
const titles: Record<Tab, string> = { records: 'Записи', matches: 'Совпадения', keywords: 'Ключевые слова', settings: 'Настройки', benchmark: 'Сравнение моделей', diagnostics: 'Диагностика' };

function App({ state, error: hostError }: ReturnType<typeof useSession>) {
  const [tab, setTab] = useState<Tab>('records');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [channel, setChannel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState(false);
  const [setup, setSetup] = useState(!readPrefs().onboarded);
  const [models, setModels] = useState<ModelDescriptor[]>([]);
  const [error, setError] = useState('');
  const bench = useMemo(() => new EngineSession(), []);
  useEffect(() => { loadModelList(baseUrl).then(setModels, (e) => setError(message(e))); }, []);
  if (error || hostError) return <p className="error" role="alert">{error || hostError}</p>;
  if (!state) return null;
  if (setup) return <Setup state={state} onDone={() => setSetup(false)} />;
  const go = (t: Tab) => { if (!busy) { bench.close(); setTab(t); } };
  const open = (s: Selection) => { setSelection(s); go('records'); };
  const record = state.records.find((r) => r.id === selection?.id), channels = channelsOf(state.records), working = Boolean(state.active || state.queue.length);
  const name = (t: Tab) => (t === 'benchmark' && models.length === 1 ? 'Проверка скорости' : titles[t]);
  const item = (t: Tab, I: LucideIcon, badge = 0) => <button type="button" role="tab" aria-selected={tab === t && (t !== 'records' || channel === null)} disabled={busy && tab !== t} onClick={() => { if (t === 'records') setChannel(null); go(t); }}><I size={18} strokeWidth={1.75} /><span>{name(t)}</span>{badge ? <span className="badge">{badge}</span> : null}</button>;
  return (
    <div className="desktop" data-tab={tab}>
      <aside className="sidebar">
        <SourceButton state={state} onOpen={() => setSource(true)} />
        <nav role="tablist" aria-orientation="vertical">
          {item('records', AudioLines)}{item('matches', TextSearch, unseenCount(state))}{item('keywords', Type)}
          {channels.length > 0 && <h3>Каналы</h3>}
          {channels.map(([c, n]) => <button type="button" role="tab" key={c} aria-selected={tab === 'records' && channel === c} disabled={busy} onClick={() => { setChannel(c); go('records'); }}><Hash size={18} strokeWidth={1.75} /><span>{channelName(c)}</span><small>{n}</small></button>)}
          <span className="push" />
          {item('benchmark', Gauge)}{item('diagnostics', Stethoscope)}{item('settings', Settings2)}
        </nav>
        <Activity state={state} onOpen={(id) => open({ id, time: null })} />
      </aside>
      {tab === 'records' ? <>
        <section className="list-pane" data-hidden={Boolean(record)}><h1>{channel === null ? 'Записи' : channelName(channel)}</h1>
          {state.notice && <p className="notice" role="status">{state.notice}<button type="button" onClick={() => command({ type: 'dismissNotice' })}>Понятно</button></p>}
          <RecordList state={state} selected={record?.id ?? null} channel={channel} onSelect={setSelection} /></section>
        <main className="detail-pane">{record ? <Detail key={record.id} record={record} state={state} time={selection!.time} onBack={() => setSelection(null)} /> : <div className="welcome"><p>Выберите запись, чтобы прочитать текст</p></div>}</main>
      </> : (
        <main className="page"><h1>{name(tab)}</h1>
          {tab === 'matches' && <Matches state={state} onOpen={open} />}
          {tab === 'keywords' && <Keywords state={state} />}
          {tab === 'settings' && <Settings state={state} onSetup={() => setSetup(true)} />}
          {tab === 'diagnostics' && <DiagnosticsView models={models} state={state} />}
          {tab === 'benchmark' && (working && !busy ? <p>Сейчас распознаются записи. Сравнение откроется, когда очередь опустеет: вместе они исказят результат.</p>
            : models.length > 0 && <BenchmarkView models={models} session={bench} onBusy={(b) => { if (b) command({ type: 'releaseEngine' }); setBusy(b); }} />)}
        </main>
      )}
      {source && <SourceSheet state={state} onClose={() => setSource(false)} />}
    </div>
  );
}
function Root() { const s = useSession(); return <App key={s.state?.epoch} {...s} />; }
createRoot(document.getElementById('root')!).render(<Root />);
