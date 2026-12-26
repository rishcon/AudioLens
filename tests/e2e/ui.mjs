// Setup wizard, themes, names from cards, page order, channel picker, "show on the site".
import assert from 'node:assert/strict';
import { serve } from '../../test-site/server.mjs';
import { openExtension } from './browser.mjs';
const PORT = 8125, SITE = `http://127.0.0.1:${PORT}/`;
const server = await serve(PORT), x = await openExtension({ site: true, wizard: true }), { page, context } = x;
let failed = 0;
const check = async (name, f) => { try { await f(); console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n', String(e.message).slice(0, 700)); } };
await page.evaluate(() => { window.bus = new BroadcastChannel('audiolens-session'); window.bus.onmessage = (e) => { if (e.data.type === 'state') window.S = e.data.state; }; });
const cmd = (c) => page.evaluate((m) => window.bus.postMessage(m), c);
const until = (f, arg) => page.waitForFunction(f, arg, { timeout: 8000, polling: 50 });
const titles = () => page.locator('.row b').allTextContents();
const site = await context.newPage();

await check('wizard: real checks, every step, remembered after reload', async () => {
  await page.waitForSelector('.setup .cells .cell:nth-child(7)', { timeout: 40_000 });
  assert.equal(await page.locator('.setup .mark[data-status=error]').count(), 0);
  const next = () => page.locator('.setup footer button').click();
  await next(); assert.match(await page.locator('h1').innerText(), /Сайт/);
  await next(); await next(); await page.getByRole('radio', { name: 'Экономно' }).click();
  await until(() => window.S.settings.threads === 2);
  await next(); await page.fill('#new-triggers', 'мадагаскар'); await page.click('#add-triggers');
  await next(); await next(); await page.waitForSelector('.desktop'); await page.reload(); await page.waitForSelector('.desktop');
  await page.evaluate(() => { window.bus = new BroadcastChannel('audiolens-session'); window.bus.onmessage = (e) => { if (e.data.type === 'state') window.S = e.data.state; }; window.bus.postMessage({ type: 'hello' }); });
  await until(() => window.S?.triggers.length === 1);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /мадагаскар/);
});
await check('names come from the cards, order is the order of the page', async () => {
  await site.goto(SITE + 'cards.html');
  const id = await page.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(u)).id, SITE);
  await cmd({ type: 'connect', tabId: id, origin: new URL(SITE).origin, title: 'Архив' });
  await until(() => document.querySelectorAll('.row').length === 4);
  assert.deepEqual(await titles(), ['23.10 15:16:42', '23.10 15:12:05', '23.10 14:58:31', '23.10 14:40:10']);
  await site.click('#new'); await until(() => document.querySelectorAll('.row').length === 5);
  assert.equal((await titles())[0], '23.10 15:20:00', 'a new recording is on top as on the page');
});
await check('channel picker: Esc cancels, a click is not passed to the site, the channel follows the site', async () => {
  await cmd({ type: 'pickChannel' }); await until(() => window.S.picking); await site.bringToFront(); await site.waitForTimeout(300);
  await site.keyboard.press('Escape'); await until(() => !window.S.picking);
  await cmd({ type: 'pickChannel' }); await until(() => window.S.picking); await site.waitForTimeout(300);
  await site.click('#tabs button:last-child'); await until(() => !window.S.picking && window.S.settings.channelRule);
  assert.equal(await site.locator('#tabs .active').innerText(), 'Канал 14', 'the click must not switch the channel');
  await until(() => window.S.records.every((r) => r.channel === 'Канал 14'));
  await site.click('#tabs button:last-child'); await until(() => window.S.records.length === 7);
  assert.deepEqual(await page.evaluate(() => window.S.records.filter((r) => r.channel === 'Канал 27').map((r) => r.caption)), ['23.10 15:01:00', '23.10 13:20:44']);
  assert.equal(await page.evaluate(() => window.S.records.filter((r) => r.channel === 'Канал 14').length), 5);
});
await check('show on the site highlights the card', async () => {
  await page.bringToFront(); await page.locator('.row', { hasText: '13:20:44' }).click();
  await page.getByLabel('Показать на сайте').click();
  await site.waitForFunction(() => document.getAnimations().length > 0, null, { timeout: 3000, polling: 50 });
});
await check('recognizing all goes from the top; keywords open the place', async () => {
  await page.bringToFront(); await page.click('#enqueue-all');
  await page.waitForFunction(() => window.S.records.every((r) => r.status === 'done'), null, { timeout: 40_000 });
  await page.getByRole('tab', { name: /Совпадения/ }).click(); await page.locator('.matches li button').first().click();
  await page.waitForSelector('.segment[data-here=true] .hit');
  await page.locator('input[aria-label="Поиск записей"]').fill('мадагаскар');
  await until(() => document.querySelectorAll('.row').length === 1);
});
await check('whole text is one paragraph and is copied as shown', async () => {
  await page.locator('input[aria-label="Поиск записей"]').fill(''); await page.locator('.row').first().click();
  await context.grantPermissions(['clipboard-read']);
  const got = {};
  for (const name of ['Текст', 'По времени']) { await page.getByRole('radio', { name }).click(); await page.click('#copy'); await page.getByText('Скопировано').waitFor(); got[name] = await page.evaluate(() => navigator.clipboard.readText()); if (name === 'Текст') { assert.equal(await page.locator('.segment').count(), 1); assert.equal((await page.locator('.segment p').innerText()).trim(), got[name]); } }
  assert.match(got['Текст'], /^[А-ЯӘҒҚҢӨҰҮҺІ]/); assert.doesNotMatch(got['Текст'], /\d\d:\d\d/); assert.match(got['По времени'], /^\d\d:\d\d /);
});
await check('theme switches at once and is remembered', async () => {
  await page.getByRole('tab', { name: 'Настройки' }).click();
  const bg = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  await page.getByRole('radio', { name: 'Тёмное' }).click(); assert.equal(await bg(), '#101012');
  await page.reload(); await page.waitForSelector('.desktop'); assert.equal(await bg(), '#101012');
  await page.getByRole('tab', { name: 'Настройки' }).click(); await page.getByRole('radio', { name: 'Светлое' }).click(); assert.equal(await bg(), '#f2f2f7');
});
await check('no horizontal scroll at any width', async () => {
  for (const width of [360, 700, 1000, 1400]) { await page.setViewportSize({ width, height: 800 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width)); }
});
await check('no external requests, clean console', async () => { assert.deepEqual(x.external, []); assert.deepEqual(x.problems, []); });
await x.close(); server.close(); server.closeAllConnections(); process.exit(failed ? 1 : 0);
