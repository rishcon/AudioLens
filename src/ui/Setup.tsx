import { ChevronLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { checkEnvironment, verifyModel, type Check } from '../app/checks';
import { baseUrl } from '../app/session';
import { loadModelList } from '../core/asr/registry';
import { writePrefs } from '../core/prefs';
import type { SessionState } from '../core/session/types';
import { AutoChoice } from './AutoChoice';
import { Cell, Group, Ring } from './kit';
import { Keywords } from './Keywords';
import { connectionText, recordsCount } from './labels';
import { LoadChoice, ThemeChoice } from './Settings';
import { ChannelChoice, Connect, hostOf } from './Source';

const steps = ['Проверка компьютера', 'Сайт с записями', 'Каналы', 'Как распознавать', 'Ключевые слова', 'Всё готово'] as const;

export function Setup({ state, onDone }: { state: SessionState; onDone(): void }) {
  const [step, setStep] = useState(0);
  const [checks, setChecks] = useState<Check[] | null>(null);
  useEffect(() => {
    void (async () => {
      const list = await checkEnvironment();
      const model = (await loadModelList(baseUrl)).find((m) => m.id === state.settings.modelId);
      list.push(model ? await verifyModel(model) : { name: 'Модель', ok: false, detail: 'Не найдена. Установите пакет заново' });
      setChecks(list);
    })().catch((e) => setChecks([{ name: 'Проверка', ok: false, detail: String(e) }]));
  }, []);
  const finish = () => { writePrefs({ onboarded: true }); onDone(); };
  const bad = checks?.filter((c) => c.ok === false) ?? [], connected = state.connection.state === 'connected';
  const s = state.settings;
  return (
    <div className="setup">
      <header>{step > 0 ? <button type="button" className="back" onClick={() => setStep(step - 1)}><ChevronLeft size={20} />Назад</button> : <span />}<button type="button" className="text-button" id="skip-setup" onClick={finish}>Пропустить</button></header>
      <div className="setup-body" key={step}>
        <p className="note">Шаг {step + 1} из {steps.length}</p><h1>{steps[step]}</h1>
        {step === 0 && (checks ? <>
          <p>{bad.length ? 'Есть проблемы, из-за которых распознавание может не работать.' : 'Всё нужное есть. Распознавание пойдёт прямо на этом компьютере, без интернета.'}</p>
          <Group>{checks.map((c) => <Cell key={c.name} label={c.name} hint={c.detail}><span className="mark" data-status={c.ok ? 'done' : c.ok === null ? 'awaiting' : 'error'}>{c.ok ? '✓' : c.ok === null ? '' : '!'}</span></Cell>)}</Group></>
          : <p className="loading"><Ring value={null} />Проверяем браузер и файлы модели</p>)}
        {step === 1 && <>
          {connected ? <><p>Расширение видит только эту вкладку. Когда вы уйдёте на другой сайт, доступ закончится.</p><Group><Cell label={hostOf(state)} hint={state.records.length ? `Найдено: ${recordsCount(state.records.length)}` : 'Записей пока не видно'}><span className="state" data-state="connected">{connectionText(state.connection)}</span></Cell></Group></>
            : <><p>Расширение не заглядывает в другие вкладки. Подключите ту, где открыты записи.</p><Connect /><p className="note">Можно подключить позже или открыть файл с компьютера.</p></>}</>}
        {step === 2 && <><p>Чтобы записи разных каналов не смешались, расширению нужно знать, какой канал открыт.</p><ChannelChoice state={state} /></>}
        {step === 3 && <><Group title="Нагрузка на компьютер" note="«Обычно» подходит большинству. «Экономно» оставляет больше ресурсов другим программам."><div className="cell"><LoadChoice state={state} /></div></Group>
          <Group title="Распознавание записей"><div className="cell"><AutoChoice state={state} /></div></Group>
          <Group title="Оформление"><div className="cell"><ThemeChoice /></div></Group></>}
        {step === 4 && <><p>Расширение отметит места, где прозвучали эти слова.</p><Keywords state={state} plain /></>}
        {step === 5 && <Group>
          <Cell label="Сайт">{connected ? hostOf(state) : 'Не подключён'}</Cell><Cell label="Канал">{s.channelRule ? 'Читается на сайте' : s.currentChannel ?? 'Не указан'}</Cell>
          <Cell label="Распознавание">{s.autoQueue ? 'Автоматически' : 'Вручную'}</Cell><Cell label="Ключевых слов">{state.triggers.length}</Cell></Group>}
      </div>
      <footer><button type="button" className="primary wide" disabled={step === 0 && !checks} onClick={() => (step === steps.length - 1 ? finish() : setStep(step + 1))}>{step === steps.length - 1 ? 'Начать работу' : step === 1 && !connected ? 'Продолжить без сайта' : 'Продолжить'}</button></footer>
    </div>
  );
}
