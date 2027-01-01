"""Downloads Hubble and Webb close-ups from the CDS service into photos/. Needs Pillow. Run after fetch-photos.mjs."""
import io, json, subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from PIL import Image, ImageChops, ImageFilter

OUT = Path(__file__).resolve().parent.parent / 'photos'
H, J = 'Hubble', 'Webb'
# Object, telescope, centre (J2000 degrees), width in degrees.
WANT = [('M42', H, 83.82, -5.40, .56), ('M16', J, 274.70, -13.84, .13), ('M51', H, 202.475, 47.22, .2), ('M57', J, 283.396, 33.029, .045), ('M1', H, 83.633, 22.0145, .12),
        ('M104', H, 189.9976, -11.623, .17), ('M101', H, 210.80, 54.35, .34), ('M82', H, 148.97, 69.68, .16), ('M81', H, 148.89, 69.065, .4), ('M83', H, 204.254, -29.866, .25),
        ('M64', H, 194.182, 21.683, .07), ('M13', H, 250.423, 36.461, .065), ('M22', H, 279.1, -23.905, .07), ('NGC 104', H, 6.02, -72.08, .07), ('M8', H, 270.92, -24.38, .12), ('M74', J, 24.174, 15.783, .11),
        ('NGC 3372', H, 161.2, -59.7, .55), ('NGC 3324', J, 159.2, -58.62, .15), ('IC 434', H, 85.245, -2.458, .13), ('NGC 2070', H, 84.68, -69.1, .3), ('NGC 7293', H, 337.41, -20.837, .45),
        ('NGC 6543', H, 269.639, 66.633, .12), ('NGC 3132', J, 151.757, -40.436, .045), ('HCG 92', J, 339.0, 33.96, .12), ('Cartwheel', J, 9.42, -33.716, .05), ('NGC 346', J, 14.77, -72.17, .1),
        ('NGC 4038', H, 180.47, -18.88, .09), ('NGC 1300', H, 49.92, -19.41, .1)]

def get(want):
    id, scope, ra, dec, fov = want
    query = urlencode(dict(hips='CDS/P/' + ('HST' if scope == H else 'JWST') + '/EPO', ra=ra, dec=dec, fov=fov, width=1500, height=1500, projection='TAN', coordsys='icrs', format='png'))
    data = subprocess.run(['curl', '-sf', '-m', '60', 'https://alasky.cds.unistra.fr/hips-image-services/hips2fits?' + query], capture_output=True, check=True).stdout
    im = Image.open(io.BytesIO(data)).convert('RGBA')
    # Soften the mosaic's hard edges so it melts into the wider photograph. The border counts as an edge too.
    a = ImageChops.multiply(im.getchannel('A'), border(im.size))
    small = a.resize((375, 375)).filter(ImageFilter.MinFilter(13)).filter(ImageFilter.GaussianBlur(5)).resize(im.size)
    im.putalpha(ImageChops.multiply(a, small))
    name = id.replace(' ', '').lower() + '-close.webp'
    im.save(OUT / name, quality=82, method=5)
    return dict(id=id, file=name, ra=ra, dec=dec, fov=fov, by=scope)

def border(size):
    b = Image.new('L', size, 0); b.paste(255, (4, 4, size[0] - 4, size[1] - 4)); return b

with ThreadPoolExecutor(6) as pool: rows = list(pool.map(get, WANT))
(OUT / 'closeups.json').write_text('[\n' + ',\n'.join(json.dumps(r) for r in rows) + '\n]\n')
print(len(rows), 'close-ups,', sum((OUT / r['file']).stat().st_size for r in rows) // 1024, 'KB')
