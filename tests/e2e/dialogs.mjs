// Speakers and punctuation on dialogues with a known answer, in the real browser. Speaker error is counted by words.
import { readFile } from 'node:fs/promises';
import { openExtension } from './browser.mjs';
const only = process.argv[2] ?? '', dir = '.cache/samples/dialogs/', ref = JSON.parse(await readFile(dir + 'ref.json', 'utf8')), names = Object.keys(ref).filter((n) => n.startsWith(only));
const x = await openExtension(), { page } = x;
await page.evaluate(() => { window.T = {}; window.bus = new BroadcastChannel('audiolens-session'); window.bus.onmessage = (e) => { if (e.data.type === 'state') window.S = e.data.state; if (e.data.type === 'transcript') window.T[e.data.id] = e.data.segments; }; });
await page.setInputFiles('input[type=file]', names.map((n) => `${dir}${n}.wav`));
await page.waitForFunction((k) => window.S?.records.length === k && window.S.records.every((r) => ['done', 'error'].includes(r.status)), names.length, { timeout: 100_000 });
await page.evaluate(() => window.S.records.forEach((r) => window.bus.postMessage({ type: 'watch', id: r.id }))); await page.waitForTimeout(1200);
const [records, texts, engine] = await page.evaluate(() => [window.S.records, window.T, window.S.engine]);
let bad = 0, all = 0, asr = 0, notes = 0, sound = 0;
for (const r of [...records].sort((a, b) => a.title.localeCompare(b.title))) {
  const turns = ref[r.title.replace('.wav', '')], words = (texts[r.id] ?? []).flatMap((s) => s.words), who = [...new Set(turns.map((t) => t[2]))];
  const pairs = words.flatMap((w) => { const m = (w.start + w.end) / 2, t = turns.filter((q) => q[0] <= m && m < q[1]); return t.length === 1 ? [[who.indexOf(t[0][2]), w.note.speaker ?? 0]] : []; });
  const found = new Set(words.map((w) => w.note?.speaker ?? 0)).size, count = (a, b) => pairs.filter((p) => p[0] === a && p[1] === b).length;
  let good = 0; for (let i = 0; i < found; i++) for (let j = 0; j < Math.max(found, 2); j++) if (i !== j) good = Math.max(good, count(0, i) + count(1, j)); if (found < 2) good = Math.max(count(0, 0), count(1, 0));
  bad += pairs.length - good; all += pairs.length; asr += r.timings.asrMs + r.timings.vadMs + r.timings.decodeMs; notes += r.timings.notesMs; sound += r.timings.audioSeconds;
  console.log(r.title.padEnd(10), r.status, `voices ${found}/${who.length}, words ${pairs.length}, wrong speaker ${(100 * (1 - good / pairs.length)).toFixed(1)}%`, `| recognition ${(r.timings.asrMs / 1000).toFixed(1)} s, marks and voices ${(r.timings.notesMs / 1000).toFixed(1)} s`);
}
console.log(`TOTAL wrong speaker ${(100 * bad / all).toFixed(1)}% of ${all} words; ${sound.toFixed(0)} s of sound; speed: recognition ${(asr / 1000 / sound).toFixed(3)}, marks and voices ${(notes / 1000 / sound).toFixed(3)}; wasm ${Math.round(engine.wasmBytes / 1048576)} MB`);
const show = records.find((r) => /^(ru0|kk0)/.test(r.title));
if (show) { await page.locator('.row', { hasText: show.title }).click(); const d = page.getByRole('radio', { name: 'Диалог' }); await d.click({ timeout: 4000 }).catch(() => console.log('one voice: no dialogue view')); await page.waitForTimeout(400); await page.screenshot({ path: `.cache/shots/dialog-${only || 'all'}.png` }); console.log(await page.locator('.transcript').innerText()); }
console.log([...new Set(x.problems)].slice(0, 4)); await x.close(); process.exit(0);
