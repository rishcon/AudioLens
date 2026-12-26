import * as ort from 'onnxruntime-web/wasm';
import { ctcGreedy, parseVocab, type Vocab } from './ctcDecode';
import { gigaamFeatures, nemoFeatures } from './features';
import type { AsrEngine, AsrResult, CtcDescriptor, LoadOptions } from './types';

export class CtcEngine implements AsrEngine {
  private session?: ort.InferenceSession;
  private vocab?: Vocab;

  constructor(readonly descriptor: CtcDescriptor) {}

  async load({ baseUrl, threads }: LoadOptions): Promise<void> {
    ort.env.wasm.wasmPaths = `${baseUrl}runtime/`;
    ort.env.wasm.numThreads = threads;
    const dir = `${baseUrl}models/${this.descriptor.id}/`;
    const vocab = await fetch(dir + this.descriptor.vocabFile);
    if (!vocab.ok) throw new Error(`Нет файла словаря модели ${this.descriptor.name}`);
    this.vocab = parseVocab(await vocab.text());
    this.session = await ort.InferenceSession.create(dir + this.descriptor.modelFile, {
      executionProviders: ['wasm'], graphOptimizationLevel: 'all',
    });
  }

  async transcribe(pcm: Float32Array): Promise<AsrResult> {
    if (!this.session || !this.vocab) throw new Error('Модель не загружена');
    // The convolutional front end needs a minimum number of frames.
    if (pcm.length < 1600) return { words: [], timing: 'frame' };
    const f = this.descriptor.frontend === 'gigaam' ? gigaamFeatures(pcm) : nemoFeatures(pcm);
    const [features, length] = this.session.inputNames;
    const output = await this.session.run({
      [features!]: new ort.Tensor('float32', f.data, [1, f.mels, f.frames]),
      [length!]: new ort.Tensor('int64', BigInt64Array.of(BigInt(f.validFrames)), [1]),
    });
    const logProbs = output[this.session.outputNames[0]!]!;
    const [, frames, classes] = logProbs.dims as [number, number, number];
    const words = ctcGreedy(logProbs.data as Float32Array, frames, classes, this.vocab, this.descriptor.frameSeconds);
    for (const tensor of Object.values(output)) tensor.dispose();
    return { words, timing: 'frame' };
  }

  async dispose(): Promise<void> {
    await this.session?.release();
    this.session = undefined;
  }
}
