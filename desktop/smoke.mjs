// Opens an installed Startracker and checks that the published site really runs in it. Usage: node smoke.mjs path/to/Startracker.exe shot.png
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
const [exe, shot] = process.argv.slice(2), port = 9333, wait = ms => new Promise(r => setTimeout(r, ms));
// Build machines have no graphics card, so draw in software.
const child = spawn(exe, [`--remote-debugging-port=${port}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], { stdio: 'ignore', detached: !!process.env.KEEP_OPEN });
try {
  let page; for (let i = 0; i < 40 && !page; i++) { await wait(500); page = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page'), () => null); }
  if (!page) throw new Error('No window opened');
  const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(); let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('No connection to the window')); });
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m); };
  const send = (method, params = {}) => new Promise(r => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const ask = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
  let seen; for (let i = 0; i < 60; i++) { seen = await ask(`({ url: location.href, heading: document.querySelector('h1,h2')?.textContent, date: document.getElementById('date-button')?.textContent, stops: document.querySelectorAll('#guide li').length, install: document.getElementById('install-row') && getComputedStyle(document.getElementById('install-row')).display, text: document.getElementById('guide')?.innerText.slice(0, 160) })`); if (seen?.date?.trim()) break; await wait(500); }
  console.log(seen);
  if (!seen?.date?.trim() || !seen.url.startsWith('https://')) throw new Error('Startracker did not start');
  if (seen.install !== 'none') throw new Error('The install button should be hidden here');
  if (process.env.EXPECT_LANG && await ask('navigator.language') !== process.env.EXPECT_LANG) throw new Error(`Language is ${await ask('navigator.language')}, not ${process.env.EXPECT_LANG}`);
  await wait(4000); await fs.writeFile(shot, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'));
} catch (e) { console.error(e.message); process.exitCode = 1; }
finally { if (!process.env.KEEP_OPEN) child.kill(); else child.unref(); }
if (process.env.KEEP_OPEN) process.exit();
