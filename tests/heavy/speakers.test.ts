// The shipped speaker separation on real phone calls with marked speakers. HEAVY=1 npx vitest run
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { pathToFileURL } from 'node:url';
import * as ort from 'onnxruntime-web/wasm';
import { Diarizer } from '../../src/core/annotate/diarizer';
import { Resampler } from '../../src/core/audio/resampler';

const dir = '.cache/samples/dialogs/', ref = JSON.parse(readFileSync(`${dir}ref.json`, 'utf8')) as Record<string, [number, number, string][]>;
function wav(name: string): Float32Array {
  const b = readFileSync(`${dir}${name}.wav`), rate = b.readUInt32LE(24), at = b.indexOf('data') + 8;
  const pcm = Float32Array.from({ length: (b.length - at) >> 1 }, (_, i) => b.readInt16LE(at + 2 * i) / 32768), r = new Resampler(rate);
  const a = r.push(pcm), z = r.flush(), out = new Float32Array(a.length + z.length); out.set(a); out.set(z, a.length); return out;
}
it('real calls', async () => {
  const run = 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.';
  ort.env.wasm.wasmPaths = { mjs: pathToFileURL(`${run}mjs`).href };
  ort.env.wasm.wasmBinary = readFileSync(`${run}wasm`);
  ort.env.wasm.numThreads = 1;
  vi.stubGlobal('fetch', async (path: string) => new Response(readFileSync(path)));
  const d = await Diarizer.load('public/');
  let bad = 0, all = 0, right = 0;
  for (const [name, turns] of Object.entries(ref).filter(([n]) => n.startsWith('call'))) {
    const pcm = wav(name); d.reset();
    for (let i = 0; i < pcm.length; i += 512) await d.push(pcm.subarray(i, i + 512), true);
    const who = [...new Set(turns.map((t) => t[2]))], words: { start: number; end: number; who: number }[] = [];
    for (let t = 0; t < 75; t += 0.3) { const at = turns.filter((x) => x[0] <= t && x[1] >= t + 0.3); if (at.length === 1 && turns.filter((x) => x[0] < t + 0.3 && x[1] > t).length === 1) words.push({ start: t, end: t + 0.3, who: who.indexOf(at[0]![2]) }); }
    const got = await d.assign(words), voices = new Set(got).size;
    let good = 0;
    for (let i = 0; i < Math.max(2, voices); i++) for (let j = 0; j < Math.max(2, voices); j++) if (i !== j) good = Math.max(good, words.filter((w, k) => (got[k] ?? 0) === (w.who === 0 ? i : w.who === 1 ? j : -1)).length);
    console.log(name, 'voices', voices, 'of', who.length, 'wrong', `${(100 * (1 - good / words.length)).toFixed(1)}%`);
    bad += words.length - good; all += words.length; right += Number(voices === who.length);
  }
  console.log('TOTAL', `${((100 * bad) / all).toFixed(1)}%`, 'count right', right);
  expect(bad / all).toBeLessThan(0.08);
}, 180_000);
