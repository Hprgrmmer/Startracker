// Ties the planetarium together: state, camera moves, panels and controls.
import { RAD, apply, angle, clamp, lerp, ease, fromRaDec, toAzAlt, transpose, timeText, dateText, addDays } from './math.js';
import { planetDisc, MIN, HOUR, skyMatrix, nightOf, tonightDate, track, events, limitingMagnitude, moonPhase } from './ephemeris.js';
import { loadCatalog, solarSystem, conAt, starCode } from './objects.js';
import { planTour, nearest } from './tour.js';
import { planetText, moonText, phaseName, whereToLook, wind } from './stories.js';
import { View } from './view.js';
import { Sky } from './sky.js';
import { Overlay } from './overlay.js';
import { Ribbon } from './ribbon.js';
import { Compass, declination } from './compass.js';
import { Photos } from './photos.js';
import { hasEyepiece, paintEyepiece, loadMoonMap, loadGlobes, reach } from './eyepiece.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null && k !== false)); return e; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const SITES = { city: { limit: 3.7, town: 1 }, suburb: { limit: 5, town: .42 }, dark: { limit: 6.4, town: .03 } };
const LAYERS = ['lines', 'figures', 'names', 'deep', 'ecliptic', 'grid', 'photos', 'clouds', 'red'];

const saved = (() => { try { return JSON.parse(localStorage.getItem('startracker')) ?? {}; } catch { return {}; } })();
const keep = () => { try { localStorage.setItem('startracker', JSON.stringify({ lens: state.lens, place: state.home ?? (state.guessed ? null : state.place), located: state.located, show: state.show, site: state.site })); } catch { /* private mode: nothing is remembered */ } };

const state = {
  show: { lines: true, figures: true, names: true, deep: true, ecliptic: false, grid: false, photos: true, clouds: false, red: false, ...saved.show },
  site: SITES[saved.site] ? saved.site : 'dark', place: null, night: null, tour: [], step: -1, target: null, follow: false,
  ms: Date.now(), live: false, lapse: false, move: null, pointing: false, located: !!saved.located, lens: saved.lens ?? null, home: null, auto: false, voice: false,
};
const view = new View(), compass = new Compass();
const CLOSEST = .008; // degrees across, the deepest zoom
let photos, cat, sky, overlay, ribbon, dirty = true, skyScale = 1;
const guide = $('guide'), marks = $('marks');

// ---------- Time and place ----------

function guessPlace() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offset = (zone, t) => { try { return new Date(new Date(t).toLocaleString('en-US', { timeZone: zone })) - 0; } catch { return NaN; } };
  const jan = Date.UTC(2027, 0, 1), jul = Date.UTC(2027, 6, 1);
  return cat.places.find(p => p.tz === tz) ?? cat.places.find(p => offset(p.tz, jan) === offset(tz, jan) && offset(p.tz, jul) === offset(tz, jul))
    ?? cat.places.find(p => p.name === 'London');
}
const nearestCity = (lat, lon) => { const v = fromRaDec(lon, lat); return cat.places.reduce((b, p) => { const d = angle(v, fromRaDec(p.lon, p.lat)); return d < b.d ? { d, p } : b; }, { d: 999 }).p; };

function setNight(place, date, { opening = false } = {}) {
  Object.assign(state, { place, date, night: nightOf(date, place), target: null, step: -1, follow: false, live: false });
  stopAuto();
  state.solar = solarSystem(state.night.obs);
  const now = Date.now(), { night } = state;
  state.tonight = date === tonightDate(now, place);
  state.from = state.tonight && now > night.dusk && now < night.dawn ? now : 0;
  state.tour = planTour(night, cat, state.solar, { from: state.from });
  fetchClouds();
  sky?.setPlanets(state.solar.filter(o => o.kind === 'planet'));
  overlay.moonKey = null;
  compass.magnetic = declination(place.lat, place.lon, 1970 + now / (365.25 * 864e5));
  $('place-button').textContent = place.name; $('place-button').setAttribute('aria-label', `Place: ${place.name}. Change`);
  const text = dateText(night.start, place.tz); $('date-button').textContent = text; $('date-button').setAttribute('aria-label', `Night of ${text}. Change`);
  $('date-input').value = date;
  ribbon.set({ night, stops: state.tour, curve: null, current: null, ms: state.ms });
  showIntro();
  const south = place.lat < 0, dome = { az: south ? 0 : 180, alt: 90, fov: 198 };
  const rest = state.from || (night.kind === 'sunlit' ? night.samples.reduce((a, s) => s.sun < a.sun ? s : a).t : night.darkStart);
  if (opening && !calm.matches) { Object.assign(view, dome); setTime(Math.min(rest, Math.max(night.start, rest - 2.2 * HOUR))); glide({ ...dome, ms: rest }, 5200); }
  else glide({ ...dome, ms: rest }, 1600);
  keep();
}

function setTime(ms) {
  const { night } = state, n = clamp(ms, night.start, night.end);
  state.ms = n; state.m = skyMatrix(n, night.obs); state.zenith = state.m[2];
  const body = id => apply(state.m, state.solar.find(o => o.id === id).vec(n));
  state.sun = body('Sun'); state.moon = body('Moon');
  state.sunAlt = toAzAlt(state.sun)[1]; state.moonAlt = toAzAlt(state.moon)[1];
  if (!(Math.abs(n - state.litAt) < HOUR)) { state.litAt = n; state.moonLit = state.solar.find(o => o.id === 'Moon').light(n).phase_fraction; }
  ribbon.move(n);
  const now = Date.now(); $('now').hidden = state.live || now < night.start || now > night.end;
  dirty = true;
}

// ---------- Camera ----------

/** Smoothly changes view direction, zoom and time together. */
function glide(to, duration) {
  const from = { az: view.az, alt: view.alt, fov: view.fov, ms: state.ms };
  to = { ...from, ...to };
  let turn = to.az - from.az; turn = ((turn + 540) % 360) - 180;
  if (calm.matches) { Object.assign(view, { az: to.az, alt: to.alt, fov: to.fov }); setTime(to.ms); return; }
  const sweep = Math.hypot(turn * Math.cos(Math.min(from.alt, to.alt) * RAD), to.alt - from.alt);
  const wide = Math.max(0, Math.min(90, sweep * 1.1) - Math.max(from.fov, to.fov)) * (state.pointing ? 0 : .8);
  state.move = { from, to, turn, wide, start: performance.now(), duration: duration ?? clamp(1300 + sweep * 16 + Math.abs(to.ms - from.ms) / HOUR * 180, 1500, 4200) };
}
function advance(now) {
  const { move: m } = state; if (!m) return;
  const t = clamp((now - m.start) / m.duration, 0, 1), k = ease(t);
  view.az = m.from.az + m.turn * k; view.alt = lerp(m.from.alt, m.to.alt, k);
  view.fov = Math.exp(lerp(Math.log(m.from.fov), Math.log(m.to.fov), k)) + m.wide * Math.sin(Math.PI * k);
  setTime(lerp(m.from.ms, m.to.ms, k));
  if (t === 1) state.move = null;
}
/** Where to point for a target: a little above low ones, so that the sky fills the frame. */
function aim(target, ms, fov = view.fov) {
  const [az, alt] = toAzAlt(apply(skyMatrix(ms, state.night.obs), target.vec(ms)));
  if (fov < 8) return { az, alt: clamp(alt, -4, 90) }; // close up, nothing but the target fits
  return { az, alt: clamp(alt < fov * .32 ? lerp(alt, fov * .32, .6) : alt, 4, target.kind === 'shower' ? 72 : 88) };
}
function look(target, { ms = state.ms, fov = target.fov ?? view.fov } = {}) {
  // With the phone as the camera, a target that's up right now is shown in the live sky.
  const stay = state.pointing && state.live && Math.abs(ms - state.ms) < 2000;
  if (state.pointing) fov = clamp(fov, 35, 65);
  state.target = target; state.follow = true; state.live = stay; stopLapse();
  state.curve = track(state.night, target);
  ribbon.set({ curve: state.curve, current: state.tour[state.step]?.id });
  glide({ ...aim(target, ms, fov), fov, ms: stay ? state.ms : ms });
}

function layout(snap) {
  const w = innerWidth, h = innerHeight, narrow = w <= 760, open = !guide.classList.contains('closed');
  const foot = document.querySelector('footer').offsetHeight, top = 60, box = guide.getBoundingClientRect();
  const left = !narrow && open ? box.width - 90 : 0, low = narrow && open ? h - box.top - 30 : foot + (narrow ? 0 : 44); // clear of the zoom steps
  const goal = { cx: left + (w - left) / 2, cy: top + (h - top - low) / 2, span: Math.max(180, Math.min(w - left, h - top - low)) };
  const k = snap || calm.matches ? 1 : .11;
  if (!state.watching) for (const n in goal) { const d = goal[n] - view[n]; if (Math.abs(d) > .3) { view[n] += d * k; dirty = true; } }
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (view.w !== w || view.h !== h || state.dpr !== dpr) {
    Object.assign(view, { w, h }); state.dpr = dpr; marks.width = w * dpr; marks.height = h * dpr; sizeSky(); dirty = true;
  }
  const r = $('tools').getBoundingClientRect();
  state.keepOut = [[0, 0, narrow ? w : 420, 54], [w - 230, 0, w, 54], [0, h - foot, w, h], [r.left - 4, r.top, w, r.bottom], open ? [0, box.top + (narrow ? 30 : 0), narrow ? w : box.right - 70, h] : [0, h - foot - 70, 240, h]];
}
function sizeSky() { const s = Math.max(1, state.dpr * skyScale); state.skyDpr = s; $('sky').width = Math.round(view.w * s); $('sky').height = Math.round((view.h - document.querySelector('footer').offsetHeight) * s); }

let last = 0, slow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(100, now - last); last = now;
  layout(); advance(now);
  if (state.lapse) { setTime(state.ms + dt * 840); if (state.ms >= state.night.end) stopLapse(); }
  if (state.live && Date.now() - state.ms > clamp(view.fov * 200, 30, 1000)) setTime(Date.now());
  if (state.pointing) { view.pose = compass.step(dt); dirty = true; pointStatus(); }
  else if (state.follow && state.target && !state.move) { const a = aim(state.target, state.ms); if (Math.abs(a.alt - view.alt) + Math.abs(a.az - view.az) > Math.min(.01, view.fov * 5e-4)) Object.assign(view, a); }
  if (!$('space').hidden || !dirty && calm.matches) return;
  if (state.watching) fitLens();
  dirty = false; view.update();
  // Up close on something with a photograph, the sky is shown dark even by day, or there would be nothing to see.
  const shot = state.target && !state.watching && state.show.photos && photos.best(state.target.id), close = shot ? clamp(2 - view.fov / (shot.fov * 2.5), 0, 1) : 0;
  const sunAlt = lerp(state.sunAlt, Math.min(state.sunAlt, -19), close);
  const site = SITES[state.site], sees = { sunAlt, moonAlt: lerp(state.moonAlt, Math.min(state.moonAlt, 0), close), moonLit: state.moonLit, site: site.limit };
  const limit0 = limitingMagnitude(sees), limit = limitingMagnitude({ ...sees, fov: view.fov * 700 / view.span });
  const s = { view, watching: state.watching, clouds: cloudsAt(state.ms), pointing: state.pointing, m: state.m, ms: state.ms, dpr: state.skyDpr, seconds: now / 1000 % 3600, twinkle: calm.matches ? 0 : 1, sun: state.sun, moon: state.moon, sunAlt,
    moonLit: close < 1 && state.moonAlt > 0 ? state.moonLit ** 1.5 * clamp(state.moonAlt / 20 + .2, 0, 1) : 0, town: site.town, limit, limit0 };
  const mid = apply(transpose(state.m), view.f);
  const shown = state.show.photos && !state.watching, x = clamp((18 - view.fov) / 11, 0, 1), wide = shown ? x * x * (3 - 2 * x) : 0, glare = view.fov < .8 && photos.dazzled(mid, .03 + view.fov * .5);
  s.foot = document.querySelector('footer').offsetHeight;
  s.survey = { wide: wide * (glare ? clamp(view.fov * .6, .05, .35) : 1), sharp: shown && !glare && mid[2] > -.47 && !photos.dazzled(mid, .2) ? clamp((.32 - view.fov) / .12, 0, 1) : 0 }; // a bright star would white everything out
  s.glow = shown && view.fov < .5 && limit0 > 2 ? photos.beside(mid, .05 + view.fov * .7) : [];
  s.photos = shown ? photos.visible(mid, view.fov, wide) : [];
  credit(limit0 > 3 && !state.watching ? s.photos.filter(p => p.strength > .5) : [], wide > .5, !hosted && s.survey.sharp > .5);
  if (!state.watching) sky?.draw(s);
  // Inside claude.ai only the pictures that ship with the page are there, so say why most of the sky stays soft up close.
  if (hosted && !state.toldBlank && state.show.photos && view.fov < .6 && !state.move && !s.photos.some(p => p.strength > .3) && !['moon', 'sun', 'planet'].includes(state.target?.kind)) { state.toldBlank = true; hint('The sky is soft up close here. It’s sharp everywhere when Startracker runs on your computer, and in Find’s photographed objects.', 7000); }
  lenses();
  overlay.draw(state.scene = { ...s, dpr: state.dpr, show: state.show, solar: state.solar, target: state.target, zenith: state.zenith, keepOut: state.keepOut });
  $('dome').setAttribute('aria-pressed', view.fov > 150);
  // Lower the sky resolution if the graphics chip can't keep up.
  slow = dt > 34 ? slow + 1 : Math.max(0, slow - 1);
  if (slow > 40 && skyScale > .5) { skyScale *= .7; slow = 0; sizeSky(); }
}

// ---------- The guide panel ----------

function panel(kind, ...kids) {
  guide.className = kind; guide.replaceChildren(...kids.filter(Boolean)); guide.scrollTop = 0; dirty = true;
}
const button = (text, onclick, cls = 'line') => el('button', { textContent: text, className: cls, onclick });
const time = ms => timeText(ms, state.place.tz);

function introText() {
  const { night, place } = state;
  if (night.kind === 'sunlit') return `The Sun doesn’t set ${/^\d/.test(place.name) ? 'at' : 'in'} ${place.name} on this date, so there are no stars to tour. Choose another night or another place.`;
  const deep = night.lowest < -15;
  let text = night.kind === 'dark' ? 'The Sun stays below the horizon all day. ' : `The Sun sets at ${time(night.sunset)}. `;
  if (night.lowest > -5) return `${text}It stays twilight all night, so ${state.tour.length ? 'only the Moon and the brightest planets show' : 'no stars show'}. For a proper tour, choose a night further from midsummer.`;
  text += deep ? `The sky is properly dark from ${time(night.darkStart)} to ${time(night.darkEnd)}. ` : `It never gets fully dark at this time of year, and the best hours are around ${time((night.darkStart + night.darkEnd) / 2)}. `;
  const moon = state.solar.find(o => o.id === 'Moon'), tr = track(night, moon), e = events(tr), lit = Math.round(moon.light(night.darkStart).phase_fraction * 100);
  const name = phaseName(moonPhase(night.darkStart)), upAtDusk = nearest(tr, night.dusk).alt > 0;
  const a = name === 'new Moon' ? 'The Moon is new and out of the way.' : `The Moon, a ${name.replace(' Moon', '').replace(/^(first|last) quarter$/, '$1-quarter')} that’s ${lit}% lit, `;
  if (name === 'new Moon') text += a;
  else if (upAtDusk) text += a + (e.set && e.set < night.dawn ? `sets at ${time(e.set)}.` : 'is up for most of the night.');
  else text += a + (e.rise && e.rise < night.end ? `rises at ${time(e.rise)}${lit > 20 || e.rise - night.darkStart > 2 * HOUR ? ', so until then the sky is at its darkest' : ''}.` : 'stays below the horizon.');
  return text;
}

function showIntro() {
  const { tour, place, tonight, night } = state;
  state.step = -1; state.target = null; state.follow = false;
  const title = el('h2', { tabIndex: -1, textContent: tonight ? `Tonight over ${place.name}` : `${dateText(night.start, place.tz, { day: 'numeric', month: 'long' })} over ${place.name}` });
  const list = tour.length && el('ol', {}, ...tour.map((s, i) => el('li', {}, el('button', { onclick: () => goStep(i) }, el('span', { textContent: time(s.at) }), el('span', { textContent: s.title })))));
  panel('intro', title, el('p', { textContent: introText() }), state.guessed && !state.watching && el('p', { className: 'step' }, `${place.name} is a guess from your time zone.${hosted ? ' This page can’t see your location inside Claude.' : ''} `, canLocate ? button('Use my location', locate, 'text') : button('Type your town', () => $('place-button').click(), 'text')), list,
    el('div', { className: 'row nav' }, tour.length ? button('Start the tour', () => goStep(0), 'main') : button('Choose another night', () => open('date'), 'main'), button('Look around', closePanel)));
  ribbon.set({ curve: null, current: null });
}

function picture(target, ms) {
  if (target.id === 'Sun' && !hosted) { // a fresh photograph every quarter of an hour
    const f = el('figure', {}), img = el('img', { alt: 'The Sun’s face now, with any sunspots as dark specks', src: `https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_HMIIC.jpg?${Math.floor(Date.now() / 9e5)}`, onerror: () => f.remove() });
    f.append(img, el('figcaption', { textContent: 'The Sun within the last hour or so, from NASA’s Solar Dynamics Observatory. Dark specks are sunspots, many wider than Earth.' })); return f;
  }
  if (!hasEyepiece(target)) return null;
  const c = el('canvas', { role: 'img' }), cap = el('figcaption');
  c.repaint = t => { cap.textContent = paintEyepiece(c, target, t, skyMatrix(t, state.night.obs)[2]); c.setAttribute('aria-label', `Telescope view. ${cap.textContent}`); };
  requestAnimationFrame(() => c.repaint(ms));
  return el('figure', {}, c, cap);
}

/** Swings in until the photograph of `target` fills the view, and back out again. */
function telescope(target, wide = target.fov ?? 40) {
  const photo = photos.best(target.id), near = photo?.fov ?? (target.kind === 'planet' ? planetDisc(target.id, state.ms).radius * 2 * reach(target.id) * 1.5 : target.kind === 'moon' ? .75 : 0); if (!near) return null;
  const label = photo?.by ? `See it as ${photo.by === 'Webb' ? 'the Webb telescope' : 'Hubble'} did` : 'Look through a telescope';
  const b = button(label, () => {
    const close = view.fov > near * 2; if (photo && !state.show.photos) $('show-photos').click();
    b.textContent = close ? 'Zoom back out' : label;
    const at = close && photo ? { ...target, vec: () => photo.frame[2] } : target; // the picture's middle, which can be a little off the object's
    state.target = at; state.follow = true; glide({ ...aim(at, state.ms, close ? near : wide), fov: close ? near : wide }, 3200);
  }, 'line scope');
  return b;
}
/** Opens the 3D universe, in front of the planetarium. Its code and data load the first time. */
let space = null;
async function toSpace(id) {
  stopAuto(); stopLapse(); stopPointing(); $('space').hidden = false; document.body.classList.add('space'); $('space-button').setAttribute('aria-pressed', 'true'); $('space-button').querySelector('span').textContent = 'Back to my sky';
  try {
    space ??= new (await import('./universe.js')).Universe($('space'), { cat, photos, online: !hosted, calm: calm.matches });
    if (matchMedia('(pointer: coarse)').matches) $('space-help').textContent = 'Pinch to travel, drag to look around, and tap any name to fly there.';
    if (!state.toldSpace) { state.toldSpace = true; const done = () => { $('space-help').hidden = true; }; setTimeout(done, 9000); $('space').addEventListener('wheel', done, { once: true }); } if ($('space').hidden) return;
    space.show(Math.abs(state.ms - Date.now()) < 864e5 ? Date.now() : state.ms, id); $('space-marks').focus({ preventScroll: true });
  } catch (e) { console.error(e); space = null; leaveSpace(); hint('The 3D universe didn’t load. Check your connection and try again.', 7000); }
}
function leaveSpace() { space?.hide(); $('space').hidden = true; document.body.classList.remove('space'); $('space-button').setAttribute('aria-pressed', 'false'); $('space-button').querySelector('span').textContent = 'Universe'; dirty = true; }

let credited;
function credit(shown, survey, finer) {
  const by = [...new Set(shown.map(p => p.by))].filter(Boolean), old = (survey && !finer) || shown.some(p => !p.by), sharp = finer;
  const text = [by.length && `${by.join(' and ')} (NASA, ESA, ${by.includes('Webb') ? 'CSA, ' : ''}STScI)`, old && 'Digitized Sky Survey, STScI/NASA, coloured by CDS', sharp && 'Pan-STARRS, PS1 Science Consortium, via CDS'].filter(Boolean).join('; ');
  if (text === credited) return; credited = text; $('credit').textContent = text && `Photograph: ${text}`; $('credit').hidden = !text;
}

// Familiar instruments as zoom steps, by how many degrees of sky they take in.
const LENSES = [['Eye', 60], ['Binoculars', 6.5], ['Telescope', 1], ['Big telescope', .25], ['Space telescope', .05]];
function bindLenses() {
  $('lens').append(...LENSES.map(([name, fov]) => button(name, () => glide({ ...(state.target && state.follow ? aim(state.target, state.ms, fov) : {}), fov }, 1800), 'quiet')), el('output'));
}
const across = f => f >= 10 ? `${Math.round(f)}°` : f >= 1 ? `${f.toFixed(1)}°` : f * 60 >= 1 ? `${(f * 60).toFixed(f * 60 < 10 ? 1 : 0)}′` : `${Math.round(f * 3600)}″`;
let lensed;
function lenses() {
  const key = across(view.fov); $('lens').style.left = `${Math.round(view.cx)}px`; $('hint').style.left = innerWidth > 760 ? `${Math.round(Math.max(0, 2 * view.cx - innerWidth))}px` : ''; // both centred on the sky, clear of the panel
  if (key === lensed) return; lensed = key;
  const near = LENSES.reduce((b, l, i) => Math.abs(Math.log(l[1] / view.fov)) < Math.abs(Math.log(LENSES[b][1] / view.fov)) ? i : b, 0);
  [...$('lens').children].forEach((b, i) => b.matches('button') ? b.setAttribute('aria-pressed', i === near && view.fov < 120) : (b.textContent = `${key} across`));
}

const checkbox = (id, label, on, change) => el('label', {}, el('input', { type: 'checkbox', id, checked: on, onchange: e => change(e.target.checked) }), label);

function goStep(i) {
  const s = state.tour[i]; if (!s) return;
  state.step = i;
  const here = state.pointing && state.live && nearest(track(state.night, s.target), state.ms).alt > 5, at = here ? state.ms : s.at;
  const { az, alt } = here ? nearest(track(state.night, s.target), at) : s;
  if (state.pointing && !here) hint(`${s.target.kind === 'shower' ? 'These are' : 'This is'} best at ${time(s.at)}, so the sky is showing that time.`, 6000);
  look(s.target, { ms: at, fov: s.target.fov ?? 50 });
  const next = state.tour[i + 1], faint = s.sight?.faint && SITES[state.site].limit < 4.5;
  panel('stop',
    el('p', { className: 'step', textContent: `Stop ${i + 1} of ${state.tour.length}, ${here ? 'up now' : time(s.at)}` }),
    el('h2', { tabIndex: -1, textContent: s.title }), picture(s.target, at),
    el('p', { textContent: s.text }),
    el('p', { className: 'where', textContent: whereToLook(az, alt) }),
    telescope(s.target, s.target.fov),
    el('p', { className: 'gear', textContent: faint ? 'Too faint for a city sky. Try it from somewhere darker.' : s.gear + '.' }),
    el('div', { className: 'row nav' },
      next ? button(`Next: ${next.title}`, () => goStep(i + 1), 'main') : button('Finish', showIntro, 'main'),
      button('Back', () => i ? goStep(i - 1) : showIntro())),
    el('div', { className: 'row toggles' },
      checkbox('auto', 'Play by itself', state.auto, on => { state.auto = on; clearTimeout(state.timer); if (on) queueNext(); }),
      'speechSynthesis' in window && checkbox('voice', 'Read aloud', state.voice, on => { state.voice = on; on ? speak() : hush(); if (!on && state.auto) queueNext(); })));
  guide.querySelector('h2').focus({ preventScroll: true });
  if (state.voice) speak(); else queueNext();
}

const script = () => { const s = state.tour[state.step]; return `${s.title}. ${s.text} ${whereToLook(s.az, s.alt)}`.replace(/\s*\(The meteors[^)]*\)/, ''); };
function queueNext(wait) {
  clearTimeout(state.timer);
  if (!state.auto || state.step < 0) return;
  state.timer = setTimeout(() => state.step + 1 < state.tour.length ? goStep(state.step + 1) : showIntro(), wait ?? 5000 + script().split(' ').length * 330);
}
function speak() {
  hush(); clearTimeout(state.timer);
  const u = new SpeechSynthesisUtterance(script()); u.lang = 'en'; u.rate = .95;
  u.onend = () => state.speech === u && queueNext(1800);
  u.onerror = () => state.speech === u && queueNext();
  state.speech = u; speechSynthesis.speak(u);
}
function hush() { state.speech = null; if ('speechSynthesis' in window) speechSynthesis.cancel(); }
function stopAuto() { clearTimeout(state.timer); hush(); }

function closePanel() {
  stopAuto();
  const had = state.step >= 0 ? state.step : null;
  state.target = null; state.follow = false; state.step = -1; ribbon.set({ curve: null, current: null });
  panel('closed', el('div', { className: 'row nav' }, button(had !== null ? 'Back to the tour' : state.tour.length ? 'Show the tour' : 'About this night', () => had !== null ? goStep(had) : showIntro(), 'main')));
  if (view.fov > 150) glide({ alt: 32, fov: 85 });
}

const KIND = { planet: 'Planet', sun: 'Our star' };
function kindText(t) {
  if (t.kind === 'star') { const c = cat.conById.get(t.con) ?? conAt(cat, t.v); return `${t.name ? 'Star' : 'Star without a common name'}${c ? ` in ${c.name}` : ''}${t.desig && t.name ? `, also called ${starCode(t)}` : ''}`; }
  if (t.kind === 'constellation') return t.english && t.english !== t.name ? `Constellation, “${t.english}”` : 'Constellation';
  if (t.kind === 'deep') return `${t.typeText} in ${conAt(cat, t.vec())?.name}${t.name !== t.id ? `, ${t.id}` : ''}`;
  if (t.kind === 'moon') return `Earth’s Moon, ${phaseName(moonPhase(state.ms))}`;
  const c = t.kind === 'planet' && conAt(cat, t.vec(state.ms)); return KIND[t.kind] + (c ? `, currently in ${c.name}` : '');
}
const brightness = m => `${m < 0 ? '−' : ''}${Math.abs(m).toFixed(1)}, ${m < -1.5 ? 'brighter than any star' : m < 1.5 ? 'very bright' : m < 3.5 ? 'easy to see' : m < 5 ? 'needs a suburban or darker sky' : m < 6.4 ? 'needs a dark sky' : m < 9.5 ? 'needs binoculars' : 'needs a telescope'}`;

/** Details of anything picked in the sky or found by search. */
function showObject(t, { move = true } = {}) {
  stopAuto(); if (state.step >= 0) state.paused = state.step;
  state.step = -1;
  const tr = track(state.night, t), e = events(tr), up = e.top.alt > 1;
  // Stars and faint things count as highest during the hours they can be seen, if they're up then at all.
  if (!['sun', 'moon', 'planet'].includes(t.kind)) { const dark = tr.filter(p => p.t > state.night.dusk && p.t < state.night.dawn).reduce((a, p) => p.alt > a.alt ? p : a, { alt: -90 }); if (dark.alt > 8) e.top = dark; else if (up) e.day = true; }
  const story = t.kind === 'planet' ? planetText(t, state.ms, { tz: state.place.tz, evening: state.ms < (state.night.dusk + state.night.dawn) / 2, conName: conAt(cat, t.vec(state.ms))?.name }).text
    : t.kind === 'moon' ? moonText(t, state.ms, { tz: state.place.tz }).text : null;
  // Something below the horizon is shown at its highest instead, if it gets up at all.
  const altNow = toAzAlt(apply(state.m, t.vec(state.ms)))[1], ms = move && altNow <= 0 && up ? e.top.t : state.ms;
  const where = el('p', { className: 'where' });
  const point = at => { if (t.kind === 'sun') { where.textContent = 'Never look at the Sun directly, and never through binoculars or a telescope.'; return; } const p = nearest(tr, at); where.textContent = p.alt > 0 ? `${whereToLook(p.az, p.alt)} That’s ${Math.round(p.alt)}° up.` : up ? `Below the horizon at ${time(at)}.` : 'It doesn’t rise here on this night.'; };
  state.refresh = () => { if (where.isConnected) point(state.ms); else state.refresh = null; };
  point(ms);
  const mag = t.kind === 'planet' || t.kind === 'moon' ? t.light(state.ms).mag : t.kind === 'sun' ? undefined : t.mag;
  const facts = [[ 'Brightness', mag !== undefined && brightness(mag)], ['Rises', e.rise && time(e.rise)], ['Highest', up && `${time(e.top.t)}, ${Math.round(e.top.alt)}° up in the ${wind(e.top.az)}`], ['Sets', e.set && time(e.set)]].filter(f => f[1]);
  if (up && !e.rise && !e.set) facts.push(['Visible', 'above the horizon all night']);
  if (e.day) facts.push(['Tonight', 'not up while it’s dark']);
  const back = state.paused ?? null, low = !e.day && ms === state.ms && altNow < 8 && e.top.alt > 8 && t.kind !== 'sun';
  panel('object', el('p', { className: 'step', textContent: kindText(t) }), el('h2', { tabIndex: -1, textContent: t.name || starCode(t) }), picture(t, ms),
    story && el('p', { textContent: story }), where, el('div', { className: 'row scope' }, up && telescope(t), inSpace(t) && button('Explore in 3D', () => toSpace(inSpace(t)))), el('dl', {}, ...facts.flatMap(([a, b]) => [el('dt', { textContent: a }), el('dd', { textContent: b })])),
    el('div', { className: 'row nav' }, low && button(`See it at ${time(e.top.t)}`, () => { showObject(t, { move: false }); look(t, { ms: e.top.t }); point(e.top.t); }, 'main'),
      button(back !== null ? 'Back to the tour' : 'Show the tour', () => { state.paused = null; back !== null ? goStep(back) : showIntro(); }), button('Close', () => { closePanel(); })));
  if (move && up) look(t, { ms, fov: ms === state.ms ? Math.min(t.fov ?? 50, Math.max(view.fov, 12)) : t.fov });
  else { state.target = t; state.follow = false; ribbon.set({ curve: tr, current: null }); }
  guide.querySelector('h2').focus({ preventScroll: true });
}

// ---------- This device: where it is and where it points ----------

/** The object's name in the 3D universe, if it's there. */
const inSpace = t => ['planet', 'moon', 'sun'].includes(t.kind) ? t.id : photos.best(t.id) ? t.id : null;

let hintTimer;
function hint(text, ms = 5000) { clearTimeout(hintTimer); $('hint').textContent = text ?? ''; $('hint').hidden = !text; if (text && ms) hintTimer = setTimeout(() => hint(), ms); }

const hosted = window.top !== window; // inside claude.ai, which blocks other sites and the location

// Embedded pages aren't given the location, so this is offered only where it can work.
const canLocate = window.top === window && !!navigator.geolocation && isSecureContext;

const SYSTEM = /Mac/.test(navigator.userAgent) ? 'Check that your browser is on in System Settings, Privacy & Security, Location Services.'
  : /Windows/.test(navigator.userAgent) ? 'Check that location is on in Windows Settings, Privacy & security, Location.' : 'Check that location is on in your system settings.';
const BLOCKED = `Location is blocked. Click the icon left of the page address, allow location, and reload. ${SYSTEM}`;

/** Moves the sky to where the device is. `quiet` is the automatic check, which only speaks up while the place is still a guess. */
function locate({ quiet = false } = {}) {
  const aloud = quiet !== true || state.guessed;
  if (quiet !== true) hint('Finding you…', 0);
  state.fixed = Date.now();
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    if (quiet !== true) hint();
    const near = nearestCity(c.latitude, c.longitude), old = state.place, moved = angle(fromRaDec(c.longitude, c.latitude), fromRaDec(old.lon, old.lat));
    const fresh = !state.located; state.located = true; state.guessed = false;
    if (!fresh && moved < .1) return keep(); // within about ten kilometres the sky is the same
    const place = { name: near.name, lat: +c.latitude.toFixed(2), lon: +c.longitude.toFixed(2), tz: near.tz };
    setNight(place, state.tonight ? tonightDate(Date.now(), place) : state.date); hint(`Now showing the sky from where you are, near ${near.name}.`, 5000);
  }, e => {
    state.fixed = Date.now() - 14 * MIN; // try again soon, not in a quarter of an hour
    console.warn(`Location: ${e.message || e.code}`);
    if (aloud) hint(e.code === 1 ? BLOCKED : `Your computer didn’t give a location. ${SYSTEM} You can also click the place name and type your town.`, 14000);
  }, { timeout: 30000, maximumAge: 6e5 }); // a laptop's first fix, from nearby Wi-Fi, can be slow
}
/** Keeps up with the device: asks on the first visit, then checks on every visit, when the page comes back into view, and every quarter hour. */
async function relocate() {
  if (!canLocate || state.watching || Date.now() - (state.fixed ?? 0) < 15 * MIN) return;
  const access = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null);
  if (access) access.onchange = () => { if (access.state === 'granted') { state.fixed = 0; relocate(); } }; // switched on just now in the browser
  if (access?.state === 'denied') { if (state.guessed && !state.toldBlocked) { state.toldBlocked = true; hint(BLOCKED, 14000); } return; }
  if (state.located || state.guessed) locate({ quiet: true });
}

const gate = hosted && window.claude?.use ? window.claude.use('permissions').catch(() => null) : Promise.resolve(null);

// ---------- Live: clouds over you, and the video from Maunakea ----------

let weather = null; // { key, at, hours: Map(unix hour -> [low, mid, high] as 0 to 1) }
/** Cloud cover by the hour around now. Only a rough position is sent, to a tenth of a degree. */
async function fetchClouds() {
  const { lat, lon } = state.place, key = `${lat.toFixed(1)},${lon.toFixed(1)}`;
  if (!state.show.clouds || hosted || weather?.key === key && Date.now() - weather.at < 30 * MIN) return;
  weather = { key, at: Date.now(), hours: new Map() };
  const mine = weather, q = new URLSearchParams({ latitude: lat.toFixed(1), longitude: lon.toFixed(1), hourly: 'cloud_cover_low,cloud_cover_mid,cloud_cover_high', past_days: 1, forecast_days: 2, timeformat: 'unixtime', timezone: 'GMT' });
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`), d = await r.json(); if (!r.ok) throw new Error(d.reason ?? r.status);
    d.hourly.time.forEach((t, i) => mine.hours.set(t / 3600, ['low', 'mid', 'high'].map(l => (d.hourly[`cloud_cover_${l}`][i] ?? 0) / 100)));
    if (mine === weather) { dirty = true; cloudNote(); }
  } catch (e) { console.warn(e.message); if (mine === weather) { mine.at = Date.now() - 20 * MIN; hint('The cloud report didn’t load. It will try again in a few minutes.', 6000); } }
}
function cloudsAt(ms) {
  if (!state.show.clouds || state.watching || !weather) return null;
  const h = ms / HOUR, a = weather.hours.get(Math.floor(h)), b = weather.hours.get(Math.floor(h) + 1), k = h % 1;
  return a && b ? a.map((v, i) => lerp(v, b[i], k)) : null;
}
const total = c => 1 - c.reduce((p, v, i) => p * (1 - v * (i === 2 ? .5 : 1)), 1); // high cloud is thin
function cloudNote() {
  const now = cloudsAt(Date.now()); if (!now) return;
  const { night } = state; let best = null;
  for (let t = Math.max(Date.now(), night.darkStart); t < night.darkEnd; t += HOUR) { const c = cloudsAt(t); if (c && (!best || total(c) < best.v - .05)) best = { t, v: total(c) }; }
  const say = v => v < .2 ? 'clear' : v < .5 ? 'partly cloudy' : v < .85 ? 'mostly cloudy' : 'overcast';
  hint(`It’s ${say(total(now))} over ${state.place.name} now.${best && state.tonight ? ` Tonight’s clearest spell looks to be around ${time(best.t)}, ${say(best.v)}.` : ''} Weather data by Open-Meteo.com`, 9000);
}

const PEAK = { name: 'Maunakea', lat: 19.825, lon: -155.469, tz: 'Pacific/Honolulu' }, STARCAM = 'Q3UhCgsWDw8', LOCKED = ['footer', '#place-button', '#date-button']; // place and time follow the camera
/** The west-facing StarCam's live video, with the map drawn over it in the same kind of projection. */
function watch() {
  if (state.watching) return;
  stopPointing(); stopLapse(); state.home = state.guessed ? null : state.place; const before = { place: state.place, guessed: state.guessed, date: state.date };
  const now = Date.now(); state.watching = before; setNight(PEAK, tonightDate(now, PEAK)); closePanel(); state.move = null;
  const frame = el('iframe', { title: 'Live video of the western sky from Maunakea', allow: 'autoplay; encrypted-media', referrerPolicy: 'strict-origin-when-cross-origin', src: `https://www.youtube-nocookie.com/embed/${STARCAM}?autoplay=1&mute=1&controls=0&playsinline=1&rel=0` });
  $('video').replaceChildren(frame); $('video').hidden = false; $('sky').hidden = true; for (const q of LOCKED) document.querySelector(q).inert = true; document.body.classList.add('watching');
  view.flat = true; state.lens = { az: 270, alt: 22, wide: 1.9, ...state.lens }; Object.assign(view, { az: state.lens.az, alt: state.lens.alt }); fitLens(true);
  setTime(now); state.live = now > state.night.start && now < state.night.end;
  panel('closed live', el('p', {}, state.live && state.sunAlt < -8 ? 'Drag and scroll until the rings sit on the bright stars. Your alignment is kept for next time.' : `It’s ${timeText(now, PEAK.tz)} on Maunakea and too bright for stars. Come back after ${time(state.night.darkStart)} there, which is ${timeText(state.night.darkStart, before.place.tz)} for you.`),
    el('div', { className: 'row nav' }, button('Back to my sky', unwatch, 'main'), button('Start alignment over', () => { state.lens = null; Object.assign(view, { az: 270, alt: 22 }); state.lens = { az: 270, alt: 22, wide: 1.9 }; fitLens(true); dirty = true; }),
      el('a', { className: 'line', href: `https://www.youtube.com/watch?v=${STARCAM}`, target: '_blank', rel: 'noopener', textContent: 'Open on YouTube' })));
  $('now').hidden = true; hint();
}
/** Ties the map's scale to the video's width, so that resizing the window keeps them lined up. `wide` is the video's width over its focal length. */
function fitLens(load) {
  const w = $('video').firstChild?.offsetWidth || view.w, box = $('video').getBoundingClientRect(); view.cx = box.left + box.width / 2; view.cy = box.top + box.height / 2;
  const scale = view.span / (4 * w); // view.k = span / (4 tan(fov / 4)), and the video's own scale is w / wide
  if (load || fitLens.w !== w || fitLens.span !== view.span) view.fov = 4 * Math.atan(scale * state.lens.wide) / RAD;
  else { const wide = Math.tan(view.fov * RAD / 4) / scale; if (wide !== state.lens.wide || view.az !== state.lens.az || view.alt !== state.lens.alt) { state.lens = { az: view.az, alt: view.alt, wide }; clearTimeout(fitLens.timer); fitLens.timer = setTimeout(keep, 500); } }
  fitLens.w = w; fitLens.span = view.span;
}
function unwatch() {
  const { place, guessed, date } = state.watching; keep(); state.watching = null; state.home = null; state.guessed = guessed;
  view.flat = false; $('video').replaceChildren(); $('video').hidden = true; $('sky').hidden = false; for (const q of LOCKED) document.querySelector(q).inert = false; document.body.classList.remove('watching');
  setNight(place, date);
}

async function startPointing() {
  if (state.pointing) return stopPointing();
  const b = $('point'), elsewhere = 'The sensors aren’t available here. Open this page in your phone’s own browser, such as Safari or Chrome.';
  b.disabled = true;
  try {
    // Undecided viewers can wait a long time for the gate, so don't wait with them.
    const g = await Promise.race([gate, new Promise(r => setTimeout(r, 2500, null))]);
    if (g && await g.state?.('motion') !== 'granted') await g.request(['motion']);
    for (const E of [window.DeviceOrientationEvent, window.DeviceMotionEvent]) if (E?.requestPermission) {
      if (await E.requestPermission() !== 'granted') return hint('Motion access is off. Allow it when your browser asks, then tap Point again.', 7000);
      break;
    }
    compass.listen();
    for (let i = 0; i < 20 && compass.status === 'waiting'; i++) await new Promise(r => setTimeout(r, 100));
    if (compass.status === 'waiting') { compass.stop(); return hint(elsewhere, 8000); }
  } catch (e) { console.warn(e); compass.stop(); return hint(elsewhere, 8000); }
  finally { b.disabled = false; }

  const keepAz = view.az, now = Date.now(), { night } = state;
  state.pointing = true; state.told = null; document.body.classList.add('pointing'); b.setAttribute('aria-pressed', 'true'); stopLapse(); state.move = null;
  compass.step(16);
  if (compass.status === 'relative' && compass.pose) { const f = compass.pose.f; compass.trim = keepAz - toAzAlt(f)[0]; compass.pose = null; }
  const live = now > night.start && now < night.end;
  if (live) { setTime(now); state.live = true; $('now').hidden = true; }
  state.nowShown = live;
  if (state.step < 0 && !state.target) closePanel();
  glide({ fov: 60 }, 700);
  navigator.wakeLock?.request('screen').then(w => { if (state.pointing) state.awake = w; else w.release(); }, () => {});
}
/** Says what the visitor needs to do next, once per change of sensor state. */
function pointStatus() {
  if (state.told === compass.status) return; state.told = compass.status;
  if (compass.status === 'flat') return hint('Hold your phone flat for a moment so the compass can settle.', 0);
  const when = state.nowShown ? '' : ` This is the sky at ${time(state.ms)}.`;
  hint(compass.status === 'relative' ? `No compass here. Point at something you know, then drag sideways to line it up.${when}` : `Point your phone at the sky.${when} If it’s slightly off, drag sideways to line it up.`, 8000);
}
function stopPointing() {
  if (!state.pointing) return;
  state.pointing = false; document.body.classList.remove('pointing'); view.pose = null; view.alt = clamp(view.alt, 4, 88); compass.stop(); hint();
  state.awake?.release().catch(() => {}); state.awake = null; $('point').setAttribute('aria-pressed', 'false'); dirty = true;
}

// ---------- Controls ----------

function stopLapse() { state.lapse = false; $('lapse').setAttribute('aria-pressed', 'false'); $('lapse').setAttribute('aria-label', 'Run the night fast'); }
function scrub(ms) { state.move = null; state.live = false; stopLapse(); setTime(ms); state.refresh?.(); guide.querySelector('figure canvas')?.repaint(state.ms); }
function zoom(k) { state.move = null; view.fov = clamp(view.fov * k, CLOSEST, 200); dirty = true; }

function bindSky() {
  const fingers = new Map(); let moved = 0, pinch = 0;
  marks.addEventListener('pointerdown', e => { marks.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) moved = 0; pinch = 0; });
  marks.addEventListener('pointermove', e => {
    const p = fingers.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; fingers.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.hypot(dx, dy);
    if (fingers.size === 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d; moved += 9; return; }
    if (moved < 5) return;
    if (state.pointing) { compass.trim -= dx / view.k / RAD; return; } // lines the compass up with the real sky
    marks.classList.add('moving'); state.move = null; state.follow = false; dirty = true;
    view.az -= dx / view.k / RAD / Math.max(.25, Math.cos(view.alt * RAD)); view.alt = clamp(view.alt + dy / view.k / RAD, -5, 90);
  });
  const lift = e => {
    if (!fingers.delete(e.pointerId)) return; pinch = 0; if (fingers.size) return; marks.classList.remove('moving');
    if (e.type === 'pointerup' && moved < 5 && state.scene && !state.watching) {
      const t = overlay.pick(e.clientX, e.clientY, state.scene, local => conAt(cat, apply(transpose(state.m), local)));
      if (t) showObject(t, { move: false });
    }
  };
  marks.addEventListener('pointerup', lift); marks.addEventListener('pointercancel', lift);
  marks.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -120, 120) * (e.ctrlKey ? .01 : .0018))); }, { passive: false });
  marks.addEventListener('keydown', e => {
    const d = view.fov / 14, step = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[e.key];
    if (step) { stopPointing(); view.az += step[0]; view.alt = clamp(view.alt + step[1], -5, 90); state.move = null; state.follow = false; dirty = true; }
    else if (e.key === '+' || e.key === '=') zoom(.8); else if (e.key === '-') zoom(1.25); else return;
    e.preventDefault();
  });
}

function open(name) {
  const d = $(name + '-dialog'), b = $(name + '-button');
  d.showModal(); b.setAttribute('aria-expanded', 'true');
  d.querySelector('input[type=text]')?.select();
}
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').toLowerCase().trim();
const results = (ul, items, none) => ul.replaceChildren(...(items.length ? items.map(([name, note, go]) => el('li', {}, el('button', { type: 'button', onclick: go }, el('span', { textContent: name }), el('small', { textContent: note })))) : [el('li', {}, el('p', { textContent: none }))]));
/** Best matches first: whole name, then start of name, then start of any word. */
function match(list, q, text, n) {
  return list.map((o, i) => { const s = text(o).map(fold); return [s.some(x => x === q) ? 0 : s.some(x => x.startsWith(q)) ? 1 : s.some(x => x.includes(' ' + q)) ? 2 : 3, i, o]; })
    .filter(r => r[0] < 3).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, n).map(r => r[2]);
}

// The place list is in English; these are names people also type.
const LOCAL = Object.fromEntries(`Seville=Sevilla;London=Londres;Munich=München,Múnich;New York=Nueva York;Mexico City=Ciudad de México,CDMX;Cologne=Köln,Colonia;Vienna=Wien,Viena
Rome=Roma;Milan=Milano,Milán;Lisbon=Lisboa;Florence=Firenze,Florencia;Naples=Napoli,Nápoles;Turin=Torino;Venice=Venezia,Venecia;Geneva=Genève,Genf,Ginebra;Brussels=Bruxelles,Brussel,Bruselas
Copenhagen=København,Copenhague;Stockholm=Estocolmo;Warsaw=Warszawa,Varsovia;Prague=Praha,Praga;Athens=Atenas;Moscow=Moscú;Beijing=Pekín;Tokyo=Tokio;Hamburg=Hamburgo;Frankfurt=Fráncfort;Basel=Basilea
Marseille=Marsella;Edinburgh=Edimburgo;Dublin=Dublín;The Hague=Den Haag,La Haya;Havana=La Habana;Jerusalem=Jerusalén;Cairo=El Cairo;Cape Town=Ciudad del Cabo;Philadelphia=Filadelfia;Kraków=Cracovia
Bucharest=Bucarest;Belgrade=Belgrado;Istanbul=Estambul;La Coruña=A Coruña;Palma=Palma de Mallorca,Mallorca;Santa Cruz de Tenerife=Tenerife;Strasbourg=Straßburg,Estrasburgo;Nice=Niza;Bordeaux=Burdeos
Salzburg=Salzburgo;Bern=Berna;Lausanne=Lausana;Algiers=Argel;Tangier=Tánger;Marrakesh=Marrakech;New Delhi=Nueva Delhi;Seoul=Seúl;Singapore=Singapur;Sydney=Sídney`.split(/[;\n]/).map(l => l.split('=')).map(([n, v]) => [n, v.split(',')]));

function bindDialogs() {
  for (const name of ['place', 'date', 'search', 'view', 'live']) {
    const d = $(name + '-dialog');
    $(name + '-button').onclick = () => { open(name); if (name === 'place') listPlaces(); if (name === 'search') listObjects(); if (name === 'live') liveNote(); };
    d.addEventListener('close', () => $(name + '-button').setAttribute('aria-expanded', 'false'));
    d.addEventListener('pointerdown', e => { const b = d.getBoundingClientRect(); if (e.target === d && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) d.close(); });
  }
  const go = place => { $('place-dialog').close(); state.guessed = state.located = false; setNight(place, state.tonight ? tonightDate(Date.now(), place) : state.date); };
  const listPlaces = () => {
    const raw = $('place-input').value, m = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180) {
      const lat = +m[1], lon = +m[2], c = nearestCity(lat, lon), name = `${Math.abs(lat)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon)}° ${lon < 0 ? 'W' : 'E'}`;
      return results($('place-list'), [[name, `near ${c.name}`, () => go({ name, lat, lon, tz: c.tz })]]);
    }
    const q = fold(raw), found = q ? match(cat.places, q, p => [p.name, `${p.name} ${p.region}`, ...(LOCAL[p.name] ?? [])], 8) : [];
    results($('place-list'), found.map(p => [p.name, p.region, () => go(p)]), q ? 'No city by that name. Try a larger one nearby, or type coordinates such as 52.5, 13.4.' : 'Type a city name.');
  };
  $('place-input').oninput = listPlaces;
  $('no-locate').hidden = canLocate;
  if (canLocate) { $('locate').hidden = false; $('locate').onclick = () => { $('place-dialog').close(); locate(); }; }

  // The cameras stand side by side on Maunakea, one looking east and one west.
  $('live-watch').hidden = hosted; $('live-watch').onclick = () => { $('live-dialog').close(); watch(); };
  $('clouds-row').hidden = hosted;
  const liveNote = () => {
    const now = Date.now(), tonight = tonightDate(now, PEAK), n = nightOf(tonight, PEAK), at = t => timeText(t, PEAK.tz), dark = now > n.darkStart && now < n.darkEnd;
    $('live-note').textContent = `It’s ${at(now)} there. ${dark ? `The sky is dark until ${at(n.darkEnd)}, so you should see stars if it’s clear.` : now < n.darkStart ? `Stars come out around ${at(n.darkStart)}, ${inHours(n.darkStart - now)} from now.` : 'Dawn is breaking.'}`;
  };
  const inHours = ms => { const h = Math.round(ms / HOUR); return h < 1 ? 'less than an hour' : h === 1 ? 'about an hour' : `about ${h} hours`; };
  for (const [id, az] of [['live-east', 90], ['live-west', 270]]) $(id).onclick = () => {
    $('live-dialog').close(); state.guessed = state.located = false; setNight(PEAK, tonightDate(Date.now(), PEAK)); closePanel();
    const now = Date.now(), ms = clamp(now, state.night.darkStart, state.night.darkEnd); glide({ az, alt: 24, fov: 75, ms }, 2200);
    if (ms === now) setTimeout(() => { if (!state.move) state.live = true; }, 2300); else hint(`It isn’t dark on Maunakea yet, so this is the sky at ${time(ms)} there.`, 7000);
  };

  const date = d => { if (d >= '1900-01-01' && d <= '2100-12-30') setNight(state.place, d); };
  $('date-input').onchange = e => e.target.value && date(e.target.value);
  $('day-back').onclick = () => date(addDays(state.date, -1)); $('day-next').onclick = () => date(addDays(state.date, 1));
  $('tonight').onclick = () => { $('date-dialog').close(); date(tonightDate(Date.now(), state.place)); };

  const all = () => [...state.solar, ...cat.constellations, ...cat.stars.filter(s => s.name), ...cat.deep];
  const status = t => { const tr = track(state.night, t), a = nearest(tr, state.ms).alt, e = events(tr); return a > 0 ? `up in the ${wind(nearest(tr, state.ms).az)}` : e.rise && e.rise > state.ms ? `rises ${time(e.rise)}` : e.top.alt > 0 ? 'has set' : 'not up tonight'; };
  const listObjects = () => {
    const q = fold($('search-input').value);
    if (space?.open) {
      const found = q ? match(space.all(), q, o => [o.name, /^(M|NGC |IC )\d/.test(o.id ?? '') ? o.id : ''], 9) : ['Moon', 'Mars', 'Jupiter', 'Saturn', 'Pluto', 'M42', 'M31', 'M104'].map(id => space.things.get(id)).filter(Boolean);
      const what = o => o.world ? `on ${o.world === 'Moon' ? 'the Moon' : 'Mars'}` : { star: 'star', host: 'star with planets', galaxy: 'galaxy', nebula: 'nebula or cluster' }[o.kind] ?? '';
      return results($('search-list'), found.map(o => [o.name, what(o), () => { $('search-dialog').close(); $('space-marks').focus({ preventScroll: true }); space.choose(o); }]), 'Nothing by that name. Try a planet, a crater, a star or a galaxy.');
    }
    const upNow = t => nearest(track(state.night, t), state.ms).alt > 5;
    const found = q ? match(all(), q, t => [t.name, t.id, t.english ?? '', t.desig ? starCode(t) : ''], 9) : [...state.solar.filter(o => o.id !== 'Sun'), ...cat.deep.filter(d => photos.best(d.id)?.by && upNow(d))];
    results($('search-list'), found.map(t => [t.name || starCode(t), status(t), () => { $('search-dialog').close(); showObject(t); }]), 'Nothing by that name. Try a planet, a constellation, a bright star or a Messier number.');
  };
  $('search-input').oninput = listObjects;
  for (const n of ['place', 'search']) $(n + '-input').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $(n + '-list').querySelector('button')?.click(); } if (e.key === 'ArrowDown') { e.preventDefault(); $(n + '-list').querySelector('button')?.focus(); } };
  for (const n of ['place', 'search']) $(n + '-list').onkeydown = e => { const d = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key]; if (d) { e.preventDefault(); (e.target.closest('li')[d]?.querySelector('button') ?? (e.key === 'ArrowUp' ? $(n + '-input') : e.target)).focus(); } };

  const red = () => { $('red').hidden = !state.show.red; document.body.classList.toggle('red', state.show.red); };
  for (const n of LAYERS) { const c = $('show-' + n); c.checked = state.show[n]; c.onchange = () => { state.show[n] = c.checked; red(); keep(); dirty = true; if (n === 'clouds' && c.checked) { weather = null; fetchClouds(); } }; }
  for (const n in SITES) { const c = $('site-' + n); c.checked = state.site === n; c.onchange = () => { state.site = n; keep(); dirty = true; if (state.step >= 0) goStep(state.step); }; }
  red();
}

/** The Windows program, from desktop/. It works whichever browser it was downloaded with. */
const SETUP = 'https://github.com/Hprgrmmer/Startracker/releases/latest/download/Startracker-Setup.exe';

/** Where this browser keeps its own way to install a page, for when it doesn't offer one. */
function installSteps(ua = navigator.userAgent) {
  const known = ' If it’s already installed, open it like any other app.';
  if (/iPhone|iPad/.test(ua) || /Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'Tap your browser’s Share button, then Add to Home Screen.' + known;
  if (/Android/.test(ua)) return 'Open your browser’s menu and choose Install app or Add to Home screen.' + known;
  if (/Firefox\//.test(ua)) return 'Firefox can’t install this page here. Open it in Chrome or Edge and install it there.';
  if (/Edg\//.test(ua)) return 'In Edge, open the … menu at the top right, then More tools, Apps, Install this site as an app.' + known;
  if (/OPR\//.test(ua)) return 'Opera may not install pages. Open this one in Edge or Chrome and install it there.';
  if (/Chrome\//.test(ua)) return 'In Chrome, open the ⋮ menu at the top right, then Cast, save and share, Install page as app.' + known;
  if (/Macintosh.*Safari\//.test(ua)) return 'In Safari, open the File menu and choose Add to Dock.' + known;
  return 'Open this page in Edge or Chrome and install it there.';
}

/** Startracker can be installed from the browser: its own window and icon, and it works without a connection. */
function bindApp() {
  if (hosted || !('serviceWorker' in navigator)) return;
  // Look for a new version now and then, for windows that stay open for days. Opening the app always gets the newest one.
  const before = navigator.serviceWorker.controller; navigator.serviceWorker.addEventListener('controllerchange', () => { if (before) hint('Startracker has been updated. Close and reopen it to use the new version.', 9000); });
  navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), { scope: new URL('..', import.meta.url).pathname, updateViaCache: 'none' }).then(r => setInterval(() => r.update().catch(() => {}), HOUR)).catch(e => console.warn('No offline copy.', e.message));
  const row = $('install-row'), b = $('install'), how = $('install-how'), apart = matchMedia('(display-mode: standalone)');
  const offer = () => { row.hidden = apart.matches || !!navigator.standalone; how.hidden = true; }; // index.html catches the offer, which can come before this runs, or never
  addEventListener('beforeinstallprompt', offer); offer();
  addEventListener('appinstalled', () => { row.hidden = how.hidden = true; hint('Startracker is installed. Open it like any other app, even offline.', 7000); });
  const windows = /Windows NT/.test(navigator.userAgent); if (windows) b.textContent = 'Download for Windows';
  b.onclick = async () => {
    if (windows) { location.href = SETUP; how.textContent = 'Startracker-Setup.exe is downloading. Open it when it’s done. If Windows warns about an unknown publisher, choose More info, then Run anyway.'; how.hidden = false; return; }
    const p = window.installOffer; if (!p) { how.textContent = installSteps(); how.hidden = false; return; }
    $('view-dialog').close(); window.installOffer = null; await p.prompt();
  };
}

function bindTools() {
  // Only things you can hold up have a use for this; laptops and desktops have no compass.
  $('point').hidden = !('DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches);
  $('point').onclick = startPointing;
  $('space-button').onclick = () => $('space').hidden ? toSpace() : leaveSpace();
  $('zoom-in').onclick = () => glide({ fov: clamp(view.fov * .6, CLOSEST, 200) }, 400); $('zoom-out').onclick = () => glide({ fov: clamp(view.fov / .6, CLOSEST, 200) }, 400);
  $('dome').onclick = () => { stopPointing(); state.follow = false; view.fov > 150 ? (state.target ? look(state.target) : glide({ alt: 32, fov: 85 })) : glide({ az: state.place.lat < 0 ? 0 : 180, alt: 90, fov: 198 }); };
  $('lapse').onclick = () => {
    if (state.lapse) return stopLapse();
    state.move = null; state.live = false; state.lapse = true; $('lapse').setAttribute('aria-pressed', 'true'); $('lapse').setAttribute('aria-label', 'Stop');
    if (state.ms >= state.night.end - MIN) setTime(state.night.start);
  };
  $('now').onclick = () => { stopLapse(); glide({ ms: Date.now() }, 1200); state.live = false; setTimeout(() => { state.live = true; setTime(Date.now()); }, calm.matches ? 0 : 1250); };
  addEventListener('keydown', e => {
    if (e.target.matches('input') || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && !$('space').hidden) return leaveSpace();
    if (e.key === '/' && !state.watching) { e.preventDefault(); $('search-button').click(); }
    if (e.key === 'Escape' && !guide.classList.contains('closed')) closePanel();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) return stopAuto(); if (state.step >= 0) queueNext(); relocate(); });
  addEventListener('resize', () => { dirty = true; });
}

async function start() {
  const shelf = new URL('../photos/', import.meta.url);
  try {
    const listed = name => fetch(new URL(name, shelf)).then(r => r.ok ? r.json() : []).catch(() => []);
    let wide, close; [cat, wide, close] = await Promise.all([loadCatalog(), listed('photos.json'), listed('closeups.json')]);
    photos = new Photos([...wide, ...close], shelf); photos.glare = cat.stars.filter(s => s.mag < 6);
  } catch (e) {
    console.error(e); return panel('stop', el('h2', { textContent: 'The star catalogue didn’t load' }), el('p', { textContent: 'Check your connection, then try again.' }), button('Try again', () => location.reload(), 'main'));
  }
  overlay = new Overlay(marks, cat);
  photos.onchange = () => { dirty = true; };
  loadGlobes(shelf, () => { dirty = true; guide.querySelector('figure canvas')?.repaint?.(state.ms); });
  loadMoonMap(new URL('moon.jpg', shelf)).then(() => { overlay.moonKey = null; dirty = true; guide.querySelector('figure canvas')?.repaint(state.ms); }, e => console.warn(e.message));
  ribbon = new Ribbon($('ribbon'), scrub);
  try { sky = new Sky($('sky'), cat.stars, cat.faint, 5, new URL('../data/milkyway.webp', import.meta.url).href); sky.onchange = () => { dirty = true; }; sky.survey(new URL('../worlds/sky/', import.meta.url).href, !hosted); } // inside claude.ai nothing can be fetched from other sites
  catch (e) { console.error(e); return panel('stop', el('h2', { textContent: 'This browser can’t draw the sky' }), el('p', { textContent: 'The planetarium needs WebGL 2. Turn on hardware acceleration in your browser settings, or open this page in an up-to-date browser.' })); }
  bindSky(); bindDialogs(); bindTools(); bindApp(); bindLenses(); setInterval(() => { relocate(); fetchClouds(); }, 5 * MIN);
  const place = saved.place?.tz ? saved.place : (state.guessed = true, guessPlace());
  setNight(place, tonightDate(Date.now(), place), { opening: true });
  relocate();
  layout(true);
  document.fonts?.ready.then(() => { ribbon.paint(); dirty = true; });
  requestAnimationFrame(t => { last = t; frame(t); });
}
start();
