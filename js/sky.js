// WebGL renderer: air, Milky Way, stars and ground.
import { Tiles, tileBox, facePoint, leaves, pictureAt, hips } from './tiles.js';
import { angle, dot, apply, clamp, transpose, mul, table } from './math.js';

export const GALACTIC = [[-.0548755604, -.8734370902, -.4838350155], [.4941094279, -.4448296300, .7469822445], [-.8676661490, -.1980763734, .4559837762]];

// Sky colour by Sun altitude: zenith rgb then horizon rgb. Also used to tint the night ribbon.
export const SKY = [
  [-18, .020, .036, .086, .050, .082, .150],
  [-12, .030, .062, .150, .105, .160, .270],
  [-7, .060, .125, .285, .330, .380, .480],
  [-3, .120, .225, .440, .660, .570, .560],
  [0, .190, .340, .580, .850, .720, .600],
  [5, .220, .430, .740, .760, .820, .860],
  [20, .200, .440, .800, .640, .790, .920],
];

const COMMON = `#version 300 es
precision highp float;
uniform vec3 uF, uR, uU; uniform vec2 uC, uRes; uniform float uK, uTime;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
vec3 dirAt(vec2 px){ vec2 p = (px - uC) / uK; float q = dot(p, p), s = 4. / (4. + q);
  return (4. - q) / (4. + q) * uF + s * (p.x * uR + p.y * uU); }`;

const QUAD = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0, 1); }`;

const AIR = COMMON + `
uniform vec3 uSun, uMoon, uZen, uHor; uniform float uSunAlt, uMoonLit, uTown, uMilky; uniform mat3 uGal; uniform sampler2D uTex;
out vec4 o;
void main(){
  vec3 v = dirAt(gl_FragCoord.xy);
  float alt = asin(clamp(v.z, -1., 1.)), up = max(alt, 0.);
  vec3 c = mix(uHor, uZen, 1. - exp(-up * 3.1));
  // Sunset glow and, opposite the Sun, the Belt of Venus above the Earth's shadow.
  vec2 az = normalize(v.xy + 1e-5), saz = normalize(uSun.xy + 1e-5);
  float toward = dot(az, saz), dusk = smoothstep(-16., -4., uSunAlt) * (1. - smoothstep(1., 9., uSunAlt));
  c += dusk * pow(max(toward * .5 + .5, 0.), 5.) * exp(-up * 7.) * vec3(.62, .25, .04);
  float belt = smoothstep(-8., -3., uSunAlt) * (1. - smoothstep(0., 3., uSunAlt)) * smoothstep(.1, -.8, toward);
  float bh = radians(7. - uSunAlt * 1.6);
  c = mix(c, c * vec3(1.18, .86, .90) + vec3(.10, .01, .03), belt * exp(-pow((up - bh) / .10, 2.)));
  c = mix(c, c * vec3(.55, .66, .84), belt * (1. - smoothstep(bh * .3, bh, up)));
  // Daylight sun, moonlight, and town light from below.
  c += pow(max(dot(v, uSun), 0.), 700.) * smoothstep(-2., 1., uSunAlt) * vec3(1., .85, .6);
  float m = max(dot(v, uMoon), 0.);
  c += uMoonLit * (vec3(.022, .034, .060) + pow(m, 24.) * vec3(.06, .07, .09) + pow(m, 600.) * vec3(.22, .22, .2));
  c += uTown * (vec3(.20, .135, .085) * exp(-up * 3.4) + vec3(.020, .018, .020));
  // Milky Way texture, in galactic coordinates.
  vec3 g = uGal * v;
  float b = degrees(asin(clamp(g.z, -1., 1.))), l = atan(g.y, g.x);
  float mw = abs(b) < 45. ? textureGrad(uTex, vec2(l / 6.2831853 + .5, .5 - b / 90.), vec2(.0003), vec2(.0003)).r : 0.;
  vec3 tint = mix(vec3(.60, .70, .95), vec3(1., .86, .70), exp(-l * l * 1.6) * .8);
  c += tint * pow(mw, 1.5) * uMilky * smoothstep(-.02, .45, alt);
  c += (hash(gl_FragCoord.xy + fract(uTime)) - .5) / 200.;
  o = vec4(c, 1.);
}`;

const STAR_V = COMMON + `
in vec3 pos, tint; in vec2 info; // info: magnitude, twinkle phase (negative = steady)
uniform mat3 uM; uniform float uLim, uDpr, uTwinkle;
out vec3 vC; out float vA, vCore, vGlow;
void main(){
  vec3 v = uM * pos; float d = dot(v, uF), s = 2. / (1. + d) * uK;
  float air = 1. / (max(v.z, 0.) + .03) - .97;
  float m = info.x + min(air, 14.) * .16, over = uLim - m;
  if (d < -.8 || v.z < -.03 || over < -.5) { gl_Position = vec4(2, 2, 2, 1); gl_PointSize = 1.; return; }
  vec2 p = uC + s * vec2(dot(v, uR), dot(v, uU));
  gl_Position = vec4(p / uRes * 2. - 1., 0, 1);
  float tw = info.y < 0. ? 1. : 1. + uTwinkle * (.10 + min(air, 8.) * .05) * sin(uTime * (5. + 3. * fract(info.y * 7.)) + info.y * 50.) * sin(uTime * 2.3 + info.y * 91.);
  float r = clamp(.62 + over * .31 + max(over - 4., 0.) * .28, .5, 5.) * mix(1., tw, .5);
  float halo = clamp((over - 3.4) * 3.2, 0., 20.);
  vCore = r * uDpr; float size = (r + halo + 1.) * uDpr;
  gl_PointSize = size * 2.; vCore /= size; vGlow = halo > 0. ? 1. : 0.;
  vA = clamp(.10 + (over + .5) * .24, 0., 1.) * tw;
  // Bright stars near the horizon flash with colour.
  float f = uTwinkle * step(0., info.y) * smoothstep(3., 9., air) * smoothstep(3., 5., over) * .35;
  vC = tint * (1. + f * vec3(sin(uTime * 9. + info.y), sin(uTime * 11. + 2.), sin(uTime * 13. + 4.)));
}`;
const STAR_F = `#version 300 es
precision highp float;
in vec3 vC; in float vA, vCore, vGlow; out vec4 o;
void main(){ float r = length(gl_PointCoord - .5) * 2.;
  float core = 1. - smoothstep(vCore * .55, vCore * 1.25, r);
  float glow = vGlow * .34 * pow(max(1. - r, 0.), 2.6);
  o = vec4((mix(vC, vec3(1), core * .18) * core + vC * glow * (1. - core)) * vA, 1.); }`;

const PHOTO = COMMON + `
uniform vec3 uA, uB, uD; uniform float uW, uGain, uOver; uniform sampler2D uTex; out vec4 o;
void main(){
  // View axes arrive already in the photograph's frame, which keeps full precision at the deepest zoom.
  vec2 s = (gl_FragCoord.xy - uC) / uK; float w = dot(s, s), h = 4. / (4. + w);
  vec3 q = (4. - w) / (4. + w) * uA + h * (s.x * uB + s.y * uD); if (q.z <= 0.) discard;
  vec2 p = -q.xy / q.z / uW; float r = length(p) * 2.; if (uOver > .5 ? max(abs(p.x), abs(p.y)) > .5 : r > 1.) discard;
  vec4 t = texture(uTex, p + .5); vec3 c = t.rgb;
  if (uOver > .5) { float a = t.a * uGain; o = vec4(c * a, a); return; } // close-ups carry their own soft edge
  c = max(c - .07, 0.) * 1.12 * uGain * (1. - smoothstep(.62, 1., r)); // take off the plate's own sky glow, and feather into ours
  o = vec4(c, max(c.r, max(c.g, c.b)));
}`;
const TILE_V = `#version 300 es
in vec4 a; out vec2 t; void main(){ gl_Position = vec4(a.xy, 0, 1); t = a.zw; }`;
const TILE_F = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform float uGain, uCover; in vec2 t; out vec4 o;
void main(){ vec3 c = texture(uTex, t).rgb; float lit = max(c.r, max(c.g, c.b));
  float a = uCover * smoothstep(.004, .02, lit); // the sharper survey has gaps, which stay clear
  c = max(c - .07, 0.) * 1.12 * uGain; lit = max(c.r, max(c.g, c.b));
  o = uCover > 0. ? vec4(c * a, a) : vec4(c, lit); }`;
const CLOUD = COMMON + `
uniform vec3 uCover, uGlow; uniform vec2 uWind; out vec4 o;
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; } return s; }
void main(){
  vec3 v = dirAt(gl_FragCoord.xy); if (v.z < .0) discard;
  float clear = 1.; vec2 flat_ = v.xy / (v.z + .07);
  for (int i = 0; i < 3; i++) { // low, middle, high
    float cover = i == 0 ? uCover.x : i == 1 ? uCover.y : uCover.z; if (cover < .02) continue;
    float f = float(i), n = fbm(flat_ * (1.5 + f * .9) + uWind * (1. - f * .25) + f * 17.) / .97, edge = mix(.72, .12, cover);
    clear *= 1. - smoothstep(edge, edge + .22 + f * .12, n) * (i == 2 ? .5 : .93);
  }
  float a = (1. - clear) * smoothstep(0., .06, v.z); o = vec4(uGlow * (.75 + .5 * clear) * a, a);
}`;
const GROUND = COMMON + `
uniform vec3 uHor; out vec4 o;
float ring(vec2 a, float f){ return noise(a * f + 40.) * .6 + noise(a * f * 2.3 + 9.) * .3 + noise(a * f * 5.1) * .1; }
void main(){
  vec3 v = dirAt(gl_FragCoord.xy); float alt = degrees(asin(clamp(v.z, -1., 1.)));
  if (alt > 7.) discard;
  vec2 a = normalize(v.xy + 1e-5); float px = degrees(1. / uK) * .9;
  float far = -.4 + 5.2 * pow(ring(a, 2.6), 1.6);
  float wood = smoothstep(.38, .62, noise(a * 7. + 3.));
  float near = -.9 + 3.0 * ring(a + 5., 3.1) * .8 + wood * (.35 + .85 * pow(noise(a * 130.), 1.5) + .45 * noise(a * 420.));
  vec3 ink = vec3(.024, .039, .078) + uHor * .035;
  float kf = smoothstep(-px, px, far - alt), kn = smoothstep(-px, px, near - alt);
  vec3 cf = mix(ink, uHor * .5 + ink * .4, .55);
  vec3 cn = ink * mix(1., .72, smoothstep(0., 30., -alt));
  float al = max(kf * .96, kn);
  o = vec4(mix(cf, cn, kn) * al, al);
}`;

export function bvColor(bv) {
  const t = table([[-.35, .68, .79, 1], [0, .76, .86, 1], [.4, .95, .96, 1], [.7, 1, .93, .78], [1.1, 1, .80, .56], [1.6, 1, .64, .38], [2.2, 1, .50, .26]], bv);
  return t;
}

export class Sky {
  constructor(canvas, named, faint, planetSlots, textureUrl) {
    const stars = [...named, ...faint];
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl');
    this.canvas = canvas; this.planets = []; this.count = stars.length;
    this.air = program(gl, QUAD, AIR); this.star = program(gl, STAR_V, STAR_F); this.ground = program(gl, QUAD, GROUND); this.photo = program(gl, QUAD, PHOTO); this.cloud = program(gl, QUAD, CLOUD); this.textures = new Map();
    this.tile = program(gl, TILE_V, TILE_F); this.sheet = gl.createVertexArray(); gl.bindVertexArray(this.sheet); this.sheetData = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.sheetData);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); this.turn = 0;

    this.quad = gl.createVertexArray(); gl.bindVertexArray(this.quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const data = new Float32Array((stars.length + planetSlots) * 8);
    stars.forEach((s, i) => data.set([...s.v, ...bvColor(s.bv), s.mag, (i * .618034) % 1], i * 8));
    this.points = gl.createVertexArray(); gl.bindVertexArray(this.points);
    this.buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    for (const [loc, n, off] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]]) {
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 32, off);
    }
    gl.bindVertexArray(null);

    this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    // Fetched rather than loaded as an <img>, which a sandboxed frame would treat as cross-origin.
    fetch(textureUrl).then(r => r.ok ? r.blob() : Promise.reject(new Error(`Milky Way image: ${r.status}`))).then(createImageBitmap).then(img => {
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.onchange?.();
    }).catch(e => console.error(e)); // the sky still works without it
  }

  setPlanets(planets) { this.planets = planets; this.placed = null; }

  /** Uploads a photograph the first time it's drawn, and keeps the last dozen. */
  texture(p) {
    const { gl, textures } = this; let t = textures.get(p);
    if (t) { textures.delete(p); textures.set(p, t); gl.bindTexture(gl.TEXTURE_2D, t); return; }
    t = gl.createTexture(); textures.set(p, t); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p.image); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
    if (textures.size > 12) { const [old, tex] = textures.entries().next().value; gl.deleteTexture(tex); textures.delete(old); }
  }

  /** s: { view, m (J2000 to local), ms, dpr, seconds, twinkle, sun, moon, sunAlt, moonLit, town, limit } */
  /** Gives the sky its photographs: a coarse set that ships with the page, and two sharper surveys when other sites can be reached. */
  survey(base, online) {
    const { gl } = this, done = t => { t.onchange = () => this.onchange?.(); return t; };
    const near = done(new Tiles(gl, { url: (o, p) => new URL(`${p}.webp`, base).href, min: 1, max: 1 }));
    this.dss = online ? done(new Tiles(gl, { url: hips('https://alasky.cds.unistra.fr/DSS/DSSColor'), max: 9, base: near })) : near;
    this.sharp = online ? done(new Tiles(gl, { url: hips('https://alasky.cds.unistra.fr/Pan-STARRS/DR1/color-z-zg-g'), max: 11 })) : null;
  }
  /** Lays tiles over the view, each bent to the sky's curve. */
  tiles(set, s, gain, cover) {
    const { gl } = this, { view } = s, turn = transpose(s.m), eye = apply(turn, view.f), reach = Math.max(...[[0, 0], [view.w, 0], [0, view.h], [view.w, view.h]].map(([x, y]) => angle(view.unproject(x, y), view.f))) * Math.PI / 180;
    const want = 560 / Math.min(s.dpr, 1.5), list = leaves((t, o) => Math.acos(clamp(dot(t.mid, eye), -1, 1)) > t.r + reach ? false : 1.02 / 2 ** o * view.k < want || null, set.max);
    gl.bindVertexArray(this.sheet); gl.bindBuffer(gl.ARRAY_BUFFER, this.sheetData); gl.activeTexture(gl.TEXTURE0); this.tile.use({ uTex: 0, uGain: gain, uCover: cover });
    for (const [o, p] of list) {
      const t = set.find(o, p, this.turn); if (!t) continue;
      const b = tileBox(o, p), n = o < 3 ? 12 : o < 6 ? 6 : 3, grid = [], v = [];
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
        const q = view.project(apply(s.m, facePoint(b.face, b.x + i / n * b.size, b.y + j / n * b.size)));
        grid.push(q && [q[0] / view.w * 2 - 1, 1 - q[1] / (view.h - s.foot) * 2, ...pictureAt(t, i / n, j / n)]);
      }
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j, c = [grid[a], grid[a + 1], grid[a + n + 1], grid[a + n + 2]]; if (c.every(Boolean)) v.push(...c[0], ...c[1], ...c[2], ...c[1], ...c[2], ...c[3]); }
      gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STREAM_DRAW); gl.drawArrays(gl.TRIANGLES, 0, v.length / 4);
    }
    gl.bindVertexArray(this.quad);
  }

  draw(s) {
    const { gl, canvas } = this, { view } = s;
    gl.viewport(0, 0, canvas.width, canvas.height);
    const rgb = table(SKY, s.sunAlt);
    const base = { uF: view.f, uR: view.r, uU: view.u, uK: view.k * s.dpr, uC: [view.cx * s.dpr, canvas.height - view.cy * s.dpr],
      uRes: [canvas.width, canvas.height], uTime: s.seconds, uHor: rgb.slice(3) };

    gl.disable(gl.BLEND); gl.bindVertexArray(this.quad);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    this.air.use({ ...base, uZen: rgb.slice(0, 3), uSun: s.sun, uMoon: s.moon, uSunAlt: s.sunAlt, uMoonLit: s.moonLit, uTown: s.town,
      uGal: mul(GALACTIC, transpose(s.m)), uMilky: clamp((s.limit0 - 4.3) / 2, 0, 1) * .42, uTex: 0 });
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    const night = clamp((s.limit0 - 2) / 2.5, 0, 1), axes = [view.f, view.r, view.u].map(v => apply(transpose(s.m), v));
    this.turn++;
    if (this.dss && s.survey?.wide * night > .01) {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR); this.tiles(this.dss, s, s.survey.wide * night, 0);
      if (this.sharp && s.survey.sharp > .01) { gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this.tiles(this.sharp, s, night, s.survey.sharp); }
    }
    for (const p of s.photos ?? []) {
      if (p.strength * night < .01) continue; this.texture(p.source);
      gl.blendFunc(gl.ONE, p.by ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE_MINUS_SRC_COLOR); const [uA, uB, uD] = axes.map(v => apply(p.frame, v));
      this.photo.use({ ...base, uA, uB, uD, uOver: p.by ? 1 : 0, uW: 2 * Math.tan(p.fov * Math.PI / 360), uGain: p.strength * night, uTex: 0 });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(this.points);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    if (this.placed !== s.ms) {
      this.placed = s.ms;
      this.planets.forEach((p, i) => {
        gl.bufferSubData(gl.ARRAY_BUFFER, (this.count + i) * 32, new Float32Array([...p.vec(s.ms), ...hex(p.color), p.light(s.ms).mag, -1]));
      });
    }
    this.star.use({ ...base, uM: s.m, uLim: s.limit, uDpr: s.dpr, uTwinkle: s.twinkle });
    gl.drawArrays(gl.POINTS, 0, this.count + this.planets.length);

    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(this.quad);
    if (s.clouds) {
      const lit = .085 + s.moonLit * .13 + s.town * .08; // lit by twilight, the Moon and the town below
      this.cloud.use({ ...base, uCover: s.clouds, uWind: [s.ms / 1e6 % 500, s.ms / 2.6e6 % 500], uGlow: rgb.slice(3).map((c, i) => c * .62 + lit * [1, .95, .9][i]) });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    this.ground.use(base);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

export function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(p, sh);
  }
  ['pos', 'tint', 'info'].forEach((n, i) => { if (vs !== QUAD) gl.bindAttribLocation(p, i, n); });
  if (vs === QUAD) gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const set = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const { name, type } = gl.getActiveUniform(p, i), loc = gl.getUniformLocation(p, name);
    set[name] = { [gl.FLOAT]: v => gl.uniform1f(loc, v), [gl.FLOAT_VEC2]: v => gl.uniform2fv(loc, v), [gl.FLOAT_VEC3]: v => gl.uniform3fv(loc, v),
      [gl.FLOAT_MAT3]: v => gl.uniformMatrix3fv(loc, true, v.flat()), [gl.SAMPLER_2D]: v => gl.uniform1i(loc, v) }[type];
  }
  return { use(values) { gl.useProgram(p); for (const n in set) { if (values[n] === undefined) throw new Error('Missing uniform ' + n); set[n](values[n]); } } };
}
