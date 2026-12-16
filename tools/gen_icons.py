# Генерация иконок PWA для World Soup (без внешних ассетов, только Pillow).
# Запуск: python tools/gen_icons.py
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "icons")
os.makedirs(OUT, exist_ok=True)

BG = (15, 21, 38, 255)          # #0f1526
SEA = (30, 62, 104, 255)        # #1e3e68
LAND = (156, 191, 106, 255)     # #9cbf6a
LAND_2 = (111, 179, 255, 255)   # #6fb3ff (река)
GOLD = (243, 201, 105, 255)     # #f3c969 (точка-столица)
SS = 4  # суперсэмплинг


def make_icon(size, maskable=False):
    S = size * SS
    img = Image.new("RGBA", (S, S), BG)
    d = ImageDraw.Draw(img)

    # Круг-планета: для maskable держим содержимое в безопасной зоне (центр ~60%).
    c = S / 2
    r = S * (0.33 if maskable else 0.40)
    d.ellipse([c - r, c - r, c + r, c + r], fill=SEA)

    # Волна-суша поперёк круга (стилизованный континент).
    pts = []
    n = 40
    span = r * 1.75
    for i in range(n + 1):
        t = i / n
        x = c - span / 2 + span * t
        y = c + r * 0.05 + r * 0.10 * __import__("math").sin(t * 6.28318 * 1.15 + 0.5) - r * 0.12 * (t - 0.5)
        # ограничим точки внутри круга
        dx = x - c
        dy = y - c
        if dx * dx + dy * dy > (r * 0.92) ** 2:
            dd = (dx * dx + dy * dy) ** 0.5
            k = (r * 0.92) / dd
            x = c + dx * k
            y = c + dy * k
        pts.append((x, y))
    w = max(2, int(S * 0.055))
    d.line(pts, fill=LAND, width=w, joint="curve")
    for p in (pts[0], pts[-1]):
        d.ellipse([p[0] - w / 2, p[1] - w / 2, p[0] + w / 2, p[1] + w / 2], fill=LAND)

    # Вторая линия пониже — «река».
    pts2 = []
    for i in range(n + 1):
        t = i / n
        x = c - span * 0.42 + span * 0.84 * t
        y = c + r * 0.42 + r * 0.07 * __import__("math").sin(t * 6.28318 * 1.6 + 2.0)
        dx = x - c
        dy = y - c
        if dx * dx + dy * dy > (r * 0.88) ** 2:
            dd = (dx * dx + dy * dy) ** 0.5
            k = (r * 0.88) / dd
            x = c + dx * k
            y = c + dy * k
        pts2.append((x, y))
    w2 = max(2, int(S * 0.026))
    d.line(pts2, fill=LAND_2, width=w2, joint="curve")

    # Точка-столица.
    rr = S * 0.035
    cx, cy = c + r * 0.18, c - r * 0.30
    d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=GOLD)

    out = img.resize((size, size), Image.LANCZOS)
    return out


def save(img, name):
    p = os.path.join(OUT, name)
    img.save(p, "PNG", optimize=True)
    print("written", p, os.path.getsize(p))


icon512 = make_icon(512)
save(icon512, "icon-512.png")
save(icon512.resize((192, 192), Image.LANCZOS), "icon-192.png")
save(make_icon(512, maskable=True), "icon-maskable-512.png")
save(icon512.resize((180, 180), Image.LANCZOS), "apple-touch-icon.png")
