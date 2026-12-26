import type { FoundAudio, SiteAdapter } from './types';

const AUDIO_LINK = /\.(wav|mp3|ogg|oga|opus|aac|m4a|flac|webm)(?:$|[?#])/i;
const text = (s: string | null | undefined) => s?.replace(/\s+/g, ' ').trim() || null;

const MEDIA = 'audio, video';
const DURATION = /^\d{1,2}:\d{2}(:\d{2})?$/;

/** The largest block that belongs to this one player; null when the page has a single player and no such block. */
function cardOf(el: Element): Element | null {
  const media = (e: Element) => e.querySelectorAll(MEDIA).length;
  let card: Element | null = null;
  for (let e = el.parentElement; e && e !== e.ownerDocument.body; e = e.parentElement) {
    if (media(e) > 1) return card;
    card = e;
  }
  return null;
}

/** First line a person sees on the card, except bare durations and button labels. */
function captionOf(el: Element): string | null {
  const card = cardOf(el);
  if (!card) return null;
  const walker = card.ownerDocument.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(), i = 0; n && i < 60; n = walker.nextNode(), i++) {
    const line = text(n.textContent), parent = n.parentElement;
    if (!line || line.length < 2 || DURATION.test(line) || !parent || parent.closest('button, [role="button"], script, style, audio, video')) continue;
    // A date and a time are often separate elements of one line.
    const whole = text(parent.parentElement !== card && parent.parentElement?.childElementCount && parent.parentElement.textContent!.length <= 60 ? parent.parentElement.textContent : line)!;
    const row = parent.closest('h1,h2,h3,h4,h5,h6');
    return (row ? text(row.textContent)! : /^[\d.\s:/-]+$/.test(whole) ? whole : line).slice(0, 120);
  }
  return null;
}

/** Only explicit markup is trusted. Nearby text is reported only as a caption. */
function describe(el: Element, url: string, duration: number | null): FoundAudio {
  const near = (name: string) => text(el.closest(`[${name}]`)?.getAttribute(name));
  const labelled = el.getAttribute('aria-labelledby');
  return {
    url, duration, caption: captionOf(el),
    title: text(el.getAttribute('title')) ?? text(el.getAttribute('aria-label'))
      ?? text(labelled ? el.ownerDocument.getElementById(labelled)?.textContent : null)
      ?? text(el.closest('figure')?.querySelector('figcaption')?.textContent) ?? near('data-title'),
    sourceId: near('data-recording-id') ?? near('data-id'),
    channel: near('data-channel'),
    recordedAt: near('data-recorded-at') ?? text(el.closest('[data-recording-id],figure')?.querySelector('time[datetime]')?.getAttribute('datetime')),
  };
}

export const genericAdapter: SiteAdapter = {
  id: 'generic',
  matches: () => true,
  scan(root) {
    const found = new Map<string, FoundAudio>();
    for (const el of root.querySelectorAll<HTMLMediaElement>(MEDIA)) {
      const url = el.currentSrc || el.src || el.querySelector('source')?.src;
      if (url) found.set(url, describe(el, url, Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null));
    }
    for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      if (AUDIO_LINK.test(a.href) && !found.has(a.href)) found.set(a.href, describe(a, a.href, null));
    }
    const items = [...found.values()], times = new Map<string, number>();
    for (const i of items) if (i.caption) times.set(i.caption, (times.get(i.caption) ?? 0) + 1);
    // The same words on every card ("Запись") do not tell recordings apart.
    for (const i of items) if (i.caption && times.get(i.caption)! > 1) i.caption = null;
    return items;
  },
};
