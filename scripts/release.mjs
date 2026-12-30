// Release package: the extension with the approved model only, instructions as plain HTML, licences, checksums, zip.
// usage: npm run release   (after everything in public/models is prepared)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, cp, link, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { marked } from 'marked';

const MODEL = 'gigaam-multilingual-ctc';
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
if (JSON.parse(await readFile('manifest.json', 'utf8')).version !== version) throw new Error('Versions in package.json and manifest.json differ');
const out = `release/AudioLens-${version}`, app = join(out, 'AudioLens');
await rm(out, { recursive: true, force: true });
await rm(`${out}.zip`, { force: true });
const put = async (from, to) => { await mkdir(dirname(to), { recursive: true }); await link(from, to).catch(() => copyFile(from, to)); };
const files = async (dir) => (await readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));

// Extension
const models = JSON.parse(await readFile('dist/models/models.json', 'utf8')).filter((m) => m.id === MODEL);
const helpers = JSON.parse(await readFile('dist/models/extras.json', 'utf8'));
if (models.length !== 1) throw new Error(`No model ${MODEL}`);
const kept = new Set([MODEL, 'silero-vad', ...helpers.map((h) => h.id)]);
for (const f of await files('dist')) {
  const p = f.slice('dist'.length + 1), [top, name] = p.split(/[\\/]/);
  if (top === 'models' && (name === 'models.json' || (!name.endsWith('.json') && !kept.has(name)))) continue;
  await put(f, join(app, p));
}
await writeFile(join(app, 'models/models.json'), JSON.stringify(models, null, 1));

// Instructions
const pages = {
  'about.md': 'Описание AudioLens.html',
  'install.md': 'Установка.html', 'operator.md': 'Инструкция оператора.html', 'administrator.md': 'Инструкция администратора.html',
  'limitations.md': 'Дополнительно/Известные ограничения.html', 'security.md': 'Дополнительно/Проверка безопасности.html',
  'adapters.md': 'Дополнительно/Адаптеры сайтов.html', 'models.md': 'Дополнительно/Сравнение моделей.html', 'LICENSES.md': 'Дополнительно/Лицензии.html',
};
const style = `body{font:16px/1.55 "Segoe UI",sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#1c1c1e;background:#fff}h1{font-size:30px;line-height:1.2}h2{margin-top:36px}
a{color:#0062cc}table{border-collapse:collapse;width:100%;margin:16px 0}th,td{border-bottom:1px solid #d1d1d6;padding:8px 12px 8px 0;text-align:left;vertical-align:top}
code{font-family:Consolas,monospace;font-size:.92em;background:#f2f2f7;padding:1px 5px;border-radius:4px}pre{background:#f2f2f7;padding:14px;border-radius:8px;overflow:auto}pre code{padding:0}li{margin:4px 0}
figure{margin:24px 0}img{max-width:100%;max-height:640px;border:1px solid #d1d1d6;border-radius:10px}figcaption{color:#6e6e73;font-size:14px;margin-top:8px}`;
for (const [md, name] of Object.entries(pages)) {
  const text = await readFile(md === 'LICENSES.md' ? md : `docs/${md}`, 'utf8');
  const up = name.includes('/') ? '../' : '';
  let html = marked.parse(text);
  for (const [tag, src, alt, title] of html.matchAll(/<p><img src="([^"]+)" alt="([^"]+)" title="([^"]+)"><\/p>/g)) {
    const data = (await readFile(`docs/${src}`)).toString('base64');
    html = html.replace(tag, `<figure><img alt="${alt}" src="data:image/png;base64,${data}"><figcaption>${title}</figcaption></figure>`);
  }
  const body = html.replace(/<thead>\s*<tr>\s*(<th><\/th>\s*)+<\/tr>\s*<\/thead>/g, '').replace(/href="(?!https?:)([^"#]+)"/g, (_, href) => {
    const to = pages[href.split('/').at(-1)];
    if (!to) throw new Error(`${md}: link to ${href}, which is not in the package`);
    return `href="${up}${encodeURI(to)}"`;
  });
  await mkdir(dirname(join(out, name)), { recursive: true });
  await writeFile(join(out, name), `<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${text.match(/^# (.+)/m)[1]} – AudioLens ${version}</title><style>${style}</style><body>${body}</body></html>`);
}

// Licence texts
await cp('licenses', join(out, 'licenses'), { recursive: true });
for (const [name, from] of [['GigaAM-MIT', `public/models/${MODEL}/LICENSE`], ['silero-vad-MIT', 'public/models/silero-vad/LICENSE'], ['transformers.js-Apache-2.0', 'node_modules/@huggingface/transformers/LICENSE'],
  ['mediabunny-MPL-2.0', 'node_modules/mediabunny/LICENSE'], ['react-MIT', 'node_modules/react/LICENSE'], ['lucide-ISC', 'node_modules/lucide-react/LICENSE']]) await copyFile(from, join(out, 'licenses', `${name}.txt`));

// Checksums of the copied files; models must also match the descriptors they were prepared with.
const sha = (f) => new Promise((ok, no) => { const h = createHash('sha256'); createReadStream(f).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', no); });
const lines = [], sums = new Map();
let bytes = 0;
for (const f of (await files(out)).sort()) { const p = f.slice(resolve(out).length - resolve('.').length).replaceAll('\\', '/'), h = await sha(f); sums.set(p, h); lines.push(`${h}  ${p}`); bytes += (await stat(f)).size; }
for (const m of [...models, ...helpers]) for (const f of m.files) if (sums.get(`AudioLens/models/${m.id}/${f.path}`) !== f.sha256) throw new Error(`Checksum: ${m.id}/${f.path}`);
await writeFile(join(out, 'checksums.txt'), lines.join('\r\n') + '\r\n');

// .NET writes UTF-8 names that Windows Explorer reads correctly.
execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -A System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory('${resolve(out)}','${resolve(out)}.zip',[IO.Compression.CompressionLevel]::Fastest,$true)`]);
const mb = (n) => Math.round(n / 1048576);
console.log(`${out}: ${mb(bytes)} MB, ${lines.length} files; zip ${mb((await stat(`${out}.zip`)).size)} MB\nsha256 ${await sha(`${out}.zip`)}`);
