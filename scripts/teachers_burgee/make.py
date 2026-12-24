"""Draws the Teachers' Kit burgee on the front page, theme/assets/images/mm/teachers-burgee.svg, from Bennett's papercut Beachhead.

    python3 scripts/teachers_burgee/make.py <scan of Beachhead, 2500 by 2608> [out.svg]

Bennett, Dec 23, 2026: "Let's make a seventh thing "teacher's kit" burgee", "could you modify the banner from the beachhead?", then
"remove the black between the banner and the pole". The scan is on his art page, http://www.duckbackfarm.com/art. It is not in this repo.

His: the pole, the lower knot, and the edge of the cloth along the pole. New: the upper knot (the lower one again, because his hides
against the cloth behind it), and the cloth past that edge, let out to the right for the words, with a burgee's two tails. The
letters are Bennett Cut, scripts/bennett_cut/, from words he cut in other papercuts; the K is pieced together from his I and V.
Needs numpy, opencv-python, Pillow and potracer. All places are in pixels of the scan, counted from (120, 90).
"""
import os
import cv2, numpy as np, potrace, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
if len(sys.argv) < 2: sys.exit(__doc__)
X0, Y0 = 120, 90
scan = cv2.imread(sys.argv[1], 0); assert scan is not None and scan.shape == (2608, 2500), 'not the 2500 by 2608 scan'; scan = scan[Y0:Y0 + 1330, X0:X0 + 1840]
P = 60                      # room around it
def smooth(ink, s=1.7): return cv2.GaussianBlur(ink.astype(np.float32), (0, 0), s) > .5
def poly(shape, pts, off=(P, P)):
    m = np.zeros(shape, np.uint8); cv2.fillPoly(m, [np.round((np.array(pts, float) + off) * 16).astype(np.int32)], 1, shift=4); return m > 0
def spline(pts, n=24):
    p = np.array(pts, float); q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); out = []
    for i in range(1, len(q) - 2):
        a, b, c, d = q[i - 1:i + 3]
        for t in np.linspace(0, 1, n, endpoint=False): out.append(.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3))
    return np.array(out + [q[-2]])
def path(mask, a=1.15, tol=.9, k=1.):
    d = []
    for c in potrace.Bitmap(~mask).trace(turdsize=60, turnpolicy=potrace.POTRACE_TURNPOLICY_MINORITY, alphamax=a, opticurve=True, opttolerance=tol):
        q = lambda p: f'{p.x * k:.0f} {p.y * k:.0f}'; d.append('M' + q(c.start_point))
        for g in c.segments: d.append(f'L{q(g.c)}L{q(g.end_point)}' if g.is_corner else f'C{q(g.c1)} {q(g.c2)} {q(g.end_point)}')
        d.append('z')
    return ''.join(d)
def svg(name, ink, k=.6, paper='#fbf8f2', black='#0f0d0b', air=None):
    """air: a mask inside an opening that the page shows through. Every other opening is white paper."""
    H, W = ink.shape; out = (ink * 255).astype(np.uint8); cv2.floodFill(out, np.zeros((H + 2, W + 2), np.uint8), (0, 0), 128); body = out != 128
    if air is not None: _, lab = cv2.connectedComponents((~ink & body).astype(np.uint8)); body &= ~np.isin(lab, np.unique(lab[air & (lab > 0)]))
    ys, xs = np.where(body); g = 4; x0, y0, x1, y1 = xs.min() - g, ys.min() - g, xs.max() + g + 1, ys.max() + g + 1; ink, body = ink[y0:y1, x0:x1], body[y0:y1, x0:x1]
    under = cv2.erode(body.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0; w, h = round((x1 - x0) * k), round((y1 - y0) * k)
    s = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}"><path fill="{paper}" d="{path(under, k=k)}"/><path fill="{black}" d="{path(ink, k=k)}"/></svg>\n'
    open(name, 'w').write(s); print(name, len(s), 'bytes', w, h, 'ratio', round(w / h, 3)); return (x0, y0)

def lifted():
    """His banner alone, cut free of the frame, the crew and the shore."""
    ink = np.zeros((1330 + 2 * P, 1840 + 2 * P), bool); ink[P:-P, P:-P] = cv2.GaussianBlur(scan, (0, 0), 1.1) < 112
    # Along the top his banner hangs from the frame. This line cuts it free there and leaves it an outline as thick as the rest.
    top = [(8, 95), (24, 76), (50, 57), (90, 43), (135, 37), (180, 33), (235, 36), (285, 46), (335, 61), (400, 75), (470, 80), (535, 77), (615, 63), (685, 45), (745, 28), (790, 20), (822, 25), (852, 42), (890, 56), (935, 64), (1000, 60), (1060, 50), (1110, 46), (1155, 52), (1178, 66), (1187, 88)]
    keep = [*spline(top, 8), (1200, 130), (1366, 130), (1376, 100), *spline([(1387, 72), (1397, 53), (1411, 45), (1425, 53), (1434, 76)], 6), (1440, 120), (1830, 120), (1830, 900), (1300, 960), (1172, 1132), (1036, 1094), (960, 800), (700, 560), (300, 260), (100, 140), (36, 103)]
    m = poly(ink.shape, keep); ink &= m
    # The foot of the staff, sawn off square
    ink |= poly(ink.shape, [(1056, 1080), (1172, 1112), (1167, 1131), (1051, 1099)]) & ~poly(ink.shape, [(960, 1000), (1063, 1050), (1049, 1101), (960, 1120)]) & m
    n, lab, st, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8)); ink = lab == (1 + st[1:, 4].argmax())
    return smooth(ink)

def stroke(pts, w, seed=0):
    """One cut of the knife along a line: thin at both ends, as his are. w is its widest."""
    c = spline(pts, 30); t = np.linspace(0, 1, len(c)); d = np.gradient(c, axis=0); n = np.stack([-d[:, 1], d[:, 0]], 1) / np.linalg.norm(d, axis=1)[:, None]; r = np.random.default_rng(seed)
    wob = np.interp(t, np.linspace(0, 1, 9), r.normal(1, .16, 9)); h = (w / 2 * np.sin(np.pi * np.clip(t, 0, 1)) ** .55 * wob)[:, None]; return np.vstack([c + n * h, (c - n * h)[::-1]])
def hand(pts, seed, amp=2.6):
    """A long cut along a line, a little unsteady."""
    c = spline(pts, 30); r = np.random.default_rng(seed); g = lambda: (lambda q: q / q.std() * amp)(cv2.GaussianBlur(r.normal(0, 1, (1, len(c) + 80)).astype(np.float32), (0, 0), 13)[0, 40:-40]); return c + np.stack([0 * c[:, 0], g()], 1)
TOP = [(1366, 306), (1450, 300), (1600, 266), (1800, 262), (2000, 302), (2200, 346), (2400, 352), (2580, 324), (2744, 292)]
LOW = [(1240, 852), (1330, 866), (1450, 866), (1600, 842), (1800, 826), (2000, 852), (2200, 880), (2400, 874), (2560, 842), (2716, 806)]
CUTS = [([(1440, 324), (1600, 293), (1790, 288), (1965, 322)], 12, 1), ([(2052, 344), (2200, 372), (2400, 380), (2560, 356), (2668, 328)], 11, 2),
        ([(1268, 838), (1430, 846), (1590, 820), (1742, 805)], 12, 5), ([(1830, 806), (2000, 830), (2200, 857), (2400, 850), (2545, 818), (2646, 788)], 11, 6)]
def opened(words=(("TEACHERS'", 1945, -98, 930), ('KIT', 1935, 116, 400)), font=os.path.join(ROOT, 'scripts', 'bennett_cut', 'BennettCut.ttf')):
    """The same staff, knots and seam, with the cloth let out to the right: room for the words, and a burgee's two tails."""
    from PIL import Image, ImageDraw, ImageFont
    A = lifted(); H, W = A.shape[0], 2900; wide = lambda q: np.pad(q, ((0, 0), (0, W - q.shape[1]))); a = wide(A); shape = a.shape
    full = (A * 255).astype(np.uint8); cv2.floodFill(full, np.zeros((H + 2, A.shape[1] + 2), np.uint8), (0, 0), 128); paper = wide(full == 0)
    n, lab, st, cen = cv2.connectedComponentsWithStats(paper.astype(np.uint8)); pole = np.zeros(shape, bool)
    for i in range(1, n):
        cx, cy = cen[i] - P
        if st[i, 4] > 700 and abs(cx - (1380 - (cy - 75) * .279)) < 44 and st[i, 2] < 260 and st[i, 3] > 90: pole |= lab == i    # the white of the staff, in three lengths
    fat = lambda q, d: cv2.dilate(q.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * d + 1,) * 2)) > 0
    sawn = poly(shape, [(900, 1010), (1059, 1053), (1046, 1101), (1240, 1155), (1300, 0), (1800, 0), (1800, 1400), (900, 1400)]) & ~poly(shape, [(1040, 1098), (1300, 1171), (1300, 1500), (900, 1500), (900, 1060)])
    top, low = hand(TOP, 3), hand(LOW, 4); cloth = poly(shape, np.vstack([top, [(2492, 584)], low[::-1]]))
    # His own from the staff to the seam: the band of cloth behind the staff, the lower knot and its ends
    strip = poly(shape, [(1290, 306), (1376, 300), (1430, 330), (1424, 520), (1372, 680), (1262, 862), (1140, 862), (1150, 770), (1206, 560)]); knot = poly(shape, [(1060, 725), (1262, 725), (1262, 862), (1140, 862), (1112, 846), (1060, 850)])
    ink = fat(pole, 17) | cloth | (a & (strip | knot))
    # The cloth is made fast at the two knots only; between them the page shows through (Bennett, Dec 23, 2026: "remove the black
    # between the banner and the pole"). Its edge there is the one he cut: the right side of the white seam in the papercut.
    gap = [(1371, 333), (1386, 331), (1400, 345), (1409, 382), (1410, 425), (1404, 470), (1397, 515), (1386, 562), (1370, 610), (1352, 655), (1333, 698), (1311, 742), (1288, 780), (1267, 807)], [(1267, 807), (1260, 786), (1261, 756), (1280, 686), (1298, 614), (1315, 542), (1333, 470), (1352, 398), (1363, 352), (1371, 333)]
    air = poly(shape, np.vstack([spline(q, 12) for q in gap])); marks = paper & knot & ~pole & (np.arange(W)[None] < P + 1244); cut = pole | marks | air
    # The upper knot. In the papercut its ends are white cuts on the cloth behind it; here nothing is behind it, so the lower knot's ends come up.
    band = poly(shape, [(1322, 258), (1392, 278), (1380, 332), (1290, 318)]) | poly(shape, [(1292, 250), (1332, 250), (1318, 332), (1272, 326)]); arc = paper & poly(shape, [(1300, 284), (1376, 284), (1376, 316), (1300, 316)]); ink |= band; cut = (cut & ~(band & ~pole)) | arc | air
    k = .9; y0, y1, x0, x1 = P + 728, P + 850, P + 1066, P + 1168; ends = poly(shape, [(1060, 725), (1146, 734), (1138, 790), (1118, 838), (1110, 852), (1060, 852)]); grab = lambda q: cv2.resize(((q & ends)[y0:y1, x0:x1] * 255).astype(np.uint8), None, fx=k, fy=k, interpolation=cv2.INTER_AREA) > 127
    e, w = grab(a & knot), grab(marks); oy, ox = P + 236, P + 1233; ink[oy:oy + e.shape[0], ox:ox + e.shape[1]] |= e; cut[oy:oy + w.shape[0], ox:ox + w.shape[1]] |= w
    for pts, wd, sd in CUTS: cut |= poly(shape, stroke(pts, wd, sd))
    # The words, cut out of the cloth, riding its wave
    flat = Image.new('L', (W, H), 0); d = ImageDraw.Draw(flat)
    for text, cx, cy, span in words:
        f = ImageFont.truetype(font, 300); b = d.textbbox((0, 0), text, font=f); f = ImageFont.truetype(font, round(300 * span / (b[2] - b[0]))); b = d.textbbox((0, 0), text, font=f); d.text((P + cx - (b[0] + b[2]) / 2, H / 2 + cy - (b[1] + b[3]) / 2), text, font=f, fill=255)
    X, Y = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32)); at = X[0] - P; sway = cv2.GaussianBlur(((np.interp(at, top[:, 0], top[:, 1]) + np.interp(at, low[:, 0], low[:, 1])) / 2)[None], (0, 0), 30)[0] + P
    T = cv2.remap(np.asarray(flat), X, (Y - sway[None] + H / 2).astype(np.float32), cv2.INTER_LINEAR) > 127; ink = ink & ~cut & ~T
    n, lab, st, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8)); return smooth(lab == (1 + st[1:, 4].argmax())), cv2.erode(air.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0

if __name__ == '__main__':
    ink, air = opened(); svg(sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'theme', 'assets', 'images', 'mm', 'teachers-burgee.svg'), ink, air=air)
