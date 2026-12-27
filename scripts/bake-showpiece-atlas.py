# Foliage atlas of the showpiece trees (heroTrees.ts): one spruce spray and one beech spray, drawn needle by needle
# and leaf by leaf, so a card is a twig of about a metre. The older atlas shows a whole mass of foliage per tile,
# which read as giant leaves on a branch. Bark, grass and flower tiles are copied from it.
#   uv run --with numpy --with pillow --with scipy scripts/bake-showpiece-atlas.py
import math, random
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

N = 1024
SS = 3
W = N * SS
random.seed(7)


def tile():
    im = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def shade(c, k):
    return tuple(int(max(0, min(255, v * k))) for v in c) + (255,)


def line(d, a, b, w, c):
    d.line([a, b], fill=c, width=max(1, int(round(w))))


def spruce():
    im, d = tile()
    S = W

    def needles(p0, p1, length, dens, light):
        """Needles along a twig: flat, pointing forwards, a little irregular."""
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        L = math.hypot(dx, dy)
        n = int(L / dens)
        ang = math.atan2(dy, dx)
        for i in range(n):
            t = i / max(n, 1)
            x, y = p0[0] + dx * t, p0[1] + dy * t
            taper = 1 if t < 0.85 else 1 - (t - 0.85) * 3
            for side in (-1, 1, random.choice((-1, 1))):
                a = ang + side * math.radians(random.uniform(28, 62))
                l = length * random.uniform(0.75, 1.15) * taper
                k = light * random.uniform(0.62, 1.2) * (0.82 + 0.3 * t)
                line(d, (x, y), (x + math.cos(a) * l, y + math.sin(a) * l), S * 0.0021, shade((132, 158, 112), k))
        # the bright tip bud
        for j in range(7):
            a = ang + math.radians(random.uniform(-28, 28))
            line(d, p1, (p1[0] + math.cos(a) * length * 0.8, p1[1] + math.sin(a) * length * 0.8), S * 0.0021, shade((150, 176, 118), light * 1.15))

    # main stem along x with a slight curve; side twigs forward at 45-60 degrees, longest a third of the way out
    def stem(t):
        return (S * (0.005 + 0.94 * t), S * (0.5 + 0.018 * math.sin(t * 5)))

    twigs = []
    k = 15
    for i in range(k):
        t = 0.02 + 0.93 * i / k
        env = (0.30 + 1.0 * min(1, t / 0.28)) if t < 0.28 else 1.3 * (1 - (t - 0.28) / 0.80)
        for side in (-1, 1):
            if random.random() < 0.06:
                continue
            l = S * 0.34 * env * random.uniform(0.75, 1.1)
            a = side * math.radians(random.uniform(46, 60) - 14 * t)
            twigs.append((t + random.uniform(-0.01, 0.01), l, a))
    random.shuffle(twigs)
    for light, sub in ((0.55, twigs[::4]), (0.9, twigs)):
        for t, l, a in sub:
            p = stem(max(0, t))
            q = (p[0] + math.cos(a) * l, p[1] + math.sin(a) * l)
            line(d, p, q, S * 0.0034, shade((104, 84, 62), light))
            # twiglets
            m = int(l / (S * 0.05))
            for j in range(1, m):
                u = j / m
                r = (p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u)
                for s2 in (-1, 1):
                    if random.random() < 0.25:
                        continue
                    l2 = l * 0.27 * (1 - u * 0.75) * random.uniform(0.7, 1.15)
                    a2 = a + s2 * math.radians(random.uniform(36, 52))
                    e = (r[0] + math.cos(a2) * l2, r[1] + math.sin(a2) * l2)
                    needles(r, e, S * 0.0135, S * 0.0031, light * random.uniform(0.8, 1.12))
            needles(p, q, S * 0.0145, S * 0.003, light * 1.05)
    pts = [stem(i / 30) for i in range(31)]
    d.line(pts, fill=shade((96, 76, 56), 1), width=int(S * 0.006))
    needles(stem(0.55), stem(1.0), S * 0.0145, S * 0.0028, 1.05)
    return im


def beech():
    im, d = tile()
    S = W
    leaves = []

    def leaf(x, y, a, l, k, warm):
        """Ovate leaf with a midrib, side veins and a lit and a shaded half."""
        w = l * random.uniform(0.27, 0.34)
        ca, sa = math.cos(a), math.sin(a)

        def P(u, v):
            return (x + ca * u * l - sa * v * w, y + sa * u * l + ca * v * w)
        prof = [(u, math.sin(math.pi * u ** 0.82) ** 0.8) for u in [i / 12 for i in range(13)]]
        base = (188 + warm * 26, 186 + warm * 2, 150 - warm * 26)
        up = [P(u, v) for u, v in prof]
        dn = [P(u, -v) for u, v in prof]
        d.polygon(up + [P(1, 0), P(0, 0)], fill=shade(base, k * 1.04))
        d.polygon(dn + [P(1, 0), P(0, 0)], fill=shade(base, k * 0.86))
        for i in range(2, 11):
            u = i / 12
            v = math.sin(math.pi * u ** 0.82) ** 0.8
            for s in (-1, 1):
                d.line([P(u - 0.06, 0), P(min(1, u + 0.07), s * v * 0.88)], fill=shade(base, k * 0.8), width=max(1, SS // 2))
        d.line([P(-0.12, 0), P(0.96, 0)], fill=shade(base, k * 1.22), width=SS)

    def twig(p, a, l, depth, w):
        n = max(3, int(l / (S * 0.05)))
        side = random.choice((-1, 1))
        x, y = p
        for i in range(n):
            t = i / n
            a += random.uniform(-0.12, 0.12) - side * 0.05
            nx, ny = x + math.cos(a) * l / n, y + math.sin(a) * l / n
            line(d, (x, y), (nx, ny), w * (1 - 0.6 * t), shade((104, 92, 76), 1))
            if depth > 0 and i > 0 and random.random() < 0.88:
                twig((nx, ny), a + side * random.uniform(0.6, 0.95), l * random.uniform(0.38, 0.55) * (1 - 0.35 * t), depth - 1, w * 0.6)
            if depth < 2:
                leaves.append((nx, ny, a + side * random.uniform(0.55, 1.05), S * random.uniform(0.062, 0.088)))
            side = -side
            x, y = nx, ny
        leaves.append((x, y, a, S * 0.08))

    twig((S * 0.01, S * 0.5), 0.0, S * 0.86, 2, S * 0.011)
    random.shuffle(leaves)
    for i, (x, y, a, l) in enumerate(leaves):
        if not (S * 0.0 < x < S * 0.93 and S * 0.07 < y < S * 0.93):
            continue
        layer = i / len(leaves)
        leaf(x, y, a, l, (0.62 + 0.42 * layer) * random.uniform(0.88, 1.1), random.uniform(-0.6, 1) * random.random())
    return im


def finish(im):
    """Down to tile size with the colour bled into the transparent texels, so mips keep no dark fringe."""
    a = np.asarray(im.resize((N, N), Image.LANCZOS)).astype(np.float32)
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


src = np.asarray(Image.open('public/textures/foliage.png').convert('RGBA')).copy()
assert src.shape[0] == 2048
src[:N, :N] = finish(spruce())
src[:N, N:] = finish(beech())
Image.fromarray(src).save('public/textures/foliage-hero.png', optimize=True)
