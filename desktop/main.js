// Startracker as a Windows program: one plain window showing the published site, which keeps its own offline copy.
const { app, BrowserWindow, nativeTheme, screen, session, shell } = require('electron');
const fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');

const SITE = (!app.isPackaged && process.env.STARTRACKER_URL) || 'https://hprgrmmer.github.io/Startracker/';
const ALLOWED = new Set(['geolocation', 'fullscreen', 'sensors']);
const ours = url => url.startsWith(SITE);
let win;

/** Links that leave Startracker open in the normal browser. */
const outside = url => { if (/^https?:\/\//.test(url)) shell.openExternal(url); };

// ---------- The window comes back where it was ----------

const placeFile = () => path.join(app.getPath('userData'), 'window.json');
function lastPlace() {
  try {
    const p = JSON.parse(fs.readFileSync(placeFile(), 'utf8')), { x, y, width, height } = p.bounds;
    // Only if that spot is still on a screen.
    if (screen.getAllDisplays().some(({ workArea: a }) => x < a.x + a.width - 100 && x + width > a.x + 100 && y >= a.y - 20 && y < a.y + a.height - 60)) return { bounds: { x, y, width, height }, maximized: p.maximized };
  } catch { /* the first start, or an unreadable file */ }
  return { bounds: { width: 1280, height: 820 }, maximized: false };
}
function keepPlace() {
  try { fs.writeFileSync(placeFile(), JSON.stringify({ bounds: win.getNormalBounds(), maximized: win.isMaximized() })); } catch (e) { console.warn(e.message); }
}

// ---------- Starting ----------

/** Startracker is in English, so the clock follows the language, not the Windows setting. British English gives 17:33 and 1 Jan. */
function followClock() {
  if (process.platform !== 'win32') return;
  try {
    const said = execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe'), ['query', 'HKCU\\Control Panel\\International', '/v', 'iTime'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    app.commandLine.appendSwitch('lang', /iTime\s+REG_SZ\s+1/.test(said) ? 'en-GB' : 'en-US');
  } catch (e) { console.warn(e.message); }
}

function open() {
  const last = lastPlace();
  win = new BrowserWindow({ ...last.bounds, minWidth: 380, minHeight: 480, show: false, backgroundColor: '#0a1226', title: 'Startracker', webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  win.removeMenu();
  win.once('ready-to-show', () => { if (last.maximized) win.maximize(); win.show(); });
  win.on('close', keepPlace); win.on('closed', () => { win = null; });
  win.on('page-title-updated', e => e.preventDefault());

  const page = win.webContents;
  page.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  page.on('will-navigate', e => { if (!ours(e.url)) { e.preventDefault(); outside(e.url); } });
  // It's already installed.
  page.on('dom-ready', () => { if (ours(page.getURL())) page.insertCSS('#install-row,#install-how{display:none!important}'); });
  page.on('did-fail-load', (_e, code, why, url, main) => { if (main && code !== -3 && ours(url)) { console.warn(`${why} ${url}`); win?.loadFile('offline.html', { query: { site: SITE } }); } });
  page.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown') return;
    if (k.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    if (k.key === 'F5' || k.control && k.key.toLowerCase() === 'r') { e.preventDefault(); win.loadURL(SITE); }
  });
  win.loadURL(SITE);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  followClock();
  app.setAppUserModelId('io.github.hprgrmmer.startracker');
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    session.defaultSession.setSpellCheckerEnabled(false); // nothing to type but place names, and it fetches dictionaries
    nativeTheme.themeSource = 'dark'; // a dark title bar, to go with the sky
    // Startracker may ask where you are; nothing else gets anything, except full screen for the live video.
    const may = (what, from) => ALLOWED.has(what) && (what === 'fullscreen' || ours(from ?? ''));
    session.defaultSession.setPermissionRequestHandler((_w, what, answer, d) => answer(may(what, d.requestingUrl)));
    session.defaultSession.setPermissionCheckHandler((_w, what, origin) => ALLOWED.has(what) && (what === 'fullscreen' || new URL(SITE).origin === new URL(origin || 'about:blank').origin));
    open();
  });
}
