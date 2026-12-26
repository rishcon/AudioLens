// End-to-end checks of the prototype in a real browser without network.
import assert from 'node:assert/strict';
import { openExtension } from './browser.mjs';
const S = '.cache/samples/';
const x = await openExtension();
const { page } = x;
let failed = 0;
const check = async (name, f) => { try { await f(); console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n', String(e.message).slice(0, 600)); } };
const finish = (status = 'done') => page.waitForSelector(`article.detail[data-status=${status}]`, { timeout: 50_000 });
const text = async () => (await page.locator('.transcript').innerText()).toLowerCase().replace(/[.,?]/g, '');
const run = async (file) => { const n = await page.locator('.row').count(); await page.setInputFiles('input[type=file]', S + file); await page.waitForFunction((k) => document.querySelectorAll('.row').length > k, n); await page.locator('.row').first().click(); };
const tab = (name) => page.getByRole('tab', { name }).click();
await check('page is isolated: threads are available', async () => assert.equal(await page.evaluate(() => crossOriginIsolated), true));
let reference;
for (const ext of ['flac', 'mp3', 'ogg', 'opus', 'm4a', 'webm']) {
  await check(`format ${ext}`, async () => {
    await run(`a.${ext}`); await finish();
    const got = (await text()).replace(/[\d:]+/g, '').replace(/\s+/g, ' ').trim();
    reference ??= got;
    assert.match(got, /древнем китае использовали уникальный способ/);
    const a = reference.split(' '), b = got.split(' ');
    assert.ok(Math.abs(a.length - b.length) <= 1 && b.filter((w) => !a.includes(w)).length <= 1, got);
  });
}
await check('damaged file gives a clear error and the app keeps working', async () => {
  await run('broken.mp3'); await finish('error');
  assert.match(await page.locator('.detail .error').innerText(), /повреждён|не поддерживается|нет звуковой/i);
  await run('a.flac'); await finish();
  assert.match(await text(), /древнем китае/);
});
await check('silence is not transcribed', async () => { await run('silence.wav'); await finish(); assert.match(await page.locator('.detail').innerText(), /Речь в записи не найдена/); });
await check('keywords: exact, form, fuzzy, phrase', async () => {
  await tab('Ключевые слова');
  await page.fill('#new-triggers', 'китае\nспособ\nуникальн\nособой династией\nабозночения\nвертолёт');
  await page.click('#add-triggers');
  await page.getByLabel(/Похожие слова/).check();
  await tab('Записи');
  await run('a.flac'); await finish();
  await tab(/Совпадения/);
  const rows = await page.locator('.matches li').evaluateAll((l) => l.map((e) => [e.querySelector('b').textContent, e.querySelector('small')?.dataset.type ?? 'exact', e.querySelector('time').textContent]));
  const type = (w) => rows.find((r) => r[0] === w)?.[1];
  assert.deepEqual(['способ', 'уникальн', 'особой династией', 'абозночения', 'вертолёт'].map(type), ['exact', 'form', 'exact', 'fuzzy', undefined], JSON.stringify(rows));
  await tab('Записи');
});
await check('partial results, pause, resume, cancel', async () => {
  await run('two-minutes.mp3');
  await page.waitForSelector('.segment'); // text appears before the end
  assert.equal(await page.locator('article.detail').getAttribute('data-status'), 'transcribing');
  await page.getByRole('button', { name: 'Приостановить распознавание' }).click();
  await page.waitForTimeout(3500);
  const at = await page.locator('.segment').count();
  await page.waitForTimeout(2500);
  assert.equal(await page.locator('.segment').count(), at, 'nothing may be added while paused');
  await page.getByRole('button', { name: 'Продолжить распознавание' }).click();
  await page.waitForFunction((n) => document.querySelectorAll('.segment').length > n, at);
  await page.getByLabel('Сведения и действия').click(); await page.getByRole('button', { name: 'Прервать распознавание' }).click();
  await finish('cancelled');
  await run('two-minutes.mp3'); await finish();
  const times = await page.locator('.segment .time').allTextContents();
  assert.deepEqual([...times].sort(), times);
});
await check('interface responds while recognizing', async () => {
  await run('two-minutes.mp3');
  await page.waitForSelector('.segment');
  const worst = await page.evaluate(() => new Promise((done) => { let last = performance.now(), max = 0; const end = last + 3000; const f = (t) => { max = Math.max(max, t - last); last = t; t < end ? requestAnimationFrame(f) : done(max); }; requestAnimationFrame(f); }));
  assert.ok(worst < 250, `longest frame ${worst} ms`);
  await finish();
});
await check('clearing removes results', async () => {
  await tab('Настройки'); await page.getByRole('button', { name: 'Очистить сессию' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Очистить' }).click(); await tab('Записи');
  await page.waitForFunction(() => !document.querySelector('.row, .segment'));
});
await check('only preferences are stored', async () => {
  const s = await page.evaluate(async () => ({ local: Object.keys(localStorage), words: /китае|способ|a\.flac/.test(JSON.stringify(localStorage)), session: sessionStorage.length, caches: (await caches.keys()).length, db: (await indexedDB.databases()).length }));
  assert.deepEqual(s, { local: ['audiolens-prefs'], words: false, session: 0, caches: 0, db: 0 });
});
await check('diagnostics and model checksums', async () => {
  await page.getByRole('tab', { name: 'Диагностика' }).click();
  await page.click('#verify');
  const listed = await page.evaluate(async () => (await Promise.all(['models', 'extras'].map(async (f) => (await (await fetch(`models/${f}.json`)).json()).length))).reduce((a, b) => a + b));
  await page.waitForFunction((n) => document.querySelector('.single')?.dataset.status === 'done' && document.querySelectorAll('.single > :last-child .check-row').length === n, listed, { timeout: 50_000 });
  assert.equal(await page.locator('.check-row[data-ok=false]').count(), 0, (await page.locator('.check-row[data-ok=false]').allInnerTexts()).join());
});
await check('no external requests', async () => assert.deepEqual(x.external, []));
await check('page cannot reach the network even if asked', async () => assert.equal(await page.evaluate(() => fetch('https://example.com/').then(() => 'open', () => 'blocked')), 'blocked'));
console.log('console problems:', [...new Set(x.problems)].slice(0, 6).map((s) => s.slice(0, 200)));
await x.close();
process.exit(failed ? 1 : 0);
