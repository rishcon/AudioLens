/** What a site adapter reports about one recording. Null = the site gives no reliable value. */
export interface FoundAudio {
  /** Stable within the page: absolute URL of the audio. */
  url: string;
  title: string | null;
  /** What a person reads on the card of this recording. Shown as a caption, not claimed to be the title. */
  caption: string | null;
  sourceId: string | null;
  channel: string | null;
  recordedAt: string | null;
  duration: number | null;
}

/** Runs inside the page. Adding a site = one more adapter in `adapters/index.ts`. */
export interface SiteAdapter {
  id: string;
  matches(location: Location): boolean;
  scan(root: Document): FoundAudio[];
}
