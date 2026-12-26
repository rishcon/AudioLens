export const clock = (s: number) => {
  const t = Math.floor(s), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
export const megabytes = (b: number | null | undefined) => (b == null ? 'нет данных' : `${Math.round(b / 1048576)} МБ`);
export const percent = (x: number, digits = 1) => (Number.isFinite(x) ? `${(x * 100).toFixed(digits).replace('.', ',')}%` : '–');
export const number = (x: number | null, digits = 2) => (x === null || !Number.isFinite(x) ? '–' : x.toFixed(digits).replace('.', ','));
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
