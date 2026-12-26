import type { BenchData, BenchPlan, Condition, LongTest } from './types';

const LANG = { ru: 'Русский', kk: 'Казахский', mixed: 'Смешанная речь' } as const;

export type PlanSize = 'speed' | 'sample' | 'accuracy' | 'long' | 'cuts' | 'hour';

const clean = (limit: number): Condition[] => (['ru', 'kk', 'mixed'] as const).map((set) => ({ id: `${set}-clean`, label: LANG[set], set, noise: 'none', snrDb: 0, limit }));
const noisy = (limit: number): Condition[] => (['ru', 'kk'] as const).flatMap((set) => [
  { id: `${set}-pink5`, label: `${LANG[set]}, шум 5 дБ`, set, noise: 'pink' as const, snrDb: 5, limit },
  { id: `${set}-babble10`, label: `${LANG[set]}, голоса на фоне 10 дБ`, set, noise: 'babble' as const, snrDb: 10, limit },
]);
const long = (seconds: number): LongTest[] => [
  { id: 'ru-pauses', label: 'Русский, с паузами', set: 'ru', gaps: 'pauses', seconds },
  { id: 'kk-tight', label: 'Казахский, без пауз', set: 'kk', gaps: 'none', seconds },
  { id: 'ru-forced', label: 'Русский, разрезы посреди слов', set: 'ru', gaps: 'forced', seconds },
  { id: 'kk-forced', label: 'Казахский, разрезы посреди слов', set: 'kk', gaps: 'forced', seconds },
];

export function makePlan(size: PlanSize, data: BenchData, baseUrl: string): BenchPlan {
  const base = { keywords: data.keywords, baseUrl, long: [] as LongTest[], conditions: [] as Condition[] };
  switch (size) {
    case 'speed': return { ...base, conditions: clean(4) };
    case 'sample': return { ...base, conditions: clean(8) };
    case 'accuracy': return { ...base, conditions: [...clean(1000), ...noisy(20)] };
    case 'long': return { ...base, long: long(300) };
    case 'cuts': return { ...base, long: long(150).slice(2) };
    case 'hour': return { ...base, long: [{ ...long(3600)[0]!, id: 'ru-hour' }] };
  }
}
