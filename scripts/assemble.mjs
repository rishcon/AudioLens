// Completes dist/ into an unpacked extension that needs nothing from the network.
import { copyFile, cp, link, mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const put = async (from, to) => {
  await mkdir(dirname(to), { recursive: true });
  await rm(to, { force: true });
  await link(from, to).catch(() => copyFile(from, to)); // hard links: models are large
};
await cp('manifest.json', 'dist/manifest.json');
for (const e of await readdir('public', { recursive: true, withFileTypes: true })) {
  if (e.isFile()) { const p = join(e.parentPath, e.name); await put(p, join('dist', p.slice('public'.length + 1))); }
}
for (const x of ['mjs', 'wasm']) {
  await put(`node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.${x}`, `dist/runtime/ort-wasm-simd-threaded.${x}`);
}
console.log('dist/ ready');
