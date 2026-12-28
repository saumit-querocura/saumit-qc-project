// Builds the shared React UI (../client) into ./renderer. The desktop app connects to the Agram cloud server;
// it doesn't carry a copy of the server.
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const client = path.join(root, 'client');
const out = path.resolve(__dirname, '../renderer');
if (!fs.existsSync(path.join(client, 'node_modules'))) execSync('npm ci', { cwd: client, stdio: 'inherit' });
execSync('npm run build', { cwd: client, stdio: 'inherit' });
fs.rmSync(out, { recursive: true, force: true });
// Focus radio's extra tracks stay on the server (the app plays them from there), keeping the installer small
const lofi = path.join(client, 'dist', 'audio', 'lofi');
fs.cpSync(path.join(client, 'dist'), out, { recursive: true, filter: (src) => !src.startsWith(lofi) });
// The page's own rules (the browser version gets the same from the server): only Agram's scripts run, and it only talks
// to the server it was built for, so a stray script in someone's text can't run or send anything away.
const server = (process.env.VITE_XFACTOR_SERVER || '').replace(/\/+$/, '');
const sources = server ? `${new URL(server).origin} ${new URL(server).origin.replace(/^http/, 'ws')}` : 'http: https: ws: wss:';
const policy = ["default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
  `media-src 'self' blob: data: https://purrplecat-audio.pages.dev ${server ? new URL(server).origin : 'http: https:'}`, `connect-src 'self' blob: data: https://purrplecat-audio.pages.dev ${sources}`,
  "worker-src 'self' blob:", "object-src 'none'", "frame-src 'none'", "base-uri 'none'", "form-action 'none'"].join('; ');
const page = path.join(out, 'index.html');
const html = fs.readFileSync(page, 'utf8');
if (!html.includes('<meta charset')) throw new Error('index.html has no <meta charset>: the security policy could not be added');
fs.writeFileSync(page, html.replace(/<meta charset[^>]*>/i, (m) => `${m}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`));
console.log('Renderer copied to', out);

