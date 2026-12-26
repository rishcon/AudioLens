/** Contract between the application core and any speech recognition model. */
export interface AsrWord {
  text: string;
  /** Seconds, relative to the start of the PCM given to `transcribe`. */
  start: number;
  end: number;
  /** 0..1, or null when the model does not expose a usable score. */
  confidence: number | null;
}

/** How word times were obtained. `segment` = interpolated inside a segment, approximate. */
export type TimingKind = 'frame' | 'segment' | 'chunk';

export interface AsrResult {
  words: AsrWord[];
  timing: TimingKind;
  language?: Language;
}

export type Language = 'ru' | 'kk';
export type LanguageChoice = Language | 'auto';

export interface TranscribeOptions {
  language: LanguageChoice;
}

export interface LoadOptions {
  threads: number;
  /** Base URL of packaged files, always an extension URL. */
  baseUrl: string;
}

export interface AsrEngine {
  readonly descriptor: ModelDescriptor;
  load(options: LoadOptions): Promise<void>;
  /** 16 kHz mono PCM in [-1, 1], at most `descriptor.maxChunkSeconds` long. */
  transcribe(pcm: Float32Array, options: TranscribeOptions): Promise<AsrResult>;
  dispose(): Promise<void>;
}

export interface ModelFile { path: string; bytes: number; sha256: string }

interface BaseDescriptor {
  id: string;
  name: string;
  license: string;
  source: string;
  maxChunkSeconds: number;
  /** False when the model ignores the language option. */
  languageSelectable: boolean;
  files: ModelFile[];
}

export interface CtcDescriptor extends BaseDescriptor {
  kind: 'ctc';
  frontend: 'gigaam' | 'nemo80';
  modelFile: string;
  vocabFile: string;
  frameSeconds: number;
}

export interface WhisperDescriptor extends BaseDescriptor {
  kind: 'whisper';
  /** False for fine-tunes trained without timestamps: asking for them breaks end-of-text detection. */
  timestamps: boolean;
}

export type ModelDescriptor = CtcDescriptor | WhisperDescriptor;
