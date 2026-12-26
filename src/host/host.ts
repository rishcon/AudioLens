// Offscreen document: owns the session and the recognition worker, so closing any window stops nothing.
import { defaultThreads } from '../app/session';
import { loadModelList } from '../core/asr/registry';
import { readPrefs } from '../core/prefs';
import { CHANNEL, type Command, type HostEvent } from '../core/session/types';
import { Session } from '../core/session/session';
import { startTabCapture } from './capture';
import { PageLink } from './pageLink';
import { Runner } from './runner';
import type { FromBackground, ToBackground } from '../background/messages';

const channel = new BroadcastChannel(CHANNEL);
const background = (m: ToBackground) => { void chrome.runtime.sendMessage(m).catch(() => {}); };
const runner = new Runner(chrome.runtime.getURL(''));
const pages = new PageLink((items) => session.found(items), (rule) => { session.picked(rule); pages.setRule(session.state.settings.channelRule?.selector ?? null); });
let stopCapture: (() => void) | null = null;
let badge = '';

const session = new Session({
  run: (audio, settings, language, on) => runner.run(audio, settings, language, on),
  control: (action) => { if (action === 'cancel' && session.state.active === session.state.capturing) stopCapture?.(); runner.control(action); },
  fetch: (url, max) => pages.fetch(url, max),
  seek: (url, time) => pages.seek(url, time),
  show: (url) => pages.show(url),
  now: () => Date.now(),
  emit: (event: HostEvent) => {
    channel.postMessage(event);
    const unseen = session.state.records.reduce((n, r) => n + r.matches.filter((m) => !m.seen).length, 0);
    const text = unseen && session.state.settings.notify ? String(Math.min(unseen, 999)) : '';
    if (text !== badge) { badge = text; background({ to: 'background', type: 'badge', text }); }
  },
}, {
  modelId: 'gigaam-multilingual-ctc', threads: defaultThreads(), language: 'auto', autoQueue: false, maxQueue: 100, maxFileMb: 300,
  currentChannel: null, channelRule: null, notify: true, matching: { forms: true, fuzzy: null }, punctuation: true, speakers: true, ...readPrefs().settings,
});

// A light build may lack the model chosen in a fuller one.
void loadModelList(chrome.runtime.getURL('')).then((l) => {
  if (l[0] && !l.some((m) => m.id === session.state.settings.modelId)) session.handle({ type: 'settings', patch: { modelId: l[0].id } });
}).catch(() => {}); // a missing list is reported when recognition starts

function connect(tabId: number, origin: string, title: string) {
  pages.attach(tabId, origin);
  session.setConnection({ state: 'connected', tabId, origin, title });
  background({ to: 'background', type: 'inject', tabId });
}

function disconnect(state: 'none' | 'closed' | 'left' | 'unavailable') {
  const c = session.state.connection;
  pages.detach();
  session.setConnection(state === 'none' || c.state === 'none' ? { state: 'none' } : { state, origin: c.origin, title: c.title });
}

async function capture(streamId: string, title: string) {
  if (session.state.capturing) return;
  runner.expectLive();
  try {
    stopCapture = await startTabCapture(streamId, (pcm) => runner.pcm(pcm), () => { stopCapture = null; runner.pcmEnd(); session.captureEnded(); });
    session.startCapture(title);
  } catch {
    session.captureEnded('Не удалось получить звук вкладки. Нажмите значок AudioLens на нужной вкладке и попробуйте ещё раз.');
  }
}

channel.onmessage = (e: MessageEvent<Command>) => {
  const c = e.data;
  switch (c.type) {
    case 'connect': connect(c.tabId, c.origin, c.title); break;
    case 'disconnect': disconnect('none'); break;
    case 'capture': void capture(c.streamId, c.title); break;
    case 'pickChannel':
      if (pages.pickChannel()) { session.startPicking(); const s = session.state.connection; if ('tabId' in s) background({ to: 'background', type: 'focus', tabId: s.tabId }); }
      break;
    case 'stopCapture': stopCapture?.(); break;
    case 'clearSession': stopCapture?.(); pages.detach(); break;
  }
  session.handle(c);
  pages.setRule(session.state.settings.channelRule?.selector ?? null);
};

chrome.runtime.onMessage.addListener((m: FromBackground, sender) => {
  // Only our own service worker: content scripts always have a tab.
  if (m?.to !== 'host' || sender.id !== chrome.runtime.id || sender.tab) return;
  const c = session.state.connection;
  if (!('tabId' in c) || c.tabId !== m.tabId) return;
  if (m.type === 'closed') disconnect('closed');
  if (m.type === 'injectFailed') disconnect('unavailable');
  if (m.type === 'loading') { pages.attach(c.tabId, c.origin); session.setConnection({ ...c, state: 'waiting' }); }
  if (m.type === 'loaded') { if (m.origin === c.origin) connect(c.tabId, c.origin, m.title ?? c.title); else disconnect('left'); }
});
