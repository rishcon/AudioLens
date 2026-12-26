import { useEffect, useState } from 'react';
import type { ModelDescriptor } from '../core/asr/types';
import type { SessionState } from '../core/session/types';
import { measuredRtf } from '../ui/Activity';
import { Cell, Group } from '../ui/kit';
import { connectionText, recordsCount } from '../ui/labels';
import { clock, megabytes, number } from './format';
import { loadHelperList } from '../core/asr/registry';
import { baseUrl } from './session';
import { checkEnvironment, verifyModel, type Check } from './checks';

export function DiagnosticsView({ models, state }: { models: ModelDescriptor[]; state: SessionState }) {
  const [checks, setChecks] = useState<Check[]>([]);
  const [files, setFiles] = useState<Check[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void checkEnvironment().then(setChecks); }, []);
  const { engine } = state, rtf = measuredRtf(state), done = state.records.filter((r) => r.status === 'done');
  const waiting = state.queue.map((id) => state.records.find((r) => r.id === id)?.duration ?? null), unknown = waiting.filter((d) => d === null).length;
  async function checkFiles() {
    setBusy(true); setFiles([]);
    for (const m of [...models, ...(await loadHelperList(baseUrl))]) { const c = await verifyModel(m); setFiles((old) => [...old, c]); }
    setBusy(false);
  }
  const row = (c: Check) => <div className="check-row" data-ok={String(c.ok)} key={c.name}><Cell label={c.name} hint={c.detail}><span>{c.ok ? 'В порядке' : c.ok === null ? 'Нет' : 'Проблема'}</span></Cell></div>;
  return (
    <div className="stack single" data-status={busy ? 'running' : 'done'}>
      <Group title="Сейчас" note="Показаны только измеренные значения. Загрузку процессора браузер расширениям не сообщает.">
        <Cell label="Источник">{connectionText(state.connection)}</Cell>
        <Cell label="Модуль распознавания" hint={engine.error ?? undefined}>{{ off: 'Ещё не запускался', loading: 'Загружается', ready: 'Работает', error: 'Ошибка' }[engine.state]}</Cell>
        <Cell label="Модель">{engine.model ?? 'Не загружена'}</Cell>
        <Cell label="Вычисления">Процессор, потоков: {state.settings.threads}</Cell>
        <Cell label="Модели в памяти">{engine.wasmBytes ? megabytes(engine.wasmBytes) : 'Нет'}</Cell>
        <Cell label="Звук текущей записи в памяти">{state.audioBytes >= 1048576 ? megabytes(state.audioBytes) : state.audioBytes ? 'Меньше 1 МБ' : 'Нет'}</Cell>
        <Cell label="Скорость">{rtf ? `в ${number(1 / rtf, 1)} раз быстрее звука` : 'Ещё не измерена'}</Cell>
        <Cell label="Очередь" hint={unknown ? `Длительность неизвестна у ${unknown}` : undefined}>{state.queue.length ? `${recordsCount(state.queue.length)}${unknown < waiting.length ? `, ${clock(waiting.reduce((n: number, d) => n + (d ?? 0), 0))}` : ''}` : 'Пуста'}</Cell>
        <Cell label="Распознано">{recordsCount(done.length)}, {clock(done.reduce((n, r) => n + (r.timings?.audioSeconds ?? 0), 0))}</Cell>
        <Cell label="Не получилось">{recordsCount(state.records.filter((r) => r.status === 'error' || r.status === 'unavailable').length)}</Cell>
        <Cell label="Совпадений">{state.records.reduce((n, r) => n + r.matches.length, 0)}</Cell>
      </Group>
      <Group title="Компьютер и браузер">{checks.map(row)}</Group>
      <Group title="Файлы моделей" note="Проверка сверяет контрольные суммы файлов.">{files.map(row)}<div className="cell"><button type="button" id="verify" disabled={busy} onClick={checkFiles}>{busy ? 'Проверяется' : 'Проверить целостность'}</button></div></Group>
    </div>
  );
}
