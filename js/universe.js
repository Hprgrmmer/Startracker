// The 3D universe: from a crater floor to everything we can see. One camera, one continuous zoom.
// Places are kept in double precision relative to whatever the camera orbits, so nothing shakes at any scale.
import { clamp, lerp, ease, cross, dot, norm } from './math.js';
import { program, bvColor } from './sky.js';
import { Tiles, tileBox, tileShape, facePoint, leaves, pictureAt, hips } from './tiles.js';
import { KM, LY, MLY, WORLDS, ECLIPTIC, GALAXY_POLE, CORE, DEEP, LANDINGS, ephemeris, orbit, famous, milkyWay } from './cosmos.js';

const FOV = 50, TAN = Math.tan(FOV * Math.PI / 360), EDGE = 46500 * MLY, GRID = 16;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], len = a => Math.hypot(a[0], a[1], a[2]);
const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k || k === 0)); return e; };

/** Darkest value and contrast that bring each sharper map to the colours of the map beneath it. */
const TONE = { Moon: [.167, 1.609, 0], Mars: [.285, 1.44, 0], Mercury: [.16, 1.035, 0] };

const FULL = `#version 300 es
in vec2 p; out vec2 s; void main(){ s = p; gl_Position = vec4(p, 0, 1); }`;
const CMB = `#version 300 es
precision highp float;
uniform vec3 uEye, uR, uU, uF; uniform vec2 uHalf; uniform float uFade; uniform sampler2D uTex; in vec2 s; out vec4 o;
vec3 heat(float t){ return mix(mix(vec3(.02,.10,.55), vec3(.50,.66,.86), smoothstep(.12,.5,t)), vec3(1.,.42,.10), smoothstep(.5,.85,t)); }
vec3 at(vec3 v){ return heat(textureGrad(uTex, vec2(atan(v.y, v.x) / 6.2831853 + .5, .5 - asin(clamp(v.z, -1., 1.)) / 3.14159265), vec2(.0007), vec2(.0007)).r); }
void main(){
  vec3 d = normalize(uF + s.x * uHalf.x * uR + s.y * uHalf.y * uU); float b = dot(uEye, d), c = dot(uEye, uEye) - 1., q = b * b - c; if (q < 0.) discard;
  float h = sqrt(q); if (h - b < 0.) discard; vec3 far = uEye + (h - b) * d; float rim = 1. - h / max(length(uEye), 1.);
  vec3 col = at(far) * .2; if (-b - h > 0.) col = col * .5 + at(uEye - (b + h) * d) * (.24 + .7 * pow(clamp(1. - h, 0., 1.), 2.5)); o = vec4(col * uFade, 0.);
}`;
// Points in space. uMode: 0 stars by brightness, 1 galaxies and gas by size.
const DOTS_V = `#version 300 es
precision highp float;
in vec3 pos; in vec3 tint; in vec2 info;
uniform vec3 uEye, uR, uU, uF; uniform vec2 uHalf; uniform float uMode, uK, uLimit, uFade, uDpr, uMax; out vec3 vC; out float vA, vSoft;
void main(){
  vec3 v = pos - uEye; float w = dot(v, uF), d = length(v); if (w <= 0.) { gl_Position = vec4(2, 2, 2, 1); gl_PointSize = 1.; return; }
  gl_Position = vec4(dot(v, uR) / w / uHalf.x, dot(v, uU) / w / uHalf.y, 0, 1); vC = tint;
  if (uMode < .5) {
    float over = uLimit - (info.x + 5. * log(max(d, 1e-6) / 32.6156) / 2.302585);
    if (over < 0.) { gl_Position = vec4(2, 2, 2, 1); gl_PointSize = 1.; return; }
    float r = clamp(.8 + over * .34 + max(over - 5., 0.) * .3, .8, 9.); gl_PointSize = r * 2.6 * uDpr; vA = clamp(.15 + over * .2, 0., 1.) * uFade; vSoft = 0.;
  } else {
    float px = info.x / d * uK, size = clamp(px, 1.7 * uDpr, uMax * uDpr); gl_PointSize = size;
    vA = info.y * uFade * min(1., px / size * .5 + .5) * (px > size ? pow(size / px, 1.4) : 1.); vSoft = 1.;
  }
}`;
const DOTS_F = `#version 300 es
precision highp float;
in vec3 vC; in float vA, vSoft; out vec4 o;
void main(){ float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard; float f = vSoft > .5 ? pow(1. - r, 1.6) : smoothstep(1., .25, r) * .55 + pow(max(1. - r * 1.7, 0.), .7) * .8; o = vec4(mix(vC, vec3(1), vSoft > .5 ? 0. : pow(1. - r, 3.) * .7) * f * vA, 0.); }`;
const LINE_V = `#version 300 es
precision highp float;
in vec3 pos; uniform vec3 uEye, uR, uU, uF; uniform vec2 uHalf; void main(){ vec3 v = pos - uEye; float w = dot(v, uF); gl_Position = vec4(dot(v, uR) / uHalf.x, dot(v, uU) / uHalf.y, 0, w); }`;
const LINE_F = `#version 300 es
precision highp float;
uniform vec3 uColor; out vec4 o; void main(){ o = vec4(uColor, 0.); }`;
const PIC_V = `#version 300 es
in vec2 p; uniform vec2 uAt, uSize, uTurn; out vec2 t; void main(){ vec2 q = p * .5; t = vec2(q.x, -q.y) + .5; q = vec2(q.x * uTurn.x - q.y * uTurn.y, q.x * uTurn.y + q.y * uTurn.x); gl_Position = vec4(uAt + q * uSize, 0, 1); }`;
const PIC_F = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform float uOver, uGain; in vec2 t; out vec4 o;
void main(){ vec4 c = texture(uTex, t); float r = length(t - .5) * 2.; if (uOver > .5) { float a = c.a * uGain * smoothstep(1.02, .6, r); o = vec4(c.rgb * a, a * .85); } else o = vec4(max(c.rgb - .1, 0.) * 1.2 * smoothstep(1., .5, r) * uGain, 0.); }`;
// A world's surface, in the world's own frame, with its radius as 1.
const LAND_V = `#version 300 es
precision highp float;
in vec3 pos; in vec3 tint; in vec3 info; // place from the tile's middle, unit normal, and picture x, y, height
uniform vec3 uMid, uR, uU, uF, uSquash; uniform vec2 uHalf, uNear; uniform vec3 uPart; uniform float uTall; out vec3 vN, vP; out vec2 vT;
void main(){ vec3 v = uMid + pos + tint * info.z * uTall; float w = dot(v, uF); vN = tint; vP = v; vT = uPart.xy + info.yx * uPart.z;
  gl_Position = vec4(dot(v, uR) / uHalf.x, dot(v, uU) / uHalf.y, (w * (uNear.y + uNear.x) - 2. * uNear.x * uNear.y) / (uNear.y - uNear.x), w); }`;
const LAND_F = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uTile, uBase, uRelief; uniform vec3 uSun, uLamp, uAir, uSquash, uTone; uniform float uHas, uBump, uLit, uGlow, uTime; in vec3 vN, vP; in vec2 vT; out vec4 o;
float h3(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
void main(){
  vec3 n = normalize(vN), look = -normalize(vP), m = normalize(n / uSquash);
  if (uGlow > .5) { float f = n3(n * 26. + uTime) * .5 + n3(n * 70. - uTime) * .3 + n3(n * 9.) * .3, mu = max(dot(n, look), 0.); o = vec4(mix(vec3(1., .45, .1), vec3(1., .86, .55), f * .6 + mu * .5) * (.55 + .6 * mu), 1.); return; }
  float u = atan(n.y, n.x) / 6.2831853 + .5, v = .5 - asin(clamp(n.z, -1., 1.)) / 3.14159265, du = min(fwidth(u), fwidth(fract(u + .5))), dv = fwidth(v); vec2 at = vec2(u, v);
  vec3 c = textureGrad(uBase, at, vec2(du, 0), vec2(0, dv)).rgb; if (uHas > .5) { vec4 t = texture(uTile, vT); c = mix(c, clamp(max((t.rgb - uTone.x) * uTone.y, t.rgb * .32), 0., 1.), t.a); }
  if (uBump > 0.) { // slopes from the measured heights
    vec2 px = 1. / vec2(textureSize(uRelief, 0)); px = max(px, vec2(0)); float cosl = max(sqrt(1. - n.z * n.z), .05);
    float e = texture(uRelief, at + vec2(px.x, 0)).r - texture(uRelief, at - vec2(px.x, 0)).r, no = texture(uRelief, at - vec2(0, px.y)).r - texture(uRelief, at + vec2(0, px.y)).r;
    vec3 E = normalize(vec3(-n.y, n.x, 0) + 1e-6), N = cross(n, E); m = normalize(n - uBump * (e / (2. * px.x * 6.2831853 * cosl) * E + no / (2. * px.y * 3.14159265) * N)); }
  float sun = max(dot(m, uSun), 0.), edge = smoothstep(-.02, .12, dot(n, uSun)), light = mix(pow(sun, .8) * 1.15 * edge + .018, .16 + .84 * max(dot(m, uLamp), 0.), uLit);
  c *= light; float rim = pow(1. - max(dot(n, look), 0.), 2.6); c += uAir * rim * .75 * mix(smoothstep(-.25, .4, dot(n, uSun)), 1., uLit);
  o = vec4(pow(c, vec3(.94)), 1.);
}`;
const RING_V = `#version 300 es
precision highp float;
in vec2 p; uniform vec3 uMid, uR, uU, uF; uniform vec2 uHalf, uNear; out vec2 q; void main(){ q = p * 2.33; vec3 v = uMid + vec3(q, 0); float w = dot(v, uF); gl_Position = vec4(dot(v, uR) / uHalf.x, dot(v, uU) / uHalf.y, (w * (uNear.y + uNear.x) - 2. * uNear.x * uNear.y) / (uNear.y - uNear.x), w); }`;
const RING_F = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec3 uSun; uniform float uLit; in vec2 q; out vec4 o;
void main(){ float r = length(q), k = (r - 1.236) / 1.091; if (k < 0. || k > 1.) discard; vec4 c = texture(uTex, vec2(k, .5)); vec3 p = vec3(q, 0); float along = dot(p, uSun), miss = length(p - along * uSun); float sh = uLit > .5 || along > 0. ? 1. : mix(.06, 1., smoothstep(.9, .96, miss)); o = vec4(c.rgb * c.a * sh, c.a); }`;

/** The steps along the bottom: what to orbit, from how far, and from which side. */
const tilted = (pole, side, k) => norm(add(pole, side, k));
const STOPS = [
  ['Moon', 'Moon', w => w.r * 2.6], ['Mars', 'Mars', w => w.r * 2.6], ['Earth', 'Earth', w => w.r * 3],
  ['Solar System', 'Sun', () => 75, tilted(ECLIPTIC, [-.8, -.6, 0], .9), 'The planets where they really are right now, on their real paths. The worlds themselves would be far too small to see, so dots mark them.'],
  ['Nearby stars', 'Sun', () => 45 * LY, tilted(ECLIPTIC, [.5, -.8, 0], 1.6), 'Stars at their measured distances. Drag and the constellations fall apart, because their stars only line up from Earth. Green rings are stars with known planets.'],
  ['Milky Way', 'core', () => 105000 * LY, tilted(GALAXY_POLE, norm(CORE), -.75), 'Our galaxy, a few hundred billion stars. The arms follow radio measurements and the rest is a model, because nobody has photographed it from outside.'],
  ['Local galaxies', 'Milky Way', () => 5.2 * MLY, tilted(GALAXY_POLE, [-.8, -.5, 0], 1.2), 'Our galaxy and its neighbours, each a real photograph at its true distance, drawn a bit larger so you can see it. Click one to fly there.'],
  ['Cosmic web', 'Milky Way', () => 1000 * MLY, tilted(GALAXY_POLE, [.3, -.9, 0], 1.1), 'Every dot is a real galaxy at its measured distance, 45,000 of them. They gather in clusters and threads. The empty wedges are where the Milky Way’s dust blocks our view.'],
  ['Everything', 'Milky Way', () => 125000 * MLY, tilted(GALAXY_POLE, [-.7, .6, 0], 1.3), 'The edge of what anyone can see. This shell is the oldest light there is, mapped by the Planck satellite, from 380,000 years after the Big Bang. Inside it, dots are quasars, the bright hearts of distant galaxies. They fill cones because surveys have only mapped parts of the sky.'],
];
const LEVELS = [[2e4 * KM, null], [400, 'Solar System'], [3000 * LY, 'Nearby stars'], [8e5 * LY, 'Milky Way'], [60 * MLY, 'Local galaxies'], [12000 * MLY, 'Cosmic web'], [Infinity, 'Everything']];

const nice = (v, unit) => `${v >= 1e9 ? `${+(v / 1e9).toPrecision(3)} billion` : v >= 1e6 ? `${+(v / 1e6).toPrecision(3)} million` : v >= 1000 ? (+v.toPrecision(3)).toLocaleString('en') : +v.toPrecision(v < 100 ? 2 : 3)} ${unit}`;
const KINDS = { Vallis: 'Valley', Mons: 'Mountain', Mare: 'Dark lava plain', Oceanus: 'Dark lava plain', Planitia: 'Low plain', Vastitas: 'Wide low plain', Planum: 'High plain', Chasma: 'Canyon', Rima: 'Narrow valley', Fossa: 'Trench', Dorsum: 'Ridge', Terra: 'Highlands', Rupes: 'Cliff', Scopulus: 'Cliff', Patera: 'Shallow crater', Tholus: 'Dome', Labyrinthus: 'Maze of valleys', Chaos: 'Broken ground', Catena: 'Chain of craters', Promontorium: 'Cape', Sinus: 'Bay of lava', Lacus: 'Small lava plain', Palus: 'Small lava plain', Collis: 'Hills', Cavus: 'Hollows', Mensa: 'Flat-topped hill', Unda: 'Dunes', Sulcus: 'Grooved ground', Lingula: 'Tongue of ice', Statio: 'Landing site', 'Satellite Feature': 'Crater' };
const english = type => { const w = type.split(',')[0]; return KINDS[w] ?? w; };
/** A distance in the unit people use at that scale. */
export function distance(au) {
  if (au < .05) { const km = au / KM; return km < 2 ? `${Math.round(km * 1000)} m` : nice(km, 'km'); }
  if (au < 3000) return au < 1.5 ? nice(au / KM, 'km') : `${+au.toPrecision(3)} times the Earth–Sun distance`;
  const ly = au / LY; return nice(ly, 'light-years');
}
const lightTime = au => { const m = au * 8.3168; return m < 1 / 60 ? '' : m < 1.5 ? `${(m * 60).toFixed(1)} seconds` : m < 90 ? `${Math.round(m)} minutes` : m < 2880 ? `${+(m / 60).toPrecision(2)} hours` : `${Math.round(m / 1440)} days`; };

/** Where a name comes from. The official list gives people as "First name; who they were", without repeating the surname. */
export function origin({ name, origin: text, km }) {
  if (!text) return ''; text = text.replace(/^"|[\s".]+$/g, ''); if (!km) return `${text}.`; const i = text.indexOf(';'); if (i < 0) return `Origin of the name: ${text}.`;
  const who = text.slice(0, i).trim(), last = name.replace(/^(Mons|Montes|Rupes|Dorsa|Dorsum|Rima|Rimae|Vallis|Catena|Promontorium) /, '').replace(/^([A-Z]\. )+/, ''); return `Named after ${who.includes(last) ? who : `${who} ${last}`}, ${text.slice(i + 1).trim()}.`;
}

export class Universe {
  constructor(root, { cat, photos, online, calm }) {
    this.root = root; this.photos = photos; this.calm = calm; this.online = online; this.base = new URL('..', import.meta.url);
    this.canvas = root.querySelector('#space-sky'); this.marks = root.querySelector('#space-marks'); this.g = this.marks.getContext('2d'); this.card = root.querySelector('#space-card');
    const gl = this.gl = this.canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' }); if (!gl) throw new Error('webgl');
    this.p = Object.fromEntries(Object.entries({ cmb: [FULL, CMB], dots: [DOTS_V, DOTS_F], line: [LINE_V, LINE_F], pic: [PIC_V, PIC_F], land: [LAND_V, LAND_F], ring: [RING_V, RING_F] }).map(([n, [v, f]]) => [n, program(gl, v, f)]));
    this.quad = this.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), [[0, 2, 0]], 8);
    this.things = new Map(WORLDS.map(w => [w.id, { ...w }])); for (const o of famous(cat, photos.list)) this.things.set(o.id, o);
    this.things.set('core', { id: 'core', name: 'Centre of the Milky Way', kind: 'place', pos: CORE, r: 0, ly: 26670, text: 'A black hole as heavy as 4 million Suns sits here. The spiral arms follow radio measurements. The space between them is a model, because nobody has photographed our galaxy from outside.' });
    this.things.set('Milky Way', { id: 'Milky Way', name: 'Milky Way', kind: 'place', pos: mul(CORE, .6), r: 0, text: 'Our galaxy: a few hundred billion stars across about 100,000 light-years.' });
    for (const o of DEEP) this.things.set(o.id, o);
    this.turn = 0; this.ms = Date.now(); this.speed = 0; this.lit = false; this.tall = 1; this.dir = tilted(ECLIPTIC, [-.8, -.6, 0], .9); this.up = ECLIPTIC; this.heading = 0; this.lean = 0; this.focus = this.things.get('Earth'); this.alt = this.focus.r * 3; this.local = false;
    this.solid = {}; this.maps = {}; this.relief = {}; this.pics = new Map(); this.meshes = new Map(); this.names = {}; this.hits = [];
    this.index = gl.createBuffer(); const idx = [], n = GRID + 3; for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j; idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n); } this.count = idx.length;
    gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    this.blank = this.solidColor([160, 160, 160]); this.load(); this.bind();
    for (const w of this.things.values()) if (w.far && online) { w.tiles = new Tiles(gl, { url: hips(...w.far), max: w.far[2], limit: 200 }); w.tiles.onchange = () => { this.dirty = true; }; }
  }
  buffer(data, attrs, stride) { const { gl } = this, vao = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); for (const [i, n, o] of attrs) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, o); } gl.bindVertexArray(null); return { vao, b, n: data.length * 4 / stride }; }
  solidColor(c) { const { gl } = this, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([...c, 255])); return t; }
  texture(img, wrap) {
    const { gl } = this, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t;
  }
  get(path, kind) { return fetch(new URL(path, this.base)).then(r => r.ok ? r[kind]() : Promise.reject(new Error(`${path}: ${r.status}`))); }
  picture(path, raw) { return this.get(path, 'blob').then(b => createImageBitmap(b, { premultiplyAlpha: 'none', ...(raw ? { colorSpaceConversion: 'none' } : {}) })); }

  async load() {
    const quiet = p => p.catch(e => console.warn('Not loaded.', e.message)), done = () => { this.dirty = true; };
    for (const w of WORLDS) if (w.map) quiet(this.picture(w.map).then(i => { this.maps[w.id] = this.texture(i, true); done(); })); else { const h = w.color; this.maps[w.id] = this.solidColor([1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))); }
    quiet(this.picture('photos/saturn-ring.png').then(i => { this.ringMap = this.texture(i); done(); }));
    quiet(this.picture('worlds/cmb.webp').then(i => { this.cmb = this.texture(i, true); done(); }));
    quiet(this.get('worlds/relief.json', 'json').then(r => Promise.all(Object.entries(r).map(async ([n, [lo, hi]]) => {
      const img = await this.picture(`worlds/${n}-relief.webp`, true), c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data, w = this.things.get(n[0].toUpperCase() + n.slice(1)), h = new Float32Array(img.width * img.height); for (let i = 0; i < h.length; i++) h[i] = (lo + (d[i * 4] * 256 + d[i * 4 + 1]) / 65535 * (hi - lo)) / 1000 * KM / w.r;
      const { gl } = this, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, img.width, img.height, 0, gl.RED, gl.FLOAT, h); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.relief[n] = { tex: t, h, w: img.width, H: img.height }; for (const [k, m] of this.meshes) if (k.startsWith(w.id)) { gl.deleteBuffer(m.b); gl.deleteVertexArray(m.vao); this.meshes.delete(k); } if (this.told?.world === w.id) this.tell(this.told); done();
    }))));
    for (const n of ['moon', 'mars']) quiet(this.get(`worlds/${n}-names.json`, 'json').then(list => { const id = n[0].toUpperCase() + n.slice(1); this.names[n] = [...LANDINGS[id].map(([name, lat, lon, origin]) => ({ name, lat, lon, km: 0, type: 'Landing site', site: true, origin, world: id })), ...list.filter(f => f[3]).map(([name, lat, lon, km, type, origin]) => ({ name, lat, lon, km, type, origin, world: id }))].map(f => ({ ...f, n: lonLat(f.lon, f.lat) })); done(); }));
    quiet(Promise.all([this.get('data/universe/stars.bin', 'arrayBuffer'), this.get('data/universe/stars.json', 'json')]).then(([b, { named, hosts }]) => {
      const a = new Float32Array(b), n = a.length / 5, out = new Float32Array(n * 8); for (let i = 0; i < n; i++) out.set([a[i * 5], a[i * 5 + 1], a[i * 5 + 2], ...bvColor(a[i * 5 + 4]), a[i * 5 + 3], 0], i * 8);
      this.stars = this.buffer(out, [[0, 3, 0], [1, 3, 12], [2, 2, 24]], 32);
      this.named = named.map(([name, i, ly, mag, type]) => ({ id: '*' + name, name, kind: 'star', pos: [a[i * 5] * LY, a[i * 5 + 1] * LY, a[i * 5 + 2] * LY], r: 0, ly, mag, type, abs: a[i * 5 + 3] }));
      this.hosts = hosts.map(([name, x, y, z, n]) => ({ id: '+' + name, name, kind: 'host', pos: [x * LY, y * LY, z * LY], r: 0, ly: len([x, y, z]), planets: n })); done();
    }));
    quiet(this.get('data/universe/galaxies.bin', 'arrayBuffer').then(b => {
      const a = new Float32Array(b), n = a.length / 4, out = new Float32Array(n * 8); for (let i = 0; i < n; i++) { const t = (i * .618034) % 1, s = clamp(a[i * 4 + 3], 25, 260); out.set([a[i * 4], a[i * 4 + 1], a[i * 4 + 2], lerp(.62, 1, t), .8, lerp(1, .58, t), s / 1000 * 1.6, .85], i * 8); }
      this.galaxies = this.buffer(out, [[0, 3, 0], [1, 3, 12], [2, 2, 24]], 32); done();
    }));
    quiet(this.get('data/universe/quasars.bin', 'arrayBuffer').then(b => {
      const a = new Float32Array(b), n = a.length / 4, out = new Float32Array(n * 8); for (let i = 0; i < n; i++) { const t = clamp(a[i * 4 + 3] / 4, 0, 1); out.set([a[i * 4], a[i * 4 + 1], a[i * 4 + 2], lerp(.6, 1, t), lerp(.82, .5, t), lerp(1, .28, t), .05, .8], i * 8); } // redder with distance, as their light is
      this.quasars = this.buffer(out, [[0, 3, 0], [1, 3, 12], [2, 2, 24]], 32); done();
    }));
    await new Promise(r => setTimeout(r, 60)); this.milky = this.buffer(milkyWay(), [[0, 3, 0], [1, 3, 12], [2, 2, 24]], 32); done();
  }

  // ---------- Camera ----------

  place(o) { return o.kind === 'body' ? this.now[o.id].at : o.pos; }
  axes(o) { const e = this.now[o.id]; return [e.X, e.Y, e.N]; }
  /** The camera turns with a world when it's close, and floats free otherwise. Directions are converted so the view doesn't jump. */
  settle() {
    const near = this.focus.kind === 'body' && this.focus.id !== 'Sun' && this.alt < this.focus.r * 60 && !this.trip; if (near === this.local) return;
    const B = this.axes(this.focus); this.dir = near ? B.map(b => dot(b, this.dir)) : add(add(mul(B[0], this.dir[0]), B[1], this.dir[1]), B[2], this.dir[2]); this.local = near;
  }
  ground(n) { const r = this.relief[this.focus.relief]; return r ? height(r, n) * this.tall : 0; }
  pose() {
    const f = this.focus, B = f.kind === 'body' && this.axes(f); let d = this.dir; if (this.local) d = norm(add(add(mul(B[0], d[0]), B[1], d[1]), B[2], d[2]));
    const far = smooth(Math.log10(this.alt / LY), 1, 4), pole = norm(add(mul(ECLIPTIC, 1 - far), GALAXY_POLE, far)), goal = this.local ? B[2] : pole;
    this.up = norm(add(this.up, sub(goal, this.up), this.calm || this.fresh ? 1 : .08)); this.fresh = false;
    let e = cross(this.up, d); if (len(e) < 1e-3) e = cross([.3, .8, .5], d); e = norm(e); let n = cross(d, e); const c = Math.cos(this.heading), s = Math.sin(this.heading); [n, e] = [add(mul(n, c), e, s), add(mul(e, c), n, -s)];
    const ownLean = f.kind === 'body' && f.id !== 'Sun' ? smooth(.55 - this.alt / f.r, 0, .5) * .95 : 0, t = clamp(ownLean + this.lean, 0, 1.42), ct = Math.cos(t), st = Math.sin(t), nb = B && B.map(b => dot(b, d));
    { const sunny = f.kind === 'body' && f.id !== 'Sun' ? dot(d, norm(mul(this.now[f.id].at, -1))) : 1; this.torch = smooth(.42 - sunny, 0, .3) * smooth(1.3 - this.alt / f.r, 0, .5); } // low over the night side, a lamp comes on
    this.foot = f.r * (1 + (this.local ? this.ground(nb) : 0)); // the spot under the camera
    const back = add(mul(d, ct), n, -st); this.eye = add(mul(d, this.foot), back, this.alt); this.F = mul(back, -1); this.R = e; this.U = cross(e, this.F); this.north = n; this.east = e; this.down = d; this.leaned = t;
    if (this.trip) this.eye = add(this.eye, this.trip.offset);
  }
  /** Screen place of a point given relative to the focus, with its depth, or null behind the camera. */
  see(rel) { const v = sub(rel, this.eye), w = dot(v, this.F); if (w <= 0) return null; const k = this.K / w; return [this.cx + dot(v, this.R) * k, this.cy - dot(v, this.U) * k, w]; }

  /** Flies to something. Long trips pull back first, then dive in, covering every scale on the way. */
  fly(o, alt, dir, { lean = 0 } = {}) {
    this.tell(o); const from = this.place(this.focus), to = this.place(o), gap = len(sub(from, to)); if (this.local) { const B = this.axes(this.focus); this.dir = norm(add(add(mul(B[0], this.dir[0]), B[1], this.dir[1]), B[2], this.dir[2])); this.local = false; }
    const worldDir = o.kind === 'body' && typeof dir === 'function' ? dir() : dir ?? this.dir, startEye = this.eye ? add(from, this.eye) : add(from, mul(this.dir, this.alt));
    alt ??= o.kind === 'body' ? o.r * 2.6 : o.r ? o.r * 2.6 : o.kind === 'star' || o.kind === 'host' ? 6 * LY : o.deep ? Math.max(o.ly * .5, 9e7) * LY : this.alt;
    this.focus = o; this.trip = { start: performance.now(), ms: this.calm ? 1 : clamp(1400 + Math.abs(Math.log10(Math.max(gap, alt) / this.alt)) * 420 + Math.abs(Math.log10(alt / Math.max(gap, this.alt))) * 420, 1500, 6500), rel: sub(from, to), a: Math.log(this.alt + (this.foot ?? 0) * .001), b: Math.log(alt), top: gap > Math.max(alt, this.alt) * 1.5 ? Math.log(gap * 1.1) : null, d0: this.dir, d1: worldDir, h: this.heading, l: this.lean, l1: lean, offset: sub(from, to) }; this.dirty = true;
  }
  advance(t) {
    const p = this.trip; if (!p) return; const k = clamp((t - p.start) / p.ms, 0, 1), e = ease(k);
    this.alt = Math.exp(p.top ? k < .5 ? lerp(p.a, p.top, ease(k * 2)) : lerp(p.top, p.b, ease(k * 2 - 1)) : lerp(p.a, p.b, e)); p.offset = mul(p.rel, 1 - (p.top ? smooth(k, .32, .68) : e));
    this.dir = norm(add(mul(p.d0, 1 - e), p.d1, e + 1e-9)); this.heading = p.h * (1 - e); this.lean = lerp(p.l, p.l1, e); this.dirty = true; if (k >= 1) this.trip = null;
  }
  sunnySide(o) { return () => { if (o.id === 'Moon') { const s = norm(mul(this.place(o), -1)), e = norm(sub(this.now.Earth.at, this.now.Moon.at)); return norm(add(e, s, .55)); } const s = norm(mul(this.place(o), -1)); return norm(add(s, cross([0, 0, 1], s), .55)); }; }
  go(name) { const [, id, alt, dir, text] = STOPS.find(s => s[0] === name), o = this.things.get(id); this.fly(o, alt(o), dir ?? this.sunnySide(o)); if (text) this.tell({ id: name, name, kind: 'level', text }); }
  /** Goes down to a named place on a world, low and looking across it. */
  land(f) {
    const w = this.things.get(f.world), B = this.axes(w), dir = () => norm(add(add(mul(B[0], f.n[0]), B[1], f.n[1]), B[2], f.n[2])), alt = clamp((f.km || 60) * 2.4, 40, w.r / KM * .62) * KM;
    if (this.focus === w && !this.trip) { const d = this.dir; this.slide = { start: performance.now(), d0: this.local ? d : B.map(b => dot(b, d)), d1: f.n, a: Math.log(this.alt), b: Math.log(alt), h: this.heading }; if (!this.local) { this.dir = this.slide.d0; this.local = true; } this.tell(f); this.dirty = true; } else { this.fly(w, alt, dir); this.tell(f); }
  }
  glideOver(t) { const s = this.slide; if (!s) return; const k = this.calm ? 1 : clamp((t - s.start) / 2200, 0, 1), e = ease(k), far = Math.acos(clamp(dot(s.d0, s.d1), -1, 1)); this.dir = norm(add(mul(s.d0, 1 - e), s.d1, e + 1e-9)); this.alt = Math.exp(lerp(s.a, s.b, e) + Math.sin(Math.PI * e) * Math.min(1.4, far * 1.2)); this.heading = s.h * (1 - e); this.lean *= 1 - e; this.dirty = true; if (k >= 1) this.slide = null; }
  zoom(k) { this.slide = null; if (this.trip) return; const f = this.focus, min = f.kind === 'body' ? Math.max(f.r * .0012, 2 * KM) : f.kind === 'star' || f.kind === 'host' ? .02 * LY : Math.max(f.r * .3, 30 * LY); this.alt = clamp(this.alt * k, min, 160000 * MLY); this.dirty = true; }
  drag(dx, dy) {
    this.slide = null; if (this.trip) return; const s = (this.focus.kind === 'body' ? Math.min(this.alt / this.foot, 1.3) : 1.3) / this.K, B = this.local && this.axes(this.focus), lo = v => B ? B.map(b => dot(b, v)) : v;
    const d = norm(add(add(this.dir, lo(this.east), -dx * s), lo(this.north), dy * s)), up = lo(this.up); if (Math.abs(dot(d, up)) < .9995) this.dir = d; this.dirty = true;
  }
  swing(dx, dy) { this.heading -= dx * .006; this.lean = clamp(this.lean - dy * .006, -1, 1.42); this.dirty = true; }

  // ---------- Drawing ----------

  size() { const dpr = Math.min(2, devicePixelRatio || 1), w = innerWidth, h = innerHeight; if (this.w === w && this.h === h && this.dpr === dpr) return; Object.assign(this, { w, h, dpr, cx: w / 2, cy: h / 2, K: h / 2 / TAN }); for (const c of [this.canvas, this.marks]) { c.width = w * dpr; c.height = h * dpr; } this.dirty = true; }
  frame(t) {
    if (!this.open) return; requestAnimationFrame(t => this.frame(t)); const dt = Math.min(100, t - (this.last ?? t)); this.last = t; this.size();
    if (this.speed) { this.ms += dt * this.speed; this.dirty = true; } else if (Date.now() - this.ticked > 1000 && this.live) { this.ms = Date.now(); this.dirty = true; }
    if (this.dirty || this.speed || !this.now) { this.now = ephemeris(this.ms); this.ticked = Date.now(); }
    this.advance(t); this.glideOver(t); if (!this.dirty && Date.now() - (this.upped ?? 0) > 1500) return; if (this.dirty) this.upped = Date.now(); this.dirty = false;
    this.settle(); this.pose(); this.turn++; this.draw(t); this.label(); this.report();
  }
  cam(unit) { const at = add(this.place(this.focus), this.eye); return { uEye: mul(at, 1 / unit), uR: this.R, uU: this.U, uF: this.F, uHalf: [TAN * this.w / this.h, TAN] }; }
  draw(t) {
    const { gl } = this, { alt } = this; gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.clearColor(.008, .012, .028, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.activeTexture(gl.TEXTURE0);
    const edge = smooth(Math.log10(alt / MLY), 3.5, 4.5); if (edge > 0 && this.cmb) { gl.bindVertexArray(this.quad.vao); gl.bindTexture(gl.TEXTURE_2D, this.cmb); this.p.cmb.use({ ...this.cam(EDGE), uFade: edge, uTex: 0 }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    const dots = (b, unit, o) => { if (!b || o.uFade < .01) return; gl.bindVertexArray(b.vao); this.p.dots.use({ ...this.cam(unit), uMode: 1, uK: this.K * this.dpr, uDpr: this.dpr, uLimit: 0, uMax: 40, ...o }); gl.drawArrays(gl.POINTS, 0, b.n); };
    dots(this.galaxies, MLY, { uFade: smooth(Math.log10(alt / MLY), -.9, .7) * 1.5 * (1 + .2 * smooth(Math.log10(alt / MLY), 1.2, 2.6) - 1.05 * smooth(Math.log10(alt / MLY), 3.4, 4.6)), uMax: 26 });
    dots(this.quasars, MLY, { uFade: smooth(Math.log10(alt / MLY), 3, 3.9) * lerp(.85, .42, smooth(Math.log10(alt / MLY), 4.2, 5)) });
    const scale = Math.log10(alt / LY); dots(this.milky, LY, { uFade: lerp(.16, .46, smooth(scale, 2, 4.6)) * (1 - .88 * smooth(scale, 5.5, 6.5)) * (1 - smooth(scale, 7.3, 8.3)), uMax: 46 });
    if (this.photos && scale > -1 && scale < 9.6) this.pictures();
    dots(this.stars, LY, { uMode: 0, uLimit: 6.6 + 4.2 * smooth(scale, .8, 3.3), uFade: 1 - smooth(scale, 3.5, 4.5) });
    if (alt < 2e5) this.orbits(alt);
    // Worlds, farthest first, each with its own depth range.
    const here = this.place(this.focus), eye = add(here, this.eye); this.disc = new Map();
    if (alt < 4e4) for (const [w, v, d] of WORLDS.map(w => { const v = sub(this.now[w.id].at, eye); return [this.things.get(w.id), v, len(v)]; }).sort((a, b) => b[2] - a[2])) {
      const px = w.r / d * this.K; this.disc.set(w.id, px); if (w.id === 'Sun') this.glare(v, px); if (px < .8 || dot(v, this.F) < -w.r * 2.4) continue; gl.clear(gl.DEPTH_BUFFER_BIT); this.world(w, v, d, t);
    }
    gl.disable(gl.DEPTH_TEST);
  }
  glare(v, px) {
    const w = dot(v, this.F); if (w <= 0) return; const { gl } = this, x = dot(v, this.R) / w / TAN * this.h / this.w, y = dot(v, this.U) / w / TAN, s = Math.max(70, px * 7) / this.h * 2; this.sunSpot ??= (() => { const c = new OffscreenCanvas(128, 128), g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64); for (const [k, a] of [[0, 1], [.06, .8], [.16, .32], [.4, .09], [1, 0]]) r.addColorStop(k, `rgba(255,236,196,${a})`); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return this.texture(c); })();
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.quad.vao); gl.bindTexture(gl.TEXTURE_2D, this.sunSpot); this.p.pic.use({ uAt: [x, y], uSize: [s * this.h / this.w * 2, s * 2], uTurn: [1, 0], uTex: 0, uOver: 1, uGain: .9 }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  orbits(alt) {
    const { gl } = this; if (!this.paths || Math.abs(this.paths.ms - this.ms) > 400 * 864e5) this.paths = { ms: this.ms, list: WORLDS.filter(w => w.year).map(w => ({ w, b: this.buffer(new Float32Array(orbit(w, this.ms)), [[0, 3, 0]], 12) })) };
    gl.blendFunc(gl.ONE, gl.ONE); const close = this.focus.kind === 'body' && this.focus.id !== 'Sun' ? smooth(Math.log10(alt / this.focus.r), 1, 2) : 1, fade = (1 - smooth(Math.log10(alt), 3.2, 5)) * close * .5; if (fade < .01) return;
    for (const { w, b } of this.paths.list) { const moon = w.id === 'Moon'; if (moon && (alt > .2 || alt < .0004)) continue; const c = [1, 3, 5].map(i => parseInt(w.color.slice(i, i + 2), 16) / 255 * fade * (w.id === this.focus.id ? 1.6 : 1)), cam = this.cam(1); if (moon) cam.uEye = sub(cam.uEye, this.now.Earth.at); gl.bindVertexArray(b.vao); this.p.line.use({ ...cam, uColor: c }); gl.drawArrays(gl.LINE_STRIP, 0, b.n); }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  /** Real photographs hung at their true distance and size, turned to face you. */
  pictures() {
    const { gl } = this, here = this.place(this.focus); gl.bindVertexArray(this.quad.vao); this.shownPics = [];
    const far = smooth(Math.log10(this.alt / LY), 5.7, 6.4) * (1 - smooth(Math.log10(this.alt / LY), 8, 8.8)); // from afar, galaxies are drawn larger than life so you can tell them apart
    const list = [...this.things.values()].filter(o => o.pics).map(o => { const q = this.see(sub(o.pos, here)); if (!q) return null; const px = o.pics[0].size / q[2] * this.K; return [o, q, px, o.outside && px < 58 && far > 0 && q[2] < this.alt * 6 ? 1 + (58 / px - 1) * far : 1]; }).filter(x => x && x[2] > .3 && x[1][0] > -x[2] && x[1][0] < this.w + x[2]).sort((a, b) => b[1][2] - a[1][2]);
    for (const [o, q, px, grow] of list) {
      if (px * grow < (o.outside ? 7 : 3)) continue; if (px > this.h * 30) continue; this.shownPics.push([o, q, px * grow]); const n = o.pics[0].photo.frame[1], turn = Math.atan2(-dot(n, this.R), dot(n, this.U)), c = Math.cos(turn), s = Math.sin(turn);
      for (const { photo, size } of o.pics) {
        const wide = size / q[2] * this.K * grow; if (wide < 3 || photo.by && wide < 170) continue; if (!photo.image) { this.photos.load(photo).then(() => { this.dirty = true; }); continue; }
        let tex = this.pics.get(photo); if (!tex) this.pics.set(photo, tex = this.texture(photo.image)); gl.bindTexture(gl.TEXTURE_2D, tex); const k = wide / this.h * 2, a = this.h / this.w;
        const id = this.p.pic; id.use({ uAt: [(q[0] - this.cx) / this.w * 2, (this.cy - q[1]) / this.h * 2], uSize: [k * a, k], uTurn: [c, s], uTex: 0, uOver: photo.by ? 1 : 0, uGain: clamp(wide / 40, .25, 1) * (1 + .6 * far) * (photo.by ? smooth(wide, 170, 420) : 1)}); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
  }
  mesh(w, o, p) {
    const k = `${w.id}/${o}/${p}`, had = this.meshes.get(k); if (had) { had.turn = this.turn; return had; }
    const b = tileBox(o, p), mid = tileShape(o, p).mid, r = this.relief[w.relief], n = GRID + 3, out = new Float32Array(n * n * 9), q = w.squash ?? 1;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = clamp(i - 1, 0, GRID) / GRID, y = clamp(j - 1, 0, GRID) / GRID, v = facePoint(b.face, b.x + x * b.size, b.y + y * b.size), skirt = i === 0 || j === 0 || i === n - 1 || j === n - 1 ? 1 - b.size * .06 : 1; // a skirt hides seams between neighbours of different sizes
      out.set([v[0] * skirt - mid[0], v[1] * skirt - mid[1], (v[2] * skirt - mid[2]) * q, ...v, x, y, r ? height(r, v) : 0], (i * n + j) * 9);
    }
    const m = this.buffer(out, [[0, 3, 0], [1, 3, 12], [2, 3, 24]], 36); this.gl.bindVertexArray(m.vao); this.gl.bindBuffer(this.gl.ELEMENT_ARRAY_BUFFER, this.index); this.gl.bindVertexArray(null); m.mid = [mid[0], mid[1], mid[2] * q]; m.turn = this.turn; this.meshes.set(k, m);
    if (this.meshes.size > 700) for (const [k, m] of this.meshes) if (this.turn - m.turn > 60) { this.gl.deleteBuffer(m.b); this.gl.deleteVertexArray(m.vao); this.meshes.delete(k); } return m;
  }
  world(w, v, d, t) {
    const { gl } = this, B = this.axes(w), lo = a => B.map(b => dot(b, a)), eye = mul(lo(v), -1 / w.r), D = d / w.r, F = lo(this.F), R = lo(this.R), U = lo(this.U), r = this.relief[w.relief], e = norm(eye), cone = Math.atan(TAN * Math.hypot(1, this.w / this.h)), far = Math.acos(Math.min(1, 1 / D)) + (r ? .12 : .01), q = w.squash ?? 1, high = r ? .012 * this.tall : 0;
    const detail = this.K * Math.min(this.dpr, 1.5) / 420, list = leaves((s, o) => {
      const to = sub([s.mid[0], s.mid[1], s.mid[2] * q], eye), dist = len(to), gap = Math.max(dist - s.r, 1e-5); if (Math.acos(clamp(dot(s.mid, e), -1, 1)) > far + s.r) return false;
      if (dist > s.r + high && Math.acos(clamp(dot(to, F) / dist, -1, 1)) > cone + Math.asin(Math.min(1, (s.r + high) / dist))) return false; return (o > 0 || D > 30) && 1.02 / 2 ** o / gap * detail < 1 || null;
    }, w.tiles ? w.tiles.max + 2 : r ? 7 : 4);
    const sun = w.id === 'Sun' ? [0, 0, 1] : norm(lo(mul(this.now[w.id].at, -1))), near = Math.max((D - 1 - high) * .3, 2e-5), span = [near, D + (w.rings ? 2.5 : 1.3)]; gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    const lamp = norm(add(add(mul(F, -1), R, -.75), U, .75)), common = { uR: R, uU: U, uF: F, uHalf: [TAN * this.w / this.h, TAN], uNear: span, uSun: sun, uLamp: lamp, uSquash: [1, 1, q], uAir: w.air ?? [0, 0, 0], uTall: this.tall, uBump: r ? 1.35 * this.tall : 0, uLit: this.lit ? 1 : w === this.focus ? this.torch : 0, uGlow: w.id === 'Sun' ? 1 : 0, uTime: this.calm ? 0 : t / 4000 % 100, uTile: 0, uBase: 1, uRelief: 2, uTone: TONE[w.id] ?? [0, 1, 0] };
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.maps[w.id] ?? this.blank); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, r?.tex ?? this.blank); gl.activeTexture(gl.TEXTURE0);
    const sharp = w.tiles && w.r / (d - w.r * .999) * this.K > 900; this.tilesShown = sharp;
    for (const [o, p] of list) { let pic = sharp && o >= 2 ? w.tiles.find(o, p, this.turn) : null; if (pic && 2048 * 2 ** o * pic.s < 5000) pic = null; /* no sharper than the map beneath */ const m = this.mesh(w, o, p); gl.bindTexture(gl.TEXTURE_2D, pic?.tex ?? this.blank); gl.bindVertexArray(m.vao); this.p.land.use({ ...common, uMid: sub(m.mid, eye), uHas: pic ? 1 : 0, uPart: pic ? [pic.u, pic.v, pic.s] : [0, 0, 1] }); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0); }
    if (w.rings && this.ringMap) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(this.quad.vao); gl.bindTexture(gl.TEXTURE_2D, this.ringMap); this.p.ring.use({ uMid: mul(eye, -1), uR: R, uU: U, uF: F, uHalf: common.uHalf, uNear: span, uTex: 0, uSun: sun, uLit: common.uLit }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    gl.enable(gl.BLEND); gl.bindVertexArray(null);
  }

  // ---------- Names ----------

  label() {
    const { g, dpr, alt, focus } = this, here = this.place(focus); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, this.w, this.h); this.hits = []; const c = this.card.getBoundingClientRect(), k = this.root.querySelector('#space-credit').getBoundingClientRect(), taken = [[0, c.top - 2, c.right, this.h], [k.left, k.top, k.right, k.bottom], [this.w - 130, this.root.querySelector('#space-tools').getBoundingClientRect().top, this.w, this.w > 760 ? this.h : 380]], scale = Math.log10(alt / LY); g.textBaseline = 'middle'; g.lineJoin = 'round';
    const write = (o, x, y, { size = 15, color = '#eef1fa', weight = 500, gap = 8, center = false, dot: mark = 0, ring = 0 } = {}) => {
      if (x < -20 || y < 60 || x > this.w + 20 || y > this.h - 60) return false; g.font = `${weight} ${size}px Ysabeau, "Gill Sans", sans-serif`; const w = g.measureText(o.name).width, left = center ? x - w / 2 : x + gap, box = [left - 4, y - size * .62, left + w + 4, y + size * .62];
      if (mark) { g.fillStyle = color; g.beginPath(); g.arc(x, y, mark, 0, 7); g.fill(); } if (ring) { g.strokeStyle = color; g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, ring, 0, 7); g.stroke(); }
      if (mark || ring) this.hits.push([o, x - 10, y - 10, x + 10, y + 10]); if (taken.some(b => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) return false;
      taken.push(box); this.hits.push([o, ...box]); g.strokeStyle = 'rgba(4,7,16,.8)'; g.lineWidth = 3; g.strokeText(o.name, left, y); g.fillStyle = color; g.fillText(o.name, left, y); return true;
    };
    if (scale > 7) for (const o of DEEP) { if (o.kind === 'cluster' ? scale > 9.5 : scale < (o.ly > 1e10 ? 9.6 : 8.9)) continue; const q = this.see(sub(o.pos, here)); if (q) write(o, q[0], q[1], { ring: o.kind === 'cluster' ? 9 : 0, dot: o.kind === 'cluster' ? 0 : 3, color: o === this.told ? '#f2b5ab' : o.kind === 'cluster' ? '#b7c6e6' : '#ffe0a8', gap: 14, weight: o === this.told ? 700 : 500 }); }
    const ball = focus.kind === 'body' ? focus.r * .995 : 0, hidden = rel => { if (!ball) return false; const v = sub(rel, this.eye), L = len(v), b = -dot(this.eye, v) / L; if (b < 0 || b > L) return false; return dot(this.eye, this.eye) - b * b < ball * ball; };
    // Places on the ground.
    const list = this.names[focus.names]; if (list && alt < focus.r * 5 && !this.trip) {
      const B = this.axes(focus), e = B.map(b => dot(b, this.eye)), most = alt < focus.r * 1.2 ? 44 : 26; let shown = 0;
      const line = /^(Catena|Rima|Dorsum|Fossa|Vallis|Rupes)/; for (const f of [...list.filter(f => f === this.told), ...list.filter(f => f !== this.told)]) {
        if (shown > most) break; const r = focus.r * (1 + this.ground(f.n)), p = mul(f.n, r), v = sub(e, p), D = len(v); if (dot(v, f.n) / D < .12) continue;
        const px = f.km * KM / D * this.K; if (f.km && f !== this.told && (px < 22 || px > this.w * 1.6 || line.test(f.type) && px < 110)) continue; if (!f.km && alt > focus.r * 2.2) continue; const q = this.see(add(add(mul(B[0], p[0]), B[1], p[1]), B[2], p[2])); if (!q) continue; const own = f === this.told;
        if (write(f, q[0], q[1], f.km ? { center: true, size: own ? 18 : clamp(11 + px / 26, 13, 20), weight: own ? 700 : 500, color: own ? '#f2b5ab' : /^(Mare|Oceanus|Planitia|Terra|Vastitas|Planum|Sinus|Lacus)/.test(f.type) ? '#b7c6e6' : '#eef1fa' } : { dot: 3.5, color: '#f2b5ab', weight: 600 })) shown++;
      }
    }
    if (alt < 4e4) for (const w of WORLDS) { const o = this.things.get(w.id), rel = sub(this.now[w.id].at, here), q = this.see(rel), px = this.disc?.get(w.id) ?? 0; if (!q || hidden(rel) && o !== focus || px > 130 && o === focus) continue;
      if (w.parent) { const par = this.see(sub(this.now[w.parent].at, here)); if (par && Math.hypot(par[0] - q[0], par[1] - q[1]) < 26 && o !== focus) continue; } write(o, q[0], q[1], { dot: px < 3 && w.id !== 'Sun' ? 3 : 0, color: w.color, gap: Math.max(9, Math.min(px, 200) * .75 + 8), weight: 600 }); }
    if (scale > -1.3) write({ ...this.things.get('Sun'), name: scale > 3.3 ? 'You are here' : 'Sun' }, ...(this.see(mul(here, -1)) ?? [-99, -99]).slice(0, 2), { ring: 6, color: '#f2b5ab', weight: 700, gap: 12 });
    if (this.shownPics && scale > 1.5 && scale < 9.5) for (const [o, q, px] of [...this.shownPics].sort((a, b) => b[0].r - a[0].r)) if (o.outside ? scale > 4.9 : scale < 5.3) { const d = Math.min(px * .34, 140) + 12, look = { center: true, color: o.outside ? '#b7c6e6' : '#f2b5ab' }; write(o, q[0], q[1] + d, look) || write(o, q[0], q[1] - d, look); }
    if (scale > 5.2 && scale < 9.6) write(this.things.get('Milky Way'), ...(this.see(sub(this.things.get('core').pos, here)) ?? [-99, -99]).slice(0, 2), { color: '#eef1fa', gap: 14, weight: 600 }); else if (scale > 3.9) write(this.things.get('core'), ...(this.see(sub(CORE, here)) ?? [-99, -99]).slice(0, 2), { ring: 5, gap: 12 });
    if (this.named && scale > -4 && scale < 3.6) {
      const eye = add(here, this.eye), rank = this.named.map(s => { const d = len(sub(s.pos, eye)); return [s, s.abs + 5 * Math.log10(d / LY / 32.6156), d]; }).sort((a, b) => a[1] - b[1]).slice(0, scale > .4 ? 60 : 24); // the brightest from where you are
      if (focus.kind === 'star') rank.unshift([focus]); for (const [s] of rank) { const q = this.see(sub(s.pos, here)); if (q) write(s, q[0], q[1], { size: s === focus ? 18 : 14, color: s === focus ? '#f2b5ab' : '#b7c6e6', weight: s === focus ? 700 : 500 }); }
      if (this.hosts && scale > .6) { let n = 0; for (const h of this.hosts) { const q = this.see(sub(h.pos, here)); if (!q || q[2] > alt * 1.6 && h !== focus || q[0] < 0 || q[0] > this.w || q[1] < 60 || q[1] > this.h - 60) continue; if (n++ > 500) break; g.globalAlpha = .55; g.strokeStyle = '#8fd6b4'; g.lineWidth = 1; g.beginPath(); g.arc(q[0], q[1], 3.4, 0, 7); g.stroke(); g.globalAlpha = 1; this.hits.push([h, q[0] - 6, q[1] - 6, q[0] + 6, q[1] + 6]); if (h === focus) write(h, q[0], q[1], { ring: 7, size: 18, color: '#8fd6b4', weight: 700, gap: 12 }); } }
    }
  }
  pick(x, y) { let best = null; for (const h of this.hits) if (x > h[1] - 4 && x < h[3] + 4 && y > h[2] - 4 && y < h[4] + 4) { const d = Math.hypot((h[1] + h[3]) / 2 - x, (h[2] + h[4]) / 2 - y); if (!best || d < best[1]) best = [h[0], d]; } return best?.[0]; }
  choose(o) { if (o.world) return this.land(o); o = this.things.get(o.id) ?? o; this.fly(o, o.id === 'Sun' ? this.alt > 50 * LY ? 45 * LY : 9 * o.r : undefined, o.kind === 'body' && o.id !== 'Sun' ? this.sunnySide(o) : undefined); }

  // ---------- Words and buttons ----------

  tell(o) {
    this.told = o; const facts = [], here = this.now?.Earth.at ?? [1, 0, 0]; let kind = '', text = o.text ?? '';
    if (o.world) { kind = o.km ? `${english(o.type)} on ${o.world === 'Moon' ? 'the Moon' : 'Mars'}` : `Landing site on ${o.world === 'Moon' ? 'the Moon' : 'Mars'}`; if (o.km) facts.push(['Across', `${o.km >= 100 ? Math.round(o.km).toLocaleString('en') : o.km} km`]); const r = this.relief[o.world.toLowerCase()], w = this.things.get(o.world); if (r) { const h = height(r, o.n) * w.r / KM; facts.push(['Height', `${Math.abs(h).toFixed(1)} km ${h < 0 ? 'below' : 'above'} average`]); } facts.push(['Position', `${Math.abs(o.lat).toFixed(1)}° ${o.lat < 0 ? 'S' : 'N'}, ${Math.abs(o.lon).toFixed(1)}° ${o.lon < 0 ? 'W' : 'E'}`]); text = origin(o); }
    else if (o.kind === 'body') { const d = len(sub(this.now[o.id].at, here)); kind = o.id === 'Sun' ? 'Star' : o.parent ? `Moon of ${o.parent === 'Earth' ? 'the Earth' : o.parent}` : o.id === 'Pluto' ? 'Dwarf planet' : 'Planet'; facts.push(['Across', `${Math.round(o.r * 2 / KM).toLocaleString('en')} km`]); if (o.id !== 'Earth') facts.push(['From Earth', `${nice(d / KM, 'km')}${lightTime(d) ? `, ${lightTime(d)} at the speed of light` : ''}`]); if (o.year && !o.parent) facts.push(['Year', o.year < 800 ? `${Math.round(o.year)} days` : `${Math.round(o.year / 365.25)} Earth years`]); }
    else if (o.kind === 'level') { /* only words */ } else if (o.kind === 'star') { kind = 'Star'; facts.push(['From Earth', nice(o.ly, 'light-years')], ['True brightness', `${nice(10 ** ((4.83 - o.abs) / 2.5), 'Suns')}`]); }
    else if (o.kind === 'host') { kind = 'Star with planets'; facts.push(['From Earth', nice(o.ly, 'light-years')], ['Known planets', o.planets]); }
    else { kind = o.outside ? 'Galaxy' : { nebula: 'In our galaxy', cluster: 'Group of galaxies', quasar: 'Quasar', 'early galaxy': 'One of the farthest galaxies known' }[o.kind] ?? ''; if (o.outside && /^NGC (2070|346)$/.test(o.id)) kind = 'Nebula in a neighbouring galaxy'; if (o.ly) facts.push(['From Earth', nice(o.ly, 'light-years')]); if (o.pics) { facts.push(['Picture width', distance(o.pics.at(-1).size)]); text = `${text} The photograph is real and placed at its true distance, but it’s flat, so it turns to face you.`.trim(); } }
    this.card.replaceChildren(...[el('p', { className: 'step', textContent: kind, hidden: !kind }), el('h2', { textContent: o.name, tabIndex: -1 }), !!text && el('p', { textContent: text }), facts.length > 0 && el('dl', {}, ...facts.flatMap(([a, b]) => [el('dt', { textContent: a }), el('dd', { textContent: b })]))].filter(Boolean)); this.card.hidden = false;
  }
  report() {
    const { focus, alt } = this, wide = 2 * TAN * (this.leaned > .3 || focus.kind !== 'body' ? alt : alt + focus.r) * this.w / this.h, key = `${distance(wide)}|${this.torch > .5}|${this.lit}|${this.tall}`; if (key === this.said) return; this.said = key; this.root.querySelector('#space-scale').textContent = `${distance(wide)} across`;
    const at = alt < focus.r * 60 && focus.kind === 'body' ? focus.id : LEVELS.find(l => alt < l[0])[1]; this.root.querySelectorAll('#space-stops button').forEach(b => b.setAttribute('aria-pressed', b.textContent === at)); this.root.querySelector('#space-relief').hidden = !focus.relief || alt > focus.r * 5; this.root.querySelector('#space-lit').hidden = focus.kind !== 'body' || alt > focus.r * 60;
    const credit = [this.torch > .5 && !this.lit && 'It’s dark here now, so a lamp is on',alt < focus.r * 60 && { Moon: 'NASA/GSFC/Arizona State University (LRO); names IAU/USGS', Mars: 'CNSA (Tianwen-1), elevation NASA/ESA; names IAU/USGS', Earth: 'NASA Blue Marble' }[focus.id], alt > LY * 3e3 && alt < 2e5 * LY && 'Our galaxy is a model', alt > 4000 * MLY && 'Oldest light: ESA, Planck Collaboration'].filter(Boolean).join('. '); this.root.querySelector('#space-credit').textContent = credit; this.root.querySelector('#space-credit').hidden = !credit;
  }
  /** Everything Find can take you to. */
  all() { return [...this.things.values(), ...(this.names.moon ?? []), ...(this.names.mars ?? []), ...(this.named ?? []), ...(this.hosts ?? [])]; }
  bind() {
    const c = this.marks, fingers = new Map(); let moved = 0, pinch = 0, turning = false;
    c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) { moved = 0; turning = e.button === 2 || e.shiftKey; } pinch = 0; });
    c.addEventListener('pointermove', e => {
      const p = fingers.get(e.pointerId); if (!p) { c.style.cursor = this.pick(e.clientX, e.clientY) ? 'pointer' : ''; return; } const dx = e.clientX - p[0], dy = e.clientY - p[1]; fingers.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.hypot(dx, dy);
      if (fingers.size === 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) this.zoom(pinch / d); pinch = d; this.swing(0, dy / 2); moved += 9; return; } if (moved > 4) turning ? this.swing(dx, dy) : this.drag(dx, dy);
    });
    const lift = e => { if (!fingers.delete(e.pointerId)) return; pinch = 0; if (e.type === 'pointerup' && moved < 5 && !fingers.size) { const o = this.pick(e.clientX, e.clientY); if (o) this.choose(o); } }; c.addEventListener('pointerup', lift); c.addEventListener('pointercancel', lift); c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(clamp(e.deltaY, -140, 140) * (e.ctrlKey ? .012 : .0028))); }, { passive: false });
    c.addEventListener('keydown', e => { const a = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key]; if (a) e.shiftKey ? this.swing(...a) : this.drag(...a); else if (e.key === '+' || e.key === '=') this.zoom(.75); else if (e.key === '-') this.zoom(1.33); else return; e.preventDefault(); });
    const on = (id, f) => { const b = this.root.querySelector(id); b.onclick = () => f(b); }; this.root.querySelector('#space-stops').append(...STOPS.map(([name]) => el('button', { className: 'quiet', textContent: name, onclick: () => this.go(name) })));
    on('#space-in', () => this.zoom(.5)); on('#space-out', () => this.zoom(2)); on('#space-lit', b => { this.lit = !this.lit; b.setAttribute('aria-pressed', this.lit); this.dirty = true; }); on('#space-relief', b => { this.tall = this.tall > 1 ? 1 : 4; b.setAttribute('aria-pressed', this.tall > 1); this.dirty = true; });
    const SPEEDS = [[0, 'Live'], [3600, '1 hour a second'], [86400, '1 day a second'], [864000, '10 days a second']]; on('#space-speed', b => { const i = (SPEEDS.findIndex(s => s[0] === this.speed) + 1) % SPEEDS.length; this.speed = SPEEDS[i][0]; b.textContent = SPEEDS[i][1]; b.setAttribute('aria-pressed', !!this.speed); this.live = !this.speed; if (this.live) this.ms = Date.now(); this.dirty = true; });
  }
  show(ms, id) {
    this.open = true; this.ms = ms; this.live = Math.abs(Date.now() - ms) < 6e4; this.last = undefined; this.now = ephemeris(ms); this.dirty = this.fresh = true; this.w = 0;
    const o = this.things.get(id ?? 'Earth'); if (id || !this.shown) { this.focus = o; this.local = false; this.trip = this.slide = null; this.dir = this.sunnySide(o)(); this.alt = o.r * (id ? 2.2 : 2.6); this.heading = this.lean = 0; this.tell(o); } this.shown = true; requestAnimationFrame(t => this.frame(t));
  }
  hide() { this.open = false; }
}
const lonLat = (lon, lat) => { const a = lon * Math.PI / 180, b = lat * Math.PI / 180; return [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]; };
/** Height at a direction, in radii, smoothed between measurements. */
function height(r, n) {
  const x = (Math.atan2(n[1], n[0]) / (2 * Math.PI) + .5) * r.w - .5, y = clamp((.5 - Math.asin(clamp(n[2], -1, 1)) / Math.PI) * r.H - .5, 0, r.H - 1.001), i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, at = (u, v) => r.h[v * r.w + (u + r.w) % r.w];
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}
