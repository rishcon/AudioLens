import { useState } from 'react';
import type { ModelDescriptor } from '../core/asr/types';
import { makePlan, type PlanSize } from '../core/bench/plan';
import type { BenchData, BenchReport, ItemResult, KeywordMode } from '../core/bench/types';
import { megabytes, message, number, percent } from './format';
import { baseUrl, defaultThreads, maxThreads, measurePageMemory, threadsAvailable, type EngineSession } from './session';

interface Run { model: string; modelId: string; threads: number; plan: PlanSize; loadMs: number; pageBytes: number | null; report: BenchReport; items: ItemResult[] }
declare global { interface Window { audiolensRuns?: Run[] } }

const plans: [PlanSize, string][] = [
  ['speed', 'Быстрая проверка скорости'], ['sample', 'Точность, сокращённая'], ['accuracy', 'Точность, шум и ключевые слова'], ['long', 'Длинные записи, 4 × 5 минут'], ['cuts', 'Разрезы внутри речи'], ['hour', 'Запись на час'],
];
const modes: [KeywordMode, string][] = [['exact', 'точно'], ['forms', '+ окончания'], ['fuzzy', '+ похожие']];

interface Props { models: ModelDescriptor[]; session: EngineSession; onBusy(busy: boolean): void }

export function BenchmarkView({ models, session, onBusy }: Props) {
  const [chosen, setChosen] = useState<string[]>([models[0]!.id]);
  const [plan, setPlan] = useState<PlanSize>('speed');
  const [threads, setThreads] = useState(defaultThreads);
  const [runs, setRuns] = useState<Run[]>(window.audiolensRuns ?? []);
  const [state, setState] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');

  async function runOne(model: ModelDescriptor, data: BenchData): Promise<Run> {
    // Always a fresh worker, so that memory and load time are comparable.
    session.close();
    setState(`${model.name}: загрузка`);
    const loaded = (await session.load(model, threads))!;
    const items: ItemResult[] = [];
    const report = await new Promise<BenchReport>((resolve, reject) => {
      session.onReply = (r) => {
        if (r.type === 'benchItem') { items.push(r.result); setState(`${model.name}: ${r.done} из ${r.total}`); }
        if (r.type === 'benchDone') resolve(r.report);
        if (r.type === 'cancelled') reject(new Error('Проверка остановлена'));
        if (r.type === 'error') reject(new Error(`${model.name}: ${r.message}`));
      };
      session.send({ type: 'benchmark', items: data.items, plan: makePlan(plan, data, `${baseUrl}bench/`), language: 'auto' });
    });
    setState(`${model.name}: распознавание закончено, браузер измеряет память (до минуты)`);
    return { model: model.name, modelId: model.id, threads, plan, loadMs: loaded.loadMs, pageBytes: await measurePageMemory(), report, items };
  }

  async function start() {
    setRunning(true); onBusy(true); setError('');
    try {
      const data: BenchData = await (await fetch(`${baseUrl}bench/bench.json`)).json();
      for (const id of chosen) {
        const run = await runOne(models.find((m) => m.id === id)!, data);
        window.audiolensRuns = [...(window.audiolensRuns ?? []), run];
        setRuns(window.audiolensRuns);
      }
    } catch (e) { setError(message(e)); }
    setState(''); setRunning(false); onBusy(false);
  }

  function save() {
    const blob = new Blob([JSON.stringify({ created: new Date().toISOString(), userAgent: navigator.userAgent, logicalProcessors: maxThreads, runs }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'audiolens-benchmark.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const tested = runs.flatMap((r) => r.report.conditions.map((c) => ({ r, c })));
  const long = runs.flatMap((r) => r.report.long.map((l) => ({ r, l })));
  return (
    <div className="columns" data-status={running ? 'running' : error ? 'error' : runs.length ? 'done' : 'idle'}>
      <aside>
        <section>
          <fieldset disabled={running}><legend>Модели</legend>
            {models.map((m) => (
              <label key={m.id} className="check"><input type="checkbox" value={m.id} checked={chosen.includes(m.id)}
                onChange={(e) => setChosen(e.target.checked ? [...chosen, m.id] : chosen.filter((x) => x !== m.id))} /> {m.name}</label>
            ))}
          </fieldset>
          <label>Проверка
            <select id="plan" value={plan} disabled={running} onChange={(e) => setPlan(e.target.value as PlanSize)}>{plans.map(([id, t]) => <option key={id} value={id}>{t}</option>)}</select>
          </label>
          <label>Потоки процессора: {threads}
            <input id="threads" type="range" min={1} max={threadsAvailable() ? maxThreads : 1} value={threads} disabled={running} onChange={(e) => setThreads(Number(e.target.value))} />
          </label>
          <div className="actions">
            {running ? <button onClick={() => session.send({ type: 'cancel' })}>Остановить</button>
              : <button id="bench-start" className="primary" disabled={!chosen.length} onClick={start}>Проверить</button>}
            {runs.length > 0 && !running && <button onClick={save}>Сохранить отчёт</button>}
          </div>
        </section>
        <p className="hint">Все числа измеряются на этом компьютере. Тестовые записи открытые: FLEURS и Kazakh Code-Switching ASR Benchmark (CC-BY-4.0). Не запускайте тяжёлые программы во время проверки.</p>
      </aside>
      <article>
        {state && <div className="status" aria-live="polite"><strong>{state}</strong></div>}
        {error && <p className="error" role="alert">{error}</p>}
        {!runs.length && !running && <p className="hint">Выберите модели и запустите проверку.</p>}
        {runs.length > 0 && (
          <section className="table"><h2>Скорость и память</h2>
            <table><thead><tr><th>Модель</th><th>Проверка</th><th>Потоки</th><th>Загрузка</th><th>RTF</th><th>Память модели</th><th>Память страницы</th></tr></thead>
              <tbody>{runs.map((r, i) => {
                const parts = [...r.report.conditions, ...r.report.long], s = parts.reduce((n, c) => n + c.seconds, 0);
                return <tr key={i}><td>{r.model}</td><td>{plans.find(([p]) => p === r.plan)![1]}</td><td>{r.threads}</td><td>{number(r.loadMs / 1000, 1)} с</td><td>{number(parts.reduce((n, c) => n + c.rtf * c.seconds, 0) / s, 3)}</td><td>{megabytes(r.report.wasmBytes)}</td><td>{megabytes(r.pageBytes)}</td></tr>;
              })}</tbody></table></section>
        )}
        {tested.length > 0 && (
          <section className="table"><h2>Точность</h2>
            <table><thead><tr><th>Модель</th><th>Набор</th><th>WER</th><th>CER</th>{modes.map(([m, t]) => <th key={m}>Пропуски, {t}</th>)}{modes.map(([m, t]) => <th key={m}>Ложные, {t}</th>)}</tr></thead>
              <tbody>{tested.map(({ r, c }, i) => (
                <tr key={i}><td>{r.model}</td><td>{c.label} ({c.clips})</td><td>{percent(c.wer)}</td><td>{percent(c.cer)}</td>
                  {modes.map(([m]) => <td key={m}>{c.keywords[m].missed} из {c.keywords[m].expected}</td>)}
                  {modes.map(([m]) => <td key={m}>{c.keywords[m].false} из {c.keywords[m].reported}</td>)}</tr>
              ))}</tbody></table>
            <p className="hint">Пропуски: слово сказано, но не найдено. Ложные: сообщено о слове, которого в эталоне нет.</p></section>
        )}
        {long.length > 0 && (
          <section className="table"><h2>Длинные записи</h2>
            <table><thead><tr><th>Модель</th><th>Запись</th><th>Минут</th><th>WER целиком</th><th>WER по частям</th><th>Повторы</th><th>Разрезы внутри речи</th><th>Ошибки у разрезов</th><th>Сдвиг начала, медиана / 90%</th></tr></thead>
              <tbody>{long.map(({ r, l }, i) => (
                <tr key={i}><td>{r.model}</td><td>{l.label}</td><td>{number(l.seconds / 60, 1)}</td><td>{percent(l.wer)}</td><td>{percent(l.werSeparate)}</td><td>{l.duplicates}</td><td>{l.overlappedChunks}</td><td>{l.seamErrors} из {l.seamWords}</td><td>{number(l.startErrorMedian)} / {number(l.startErrorP90)} с</td></tr>
              ))}</tbody></table></section>
        )}
      </article>
    </div>
  );
}
