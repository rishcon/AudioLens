// Stage 7: what is left on disk, what goes to the network, what a hostile page can do.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { serve } from '../../test-site/server.mjs';
import { openExtension } from './browser.mjs';
const PORT = 8126, SITE = `http://127.0.0.1:${PORT}/`;
const server = await serve(PORT), x = await openExtension({ site: true, netlog: true }), { page, context, base, profile } = x;
let failed = 0;
const check = async (name, f) => { try { await f(); console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n', String(e.message).slice(0, 900)); } };
const listen = () => page.evaluate(() => { window.bus = new BroadcastChannel('audiolens-session'); window.bus.onmessage = (e) => { if (e.data.type === 'state') window.S = e.data.state; }; window.bus.postMessage({ type: 'hello' }); });
await listen();
const cmd = (c) => page.evaluate((m) => window.bus.postMessage(m), c);
const until = (f, arg, timeout = 30_000) => page.waitForFunction(f, arg, { timeout, polling: 100 });
const site = await context.newPage();
const connect = async (path) => { await site.goto(SITE + path); const id = await page.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(u)).id, SITE); await cmd({ type: 'connect', tabId: id, origin: new URL(SITE).origin, title: 'Тест' }); await until(() => window.S?.connection.state === 'connected' && window.S.records.length > 0); };

await check('permissions are the approved minimum, nothing is exposed to pages', async () => {
  const m = JSON.parse(await readFile(`${process.env.AUDIOLENS_DIST ?? 'dist'}/manifest.json`, 'utf8'));
  assert.deepEqual([...m.permissions].sort(), ['activeTab', 'offscreen', 'scripting', 'sidePanel', 'tabCapture']);
  for (const k of ['host_permissions', 'optional_permissions', 'optional_host_permissions', 'web_accessible_resources', 'externally_connectable', 'content_scripts', 'update_url']) assert.equal(m[k], undefined, k);
  assert.match(m.content_security_policy.extension_pages, /default-src 'none'.*connect-src 'self'/);
  assert.doesNotMatch(m.content_security_policy.extension_pages, /unsafe-inline|'unsafe-eval'|https?:/);
});
await check('hostile page: names are shown as text, bad addresses are dropped, messages are ignored', async () => {
  await connect('hostile.html');
  const r = await page.evaluate(() => window.S.records.map((v) => v.url));
  assert.deepEqual(r.map((u) => new URL(u).pathname), ['/audio/ru-1.wav', '/audio/ru-2.wav']);
  await page.waitForSelector('.row'); await page.locator('.row').first().click(); await page.waitForTimeout(400);
  assert.deepEqual(await page.evaluate(() => [window.pwned, document.querySelectorAll('#root img[src=x], #root script').length, ({}).title]), [undefined, 0, undefined]);
  assert.match(await page.locator('.row b').first().innerText(), /<img/);
  const probe = await site.evaluate((b) => Promise.all(['app.html', 'icons/48.png', 'content.js'].map((f) => fetch(b + f).then(() => 'open', () => 'closed'))), base);
  assert.deepEqual(probe, ['closed', 'closed', 'closed'], 'the page can detect the extension');
  assert.equal(await site.evaluate(() => typeof globalThis.__audiolens), 'undefined');
});
await check('a removed recording does not come back', async () => {
  const n = await page.evaluate(() => window.S.records.length), id = await page.evaluate(() => window.S.records[0].id);
  await cmd({ type: 'remove', id }); await until((k) => window.S.records.length === k - 1, n);
  await site.evaluate(() => { document.querySelector('audio').title = 'changed'; }); await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => window.S.records.length), n - 1);
});
await check('typed text never goes to a cloud spelling service or form history', async () => {
  await page.getByRole('tab', { name: 'Ключевые слова' }).click();
  const bad = await page.evaluate(() => [...document.querySelectorAll('textarea, input:not([type]), input[type=search]')].filter((e) => e.spellcheck || e.autocomplete !== 'off').map((e) => e.outerHTML.slice(0, 120)));
  assert.deepEqual(bad, []);
});
// Real work, then search of everything the browser wrote.
const secrets = { 'распознанный текст': 'португал тілін', 'ключевое слово': 'кодовоесловоальфа', 'набранный, но не добавленный текст': 'черновикбета', 'поиск': 'поискгамма' };
await connect('many.html');
await cmd({ type: 'clearQueue' });
await page.getByRole('tab', { name: 'Ключевые слова' }).click();
await page.fill('#new-triggers', secrets['ключевое слово']); await page.click('#add-triggers'); await page.fill('#new-triggers', secrets['набранный, но не добавленный текст']);
const second = await context.newPage(); await second.goto(`${base}app.html`); await second.waitForSelector('.row'); await second.fill('input[type=search]', secrets['поиск']);
await cmd({ type: 'files', files: [] });
const chosen = await page.evaluate(() => window.S.records.slice(0, 12).map((r) => ({ id: r.id, url: r.url })));
await cmd({ type: 'enqueue', ids: chosen.map((c) => c.id) });
// The browser moves large objects to disk only for a while, so the folder is watched during the work.
let blobs = 0; const watch = setInterval(async () => { for (const e of await readdir(profile, { recursive: true, withFileTypes: true }).catch(() => [])) if (e.isFile() && /blob_storage/.test(e.parentPath)) blobs++; }, 400);
await until((l) => l.every((id) => window.S.records.find((r) => r.id === id).status === 'done'), chosen.map((c) => c.id));
clearInterval(watch);
const heard = await page.evaluate(() => window.S.records.find((r) => r.preview.length > 30).preview.slice(0, 24));
secrets['распознанный текст'] = heard;
const wav = Buffer.from(await (await fetch(chosen[0].url)).arrayBuffer());
await page.waitForTimeout(6000); // the browser saves open tabs every few seconds
async function scan() {
  const needles = [...Object.entries(secrets).flatMap(([n, v]) => [[n, Buffer.from(v, 'utf8')], [n, Buffer.from(v, 'utf16le')]]), ['аудио', wav.subarray(wav.length >> 1, (wav.length >> 1) + 48)]];
  const hits = new Set(); let files = 0, bytes = 0, locked = 0;
  for (const e of await readdir(profile, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const p = join(e.parentPath, e.name);
    if (/netlog\.json$/.test(p)) continue;
    let data; try { data = await readFile(p); } catch { locked++; continue; }
    files++; bytes += data.length;
    for (const [n, b] of needles) if (data.includes(b)) hits.add(`${n}: ${p.slice(profile.length + 1)}`);
  }
  console.log(`      searched ${files} files, ${Math.round(bytes / 1048576)} MB, locked ${locked}`);
  return [...hits];
}
await check('while running: nothing of the work is in the browser profile on disk', async () => assert.deepEqual(await scan(), []));
await check('sound never leaves memory for a temporary file', async () => assert.equal(blobs, 0));
await check('extension storage holds only preferences', async () => {
  const s = await page.evaluate(async () => [Object.keys(localStorage).join(), sessionStorage.length, (await caches.keys()).length, (await indexedDB.databases()).length, document.cookie]);
  assert.deepEqual(s, ['audiolens-prefs', 0, 0, 0, '']);
});
await check('clearing the session: no data, no worker, page released', async () => {
  await cmd({ type: 'clearSession' });
  await until(() => !window.S.records.length && !window.S.triggers.length && window.S.engine.state === 'off' && window.S.connection.state === 'none');
  await page.waitForTimeout(500);
  const text = await page.evaluate(() => JSON.stringify(window.S) + document.body.innerText + [...document.querySelectorAll('input, textarea')].map((e) => e.value).join());
  for (const [n, v] of Object.entries(secrets)) assert.ok(!text.includes(v) , `${n} is still in the window`);
});
await check('console and page logs are empty', async () => assert.deepEqual(x.problems, []));
const { log } = await x.close({ keep: true });
await check('after closing the browser: the profile is clean', async () => assert.deepEqual(await scan(), []));
await check('network log of the whole browser: extension reached only its own files and the connected site', async () => {
  const j = JSON.parse(log), types = Object.fromEntries(Object.entries(j.constants.logEventTypes).map(([k, v]) => [v, k]));
  const outside = (u) => /^(https?|wss?|ftp):/.test(u) && !u.startsWith(SITE);
  const requests = j.events.filter((e) => e.params?.url && outside(e.params.url) && /URL_REQUEST_START_JOB/.test(types[e.type]));
  // The browser itself may check its "secure DNS"; such requests name no origin. Requests of pages and extensions always do.
  const kinds = new Map(); for (const e of requests) { const k = `${new URL(e.params.url).host}, initiator: ${e.params.initiator}`; kinds.set(k, (kinds.get(k) ?? 0) + 1); }
  console.log('      requests outside the site:', [...kinds].map(([k, n]) => `${k} ×${n}`).join('; ') || 'none');
  assert.deepEqual([...kinds.keys()].filter((k) => /initiator: \w[\w-]*:/.test(k)), [], 'asked by a page or an extension');
  assert.deepEqual([...kinds.keys()].filter((k) => !k.startsWith('dns.google,')), [], 'unexpected browser request');
  const names = new Set(j.events.filter((e) => /HOST_RESOLVER/.test(types[e.type]) && e.params?.host).map((e) => e.params.host).filter((h) => !/127\.0\.0\.1|~NOTFOUND|dns\.google/i.test(h)));
  assert.deepEqual([...names], [], 'names looked up');
  assert.ok(j.events.some((e) => e.params?.url?.startsWith(SITE) && /^http/.test(e.params.initiator)), 'the log does name initiators');
});
await x.dispose(); server.close(); server.closeAllConnections(); process.exit(failed ? 1 : 0);
