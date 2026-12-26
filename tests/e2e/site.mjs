// Session, sources, channels and queue on the local test site.
import assert from 'node:assert/strict';
import { serve } from '../../test-site/server.mjs';
import { openExtension } from './browser.mjs';

const PORT = 8123, SITE = `http://127.0.0.1:${PORT}/`;
const server = await serve(PORT);
const x = await openExtension({ site: true });
const { page, context, base } = x;
let failed = 0;
const check = async (name, f) => { try { await f(); console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n', String(e.message).slice(0, 700)); } };
await page.evaluate(() => { window.bus = new BroadcastChannel('audiolens-session'); window.bus.onmessage = (e) => { if (e.data.type === 'state') { window.order = e.data.state.records.map((r) => r.id); e.data.state.records.sort((a, b) => a.number - b.number); window.S = e.data.state; } if (e.data.type === 'transcript') (window.T ??= {})[e.data.id] = e.data.segments.flatMap((s) => s.words.map((w) => w.text)).join(' '); }; });
const cmd = (c) => page.evaluate((m) => window.bus.postMessage(m), c);
const state = () => page.evaluate(() => window.S);
const until = async (what, f, arg, timeout = 30_000) => { try { await page.waitForFunction(f, arg, { timeout, polling: 100 }); } catch { throw new Error(`${what}: ${JSON.stringify((await state())?.records.map((r) => [r.id, r.title, r.channel, r.status, r.error])).slice(0, 500)} ${JSON.stringify((await state())?.connection)}`); } };
const site = await context.newPage();
const tabId = () => page.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(u)).id, SITE);
const connect = async (path) => { const epoch = (await state())?.epoch ?? 0; await cmd({ type: 'clearSession' }); await until('cleared', (n) => window.S?.epoch > n, epoch); await site.goto(SITE + path); await cmd({ type: 'connect', tabId: await tabId(), origin: new URL(SITE).origin, title: path }); await until('connected', (t) => window.S.connection.state === 'connected' && window.S.connection.title === t, path); };
const count = (n) => until(`${n} records`, (k) => window.S.records.length === k, n);
const finished = (ids, timeout) => until('finished', (l) => l.every((id) => ['done', 'error', 'unavailable'].includes(window.S.records.find((r) => r.id === id)?.status)), ids, timeout);
const rec = async (id) => (await state()).records.find((r) => r.id === id);
await cmd({ type: 'hello' }); await until('state', () => window.S);

await check('players, titles, ids, dates and channels are read from markup', async () => {
  await connect('standard.html'); await count(4);
  const r = (await state()).records;
  assert.deepEqual(r.map((v) => [v.title, v.sourceId, v.channel, v.channelFrom, v.status]), [['Утренняя смена', 'A-100', 'Канал 01', 'site', 'awaiting'], ['Обход', 'A-101', 'Канал 01', 'site', 'awaiting'], ['Таңғы жиналыс', 'B-7', 'Канал 02', 'site', 'awaiting'], ['Только для вошедших', 'B-8', 'Канал 02', 'site', 'awaiting']]);
  assert.equal(r[0].recordedAt, '2026-12-24T09:15:00');
});
await check('queue: site audio is recognized, login is respected, keywords give notifications', async () => {
  await cmd({ type: 'triggers', triggers: [{ id: '1', text: 'династией', enabled: true, channel: null }, { id: '2', text: 'способ', enabled: true, channel: 'Канал 02' }] });
  for (const id of ['r1', 'r3', 'r4']) await cmd({ type: 'watch', id });
  await cmd({ type: 'enqueue', ids: ['r1', 'r3', 'r4'] });
  await finished(['r1', 'r3', 'r4']);
  assert.deepEqual((await state()).records.map((r) => r.status), ['done', 'awaiting', 'done', 'done']);
  const t = await page.evaluate(() => window.T);
  assert.match(t.r1, /древнем китае/); assert.match(t.r3, /португал тілін/); assert.ok(t.r4.length > 20);
  assert.deepEqual((await rec('r1')).matches.map((m) => m.trigger), ['династией'], 'the rule of another channel must not fire');
  const badge = await page.evaluate(() => chrome.action.getBadgeText({}));
  assert.equal(badge, '1');
});
await check('side panel at 380 px: match opens the place in the text', async () => {
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 380, height: 800 });
  await panel.goto(`${base}panel.html`);
  await panel.getByRole('tab', { name: /Совпадения/ }).click();
  await panel.locator('main > .matches li button').first().click();
  await panel.waitForSelector('.segment[data-here=true] .hit');
  assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal scroll');
  await panel.screenshot({ path: '.cache/panel.png' });
  await panel.locator('.segment .time').first().click();
  await site.waitForFunction(() => !document.querySelector('audio').paused, null, { timeout: 5000 });
  await until('seen', () => window.S.records.every((r) => r.matches.every((m) => m.seen)));
  await panel.close();
});
await check('closing all windows does not stop recognition', async () => {
  await cmd({ type: 'enqueue', ids: ['r2'] });
  await page.goto('about:blank'); await page.waitForTimeout(3000); await page.goto(`${base}app.html`);
  await page.evaluate(() => { window.bus = new BroadcastChannel('audiolens-session'); window.bus.onmessage = (e) => { if (e.data.type === 'state') { window.order = e.data.state.records.map((r) => r.id); e.data.state.records.sort((a, b) => a.number - b.number); window.S = e.data.state; } if (e.data.type === 'transcript') (window.T ??= {})[e.data.id] = e.data.segments.flatMap((s) => s.words.map((w) => w.text)).join(' '); }; window.bus.postMessage({ type: 'hello' }); });
  await until('kept', () => window.S?.records.length === 4 && window.S.records[1].status === 'done');
});
await page.setViewportSize({ width: 1280, height: 800 });
await page.locator('.row').last().click(); await page.waitForTimeout(400); await page.screenshot({ path: '.cache/dashboard.png' });
await check('switching channels without reload keeps channels apart', async () => {
  await connect('spa.html'); await count(2);
  await cmd({ type: 'settings', patch: { currentChannel: 'Канал 2' } });
  await site.click('#two'); await count(3);
  await site.click('#one'); await page.waitForTimeout(800);
  assert.deepEqual((await state()).records.map((r) => r.channel), [null, null, 'Канал 2']);
  await cmd({ type: 'enqueue', ids: ['r3'] }); await finished(['r3']);
  assert.equal((await rec('r3')).status, 'done', 'a recording no longer shown can still be loaded');
});
await check('new recordings and one shared player', async () => {
  await site.click('#more'); await count(4); await site.click('#next'); await count(5); await site.click('#next'); await count(6);
});
await check('odd cases: no data, duplicate, damaged, missing, blob; queue goes on', async () => {
  await connect('odd.html'); await count(4);
  await cmd({ type: 'enqueue', ids: ['r2', 'r3', 'r4', 'r1'] }); await finished(['r1', 'r2', 'r3', 'r4']);
  const r = (await state()).records;
  assert.deepEqual(r.map((v) => [v.title, v.channel, v.status]), [[null, null, 'done'], ['Повреждённая', null, 'error'], ['Пропавшая', null, 'unavailable'], ['Из памяти страницы', null, 'done']]);
  assert.match(r[2].error, /404/);
});
await check('audio inside an iframe', async () => { await connect('frame.html'); await count(1); assert.equal((await rec('r1')).channel, 'Канал А'); });
await check('reload keeps the session; moving to a page of the same site continues; repeated address is not new', async () => {
  await connect('channel-a.html'); await count(1);
  await site.reload(); await page.waitForTimeout(1500);
  assert.equal((await state()).records.length, 1); assert.equal((await state()).connection.state, 'connected');
  await site.click('a'); await count(2);
  assert.deepEqual((await state()).records.map((r) => [r.channel, r.onPage]), [['Канал А', false], ['Канал Б', true]]);
});
await check('another site: nothing is received any more', async () => {
  await site.goto(`http://localhost:${PORT}/standard.html`);
  await until('left', () => window.S.connection.state === 'left');
  await page.waitForTimeout(1000);
  assert.equal((await state()).records.length, 2);
});
await check('many recordings: queue limit and notice', async () => {
  await connect('many.html'); await count(120);
  await cmd({ type: 'pause' });
  await cmd({ type: 'enqueue', ids: (await state()).records.map((r) => r.id) });
  await until('limit', () => window.S.queue.length === 100 && /20/.test(window.S.notice ?? ''));
  await cmd({ type: 'clearQueue' }); await cmd({ type: 'resume' });
});
await check('tab sound: live text, no invented channel, tab closes nothing else', async () => {
  await connect('live.html');
  const grab = async () => { const id = await tabId(); const streamId = await page.evaluate((t) => chrome.tabCapture.getMediaStreamId({ targetTabId: t }), id); await cmd({ type: 'capture', streamId, title: 'Живой звук' }); await until('capturing', () => window.S.capturing); return (await state()).capturing; };
  let id = await grab(); await cmd({ type: 'watch', id });
  await site.click('#play');
  await until('live text', (i) => /китае/.test(window.T?.[i] ?? ''), id, 40_000);
  assert.equal((await rec(id)).status, 'transcribing');
  await cmd({ type: 'stopCapture' }); await finished([id]);
  const r = await rec(id);
  assert.deepEqual([r.kind, r.channel, r.sourceId, r.status], ['capture', null, null, 'done']);
  id = await grab(); await page.waitForTimeout(800);
  await cmd({ type: 'cancel', id }); await until('cancelled', (i) => !window.S.capturing && window.S.records.find((v) => v.id === i).status === 'cancelled', id);
});
await check('cancel during recognition, then retry; tab closed during work', async () => {
  await connect('long.html'); await until('found', () => window.S.records.length >= 1);
  await cmd({ type: 'enqueue', ids: ['r1'] });
  await until('text', () => window.S.records[0].processed > 5);
  await cmd({ type: 'cancel', id: 'r1' }); await until('cancelled', () => window.S.records[0].status === 'cancelled' && !window.S.active);
  await cmd({ type: 'enqueue', ids: ['r1'] }); await until('again', () => window.S.records[0].status === 'transcribing');
  await site.close(); await until('closed', () => window.S.connection.state === 'closed');
  await finished(['r1'], 40_000); assert.equal((await rec('r1')).status, 'done', 'audio already loaded is finished');
});
await check('clearing the session', async () => {
  await cmd({ type: 'clearSession' });
  await until('empty', () => !window.S.records.length && !window.S.triggers.length && window.S.engine.state === 'off');
  const s = await page.evaluate(async () => [Object.keys(localStorage).join(), sessionStorage.length, (await caches.keys()).length, (await indexedDB.databases()).length]);
  assert.deepEqual(s, ['audiolens-prefs', 0, 0, 0]);
});
await check('no external requests', async () => assert.deepEqual(x.external, []));
console.log('console problems:', [...new Set(x.problems)].slice(0, 6).map((s) => s.slice(0, 250)));
await x.close(); server.close(); server.closeAllConnections();
process.exit(failed ? 1 : 0);
