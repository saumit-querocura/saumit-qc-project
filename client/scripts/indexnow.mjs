// Tell IndexNow search engines (Bing, Yandex, Seznam, Naver and others) that the public pages changed.
// Run after a deploy: node scripts/indexnow.mjs https://agram.work
// The key is public by design: it is served at /<key>.txt to prove the site owns the request.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const site = new URL(process.argv[2] || 'https://agram.work');
const keyFile = fs.readdirSync(publicDir).find((f) => /^[0-9a-f]{32}\.txt$/.test(f));
if (!keyFile) throw new Error('No IndexNow key file in public/');
const key = keyFile.slice(0, -4);
const urls = [...fs.readFileSync(path.join(publicDir, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)]
  .map((m) => m[1]).filter((u) => !u.includes('/site/img/'))
  .map((u) => new URL(new URL(u).pathname, site).href);
const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: site.host, key, keyLocation: `${site.origin}/${keyFile}`, urlList: urls }),
  signal: AbortSignal.timeout(15000),
});
console.log(`IndexNow: ${res.status} for ${urls.length} URLs`);
if (res.status >= 400 && res.status !== 429) process.exitCode = 1;
