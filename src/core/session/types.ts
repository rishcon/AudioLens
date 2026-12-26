import type { LanguageChoice } from '../asr/types';
import type { Segment, Timings } from '../pipeline';
import type { MatchOptions, MatchType, Trigger } from '../triggers/matcher';

export type RecordStatus = 'awaiting' | 'queued' | 'preparing' | 'transcribing' | 'paused' | 'done' | 'cancelled' | 'error' | 'unavailable';
export type RecordKind = 'page' | 'file' | 'capture';

export interface FoundMatch { key: string; trigger: string; type: MatchType; score: number; start: number; excerpt: string; seen: boolean }

/** `null` metadata means "unknown"; generated values are never put into the site's fields. */
export interface AudioRecord {
  id: string;
  number: number;
  kind: RecordKind;
  title: string | null;
  /** Text on the recording's card on the page. */
  caption: string | null;
  /** Beginning of the recognized text. */
  preview: string;
  sourceId: string | null;
  recordedAt: string | null;
  channel: string | null;
  channelFrom: 'site' | 'operator' | null;
  url: string | null;
  foundAt: number;
  duration: number | null;
  status: RecordStatus;
  error: string | null;
  processed: number;
  timings: Timings | null;
  matches: FoundMatch[];
  /** The player with this recording is on the connected page now. */
  onPage: boolean;
}

export interface Settings {
  modelId: string; threads: number; language: LanguageChoice; autoQueue: boolean; maxQueue: number; maxFileMb: number;
  /** Channel the operator declares open now; given to new recordings without a channel of their own. */
  currentChannel: string | null;
  /** Place on the page the operator pointed at as the channel name. */
  channelRule: { selector: string; sample: string } | null;
  /** Counter of new matches on the toolbar icon. */
  notify: boolean;
  matching: MatchOptions;
  /** Commas, sentence ends and capitals. */
  punctuation: boolean;
  /** Tell voices apart. */
  speakers: boolean;
}

export interface TriggerRule extends Trigger { channel: string | null }

export type Connection =
  | { state: 'none' }
  | { state: 'connected' | 'waiting'; tabId: number; origin: string; title: string }
  | { state: 'closed' | 'left' | 'unavailable'; origin: string; title: string };

export interface SessionState {
  connection: Connection;
  records: AudioRecord[];
  queue: string[];
  active: string | null;
  paused: boolean;
  capturing: string | null;
  engine: { state: 'off' | 'loading' | 'ready' | 'error'; model: string | null; wasmBytes: number; loadMs: number | null; error: string | null };
  settings: Settings;
  triggers: TriggerRule[];
  notice: string | null;
  /** The operator is choosing the channel name on the page now. */
  picking: boolean;
  /** Grows when the session is cleared: windows then forget what was typed and opened. */
  epoch: number;
  /** Sound of the current recording held in memory. */
  audioBytes: number;
}

export type Command =
  | { type: 'hello' }
  | { type: 'connect'; tabId: number; origin: string; title: string }
  | { type: 'disconnect' }
  | { type: 'capture'; streamId: string; title: string }
  | { type: 'stopCapture' }
  | { type: 'files'; files: File[] }
  | { type: 'enqueue'; ids: string[] }
  | { type: 'cancel' | 'remove' | 'top' | 'up' | 'down' | 'watch'; id: string }
  | { type: 'pause' | 'resume' | 'clearQueue' | 'clearSession' | 'releaseEngine' | 'dismissNotice' }
  | { type: 'setChannel'; id: string; channel: string | null }
  | { type: 'settings'; patch: Partial<Settings> }
  | { type: 'triggers'; triggers: TriggerRule[] }
  | { type: 'seen'; id: string; key: string | null }
  | { type: 'seek'; id: string; time: number }
  | { type: 'show'; id: string }
  | { type: 'pickChannel' };

export type HostEvent =
  | { type: 'state'; state: SessionState }
  | { type: 'transcript'; id: string; segments: Segment[]; file: File | null };

export const CHANNEL = 'audiolens-session';
