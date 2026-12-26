import * as ort from 'onnxruntime-web/wasm';

export const VAD_FRAME = 512;
const CONTEXT = 64;

/** Silero VAD: probability of speech for each 32 ms frame. */
export class SileroVad {
  private session?: ort.InferenceSession;
  private state = new Float32Array(2 * 128);
  private context = new Float32Array(CONTEXT);
  private readonly rate = new ort.Tensor('int64', BigInt64Array.of(16000n), []);

  async load(baseUrl: string, threads: number): Promise<void> {
    ort.env.wasm.wasmPaths = `${baseUrl}runtime/`;
    ort.env.wasm.numThreads = threads;
    this.session = await ort.InferenceSession.create(`${baseUrl}models/silero-vad/silero_vad.onnx`, {
      executionProviders: ['wasm'], intraOpNumThreads: 1, interOpNumThreads: 1,
    });
  }

  reset(): void {
    this.state = new Float32Array(2 * 128);
    this.context = new Float32Array(CONTEXT);
  }

  async process(frame: Float32Array): Promise<number> {
    const input = new Float32Array(CONTEXT + VAD_FRAME);
    input.set(this.context);
    input.set(frame, CONTEXT);
    this.context = input.slice(-CONTEXT);
    const out = await this.session!.run({
      input: new ort.Tensor('float32', input, [1, input.length]),
      state: new ort.Tensor('float32', this.state, [2, 1, 128]),
      sr: this.rate,
    });
    this.state = (out.stateN!.data as Float32Array).slice();
    return (out.output!.data as Float32Array)[0]!;
  }
}
