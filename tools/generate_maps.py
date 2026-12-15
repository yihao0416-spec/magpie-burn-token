"""Generate 9 crisp 16-bit pixel-art Three Kingdoms battleground maps at 320x145
(upscaled 2x via NEAREST to 640x290 to match bg_hulao.png and bg_chibi.png),
plus an 11-map contact sheet for visual verification.

Every map places its horizon/wall/railing line at or above y=90 (62%) and
provides a flat, walkable foreground floor from y=92..145 (63%..100%).
"""
import math
import os
import random
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BG_DIR = os.path.join(ROOT, "page", "backgrounds")
ARTIFACT_CONTACT = r"C:\Users\12133\.gemini\antigravity\brain\14c278b9-a1b9-4ac6-a9eb-688978320581\maps_11_contact.png"

PW, PH = 320, 145
HORIZON_Y = 91


def lerp_col(c1, c2, t):
    t = max(0.0, min(1.0, t))
    return tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3))


def draw_dither_sky(draw, stops, w=PW, h=HORIZON_Y, band_step=2):
    n = len(stops) - 1
    for y in range(0, h):
        ft = (y / max(1, h - 1)) * n
        idx = min(n - 1, int(ft))
        frac = ft - idx
        c = lerp_col(stops[idx], stops[idx + 1], frac)
        draw.line([(0, y), (w - 1, y)], fill=c)


def draw_mountain_ridge(draw, base_y, color, seed=1, amp=18, freq=0.04, step=3):
    rng = random.Random(seed)
    pts = []
    phase = rng.uniform(0, 6.28)
    for x in range(0, PW + step, step):
        h = (
            math.sin(x * freq + phase) * amp * 0.55
            + math.cos(x * freq * 2.1 + seed) * amp * 0.3
            + rng.randint(-2, 2)
        )
        pts.append((x, int(base_y - abs(h))))
    pts.append((PW, HORIZON_Y))
    pts.append((0, HORIZON_Y))
    draw.polygon(pts, fill=color)


def draw_stars(draw, seed, count=45, max_y=70, col=(245, 240, 220)):
    rng = random.Random(seed)
    for _ in range(count):
        x = rng.randint(2, PW - 3)
        y = rng.randint(2, max_y)
        draw.point((x, y), fill=col if rng.random() > 0.35 else (180, 195, 230))
        if rng.random() > 0.88:
            draw.point((x + 1, y), fill=col)


def draw_moon(draw, cx, cy, r, col=(250, 242, 200), halo=(90, 95, 130)):
    draw.ellipse([cx - r - 5, cy - r - 5, cx + r + 5, cy + r + 5], fill=halo)
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col)


def draw_brazier(draw, cx, ground_y, scale=1):
    # Tripod base
    draw.line([(cx - 4 * scale, ground_y), (cx, ground_y - 9 * scale)], fill=(55, 45, 42), width=1)
    draw.line([(cx + 4 * scale, ground_y), (cx, ground_y - 9 * scale)], fill=(55, 45, 42), width=1)
    draw.rectangle([cx - 5 * scale, ground_y - 12 * scale, cx + 5 * scale, ground_y - 8 * scale], fill=(75, 58, 48))
    # Flame
    draw.polygon([(cx - 4 * scale, ground_y - 12 * scale), (cx, ground_y - 21 * scale), (cx + 4 * scale, ground_y - 12 * scale)], fill=(239, 95, 24))
    draw.polygon([(cx - 2 * scale, ground_y - 12 * scale), (cx, ground_y - 17 * scale), (cx + 2 * scale, ground_y - 12 * scale)], fill=(253, 224, 71))


def draw_banner(draw, cx, top_y, bottom_y, cloth_col=(185, 36, 36), trim_col=(245, 195, 70)):
    draw.line([(cx, top_y), (cx, bottom_y)], fill=(90, 62, 42), width=2)
    draw.polygon([(cx + 1, top_y + 2), (cx + 16, top_y + 6), (cx + 12, top_y + 16), (cx + 1, top_y + 18)], fill=cloth_col)
    draw.line([(cx + 1, top_y + 2), (cx + 15, top_y + 6)], fill=trim_col)


def draw_perspective_floor(draw, top_col, bot_col, line_col, seed=1, plank_mode=False, puddle_col=None):
    rng = random.Random(seed)
    for y in range(HORIZON_Y, PH):
        t = (y - HORIZON_Y) / max(1, PH - HORIZON_Y - 1)
        c = lerp_col(top_col, bot_col, t)
        draw.line([(0, y), (PW - 1, y)], fill=c)

    # Perspective horizontal courses
    y = HORIZON_Y
    step = 4
    while y < PH:
        draw.line([(0, y), (PW - 1, y)], fill=line_col)
        y += step
        step = min(13, int(step * 1.24) + 1)

    # Perspective converging joint lines
    vanish_x = PW // 2
    vanish_y = 32
    cols = 14 if not plank_mode else 18
    for i in range(-cols, cols + 1):
        bx = vanish_x + i * 26
        tx = vanish_x + int((bx - vanish_x) * ((HORIZON_Y - vanish_y) / (PH - vanish_y)))
        draw.line([(tx, HORIZON_Y), (bx, PH - 1)], fill=line_col)

    # Pixel grit / pebbles / glow specks on floor
    for _ in range(180):
        px = rng.randint(0, PW - 2)
        py = rng.randint(HORIZON_Y + 2, PH - 2)
        col = line_col if rng.random() > 0.45 else lerp_col(bot_col, (255, 240, 200), 0.14)
        draw.point((px, py), fill=col)
        if rng.random() > 0.72:
            draw.point((px + 1, py), fill=col)

    if puddle_col:
        for cx, cy, rx in [(85, 114, 18), (235, 122, 22), (160, 104, 15)]:
            draw.ellipse([cx - rx, cy - 3, cx + rx, cy + 3], fill=puddle_col)


def build_guandu():
    # Stage 100: 官渡夜营 (Night encampment, moon, palisade, military tents, braziers, packed dirt road)
    img = Image.new("RGB", (PW, PH))
    d = ImageDraw.Draw(img)
    draw_dither_sky(d, [(12, 16, 34), (24, 34, 62), (46, 56, 86)])
    draw_stars(d, 100, count=55, max_y=60)
    draw_moon(d, 255, 24, 11, (245, 238, 195), (36, 48, 80))
    draw_mountain_ridge(d, 74, (22, 28, 48), seed=101, amp=22)
    draw_mountain_ridge(d, 84, (30, 36, 56), seed=102, amp=14)

    # Tents silhouette behind palisade
    for tx, tw, th in [(26, 36, 20), (74, 42, 24), (196, 44, 24), (254, 38, 20)]:
        d.polygon([(tx, HORIZON_Y - 6), (tx + tw // 2, HORIZON_Y - 6 - th), (tx + tw, HORIZON_Y - 6)], fill=(66, 62, 76), outline=(34, 30, 40))
        d.line([(tx + tw // 2, HORIZON_Y - 6 - th - 5), (tx + tw // 2, HORIZON_Y - 6)], fill=(100, 75, 50))

    # Central watchtower
    d.rectangle([136, 46, 184, HORIZON_Y], fill=(54, 44, 42))
    d.polygon([(128, 48), (160, 32), (192, 48)], fill=(40, 32, 36))
    d.rectangle([150, 56, 170, 68], fill=(235, 160, 50))

    # Wooden palisade fence at horizon
    for x in range(0, PW, 7):
        d.rectangle([x, HORIZON_Y - 14, x + 5, HORIZON_Y], fill=(78, 56, 40))
        d.polygon([(x, HORIZON_Y - 14), (x + 2, HORIZON_Y - 19), (x + 5, HORIZON_Y - 14)], fill=(96, 68, 48))
    d.rectangle([0, HORIZON_Y - 8, PW, HORIZON_Y - 5], fill=(58, 40, 28))

    draw_perspective_floor(d, (54, 45, 38), (38, 30, 26), (29, 22, 19), seed=103)
    draw_brazier(d, 108, HORIZON_Y + 3)
    draw_brazier(d, 212, HORIZON_Y + 3)
    draw_banner(d, 122, 44, HORIZON_Y - 2, (165, 34, 34))
    draw_banner(d, 196, 44, HORIZON_Y - 2, (42, 82, 168))
    return img


def build_changban():
    # Stage 300: 长坂桥头 (Misty gorge, foaming river in mid-back, heavy timber bridge floor)
    img = Image.new("RGB", (PW, PH))
    d = ImageDraw.Draw(img)
    draw_dither_sky(d, [(48, 62, 84), (92, 114, 132), (154, 168, 176)], h=72)
    draw_mountain_ridge(d, 64, (58, 70, 88), seed=301, amp=26)
    draw_mountain_ridge(d, 72, (74, 88, 104), seed=302, amp=16)

    # Swirling river water below mountains (y=68..HORIZON_Y)
    d.rectangle([0, 66, PW, HORIZON_Y], fill=(38, 76, 104))
    rng = random.Random(305)
    for _ in range(90):
        rx = rng.randint(0, PW - 14)
        ry = rng.randint(68, HORIZON_Y - 6)
        d.line([(rx, ry), (rx + rng.randint(5, 16), ry)], fill=(180, 220, 240) if rng.random() > 0.4 else (64, 118, 148))

    # Bridge wooden railing & stone pillars along HORIZON_Y
    d.rectangle([0, HORIZON_Y - 12, PW, HORIZON_Y - 9], fill=(108, 74, 46))
    d.rectangle([0, HORIZON_Y - 5, PW, HORIZON_Y - 2], fill=(84, 56, 34))
    for x in range(12, PW, 32):
        d.rectangle([x - 3, HORIZON_Y - 18, x + 3, HORIZON_Y], fill=(118, 82, 52))
        d.rectangle([x - 4, HORIZON_Y - 20, x + 4, HORIZON_Y - 17], fill=(145, 106, 68))

    draw_perspective_floor(d, (108, 76, 48), (74, 48, 30), (48, 30, 18), seed=309, plank_mode=True)
    draw_banner(d, 44, 42, HORIZON_Y - 4, (45, 135, 84))
    draw_banner(d, 272, 42, HORIZON_Y - 4, (45, 135, 84))
    draw_brazier(d, 128, HORIZON_Y + 2)
    draw_brazier(d, 192, HORIZON_Y + 2)
    return img


def build_jingzhou():
    # Stage 400: 荆州城南 (Sunset crimson sky, grand southern moat tower & city wall, bluestone plaza)
    img = Image.new("RGB", (PW, PH))
    d = ImageDraw.Draw(img)
    draw_dither_sky(d, [(58, 28, 56), (146, 58, 52), (232, 136, 72)])
    draw_mountain_ridge(d, 68, (64, 34, 48), seed=401, amp=18)

    # Grand city wall & central gate tower
    d.rectangle([0, 52, PW, HORIZON_Y], fill=(78, 74, 82))
    for x in range(0, PW, 12):
        d.rectangle([x, 46, x + 7, 52], fill=(92, 86, 94))
    d.rectangle([118, 34, 202, HORIZON_Y], fill=(64, 58, 66))
    d.polygon([(108, 36), (160, 16), (212, 36)], fill=(128, 38, 38))
    d.polygon([(122, 26), (160, 10), (198, 26)], fill=(154, 46, 42))
    # Gatehouse arch
    d.rectangle([144, 62, 176, HORIZON_Y], fill=(42, 26, 22))
    d.ellipse([144, 54, 176, 72], fill=(42, 26, 22))

    draw_perspective_floor(d, (88, 84, 92), (56, 54, 64), (36, 34, 44), seed=409)
    draw_banner(d, 96, 30, 52, (195, 42, 42))
    draw_banner(d, 220, 30, 52, (195, 42, 42))
    draw_brazier(d, 126, HORIZON_Y + 2)
    draw_brazier(d, 194, HORIZON_Y + 2)
    return img


def build_yiling():
    # Stage 500: 夷陵火林 (Smoky crimson sky, burning pine forest ridge, glowing embers, scorched cobbles)
    img = Image.new("RGB", (PW, PH))
    d = ImageDraw.Draw(img)
    draw_dither_sky(d, [(32, 12, 16), (112, 30, 18), (206, 86, 28)])
    draw_mountain_ridge(d, 72, (48, 20, 18), seed=501, amp=22)

    # Pine tree silhouettes with fire glow at base
    rng = random.Random(503)
    for x in range(6, PW, 14):
        th = rng.randint(24, 42)
        d.polygon([(x, HORIZON_Y), (x + 6, HORIZON_Y - th), (x + 12, HORIZON_Y)], fill=(28, 18, 16))
        if rng.random() > 0.35:
            fh = rng.randint(10, 22)
            d.polygon([(x + 1, HORIZON_Y), (x + 6, HORIZON_Y - fh), (x + 11, HORIZON_Y)], fill=(238, 96, 22))
            d.polygon([(x + 3, HORIZON_Y), (x + 6, HORIZON_Y - fh // 2), (x + 9, HORIZON_Y)], fill=(252, 212, 64))

    d.rectangle([0, HORIZON_Y - 4, PW, HORIZON_Y], fill=(64, 32, 20))
    draw_perspective_floor(d, (72, 42, 32), (42, 24, 22), (24, 14, 14), seed=507, puddle_col=(185, 68, 22))
    # Floating fire embers
    for _ in range(70):
        ex = rng.randint(4, PW - 4)
        ey = rng.randint(8, HORIZON_Y - 4)
        d.point((ex, ey), fill=(254, 215, 102) if rng.random() > 0.4 else (249, 115, 22))
    return img


def build_qishan():
    # Stage 600: 祁山雪营 (Ice-blue twilight sky, snow-capped peaks, frosted palisade, snow-dusted road)
    img = Image.new("RGB", (PW, PH))
    d = ImageDraw.Draw(img)
    draw_dither_sky(d, [(28, 46, 78), (68, 102, 142), (144, 178, 208)])
    draw_mountain_ridge(d, 74, (96, 126, 162), seed=601, amp=30)
    draw_mountain_ridge(d, 80, (192, 216, 236), seed=601, amp=29)
    draw_mountain_ridge(d, 86, (68, 88, 116), seed=602, amp=14)

    # Frosted timber palisade + snow caps
    for x in range(0, PW, 9):
        d.rectangle([x, HORIZON_Y - 12, x + 6, HORIZON_Y], fill=(74, 62, 58))
        d.rectangle([x, HORIZON_Y - 14, x + 6, HORIZON_Y - 11], fill=(226, 240, 250))

    draw_perspective_floor(d, (162, 182, 204), (108, 126, 150), (72, 86, 108), seed=606)
    draw_brazier(d, 100, HORIZON_Y + 2)
    draw_brazier(d, 220, HORIZON_Y + 2)
    rng = random.Random(610)
    for _ in range(85):
        d.point((rng.randint(0, PW - 1), rng.randint(2, PH - 2)), fill=(242, 250, 255))
    return img


def build_wuzhang():
    # Stage 700: 五丈原秋 (Indigo starlit dusk, glowing comet/star, autumn maple trees, weathered stone plateau)
    img = Image.new("RGB", (PW, PH))
    d = ImageDraw.Draw(img)
    draw_dither_sky(d, [(18, 20, 48), (48, 42, 86), (118, 72, 92)])
    draw_stars(d, 700, count=65, max_y=64)
    # Prominent bright star / comet tail
    d.line([(236, 24), (274, 12)], fill=(180, 210, 255))
    d.ellipse([232, 20, 240, 28], fill=(254, 240, 175))

    draw_mountain_ridge(d, 74, (44, 34, 60), seed=701, amp=18)
    # Autumn foliage clumps & Shu camp banners
    for tx, col in [(22, (168, 74, 36)), (48, (194, 108, 34)), (270, (176, 82, 34)), (296, (148, 58, 34))]:
        d.rectangle([tx + 5, HORIZON_Y - 14, tx + 8, HORIZON_Y], fill=(56, 38, 28))
        d.ellipse([tx - 6, HORIZON_Y - 30, tx + 18, HORIZON_Y - 10], fill=col)

    d.rectangle([0, HORIZON_Y - 5, PW, HORIZON_Y], fill=(64, 52, 62))
    draw_perspective_floor(d, (88, 74, 70), (54, 44, 46), (34, 26, 30), seed=709)
    draw_banner(d, 110, 46, HORIZON_Y - 2, (46, 134, 88))
    draw_banner(d, 208, 46, HORIZON_Y - 2, (46, 134, 88))
    draw_brazier(d, 136, HORIZON_Y + 2)
    draw_brazier(d, 184, HORIZON_Y + 2)
    return img


def build_xuchang():
    # Stage 800: 许昌金殿 (Crimson imperial palace colonnade, lanterns, carved jade balustrade, marble floor)
    img = Image.new("RGB", (PW, PH))
    d = ImageDraw.Draw(img)
    draw_dither_sky(d, [(48, 22, 32), (104, 40, 44), (168, 86, 54)])
    # Grand palace roof & hall
    d.polygon([(30, 34), (160, 10), (290, 34)], fill=(142, 42, 36))
    d.polygon([(46, 34), (160, 16), (274, 34)], fill=(214, 158, 48))
    d.rectangle([50, 34, 270, HORIZON_Y], fill=(58, 28, 30))
    for px in range(60, 265, 40):
        d.rectangle([px, 34, px + 8, HORIZON_Y], fill=(154, 36, 34))
        d.rectangle([px + 1, 34, px + 3, HORIZON_Y], fill=(218, 164, 54))
    # Palace lanterns
    for lx in range(82, 250, 40):
        d.ellipse([lx - 4, 40, lx + 4, 50], fill=(248, 146, 40))
        d.ellipse([lx - 2, 42, lx + 2, 48], fill=(254, 240, 138))
    # Jade balustrade at HORIZON_Y
    d.rectangle([0, HORIZON_Y - 10, PW, HORIZON_Y], fill=(176, 166, 156))
    d.rectangle([0, HORIZON_Y - 12, PW, HORIZON_Y - 9], fill=(214, 204, 192))

    draw_perspective_floor(d, (148, 128, 104), (96, 78, 64), (66, 52, 44), seed=808)
    draw_brazier(d, 96, HORIZON_Y + 3)
    draw_brazier(d, 224, HORIZON_Y + 3)
    return img


def build_luoyang():
    # Stage 900: 洛阳皇城 (Purple thunderstorm lightning over ancient capital citadels, dark dragon-stone terrace)
    img = Image.new("RGB", (PW, PH))
    d = ImageDraw.Draw(img)
    draw_dither_sky(d, [(18, 10, 36), (48, 22, 86), (92, 44, 124)])
    # Purple lightning bolts
    for lx in [72, 242]:
        d.line([(lx, 2), (lx - 10, 22), (lx + 6, 36), (lx - 6, 56)], fill=(238, 198, 255), width=2)
        d.line([(lx, 2), (lx - 10, 22), (lx + 6, 36), (lx - 6, 56)], fill=(255, 255, 255), width=1)

    draw_mountain_ridge(d, 70, (34, 18, 56), seed=901, amp=20)
    # Multi-tiered capital towers
    for cx, w, h in [(84, 34, 38), (160, 56, 52), (236, 34, 38)]:
        d.rectangle([cx - w // 2, HORIZON_Y - h, cx + w // 2, HORIZON_Y], fill=(42, 32, 58))
        d.polygon([(cx - w // 2 - 6, HORIZON_Y - h), (cx, HORIZON_Y - h - 14), (cx + w // 2 + 6, HORIZON_Y - h)], fill=(76, 42, 106))
        d.rectangle([cx - 6, HORIZON_Y - h + 8, cx + 6, HORIZON_Y - h + 16], fill=(246, 178, 56))

    d.rectangle([0, HORIZON_Y - 7, PW, HORIZON_Y], fill=(56, 44, 72))
    draw_perspective_floor(d, (64, 54, 82), (38, 32, 54), (24, 18, 36), seed=909)
    draw_brazier(d, 114, HORIZON_Y + 3)
    draw_brazier(d, 206, HORIZON_Y + 3)
    return img


def build_imperial():
    # Stage 1000: 天下一统·皇极殿 (Golden radiant dawn sky, grand imperial citadel, gilded triumph plaza)
    img = Image.new("RGB", (PW, PH))
    d = ImageDraw.Draw(img)
    draw_dither_sky(d, [(72, 38, 22), (186, 108, 36), (252, 212, 98)])
    # Sunburst rays from top center
    for ang in range(-70, 75, 14):
        rad = math.radians(ang)
        d.line([(160, 12), (160 + int(math.sin(rad) * 140), 12 + int(math.cos(rad) * 90))], fill=(254, 232, 146))
    d.ellipse([138, 4, 182, 48], fill=(254, 246, 188))

    # Grand golden palace hall
    d.polygon([(52, 52), (160, 22), (268, 52)], fill=(196, 134, 28))
    d.polygon([(78, 36), (160, 14), (242, 36)], fill=(238, 178, 48))
    d.rectangle([70, 52, 250, HORIZON_Y], fill=(116, 36, 32))
    for px in range(80, 248, 34):
        d.rectangle([px, 52, px + 7, HORIZON_Y], fill=(216, 162, 48))
    # White jade terrace fence
    d.rectangle([0, HORIZON_Y - 11, PW, HORIZON_Y], fill=(224, 212, 188))
    for px in range(10, PW, 20):
        d.rectangle([px - 2, HORIZON_Y - 16, px + 2, HORIZON_Y], fill=(246, 238, 216))

    draw_perspective_floor(d, (192, 152, 86), (132, 96, 48), (88, 60, 28), seed=1000)
    # Red & gold imperial carpet down center
    d.polygon([(138, HORIZON_Y), (182, HORIZON_Y), (206, PH - 1), (114, PH - 1)], fill=(166, 32, 32))
    d.line([(138, HORIZON_Y), (114, PH - 1)], fill=(245, 198, 64), width=2)
    d.line([(182, HORIZON_Y), (206, PH - 1)], fill=(245, 198, 64), width=2)
    draw_brazier(d, 102, HORIZON_Y + 3)
    draw_brazier(d, 218, HORIZON_Y + 3)
    return img


MAPS = [
    ("bg_guandu.png", build_guandu),
    ("bg_changban.png", build_changban),
    ("bg_jingzhou.png", build_jingzhou),
    ("bg_yiling.png", build_yiling),
    ("bg_qishan.png", build_qishan),
    ("bg_wuzhang.png", build_wuzhang),
    ("bg_xuchang.png", build_xuchang),
    ("bg_luoyang.png", build_luoyang),
    ("bg_imperial.png", build_imperial),
]


def main():
    os.makedirs(BG_DIR, exist_ok=True)
    for fname, builder in MAPS:
        small = builder()
        out = small.resize((640, 290), Image.Resampling.NEAREST)
        out.save(os.path.join(BG_DIR, fname), optimize=True)
        print(f"Generated {fname} ({out.size})")

    all_files = [
        ("1: Hulao", "bg_hulao.png"),
        ("100: Guandu", "bg_guandu.png"),
        ("200: Chibi", "bg_chibi.png"),
        ("300: Changban", "bg_changban.png"),
        ("400: Jingzhou", "bg_jingzhou.png"),
        ("500: Yiling", "bg_yiling.png"),
        ("600: Qishan", "bg_qishan.png"),
        ("700: Wuzhang", "bg_wuzhang.png"),
        ("800: Xuchang", "bg_xuchang.png"),
        ("900: Luoyang", "bg_luoyang.png"),
        ("1000: Imperial", "bg_imperial.png"),
    ]
    tw, th = 320, 145
    cols = 3
    rows = math.ceil(len(all_files) / cols)
    sheet = Image.new("RGB", (cols * tw, rows * (th + 20)), (18, 14, 18))
    sd = ImageDraw.Draw(sheet)
    for idx, (label, fname) in enumerate(all_files):
        r, c = divmod(idx, cols)
        x0, y0 = c * tw, r * (th + 20)
        im = Image.open(os.path.join(BG_DIR, fname)).resize((tw, th), Image.Resampling.NEAREST)
        sheet.paste(im, (x0, y0 + 18))
        # Horizon guide line at 64% (for verification)
        hy = y0 + 18 + int(th * 0.64)
        sd.line([(x0, hy), (x0 + tw - 1, hy)], fill=(0, 255, 160))
        sd.text((x0 + 6, y0 + 3), label, fill=(245, 220, 120))
    os.makedirs(os.path.dirname(ARTIFACT_CONTACT), exist_ok=True)
    sheet.save(ARTIFACT_CONTACT)
    print(f"Saved contact sheet to {ARTIFACT_CONTACT}")


if __name__ == "__main__":
    main()
