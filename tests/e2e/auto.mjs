// Automatic and manual recognition, page reload during the work, queue clearing, order and filter, live diagnostics.
import assert from 'node:assert/strict';
import { serve } from '../../test-site/server.mjs';
import { openExtension } from './browser.mjs';
const PORT = 8129, SITE = `http://127.0.0.1:${PORT}/`;
const server = await serve(PORT), x = await openExtension({ site: true }), { page, context } = x;
let failed = 0;
const check = async (name, f) => { try { await f(); console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n', String(e.message).slice(0, 700), JSON.stringify(await page.evaluate(() => window.S?.records.map((r) => [r.id, r.status, r.error])))); } };
await page.evaluate(() => { window.bus = new BroadcastChannel('audiolens-session'); window.bus.onmessage = (e) => { if (e.data.type === 'state') window.S = e.data.state; }; });
const cmd = (c) => page.evaluate((m) => window.bus.postMessage(m), c), until = (f, a, timeout = 30_000) => page.waitForFunction(f, a, { timeout, polling: 50 });
const site = await context.newPage();
const connect = async (path) => { await site.goto(SITE + path); const id = await page.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(u)).id, SITE); await cmd({ type: 'connect', tabId: id, origin: new URL(SITE).origin, title: 'Тест' }); };
const mode = (name) => page.getByRole('radio', { name }).click(), titles = () => page.locator('.row b').allTextContents();

await check('manual: nothing starts by itself', async () => {
  await connect('cards.html'); await until(() => window.S?.records.length === 4); await page.bringToFront();
  assert.equal(await page.getByRole('radio', { name: 'Вручную' }).getAttribute('aria-checked'), 'true');
  await page.waitForTimeout(1500);
  assert.ok(await page.evaluate(() => window.S.records.every((r) => r.status === 'awaiting')));
});
await check('one recording can be started by hand', async () => {
  await page.locator('.row').nth(1).click(); await page.getByRole('button', { name: 'Распознать', exact: true }).click();
  await until(() => window.S.records.filter((r) => r.status === 'done').length === 1);
});
await check('automatic: the waiting ones start, a new one is recognized without any click', async () => {
  await mode('Автоматически'); await until(() => window.S.records.every((r) => r.status === 'done'));
  await site.evaluate(() => document.querySelector('#new').click());
  await until(() => window.S.records.length === 5 && window.S.records.every((r) => r.status === 'done'));
});
await check('the choice is remembered; back to manual a new recording waits', async () => {
  await page.reload(); await page.waitForSelector('.row');
  await page.evaluate(() => { window.bus = new BroadcastChannel('audiolens-session'); window.bus.onmessage = (e) => { if (e.data.type === 'state') window.S = e.data.state; }; window.bus.postMessage({ type: 'hello' }); });
  assert.equal(await page.getByRole('radio', { name: 'Автоматически' }).getAttribute('aria-checked'), 'true');
  await mode('Вручную'); await until(() => window.S && !window.S.settings.autoQueue); await site.evaluate(() => [...document.querySelectorAll('#tabs button')].at(-1).click());
  await until(() => window.S.records.length === 7); await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.S.records.filter((r) => r.status === 'awaiting').length), 2);
});
await check('order and filter', async () => {
  await page.getByLabel('Порядок и отбор').click(); await page.getByLabel('По названию').check(); await page.getByLabel('Не распознанные').check(); await page.keyboard.press('Escape');
  assert.deepEqual(await titles(), ['23.10 13:20:44', '23.10 15:01:00']);
  await page.getByRole('button', { name: 'Показать все' }).click(); assert.equal((await titles()).length, 7);
});
await check('page reloaded again and again during automatic work: nothing is lost', async () => {
  await cmd({ type: 'clearSession' }); await mode('Автоматически'); await connect('many.html');
  for (let i = 0; i < 4; i++) { await site.waitForTimeout(900); await site.reload(); }
  await until(() => window.S.records.filter((r) => r.status === 'done').length >= 12, null, 60_000);
  assert.deepEqual(await page.evaluate(() => [window.S.records.length, window.S.records.filter((r) => ['error', 'unavailable'].includes(r.status)).length]), [120, 0]);
});
await check('live diagnostics show the real state; the queue is cleared by one button', async () => {
  await page.bringToFront(); await page.getByRole('tab', { name: 'Диагностика' }).click();
  const text = await page.locator('.single .group').first().innerText();
  assert.match(text, /Работает/); assert.match(text, /раз быстрее звука/); assert.match(text, /Подключено/); assert.match(text, /Процессор, потоков: \d/);
  await page.waitForSelector('.check-row:nth-child(9)'); assert.equal(await page.locator('.check-row[data-ok=false]').count(), 0, (await page.locator('.check-row[data-ok=false]').allInnerTexts()).join());
  await page.screenshot({ path: '.cache/shots/diag.png' });
  await page.getByLabel('Очистить очередь').click(); await until(() => !window.S.queue.length && !window.S.active);
  await page.waitForTimeout(800); assert.equal(await page.evaluate(() => window.S.active), null, 'cleared recordings must not start again by themselves');
});
await check('no external requests, clean console', async () => { assert.deepEqual(x.external, []); assert.deepEqual(x.problems, []); });
await page.getByRole('tab', { name: 'Записи' }).click(); const p = await context.newPage(); await p.setViewportSize({ width: 380, height: 700 }); await p.goto(`${x.base}panel.html`); await p.waitForSelector('.row'); await p.locator('#enqueue-all').click().catch(() => {}); await p.waitForTimeout(3000); await p.screenshot({ path: '.cache/shots/auto.png' });
await x.close(); server.close(); server.closeAllConnections(); process.exit(failed ? 1 : 0);
