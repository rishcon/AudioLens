import type { ModelDescriptor } from '../core/asr/types';
import type { Reply, Request } from '../workers/protocol';

export const baseUrl = new URL('./', location.href).href;

/**
 * One worker per loaded model. A WebAssembly heap never shrinks, so switching models
 * ends the worker: this is the only reliable way to give the memory back.
 */
export class EngineSession {
  private worker: Worker | undefined;
  model: ModelDescriptor | undefined;
  threads = 0;
  onReply: (reply: Reply) => void = () => {};

  async load(model: ModelDescriptor, threads: number): Promise<Extract<Reply, { type: 'loaded' }> | null> {
    if (this.worker && this.model?.id === model.id && this.threads === threads) return null;
    this.close();
    const worker = new Worker(new URL('../workers/asr.worker.ts', import.meta.url), { type: 'module' });
    this.worker = worker;
    const loaded = await new Promise<Extract<Reply, { type: 'loaded' }>>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message || 'Не удалось запустить вычислительный модуль'));
      worker.onmessage = (e: MessageEvent<Reply>) => {
        if (e.data.type === 'loaded') resolve(e.data);
        else if (e.data.type === 'error') reject(new Error(e.data.message));
      };
      this.send({ type: 'load', model, threads, baseUrl });
    }).catch((error) => { if (this.worker === worker) this.close(); throw error; });
    this.model = model;
    this.threads = threads;
    worker.onmessage = (e: MessageEvent<Reply>) => this.onReply(e.data);
    worker.onerror = (e) => { this.close(); this.onReply({ type: 'error', message: `Вычислительный модуль остановлен: ${e.message}` }); };
    return loaded;
  }

  send(request: Request, move: Transferable[] = []): void { this.worker?.postMessage(request, move); }

  close(): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.model = undefined;
  }
}

export const maxThreads = navigator.hardwareConcurrency || 1;
export const threadsAvailable = () => self.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined';
export const defaultThreads = () => (threadsAvailable() ? Math.max(1, Math.min(4, Math.floor(maxThreads / 2))) : 1);

/** Memory of this page with its workers, measured by the browser. Null when the API is unavailable. */
export async function measurePageMemory(): Promise<number | null> {
  const api = (performance as { measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }> }).measureUserAgentSpecificMemory;
  if (!api || !self.crossOriginIsolated) return null;
  try { return (await api.call(performance)).bytes; } catch { return null; }
}
