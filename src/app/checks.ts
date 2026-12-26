import type { ModelDescriptor } from '../core/asr/types';
import { baseUrl, maxThreads } from './session';

export interface Check { name: string; ok: boolean | null; detail: string }

export async function checkEnvironment(): Promise<Check[]> {
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  const adapter = await gpu?.requestAdapter().catch(() => null);
  const version = /(?:Chrome|Edg)\/(\d+)/.exec(navigator.userAgent)?.[1];
  const missing: string[] = [];
  for (const f of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
    if (!(await fetch(`${baseUrl}runtime/${f}`, { method: 'HEAD' }).then((r) => r.ok, () => false))) missing.push(f);
  }
  const codecs: [string, string][] = [['MP3', 'mp3'], ['AAC', 'mp4a.40.2'], ['Opus', 'opus'], ['Vorbis', 'vorbis'], ['FLAC', 'flac']];
  const unsupported: string[] = [];
  for (const [name, codec] of codecs) {
    // FLAC and Vorbis need a file header to be asked about; the browser then answers with a TypeError, not with "no".
    const answer = await AudioDecoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2 }).then((r) => r.supported, () => null);
    if (answer === false) unsupported.push(name);
  }
  return [
    { name: 'Браузер', ok: Number(version) >= 116, detail: version ? `Версия ${version}${Number(version) >= 116 ? '' : ', нужна 116 или новее'}` : 'Не определён' },
    { name: 'Режим расширения', ok: globalThis.chrome?.runtime?.getManifest?.().manifest_version === 3, detail: location.protocol === 'chrome-extension:' ? 'Manifest V3' : 'Страница открыта вне расширения' },
    { name: 'WebAssembly', ok: typeof WebAssembly === 'object', detail: '' },
    { name: 'Многопоточность', ok: self.crossOriginIsolated, detail: self.crossOriginIsolated ? `Логических процессоров: ${maxThreads}` : 'Недоступна: распознавание пойдёт в один поток и заметно медленнее' },
    { name: 'WebGPU', ok: adapter ? true : null, detail: adapter ? 'Доступен, но не используется: хватает процессора' : 'Недоступен. Это не мешает: вычисления идут на процессоре' },
    { name: 'Боковая панель', ok: Boolean(chrome.sidePanel), detail: chrome.sidePanel ? '' : 'Обновите браузер. Полный экран работает и без неё' },
    { name: 'Захват звука вкладки', ok: Boolean(chrome.tabCapture), detail: chrome.tabCapture ? '' : 'Недоступен. Распознавайте записи со страницы или файлы' },
    { name: 'Форматы звука', ok: unsupported.length === 0, detail: unsupported.length ? `Браузер не умеет: ${unsupported.join(', ')}` : 'MP3, AAC, Opus, Vorbis, FLAC, WAV' },
    { name: 'Файлы ONNX Runtime', ok: missing.length === 0, detail: missing.length ? `Нет файлов: ${missing.join(', ')}. Установите пакет заново` : 'На месте' },
  ];
}

export async function verifyModel(model: Pick<ModelDescriptor, 'id' | 'name' | 'files'>): Promise<Check> {
  for (const f of model.files) {
    const r = await fetch(`${baseUrl}models/${model.id}/${f.path}`).catch(() => null);
    if (!r?.ok) return { name: model.name, ok: false, detail: `Нет файла ${f.path}. Установите пакет заново` };
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()));
    if ([...digest].map((b) => b.toString(16).padStart(2, '0')).join('') !== f.sha256) return { name: model.name, ok: false, detail: `Файл ${f.path} повреждён. Установите пакет заново` };
  }
  return { name: model.name, ok: true, detail: 'Контрольные суммы совпадают' };
}

