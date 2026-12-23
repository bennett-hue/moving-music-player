"""Draws the textures on the front page's songbooks and albums (Dec 22, 2026). Run from the repo root:
    python3 scripts/cover_textures/make.py
Each is black and white with see-through parts, so one file works on every color.
    tex-cloth.webp  book cloth, a tile: 160px on the page
    tex-card.webp   the tooth of printed card, a tile: 160px on the page
    tex-wear.webp   rubbed edges and corners, stretched over a whole cover
    tex-ring.webp   the ring a record rubs into its sleeve, stretched over a whole sleeve
Needs numpy and Pillow."""
import numpy as np
from PIL import Image
OUT = 'theme/assets/images/mm/'
R = np.random.default_rng(22)

def smooth(shape, cells, wrap=True):
    """Soft noise, about 0 with a spread of 1. cells: (down, across). Wraps round, so a tile has no seams."""
    f = np.fft.fft2(R.standard_normal(shape))
    y, x = np.fft.fftfreq(shape[0])[:, None] * shape[0], np.fft.fftfreq(shape[1])[None] * shape[1]
    n = np.real(np.fft.ifft2(f * np.exp(-((y / cells[0]) ** 2 + (x / cells[1]) ** 2))))
    return (n - n.mean()) / n.std()

def save(name, light, dark, levels=20):
    """light and dark: how much white and black, 0 to 1."""
    a = np.clip(np.maximum(light, dark), 0, 1)
    a = np.round(a * 255 / (256 / (levels * 3))) * (256 / (levels * 3))
    g = np.where(light >= dark, 255, 0) * (a > 0)
    im = np.stack([g, g, g, np.clip(a, 0, 255)], -1).astype(np.uint8)
    Image.fromarray(im, 'RGBA').save(OUT + name, lossless=True, quality=100, method=6)

# Cloth: a plain weave, over one and under one. Cotton: fine, even threads.
n, pitch = 320, 4   # a thread is 2px wide on the page (Bennett: "finer cotton cloth")
y, x = np.mgrid[0:n, 0:n].astype(float)
wx, wy = x + 0.4 * smooth((n, n), (6, 24)), y + 0.4 * smooth((n, n), (24, 6))
u, v = wx / pitch, wy / pitch
over = np.cos(np.pi * u) * np.cos(np.pi * v)               # which thread is on top
warp = np.abs(np.sin(np.pi * u)); weft = np.abs(np.sin(np.pi * v))   # a thread is round: high in its middle
h = np.where(np.sin(np.pi * (np.floor(u) + np.floor(v))) ** 2 + ((np.floor(u) + np.floor(v)) % 2) > .5, warp * (.55 + .45 * weft), weft * (.55 + .45 * warp))
k = n // pitch
Q = np.random.default_rng(5); R.standard_normal(80)          # the 80 keep the three pictures below as they were when the threads were wider
tw = np.repeat(Q.standard_normal(k), pitch)[None, :]; tf = np.repeat(Q.standard_normal(k), pitch)[:, None]
fib = smooth((n, n), (90, 14)) * .5 + smooth((n, n), (14, 90)) * .5
s = (h - h.mean()) / h.std()
light = np.roll(s, 1, (0, 1)) - s                           # lit from the top left
val = .056 * s - .024 * light + .004 * (tw + tf) + .014 * fib
save('tex-cloth.webp', np.clip(val, 0, .5), np.clip(-val * 1.15, 0, .5))

# Card: fine fibers and a little speckle.
val = .022 * smooth((n, n), (70, 70)) + .011 * smooth((n, n), (12, 60)) + .011 * smooth((n, n), (60, 12))
save('tex-card.webp', np.clip(val, 0, .3), np.clip(-val * .7, 0, .3))

# Wear: the color rubbed off the edges, most at the corners, in broken patches.
n = 640
y, x = (np.mgrid[0:n, 0:n] + .5) / n
edge = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y))
corner = np.min([np.hypot(x - a, y - b) for a in (0, 1) for b in (0, 1)], 0)
rough = .6 * smooth((n, n), (9, 9)) + .5 * smooth((n, n), (40, 40)) + .45 * smooth((n, n), (130, 130))
near = np.exp(-edge / .007) * 1.5 + np.exp(-corner / .028) * 2.2
rub = 1 / (1 + np.exp(-(near * 2.4 + rough * 1.25 - 3.9) * 2.2))
rub *= np.clip(1 - edge / .06, 0, 1) ** .5
scuff = np.clip(smooth((n, n), (10, 3)) - 1.9, 0, 1) * np.clip(smooth((n, n), (150, 60)) - .4, 0, 1) * .3
save('tex-wear.webp', np.clip(rub * .42 + scuff, 0, .42), np.zeros((n, n)), 8)

# Ring: a record pressing through its sleeve for years.
r = np.hypot(x - .505, y - .5) + .002 * smooth((n, n), (6, 6))
band = np.exp(-((r - .455) / .009) ** 2) + .5 * np.exp(-((r - .437) / .016) ** 2)
patch = 1 / (1 + np.exp(-(smooth((n, n), (5, 5)) * 1.3 + smooth((n, n), (110, 110)) * .8 - .5) * 1.8))
save('tex-ring.webp', np.clip(band * patch * .22, 0, .4), np.zeros((n, n)), 8)
