import colorsys
import os
from PIL import Image, ImageDraw

ROOT = r"e:\workspace\Agent\plugins\magpie-burn-token"
GEN_DIR = os.path.join(ROOT, "sprites", "generals")
ARTIFACT_DIR = r"C:\Users\12133\.gemini\antigravity\brain\14c278b9-a1b9-4ac6-a9eb-688978320581"

# (id, base_sprite_id, target_hue_deg, sat_scale, val_scale, accent_color_rgb, emblem_kind)
NEW_GENERALS = [
    # ==================== 群雄新增 19 ====================
    ("dongzhuo",    "xuchu",        285, 1.35, 0.85, (180, 60, 220),  "aura"),
    ("yuanshao",    "caocao",       44,  1.25, 1.08, (250, 210, 80),  "crown"),
    ("zuoci",       "zhugeliang",   198, 1.25, 0.98, (90, 230, 255),  "orb"),
    ("yuji",        "huatuo",       172, 1.15, 0.90, (70, 210, 190),  "orb"),
    ("lvlingqi",    "lubu",         342, 1.10, 1.02, (255, 100, 150), "plume"),
    ("chengong",    "jiaxu",        215, 1.05, 0.95, (120, 175, 240), "spark"),
    ("yanliang",    "weiyan",       18,  1.20, 0.96, (255, 120, 50),  "blade"),
    ("wenchou",     "zhangfei",     352, 1.25, 0.92, (235, 65, 85),   "blade"),
    ("gaoshun",     "chengpu",      230, 0.95, 0.84, (220, 70, 70),   "shield"),
    ("huaxiong",    "xuchu",        8,   1.30, 0.88, (240, 80, 45),   "blade"),
    ("menghuo",     "zhangfei",     28,  1.30, 0.95, (255, 150, 45),  "aura"),
    ("zhurong",     "sunce",        12,  1.20, 1.02, (255, 110, 30),  "flame"),
    ("yuanshu",     "caocao",       276, 1.20, 1.00, (255, 200, 70),  "crown"),
    ("liru",        "simayi",       295, 1.10, 0.84, (120, 230, 110), "orb"),
    ("mateng",      "gongsunzan",   32,  1.20, 0.96, (235, 170, 65),  "plume"),
    ("zhangbao",    "zhangjiao",    38,  1.20, 0.92, (245, 210, 60),  "bolt"),
    ("jiling",      "guanyu",       36,  1.25, 0.95, (230, 180, 70),  "blade"),
    ("panfeng",     "xuchu",        185, 1.05, 0.94, (140, 200, 220), "blade"),
    ("xingdaorong", "chengpu",      205, 1.15, 0.98, (110, 185, 255), "blade"),

    # ==================== 魏国新增 19 ====================
    ("dianwei",     "xuchu",        220, 0.85, 0.80, (140, 175, 255), "aura"),
    ("zhangliao",   "zhaoyun",      218, 1.25, 0.92, (95, 165, 255),  "blade"),
    ("caopi",       "caocao",       232, 1.20, 0.96, (100, 150, 255), "crown"),
    ("xunyu",       "zhugeliang",   220, 1.20, 0.96, (90, 160, 250),  "spark"),
    ("zhanghe",     "ganning",      265, 1.15, 0.98, (185, 125, 255), "blade"),
    ("xuhuang",     "guanyu",       212, 0.85, 0.90, (200, 220, 255), "blade"),
    ("xiahouyuan",  "taishici",     225, 1.20, 0.94, (90, 165, 255),  "spark"),
    ("zhenji",      "daqiao",       202, 1.15, 1.02, (120, 225, 255), "frost"),
    ("pangde",      "xiahoudun",    208, 1.05, 0.86, (140, 190, 240), "blade"),
    ("caoren",      "chengpu",      228, 1.15, 0.88, (90, 150, 235),  "shield"),
    ("yuejin",      "gongsunzan",   214, 1.25, 0.96, (100, 180, 255), "plume"),
    ("yujin",       "weiyan",       222, 1.10, 0.88, (110, 160, 230), "shield"),
    ("lidian",      "chengpu",      195, 1.05, 0.94, (130, 210, 245), "spark"),
    ("chengyu",     "jiaxu",        234, 1.10, 0.86, (125, 150, 255), "orb"),
    ("dengai",      "zhaoyun",      200, 1.10, 0.94, (140, 220, 245), "blade"),
    ("zhonghui",    "zhouyu",       224, 1.20, 0.98, (100, 175, 255), "spark"),
    ("xunyou",      "guojia",       230, 1.10, 0.92, (130, 170, 250), "orb"),
    ("caohong",     "xiahoudun",    240, 1.15, 0.92, (120, 150, 240), "shield"),
    ("manchong",    "huatuo",       216, 1.10, 0.92, (110, 180, 245), "shield"),

    # ==================== 蜀国新增 19 ====================
    ("liubei",      "caocao",       132, 1.20, 0.98, (90, 235, 130),  "crown"),
    ("machao",      "zhaoyun",      145, 1.25, 1.00, (90, 245, 165),  "plume"),
    ("jiangwei",    "zhouyu",       142, 1.20, 0.98, (80, 230, 145),  "spark"),
    ("huangzhong",  "taishici",     105, 1.15, 0.98, (235, 210, 80),  "spark"),
    ("pangtong",    "jiaxu",        155, 1.15, 0.92, (80, 225, 175),  "flame"),
    ("fazheng",     "simayi",       150, 1.10, 0.90, (100, 235, 150), "orb"),
    ("xushu",       "guojia",       138, 1.15, 0.95, (95, 225, 135),  "blade"),
    ("guanyinping", "huangyueying", 136, 1.20, 1.02, (85, 240, 135),  "blade"),
    ("zhangxingcai","diaochan",     148, 1.15, 0.98, (95, 230, 170),  "shield"),
    ("guanping",    "guanyu",       128, 1.15, 1.00, (110, 240, 120), "blade"),
    ("madai",       "gongsunzan",   140, 1.20, 0.96, (90, 230, 140),  "plume"),
    ("yanyan",      "chengpu",      122, 1.10, 0.94, (135, 220, 100), "shield"),
    ("liaohua",     "weiyan",       118, 1.05, 0.92, (130, 210, 95),  "blade"),
    ("zhoucang",    "zhangfei",     126, 1.15, 0.90, (100, 210, 110), "blade"),
    ("shamoke",     "xuchu",        95,  1.25, 0.94, (180, 230, 75),  "aura"),
    ("liushan",     "huangyueying", 112, 1.05, 1.04, (220, 235, 110), "shield"),
    ("jianyong",    "huatuo",       132, 1.10, 0.96, (100, 225, 130), "spark"),
    ("mizhu",       "zhugeliang",   120, 1.15, 0.98, (140, 235, 110), "crown"),
    ("sunqian",     "guojia",       152, 1.05, 0.95, (90, 220, 170),  "spark"),

    # ==================== 吴国新增 19 ====================
    ("sunquan",     "caocao",       350, 1.25, 1.02, (255, 95, 110),  "crown"),
    ("luxun",       "zhouyu",       14,  1.25, 1.00, (255, 125, 45),  "flame"),
    ("lvmeng",      "guanyu",       355, 1.20, 0.96, (255, 95, 95),   "blade"),
    ("xiaoqiao",    "diaochan",     175, 1.15, 1.04, (90, 235, 225),  "spark"),
    ("sunshangxiang","taishici",    344, 1.25, 1.02, (255, 105, 145), "spark"),
    ("lusu",        "huatuo",       348, 1.15, 0.96, (245, 120, 115), "orb"),
    ("huanggai",    "xuchu",        10,  1.25, 0.92, (255, 110, 50),  "flame"),
    ("lingtong",    "ganning",      358, 1.20, 0.98, (255, 100, 90),  "blade"),
    ("zhoutai",     "xiahoudun",    345, 1.25, 0.88, (245, 70, 95),   "shield"),
    ("xusheng",     "zhaoyun",      4,   1.20, 0.96, (255, 110, 75),  "shield"),
    ("dingfeng",    "weiyan",       352, 1.15, 0.95, (250, 95, 105),  "frost"),
    ("handang",     "chengpu",      16,  1.15, 0.94, (255, 140, 70),  "blade"),
    ("jiangqin",    "ganning",      188, 1.15, 0.95, (85, 215, 235),  "blade"),
    ("bulianshi",   "caiwenji",     340, 1.15, 1.04, (255, 130, 170), "spark"),
    ("zhangzhao",   "zhugeliang",   354, 1.10, 0.96, (245, 110, 110), "orb"),
    ("panzhang",    "zhangfei",     346, 1.20, 0.92, (240, 85, 100),  "blade"),
    ("zhugejin",    "guojia",       356, 1.10, 0.96, (245, 120, 120), "spark"),
    ("zhuran",      "gongsunzan",   8,   1.25, 0.98, (255, 115, 45),  "flame"),
    ("lukang",      "simayi",       350, 1.20, 0.96, (255, 105, 105), "aura"),
]

def is_skin(r, g, b):
    # Protect warm human skin tones (fair, peach, tan, and shadowed facial tones)
    if r >= 100 and g >= 58 and b >= 30 and r > g >= b and (r - b) >= 14:
        if (r - g) <= 88:
            return True
    return False

def recolor_sprite(base_img, target_hue_deg, sat_scale, val_scale, accent_rgb, emblem_kind):
    im = base_img.convert("RGBA")
    w, h = im.size
    px = im.load()
    target_h = (target_hue_deg % 360) / 360.0

    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 10:
                continue
            if is_skin(r, g, b):
                continue
            rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
            h_old, s_old, v_old = colorsys.rgb_to_hsv(rf, gf, bf)
            # Preserve dark outlines and clean white/grey armor highlights
            if v_old < 0.20 or s_old < 0.16:
                continue
            # Shift colored armor/cloak/robe smoothly toward faction/general palette
            # Keep slight hue variation relative to original shade so details stay rich
            h_new = (target_h + (h_old - 0.5) * 0.12) % 1.0
            s_new = max(0.18, min(0.95, s_old * sat_scale))
            v_new = max(0.18, min(0.98, v_old * val_scale))
            nr, ng, nb = colorsys.hsv_to_rgb(h_new, s_new, v_new)
            px[x, y] = (int(nr * 255), int(ng * 255), int(nb * 255), a)

    # Add subtle crisp 2x2 pixel faction/elemental motif in empty corners around character
    draw = ImageDraw.Draw(im)
    ar, ag, ab = accent_rgb
    hi = (min(255, ar + 50), min(255, ag + 50), min(255, ab + 50), 235)
    lo = (ar, ag, ab, 210)
    if emblem_kind in ("flame", "aura", "crown"):
        for dx, dy, col in [(16, 22, lo), (18, 20, hi), (108, 28, lo), (110, 26, hi), (20, 44, hi)]:
            draw.rectangle([dx, dy, dx + 2, dy + 2], fill=col)
    elif emblem_kind in ("frost", "orb", "bolt"):
        for dx, dy, col in [(16, 26, hi), (20, 22, lo), (108, 22, hi), (112, 28, lo), (18, 52, hi)]:
            draw.rectangle([dx, dy, dx + 2, dy + 2], fill=col)
    else:
        for dx, dy, col in [(18, 24, lo), (110, 24, hi), (106, 36, lo)]:
            draw.rectangle([dx, dy, dx + 2, dy + 2], fill=col)

    return im

def main():
    assert len(NEW_GENERALS) == 76, f"Expected 76 new generals, got {len(NEW_GENERALS)}"
    created = []
    for gid, base_id, hue, sat_s, val_s, acc, emb in NEW_GENERALS:
        base_path = os.path.join(GEN_DIR, f"{base_id}.png")
        base_im = Image.open(base_path)
        out_im = recolor_sprite(base_im, hue, sat_s, val_s, acc, emb)
        out_path = os.path.join(GEN_DIR, f"{gid}.png")
        out_im.save(out_path, "PNG")
        created.append((gid, out_im))

    # Build contact sheet for visual verification
    cols = 10
    rows = (len(created) + cols - 1) // cols
    cell = 104
    sheet = Image.new("RGBA", (cols * cell, rows * cell), (28, 22, 32, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, (gid, sp) in enumerate(created):
        cx = (idx % cols) * cell
        cy = (idx // cols) * cell
        thumb = sp.resize((92, 92), Image.Resampling.NEAREST)
        sheet.paste(thumb, (cx + 6, cy + 10), thumb)
        draw.text((cx + 4, cy + 2), gid[:11], fill=(255, 220, 120, 255))
    contact_path = os.path.join(ARTIFACT_DIR, "sprites_76_new_contact.png")
    sheet.save(contact_path, "PNG")
    print(f"Generated {len(created)} sprites. Total in dir: {len(os.listdir(GEN_DIR))}. Contact sheet: {contact_path}")

if __name__ == "__main__":
    main()
