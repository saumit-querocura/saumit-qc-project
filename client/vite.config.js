import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, mkdirSync, copyFileSync } from 'node:fs';

// The on-device speech engine (ONNX Runtime) loads its WebAssembly from the app itself, not a CDN.
const ORT = ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'];
const ortDir = new URL('./node_modules/onnxruntime-web/dist/', import.meta.url);
const speechRuntime = () => ({
  name: 'agram-speech-runtime',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const name = req.url?.match(/\/ort\/([\w.-]+)$/)?.[1];
      if (!name || !ORT.includes(name)) return next();
      res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
      res.end(readFileSync(new URL(name, ortDir)));
    });
  },
  writeBundle(options) {
    const out = new URL(`file://${options.dir}/ort/`);
    mkdirSync(out, { recursive: true });
    for (const name of ORT) copyFileSync(new URL(name, ortDir), new URL(name, out));
  },
});

const version = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

export default defineConfig({
  plugins: [react(), speechRuntime()],
  worker: { format: 'es' },
  define: { __APP_VERSION__: JSON.stringify(version) },
  base: './', // relative paths so the build also loads from file:// inside the desktop app
  server: { port: 5173, proxy: { '/api': 'http://localhost:4300', '/ws': { target: 'ws://localhost:4300', ws: true } } },
});
