// Builds the shared React UI (../client) and copies it into ./renderer for packaging.
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const client = path.resolve(__dirname, '../../client');
const out = path.resolve(__dirname, '../renderer');
if (!fs.existsSync(path.join(client, 'node_modules'))) execSync('npm ci', { cwd: client, stdio: 'inherit' });
execSync('npm run build', { cwd: client, stdio: 'inherit' });
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(client, 'dist'), out, { recursive: true });
console.log('Renderer copied to', out);
