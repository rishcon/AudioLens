import type { AudioRecord, Connection, RecordStatus, SessionState } from '../core/session/types';

export const statusText: Record<RecordStatus, string> = {
  awaiting: 'Не распознана', queued: 'В очереди', preparing: 'Загружается', transcribing: 'Распознаётся', paused: 'На паузе',
  done: 'Готово', cancelled: 'Отменена', error: 'Не получилось распознать', unavailable: 'Запись недоступна',
};
const connectionStates: Record<Connection['state'], string> = {
  none: 'Сайт не подключён', connected: 'Подключено', waiting: 'Страница загружается', closed: 'Вкладка закрыта',
  left: 'Открыт другой сайт', unavailable: 'Нет доступа к странице',
};
export const connectionText = (c: Connection) => connectionStates[c.state];
export const recordNumber = (r: AudioRecord) => `Запись ${String(r.number).padStart(5, '0')}`;
export const recordTitle = (r: AudioRecord) => r.title ?? r.caption ?? recordNumber(r);
/** Where the shown name comes from: generated names are never presented as the site's. */
export const titleOrigin = (r: AudioRecord) => (r.title ? null : r.caption ? 'Название взято с карточки на странице' : 'Название присвоено расширением');
export const recordTime = (r: AudioRecord) => (r.recordedAt ? `Записано ${r.recordedAt.replace('T', ' ')}` : `Обнаружено в ${new Date(r.foundAt).toLocaleTimeString('ru-RU')}`);
export const unseenCount = (s: SessionState) => s.records.reduce((n, r) => n + r.matches.filter((m) => !m.seen).length, 0);

export function plural(n: number, one: string, few: string, many: string): string {
  const a = n % 10, b = n % 100;
  return `${n} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
}
export const recordsCount = (n: number) => plural(n, 'запись', 'записи', 'записей');
