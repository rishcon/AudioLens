// Compares our front ends with the reference numpy implementation (scripts/reference_fixture.py).
import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { gigaamFeatures, nemoFeatures, type Features } from '../../src/core/asr/features';

const fixture = JSON.parse(readFileSync('tests/fixtures/reference.json', 'utf8')) as {
  file: string; gigaam_shape: number[]; gigaam_feat: number[][]; nemo_shape: number[]; nemo_feat: number[][]; lens: [number, number];
}[];

function readWav(path: string): Float32Array {
  const b = readFileSync(path);
  const at = b.indexOf('data') + 8, float = b.readUInt16LE(20) === 3;
  const n = Math.floor((b.length - at) / (float ? 4 : 2));
  return Float32Array.from({ length: n }, (_, i) => (float ? b.readFloatLE(at + i * 4) : b.readInt16LE(at + i * 2) / 32768));
}

const worst = (f: Features, want: number[][]) => {
  let d = 0;
  want.forEach((column, j) => column.forEach((v, i) => { d = Math.max(d, Math.abs(f.data[i * 7 * f.frames + j * 50]! - v)); }));
  return d;
};

for (const r of fixture) {
  it.skipIf(!existsSync(r.file))(`matches the reference on ${r.file.split('/').at(-1)}`, () => {
    const pcm = readWav(r.file);
    const g = gigaamFeatures(pcm), n = nemoFeatures(pcm);
    expect([1, g.mels, g.frames]).toEqual(r.gigaam_shape);
    expect([1, n.mels, n.frames]).toEqual(r.nemo_shape);
    expect([g.validFrames, n.validFrames]).toEqual(r.lens);
    expect(worst(g, r.gigaam_feat)).toBeLessThan(0.02);
    expect(worst(n, r.nemo_feat)).toBeLessThan(0.02);
  });
}
