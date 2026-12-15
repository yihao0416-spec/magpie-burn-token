import base64
import json
import os
from collections import deque
from PIL import Image, ImageDraw

ARTIFACT_DIR = r"C:\Users\12133\.gemini\antigravity\brain\14c278b9-a1b9-4ac6-a9eb-688978320581"
ROOT = r"e:\workspace\Agent\plugins\magpie-burn-token"

SHEETS = [
    ("sheet_qun1_1797312602090.jpg", "generals", ["lubu", "diaochan", "jiaxu", "gongsunzan"]),
    ("sheet_wei1_1797312607807.jpg", "generals", ["huatuo", "zhangjiao", "simayi", "guojia"]),
    ("wei_rpg_sprites_2x2_1797312708284.jpg", "generals", ["caocao", "xiahoudun", "caiwenji", "xuchu"]),
    ("shu_heroes_sprite_sheet_1797312694898.jpg", "generals", ["zhugeliang", "guanyu", "zhaoyun", "zhangfei"]),
    ("three_kingdoms_chibi_sprites_2x2_1797312846853.jpg", "generals", ["weiyan", "huangyueying", "sunce", "zhouyu"]),
    ("wu_sprite_sheet_2x2_1797312781392.jpg", "generals", ["taishici", "ganning", "daqiao", "chengpu"]),
    ("three_kingdoms_enemies_2x2_spritesheet_1797312843305.jpg", "enemies", ["yellow_brute", "xiliang_cavalry", "rattan_guard", "black_archer"]),
]

BACKGROUNDS = [
    ("bg_hulao_1797312606697.jpg", "bg_hulao.png"),
    ("bg_chibi_1797312608924.jpg", "bg_chibi.png"),
    ("bg_tower_1797312631363.jpg", "bg_tower.png"),
]

BOW_CAVITY_SPRITES = {"taishici", "black_archer"}

def is_bg_pixel(r, g, b, thresh=232, max_diff=24):
    return r >= thresh and g >= thresh and b >= thresh and (max(r, g, b) - min(r, g, b) <= max_diff)

def remove_outer_bg(img, clean_white_cavities=False):
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    visited = bytearray(w * h)
    q = deque()

    def push_if_bg(x, y):
        idx = y * w + x
        if visited[idx]:
            return
        r, g, b, a = px[x, y]
        if is_bg_pixel(r, g, b):
            visited[idx] = 1
            q.append((x, y))

    for x in range(w):
        push_if_bg(x, 0)
        push_if_bg(x, h - 1)
    for y in range(h):
        push_if_bg(0, y)
        push_if_bg(w - 1, y)

    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
            if 0 <= nx < w and 0 <= ny < h:
                push_if_bg(nx, ny)

    # Remove enclosed pure-white bow-loop cavities on archer sprites
    if clean_white_cavities:
        wvis = bytearray(w * h)
        for y in range(h):
            for x in range(w):
                idx = y * w + x
                if wvis[idx]:
                    continue
                r, g, b, a = px[x, y]
                if a > 0 and is_bg_pixel(r, g, b, thresh=240, max_diff=18):
                    comp = []
                    cq = deque([(x, y)])
                    wvis[idx] = 1
                    while cq:
                        cx, cy = cq.popleft()
                        comp.append((cx, cy))
                        for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                            if 0 <= nx < w and 0 <= ny < h:
                                nidx = ny * w + nx
                                if not wvis[nidx]:
                                    nr, ng, nb, na = px[nx, ny]
                                    if na > 0 and is_bg_pixel(nr, ng, nb, thresh=240, max_diff=18):
                                        wvis[nidx] = 1
                                        cq.append((nx, ny))
                    if len(comp) >= 60:
                        for cx, cy in comp:
                            px[cx, cy] = (0, 0, 0, 0)

    # Anti-halo cleanup on pixels touching transparent areas
    to_fade = []
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if r > 218 and g > 218 and b > 218 and (max(r, g, b) - min(r, g, b) < 22):
                if (px[x+1, y][3] == 0 or px[x-1, y][3] == 0 or px[x, y+1][3] == 0 or px[x, y-1][3] == 0):
                    to_fade.append((x, y))
    for x, y in to_fade:
        px[x, y] = (0, 0, 0, 0)

    # Remove stray isolated dust islands (< 45 px) disconnected from main sprite
    ovis = bytearray(w * h)
    comps = []
    for y in range(h):
        for x in range(w):
            idx = y * w + x
            if ovis[idx] or px[x, y][3] == 0:
                continue
            comp = []
            cq = deque([(x, y)])
            ovis[idx] = 1
            while cq:
                cx, cy = cq.popleft()
                comp.append((cx, cy))
                for nx in range(max(0, cx - 2), min(w, cx + 3)):
                    for ny in range(max(0, cy - 2), min(h, cy + 3)):
                        nidx = ny * w + nx
                        if not ovis[nidx] and px[nx, ny][3] > 0:
                            ovis[nidx] = 1
                            cq.append((nx, ny))
            comps.append(comp)
    if comps:
        max_len = max(len(c) for c in comps)
        for comp in comps:
            if len(comp) < max(45, max_len * 0.01):
                for cx, cy in comp:
                    px[cx, cy] = (0, 0, 0, 0)

    return rgba

def crop_and_fit(rgba, size=128):
    bbox = rgba.getbbox()
    if not bbox:
        return Image.new("RGBA", (size, size), (0, 0, 0, 0))
    cropped = rgba.crop(bbox)
    cw, ch = cropped.size
    max_dim = int(size * 0.88)
    scale = min(max_dim / cw, max_dim / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.NEAREST)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ox = (size - nw) // 2
    oy = size - nh - int(size * 0.05)
    out.paste(resized, (ox, max(0, oy)), resized)
    return out

def main():
    os.makedirs(os.path.join(ROOT, "sprites", "generals"), exist_ok=True)
    os.makedirs(os.path.join(ROOT, "sprites", "enemies"), exist_ok=True)
    os.makedirs(os.path.join(ROOT, "page", "backgrounds"), exist_ok=True)

    all_sprites = []
    for fname, folder, names in SHEETS:
        src_path = os.path.join(ARTIFACT_DIR, fname)
        im = Image.open(src_path)
        w, h = im.size
        hw, hh = w // 2, h // 2
        quads = [
            (0, 0, hw, hh),
            (hw, 0, w, hh),
            (0, hh, hw, h),
            (hw, hh, w, h),
        ]
        for box, name in zip(quads, names):
            qim = im.crop(box)
            cleaned = remove_outer_bg(qim, clean_white_cavities=(name in BOW_CAVITY_SPRITES))
            fitted = crop_and_fit(cleaned, 128)
            out_path = os.path.join(ROOT, "sprites", folder, f"{name}.png")
            fitted.save(out_path, "PNG")
            all_sprites.append((name, fitted))

    for src_name, dst_name in BACKGROUNDS:
        im = Image.open(os.path.join(ARTIFACT_DIR, src_name)).convert("RGB")
        im = im.resize((640, 290), Image.Resampling.LANCZOS)
        im.save(os.path.join(ROOT, "page", "backgrounds", dst_name), "PNG")

    cover_src = os.path.join(ARTIFACT_DIR, "pixel_flame_coin_halberd_icon_1797312934100.jpg")
    cover_dst = os.path.join(ROOT, "page", "cover.png")
    cover_im = Image.open(cover_src).convert("RGBA").resize((160, 160), Image.Resampling.LANCZOS)
    cover_im.save(cover_dst, "PNG")
    with open(cover_dst, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("ascii")

    # Write package.json with embedded magpie.icon data URI
    pkg = {
        "name": "magpie-burn-token",
        "version": "1.0.0",
        "description": "燃烧吧Token：100% 消耗真实 Token 驱动的 16-bit 像素三国爬塔放置游戏插件。无额外 Token 消耗、无 Agent 上下文侵入。",
        "type": "module",
        "main": "./index.mjs",
        "files": ["index.mjs", "lib", "page", "sprites", "ui", "docs", "README.md"],
        "keywords": ["magpie", "magpie-plugin", "magpie-page", "opencode-plugin", "game", "three-kingdoms"],
        "license": "MIT",
        "engines": {"magpie": ">=0.1.1340"},
        "magpie": {
            "icon": f"data:image/png;base64,{b64}",
            "page": {
                "title": "燃烧吧Token",
                "file": "page/index.html",
                "icon": "page/cover.png",
                "service": {"port": 3580, "option": "port"},
                "titles": {
                    "zh": "燃烧吧Token",
                    "zh-TW": "燃燒吧Token",
                    "en": "Burn! Token"
                }
            },
            "panels": [
                {
                    "slot": "settings",
                    "title": "燃烧吧Token",
                    "file": "ui/panel.html"
                }
            ],
            "options": {
                "enabled": True,
                "notifications": True,
                "includeCacheTokens": False,
                "backfill": False,
                "pace": "standard",
                "pollSeconds": 20,
                "gatewayUrl": "http://127.0.0.1:3425",
                "dbPath": "",
                "port": 3580
            },
            "permissions": []
        }
    }
    with open(os.path.join(ROOT, "package.json"), "w", encoding="utf-8") as f:
        json.dump(pkg, f, ensure_ascii=False, indent=2)

    # Rebuild contact sheet
    cols = 7
    rows = (len(all_sprites) + cols - 1) // cols
    cell = 136
    sheet = Image.new("RGBA", (cols * cell, rows * cell), (32, 26, 36, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, (name, sp) in enumerate(all_sprites):
        cx = (idx % cols) * cell
        cy = (idx // cols) * cell
        sheet.paste(sp, (cx + 4, cy + 4), sp)
        draw.text((cx + 6, cy + 4), name, fill=(255, 220, 120, 255))
    contact_path = os.path.join(ARTIFACT_DIR, "sprites_contact_sheet.png")
    sheet.save(contact_path, "PNG")
    print("Done! Sprites:", len(all_sprites), "package.json updated.")

if __name__ == "__main__":
    main()
