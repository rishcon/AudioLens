// Installed Chrome or Edge, unmodified dist/, temporary profile. The toolbar icon is "clicked" through DevTools,
// so access to the tab is granted by the browser exactly as for the operator.
// usage: node tests/e2e/branded.mjs <browser.exe>
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { serve } from '../../test-site/server.mjs';

const [exe] = process.argv.slice(2);
const PORT = 8200 + Math.floor(Math.random() * 500), server = await serve(PORT);
const profile = await mkdtemp(join(tmpdir(), 'audiolens-'));
const child = spawn(exe, [`--user-data-dir=${profile}`, '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
  '--no-first-run', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let id = 0, rest = '';
const waiting = new Map();
child.stdio[4].on('data', (d) => {
  rest += d;
  for (let i; (i = rest.indexOf('\0')) >= 0; rest = rest.slice(i + 1)) {
    const m = JSON.parse(rest.slice(0, i));
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result); }
  }
});
const call = (method, params = {}, sessionId) => new Promise((ok, reject) => {
  waiting.set(++id, { resolve: ok, reject });
  child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
});
const killer = setTimeout(() => { console.log('TIMEOUT'); child.kill(); process.exit(1); }, 55_000);
try {
  console.log((await call('Browser.getVersion')).product);
  const ext = await call('Extensions.loadUnpacked', { path: resolve(process.env.AUDIOLENS_DIST ?? 'dist') });
  const attach = async (targetId) => {
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    const js = async (expression) => {
      const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    return { js, until: async (e) => { while (!(await js(e).catch(() => false))) await new Promise((r) => setTimeout(r, 200)); } };
  };
  const open = async (url) => { const { targetId } = await call('Target.createTarget', { url }); return { targetId, ...(await attach(targetId)) }; };
  const site = await open(`http://127.0.0.1:${PORT}/live.html`);
  await site.until(`document.readyState === 'complete' && !!document.querySelector('#play')`);
  await call('Target.activateTarget', { targetId: site.targetId });
  const tab = (await call('Target.getTargets', { filter: [{ type: 'tab' }] })).targetInfos.find((t) => t.url.endsWith('/live.html'));
  await call('Extensions.triggerAction', { id: ext.id, targetId: tab.targetId });
  let info;
  while (!(info = (await call('Target.getTargets', { filter: [{}] })).targetInfos.find((t) => t.url.endsWith('/popup.html')))) await new Promise((r) => setTimeout(r, 200));
  const popup = await attach(info.targetId);
  await popup.until(`!!document.querySelector('#connect')`);
  await popup.js(`document.querySelector('#connect').click()`);
  await popup.until(`!!document.querySelector('#disconnect')`);
  await popup.js(`document.querySelector('#capture').click()`);
  await popup.until(`!!document.querySelector('#stop-capture') || !!document.querySelector('.error')`);
  console.log('popup:', (await popup.js(`document.body.innerText`)).replace(/\n+/g, ' | '));
  await site.js(`document.querySelector('#play').click()`);
  const app = await open(`chrome-extension://${ext.id}/app.html`);
  await app.until(`!!document.querySelector('#skip-setup')`);
  await app.js(`document.querySelector('#skip-setup').click()`);
  await app.until(`!!document.querySelector('.row')`);
  await app.js(`document.querySelector('.row').click()`);
  await app.until(`/китае/i.test(document.querySelector('.transcript')?.innerText)`);
  console.log('live text:', (await app.js(`document.querySelector('.transcript').innerText`)).replace(/\n+/g, ' '));
  // Same tab, same site, next page: access must survive, recordings must be found.
  await site.js(`location.href = '/standard.html'`);
  await app.until(`document.querySelectorAll('.row').length === 5`);
  console.log('after moving inside the site:', (await app.js(`document.querySelector('.source-button').innerText + ' | ' + [...document.querySelectorAll('.row b')].map((b) => b.innerText).join(', ')`)).replace(/\n+/g, ' '));
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; } finally {
  clearTimeout(killer); server.close(); server.closeAllConnections();
  await call('Browser.close').catch(() => {});
  await new Promise((r) => (child.exitCode !== null ? r() : child.once('exit', r)));
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 }).catch(() => {});
}
