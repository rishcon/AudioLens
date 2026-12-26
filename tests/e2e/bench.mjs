// usage: node tests/e2e/bench.mjs <plan> <threads> <model...>   -> .cache/results/<plan>-<threads>-<model>.json
import { mkdir, writeFile } from 'node:fs/promises';
import { openExtension, processMemory } from './browser.mjs';

const [plan, threads, ...models] = process.argv.slice(2);
await mkdir('.cache/results', { recursive: true });
for (const model of models) {
  const x = await openExtension();
  try {
    const { page } = x;
    await page.getByRole('tab', { name: 'Сравнение моделей' }).click();
    for (const box of await page.locator('fieldset input').all()) await box.setChecked((await box.getAttribute('value')) === model);
    await page.selectOption('#plan', plan);
    await page.locator('#threads').fill(threads);
    let peak = 0, polling = true;
    const poll = (async () => { while (polling) { peak = Math.max(peak, await processMemory(x.profile).catch(() => 0)); await new Promise((r) => setTimeout(r, 4000)); } })();
    await page.click('#bench-start');
    await page.waitForSelector('.columns[data-status=done], .columns[data-status=error]', { timeout: 3_000_000 });
    polling = false; await poll;
    const error = await page.locator('.error').allTextContents();
    const run = await page.evaluate(() => window.audiolensRuns?.[0]);
    if (run) await writeFile(`.cache/results/${plan}-${threads}-${model}.json`, JSON.stringify({ ...run, rendererPeakMb: peak, external: x.external }, null, 1));
    console.log(`\n## ${model} ${plan} t=${threads} load=${Math.round(run?.loadMs)}ms wasm=${Math.round(run?.report.wasmBytes / 1048576)}MB page=${Math.round(run?.pageBytes / 1048576)}MB rendererPeak=${peak}MB external=${x.external.length}`, ...error);
    const p = (n) => `${(n * 100).toFixed(1)}%`;
    for (const c of run?.report.conditions ?? []) console.log(`${c.condition.padEnd(12)} n=${c.clips} wer=${p(c.wer)} cer=${p(c.cer)} rtf=${c.rtf.toFixed(3)} ` + Object.entries(c.keywords).map(([m, k]) => `${m}: miss ${k.missed}/${k.expected} false ${k.false}/${k.reported}`).join(' | '));
    for (const l of run?.report.long ?? []) console.log(JSON.stringify(l));
    const problems = [...new Set(x.problems)];
    if (problems.length) console.log('console:', problems.slice(0, 5).map((s) => s.slice(0, 300)));
  } finally { await x.close(); }
}
