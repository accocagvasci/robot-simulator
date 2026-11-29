// usage: node run.cjs design.js out-prefix
const puppeteer = require('/opt/npm-tools/node_modules/puppeteer-core');
const fs = require('fs');
(async () => {
  const src = fs.readFileSync(process.argv[2], 'utf8'), out = process.argv[3] || 'out';
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'log') console.log('PAGE:', m.text()); });
  await p.setViewport({ width: 1400, height: 860 });
  await p.goto('http://localhost:8766/builder/index.html');
  await p.waitForFunction(() => window.__builder && !document.querySelector('#loading'), { timeout: 120000 });
  await p.evaluate((v) => { localStorage.clear(); window.__variant = v; }, process.env.VARIANT || 'rover');
  let res;
  try { res = await p.evaluate(`(async () => { const B = window.__builder, V = B.V3; ${src} })()`); } catch (e) { console.log('ERR', e.message); }
  if (res && res.steps && process.env.SAVE) { fs.writeFileSync(process.env.SAVE, JSON.stringify(res.steps)); delete res.steps; } else if (res) delete res.steps; console.log(JSON.stringify(res));
  const views = { iso: [1, 0.8, 1.2], front: [0, 0.2, 1], side: [1, 0.1, 0], below: [0.45, -0.75, 0.6], top: [0.001, 1, 0.001] };
  for (const [n, d] of Object.entries(views)) {
    await p.evaluate((d) => { const B = window.__builder; B.select(null); B.frameAll(); const c = B.controls.target.clone(), r = B.camera.position.distanceTo(c); B.camera.position.copy(c).add(new B.V3(...d).normalize().multiplyScalar(r)); B.controls.update(); }, d);
    await new Promise(r => setTimeout(r, 400));
    await p.screenshot({ path: `${out}_${n}.png`, clip: { x: 280, y: 54, width: 830, height: 774 } });
  }
  if (errs.length) console.log('ERRS', errs);
  await b.close();
})();
