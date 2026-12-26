import { ALL_FORMATS, AudioSampleSink, BlobSource, CustomSource, Input } from 'mediabunny';
import { Resampler } from './resampler';

/** Any origin of audio: a file, a captured tab, a site adapter. Always yields 16 kHz mono PCM. */
export interface PcmSource {
  /** Seconds, or null when unknown (live capture). */
  readonly duration: number | null;
  stream(): AsyncIterable<Float32Array>;
}

export class AudioFormatError extends Error {}

/**
 * The operator's own file, or sound received from the site in pieces. Pieces are never made into a Blob:
 * the browser moves Blobs to files on disk, and recordings must stay in memory.
 */
export type Sound = File | Uint8Array<ArrayBuffer>[];

export function piecesSource(parts: Uint8Array<ArrayBuffer>[]): CustomSource {
  const starts: number[] = [];
  let size = 0;
  for (const p of parts) { starts.push(size); size += p.length; }
  return new CustomSource({
    prefetchProfile: 'fileSystem', // without it a long MP3 is read in 100 000 tiny pieces
    getSize: () => size,
    read: (start, end) => {
      const out = new Uint8Array(end - start);
      let lo = 0, hi = parts.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m]! <= start) lo = m; else hi = m - 1; }
      for (let i = lo; i < parts.length && starts[i]! < end; i++) {
        const piece = parts[i]!.subarray(Math.max(0, start - starts[i]!), end - starts[i]!);
        out.set(piece, Math.max(0, starts[i]! - start));
      }
      return out;
    },
  });
}

/** Demuxes and decodes piece by piece, so an hour-long recording never sits in memory as PCM. */
export async function openFile(file: Sound | Blob): Promise<PcmSource> {
  const input = new Input({ formats: ALL_FORMATS, source: Array.isArray(file) ? piecesSource(file) : new BlobSource(file) });
  let track, duration;
  try {
    track = await input.getPrimaryAudioTrack();
    duration = track ? await track.computeDuration() : 0;
  } catch {
    throw new AudioFormatError('Файл повреждён или его формат не поддерживается.');
  }
  if (!track) throw new AudioFormatError('В файле нет звуковой дорожки.');
  if (!(await track.canDecode())) throw new AudioFormatError(`Браузер не умеет декодировать этот звук (${track.codec ?? 'неизвестный кодек'}).`);
  const audio = track;
  return {
    duration,
    async *stream() {
      let resampler: Resampler | undefined;
      for await (const sample of new AudioSampleSink(audio).samples()) {
        try {
          const { numberOfFrames: frames, numberOfChannels: channels, sampleRate } = sample;
          const mono = new Float32Array(frames);
          const plane = new Float32Array(frames);
          for (let c = 0; c < channels; c++) {
            sample.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
            for (let i = 0; i < frames; i++) mono[i]! += plane[i]! / channels;
          }
          if (resampler?.inputRate !== sampleRate) resampler = new Resampler(sampleRate);
          yield resampler.push(mono);
        } finally {
          sample.close();
        }
      }
      if (resampler) yield resampler.flush();
    },
  };
}

export function pcmSource(pcm: Float32Array): PcmSource {
  return {
    duration: pcm.length / 16000,
    async *stream() { for (let i = 0; i < pcm.length; i += 16000) yield pcm.subarray(i, i + 16000); },
  };
}

export async function readAll(source: PcmSource): Promise<Float32Array> {
  const parts: Float32Array[] = [];
  let n = 0;
  for await (const p of source.stream()) { parts.push(p.slice()); n += p.length; }
  const out = new Float32Array(n);
  n = 0;
  for (const p of parts) { out.set(p, n); n += p.length; }
  return out;
}

/** Sound that arrives in real time. Keeps only what is not recognized yet. */
export class LiveSource implements PcmSource {
  readonly duration = null;
  private parts: Float32Array[] = [];
  private pending = 0;
  private ended = false;
  private wake: (() => void) | undefined;
  constructor(private readonly maxPendingSeconds = 600) {}

  push(pcm: Float32Array): void {
    if (this.ended) return;
    this.parts.push(pcm);
    this.pending += pcm.length;
    if (this.pending > this.maxPendingSeconds * 16000) this.ended = true;
    this.wake?.();
  }

  end(): void { this.ended = true; this.wake?.(); }

  async *stream(): AsyncGenerator<Float32Array> {
    for (;;) {
      const next = this.parts.shift();
      if (next) { this.pending -= next.length; yield next; } else if (this.ended) return;
      else await new Promise<void>((r) => { this.wake = r; });
    }
  }
}
