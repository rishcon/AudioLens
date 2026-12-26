import type { AsrEngine, ModelDescriptor } from './types';

type Factory = (d: any) => Promise<AsrEngine>;

/** A new model family = one entry here; a new model of a known family = one entry in models.json. */
const factories: Record<ModelDescriptor['kind'], Factory> = {
  ctc: async (d) => new (await import('./ctcEngine')).CtcEngine(d),
  whisper: async (d) => new (await import('./whisperEngine')).WhisperEngine(d),
};

export function createEngine(descriptor: ModelDescriptor): Promise<AsrEngine> {
  const factory = factories[descriptor.kind];
  if (!factory) throw new Error(`Неизвестный тип модели: ${(descriptor as { kind: string }).kind}`);
  return factory(descriptor);
}

/** Models used after recognition: punctuation and speakers. */
export async function loadHelperList(baseUrl: string): Promise<Pick<ModelDescriptor, 'id' | 'name' | 'files'>[]> {
  const response = await fetch(`${baseUrl}models/extras.json`);
  if (!response.ok) throw new Error('В сборке нет файла models/extras.json');
  return response.json();
}

export async function loadModelList(baseUrl: string): Promise<ModelDescriptor[]> {
  const response = await fetch(`${baseUrl}models/models.json`);
  if (!response.ok) throw new Error('В сборке нет файла models/models.json');
  return response.json();
}
