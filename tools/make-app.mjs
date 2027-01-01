// Lists every file the installed app needs, so it can keep a copy and start without the server. Run: node tools/make-app.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
const root = path.join(import.meta.dirname, '..');
/** Everything the page loads, as paths from the top, with one fingerprint of it all. */
export async function appFiles() {
  const out = [], hash = createHash('sha256');
  const walk = async dir => { for (const f of (await fs.readdir(path.join(root, dir), { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : 1)) f.isDirectory() ? await walk(`${dir}/${f.name}`) : /\.(md|txt)$/i.test(f.name) || out.push(`${dir}/${f.name}`); };
  for (const d of ['css', 'data', 'fonts', 'icons', 'js', 'photos', 'vendor', 'worlds']) await walk(d);
  out.push('app.webmanifest', 'index.html'); for (const f of out) hash.update(f).update(await fs.readFile(path.join(root, f)));
  return { version: hash.digest('hex').slice(0, 12), files: out };
}
if (process.argv[1] === import.meta.filename) { const a = await appFiles(); await fs.writeFile(path.join(root, 'app-files.js'), `// Made by tools/make-app.mjs. Run it again after changing any file.\nself.APP = ${JSON.stringify(a, null, 1)};\n`); console.log(`${a.files.length} files, version ${a.version}`); }
