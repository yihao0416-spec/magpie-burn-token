// Battle effects use the same scaled clock as the replay. Positions are projected
// every frame so trails stay anchored when the sidebar or canvas is resized.
function createBattleEffects(ctx) {
  const colors = {
    blade: "#ffb743", jade: "#3fffc3", fury: "#ff4154", frost: "#54dcff",
    burn: "#ff6928", storm: "#b193ff", shadow: "#db78ff", poison: "#b5ec42",
    heal: "#50f6ac", shield: "#ffda70", bleed: "#ff3a55",
    stun: "#ffe152", silence: "#e896ff", hit: "#ffc888", down: "#fff5e2",
  };
  const signatures = {
    guojia: "frost", caiwenji: "frost", caopi: "frost", dingfeng: "frost",
    zhouyu: "burn", sunce: "burn", chengpu: "burn", jiangwei: "burn",
    zhangjiao: "storm", zhugeliang: "storm", zuoci: "storm",
    lubu: "fury", zhangfei: "fury", dianwei: "fury", guanyu: "jade",
    jiaxu: "poison", huatuo: "heal", daqiao: "heal", huangyueying: "heal",
    simayi: "shadow", diaochan: "shadow", ganning: "shadow",
  };
  function element(unit) {
    const kit = unit.kit;
    if (kit?.ultMode === "healAll") return "heal";
    if (signatures[unit.id]) return signatures[unit.id];
    if (kit?.dot) return kit.dot;
    if (kit?.cc === "freeze") return "frost";
    if (kit?.cc === "silence") return "shadow";
    return unit.role === "mage" ? "storm" : "blade";
  }

  const tau = Math.PI * 2;
  const clamp = n => Math.min(1, Math.max(0, n));
  const effects = [];
  const labels = [];
  let callout = null;

  function stroke(points, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.stroke();
  }

  function polygon(points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.fill();
  }

  function ring(x, y, radius, height, color, width = 1.5) {
    ctx.beginPath();
    ctx.ellipse(x, y, radius, height, 0, 0, tau);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function glow(x, y, r, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color + "bf");
    g.addColorStop(1, color + "00");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }

  function sparkle(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x - r), Math.round(y - 1), Math.round(2 * r), 2);
    ctx.fillRect(Math.round(x - 1), Math.round(y - r), 2, Math.round(2 * r));
    ctx.fillRect(Math.round(x - 2), Math.round(y - 2), 4, 4);
  }

  function atUnit(u) {
    ctx.translate(u.px, u.py);
    ctx.scale(u.size / 60, u.size / 60);
  }

  // Grow from the foot plane. The clear central facet keeps the portrait visible.
  function iceShell(u, now) {
    const growth = clamp((now - u.frozenAt) / 210);
    ctx.translate(0, 26);
    ctx.scale(1, 1 - (1 - growth) ** 3);
    ring(0, -1, 30, 7, "#b7faff", 2);
    polygon([-27,-4, -27,-36, -14,-50, 2,-60, 22,-46, 28,-19, 22,0, -8,5], "#4abfff57");
    polygon([-27,-36, 2,-60, -9,-32, -8,5], "#c8fbff52");
    polygon([2,-60, 22,-46, 28,-19, 13,-33], "#86f6ff70");
    stroke([-26,-12,-27,-36,-14,-50,2,-60,22,-46,27,-21], "#a3f7ff", 2);
    stroke([-14,-50,2,-60,13,-53], "#f6ffff", 2.5);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      polygon([6,3, 16,-9, 30,-34, 28,-8, 21,1], "#399eeb");
      polygon([6,3, 30,-34, 21,-7], "#a8faff");
      stroke([9,-1, 30,-34, 28,-16], "#eaffff", 1.6);
      polygon([2,3, 10,-15, 13,-2], "#c5ffff");
      ctx.restore();
    }
    const shimmer = (now - u.frozenAt) / 380;
    sparkle(-17, -47, 4 + 2 * Math.sin(shimmer), "#f4ffff");
    sparkle(21, -16, 3 - 2 * Math.sin(shimmer), "#f4ffff");
    if (u.cc.freeze === 1) {
      stroke([2,-60,-3,-45,4,-41,0,-31], "#eaffff", 1.4);
      stroke([-3,-45,-11,-43,-12,-38], "#94eeff", 1);
    }
  }

  function status(u, now) {
    ctx.save();
    atUnit(u);
    if (u.shield > 0) {
      const border = [-25,-20, 0,-34, 25,-20, 29,8, 16,24, 0,32, -16,24, -29,8, -25,-20];
      polygon(border, "#ffdf631c");
      stroke(border, "#ffe488", 1.8);
      stroke([-25,-19, 0,-33, 11,-27], "#fff9dd", 2.5);
    }
    if (u.berserk) {
      ring(0, 24, 25, 6, "#fb4444", 2);
      for (let i = 0; i < 8; i++) {
        const t = (now / 630 + i * 0.37) % 1;
        ctx.fillStyle = i % 2 ? "#ff5140" : "#ffbc50";
        ctx.fillRect(22 * Math.cos(i * 2.4), 20 - 50 * t, 2, 8 * (1 - t));
      }
    }
    if (u.cc.freeze) {
      ctx.save();
      iceShell(u, now);
      ctx.restore();
    }
    if (u.cc.stun) {
      ring(0, -29, 21, 5, "#ffda52");
      for (let i = 0; i < 3; i++) {
        const angle = now / 200 + i * tau / 3;
        sparkle(21 * Math.cos(angle), -29 + 5 * Math.sin(angle), 4.6, "#fff28a");
      }
    }
    if (u.cc.silence) {
      ctx.translate(21, -17);
      polygon([0,-10, 10,0, 0,10, -10,0], "#43155e");
      stroke([0,-10, 10,0, 0,10, -10,0, 0,-10], colors.silence, 1.5);
      stroke([-4,4, 4,-4], "#fff3ff", 2);
    }
    ctx.restore();
  }

  function drawText(text, x, y, color, size) {
    ctx.font = "900 " + Math.round(size) + 'px "Microsoft YaHei", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#180f20";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function label(unit, text, color, now, big = false) {
    labels.push({ unit, text, color, big, start: now, duration: big ? 670 : 530 });
  }

  // A short horizontal cut-in occupies the sky above the fighters.
  function title(source, name, color, t) {
    const { width, height } = ctx.canvas;
    const size = Math.round(Math.max(15, Math.min(22, width * 0.041)));
    const half = Math.min(width * 0.45, (source.name.length + name.length + 4) * size / 2);
    ctx.save();
    ctx.translate(width / 2, Math.max(68, height * 0.26));
    ctx.globalAlpha = Math.min(1, t * 9, (1 - t) * 6);
    ctx.translate((source.side === "ally" ? -1 : 1) * 36 * (1 - clamp(t * 5)) ** 2, 0);
    const gradient = ctx.createLinearGradient(-half, 0, half, 0);
    gradient.addColorStop(0, "#100e1b00");
    gradient.addColorStop(0.18, "#100e1bda");
    gradient.addColorStop(0.82, "#100e1bda");
    gradient.addColorStop(1, "#100e1b00");
    ctx.fillStyle = gradient;
    ctx.fillRect(-half, -size, half * 2, size * 2);
    for (const side of [-1, 1]) {
      const edge = half * side;
      polygon([0, -size, edge, -size + 2, 0, -size + 2], color);
      polygon([0, size, edge, size - 2, 0, size - 2], color);
      sparkle(edge * 0.95, 0, 4, color);
    }
    drawText(source.name + " · " + name, 0, 0, color, size);
    ctx.restore();
  }

  function charge(source, color, t) {
    ctx.save();
    atUnit(source);
    glow(0, 5, 47, color);
    ring(0, 24, 34 + 5 * t, 9, color, 2);
    ring(0, 24, 29, 6, "#fffdda");
    for (let i = 0; i < 12; i++) {
      const a = i * tau / 12 + t * 3;
      const r = 11 + (1 - t) * 42;
      const x = r * Math.cos(a);
      const y = r * Math.sin(a);
      stroke([x * 1.24, y * 1.24, x, y], color, 2);
      sparkle(x, y, i % 3 === 0 ? 4 : 2, "#fffcee");
    }
    ctx.restore();
  }

  function bolt(target, color, t) {
    const x = target.px;
    const y = target.py;
    const h = y - Math.min(84, ctx.canvas.height * 0.32);
    const points = [x + 16, y - h];
    for (let i = 1; i <= 10; i++) {
      const offset = Math.sin(i * 7.7 + Math.floor(t * 6) * 13 + x) * 18;
      points.push(x + (i === 10 ? 0 : offset), y - h * (1 - i / 10));
    }
    stroke(points, color + "55", 11);
    stroke(points, color, 5);
    stroke(points, "#fffbff", 2);
    stroke([points[10],points[11], x+28,y-h*0.35, x+20,y-h*0.27, x+38,y-h*0.18], color, 1.5);
  }

  function trail(source, target, kind, t, major) {
    const color = colors[kind];
    const dx = target.px - source.px;
    const dy = target.py - source.py;
    const arc = major ? Math.min(85, Math.abs(dx) * 0.25) : 10;
    const x = source.px + dx * t;
    const y = source.py + dy * t - 4 * t * (1 - t) * arc;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy + 4 * arc * (2 * t - 1), dx));
    const scale = source.size / 60 * (major ? 1 : 0.54);
    ctx.scale(scale, scale);
    glow(-4, 0, 23, color);
    polygon([-64,0, -6,-6, 10,0, -6,6], color + "ae");
    stroke([-43,0, 5,0], "#fffbcf", 2);
    if (kind === "frost") {
      polygon([-22,0, -4,-8, 19,0, -4,8], "#83dcff");
      polygon([-22,0, -4,-8, 19,0], "#edffff");
      polygon([-4,8, -4,0, 19,0], "#3facfb");
      sparkle(-14, -6, 3, "#ffffff");
    } else if (kind === "jade" || kind === "fury" || kind === "blade") {
      for (const [offset, tint] of [[-9, color + "75"], [0, color], [3, "#fffee9"]]) {
        ctx.beginPath();
        ctx.moveTo(offset - 17, -34);
        ctx.quadraticCurveTo(offset + 32, 0, offset - 17, 34);
        ctx.quadraticCurveTo(offset + 13, 0, offset - 17, -34);
        ctx.fillStyle = tint;
        ctx.fill();
      }
    } else if (kind === "burn" || kind === "poison" || kind === "shadow") {
      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = i % 2 ? color : "#fffab0";
        ctx.fillRect(-8 * i, Math.sin(i + t * 13) * 9, 7 - i * 0.6, 4);
      }
      polygon([-23,0, 0,-9, 9,-4, 9,5, -2,9], color);
      polygon([-15,0, 1,-5, 7,1, -1,5], "#fffcd8");
    } else {
      polygon([-9,-9, 16,0, -9,9, -2,0], "#fff9c4");
      stroke([-30,-8, -12,-8], color, 2);
    }
    ctx.restore();
  }

  function cast(source, targets, kind, name, now, duration) {
    const major = Boolean(name);
    const color = colors[kind];
    effects.push({ start: now, duration, paint(t) {
      if (major && t < 0.7) charge(source, color, t / 0.7);
      const flight = major ? (t - 0.5) * 2 : (t - 0.24) / 0.76;
      if (flight <= 0) return;
      for (const target of targets) {
        if (kind === "storm" && major) bolt(target, color, flight);
        else if (target !== source) trail(source, target, kind, flight, major);
      }
    }});
    if (major) callout = { source, name, color, start: now, duration: duration + 300 };
  }

  function burst(kind, t, color) {
    const icy = kind === "shatter" || kind === "frost";
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4;
      const r = 8 + (30 + i % 5 * 6) * (1 - (1 - t) ** 2);
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r + t * t * 34 - 16 * t;
      if (icy) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a + t * 4);
        polygon([-4,3, 0,-10, 4,4], "#72d7ff");
        polygon([-4,3, 0,-10, 0,3], "#ebffff");
        ctx.restore();
      } else {
        ctx.fillStyle = i % 3 ? color : "#fff8cb";
        ctx.fillRect(Math.round(x), Math.round(y), 4, 4);
      }
    }
  }

  function flash(unit, kind, now, heavy = false) {
    const color = kind === "shatter" ? colors.frost : colors[kind];
    const duration = heavy ? 480 : 315;
    effects.push({start: now, duration, paint(t) {
      ctx.save();
      atUnit(unit);
      ctx.globalAlpha = 1 - t * t;
      const grow = 1 - (1 - t) ** 3;
      glow(0, 0, heavy ? 46 : 28, color);
      if (kind === "heal" || kind === "shield") {
        ring(0, 24 - 40 * t, 28 * grow, 7, color, 2);
        for (let i = 0; i < 5; i++) {
          const x = Math.sin(i * 5) * 24;
          const y = 23 - 72 * t - i * 3;
          if (kind === "heal") {
            ctx.fillStyle = i % 2 ? color : "#d9ffed";
            ctx.fillRect(x - 5, y - 1.5, 10, 3);
            ctx.fillRect(x - 1.5, y - 5, 3, 10);
          } else sparkle(x, y, 4, "#fff4aa");
        }
      } else if (kind === "burn") {
        for (let i = 0; i < 5; i++) {
          const x = (i - 2) * 11;
          const h = (79 - Math.abs(i - 2) * 14) * Math.sin(Math.PI * (0.12 + t * 0.86));
          const tip = x + Math.sin(i + t * 11) * 9;
          polygon([x-11,19, x-7,0, tip,12-h, x+3,1, x+10,-8, x+8,22], "#ff4c16d9");
          polygon([x-7,20, tip,20-h*0.73, x+5,10, x+7,22], "#ffab20");
          polygon([x-5,21, x+2,20-h*0.4, x+5,21], "#fff9a7");
          ctx.fillStyle = "#ffec6b";
          ctx.fillRect(tip, -h - 12 * t, 4, 4);
        }
      } else if (kind === "poison" || kind === "shadow" || kind === "silence") {
        for (let i = 0; i < 6; i++) {
          const x = Math.sin(i * 4 + t * 3) * 23;
          const y = 15 - t * 50 - i * 4;
          const r = 2 + (i % 3) * 2;
          ring(x, y, r, r, color, 2);
          sparkle(x - r, y - r, 2, "#ffffff");
        }
        ring(0, 12, 30 * grow, 10 * grow, color, 2);
      } else if (kind === "shatter" || kind === "frost" || kind === "down") {
        burst(kind, t, color);
        ring(0, 20, 44 * grow, 12 * grow, color, 2);
      } else {
        if (kind === "storm" || kind === "stun") {
          ring(0, 0, 32 * grow, 32 * grow, color, 2);
          if (kind === "storm" && t < 0.32) sparkle(0, 0, 36, "#eeedff");
        } else {
          if (unit.side === "ally") ctx.scale(-1, 1);
          ctx.rotate(-0.8 + 0.28 * t);
          const span = (heavy ? 55 : 37) * (0.4 + grow * 0.6);
          polygon([-span,4, -8,-5, span,-8, 8,5, -18,7], color);
          polygon([-span,5, -5,-2, span,-8, 4,2], "#fffada");
          if (heavy) {
            ctx.rotate(1.6);
            polygon([-44,1, 4,-4, 45,0, -3,4], "#fff5ac");
          }
        }
        if (heavy) burst(kind, t, color);
        else sparkle(0, 0, 14 * (1 - t), "#fffbed");
      }
      ctx.restore();
    }});
  }

  function paint(now) {
    for (let i = 0; i < effects.length; ) {
      const fx = effects[i];
      const t = (now - fx.start) / fx.duration;
      if (t >= 1) effects.splice(i, 1);
      else {
        fx.paint(t);
        i++;
      }
    }
    if (callout) {
      const progress = (now - callout.start) / callout.duration;
      if (progress >= 1) callout = null;
      else title(callout.source, callout.name, callout.color, progress);
    }

    // Reserve space for earlier hits before placing control or damage-over-time text.
    const occupied = [];
    for (let i = 0; i < labels.length; ) {
      const f = labels[i];
      const t = (now - f.start) / f.duration;
      if (t >= 1) {
        labels.splice(i, 1);
        continue;
      }
      const pop = 1 + 0.36 * Math.sin(Math.min(t * 4, 1) * Math.PI);
      const font = (f.big ? 18 : 14) * pop;
      let y = f.unit ? f.unit.py - f.unit.size * 0.8 - 32 * t : ctx.canvas.height * 0.36 - 22 * t;
      const half = Math.ceil(f.text.length * (f.big ? 8 : 6)) + 4;
      const anchor = f.unit ? f.unit.px : ctx.canvas.width / 2;
      const x = Math.max(half, Math.min(ctx.canvas.width - half, anchor));
      for (const prev of occupied) {
        if (Math.abs(x - prev.x) < half + prev.half && Math.abs(y - prev.y) < 20) y = prev.y - 20;
      }
      occupied.push({ x, y, half });
      ctx.save();
      ctx.globalAlpha = clamp((1 - t) * 4);
      drawText(f.text, x, y, f.color, font);
      ctx.restore();
      i++;
    }
  }

  function clear() {
    callout = null;
    effects.length = 0;
    labels.length = 0;
  }
  return { colors, element, status, cast, flash, label, paint, clear };
}
