// Real browser + unpacked extension with the network cut off at the resolver.
import { execFile } from 'node:child_process';
import { cp, link, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { chromium } from 'playwright';

/**
 * Copy of dist/ whose manifest grants access to the local test site. A real operator grants it
 * by clicking the toolbar icon, which cannot be automated.
 */
/** AUDIOLENS_DIST=path checks another build, e.g. an unpacked release. */
const DIST = resolve(process.env.AUDIOLENS_DIST ?? 'dist');

async function testBuild() {
  const out = await mkdtemp(resolve('.cache', 'dist-test-'));
  for (const e of await readdir(DIST, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const from = join(e.parentPath, e.name), to = join(out, from.slice(DIST.length + 1));
    await mkdir(dirname(to), { recursive: true });
    await link(from, to).catch(() => cp(from, to));
  }
  const manifest = JSON.parse(await readFile(join(DIST, 'manifest.json'), 'utf8'));
  // Unlink first: the file is a hard link to the real one.
  await rm(join(out, 'manifest.json'));
  await writeFile(join(out, 'manifest.json'), JSON.stringify({ ...manifest, host_permissions: ['http://127.0.0.1/*', 'http://localhost/*'] }));
  return out;
}

/** Chrome derives the id of an unpacked extension from its path. */
const idOf = (path) => [...createHash('sha256').update(Buffer.from(path, 'utf16le')).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

/** `site: true` leaves only this computer reachable and gives access to the test site. */
export async function openExtension({ site = false, wizard = false, netlog = false } = {}) {
  const profile = await mkdtemp(join(tmpdir(), 'audiolens-'));
  const dist = site ? await testBuild() : DIST;
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true, ignoreDefaultArgs: site ? ['--mute-audio'] : [], viewport: { width: 1280, height: 860 },
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost', '--autoplay-policy=no-user-gesture-required', ...(netlog ? [`--log-net-log=${join(profile, 'netlog.json')}`] : []),
      // Tab capture normally needs a click on the toolbar icon.
      ...(site ? [`--allowlisted-extension-id=${idOf(dist)}`] : [])],
  });
  const external = [], problems = [];
  context.on('request', (r) => { if (!/^(chrome-extension|blob|data|about):/.test(r.url()) && !(site && /^http:\/\/(127\.0\.0\.1|localhost):/.test(r.url()))) external.push(r.url()); });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const page = await context.newPage();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  const base = `chrome-extension://${new URL(worker.url()).host}/`;
  await page.goto(`${base}app.html`);
  if (!wizard) { await page.evaluate(() => localStorage.setItem('audiolens-prefs', '{"onboarded":true,"view":"time"}')); await page.reload(); }
  const dispose = async () => { await rm(profile, { recursive: true, force: true, maxRetries: 5 }); if (site) await rm(dist, { recursive: true, force: true, maxRetries: 5 }); };
  // `keep` leaves the profile on disk for inspection until dispose().
  const close = async ({ keep = false } = {}) => { await context.close(); const log = netlog ? await readFile(join(profile, 'netlog.json'), 'utf8') : ''; if (!keep) await dispose(); return { log }; };
  return { context, page, base, external, problems, profile, close, dispose };
}

const run = promisify(execFile);
/** Largest private memory of a single browser process started with this profile, MB. */
export async function processMemory(profile) {
  const name = profile.split(/[\\/]/).at(-1);
  const { stdout } = await run('powershell', ['-NoProfile', '-Command',
    `$r=Get-CimInstance Win32_Process -Filter "CommandLine like '%${name}%' and CommandLine like '%--type=renderer%'"; ($r | Measure-Object PrivatePageCount -Maximum).Maximum`]);
  return Math.round(Number(stdout) / 1048576);
}
