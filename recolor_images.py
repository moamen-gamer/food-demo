# -*- coding: utf-8 -*-
"""Recolor the brand PNG/ICO assets from orange to sky blue (hue remap,
lightness and saturation kept so shapes, edges and antialiasing survive)."""
import colorsys, shutil
from PIL import Image

BASE = '/downloads/food-demo-live/'
OUT = '/downloads/'

TARGET_HUE = 199 / 360.0     # sky blue
WARM_LO, WARM_HI = 340 / 360.0, 60 / 360.0   # wrap-around warm band


def is_warm(h):
    return h >= WARM_LO or h <= WARM_HI


def recolor(im):
    im = im.convert('RGBA')
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            hh, l, s = colorsys.rgb_to_hls(r / 255.0, g / 255.0, b / 255.0)
            if s < 0.08 or not is_warm(hh):
                continue
            # keep relative warmth inside the band so tints stay distinguishable
            if hh > 0.5:                      # 340..360 -> just below 0
                rel = (hh - WARM_LO) / (1.0 - WARM_LO + WARM_HI)
            else:
                rel = (hh + (1.0 - WARM_LO)) / (1.0 - WARM_LO + WARM_HI)
            nh = TARGET_HUE - 0.06 + 0.10 * rel   # 178..188 deg spread
            nh %= 1.0
            ns = min(1.0, s * 0.92)
            r2, g2, b2 = colorsys.hls_to_rgb(nh, l, ns)
            px[x, y] = (round(r2 * 255), round(g2 * 255), round(b2 * 255), a)
    return im


PNGS = ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png',
        'apple-touch-icon-180.png', 'favicon-32.png',
        'logo-lockup-on-light.png', 'logo-lockup-on-orange.png']

for name in PNGS:
    src = BASE + name
    im = recolor(Image.open(src))
    im.save(src)
    print('recolored', name, im.size)

# favicon.ico (multi-size)
ico = BASE + 'favicon.ico'
im = Image.open(ico)
sizes = sorted(im.info.get('sizes', {(32, 32)}))
sizes = [s for s in sizes if s[0] >= 16]
frames = []
for s in sizes:
    fr = Image.open(ico)
    fr.size = s
    frames.append(recolor(fr.convert('RGBA')))
frames[-1].save(ico, format='ICO', sizes=sizes)
print('recolored favicon.ico', sizes)

# hand-off copies for the APK / icon assets
for src, dst in (('icon-512.png', 'alexfood-icon-sky-512.png'),
                 ('icon-maskable-512.png', 'alexfood-icon-sky-maskable-512.png'),
                 ('logo-lockup-on-light.png', 'alexfood-lockup-sky-on-light.png'),
                 ('logo-lockup-on-orange.png', 'alexfood-lockup-sky-on-brand.png'),
                 ('favicon.ico', 'alexfood-favicon-sky.ico'),
                 ('apple-touch-icon-180.png', 'alexfood-apple-touch-sky-180.png')):
    shutil.copyfile(BASE + src, OUT + dst)
    print('exported', OUT + dst)
