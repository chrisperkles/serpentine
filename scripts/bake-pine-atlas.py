# Foliage atlas of the showpiece Aleppo pine (heroPine.ts): foliage-med.png with its needle-mass tile replaced by
# four single twigs, drawn needle by needle, so a card is a tuft of under a metre with sky between the needles.
#   uv run --with numpy --with pillow --with scipy scripts/bake-pine-atlas.py
import math, random
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

N = 512
SS = 3
S = N * SS
random.seed(11)


def shade(c, k):
    return tuple(int(max(0, min(255, v * k))) for v in c) + (255,)


def tuft():
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    def line(a, b, w, c):
        d.line([a, b], fill=c, width=max(1, int(round(w))))

    def clamp(p):
        return (min(S * 0.985, max(S * 0.015, p[0])), min(S * 0.985, max(S * 0.015, p[1])))

    def needle(p, a, l, light):
        """A slightly bent needle; Aleppo needles are long, thin and soft."""
        m = (p[0] + math.cos(a) * l * 0.55, p[1] + math.sin(a) * l * 0.55)
        b = a + random.uniform(-0.2, 0.2)
        e = (m[0] + math.cos(b) * l * 0.45, m[1] + math.sin(b) * l * 0.45)
        k = light * random.uniform(0.7, 1.15)
        c = shade((176, 196, 158) if random.random() < 0.8 else (196, 200, 140), k)
        line(p, clamp(m), S * 0.0062, c)
        line(clamp(m), clamp(e), S * 0.0046, c)

    # a short woody stem from the left edge that forks into shoots
    root = (S * 0.01, S * 0.5)
    fork = (S * 0.22, S * (0.5 + random.uniform(-0.03, 0.03)))
    shoots = []
    n = random.randint(5, 6)
    for i in range(n):
        a = math.radians(-66 + 132 * i / (n - 1) + random.uniform(-9, 9))
        l = S * random.uniform(0.3, 0.52) * (1.1 - 0.25 * abs(a))
        base = (fork[0] + random.uniform(-0.04, 0.1) * S, fork[1])
        tip = (base[0] + math.cos(a) * l, base[1] + math.sin(a) * l)
        shoots.append((base, tip, a))
    for light, part in ((0.6, shoots[1::2]), (0.95, shoots)):
        for base, tip, a in part:
            line(root, base, S * 0.014, shade((122, 100, 80), light))
            line(base, tip, S * 0.008, shade((128, 108, 84), light))
            # pairs along the outer part, then the brush at the tip
            for j in range(26):
                t = 0.3 + 0.7 * j / 26
                p = (base[0] + (tip[0] - base[0]) * t, base[1] + (tip[1] - base[1]) * t)
                for side in (-1, 1):
                    needle(p, a + side * math.radians(random.uniform(22, 60)), S * random.uniform(0.13, 0.21), light * (0.8 + 0.3 * t))
            for j in range(34):
                needle(tip, a + math.radians(random.uniform(-85, 85)), S * random.uniform(0.11, 0.2), light * 1.1)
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
for y in (0, N):
    for x in (0, N):
        src[y:y + N, x:x + N] = finish(tuft())
Image.fromarray(src).save('public/textures/foliage-pine.png', optimize=True)
