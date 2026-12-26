// Local practice site, independent of the extension. node test-site/server.mjs [port]
import { createReadStream } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const root = new URL('.', import.meta.url), audio = new URL('../public/bench/audio/', root), long = new URL('../.cache/samples/', root);
export async function serve(port = 8090) {
  const names = (await readdir(audio)).sort();
  const pick = (p, n) => names.filter((x) => x.startsWith(p))[n];
  const server = createServer(async (q, r) => {
    const path = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    try {
      if (path === '/files.json') { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ ru: names.filter((x) => x.startsWith('ru')), kk: names.filter((x) => x.startsWith('kk')), mixed: names.filter((x) => x.startsWith('kz')) })); }
      if (path === '/audio/broken.mp3') return r.end(Buffer.alloc(30000, 7));
      if (path === '/audio/private.wav' && !/session=ok/.test(q.headers.cookie ?? '')) { r.statusCode = 403; return r.end('forbidden'); }
      const m = /^\/audio\/(ru|kk|mixed)-(\d+)\.wav$/.exec(path);
      const file = path === '/audio/private.wav' ? new URL(pick('ru', 5), audio) : path === '/audio/long.mp3' ? new URL('two-minutes.mp3', long) : path === '/audio/hour.mp3' ? new URL('hour.mp3', long)
        : m ? new URL(pick(m[1] === 'mixed' ? 'kz' : m[1], Number(m[2])), audio) : null;
      if (file) {
        const { size } = await stat(file), range = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
        const from = range ? Number(range[1]) : 0, to = range?.[2] ? Number(range[2]) : size - 1;
        r.writeHead(range ? 206 : 200, { 'content-type': path.endsWith('mp3') ? 'audio/mpeg' : 'audio/wav', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(range && { 'content-range': `bytes ${from}-${to}/${size}` }) });
        return createReadStream(file, { start: from, end: to }).pipe(r);
      }
      if (!/^\/[\w-]*(\.html)?$/.test(path)) throw new Error();
      r.setHeader('set-cookie', 'session=ok; SameSite=Lax');
      r.setHeader('content-type', 'text/html; charset=utf-8');
      r.end(await readFile(new URL(path === '/' ? 'index.html' : path.slice(1), root)));
    } catch { r.statusCode = 404; r.end('not found'); }
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  return server;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const p = Number(process.argv[2] ?? 8090); await serve(p); console.log(`http://127.0.0.1:${p}/`); }
