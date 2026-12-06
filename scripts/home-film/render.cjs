// node render.cjs <outdir> <mode 0|1> <frames> [w h]
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const [out, mode, frames, w = 1440, h = 450] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h } });
  await p.goto(`file://${__dirname}/scene.html?w=${w}&h=${h}`); await p.waitForFunction(() => window.ready);
  const logo = 'data:image/png;base64,' + fs.readFileSync(process.env.LOGO || `${__dirname}/../../client/public/logo.png`).toString('base64');
  await p.evaluate((u) => window.setLogo(u), logo);
  const N = +frames, t0 = Date.now();
  for (let i = 0; i < N; i++) {
    await p.evaluate(([a, m]) => window.draw(a, m), [2 * Math.PI * i / N, +mode]);
    await p.locator('#c').screenshot({ path: `${out}/f${String(i).padStart(4, '0')}.png` });
    if (i === 0) console.log('first frame ms', Date.now() - t0);
  }
  console.log('done', N, 'frames in', Math.round((Date.now() - t0) / 1000), 's');
  await b.close();
})();
