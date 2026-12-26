import type { Settings } from './session/types';

export type Theme = 'auto' | 'light' | 'dark';
/** How a transcript is laid out. */
export type View = 'text' | 'dialog' | 'time';
/** The only thing kept between launches: how the program is set up. Never recordings, texts, channels or keywords. */
export interface Prefs { onboarded: boolean; theme: Theme; view: View; settings: Partial<Pick<Settings, (typeof kept)[number]>> }

const KEY = 'audiolens-prefs';
const kept = ['modelId', 'threads', 'language', 'autoQueue', 'maxQueue', 'maxFileMb', 'matching', 'notify', 'punctuation', 'speakers'] as const;

export function readPrefs(): Prefs {
  const base: Prefs = { onboarded: false, theme: 'auto', view: 'text', settings: {} };
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return base; }
}
export function writePrefs(change: Partial<Prefs>): void { localStorage.setItem(KEY, JSON.stringify({ ...readPrefs(), ...change })); }
export function keepSettings(patch: Partial<Settings>): void {
  const picked = Object.fromEntries(kept.filter((k) => k in patch).map((k) => [k, patch[k]]));
  if (Object.keys(picked).length) writePrefs({ settings: { ...readPrefs().settings, ...picked } });
}
