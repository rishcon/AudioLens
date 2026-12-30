// The shipped punctuation model in the browser engine: quality on known texts and agreement with the Python measurement.
// Data: python scripts/measure_punctuation.py export
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { pathToFileURL } from 'node:url';
import * as ort from 'onnxruntime-web/wasm';
import { Punctuator } from '../../src/core/annotate/punctuator';

type Row = [word: string, mark: string, upper: boolean, pyMark: string, pyUpper: boolean];
it('marks in the browser engine', async () => {
  const run = 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.';
  ort.env.wasm.wasmPaths = { mjs: pathToFileURL(`${run}mjs`).href };
  ort.env.wasm.wasmBinary = readFileSync(`${run}wasm`);
  ort.env.wasm.numThreads = 1;
  // Paths go to ORT too, so both read the file from disk.
  vi.stubGlobal('fetch', async (path: string) => new Response(readFileSync(path)));
  const p = await Punctuator.load('public/');
  const sets = JSON.parse(readFileSync('.cache/samples/punctuation.json', 'utf8')) as Record<string, Row[][]>;
  for (const [name, texts] of Object.entries(sets)) {
    let same = 0, all = 0, ms = 0;
    const f = (k: string, t: Row[], got: { mark: string }[], c: number[]) => t.forEach((r, i) => { const a = r[1] === k, b = got[i]!.mark === k; if (a && b) c[0]!++; else if (b) c[1]!++; else if (a) c[2]!++; });
    const dot = [0, 0, 0], comma = [0, 0, 0], pyDot = [0, 0, 0], pyComma = [0, 0, 0];
    for (const t of texts) {
      const at = performance.now(), got = await p.run(t.map((r) => r[0]));
      ms += performance.now() - at; all += t.length;
      same += got.filter((g, i) => g.mark === t[i]![3] && g.upper === t[i]![4]).length;
      f('.', t, got, dot); f(',', t, got, comma);
      const py = t.map((r) => ({ mark: r[3] })); f('.', t, py, pyDot); f(',', t, py, pyComma);
    }
    const f1 = ([a, b, c]: number[]) => (200 * a!) / (2 * a! + b! + c!);
    console.log(`${name}: "." ${f1(dot).toFixed(0)} (${f1(pyDot).toFixed(0)})  "," ${f1(comma).toFixed(0)} (${f1(pyComma).toFixed(0)})  same as Python ${((100 * same) / all).toFixed(1)}%  ${(ms / all).toFixed(1)} ms per word, 1 thread`);
    // int8 rounding differs between engines, so single marks may differ; the quality may not.
    expect(f1(dot)).toBeGreaterThan(f1(pyDot) - 3);
    expect(f1(comma)).toBeGreaterThan(f1(pyComma) - 3);
    expect(same / all).toBeGreaterThan(0.9);
  }
}, 200_000);
