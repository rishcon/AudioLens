// TIMEOUT_S changes the limit (55 s). Renderer memory is sampled during the run.
// usage: node tests/e2e/transcribe.mjs <model> <file> [keywords, comma separated] [screenshot.png]
import { openExtension, processMemory } from './browser.mjs';
const [model, file, keywords, shot] = process.argv.slice(2);
const x = await openExtension();
try {
  const { page } = x;
  await page.getByRole('tab', { name: 'Настройки' }).click();
  await page.waitForSelector('#model option');
  await page.selectOption('#model', model);
  if (keywords) { await page.getByRole('tab', { name: 'Ключевые слова' }).click(); await page.fill('#new-triggers', keywords.split(',').join('\n')); await page.click('#add-triggers'); }
  await page.getByRole('tab', { name: 'Записи' }).click();
  const memory = [];
  const timer = setInterval(() => processMemory(x.profile).then((m) => memory.push(m), () => {}), 5000);
  await page.setInputFiles('input[type=file]', file);
  await page.locator('.row').first().click();
  await page.waitForSelector('article.detail[data-status=done], article.detail[data-status=error]', { timeout: 1000 * Number(process.env.TIMEOUT_S ?? 55) }).catch(() => console.log('TIMEOUT'));
  clearInterval(timer);
  if (memory.length) console.log(`renderer MB: first ${memory[0]}, max ${Math.max(...memory)}, last ${memory.at(-1)}`);
  console.log(model, await page.locator('article.detail').getAttribute('data-status'), (await page.locator('.error').allTextContents()).join());
  console.log((await page.locator('.detail .status').innerText().catch(() => '')).replace(/\n+/g, ' '));
  console.log((await page.locator('.transcript').innerText()).slice(0, 1500));
  if (shot) await page.screenshot({ path: shot });
  console.log('external requests:', x.external.length, 'console:', [...new Set(x.problems)].slice(0, 4).map((s) => s.slice(0, 300)));
} finally { await x.close(); }
