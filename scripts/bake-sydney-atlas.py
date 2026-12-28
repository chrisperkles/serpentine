# Foliage atlas of the Sydney showpiece trees (sydneyHero.ts): foliage-med.png with its needle-mass tile replaced by
# four single sprigs (two of gum leaves, one of Moreton Bay fig, one Norfolk pine branchlet) and its light bark tile
# by smooth mottled, scribbled gum bark. All drawn here, no photographs.
#   uv run --with numpy --with pillow --with scipy scripts/bake-sydney-atlas.py
import math, random
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

N = 512
SS = 3
S = N * SS
random.seed(7)
rng = np.random.default_rng(7)


def shade(c, k):
    return tuple(int(max(0, min(255, v * k))) for v in c) + (255,)


def clamp(p):
    return (min(S * 0.985, max(S * 0.015, p[0])), min(S * 0.985, max(S * 0.015, p[1])))


def leaf(d, p, a, length, width, col, rib, curve=0.0):
    """A leaf from its stalk at p towards angle a; `curve` bends it into a sickle."""
    side, mid = [], []
    for i in range(11):
        t = i / 10
        aa = a + curve * t
        x = p[0] + math.cos(aa) * length * t
        y = p[1] + math.sin(aa) * length * t
        mid.append(clamp((x, y)))
        w = width * math.sin(math.pi * min(1, t * 0.92 + 0.04)) ** 0.8
        side.append((-math.sin(aa) * w, math.cos(aa) * w))
    for sgn, k in ((1, 1.0), (-1, 0.8)):
        edge = [clamp((m[0] + sgn * s[0], m[1] + sgn * s[1])) for m, s in zip(mid, side)]
        d.polygon(mid + edge[::-1], fill=shade(col, k))
    d.line(mid[:-1], fill=shade(rib, 1.0), width=max(1, int(S * 0.004)))


def sprig(kind):
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    root = (S * 0.01, S * 0.5)
    fork = (S * 0.2, S * 0.5)
    n = 6 if kind == 'fig' else 5
    shoots = []
    for i in range(n):
        a = math.radians(-58 + 116 * i / (n - 1) + random.uniform(-9, 9))
        l = S * random.uniform(0.36, 0.55)
        base = (fork[0] + random.uniform(-0.03, 0.14) * S, fork[1])
        shoots.append((base, (base[0] + math.cos(a) * l, base[1] + math.sin(a) * l), a))
    for light, part in ((0.66, shoots[1::2]), (1.0, shoots)):
        for base, tip, a in part:
            d.line([root, base], fill=shade((140, 96, 72), light), width=int(S * 0.014))
            d.line([base, tip], fill=shade((150, 108, 84), light), width=int(S * 0.008))
            count = 9 if kind == 'fig' else 11
            for j in range(count):
                t = 0.2 + 0.8 * j / (count - 1)
                p = (base[0] + (tip[0] - base[0]) * t, base[1] + (tip[1] - base[1]) * t)
                side = 1 if j % 2 else -1
                k = light * random.uniform(0.82, 1.14)
                if kind == 'fig':
                    leaf(d, p, a + side * random.uniform(0.5, 1.1), S * random.uniform(0.15, 0.22), S * random.uniform(0.042, 0.056),
                         shade((158, 186, 112), k)[:3], shade((204, 214, 150), k)[:3])
                else:
                    # gum leaves hang: long narrow sickles, grey-green, some young ones yellowish
                    base_col = (176, 190, 150) if kind == 'gum' else (160, 184, 164)
                    if random.random() < 0.14:
                        base_col = (196, 172, 118)
                    leaf(d, p, a + side * random.uniform(0.2, 0.9), S * random.uniform(0.2, 0.34), S * random.uniform(0.017, 0.027),
                         shade(base_col, k)[:3], shade((214, 214, 180), k)[:3], side * random.uniform(0.2, 0.7))
    return im


def norfolk():
    """A flat spray of rope-like branchlets: overlapping short scale leaves along every shoot."""
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    def rope(a0, a1, w, light):
        steps = int(math.hypot(a1[0] - a0[0], a1[1] - a0[1]) / (S * 0.011)) + 1
        ang = math.atan2(a1[1] - a0[1], a1[0] - a0[0])
        for i in range(steps):
            t = i / steps
            p = (a0[0] + (a1[0] - a0[0]) * t, a0[1] + (a1[1] - a0[1]) * t)
            for side in (-1, 0, 1):
                a = ang + side * random.uniform(0.5, 1.0)
                l = w * (1.0 - 0.45 * t)
                e = clamp((p[0] + math.cos(a) * l, p[1] + math.sin(a) * l))
                d.line([clamp(p), e], fill=shade((158, 188, 140), light * random.uniform(0.72, 1.18)), width=int(S * 0.009))

    axis = (S * 0.02, S * 0.5), (S * 0.96, S * 0.5)
    for j in range(13):
        t = 0.04 + 0.86 * j / 13
        x = axis[0][0] + (axis[1][0] - axis[0][0]) * t
        for side in (-1, 1):
            a = side * random.uniform(0.75, 1.05)
            l = S * (0.47 - 0.27 * t) * random.uniform(0.85, 1.1)
            rope((x, S * 0.5), (x + math.cos(a) * l * 0.8, S * 0.5 + math.sin(a) * l), S * 0.028, 0.72 + 0.34 * ((j + side) % 2))
    rope(axis[0], axis[1], S * 0.038, 1.0)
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


def noise(sy, sx):
    """Wrapping value noise, unit variance, blotches of about sx by sy texels."""
    a = ndimage.gaussian_filter(rng.standard_normal((N, N)), (sy, sx), mode='wrap')
    return a / a.std()


def bark():
    rgb = np.empty((N, N, 3), np.float32)
    rgb[:] = (212, 208, 196)
    # shed bark leaves patches: blue-grey, then fresh salmon-tan, then old ochre, taller than wide
    for col, sy, sx, cut in (((150, 156, 156), 26, 12, 0.35), ((206, 164, 128), 40, 15, 0.9), ((168, 140, 104), 18, 9, 1.3), ((236, 234, 224), 14, 8, 1.0)):
        m = np.clip((noise(sy, sx) - cut) * 6, 0, 1)[..., None]
        rgb = rgb * (1 - m) + np.array(col, np.float32) * m
    # dimples of a spotted gum
    m = np.clip((noise(4, 4) - 2.1) * 4, 0, 1)[..., None]
    rgb = rgb * (1 - 0.45 * m)
    rgb *= (1 + 0.05 * noise(1.5, 1.5) + 0.04 * noise(12, 2))[..., None]
    im = Image.fromarray(rgb.clip(0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    # scribbles of the moth larvae
    for _ in range(16):
        x, y = random.uniform(0, N), random.uniform(0, N)
        a = random.uniform(-0.4, 0.4)
        for i in range(random.randint(14, 40)):
            a += random.uniform(-0.9, 0.9)
            a *= 0.85
            nx, ny = x + math.cos(a) * 5, y + math.sin(a) * 6
            d.line([(x, y), (nx, ny)], fill=(108, 86, 66), width=2)
            x, y = nx, ny
    return np.dstack([np.asarray(im), np.full((N, N), 255, np.uint8)])


src = np.asarray(Image.open('public/textures/foliage-med.png').convert('RGBA')).copy()
assert src.shape[0] == 2048
# sydneyHero.ts counts the sprigs from the lower left: gum, gum (blue), fig, Norfolk
for im, (y, x) in zip((sprig('gum'), sprig('blue'), sprig('fig'), norfolk()), ((N, 0), (N, N), (0, 0), (0, N))):
    src[y:y + N, x:x + N] = finish(im)
src[2 * N:3 * N, N:2 * N] = bark()
Image.fromarray(src).save('public/textures/foliage-sydney.png', optimize=True)
