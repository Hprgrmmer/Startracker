// Downloads the telescope photographs in photos/ from the CDS sky survey service. Run: node tools/fetch-photos.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildCatalog } from '../js/objects.js';

const surveyUrl = (ra, dec, fov, size) => `https://alasky.cds.unistra.fr/hips-image-services/hips2fits?${new URLSearchParams({ hips: 'CDS/P/DSS2/color', ra: ra.toFixed(5), dec: dec.toFixed(5), fov: fov.toFixed(4), width: size, height: size, projection: 'TAN', coordsys: 'icrs', format: 'jpg' })}`;
const root = path.join(import.meta.dirname, '..'), out = path.join(root, 'photos'), read = f => fs.readFile(path.join(root, 'data', f), 'utf8');
const { deep } = buildCatalog(await read('stars.csv'), ...(await Promise.all(['constellations.json', 'deepsky.json', 'places.json'].map(read))).map(JSON.parse));
// Object: width of the photograph in degrees.
const WANT = { M1: .25, M8: 1.8, M11: .5, M13: .5, M16: .9, M17: .9, M20: .8, M22: .8, M27: .35, M31: 3.4, M33: 1.4, M42: 1.5, M44: 1.9, M45: 2.2, M51: .35, M57: .2, M64: .3, M81: .7, M82: .35, M83: .4,
  M101: .7, M104: .3, 'NGC 869': 1.4, 'NGC 5139': 1, 'NGC 104': 1, 'NGC 3372': 2.6, 'NGC 4755': .4, LMC: 9, SMC: 5 };
await fs.mkdir(out, { recursive: true });
const list = [];
await Promise.all(Object.entries(WANT).map(async ([id, fov]) => {
  const d = deep.find(x => x.id === id); if (!d) throw new Error('No ' + id);
  const file = id.replace(' ', '').toLowerCase() + '.jpg', res = await fetch(surveyUrl(d.ra, d.dec, fov, fov >= 1 ? 2048 : 1024));
  if (!res.ok || !/jpe?g/.test(res.headers.get('content-type'))) throw new Error(`${id}: ${res.status}`);
  await fs.writeFile(path.join(out, file), Buffer.from(await res.arrayBuffer())); list.push({ id, file, ra: d.ra, dec: d.dec, fov });
}));
list.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
await fs.writeFile(path.join(out, 'photos.json'), '[\n' + list.map(x => JSON.stringify(x)).join(',\n') + '\n]\n');
console.log(`${list.length} photographs`);
