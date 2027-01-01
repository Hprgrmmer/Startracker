"""Builds worlds/ and data/universe/: planet maps, elevation, feature names, and 3D positions of stars, planets beyond the Solar System and galaxies.

    pip install numpy pillow requests && python3 tools/build-universe.py [step ...]

Steps: sky maps moon-relief mars-relief names stars galaxies quasars. All by default. Sources are credited in README.md.
"""
import csv, html, io, json, math, pathlib, re, struct, sys, urllib.parse, zipfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np, requests
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
WORLDS, DATA = ROOT / 'worlds', ROOT / 'data' / 'universe'
WORLDS.mkdir(exist_ok=True); DATA.mkdir(parents=True, exist_ok=True)
web = requests.Session(); web.mount('https://', requests.adapters.HTTPAdapter(pool_maxsize=32))

def get(url, tries=4, **kw):
    for k in range(tries):
        try:
            r = web.get(url, timeout=60, **kw)
            if r.ok: return r.content
        except requests.RequestException: pass
    raise SystemExit(f'Could not fetch {url}')

def whole(hips, width, fmt='jpg'):
    """A whole-globe map, longitude 0 in the middle, east to the right."""
    q = urllib.parse.urlencode(dict(hips=hips, projection='CAR', coordsys='icrs', ra=0, dec=0, fov=360, width=width, height=width // 2, format=fmt))
    return get('https://alasky.cds.unistra.fr/hips-image-services/hips2fits?' + q)

def maps():
    for name, hips, w in [('moon', 'CDS/P/Moon/LROC-WAC-100m', 4096), ('mars', 'CDS/P/Mars/Tianwen1-MoRIC', 4096), ('earth', 'CDS/P/Earth/BlueMarble', 2048), ('pluto', 'CDS/P/Pluto/NewHorizons-Jul2017-300m', 1024), ('io', 'CDS/P/Io/Galileo-SSI-1km', 1024),
                          ('europa', 'CDS/P/Europa/Voyager-GalileoSSI-500m', 1024), ('ganymede', 'CDS/P/Ganymede/VoyagerGalileo-SSI-1km', 1024), ('callisto', 'CDS/P/Callisto/Voyager-Galileo-simp-1km', 1024)]:
        img = Image.open(io.BytesIO(whole(hips, w))).convert('RGB'); a = np.asarray(img).astype('f4')
        if name == 'pluto':  # New Horizons never saw the far south: fill it with the rim's average, a touch darker
            gone = a.min(2) > 250; a[gone] = np.median(a[~gone], 0) * .8
        if name == 'moon': a = np.maximum((a / 255 - .167) * 1.609, a / 255 * .32).clip(0, 1) * 255  # the contrast the tiles get in js/universe.js
        Image.fromarray(a.astype('u1')).save(WORLDS / f'{name}.webp', quality=74 if w > 2048 else 82, method=6)
    Image.open(io.BytesIO(whole('CDS/P/PLANCK/R3/CMB', 2048))).convert('L').save(WORLDS / 'cmb.webp', quality=70, method=6)

def relief(name, metres):
    """Elevation as a lossless picture: red is the high byte, green the low one, blue unused. The range goes in relief.json."""
    lo, hi = float(metres.min()), float(metres.max()); v = np.round((metres - lo) / (hi - lo) * 65535).astype('u2')
    Image.fromarray(np.dstack([v >> 8, v & 255, np.zeros_like(v)]).astype('u1')).save(WORLDS / f'{name}-relief.webp', lossless=True, method=6)
    f = WORLDS / 'relief.json'; d = json.loads(f.read_text()) if f.exists() else {}
    d[name] = [round(lo), round(hi)]; f.write_text(json.dumps(d))

def halve(m): return (m[::2, ::2] + m[1::2, ::2] + m[::2, 1::2] + m[1::2, 1::2]) / 4

def mars_relief():
    raw = whole('CDS/P/Mars/MOLA-MEX-blended', 2880, 'fits'); head = raw[:raw.index(b'END' + b' ' * 77) + 80].decode('ascii'); start = math.ceil(len(head) / 2880) * 2880
    bits = int(re.search(r'BITPIX\s*=\s*(-?\d+)', head)[1]); kind = {-32: '>f4', 16: '>i2', -64: '>f8', 32: '>i4'}[bits]
    m = np.frombuffer(raw, kind, 2880 * 1440, start).reshape(1440, 2880)[::-1].astype('f4')
    bad = ~np.isfinite(m) | (np.abs(m) > 30000); m = np.where(bad, np.median(m[~bad]), m); relief('mars', halve(m))

def moon_relief():
    """One row in 32 of NASA's 8 GB laser altimeter map, which is all this size needs."""
    url = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Lunar_LRO_LOLA_Global_LDEM_118m_Mar2014.tif'
    part = lambda o, n: get(url, headers={'Range': f'bytes={o}-{o + n - 1}'})
    at = struct.unpack('<Q', part(0, 16)[8:])[0]; b = part(at, 4096); tags = {}
    for i in range(struct.unpack('<Q', b[:8])[0]):
        e = b[8 + 20 * i:28 + 20 * i]; tags[struct.unpack('<H', e[:2])[0]] = struct.unpack('<QQ', e[4:])
    n, where = tags[273]; rows = np.frombuffer(part(where, 8 * n), '<u8')
    def row(j): return np.frombuffer(part(int(rows[int((j + .5) * 32)]), 92160 * 2), '<i2').astype('f4').reshape(2880, 32).mean(1) * .5
    with ThreadPoolExecutor(24) as pool: relief('moon', halve(np.array(list(pool.map(row, range(1440))))))

def names():
    """Official names of surface features. The Moon's 7,000 lettered side craters are left out."""
    for n in ('moon', 'mars'):
        z = zipfile.ZipFile(io.BytesIO(get(f'https://asc-planetarynames-data.s3.us-west-2.amazonaws.com/{n.upper()}_nomenclature_center_pts.kmz')))
        kml = z.read(next(f for f in z.namelist() if f.endswith('.kml'))).decode('utf8'); out = []
        for p in kml.split('<Placemark')[1:]:
            g = dict(re.findall(r'<SimpleData name="(\w+)">(.*?)</SimpleData>', p, re.S)); lon = float(g['center_lon'])
            if g.get('type') == 'Satellite Feature' or not g.get('diameter'): continue
            out.append([html.unescape(re.search(r'<name>(.*?)</name>', p, re.S)[1]), round(float(g['center_lat']), 2), round(lon - 360 if lon > 180 else lon, 2), round(float(g['diameter']), 1), g['type'].split(',')[0], html.unescape(g.get('origin', ''))])
        out.sort(key=lambda r: -r[3]); (WORLDS / f'{n}-names.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))

def unit(ra, dec): a, d = math.radians(ra), math.radians(dec); return math.cos(d) * math.cos(a), math.cos(d) * math.sin(a), math.sin(d)
def sexagesimal(s): p = [float(x) for x in re.findall(r'[\d.]+', s)]; v = p[0] + (p[1] if len(p) > 1 else 0) / 60 + (p[2] if len(p) > 2 else 0) / 3600; return -v if s.strip().startswith('-') else v

def stars():
    """universe/stars.bin: x y z in light-years (float32), absolute magnitude and colour (float32 each). Plus the named ones, and stars known to have planets."""
    out, named = [], []
    for r in csv.DictReader(io.StringIO(get('https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv').decode('utf8'))):
        d, mag = float(r['dist']), float(r['mag'])
        if not 0 < d < 9e4 or (mag > 8 and d > 30): continue  # farther than that means no reliable parallax
        ly = d * 3.26156; v = [c * ly for c in unit(float(r['ra']) * 15, float(r['dec']))]
        if r['proper']: named.append([r['proper'], len(out), round(ly, 1), round(mag, 2), r['spect'][:6]])
        out.append([*v, float(r['absmag']), float(r['ci'] or .6)])
    np.array(out, '<f4').tofile(DATA / 'stars.bin'); hosts = {}
    text = get('https://raw.githubusercontent.com/OpenExoplanetCatalogue/oec_tables/master/comma_separated/open_exoplanet_catalogue.txt').decode('utf8')
    for r in csv.DictReader(io.StringIO('\n'.join(l for l in text.splitlines() if l and not l.startswith('#')))):
        if 'Confirmed' not in (r['list'] or '') or not (r['system_distance'] and r['system_rightascension']) or 'Solar System' in r['list']: continue
        star = re.sub(r'\s+[b-z]$', '', r['name']); h = hosts.setdefault(star, [star, *(round(c * float(r['system_distance']) * 3.26156, 2) for c in unit(sexagesimal(r['system_rightascension']) * 15, sexagesimal(r['system_declination']))), 0]); h[4] += 1
    (DATA / 'stars.json').write_text(json.dumps({'named': named, 'hosts': list(hosts.values())}, ensure_ascii=False, separators=(',', ':'))); print('stars', len(out), 'named', len(named), 'planet hosts', len(hosts))

def comoving(z, h0=67.7, om=.31):
    """Millions of light-years to a redshift, in the standard cosmology."""
    x = np.linspace(0, z, 200); return float(np.trapezoid(1 / np.sqrt(om * (1 + x) ** 3 + 1 - om), x)) * 299792.458 / h0 * 3.26156

def galaxies():
    """universe/galaxies.bin: x y z in millions of light-years, and size in thousands of light-years. Distances come from redshift.
    OpenNGC for the famous ones, then the 2MASS Redshift Survey, which covers nine tenths of the sky evenly."""
    out = []; text = get('https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv').decode('utf8')
    for r in csv.DictReader(io.StringIO(text), delimiter=';'):
        if r['Type'] not in ('G', 'GPair', 'GTrpl', 'GGroup') or not r['Redshift'] or not r['RA']: continue
        z = float(r['Redshift'])
        if not .0012 < z < .4: continue  # nearer, their own motion swamps the expansion
        d = comoving(z); out.append([*(c * d for c in unit(sexagesimal(r['RA']) * 15, sexagesimal(r['Dec']))), float(r['MajAx'] or 1) / 3438 * d * 1000])
    near = np.array(out)[:, :3]; near = near / np.linalg.norm(near, axis=1, keepdims=True); more = []
    for a, d, cz, size in catalogue('J/ApJS/199/26/table3', ['_RAJ2000', '_DEJ2000', 'cz', 'Riso'], 3):
        if not cz.strip() or not .0012 < float(cz) / 299792.458 < .4: continue
        far = comoving(float(cz) / 299792.458); more.append([*(c * far for c in unit(float(a), float(d))), 10 ** float(size or 1.3) / 3438 / 30 * far * 1000 if size.strip() else 60])
    more = np.array(more); at = more[:, :3] / np.linalg.norm(more[:, :3], axis=1, keepdims=True)
    known = np.concatenate([(part @ near.T).max(1) > math.cos(math.radians(.02)) for part in np.array_split(at, 40)])
    out = np.concatenate([np.array(out), more[~known]]); out.astype('<f4').tofile(DATA / 'galaxies.bin'); print('galaxies', len(out), 'new', int((~known).sum()), 'size', np.percentile(out[:, 3], [5, 50, 95]))

def sky():
    """worlds/sky: the whole sky in 48 pictures, sewn from the survey's coarsest tiles. It fills in before, or without, the sharp ones."""
    (WORLDS / 'sky').mkdir(exist_ok=True)
    def spread(k): return sum(((k >> 2 * b) & 1) << b for b in range(2)), sum(((k >> 2 * b + 1) & 1) << b for b in range(2))
    def one(p):
        big = Image.new('RGB', (1024, 1024))
        for k in range(16):
            x, y = spread(k); t = Image.open(io.BytesIO(get(f'https://alasky.cds.unistra.fr/DSS/DSSColor/Norder3/Dir0/Npix{p * 16 + k}.jpg')))
            big.paste(t.resize((256, 256), Image.LANCZOS), (y * 256, x * 256))
        big.save(WORLDS / 'sky' / f'{p}.webp', quality=90, method=4)
    with ThreadPoolExecutor(12) as pool: list(pool.map(one, range(48)))

def catalogue(table, columns, deepest):
    """Rows of a VizieR table from its tiles, coarse levels first. Stopping early gives an even sample of a large one."""
    out, root = {}, f'https://vizcat.cds.unistra.fr/hips/{table}'
    def tile(o, p):
        r = web.get(f'{root}/Norder{o}/Dir{p // 10000 * 10000}/Npix{p}.tsv', timeout=60)
        if r.status_code == 404: return None
        r.raise_for_status(); _, head, *rows = r.text.rstrip('\n').split('\n'); head = head.split('\t'); at = [head.index(c) for c in columns]; k = head.index('recno')
        for row in rows: f = row.split('\t'); out[f[k]] = [f[a] for a in at]
        return p
    left = range(48)
    for o in range(1, deepest + 1):
        with ThreadPoolExecutor(6) as pool: more = [p for p in pool.map(lambda p: tile(o, p), left) if p is not None]
        left = [p * 4 + k for p in more for k in range(4)]
    return list(out.values())

def quasars():
    """A sample of quasars from the Sloan survey, the farthest things mapped in large numbers."""
    rows = [(float(a), float(d), float(z)) for a, d, z in sorted(catalogue('VII/289/dr16q', ['_RAJ2000', '_DEJ2000', 'z'], 3))[::4] if z.strip() and .1 < float(z) < 7]
    far = np.array([comoving(r[2]) for r in rows]); np.array([[*(np.array(unit(a, d)) * f), z] for (a, d, z), f in zip(rows, far)], '<f4').tofile(DATA / 'quasars.bin'); print(len(rows), 'quasars', far.min(), np.median(far), far.max())

steps = {'sky': sky, 'maps': maps, 'moon-relief': moon_relief, 'mars-relief': mars_relief, 'names': names, 'stars': stars, 'galaxies': galaxies, 'quasars': quasars}
for s in sys.argv[1:] or steps: steps[s](); print('done', s, flush=True)
