// A tiny static server for local use: npm start, then open http://localhost:8080
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
const root = path.join(import.meta.dirname, '..'), port = +process.env.PORT || 8080;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2' };
http.createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(root, url.endsWith('/') ? url + 'index.html' : url);
  try {
    if (!file.startsWith(root + path.sep) || url.includes('/.')) throw 0;
    const body = await fs.readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Startracker is at http://localhost:${port}`));
