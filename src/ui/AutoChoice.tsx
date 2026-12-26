import { command } from '../app/useSession';
import type { SessionState } from '../core/session/types';
import { Segmented } from './kit';

/** Who starts recognition: the operator or the extension itself. Shown wherever recordings are. */
export function AutoChoice({ state, hint = true }: { state: SessionState; hint?: boolean }) {
  const auto = state.settings.autoQueue;
  return (
    <div className="auto-choice" id="auto-choice">
      <Segmented label="Как распознавать записи" items={[['manual', 'Вручную'], ['auto', 'Автоматически']]} value={auto ? 'auto' : 'manual'} onChange={(v) => command({ type: 'settings', patch: { autoQueue: v === 'auto' } })} />
      {hint && <p className="note">{auto ? 'Записи с подключённого сайта распознаются сами, новые в первую очередь.' : 'Записи ждут, пока вы нажмёте «Распознать».'}</p>}
    </div>
  );
}
