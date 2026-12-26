export type ToBackground =
  | { to: 'background'; type: 'inject' | 'focus'; tabId: number }
  | { to: 'background'; type: 'badge'; text: string };

export type FromBackground =
  | { to: 'host'; type: 'closed' | 'loading' | 'injectFailed'; tabId: number }
  | { to: 'host'; type: 'loaded'; tabId: number; origin: string | null; title: string | null };
