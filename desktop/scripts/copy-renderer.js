// Builds the shared React UI (../client) into ./renderer and copies the team server (../server/src)
// into ./server-src, so the desktop app can also host the team server itself.
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const client = path.join(root, 'client');
const out = path.resolve(__dirname, '../renderer');
if (!fs.existsSync(path.join(client, 'node_modules'))) execSync('npm ci', { cwd: client, stdio: 'inherit' });
execSync('npm run build', { cwd: client, stdio: 'inherit' });
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(client, 'dist'), out, { recursive: true });
console.log('Renderer copied to', out);

const serverOut = path.resolve(__dirname, '../server-src');
fs.rmSync(serverOut, { recursive: true, force: true });
fs.cpSync(path.join(root, 'server', 'src'), serverOut, { recursive: true, filter: (src) => !src.endsWith('seed.js') });
const serverPackage = JSON.parse(fs.readFileSync(path.join(root, 'server', 'package.json'), 'utf8'));
fs.writeFileSync(path.join(serverOut, 'package.json'), JSON.stringify({ type: 'module', version: serverPackage.version }, null, 2));
console.log('Team server copied to', serverOut);
