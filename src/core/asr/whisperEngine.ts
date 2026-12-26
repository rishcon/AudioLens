import { AutoProcessor, AutoTokenizer, Tensor, WhisperForConditionalGeneration, env } from '@huggingface/transformers';
import { interpolateWords, parseWhisperTokens } from './whisperDecode';
import type { AsrEngine, AsrResult, AsrWord, Language, LoadOptions, TranscribeOptions, WhisperDescriptor } from './types';

const START = 50258;
const LANGUAGE_TOKEN: Record<Language, number> = { ru: 50263, kk: 50316 };

export class WhisperEngine implements AsrEngine {
  private model: any;
  private processor: any;
  private tokenizer: any;

  constructor(readonly descriptor: WhisperDescriptor) {}

  async load({ baseUrl, threads }: LoadOptions): Promise<void> {
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.localModelPath = `${baseUrl}models/`;
    // Nothing may be written to Cache Storage.
    env.useBrowserCache = false;
    (env as any).useWasmCache = false;
    const wasm = env.backends.onnx.wasm!;
    wasm.wasmPaths = `${baseUrl}runtime/`;
    wasm.numThreads = threads;
    const { id } = this.descriptor;
    this.processor = await AutoProcessor.from_pretrained(id);
    this.tokenizer = await AutoTokenizer.from_pretrained(id);
    for (const [language, token] of Object.entries(LANGUAGE_TOKEN)) {
      const [actual] = this.tokenizer.encode(`<|${language}|>`, { add_special_tokens: false });
      if (actual !== token) throw new Error(`Неожиданный токен языка ${language}: ${actual}`);
    }
    this.model = await WhisperForConditionalGeneration.from_pretrained(id, { dtype: 'q8', device: 'wasm' });
  }

  /** Compares only Russian and Kazakh: the two languages the product supports. */
  private async detect(inputs: any): Promise<Language> {
    const out = await this.model({ ...inputs, decoder_input_ids: new Tensor('int64', [BigInt(START)], [1, 1]) });
    const logits = out.logits.data as Float32Array;
    return logits[LANGUAGE_TOKEN.kk]! > logits[LANGUAGE_TOKEN.ru]! ? 'kk' : 'ru';
  }

  async transcribe(pcm: Float32Array, options: TranscribeOptions): Promise<AsrResult> {
    if (!this.model) throw new Error('Модель не загружена');
    const seconds = pcm.length / 16000;
    if (seconds < 0.1) return { words: [], timing: 'chunk' };
    const inputs = await this.processor(pcm);
    const language = options.language === 'auto' ? await this.detect(inputs) : options.language;
    const output = await this.model.generate({
      ...inputs, language, task: 'transcribe', return_timestamps: this.descriptor.timestamps,
      max_new_tokens: Math.min(440, Math.ceil(32 + seconds * 14)),
      // Stops decoder loops, the most common Whisper failure on noise.
      no_repeat_ngram_size: 5,
    });
    const ids = Array.from(output.data as BigInt64Array, Number);
    const { segments, timed } = parseWhisperTokens(ids, seconds);
    const words: AsrWord[] = segments.flatMap((s) =>
      interpolateWords(this.tokenizer.decode(s.tokens, { skip_special_tokens: true }), s.start, s.end));
    return { words, timing: timed ? 'segment' : 'chunk', language };
  }

  async dispose(): Promise<void> {
    await this.model?.dispose();
    this.model = undefined;
  }
}
