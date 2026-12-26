import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { annotate } from '../../src/core/annotate/annotate';
import { clusterVoices, type VoicePrint } from '../../src/core/annotate/cluster';
import { Unigram } from '../../src/core/annotate/unigram';
import type { Mark } from '../../src/core/annotate/types';
import { asPlainText, blocksOf } from '../../src/ui/Transcript';

const vocabFile = 'public/models/punctuation/vocab.json';
it.skipIf(!existsSync(vocabFile))('splits words exactly like SentencePiece', () => {
  const v = JSON.parse(readFileSync(vocabFile, 'utf8')), u = new Unigram(v.pieces, v.unk);
  const words = JSON.parse(readFileSync('tests/fixtures/unigram.json', 'utf8')) as [string, number[]][];
  expect(words.length).toBeGreaterThan(400);
  for (const [w, ids] of words) expect([w, u.encode(w).ids]).toEqual([w, ids]);
});

const print = (window: number, voice: number, vector: number[], seconds = 4): VoicePrint => { const n = Math.hypot(...vector); return { window, voice, vector: Float32Array.from(vector, (x) => x / n), seconds }; };
it('joins alike voices, keeps different ones apart, drops moments', () => {
  const l = clusterVoices([print(0, 0, [1, 0, 0]), print(0, 1, [0, 1, 0]), print(1, 0, [0.1, 1, 0]), print(1, 1, [1, 0.1, 0]), print(2, 0, [0.6, 0.1, 1], 0.5)]);
  expect(l[0]).toBe(l[3]); expect(l[1]).toBe(l[2]); expect(l[0]).not.toBe(l[1]);
  expect(l[4]).toBe(l[0]); // too short to be a third person
});
it('two voices of one window are never one person, a single voice gives one speaker', () => {
  expect(new Set(clusterVoices([print(0, 0, [1, 0]), print(0, 1, [1, 0.01])])).size).toBe(2);
  expect(new Set(clusterVoices([0, 1, 2, 3].map((i) => print(i, 0, [1, i / 20])))).size).toBe(1);
  expect([...clusterVoices([])]).toEqual([]);
});
it('clusters an hour of windows quickly', () => {
  const voices = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
  const l = clusterVoices(Array.from({ length: 1500 }, (_, i) => print(i >> 1, i & 1, voices[(i & 1) + ((i >> 5) % 2)]!.map((x, k) => x + Math.sin(i * 7 + k) / 8))));
  expect(new Set(l).size).toBe(3);
}, 8000);

const w = (text: string, start: number) => ({ text, start, end: start + 0.4, confidence: 1 });
const punctuator = { run: async (l: string[]) => l.map((_, i) => ({ mark: (i === l.length - 1 ? '.' : '') as Mark, upper: i === 0 })) };
it('a jump of voice or a pause does not tear the whole text; words stay as recognized', async () => {
  const words = [w('он', 0), w('съездил', 0.5), w('с', 1), w('женой', 5), w('да', 6)];
  const notes = await annotate(words, { punctuator, diarizer: { reset() {}, push: async () => {}, assign: async () => [0, 0, 1, 2, 0] } });
  const noted = words.map((x, i) => ({ ...x, note: notes[i]! })), segments = [{ id: 0, start: 0, end: 7, timing: 'frame' as const, overlapped: false, words: noted }];
  expect(asPlainText(segments, 'text')).toBe('Он съездил с женой да.');
  expect(asPlainText(segments, 'dialog')).toBe('Говорящий 1: Он съездил\nГоворящий 2: с\nГоворящий 3: женой\nГоворящий 1: да.');
  expect(asPlainText(segments, 'time')).toBe('00:00 Он съездил с женой да.');
  expect(words.map((x) => x.text)).toEqual(['он', 'съездил', 'с', 'женой', 'да']);
});
it('only a very long text is divided, at the end of a sentence', () => {
  const long = Array.from({ length: 400 }, (_, i) => ({ ...w('слово', i), note: { mark: (i % 10 === 9 ? '.' : '') as Mark, upper: false, speaker: i % 2 } }));
  expect(blocksOf(long, 'text').map((b) => b.words.length)).toEqual([150, 150, 100]);
});
