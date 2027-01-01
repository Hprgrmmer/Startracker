"""Step 2 of the Milky Way texture: blur the outlines, reproject to galactic
coordinates and add cloud and dust detail.
Usage: python3 tools/milkyway-texture.py <raster.png> <out.webp>"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

W, H, BMAX = 2048, 512, 45.0
src = np.asarray(Image.open(sys.argv[1]).convert("L"), float) / 255
src = .65 * gaussian_filter(src, 9, mode=("nearest", "wrap")) + .35 * gaussian_filter(src, 42, mode=("nearest", "wrap"))

# Rows are the galactic axes in J2000 equatorial coordinates.
G = np.array([[-0.0548755604, -0.8734370902, -0.4838350155],
              [0.4941094279, -0.4448296300, 0.7469822445],
              [-0.8676661490, -0.1980763734, 0.4559837762]])
l = (np.arange(W) + .5) / W * 2 * np.pi - np.pi          # centre of image = galactic centre
b = np.radians(BMAX - (np.arange(H) + .5) / H * 2 * BMAX)
L, B = np.meshgrid(l, b)
v = np.stack([np.cos(B) * np.cos(L), np.cos(B) * np.sin(L), np.sin(B)], -1)
e = v @ G
ra = np.arctan2(e[..., 1], e[..., 0]); dec = np.arcsin(np.clip(e[..., 2], -1, 1))
x = (ra / (2 * np.pi) + .5) * 4096 - .5; y = (.5 - dec / np.pi) * 2048 - .5
img = map_coordinates(src, [y, x], order=1, mode="grid-wrap")

rng = np.random.default_rng(7)
def cloud(octaves, stretch=1.6):
    t = np.zeros((H, W)); amp = 1
    for s in octaves:
        n = gaussian_filter(rng.standard_normal((H, W)), (s / stretch, s), mode=("nearest", "wrap"))
        t += amp * n / n.std(); amp *= .62
    return t / t.std()

lat = np.degrees(B); lon = np.degrees(L)
glow = img * (1 + .22 * cloud([40, 20, 10, 5, 2.5]))
bulge = .45 * np.exp(-(lon / 24) ** 2 - ((lat + 2) / 9) ** 2)
glow += bulge * (1 + .15 * cloud([24, 12, 6]))
# Ragged dust lanes along the plane, strongest toward the centre (the Great Rift).
d = cloud([34, 17, 8, 4, 2], 2.2)
lane = np.exp(-((lat - 1.2 * np.sin(np.radians(lon * 2)) + 1.4 * d) / 2.6) ** 2)
depth = .28 + .42 * np.exp(-(lon / 70) ** 2)
glow *= 1 - depth * lane * np.clip(.65 + .5 * d, 0, 1)
glow *= np.clip((BMAX - np.abs(lat)) / 8, 0, 1)
glow = np.clip(glow, 0, None); glow = np.clip(glow / np.percentile(glow, 99.7), 0, 1)
Image.fromarray((glow * 255).astype("uint8")).convert("RGB").save(sys.argv[2], quality=82, method=6)
