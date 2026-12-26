// Stage 7–8 load: `many` = 120 recordings in a row, `long` = one of 72 minutes loaded from the site.
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { serve } from '../../test-site/server.mjs';
import { openExtension, processMemory } from './browser.mjs';
const mode = process.argv[2] ?? 'many', PORT = mode === 'many' ? 8127 : 8128, SITE = `http://127.0.0.1:${PORT}/`;
const server = await serve(PORT), x = await openExtension({ site: true }), { page, context, profile } = x;
await page.evaluate(() => { window.bus = new BroadcastChannel('audiolens-session'); window.bus.onmessage = (e) => { if (e.data.type === 'state') window.S = e.data.state; }; });
const cmd = (c) => page.evaluate((m) => window.bus.postMessage(m), c), until = (f, a, timeout) => page.waitForFunction(f, a, { timeout, polling: 200 });
const site = await context.newPage(); await site.goto(`${SITE}${mode}.html`);
const id = await page.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(u)).id, SITE);
await cmd({ type: 'connect', tabId: id, origin: new URL(SITE).origin, title: 'Нагрузка' });
await until((n) => window.S?.records.length >= n, mode === 'many' ? 120 : 2, 20_000);
await cmd({ type: 'settings', patch: { maxQueue: 200 } });
await cmd({ type: 'triggers', triggers: ['деп', 'авария', 'китае', 'жыл', 'система'].map((text, i) => ({ id: String(i), text, enabled: true, channel: null })) });
await page.bringToFront();
const blobs = async () => { let n = 0; for (const e of await readdir(profile, { recursive: true, withFileTypes: true })) if (e.isFile() && /blob_storage/.test(e.parentPath)) n += (await stat(join(e.parentPath, e.name)).catch(() => ({ size: 0 }))).size; return Math.round(n / 1048576); };
const slowest = (ms) => page.evaluate((t) => new Promise((done) => { let last = performance.now(), max = 0; const end = last + t; const f = (n) => { max = Math.max(max, n - last); last = n; n < end ? requestAnimationFrame(f) : done(Math.round(max)); }; requestAnimationFrame(f); }), ms);
const started = Date.now(), first = await page.evaluate(() => window.S.records.map((r) => r.id));
await cmd({ type: 'enqueue', ids: mode === 'many' ? first : [first[1]] });
if (mode === 'long') { await page.locator('.row').nth(1).click(); await page.getByRole('radio', { name: 'По времени' }).click({ timeout: 60_000 }).catch(() => {}); }
let peak = 0, end = false;
const finished = until((n) => window.S.records.filter((r) => r.status === 'done').length >= n && !window.S.active, mode === 'many' ? 120 : 1, 1_500_000).then(() => { end = true; });
while (!end) {
  await Promise.race([finished, new Promise((r) => setTimeout(r, mode === 'many' ? 15_000 : 60_000))]);
  const [memory, frame, blob] = [await processMemory(profile), await slowest(2000), await blobs()], s = await page.evaluate(() => ({ done: window.S.records.filter((r) => r.status === 'done').length, at: Math.round(window.S.records.find((r) => r.id === window.S.active)?.processed ?? 0), wasm: Math.round(window.S.engine.wasmBytes / 1048576) }));
  peak = Math.max(peak, memory);
  console.log(`${Math.round((Date.now() - started) / 1000)} s: done ${s.done}, at ${s.at} s, biggest process ${memory} MB, wasm ${s.wasm} MB, slowest frame ${frame} ms, blobs on disk ${blob} MB`);
}
const r = await page.evaluate(() => { const l = window.S.records.filter((q) => q.timings), sum = (k) => l.reduce((n, q) => n + q.timings[k], 0) / 1000; const half = (a) => a.reduce((n, q) => n + q.timings.totalMs, 0) / 1000 / a.reduce((n, q) => n + q.timings.audioSeconds, 0); return { statuses: [...new Set(window.S.records.map((q) => q.status))], sound: sum('audioSeconds') * 1000, total: sum('totalMs'), asr: sum('asrMs'), notes: sum('notesMs'), firstHalf: half(l.slice(0, l.length >> 1 || 1)), secondHalf: half(l.slice(l.length >> 1)), matches: l.reduce((n, q) => n + q.matches.length, 0) }; });
console.log(JSON.stringify(r), 'peak', peak, 'MB');
if (mode === 'long') { for (const v of ['Текст', 'Диалог', 'По времени']) { const b = page.getByRole('radio', { name: v }); if (!(await b.count())) { console.log(v, 'absent'); continue; } const t = Date.now(); await b.click(); await page.evaluate(() => new Promise((q) => requestAnimationFrame(() => requestAnimationFrame(q)))); console.log('view', v, Date.now() - t, 'ms'); } const t = Date.now(); await page.fill('input[aria-label="Поиск по тексту"]', 'система'); await page.evaluate(() => new Promise((q) => requestAnimationFrame(() => requestAnimationFrame(q)))); console.log('search in text', Date.now() - t, 'ms'); }
await cmd({ type: 'clearSession' }); await page.waitForTimeout(5000);
console.log('after clearing: biggest process', await processMemory(profile), 'MB, blobs on disk', await blobs(), 'MB'); console.log('problems', [...new Set(x.problems)].slice(0, 3), 'external', x.external.length);
await x.close(); server.close(); server.closeAllConnections(); process.exit(0);
