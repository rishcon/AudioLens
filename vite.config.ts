import react from '@vitejs/plugin-react';
import { build, defineConfig, type Plugin } from 'vite';

/** A content script must be one classic file without imports. */
const contentScript = (): Plugin => ({
  name: 'content-script',
  apply: 'build',
  async closeBundle() {
    await build({
      configFile: false, logLevel: 'warn',
      build: { emptyOutDir: false, copyPublicDir: false, target: 'chrome116', rollupOptions: { input: 'src/content/content.ts', output: { format: 'iife', entryFileNames: 'content.js' } } },
    });
  },
});

// Runtime .wasm/.mjs files are packaged separately (scripts/assemble.mjs), not inlined.
const conditions = ['onnxruntime-web-use-extern-wasm', 'module', 'browser'];

export default defineConfig({
  base: './',
  plugins: [react(), contentScript()],
  // Transformers.js asks for the WebGPU build; the prototype computes on CPU, so one plain runtime serves every engine.
  resolve: { conditions, alias: { 'onnxruntime-web/webgpu': 'onnxruntime-web/wasm' } },
  worker: { format: 'es' },
  build: {
    target: 'chrome116', copyPublicDir: false, modulePreload: false, chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: { app: 'app.html', panel: 'panel.html', popup: 'popup.html', host: 'host.html', 'service-worker': 'src/background/service-worker.ts' },
      output: { entryFileNames: (c) => (c.name === 'service-worker' ? '[name].js' : 'assets/[name]-[hash].js') },
    },
  },
  // HEAVY=1: slow checks with real models and downloaded recordings.
  test: { include: [process.env.HEAVY ? 'tests/heavy/**/*.test.ts' : 'tests/unit/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
