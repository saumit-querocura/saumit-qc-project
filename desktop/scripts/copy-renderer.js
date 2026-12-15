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
console.log('Renderer copied to', out);

