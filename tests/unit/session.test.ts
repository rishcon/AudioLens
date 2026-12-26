import { beforeEach, expect, it, vi } from 'vitest';
import type { Sound } from '../../src/core/audio/source';
import type { FoundAudio } from '../../src/core/adapters/types';
import { Cancelled, type Segment, type Timings } from '../../src/core/pipeline';
import { parseFromPage } from '../../src/core/sources/pageProtocol';
import { Interrupted, Session, Unavailable, type JobEvents, type Ports } from '../../src/core/session/session';
import type { HostEvent } from '../../src/core/session/types';

const timings: Timings = { decodeMs: 0, vadMs: 0, asrMs: 0, notesMs: 0, totalMs: 1, audioSeconds: 5, speechSeconds: 5 };
const tick = () => new Promise((r) => setTimeout(r, 0));
const item = (n: number, extra: Partial<FoundAudio> = {}): FoundAudio => ({ url: `http://site/${n}.wav`, title: null, caption: null, sourceId: null, channel: null, recordedAt: null, duration: null, ...extra });
const segment = (text: string, start = 0): Segment => ({ id: 0, start, end: start + 5, timing: 'frame', overlapped: false, words: text.split(' ').map((t, i) => ({ text: t, start: start + i, end: start + i + 0.9, confidence: 1 })) });

let s: Session, job: { audio: Sound | null; on: JobEvents; done(): void; fail(e: Error): void } | null, controls: string[], fetched: string[], events: HostEvent[], fetchError: Error | null;
beforeEach(() => {
  job = null; controls = []; fetched = []; events = []; fetchError = null;
  const ports: Ports = {
    run: (audio, _s, _l, on) => new Promise((resolve, reject) => { job = { audio, on, done: () => { job = null; resolve(timings); }, fail: (e) => { job = null; reject(e); } }; }),
    control: (a) => { controls.push(a); if (a === 'cancel') job?.fail(new Cancelled()); },
    fetch: (url) => { fetched.push(url); return { result: fetchError ? Promise.reject(fetchError) : Promise.resolve([new TextEncoder().encode(url)]), abort() {} }; },
    seek: () => {}, show: () => {}, emit: (e) => events.push(e), now: () => 1000,
  };
  s = new Session(ports, { modelId: 'm', threads: 1, language: 'auto', autoQueue: false, maxQueue: 3, maxFileMb: 1, currentChannel: null, channelRule: null, notify: true, matching: { forms: false, fuzzy: null }, punctuation: true, speakers: true });
  s.setConnection({ state: 'connected', tabId: 1, origin: 'http://site', title: 'x' });
});
const byNumber = () => [...s.state.records].sort((a, b) => a.number - b.number);
const status = () => byNumber().map((r) => r.status);

it('waits for confirmation, then processes strictly one at a time and loads audio only when needed', async () => {
  s.found([item(1), item(2)]);
  expect(status()).toEqual(['awaiting', 'awaiting']);
  s.handle({ type: 'enqueue', ids: ['r1', 'r2'] });
  await tick();
  expect(fetched).toEqual(['http://site/1.wav']);
  expect(status()).toEqual(['preparing', 'queued']);
  job!.on.opened(5);
  expect(status()[0]).toBe('transcribing');
  job!.done(); await tick();
  expect(status()).toEqual(['done', 'preparing']);
  expect(fetched).toHaveLength(2);
});

it('does not add the same address twice and keeps the channel fixed', () => {
  s.handle({ type: 'settings', patch: { currentChannel: 'Канал 1' } });
  s.found([item(1), item(2, { channel: 'Сайт' })]);
  s.handle({ type: 'settings', patch: { currentChannel: 'Канал 2' } });
  s.found([item(1, { channel: 'другой' }), item(3)]);
  expect(byNumber().map((r) => [r.channel, r.channelFrom, r.onPage])).toEqual([['Канал 1', 'operator', true], ['Сайт', 'site', false], ['Канал 2', 'operator', true]]);
});

it('leaves an unknown channel unknown and protects a channel given by the site', () => {
  s.found([item(1), item(2, { channel: 'Сайт' })]);
  expect(s.record('r1')).toMatchObject({ channel: null, channelFrom: null });
  s.handle({ type: 'setChannel', id: 'r2', channel: 'X' });
  s.handle({ type: 'setChannel', id: 'r1', channel: 'X' });
  expect(s.state.records.map((r) => r.channel)).toEqual(['X', 'Сайт']);
});

it('a failed recording does not stop the queue and can be repeated', async () => {
  s.found([item(1), item(2)]);
  fetchError = new Unavailable('нет');
  s.handle({ type: 'enqueue', ids: ['r1'] }); await tick();
  fetchError = null;
  expect(s.record('r1')).toMatchObject({ status: 'unavailable', error: 'нет' });
  s.handle({ type: 'enqueue', ids: ['r2', 'r1'] }); await tick();
  job!.fail(new Error('сбой')); await tick(); await tick();
  expect(status()).toEqual(['preparing', 'error']);
  job!.done(); await tick();
  expect(status()).toEqual(['done', 'error']);
});

it('limits the queue, reorders, cancels and clears it', async () => {
  s.found([1, 2, 3, 4, 5].map((n) => item(n)));
  s.handle({ type: 'pause' });
  s.handle({ type: 'enqueue', ids: ['r1', 'r2', 'r3', 'r4'] });
  expect(s.state.queue).toEqual(['r1', 'r2', 'r3']);
  expect(s.state.notice).toMatch(/Не добавлено записей: 1/);
  s.handle({ type: 'top', id: 'r3' }); s.handle({ type: 'down', id: 'r3' });
  expect(s.state.queue).toEqual(['r1', 'r3', 'r2']);
  s.handle({ type: 'cancel', id: 'r3' });
  expect(s.record('r3')!.status).toBe('cancelled');
  s.handle({ type: 'clearQueue' });
  expect([s.state.queue.length, s.record('r1')!.status]).toEqual([0, 'awaiting']);
  expect(s.state.active).toBeNull();
});

it('pauses, resumes and cancels the running task', async () => {
  s.found([item(1)]); s.handle({ type: 'enqueue', ids: ['r1'] }); await tick();
  job!.on.opened(5);
  s.handle({ type: 'pause' }); expect(status()).toEqual(['paused']);
  s.handle({ type: 'resume' }); expect(status()).toEqual(['transcribing']);
  s.handle({ type: 'cancel', id: 'r1' }); await tick();
  expect(status()).toEqual(['cancelled']);
  expect(controls).toEqual(['pause', 'resume', 'cancel']);
});

it('live capture goes first and returns the interrupted file to the queue', async () => {
  s.found([item(1)]); s.handle({ type: 'enqueue', ids: ['r1'] }); await tick();
  job!.on.opened(5);
  s.startCapture('Сайт'); await tick();
  expect(status()).toEqual(['queued', 'preparing']);
  expect(job!.audio).toBeNull();
  job!.done(); await tick(); await tick();
  expect(status()).toEqual(['preparing', 'done']);
});

it('a job that finishes while being cancelled counts as cancelled', async () => {
  s.startCapture('Сайт'); await tick();
  const j = job!;
  job = null;
  s.handle({ type: 'cancel', id: 'r1' });
  j.done(); await tick();
  expect(status()).toEqual(['cancelled']);
  expect(s.state.capturing).toBeNull();
});

it('matches triggers by channel as text arrives, remembers what was seen', async () => {
  s.found([item(1, { channel: 'А' })]);
  s.handle({ type: 'triggers', triggers: [{ id: '1', text: 'авария', enabled: true, channel: null }, { id: '2', text: 'ремонт', enabled: true, channel: 'Б' }] });
  s.handle({ type: 'enqueue', ids: ['r1'] }); await tick();
  job!.on.segment(segment('авария и ремонт'), 0);
  expect(s.record('r1')!.matches).toMatchObject([{ trigger: 'авария', start: 0, seen: false, excerpt: 'авария и ремонт' }]);
  s.handle({ type: 'seen', id: 'r1', key: null });
  job!.on.segment(segment('снова авария', 5), 0);
  expect(s.record('r1')!.matches.map((m) => m.seen)).toEqual([true, false]);
});

it('clearing the session removes everything and ignores late results', async () => {
  vi.useFakeTimers();
  try {
    s.found([item(1)]); s.handle({ type: 'enqueue', ids: ['r1'] });
    await vi.advanceTimersByTimeAsync(1);
    const late = job!.on;
    s.handle({ type: 'clearSession' });
    late.segment(segment('поздно'), 0);
    await vi.advanceTimersByTimeAsync(200);
    expect(s.state).toMatchObject({ records: [], queue: [], active: null, triggers: [], connection: { state: 'none' } });
    expect(s.transcript('r1')).toEqual([]);
    expect(controls).toContain('release');
  } finally { vi.useRealTimers(); }
});

it('rejects malformed messages from the page', () => {
  expect(parseFromPage(null)).toBeNull();
  expect(parseFromPage({ type: 'settings' })).toBeNull();
  expect(parseFromPage({ type: 'part', request: 'x', base64: '' })).toBeNull();
  expect(parseFromPage({ type: 'found', items: [{ url: 'javascript:alert(1)' }, { url: 'http://a/1.mp3', title: 5, duration: Infinity, extra: 1 }] }))
    .toEqual({ type: 'found', items: [{ url: 'http://a/1.mp3', title: null, caption: null, sourceId: null, channel: null, recordedAt: null, duration: null }] });
});

it('keeps the order of the page', () => {
  const order = () => s.state.records.map((r) => r.url!.match(/\d+/)![0]).join(' ');
  s.found([item(5), item(4)]);
  s.found([item(7), item(6), item(5), item(4), item(3)]);
  expect(order()).toBe('7 6 5 4 3');
  s.found([item(20), item(21)]);
  expect(order()).toBe('20 21 7 6 5 4 3');
});

it('an unknown channel becomes known once and then stays', () => {
  s.found([item(1)]);
  s.found([item(1, { channel: 'Канал 3', caption: '23.10 15:16:42' })]);
  s.found([item(1, { channel: 'Канал 4' })]);
  expect(s.record('r1')).toMatchObject({ channel: 'Канал 3', channelFrom: 'site', caption: '23.10 15:16:42', title: null });
});

it('a recording removed by the operator does not return, others still appear', async () => {
  s.found([item(1), item(2)]); s.handle({ type: 'remove', id: 'r1' });
  s.found([item(1), item(2), item(3)]);
  expect(s.state.records.map((r) => r.url)).toEqual(['http://site/2.wav', 'http://site/3.wav']);
});
it('clearing asks windows to forget what was typed', () => { const n = s.state.epoch; s.handle({ type: 'clearSession' }); expect(s.state.epoch).toBe(n + 1); });

const auto = (autoQueue: boolean) => s.handle({ type: 'settings', patch: { autoQueue } });
it('automatic mode: takes what is waiting, puts new recordings first, keeps the rest for later without a warning', async () => {
  s.found([1, 2, 3, 4, 5].map((n) => item(n)));
  auto(true); await tick();
  expect([s.state.active, s.state.queue]).toEqual(['r1', ['r2', 'r3']]); // limit is 3
  expect(s.state.notice).toBeNull();
  job!.done(); await tick(); await tick();
  expect([s.state.active, s.state.queue]).toEqual(['r2', ['r3', 'r4']]);
  job!.done(); await tick(); await tick();
  s.found([item(6), ...[1, 2, 3, 4, 5].map((n) => item(n))]);
  expect([s.state.active, s.state.queue]).toEqual(['r3', ['r6', 'r4', 'r5']]);
});
it('switching to manual or clearing the queue leaves the choice to the operator', async () => {
  auto(true); s.found([1, 2, 3, 4, 5].map((n) => item(n))); await tick();
  auto(false); s.handle({ type: 'clearQueue' }); job!.done(); await tick(); await tick();
  expect(s.state.active).toBeNull();
  s.found([1, 2, 3, 4, 5, 6].map((n) => item(n))); await tick();
  expect(status()).toEqual(['done', 'awaiting', 'awaiting', 'awaiting', 'awaiting', 'awaiting']);
  s.handle({ type: 'enqueue', ids: ['r4'] }); await tick();
  expect(s.state.active).toBe('r4');
});
it('a page reload does not lose recordings: they wait for the page, an interrupted one is tried again once', async () => {
  s.found([item(1), item(2)]); fetchError = new Interrupted('x');
  s.handle({ type: 'enqueue', ids: ['r1', 'r2'] }); await tick(); await tick();
  expect(s.state.active).toBeNull(); expect(s.state.queue).toEqual(['r1', 'r2']);
  s.setConnection({ state: 'waiting', tabId: 1, origin: 'http://site', title: 'x' }); await tick();
  expect(fetched).toHaveLength(1);
  fetchError = null; s.setConnection({ state: 'connected', tabId: 1, origin: 'http://site', title: 'x' }); await tick();
  expect(s.state.active).toBeNull();
  s.found([item(1), item(2)]); await tick();
  expect(s.state.active).toBe('r1');
  job!.fail(new Interrupted('x')); await tick();
  expect(s.record('r1')!.status).toBe('unavailable');
});
