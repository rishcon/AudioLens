import type { AsrEngine } from '../core/asr/types';
import { createEngine } from '../core/asr/registry';
import { AudioFormatError, LiveSource, openFile, type PcmSource } from '../core/audio/source';
import { SileroVad } from '../core/audio/vad';
import { runBenchmark } from '../core/bench/run';
import { Cancelled, Control, runPipeline } from '../core/pipeline';
import { Diarizer } from '../core/annotate/diarizer';
import { Punctuator } from '../core/annotate/punctuator';
import type { Helpers } from '../core/annotate/annotate';
import type { Extras, Reply, Request } from './protocol';

// Real size of every WebAssembly heap created here (models live there). Must run before ORT starts.
const heaps: WebAssembly.Memory[] = [];
WebAssembly.Memory = new Proxy(WebAssembly.Memory, {
  construct(target, args) {
    const memory = new target(...(args as [WebAssembly.MemoryDescriptor]));
    heaps.push(memory);
    return memory;
  },
});
const wasmBytes = () => heaps.reduce((n, m) => n + m.buffer.byteLength, 0);

const send = (reply: Reply) => self.postMessage(reply);
const vad = new SileroVad();
let engine: AsrEngine | undefined;
let control: Control | undefined;
let live: LiveSource | undefined;

let base = '';
const helpers: Helpers = {};
/** Loaded when first needed. Without them the text is still recognized, so a failure is only reported. */
async function prepare({ punctuation, speakers }: Extras): Promise<Helpers> {
  // Whisper writes punctuation itself.
  const marks = punctuation && engine?.descriptor.kind === 'ctc';
  try {
    if (marks) helpers.punctuator ??= await Punctuator.load(base);
    if (speakers) helpers.diarizer ??= await Diarizer.load(base);
  } catch { send({ type: 'extrasFailed' }); }
  return { ...(marks && helpers.punctuator && { punctuator: helpers.punctuator }), ...(speakers && helpers.diarizer && { diarizer: helpers.diarizer }) };
}

/** Error text shown to the operator. Never includes recognized text. */
function explain(error: unknown): string {
  if (error instanceof AudioFormatError) return error.message;
  const text = error instanceof Error ? error.message : String(error);
  if (/memory|allocat|OOM/i.test(text)) return `Не хватило памяти. Закройте лишние вкладки или выберите модель поменьше. (${text})`;
  return text;
}

async function handle(request: Request): Promise<void> {
  switch (request.type) {
    case 'load': {
      const { model, threads, baseUrl } = request;
      const started = performance.now();
      base = baseUrl;
      engine = await createEngine(model);
      await vad.load(baseUrl, threads);
      await engine.load({ threads, baseUrl });
      return send({ type: 'loaded', loadMs: performance.now() - started, threads, memory: { wasmBytes: wasmBytes() } });
    }
    case 'pcm': return live?.push(request.data);
    case 'pcmEnd': return live?.end();
    case 'transcribe': case 'transcribeLive': {
      if (!engine) throw new Error('Модель не загружена');
      control = new Control();
      let source: PcmSource;
      if (request.type === 'transcribe') source = await openFile(request.file);
      else source = live = new LiveSource();
      const extra = await prepare(request.extras);
      send({ type: 'opened', duration: source.duration });
      const { timings } = await runPipeline(source, engine, vad, request.language, control, {
        onSegment: (segment, trimPrevious) => send({ type: 'segment', segment, trimPrevious }),
        onNotes: (notes) => send({ type: 'notes', notes }),
        onProgress: (processed, t) => send({ type: 'progress', processed, timings: t, memory: { wasmBytes: wasmBytes() } }),
      }, {}, extra);
      return send({ type: 'done', timings, memory: { wasmBytes: wasmBytes() } });
    }
    case 'benchmark': {
      if (!engine) throw new Error('Модель не загружена');
      control = new Control();
      const report = await runBenchmark(request.items, request.plan, engine, vad, request.language, control, wasmBytes,
        (result, done, total) => send({ type: 'benchItem', result, done, total }));
      return send({ type: 'benchDone', report });
    }
    case 'pause': return control?.pause();
    case 'resume': return control?.unpause();
    case 'cancel': live?.end(); return control?.cancel();
  }
}

self.onmessage = (event: MessageEvent<Request>) => {
  handle(event.data).catch((error) => send(error instanceof Cancelled ? { type: 'cancelled' } : { type: 'error', message: explain(error) }));
};
