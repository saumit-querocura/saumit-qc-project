import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const version = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  define: { __APP_VERSION__: JSON.stringify(version) },
  base: './', // relative paths so the build also loads from file:// inside the desktop app
  server: { port: 5173, proxy: { '/api': 'http://localhost:4300', '/ws': { target: 'ws://localhost:4300', ws: true } } },
});
