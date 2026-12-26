import { Maximize2, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { command, useSession } from '../app/useSession';
import '../app/styles.css';
import { readPrefs } from '../core/prefs';
import { Activity } from '../ui/Activity';
import { IconButton, Segmented } from '../ui/kit';
import { Keywords } from '../ui/Keywords';
import { unseenCount } from '../ui/labels';
import { Matches } from '../ui/Matches';
import { Detail, RecordList, type Selection } from '../ui/Records';
import { Settings } from '../ui/Settings';
import { Setup } from '../ui/Setup';
import { SourceButton, SourceSheet } from '../ui/Source';

type Section = 'records' | 'matches' | 'keywords' | 'settings';

function Panel({ state, error }: ReturnType<typeof useSession>) {
  const [section, setSection] = useState<Section>('records');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [channel, setChannel] = useState<string | null>(null);
  const [source, setSource] = useState(false);
  const [setup, setSetup] = useState(!readPrefs().onboarded);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!state) return null;
  if (setup) return <Setup state={state} onDone={() => setSetup(false)} />;
  const record = state.records.find((r) => r.id === selection?.id);
  const full = () => { void chrome.tabs.create({ url: chrome.runtime.getURL('app.html') }); };
  const open = (s: Selection) => { setSelection(s); setSection('records'); };
  return (
    <div className="panel-app">
      {!(section === 'records' && record) && (
        <header className="top">
          <div><SourceButton state={state} onOpen={() => setSource(true)} /><IconButton icon={Maximize2} label="Открыть на весь экран" onClick={full} /><IconButton icon={Settings2} label="Настройки" aria-pressed={section === 'settings'} onClick={() => setSection(section === 'settings' ? 'records' : 'settings')} /></div>
          <Segmented tabs label="Разделы" items={[['records', 'Записи'], ['matches', 'Совпадения', unseenCount(state)], ['keywords', 'Слова']]} value={section as 'records'} onChange={(s) => { setSelection(null); setSection(s); }} />
        </header>
      )}
      <main key={record && section === 'records' ? record.id : section} data-push={Boolean(record && section === 'records')}>
        {state.notice && <p className="notice" role="status">{state.notice}<button type="button" onClick={() => command({ type: 'dismissNotice' })}>Понятно</button></p>}
        {section === 'records' && (record ? <Detail record={record} state={state} time={selection!.time} onBack={() => setSelection(null)} /> : <RecordList state={state} selected={null} channel={channel} onChannel={setChannel} onSelect={setSelection} />)}
        {section === 'matches' && <Matches state={state} onOpen={open} />}
        {section === 'keywords' && <Keywords state={state} />}
        {section === 'settings' && <Settings state={state} onSetup={() => setSetup(true)} onOpenFull={full} />}
      </main>
      <Activity state={state} onOpen={(id) => open({ id, time: null })} />
      {source && <SourceSheet state={state} onClose={() => setSource(false)} />}
    </div>
  );
}
function Root() { const s = useSession(); return <Panel key={s.state?.epoch} {...s} />; }
createRoot(document.getElementById('root')!).render(<Root />);
