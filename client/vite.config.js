import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './', // relative paths so the build also loads from file:// inside the desktop app
  server: { port: 5173, proxy: { '/api': 'http://localhost:4300', '/ws': { target: 'ws://localhost:4300', ws: true } } },
});
