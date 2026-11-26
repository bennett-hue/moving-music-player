#!/usr/bin/env python3
"""Color the Atlas base map, and cut the land shape that the small maps draw.

Source (edit the colors below, never the outputs):
    basemap/world.gif       the world as it was first drawn: white land on a black sea,
                            blue lakes, and a thin white line around the edge of the world

Outputs:
    atlas-map.html          the map picture inside the page, and the color behind it
    tv/land.png             the land shape for the small maps on the Scroll page:
                            black where there is land, clear where there is sea

Both maps use the same coastline and the same three colors. The colors below match
--paper2 and LOOK_PANEL in tv/template.html. If you change one here, change it there.

Usage:
    python3 scripts/build_basemap.py     # write both outputs
    python3 scripts/build_tv.py          # then rebuild the Scroll page, which holds tv/land.png

Needs Pillow.
"""
import base64
import io
import os
import re
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_tv as tv  # noqa: E402  (shares the projection)

SOURCE = os.path.join(tv.ROOT, 'basemap', 'world.gif')
ATLAS_MAP = os.path.join(tv.ROOT, 'atlas-map.html')
LAND_PNG = tv.LAND_PNG

PAPER = '#ebe2d1'  # around the world
SEA = '#e4d9c4'    # the sea, and the lakes
LAND = '#c2b59c'   # the land

MAP_LEVELS = 32    # steps of color on the coast of the map picture
EDGE_LEVELS = 5    # steps of color on the edge of the world: 2 x 2 samples per px
LAND_WIDTH = 2685  # tv/land.png, in px: three quarters of the base map
LAND_LEVELS = 4    # steps of see-through on the coast of tv/land.png

IMAGE_RE = re.compile(r'(L\.imageOverlay\(")data:image/(?:gif|png);base64,[A-Za-z0-9+/=]+(")')
BACKGROUND_RE = re.compile(r'(#worksong-map \{ height: 560px; width: 100%; background: )#[0-9a-fA-F]{3,6}(; \})')


def rgb(color):
    return tuple(int(color[i:i + 2], 16) for i in (1, 3, 5))


def land_coverage(P, project):
    """How much of each px is land, 0 to 255, and how much of each px is inside the world."""
    im = Image.open(SOURCE)
    if im.mode != 'P':
        raise SystemExit('%s: expected a palette image' % SOURCE)
    W, H = im.size
    if (W, H) != (int(P['IMGW']), int(P['IMGH'])):
        raise SystemExit('base map is %dx%d, expected %dx%d' % (W, H, P['IMGW'], P['IMGH']))

    # Each palette color is a mix of white land, black sea, and lake blue (127, 127, 255).
    # Read the share of land out of the mix. A lake counts as sea.
    palette = (im.getpalette() + [0] * 768)[:768]
    grey = []
    for i in range(256):
        r, g, b = palette[3 * i:3 * i + 3]
        lake = max(0, b - r) / 128.0
        share = min(1.0, max(0.0, (r - 127 * lake) / 255.0))
        grey += [int(round(255 * share))] * 3
    im.putpalette(grey)
    cover = im.convert('L')

    for lat, lon, want in ((44.4, -69.0, True), (0.0, -30.0, False), (-25.0, 134.0, True), (47.7, -87.5, False)):
        px, py = project(lat, lon)
        if (cover.getpixel((int(px), int(py))) > 128) != want:
            raise SystemExit('base map check failed at %s,%s: expected %s' % (lat, lon, 'land' if want else 'water'))

    # Inside the world: fill the outline at twice the size, then halve it, for a soft edge.
    big = Image.new('L', (2 * W, 2 * H), 0)
    edge = tv.outline(P, project, step=0.25)
    ImageDraw.Draw(big).polygon([(2 * x - 0.5, 2 * y - 0.5) for x, y in edge], fill=255)
    inside = big.resize((W, H), Image.BOX)

    # The white line around the edge of the world is not land. It is under 2 px wide, so
    # within 4 px of the edge drop anything too thin to hold a 5 px square.
    hard = inside.point(lambda v: 255 if v >= 128 else 0)
    near_edge = ImageChops.difference(hard.filter(ImageFilter.MaxFilter(9)), hard.filter(ImageFilter.MinFilter(9)))
    no_thin = cover.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))
    cover = Image.composite(no_thin, cover, near_edge)
    return cover, inside


def color_map(cover, inside):
    """The picture for the full map: land and sea inside the world, paper around it.

    A palette picture, which is smaller than a full-color one. Each px gets a number:
    how much land it holds, in MAP_LEVELS steps, and how far inside the world it is,
    in EDGE_LEVELS steps. The palette holds the color for each pair.
    """
    paper, sea, land = rgb(PAPER), rgb(SEA), rgb(LAND)
    top, rim = MAP_LEVELS - 1, EDGE_LEVELS - 1
    land_step = cover.point([int(round(v * top / 255.0)) for v in range(256)])
    edge_step = inside.point([MAP_LEVELS * int(round(v * rim / 255.0)) for v in range(256)])
    flat = Image.frombytes('P', cover.size, ImageChops.add(land_step, edge_step).tobytes())
    palette = []
    for k in range(EDGE_LEVELS):
        for j in range(MAP_LEVELS):
            world = [s + (l - s) * j / top for s, l in zip(sea, land)]
            palette += [int(round(p + (w - p) * k / rim)) for p, w in zip(paper, world)]
    flat.putpalette(palette)
    return flat


def land_shape(cover, inside):
    """tv/land.png: black land with a see-through sea. A page tints it to any color."""
    W, H = cover.size
    h = int(round(H * LAND_WIDTH / W))
    small = ImageChops.multiply(cover, inside).resize((LAND_WIDTH, h), Image.BOX)
    top = LAND_LEVELS - 1
    steps = small.point([int(round(v * top / 255.0)) for v in range(256)])
    shape = Image.frombytes('P', small.size, steps.tobytes())
    shape.putpalette([0, 0, 0] * LAND_LEVELS)
    return shape, bytes(int(round(255 * i / top)) for i in range(LAND_LEVELS))


def png_bytes(im, **options):
    buf = io.BytesIO()
    im.save(buf, 'PNG', optimize=True, **options)
    return buf.getvalue()


def main():
    src = open(ATLAS_MAP, encoding='utf-8').read()
    P = tv.projection_constants(src)
    cover, inside = land_coverage(P, tv.make_project(P))

    picture = png_bytes(color_map(cover, inside))
    uri = 'data:image/png;base64,' + base64.b64encode(picture).decode()
    out, n = IMAGE_RE.subn(lambda m: m.group(1) + uri + m.group(2), src)
    if n != 1:
        raise SystemExit('atlas-map.html: expected one base map picture, found %d' % n)
    out, n = BACKGROUND_RE.subn(lambda m: m.group(1) + PAPER + m.group(2), out)
    if n != 1:
        raise SystemExit('atlas-map.html: the #worksong-map background rule was not found')
    with open(ATLAS_MAP, 'w', encoding='utf-8', newline='\n') as f:
        f.write(out)

    shape, clear = land_shape(cover, inside)
    land = png_bytes(shape, transparency=clear)
    with open(LAND_PNG, 'wb') as f:
        f.write(land)

    print('atlas-map.html  map picture %d KB, page %d KB' % (len(picture) // 1024, len(out.encode('utf-8')) // 1024))
    print('tv/land.png     %dx%d, %d KB' % (shape.size[0], shape.size[1], len(land) // 1024))
    print('Next: python3 scripts/build_tv.py')


if __name__ == '__main__':
    main()
