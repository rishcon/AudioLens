import { useEffect, useState } from 'react';
import { megabytes } from '../app/format';
import { baseUrl, defaultThreads, maxThreads } from '../app/session';
import { command } from '../app/useSession';
import { loadModelList } from '../core/asr/registry';
import type { ModelDescriptor } from '../core/asr/types';
import { readPrefs, writePrefs, type Theme } from '../core/prefs';
import type { SessionState, Settings as Values } from '../core/session/types';
import { AutoChoice } from './AutoChoice';
import { Cell, Confirm, Field, Group, Segmented, Switch, applyTheme } from './kit';

const patch = (p: Partial<Values>) => command({ type: 'settings', patch: p });
const economy = Math.min(2, maxThreads);

export function LoadChoice({ state }: { state: SessionState }) {
  const t = state.settings.threads, mode = t === economy ? 'quiet' : t === defaultThreads() ? 'normal' : 'own';
  return <Segmented label="Нагрузка на компьютер" items={[['quiet', 'Экономно'], ['normal', 'Обычно'], ...(mode === 'own' ? [['own', 'Своя'] as const] : [])]} value={mode} onChange={(m) => { if (m !== 'own') patch({ threads: m === 'quiet' ? economy : defaultThreads() }); }} />;
}
export function ThemeChoice() {
  const [theme, setTheme] = useState<Theme>(readPrefs().theme);
  return <Segmented label="Оформление" items={[['auto', 'Как в системе'], ['light', 'Светлое'], ['dark', 'Тёмное']]} value={theme} onChange={(t) => { setTheme(t); writePrefs({ theme: t }); applyTheme(t); }} />;
}

export function Settings({ state, onSetup, onOpenFull }: { state: SessionState; onSetup(): void; onOpenFull?(): void }) {
  const { settings: s, engine } = state;
  const [models, setModels] = useState<ModelDescriptor[]>([]);
  const [asking, setAsking] = useState(false);
  useEffect(() => { void loadModelList(baseUrl).then(setModels); }, []);
  const model = models.find((m) => m.id === s.modelId);
  const limit = (v: string, max: number, key: 'maxQueue' | 'maxFileMb') => { const n = Math.round(Number(v)); if (n >= 1) patch({ [key]: Math.min(max, n) }); };
  return (
    <div className="stack">
      <Group title="Распознавание записей"><div className="cell"><AutoChoice state={state} /></div></Group>
      <Group title="Оформление"><div className="cell"><ThemeChoice /></div></Group>
      <Group title="Нагрузка на компьютер" note={`Экономный режим оставляет больше ресурсов другим программам. Меняется со следующей записи.`}>
        <div className="cell"><LoadChoice state={state} /></div>
        <label className="cell"><span>Потоки процессора: {s.threads}</span><input type="range" aria-label="Потоки процессора" min={1} max={self.crossOriginIsolated ? maxThreads : 1} value={s.threads} onChange={(e) => patch({ threads: Number(e.target.value) })} /></label>
      </Group>
      <Group title="Модель и текст" note={engine.state === 'ready' ? `Модель в памяти: ${megabytes(engine.wasmBytes)}` : engine.state === 'error' ? `Модель не загрузилась: ${engine.error}` : engine.state === 'loading' ? 'Модель загружается' : 'Модель загрузится при первом распознавании'}>
        {models.length > 1 ? <label className="cell"><span>Модель</span><select id="model" value={s.modelId} onChange={(e) => patch({ modelId: e.target.value })}>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label> : <Cell label="Модель">{model?.name}</Cell>}
        {model?.languageSelectable ? <label className="cell"><span>Язык</span><select value={s.language} onChange={(e) => patch({ language: e.target.value as Values['language'] })}><option value="auto">Определять</option><option value="ru">Русский</option><option value="kk">Казахский</option></select></label> : <Cell label="Языки">Русский и казахский</Cell>}
        <Switch label="Знаки препинания" checked={s.punctuation} onChange={(punctuation) => patch({ punctuation })} />
        <Switch label="Разделять говорящих" hint="Показывает разговор как диалог, работает немного дольше" checked={s.speakers} onChange={(speakers) => patch({ speakers })} />
      </Group>
      <Group title="Уведомления"><Switch label="Счётчик на значке" hint="Число новых совпадений, без текста" checked={s.notify} onChange={(notify) => patch({ notify })} /></Group>
      <Group title="Ограничения">
        <label className="cell"><span>Записей в очереди, не больше</span><Field inputMode="numeric" value={String(s.maxQueue)} onCommit={(v) => limit(v, 1000, 'maxQueue')} /></label>
        <label className="cell"><span>Размер записи с сайта, МБ</span><Field inputMode="numeric" value={String(s.maxFileMb)} onCommit={(v) => limit(v, 2000, 'maxFileMb')} /></label>
      </Group>
      <Group note="Тексты, совпадения и ключевые слова живут только в памяти и пропадают при закрытии браузера.">
        <Cell label="Пройти настройку заново" onClick={onSetup} />
        {onOpenFull && <Cell label="Проверка скорости и диагностика" onClick={onOpenFull} />}
        <Cell danger label="Очистить сессию" onClick={() => setAsking(true)} />
      </Group>
      {asking && <Confirm title="Очистить сессию?" text="Все записи, тексты, совпадения и ключевые слова удалятся из памяти. Вернуть их нельзя." action="Очистить" onConfirm={() => command({ type: 'clearSession' })} onClose={() => setAsking(false)} />}
    </div>
  );
}
