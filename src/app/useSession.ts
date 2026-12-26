import { useEffect, useState } from 'react';
import type { Segment } from '../core/pipeline';
import { keepSettings } from '../core/prefs';
import { CHANNEL, type Command, type HostEvent, type SessionState } from '../core/session/types';

const channel = new BroadcastChannel(CHANNEL);
const local = new Set<(change: (s: SessionState) => SessionState) => void>();

/** Settings and keywords are also applied here at once, so that controls never flicker while the host answers. */
export function command(c: Command): void {
  channel.postMessage(c);
  if (c.type === 'settings') keepSettings(c.patch);
  if (c.type === 'settings') local.forEach((f) => f((s) => ({ ...s, settings: { ...s.settings, ...c.patch } })));
  if (c.type === 'triggers') local.forEach((f) => f((s) => ({ ...s, triggers: c.triggers })));
}

async function openHost(): Promise<void> {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType] });
  if (contexts.length) return;
  await chrome.offscreen.createDocument({
    url: 'host.html', reasons: ['WORKERS', 'USER_MEDIA'] as chrome.offscreen.Reason[],
    justification: 'Local speech recognition continues while the popup and side panel are closed',
  }).catch((e) => { if (!/single offscreen/i.test(String(e))) throw e; });
}

/** Opens the background document when needed and waits until it answers. */
export async function ready(): Promise<SessionState> {
  await openHost();
  return new Promise((resolve) => {
    const ask = setInterval(() => command({ type: 'hello' }), 150);
    const listen = (e: MessageEvent<HostEvent>) => {
      if (e.data.type !== 'state') return;
      clearInterval(ask);
      channel.removeEventListener('message', listen);
      resolve(e.data.state);
    };
    channel.addEventListener('message', listen);
    command({ type: 'hello' });
  });
}

export function useSession(): { state: SessionState | null; error: string } {
  const [state, setState] = useState<SessionState | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const listen = (e: MessageEvent<HostEvent>) => { if (e.data.type === 'state') setState(e.data.state); };
    const apply = (change: (s: SessionState) => SessionState) => setState((s) => s && change(s));
    local.add(apply);
    channel.addEventListener('message', listen);
    ready().then(setState, (e) => setError(String(e)));
    return () => { local.delete(apply); channel.removeEventListener('message', listen); };
  }, []);
  return { state, error };
}

export function useTranscript(id: string | null): { segments: Segment[]; file: File | null } {
  const [value, setValue] = useState<{ id: string; segments: Segment[]; file: File | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    const listen = (e: MessageEvent<HostEvent>) => { if (e.data.type === 'transcript' && e.data.id === id) setValue({ id, segments: e.data.segments, file: e.data.file }); };
    channel.addEventListener('message', listen);
    command({ type: 'watch', id });
    return () => channel.removeEventListener('message', listen);
  }, [id]);
  return value && value.id === id ? value : { segments: [], file: null };
}
