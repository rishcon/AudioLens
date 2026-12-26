// Injected only into the tab the operator connected. Reads the page, never changes it.
import { adapterFor } from '../core/adapters';
import { pickChannel, readChannel } from './picker';
import { PAGE_PORT, type FromPage, type ToPage } from '../core/sources/pageProtocol';

const mark = '__audiolens';
const scope = globalThis as unknown as Record<string, (() => void) | undefined>;
scope[mark]?.(); // a previous copy of this script, if any, stops

const port = chrome.runtime.connect({ name: PAGE_PORT });
const adapter = adapterFor(location);
const jobs = new Map<number, AbortController>();
const send = (m: FromPage) => port.postMessage(m);

let channelSelector: string | null = null;
let stopPicking: (() => void) | undefined;
let last = '', timer: ReturnType<typeof setTimeout> | undefined;
function scan() {
  timer = undefined;
  const items = adapter.scan(document);
  const channel = channelSelector ? readChannel(document, channelSelector) : null;
  if (channel) for (const i of items) i.channel ??= channel;
  const key = JSON.stringify(items);
  if (key === last) return;
  last = key;
  send({ type: 'found', items });
}
const soon = () => { timer ??= setTimeout(scan, 300); };
const observer = new MutationObserver(soon);
observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src', 'href', 'title', 'data-channel', 'data-recording-id', 'data-id', 'data-title', 'class', 'aria-selected', 'aria-current', 'data-state'] });
const events = ['loadedmetadata', 'play'];
for (const e of events) document.addEventListener(e, soon, true);
scan();

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** `no-store`: the browser must not keep this copy on disk. Uses the page's own access: cookies and origin rules apply, nothing is bypassed. */
async function load(request: number, url: string, maxBytes: number) {
  const abort = new AbortController();
  jobs.set(request, abort);
  try {
    const r = await fetch(url, { signal: abort.signal, credentials: 'include', cache: 'no-store' });
    if (!r.ok) return send({ type: 'failed', request, reason: 'http', status: r.status });
    const total = Number(r.headers.get('content-length')) || null;
    if (total && total > maxBytes) { abort.abort(); return send({ type: 'failed', request, reason: 'size' }); }
    send({ type: 'size', request, bytes: total });
    let n = 0;
    const reader = r.body!.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > maxBytes) { abort.abort(); return send({ type: 'failed', request, reason: 'size' }); }
      for (let i = 0; i < value.length; i += 786432) send({ type: 'part', request, base64: base64(value.subarray(i, i + 786432)) });
    }
    send({ type: 'end', request });
  } catch { if (!abort.signal.aborted) send({ type: 'failed', request, reason: 'blocked' }); } finally { jobs.delete(request); }
}

port.onMessage.addListener((m: ToPage) => {
  if (m.type === 'fetch') void load(m.request, m.url, m.maxBytes);
  if (m.type === 'abort') jobs.get(m.request)?.abort();
  if (m.type === 'channelRule') { channelSelector = m.selector; soon(); }
  if (m.type === 'pickChannel' && window.top === window) { stopPicking?.(); stopPicking = pickChannel((r) => { stopPicking = undefined; send(r ? { type: 'picked', ...r } : { type: 'pickCancelled' }); }); }
  if (m.type === 'seek' || m.type === 'show') {
    const target = find(m.url);
    if (!target) return;
    highlight(target);
    if (m.type === 'seek' && target instanceof HTMLMediaElement) { target.currentTime = m.time; void target.play().catch(() => {}); }
  }
});
function find(url: string): Element | undefined {
  return [...document.querySelectorAll<HTMLMediaElement>('audio, video')].find((e) => (e.currentSrc || e.src || e.querySelector('source')?.src) === url)
    ?? [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].find((a) => a.href === url);
}
/** Outlines the card for a moment. An animation leaves no trace in the page's own styles. */
function highlight(el: Element) {
  let card = el;
  while (card.parentElement && card.parentElement !== document.body && card.parentElement.querySelectorAll('audio, video').length <= 1) card = card.parentElement;
  if (!card.getClientRects().length) return;
  card.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  card.animate([{ outline: '3px solid #0a84ff', outlineOffset: '3px' }, { outline: '3px solid #0a84ff', outlineOffset: '3px', offset: 0.8 }, { outline: '3px solid transparent', outlineOffset: '3px' }], { duration: 2400 });
}
function stop() {
  stopPicking?.();
  observer.disconnect();
  if (timer) clearTimeout(timer);
  for (const e of events) document.removeEventListener(e, soon, true);
  for (const j of jobs.values()) j.abort();
  port.disconnect();
}
port.onDisconnect.addListener(stop);
scope[mark] = stop;
