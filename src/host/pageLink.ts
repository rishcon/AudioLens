import type { Sound } from '../core/audio/source';
import type { FoundAudio } from '../core/adapters/types';
import { PAGE_PORT, parseFromPage, type ToPage } from '../core/sources/pageProtocol';
import { Interrupted, Unavailable } from '../core/session/session';

interface Job { left: number; port: chrome.runtime.Port; parts: Uint8Array<ArrayBuffer>[]; resolve(b: Sound): void; reject(e: Error): void }

const TOO_BIG = 'Файл больше разрешённого размера. Лимит можно изменить в настройках.';
const NO_ACCESS = 'Сайт не отдаёт этот звук расширению. Включите запись на сайте и выберите «Слушать звук вкладки».';

/** Connection with the scripts of the connected tab (one per accessible frame). Any other tab is refused. */
export class PageLink {
  private tab: { id: number; origin: string } | null = null;
  private readonly frames = new Map<chrome.runtime.Port, FoundAudio[]>();
  private readonly jobs = new Map<number, Job>();
  private next = 0;

  private rule: string | null = null;

  constructor(private readonly onFound: (items: FoundAudio[]) => void, private readonly onPicked: (rule: { selector: string; sample: string } | null) => void) {
    chrome.runtime.onConnect.addListener((port) => this.accept(port));
  }

  attach(id: number, origin: string): void { this.detach(); this.tab = { id, origin }; }

  detach(): void {
    this.tab = null;
    for (const p of [...this.frames.keys()]) { p.disconnect(); this.gone(p); }
  }

  private accept(port: chrome.runtime.Port): void {
    if (port.name !== PAGE_PORT) return;
    const s = port.sender;
    if (!this.tab || s?.id !== chrome.runtime.id || s.tab?.id !== this.tab.id || s.origin !== this.tab.origin) return port.disconnect();
    this.frames.set(port, []);
    if (this.rule) port.postMessage({ type: 'channelRule', selector: this.rule } satisfies ToPage);
    port.onMessage.addListener((raw) => this.receive(port, raw));
    port.onDisconnect.addListener(() => this.gone(port));
  }

  private gone(port: chrome.runtime.Port): void {
    if (!this.frames.delete(port)) return;
    for (const [id, j] of this.jobs) if (j.port === port) { this.jobs.delete(id); j.reject(new Interrupted('Страница закрылась или обновилась до окончания загрузки. Повторите обработку.')); }
    if (this.tab) this.report();
  }

  private report(): void { this.onFound([...this.frames.values()].flat()); }

  private receive(port: chrome.runtime.Port, raw: unknown): void {
    if (!this.frames.has(port)) return;
    const m = parseFromPage(raw);
    if (!m) return;
    if (m.type === 'found') { this.frames.set(port, m.items); return this.report(); }
    if (m.type === 'pickCancelled') return this.onPicked(null);
    if (m.type === 'picked') return port.sender?.frameId === 0 ? this.onPicked({ selector: m.selector, sample: m.sample }) : undefined;
    const job = this.jobs.get(m.request);
    if (!job || job.port !== port) return;
    if (m.type === 'part') {
      const bytes = Uint8Array.from(atob(m.base64), (c) => c.charCodeAt(0));
      job.left -= bytes.length;
      if (job.left >= 0) return void job.parts.push(bytes);
      this.jobs.delete(m.request);
      port.postMessage({ type: 'abort', request: m.request } satisfies ToPage);
      job.reject(new Unavailable(TOO_BIG));
    }
    if (m.type === 'end') { this.jobs.delete(m.request); job.resolve(job.parts); }
    if (m.type === 'failed') {
      this.jobs.delete(m.request);
      job.reject(new Unavailable(m.reason === 'size' ? TOO_BIG
        : m.reason === 'http' ? `Сайт ответил ошибкой ${m.status}. Проверьте, что запись открывается на сайте.` : NO_ACCESS));
    }
  }

  private portFor(url: string): chrome.runtime.Port | undefined {
    for (const [port, items] of this.frames) if (items.some((i) => i.url === url)) return port;
    // A page may already show another recording; ordinary addresses can still be loaded.
    return /^https?:/i.test(url) ? [...this.frames.keys()].find((p) => p.sender?.frameId === 0) : undefined;
  }

  fetch(url: string, maxBytes: number): { result: Promise<Sound>; abort(): void } {
    const port = this.portFor(url), request = this.next++;
    if (!port) return { result: Promise.reject(new Unavailable('Этой записи больше нет на странице.')), abort() {} };
    const result = new Promise<Sound>((resolve, reject) => { this.jobs.set(request, { left: maxBytes, port, parts: [], resolve, reject }); });
    port.postMessage({ type: 'fetch', request, url, maxBytes } satisfies ToPage);
    return {
      result,
      abort: () => { const j = this.jobs.get(request); if (!j) return; this.jobs.delete(request); port.postMessage({ type: 'abort', request } satisfies ToPage); j.reject(new Error('Отменено')); },
    };
  }

  show(url: string): void { this.portFor(url)?.postMessage({ type: 'show', url } satisfies ToPage); }

  pickChannel(): boolean {
    const top = [...this.frames.keys()].find((p) => p.sender?.frameId === 0);
    top?.postMessage({ type: 'pickChannel' } satisfies ToPage);
    return Boolean(top);
  }

  setRule(selector: string | null): void {
    if (selector === this.rule) return;
    this.rule = selector;
    for (const p of this.frames.keys()) p.postMessage({ type: 'channelRule', selector } satisfies ToPage);
  }

  seek(url: string, time: number): void { this.portFor(url)?.postMessage({ type: 'seek', url, time } satisfies ToPage); }
}
