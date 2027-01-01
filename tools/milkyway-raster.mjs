// Step 1 of the Milky Way texture: draws the d3-celestial outlines as an equirectangular map.
// Usage: node tools/milkyway-raster.mjs <mw.json> <d3 bundle exposing geoPath and geoEquirectangular> <out.png>
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [mw, d3, out] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.addScriptTag({ content: fs.readFileSync(d3, 'utf8') });
const url = await page.evaluate(geo => {
  const c = Object.assign(document.createElement('canvas'), { width: 4096, height: 2048 });
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 4096, 2048);
  const proj = d3.geoEquirectangular().scale(4096 / (2 * Math.PI)).translate([2048, 1024]).precision(0.1);
  const path = d3.geoPath(proj, g);
  geo.features.forEach((f, i) => {
    const v = [40, 85, 135, 190, 240][i];
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath(); path(f); g.fill();
  });
  return c.toDataURL();
}, JSON.parse(fs.readFileSync(mw, 'utf8')));
fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
await browser.close();
