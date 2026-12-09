# -*- coding: utf-8 -*-
"""Recolor the app from orange/cream to light sky blue, then fix the pieces
that need explicit contrast work (header, banners, buttons)."""
import re, os

BASE = '/downloads/food-demo-live/'

# ---------- 1. explicit colour map (warm -> sky family) ----------
HEX = {
    # brand orange scale -> sky scale
    'ff681f': '0369a1', 'ff6a1f': '0369a1', 'f26b21': '0e86c4',
    'e8551a': '0284c7', 'd9480f': '0369a1', 'd1560f': '0e86c4',
    'b8430f': '0369a1', 'b34700': '075985', 'a34400': '0c4a6e',
    'ff5f10': '38bdf8', 'ff7c33': '0ea5e9', 'ff7a2e': '38bdf8',
    'e8631b': '0ea5e9', 'ffa04d': '7dd3fc', 'ffd0a3': 'bae6fd',
    '8a3a12': '075985', '8a5a3a': '0c4a6e', '8a5a00': '0c4a6e',
    '7a4a12': '0c4a6e', '6b5410': '0c4a6e', '6b2f10': '075985',
    '4a2410': '0f2a3d', '3d2a1c': '123147', '2b2118': '0b2131',
    # warm darks / text
    '1a1e1f': '0f2a3d', '2b2f31': '12354b', '3f382f': '173a4f',
    '3c2f24': '0f2a3d', '4a3a2c': '17394d', '4a423a': '24455a',
    '4a5153': '2f4f63', '4a4f51': '2f4f63', '5c6466': '3d6178',
    '6b5f52': '3d6178', '7a6a5c': '4a6d83', '8b7f72': '5b7c8f',
    '7b8285': '5b7c8f', '9aa1a3': '7c9aad', 'a6adaf': '8aa5b5',
    'aeb4b6': '93aebd', 'a49c94': '8aa5b5', 'c3bbb3': 'a9c0cd',
    'c2bbb3': 'a9c0cd', 'c9a183': 'a9c0cd',
    # creams / soft surfaces
    'fff1e6': 'e6f6fe', 'fff1e7': 'e6f6fe', 'fff3ea': 'e6f6fe',
    'fff4e8': 'eaf8fe', 'fff4ec': 'eaf8fe', 'fff6ee': 'eaf8fe',
    'fff7e6': 'eaf8fe', 'ffe3cf': 'c7e9fa', 'ffe9d8': 'd9f0fc',
    'ffe0a3': 'bae6fd', 'f0e0a8': 'bae6fd', 'fff6d9': 'e0f2fe',
    'ffe08a': '7dd3fc',
    'e9dcd2': 'dff1fb', 'e6d9cb': 'cfe6f2',
    # warm neutrals -> cool neutrals
    'eee7e0': 'dceaf2', 'e7ded3': 'dceaf2', 'eee3d6': 'e3eef5',
    'e8e2db': 'e2edf4', 'f6f2ec': 'f2fafe', 'f3eee8': 'eef7fc',
    'f2ece4': 'eaf4fa', 'fbf7f1': 'f7fcff', 'fdfcfa': 'fbfdff',
    'fdfaf6': 'f8fdff', 'faf8f5': 'f2fafe', 'f1ece6': 'e3f2fa',
    'f0c9c5': 'f3d3d1',
}
RGBA = {
    'rgba(255, 104, 31,': 'rgba(14, 134, 196,',
    'rgba(232, 85, 26,': 'rgba(2, 132, 199,',
    'rgba(255, 241, 231,': 'rgba(230, 246, 254,',
    'rgba(120, 60, 20,': 'rgba(12, 74, 110,',
    'rgba(120, 40, 0,': 'rgba(12, 74, 110,',
    'rgba(26, 30, 31,': 'rgba(15, 42, 61,',
    'rgba(20, 16, 12,': 'rgba(10, 32, 48,',
    'rgba(255, 255, 255, 0.16)': 'rgba(2, 132, 199, 0.10)',
    'rgba(255, 255, 255, 0.28)': 'rgba(2, 132, 199, 0.20)',
}

FILES = ['styles.css', 'admin/admin.css', 'index.html', 'admin/index.html',
         'app.js', 'admin/admin.js', 'admin/admin-config.js', 'admin/data-provider.js',
         'data-loader.js', 'manifest.json', 'privacy.html', 'reset.html', 'sw-v10.js']


def sub_hex(text):
    def repl(m):
        h = m.group(1).lower()
        return '#' + HEX.get(h, h)
    return re.sub(r'#([0-9a-fA-F]{6})\b', repl, text)


def sub_rgba(text):
    for a, b in RGBA.items():
        text = text.replace(a, b)
    return text


changed = []
for name in FILES:
    p = BASE + name
    if not os.path.exists(p):
        continue
    s = open(p, encoding='utf-8').read()
    o = s
    s = sub_hex(s)
    s = sub_rgba(s)
    # variable renames: orange -> brand
    for a, b in (('--orange-soft', '--brand-soft'), ('--orange-100', '--brand-100'),
                 ('--orange-2', '--brand-deep'), ('--orange', '--brand')):
        s = s.replace(a, b)
    if s != o:
        open(p, 'w', encoding='utf-8').write(s)
        changed.append(name)

print('changed:', ', '.join(changed))

# ---------- 2. root variables ----------
p = BASE + 'styles.css'
s = open(p, encoding='utf-8').read()
old_root = """:root {
  --brand: #0369a1;
  --brand-deep: #0284c7;
  --brand-soft: #e6f6fe;
  --brand-100: #c7e9fa;
  --bg: #f2fafe;
  --card: #ffffff;
  --ink: #0f2a3d;
  --muted: #5b7c8f;
  --line: #dceaf2;"""
new_root = """:root {
  /* لوحة سماوي فاتح */
  --sky: #38bdf8;
  --sky-2: #0284c7;
  --brand: #0369a1;
  --brand-deep: #0284c7;
  --brand-soft: #e6f6fe;
  --brand-100: #c7e9fa;
  --bg: #f2fafe;
  --card: #ffffff;
  --ink: #0f2a3d;
  --muted: #5b7c8f;
  --line: #dceaf2;"""
assert old_root in s, 'root block not found'
s = s.replace(old_root, new_root, 1)
open(p, 'w', encoding='utf-8').write(s)
print('root palette updated')
