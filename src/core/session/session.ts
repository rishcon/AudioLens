import type { Sound } from '../audio/source';
import { shown } from '../annotate/annotate';
import type { WordNote } from '../annotate/types';
import type { FoundAudio } from '../adapters/types';
import type { LanguageChoice } from '../asr/types';
import { Cancelled, type Segment, type Timings } from '../pipeline';
import { findMatches } from '../triggers/matcher';
import type { AudioRecord, Command, Connection, HostEvent, SessionState, Settings } from './types';

export interface JobEvents {
  engine(patch: Partial<SessionState['engine']>): void;
  opened(duration: number | null): void;
  segment(segment: Segment, trimPrevious: number): void;
  notes(notes: WordNote[]): void;
  /** Punctuation or speakers could not be prepared; the text itself is fine. */
  extrasFailed(): void;
  progress(processed: number, timings: Timings, wasmBytes: number): void;
}
/** Everything the session needs from the browser; tests replace it. */
export interface Ports {
  /** `null` audio = live capture. Rejects with Cancelled after cancel(). */
  run(audio: Sound | null, settings: Settings, language: LanguageChoice, events: JobEvents): Promise<Timings>;
  control(action: 'pause' | 'resume' | 'cancel' | 'release'): void;
  fetch(url: string, maxBytes: number): { result: Promise<Sound>; abort(): void };
  seek(url: string, time: number): void;
  show(url: string): void;
  emit(event: HostEvent): void;
  now(): number;
}
export class Unavailable extends Error {}
/** The page was reloaded while it was sending the sound: worth one more try. */
export class Interrupted extends Unavailable {}
/** If the page stays silent this long after a reload, recordings are tried anyway. */
const PAGE_WAIT = 5000;

const words = (segments: Segment[]) => segments.flatMap((s) => s.words);

/** The whole working session. Lives in memory only and dies with the document that holds it. */
export class Session {
  readonly state: SessionState;
  private readonly transcripts = new Map<string, Segment[]>();
  private readonly files = new Map<string, File>();
  private readonly watched = new Set<string>();
  private readonly dirty = new Set<string>();
  /** Site URL → record: the register of recordings already seen in this session. */
  private readonly known = new Map<string, string>();
  private readonly seen = new Set<string>();
  /** Automatic mode: recordings that did not fit into the queue yet. */
  private readonly later = new Set<string>();
  private readonly retried = new Set<string>();
  /** The page has answered since it was opened or reloaded; before that sound cannot be asked for. */
  private pageReady = false;
  private pageTimer: ReturnType<typeof setTimeout> | undefined;
  private counter = 0;
  private generation = 0;
  private abortFetch: (() => void) | null = null;
  private stopReason: 'cancel' | 'requeue' | 'remove' | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly ports: Ports, settings: Settings) {
    this.state = {
      connection: { state: 'none' }, records: [], queue: [], active: null, paused: false, capturing: null,
      engine: { state: 'off', model: null, wasmBytes: 0, loadMs: null, error: null }, settings, triggers: [], notice: null, picking: false, epoch: 0, audioBytes: 0,
    };
  }

  transcript(id: string): Segment[] { return this.transcripts.get(id) ?? []; }
  record(id: string): AudioRecord | undefined { return this.state.records.find((r) => r.id === id); }

  private changed(id?: string): void {
    if (id) this.dirty.add(id);
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.ports.emit({ type: 'state', state: this.state });
      for (const d of this.dirty) if (this.watched.has(d)) this.ports.emit({ type: 'transcript', id: d, segments: this.transcript(d), file: this.files.get(d) ?? null });
      this.dirty.clear();
    }, 100);
  }

  picked(rule: { selector: string; sample: string } | null): void {
    this.state.picking = false;
    if (rule) this.state.settings.channelRule = rule;
    this.changed();
  }
  startPicking(): void { this.state.picking = true; this.changed(); }

  setConnection(connection: Connection): void {
    this.state.picking = false;
    this.state.connection = connection;
    if (connection.state !== 'connected') for (const r of this.state.records) r.onPage = false;
    this.awaitPage();
    this.changed();
    this.pump();
  }

  private awaitPage(): void {
    this.pageReady = false;
    clearTimeout(this.pageTimer);
    this.pageTimer = setTimeout(() => { this.pageReady = true; this.pump(); }, PAGE_WAIT);
  }

  /** `items` is everything currently on the page. */
  found(items: FoundAudio[]): void {
    const present = new Set(items.map((i) => i.url));
    for (const r of this.state.records) if (r.kind === 'page') r.onPage = present.has(r.url!);
    const added: string[] = [], firstLook = !this.state.records.some((r) => r.kind === 'page');
    this.pageReady = true;
    let previous: AudioRecord | undefined;
    for (const [i, item] of items.entries()) {
      const old = this.record(this.known.get(item.url) ?? '');
      if (old) {
        // The channel stays as it was when the recording was found.
        old.duration ??= item.duration; old.title ??= item.title; old.caption = item.caption ?? old.caption;
        // An unknown channel may become known; a known one never changes.
        if (!old.channel && item.channel) { old.channel = item.channel; old.channelFrom = 'site'; this.match(old); }
        previous = old;
        continue;
      }
      if (this.known.has(item.url)) continue; // removed by the operator
      const channel = item.channel ?? this.state.settings.currentChannel;
      const r = this.add('page', { ...item, channel, channelFrom: item.channel ? 'site' : channel ? 'operator' : null, onPage: true });
      this.known.set(item.url, r.id);
      // Keep the order of the page: next to its neighbours there.
      const list = this.state.records;
      list.splice(list.indexOf(r), 1);
      const next = previous ? undefined : items.slice(i + 1).map((n) => this.record(this.known.get(n.url) ?? '')).find(Boolean);
      list.splice(previous ? list.indexOf(previous) + 1 : next ? list.indexOf(next) : 0, 0, r);
      previous = r;
      added.push(r.id);
    }
    // What has just appeared matters more than the backlog.
    if (this.state.settings.autoQueue) this.enqueueAuto(added, !firstLook);
    this.changed();
    this.pump();
  }

  private add(kind: AudioRecord['kind'], fields: Partial<AudioRecord>): AudioRecord {
    const number = ++this.counter;
    const channel = this.state.settings.currentChannel;
    const record: AudioRecord = {
      id: `r${number}`, number, kind, title: null, caption: null, preview: '', sourceId: null, recordedAt: null, channel, channelFrom: channel ? 'operator' : null, url: null,
      foundAt: this.ports.now(), duration: null, status: 'awaiting', error: null, processed: 0, timings: null, matches: [], onPage: false, ...fields,
    };
    this.state.records.unshift(record);
    return record;
  }

  handle(c: Command): void {
    const { state } = this;
    const id = 'id' in c ? c.id : '', r = this.record(id), at = state.queue.indexOf(id);
    switch (c.type) {
      case 'files': {
        const ids = c.files.map((file) => { const n = this.add('file', { title: file.name }); this.files.set(n.id, file); return n.id; });
        this.enqueue(ids);
        break;
      }
      case 'enqueue': this.enqueue(c.ids); break;
      case 'cancel':
        if (state.active === id) this.stop('cancel');
        else if (at >= 0) { state.queue.splice(at, 1); r!.status = 'cancelled'; }
        break;
      case 'remove':
        if (state.active === id) this.stop('remove'); else this.forget(id);
        break;
      case 'top': case 'up': case 'down': {
        if (at < 0) break;
        const to = c.type === 'top' ? 0 : Math.max(0, Math.min(state.queue.length - 1, at + (c.type === 'up' ? -1 : 1)));
        state.queue.splice(at, 1);
        state.queue.splice(to, 0, id);
        break;
      }
      case 'pause':
        state.paused = true;
        if (state.active && state.active !== state.capturing) { const a = this.record(state.active)!; if (a.status === 'transcribing') { a.status = 'paused'; this.ports.control('pause'); } }
        break;
      case 'resume': {
        state.paused = false;
        const a = state.active ? this.record(state.active) : undefined;
        if (a?.status === 'paused') { a.status = 'transcribing'; this.ports.control('resume'); }
        break;
      }
      case 'clearQueue':
        for (const q of state.queue) this.record(q)!.status = 'awaiting';
        state.queue = [];
        this.later.clear();
        break;
      case 'clearSession': this.clear(); break;
      case 'releaseEngine': if (!state.active) { this.ports.control('release'); this.engineOff(); } break;
      case 'setChannel':
        // Channel is fixed once processing has started from a site value; the operator may still name unknown ones.
        if (r && r.channelFrom !== 'site') { r.channel = c.channel?.trim() || null; r.channelFrom = r.channel ? 'operator' : null; this.match(r); }
        break;
      case 'settings': {
        const auto = state.settings.autoQueue;
        Object.assign(state.settings, c.patch);
        if (!state.settings.autoQueue) this.later.clear();
        else if (!auto && state.connection.state === 'connected') this.enqueueAuto(state.records.filter((x) => x.status === 'awaiting').map((x) => x.id), false);
        if (c.patch.matching) state.records.forEach((x) => this.match(x));
        break;
      }
      case 'triggers': state.triggers = c.triggers; state.records.forEach((x) => this.match(x)); break;
      case 'seen': r?.matches.forEach((m) => { if (c.key === null || c.key === m.key) { m.seen = true; this.seen.add(`${id}|${m.key}`); } }); break;
      case 'seek': if (r?.url && r.onPage) this.ports.seek(r.url, c.time); break;
      case 'show': if (r?.url && r.onPage) this.ports.show(r.url); break;
      case 'watch': this.watched.add(id); this.dirty.add(id); break;
      case 'dismissNotice': state.notice = null; break;
    }
    this.changed();
    this.pump();
  }

  /** Fills the queue; the rest waits its turn without a warning. */
  private enqueueAuto(ids: string[], first: boolean): void {
    const { state } = this, room = Math.max(0, state.settings.maxQueue - state.queue.length), now = ids.slice(0, room);
    for (const id of ids.slice(room)) this.later.add(id);
    const before = state.queue.length;
    // `pump` inside takes one when idle, so the order is set first.
    const old = first ? state.queue.splice(0, before) : [];
    this.enqueue(now, old);
  }

  private enqueue(ids: string[], after: string[] = []): void {
    let refused = 0;
    for (const id of ids) {
      const r = this.record(id);
      if (!r || r.kind === 'capture' || !['awaiting', 'cancelled', 'error', 'unavailable', 'done'].includes(r.status)) continue;
      if (this.state.queue.length >= this.state.settings.maxQueue) { refused++; continue; }
      r.status = 'queued'; r.error = null; r.processed = 0; r.timings = null; r.matches = []; r.preview = '';
      this.transcripts.delete(id);
      this.dirty.add(id);
      this.state.queue.push(id);
    }
    this.state.queue.push(...after);
    if (refused) this.state.notice = `Очередь заполнена (${this.state.settings.maxQueue}). Не добавлено записей: ${refused}.`;
    this.changed();
    this.pump();
  }

  startCapture(title: string): string {
    const r = this.add('capture', { title: `Звук вкладки: ${title}` });
    this.state.capturing = r.id;
    // Live sound cannot wait: a file in progress returns to the head of the queue.
    if (this.state.active) this.stop('requeue');
    this.changed();
    this.pump();
    return r.id;
  }

  /** Called when the sound has ended; the rest of the buffer is still being recognized. */
  captureEnded(notice?: string): void { if (notice) this.state.notice = notice; this.changed(); }

  private stop(reason: 'cancel' | 'requeue' | 'remove'): void {
    this.stopReason = reason;
    this.abortFetch?.();
    this.ports.control('cancel');
  }

  private pump(): void {
    const { state } = this;
    if (state.active) return;
    if (state.capturing) return void this.process(this.record(state.capturing)!);
    for (const id of this.later) {
      if (state.queue.length >= state.settings.maxQueue) break;
      this.later.delete(id);
      const r = this.record(id);
      if (r?.status === 'awaiting') { r.status = 'queued'; state.queue.push(id); }
    }
    if (state.paused) return;
    // While the page is loading its recordings wait; files from the computer do not.
    const wait = state.connection.state === 'waiting' || (state.connection.state === 'connected' && !this.pageReady);
    const at = state.queue.findIndex((q) => !wait || this.record(q)!.kind !== 'page');
    if (at >= 0) void this.process(this.record(state.queue.splice(at, 1)[0]!)!);
  }

  private async process(r: AudioRecord): Promise<void> {
    const { state } = this, generation = this.generation;
    const live = r.kind === 'capture';
    state.active = r.id;
    this.stopReason = null;
    r.status = 'preparing'; r.error = null; r.processed = 0;
    this.transcripts.set(r.id, []);
    this.changed(r.id);
    const current = () => generation === this.generation;
    const halted = () => { if (this.stopReason) throw new Cancelled(); };
    try {
      let audio: Sound | null = this.files.get(r.id) ?? null;
      if (r.kind === 'page') {
        if (state.connection.state !== 'connected') throw new Unavailable('Вкладка с записью не подключена.');
        const job = this.ports.fetch(r.url!, state.settings.maxFileMb * 1048576);
        this.abortFetch = job.abort;
        audio = await job.result;
        state.audioBytes = Array.isArray(audio) ? audio.reduce((n, p) => n + p.length, 0) : audio.size;
      }
      halted();
      r.timings = await this.ports.run(audio, state.settings, state.settings.language, {
        engine: (patch) => { if (current()) { Object.assign(state.engine, patch); this.changed(); } },
        opened: (d) => { if (!current()) return; if (d) r.duration = d; r.status = 'transcribing'; if (state.paused && !live) { r.status = 'paused'; this.ports.control('pause'); } this.changed(); },
        segment: (s, trim) => {
          if (!current()) return;
          const list = this.transcript(r.id), last = list.at(-1);
          if (last && trim) last.words = last.words.slice(0, last.words.length - trim);
          list.push(s);
          if (r.preview.length < 160 || trim) this.preview(r);
          this.match(r);
          this.changed(r.id);
        },
        notes: (notes) => {
          if (!current()) return;
          words(this.transcript(r.id)).forEach((w, i) => { w.note = notes[i]; });
          this.preview(r); this.match(r); this.changed(r.id);
        },
        extrasFailed: () => { if (current()) { state.notice = 'Не удалось загрузить модели знаков препинания или говорящих. Текст распознаётся без них.'; this.changed(); } },
        progress: (p, t, bytes) => { if (current()) { r.processed = p; r.timings = t; state.engine.wasmBytes = bytes; this.changed(); } },
      });
      if (!current()) return;
      // The job may finish in the same moment it is cancelled: the operator's decision wins.
      halted();
      r.status = 'done';
      r.duration ??= r.timings.audioSeconds;
      if (live) r.duration = r.timings.audioSeconds;
    } catch (e) {
      if (!current()) return;
      const why = this.stopReason as 'cancel' | 'requeue' | 'remove' | null;
      if (why === 'requeue') { r.status = 'queued'; state.queue.unshift(r.id); this.transcripts.set(r.id, []); r.matches = []; }
      else if (why || e instanceof Cancelled) r.status = 'cancelled';
      else if (e instanceof Interrupted && !this.retried.has(r.id)) { this.retried.add(r.id); r.status = 'queued'; state.queue.unshift(r.id); this.awaitPage(); }
      else { r.status = e instanceof Unavailable ? 'unavailable' : 'error'; r.error = e instanceof Error ? e.message : String(e); }
      if (why === 'remove') this.forget(r.id);
    }
    this.abortFetch = null;
    state.audioBytes = 0;
    if (live) state.capturing = null;
    state.active = null;
    this.changed(r.id);
    this.pump();
  }

  private preview(r: AudioRecord): void { r.preview = words(this.transcript(r.id).slice(0, 8)).map(shown).join(' ').slice(0, 200); }

  private match(r: AudioRecord): void {
    const list = words(this.transcript(r.id));
    const rules = this.state.triggers.filter((t) => t.enabled && (t.channel === null || t.channel === r.channel));
    const text = new Map(rules.map((t) => [t.id, t.text]));
    r.matches = findMatches(list, rules, this.state.settings.matching).map((m) => {
      const key = `${m.triggerId}@${m.start.toFixed(2)}`;
      return {
        key, trigger: text.get(m.triggerId)!, type: m.type, score: m.score, start: m.start, seen: this.seen.has(`${r.id}|${key}`),
        excerpt: list.slice(Math.max(0, m.from - 5), m.to + 6).map(shown).join(' '),
      };
    });
  }

  private forget(id: string): void {
    const { state } = this;
    state.records = state.records.filter((r) => r.id !== id);
    state.queue = state.queue.filter((q) => q !== id);
    this.later.delete(id); this.transcripts.delete(id); this.files.delete(id); this.watched.delete(id);
    // `known` keeps the URL, so a removed recording does not come back while its player is on the page.
  }

  private engineOff(): void { this.state.engine = { state: 'off', model: null, wasmBytes: 0, loadMs: null, error: null }; }

  private clear(): void {
    this.generation++;
    this.abortFetch?.();
    this.ports.control('cancel');
    this.ports.control('release');
    for (const m of [this.transcripts, this.files, this.known]) m.clear();
    for (const s of [this.watched, this.dirty, this.seen, this.later, this.retried]) s.clear();
    this.counter = 0;
    Object.assign(this.state, { connection: { state: 'none' }, records: [], queue: [], active: null, paused: false, capturing: null, triggers: [], notice: null, picking: false, audioBytes: 0 });
    clearTimeout(this.pageTimer);
    this.state.epoch++;
    this.state.settings.currentChannel = null;
    this.state.settings.channelRule = null;
    this.engineOff();
  }
}
