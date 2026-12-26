export type Mark = '' | '.' | ',' | '?';
/** Added after recognition, never changes the word itself: search always works on what was recognized. */
export interface WordNote { mark: Mark; upper: boolean; speaker: number | null }
