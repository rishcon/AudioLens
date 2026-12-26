import type { FoundAudio } from '../adapters/types';

/** Content script → host. */
export type FromPage =
  | { type: 'found'; items: FoundAudio[] }
  | { type: 'picked'; selector: string; sample: string }
  | { type: 'pickCancelled' }
  | { type: 'size'; request: number; bytes: number | null }
  | { type: 'part'; request: number; base64: string }
  | { type: 'end'; request: number }
  | { type: 'failed'; request: number; reason: 'http' | 'blocked' | 'size'; status?: number };

/** Host → content script. */
export type ToPage =
  | { type: 'fetch'; request: number; url: string; maxBytes: number }
  | { type: 'abort'; request: number }
  | { type: 'show'; url: string }
  | { type: 'pickChannel' }
  | { type: 'channelRule'; selector: string | null }
  | { type: 'seek'; url: string; time: number };

export const PAGE_PORT = 'audiolens-page';

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null);

/** The page side is not trusted: everything is checked and copied field by field. */
export function parseFromPage(raw: unknown): FromPage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  const request = Number.isInteger(m.request) ? (m.request as number) : -1;
  switch (m.type) {
    case 'found': {
      if (!Array.isArray(m.items) || m.items.length > 5000) return null;
      const items = m.items.flatMap((v: unknown): FoundAudio[] => {
        if (typeof v !== 'object' || v === null) return [];
        const i = v as Record<string, unknown>, url = str(i.url, 4096);
        if (!url || !/^(https?|blob|data|file):/i.test(url)) return [];
        return [{
          url, title: str(i.title, 300), caption: str(i.caption, 200), sourceId: str(i.sourceId, 200), channel: str(i.channel, 200), recordedAt: str(i.recordedAt, 60),
          duration: typeof i.duration === 'number' && i.duration > 0 && Number.isFinite(i.duration) ? i.duration : null,
        }];
      });
      return { type: 'found', items };
    }
    case 'pickCancelled': return { type: 'pickCancelled' };
    case 'picked': { const selector = str(m.selector, 1000), sample = str(m.sample, 200); return selector && sample ? { type: 'picked', selector, sample } : null; }
    case 'size': return request < 0 ? null : { type: 'size', request, bytes: typeof m.bytes === 'number' ? m.bytes : null };
    case 'part': { const base64 = str(m.base64, 2_000_000); return request < 0 || base64 === null ? null : { type: 'part', request, base64 }; }
    case 'end': return request < 0 ? null : { type: 'end', request };
    case 'failed': return request < 0 || !['http', 'blocked', 'size'].includes(m.reason as string) ? null
      : { type: 'failed', request, reason: m.reason as 'http', status: typeof m.status === 'number' ? m.status : undefined };
    default: return null;
  }
}
