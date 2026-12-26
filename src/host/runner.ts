import { EngineSession } from '../app/session';
import { loadModelList } from '../core/asr/registry';
import type { Sound } from '../core/audio/source';
import type { LanguageChoice, ModelDescriptor } from '../core/asr/types';
import { Cancelled, type Timings } from '../core/pipeline';
import type { JobEvents } from '../core/session/session';
import type { Settings } from '../core/session/types';

/** Runs one job at a time in the recognition worker. */
export class Runner {
  private readonly engine = new EngineSession();
  private models: Promise<ModelDescriptor[]> | undefined;
  private cancelled = false;
  private early: Float32Array[] | null = null;
  private earlyEnd = false;

  constructor(private readonly baseUrl: string) {}

  /** Sound may start before the model is loaded: keep it. */
  expectLive(): void { this.early = []; this.earlyEnd = false; }
  pcm(data: Float32Array): void { if (this.early) this.early.push(data); else this.engine.send({ type: 'pcm', data }); }
  pcmEnd(): void { if (this.early) this.earlyEnd = true; else this.engine.send({ type: 'pcmEnd' }); }

  control(action: 'pause' | 'resume' | 'cancel' | 'release'): void {
    if (action === 'release') return this.engine.close();
    if (action === 'cancel') this.cancelled = true;
    this.engine.send({ type: action });
  }

  async run(audio: Sound | null, settings: Settings, language: LanguageChoice, on: JobEvents): Promise<Timings> {
    this.cancelled = false;
    const model = (await (this.models ??= loadModelList(this.baseUrl))).find((m) => m.id === settings.modelId);
    if (!model) throw new Error('Выбранной модели нет в сборке.');
    try {
      if (this.engine.model?.id !== model.id) on.engine({ state: 'loading', model: model.name, error: null });
      const loaded = await this.engine.load(model, settings.threads);
      on.engine({ state: 'ready', model: model.name, ...(loaded && { loadMs: loaded.loadMs, wasmBytes: loaded.memory.wasmBytes }) });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      on.engine({ state: 'error', error });
      throw new Error(`Модель не загрузилась: ${error}`);
    }
    if (this.cancelled) throw new Cancelled();
    return new Promise((resolve, reject) => {
      this.engine.onReply = (r) => {
        switch (r.type) {
          case 'opened': return on.opened(r.duration);
          case 'segment': return on.segment(r.segment, r.trimPrevious);
          case 'notes': return on.notes(r.notes);
          case 'extrasFailed': return on.extrasFailed();
          case 'progress': return on.progress(r.processed, r.timings, r.memory.wasmBytes);
          case 'done': return resolve(r.timings);
          case 'cancelled': return reject(new Cancelled());
          case 'error': return reject(new Error(r.message));
        }
      };
      const extras = { punctuation: settings.punctuation, speakers: settings.speakers };
      // Moved, not copied: only the worker holds the sound.
      if (audio) return this.engine.send({ type: 'transcribe', file: audio, language, extras }, Array.isArray(audio) ? audio.map((p) => p.buffer) : []);
      this.engine.send({ type: 'transcribeLive', language, extras });
      const early = this.early ?? [];
      this.early = null;
      for (const data of early) this.engine.send({ type: 'pcm', data });
      if (this.earlyEnd) this.engine.send({ type: 'pcmEnd' });
    });
  }
}
