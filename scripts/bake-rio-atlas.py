# Foliage atlas of Rio's showpiece trees (heroRio.ts): a single palm leaflet (the palms are built leaflet by leaflet)
# and a whorl of tropical-almond leaves. Bark, grass and flower tiles are copied from the Mediterranean atlas.
#   uv run --with numpy --with pillow --with scipy scripts/bake-rio-atlas.py
import math, random
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

N = 1024
SS = 3
W = N * SS
random.seed(11)


def tile():
    im = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def shade(c, k):
    return tuple(int(max(0, min(255, v * k))) for v in c) + (255,)


def leaflet():
    """One leaflet along x, filling the tile: folded along the midrib (one half lit, one shaded), fine parallel veins."""
    im, d = tile()
    S = W
    us = [i / 48 for i in range(49)]
    def half(u):
        return S * 0.47 * min(1.0, 0.35 + u * 5) * (1 - max(0.0, (u - 0.45) / 0.55) ** 1.7)
    base = (196, 200, 150)
    up = [(u * S, S / 2 - half(u)) for u in us]
    dn = [(u * S, S / 2 + half(u)) for u in us]
    d.polygon(up + [(S, S / 2), (0, S / 2)], fill=shade(base, 1.06))
    d.polygon(dn + [(S, S / 2), (0, S / 2)], fill=shade(base, 0.82))
    for side in (-1, 1):
        for j in range(1, 7):
            v = j / 7
            k = (1.06 if side < 0 else 0.82) * random.choice((0.86, 1.12))
            d.line([(u * S, S / 2 + side * half(u) * v) for u in us], fill=shade(base, k), width=SS * 5)
    d.line([(0, S / 2), (S * 0.98, S / 2)], fill=shade((214, 206, 140), 1.05), width=SS * 22)
    return im


def whorl():
    """Tropical almond: big leathery leaves, widest near the tip, set round the end of a twig, seen from above."""
    im, d = tile()
    S = W

    def leaf(cx, cy, a, l, k, warm):
        w = l * random.uniform(0.25, 0.3)
        ca, sa = math.cos(a), math.sin(a)

        def P(u, v):
            return (cx + ca * u * l - sa * v * w, cy + sa * u * l + ca * v * w)
        us = [i / 20 for i in range(21)]
        # obovate: narrow at the stalk, broad beyond the middle, short tip
        prof = [(u, math.sin(math.pi * u ** 1.55) ** 0.75) for u in us]
        base = (182 + warm * 30, 190 + warm * 4, 140 - warm * 24)
        d.polygon([P(u, v) for u, v in prof] + [P(1, 0), P(0, 0)], fill=shade(base, k * 1.08))
        d.polygon([P(u, -v) for u, v in prof] + [P(1, 0), P(0, 0)], fill=shade(base, k * 0.86))
        for i in range(3, 17, 2):
            u = i / 20
            v = math.sin(math.pi * min(1, u + 0.1) ** 1.55) ** 0.75
            for s in (-1, 1):
                d.line([P(u, 0), P(min(1, u + 0.12), s * v * 0.86)], fill=shade(base, k * 0.78), width=SS * 2)
        d.line([P(0, 0), P(0.97, 0)], fill=shade(base, k * 1.25), width=SS * 4)

    centres = [(0.5, 0.5, 9, 0.47), (0.27, 0.3, 6, 0.26), (0.72, 0.73, 6, 0.26), (0.74, 0.26, 6, 0.24), (0.26, 0.74, 6, 0.24)]
    d.line([(0, S / 2), (S * 0.5, S / 2)], fill=shade((112, 92, 72), 1), width=SS * 14)
    order = centres[1:] + centres[:1]
    for i, (x, y, n, l) in enumerate(order):
        light = 0.68 + 0.08 * i
        d.line([(S / 2, S / 2), (x * S, y * S)], fill=shade((112, 92, 72), 1), width=SS * 7)
        a0 = random.uniform(0, 6.28)
        for j in range(n):
            a = a0 + j / n * 6.2832 + random.uniform(-0.25, 0.25)
            leaf(x * S, y * S, a, l * S * random.uniform(0.8, 1.02), light * random.uniform(0.86, 1.14), random.uniform(-0.4, 1) * random.random())
    return im


def finish(im):
    """Down to tile size with the colour bled into the transparent texels, so mips keep no dark fringe."""
    big = np.asarray(im).astype(np.float32)
    al = big[..., 3:4] / 255
    prem = (big[..., :3] * al).reshape(N, SS, N, SS, 3).mean((1, 3))
    cov = al.reshape(N, SS, N, SS, 1).mean((1, 3))
    rgb = prem / np.maximum(cov, 1e-3)
    solid = cov[..., 0] > 0.15
    idx = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    rgb = rgb[idx[0], idx[1]]
    print('coverage', round(float(cov.mean()), 3))
    return np.dstack([rgb, cov[..., 0] * 255]).clip(0, 255).astype(np.uint8)


src = np.asarray(Image.open('public/textures/foliage-med.png').convert('RGBA')).copy()
assert src.shape[0] == 2048
src[:N, :N] = finish(leaflet())
src[:N, N:] = finish(whorl())
Image.fromarray(src).save('public/textures/foliage-rio.png', optimize=True)
