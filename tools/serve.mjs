// A tiny static server for local use. Double-click Startracker.cmd or Startracker.command, or run npm start and open http://localhost:8080
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), first = +process.env.PORT || 8080;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(root, url.endsWith('/') ? url + 'index.html' : url);
    if (!file.startsWith(root + path.sep) || url.includes('/.')) throw 0;
    const body = await fs.readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end('Not found'); }
});

/** With --open, shows the page in the usual browser. */
function show(port) {
  const url = `http://localhost:${port}`; console.log(`Startracker is at ${url}`);
  if (!process.argv.includes('--open')) return;
  const [cmd, ...args] = { win32: ['cmd', '/c', 'start', '', url], darwin: ['open', url] }[process.platform] ?? ['xdg-open', url];
  spawn(cmd, args, { stdio: 'ignore' }).on('error', () => console.log('Open that address in your browser.'));
}
const ours = port => fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1500) }).then(r => r.text()).then(t => t.includes('<title>Startracker'), () => false);
let port = first;
server.on('error', async e => {
  if (e.code !== 'EADDRINUSE' || port >= first + 9) { console.error(`Startracker couldn't start: ${e.message}`); process.exitCode = 1; return; }
  if (await ours(port)) return show(port); // already running from an earlier double-click
  server.listen(++port, '127.0.0.1');
});
server.on('listening', () => { show(port); console.log('Keep this window open while you use it. Close it to stop.'); });
server.listen(port, '127.0.0.1');
