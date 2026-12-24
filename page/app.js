(() => {
  const qs = new URLSearchParams(location.search);
  const ledgerOnly = qs.get("view") === "usage";
  if (qs.get("theme") === "light") document.body.classList.add("theme-light");
  const PAGE_ASSET_VER = document.querySelector('meta[name="mbt-asset-ver"]')?.content || "";
  let pageGmToken = document.querySelector('meta[name="mbt-gm-token"]')?.content || "";
  const rosterSort = window.MbtRosterSort || { sortByRarity: (list) => (Array.isArray(list) ? [...list] : []) };
  const TORCH_TIER_NAMES = { 1: "火星火把", 2: "赤焰火把", 3: "焚天火把" };
  const TORCH_TIER_META = {
    1: { atkBonusPct: 8, durationMinutes: 15 },
    2: { atkBonusPct: 15, durationMinutes: 30 },
    3: { atkBonusPct: 22, durationMinutes: 45 },
  };

  const $ = (id) => document.getElementById(id);
  const COIN_ICON = '<span class="coin-icon" aria-hidden="true"></span>';
  const fmtNum = (n) => {
    const v = Number(n) || 0;
    if (v >= 1e12) return (v / 1e12).toFixed(2) + "T";
    if (v >= 1e9) return (v / 1e9).toFixed(2) + "B";
    if (v >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (v >= 1e4) return (v / 1e3).toFixed(1) + "K";
    return v.toLocaleString("en-US");
  };

  const FACTION_NAMES = { qun: "群雄", wei: "魏国", shu: "蜀国", wu: "吴国" };
  const ROLE_NAMES = { warrior: "狂战", mage: "法灵", control: "控师", support: "辅灵" };
  const EQUIP_SLOTS = [
    { id: "weapon", name: "神兵", stat: "攻击" },
    { id: "helmet", name: "战盔", stat: "生命" },
    { id: "armor", name: "宝甲", stat: "防御" },
    { id: "core", name: "兵符", stat: "速度" },
  ];

  let state = null;
  let arenaMode = "stage"; // 'stage' | 'tower'
  let towerAutoClimb = false;
  let pendingStageChallenge = 0; // 0 = none, 1 = challenge once, 10 = 10x RNG push
  let idleLoopStarted = false;
  let speed = 1; // 1x / 2x / 3x
  let selectedGeneralId = null;
  let rosterFilter = "all";
  let codexSubTab = "generals"; // 'generals' | 'maps'
  let codexFactionFilter = "all";
  let codexRarityFilter = "all";
  let selectedCodexGeneralId = null;
  let selectedCodexMapId = null;
  let lastBattleResult = null;
  let battlePlaying = false;
  let pendingVersion = null;
  let resetConfirmArm = false;
  let gmState = null;
  let selectedGmGeneralId = null;
  let gmResetConfirmArm = false;
  let chestAutoCloseTimer = null;
  let chestCloseResolver = null;

  const imgCache = new Map();
  function loadImg(src) {
    if (!src) return null;
    if (imgCache.has(src)) return imgCache.get(src);
    const img = new Image();
    img.src = src.startsWith("/") ? src : "/" + src;
    imgCache.set(src, img);
    return img;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
  }

  function openModal(title, html) {
    $("modal-title").textContent = title;
    $("modal-body").innerHTML = html;
    $("modal-overlay").classList.remove("hidden");
  }
  $("modal-close").onclick = () => $("modal-overlay").classList.add("hidden");
  $("modal-overlay").onclick = (e) => {
    if (e.target === $("modal-overlay")) $("modal-overlay").classList.add("hidden");
  };

  async function api(path, method = "GET", body = null) {
    const opts = { method, cache: "no-store" };
    if (body !== null) {
      opts.headers = { "Content-Type": "text/plain;charset=UTF-8" };
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  async function refreshGmToken() {
    try {
      const res = await fetch("/app.html?gm=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return false;
      const html = await res.text();
      const match = html.match(/<meta\s+name="mbt-gm-token"\s+content="([^"]+)"/i);
      if (!match?.[1]) return false;
      pageGmToken = match[1];
      return true;
    } catch {
      return false;
    }
  }

  async function gmApi(path, method = "GET", body = null, allowRefresh = true) {
    const opts = { method, cache: "no-store", headers: {} };
    if ((!pageGmToken || pageGmToken === "__GM_TOKEN__") && allowRefresh) {
      await refreshGmToken();
    }
    if (pageGmToken && pageGmToken !== "__GM_TOKEN__") {
      opts.headers["X-Magpie-GM-Token"] = pageGmToken;
    }
    if (body !== null) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    if (res.status === 403 && allowRefresh && await refreshGmToken()) {
      return gmApi(path, method, body, false);
    }
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok || data?.ok === false) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    return data;
  }

  // ==================== Canvas2D 5v5 Pixel Battle Renderer ====================
  const canvas = $("battle-canvas");
  const canvasWrap = $("canvas-wrap");
  const ctx = canvas.getContext("2d");
  const BASE_W = 640;
  const BASE_H = 320;

  function syncCanvasSize() {
    if (!canvasWrap) return;
    const rect = canvasWrap.getBoundingClientRect();
    const w = Math.max(460, Math.round(rect.width || BASE_W));
    const h = Math.max(240, Math.round(rect.height || BASE_H));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      ctx.imageSmoothingEnabled = false;
    }
  }
  syncCanvasSize();
  if (typeof ResizeObserver !== "undefined" && canvasWrap) {
    new ResizeObserver(() => syncCanvasSize()).observe(canvasWrap);
  } else {
    window.addEventListener("resize", syncCanvasSize);
  }

  function drawCoverImage(img, cw, ch, scrollX = 0) {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = Math.max(cw / iw, ch / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (cw - dw) / 2;
    const dy = dh > ch ? Math.round((ch - dh) * 0.72) : Math.round((ch - dh) / 2);
    const sxOff = ((scrollX % cw) + cw) % cw;
    if (sxOff === 0) {
      ctx.drawImage(img, dx, dy, dw, dh);
    } else {
      ctx.drawImage(img, dx - sxOff, dy, dw, dh);
      ctx.drawImage(img, dx - sxOff + dw, dy, dw, dh);
    }
  }

  // Strictly grounded coordinates on the lower floor plane (y = 228..294 of 320, i.e., 71%..92%)
  // so no character ever stands on castle walls, railings, or pillars.
  const SLOT_COORDS = {
    ally: {
      1: { x: 234, y: 244 },
      2: { x: 222, y: 286 },
      3: { x: 126, y: 228 },
      4: { x: 86,  y: 262 },
      5: { x: 118, y: 294 },
    },
    enemy: {
      1: { x: 406, y: 244 },
      2: { x: 418, y: 286 },
      3: { x: 514, y: 228 },
      4: { x: 554, y: 262 },
      5: { x: 522, y: 294 },
    },
  };

  const effects = createBattleEffects(ctx);
  const sceneState = {
    bg: "page/backgrounds/bg_hulao.png",
    scene: null,
    sceneKey: "",
    sceneChangedAt: 0,
    units: {},
    shakeUntil: 0,
    runStart: null,
  };

  // Keep impacts, movement and event playback on one clock, including mid-cast speed changes.
  let clockStart = performance.now();
  let clockOffset = 0;
  let rescheduleWait = null;
  const arenaTime = () => clockOffset + (performance.now() - clockStart) * speed;
  const clamp01 = (value) => Math.max(0, Math.min(1, value));

  function setScene(bg, scene = null) {
    const key = [bg || "", scene?.chapterId || "", scene?.theme || ""].join("|");
    if (sceneState.sceneKey !== key) {
      sceneState.sceneKey = key;
      sceneState.sceneChangedAt = arenaTime();
    }
    sceneState.bg = bg || "page/backgrounds/bg_hulao.png";
    sceneState.scene = scene || null;
  }

  function roundRectPath(x, y, w, h, r) {
    const radius = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function hash01(value) {
    const x = Math.sin(value * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  function drawSceneBanner(x, y, w, h, color, emblem, now, dir, sy) {
    ctx.save();
    ctx.strokeStyle = "rgba(22, 15, 18, 0.82)";
    ctx.lineWidth = Math.max(1.5, 2 * sy);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + h * 2.15);
    ctx.stroke();
    const wave = Math.sin(now / 430) * 2.4 * sy;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + dir * w * 0.5, y + wave, x + dir * w, y + 3 * sy);
    ctx.lineTo(x + dir * w, y + h);
    ctx.quadraticCurveTo(x + dir * w * 0.5, y + h - wave, x, y + h);
    ctx.closePath();
    ctx.fillStyle = color + "52";
    ctx.fill();
    ctx.strokeStyle = color + "b8";
    ctx.lineWidth = Math.max(1, 1.2 * sy);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = `900 ${Math.max(10, Math.round(14 * sy))}px "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emblem || "史", x + dir * w * 0.48, y + h * 0.52);
    ctx.restore();
  }

  function drawWeather(kind, now, cw, ch, accent) {
    const count = kind === "rain" || kind === "snow" || kind === "stars" ? 36 : 26;
    ctx.save();
    for (let i = 0; i < count; i++) {
      const h = hash01(i * 3.17 + 1.3);
      const p = hash01(i * 7.91 + 4.7);
      const speed = 0.55 + p * 0.9;
      if (kind === "rain") {
        const x = ((h * cw + now * 0.08 * speed) % (cw + 40)) - 20;
        const y = ((p * ch + now * 0.46 * speed) % (ch + 50)) - 25;
        ctx.strokeStyle = accent + "55";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 4, y + 13);
        ctx.stroke();
      } else if (kind === "snow") {
        const x = ((h * cw + Math.sin(now / 1100 + i * 1.9) * 18) % cw + cw) % cw;
        const y = ((p * ch + now * 0.042 * speed) % (ch + 16)) - 8;
        ctx.fillStyle = `rgba(240, 250, 255, ${0.35 + h * 0.45})`;
        ctx.beginPath();
        ctx.arc(x, y, 1 + h * 1.7, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === "petals") {
        const x = ((h * cw + Math.sin(now / 1500 + i * 2.3) * 24 + now * 0.018 * speed) % cw + cw) % cw;
        const y = ((p * ch + now * 0.055 * speed) % (ch + 20)) - 10;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(now / 900 + i * 1.7);
        ctx.fillStyle = accent + "99";
        ctx.beginPath();
        ctx.ellipse(0, 0, 3.2, 1.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (kind === "embers") {
        const x = h * cw + Math.sin(now / 520 + i * 1.8) * 18;
        const y = ch - ((p * ch + now * 0.13 * speed) % (ch + 24));
        ctx.fillStyle = i % 3 === 0 ? "#ffe38a" : accent;
        ctx.globalAlpha = 0.35 + 0.4 * Math.abs(Math.sin(now / 380 + i));
        ctx.beginPath();
        ctx.arc(x, y, 1.2 + h * 1.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (kind === "fireflies") {
        const x = ((h * cw + Math.sin(now / 1700 + i * 2.6) * 34) % cw + cw) % cw;
        const y = ch * (0.28 + p * 0.5) + Math.cos(now / 1300 + i * 1.3) * 12;
        const glow = 0.22 + 0.5 * Math.abs(Math.sin(now / 620 + i * 2.1));
        const grad = ctx.createRadialGradient(x, y, 0, x, y, 8);
        grad.addColorStop(0, accent + "cc");
        grad.addColorStop(1, accent + "00");
        ctx.globalAlpha = glow;
        ctx.fillStyle = grad;
        ctx.fillRect(x - 8, y - 8, 16, 16);
        ctx.fillStyle = "#fff4bd";
        ctx.beginPath();
        ctx.arc(x, y, 1.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (kind === "leaves") {
        const x = ((h * cw + now * 0.05 * speed + Math.sin(now / 900 + i) * 22) % cw + cw) % cw;
        const y = ((p * ch + now * 0.07 * speed) % (ch + 20)) - 10;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(now / 500 + i);
        ctx.fillStyle = i % 2 ? accent + "99" : "rgba(222, 168, 82, 0.72)";
        ctx.beginPath();
        ctx.ellipse(0, 0, 4.2, 1.7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (kind === "fog") {
        if (i < 7) {
          const x = ((h * cw + now * 0.014 * speed) % (cw + 220)) - 110;
          const y = ch * (0.35 + p * 0.42);
          const grad = ctx.createRadialGradient(x, y, 0, x, y, 95);
          grad.addColorStop(0, "rgba(210, 206, 196, 0.16)");
          grad.addColorStop(1, "rgba(210, 206, 196, 0)");
          ctx.fillStyle = grad;
          ctx.fillRect(x - 95, y - 32, 190, 64);
        }
      } else if (kind === "ash") {
        const x = ((h * cw + Math.sin(now / 1000 + i) * 12) % cw + cw) % cw;
        const y = ((p * ch + now * 0.05 * speed) % (ch + 16)) - 8;
        ctx.fillStyle = `rgba(198, 188, 174, ${0.22 + h * 0.28})`;
        ctx.fillRect(x, y, 1.5 + h, 1.5 + h);
      } else if (kind === "stars") {
        const x = h * cw;
        const y = p * ch * 0.56;
        const twinkle = 0.25 + 0.65 * Math.abs(Math.sin(now / 760 + i * 2.4));
        ctx.fillStyle = i % 4 === 0 ? "#fff3b0" : "#dff6ff";
        ctx.globalAlpha = twinkle;
        ctx.fillRect(x, y, i % 5 === 0 ? 2.4 : 1.4, i % 5 === 0 ? 2.4 : 1.4);
        ctx.globalAlpha = 1;
      } else {
        const x = ((h * cw + now * 0.024 * speed) % (cw + 20)) - 10;
        const y = ((p * ch + Math.sin(now / 1600 + i) * 8) % ch + ch) % ch;
        ctx.fillStyle = accent + "55";
        ctx.beginPath();
        ctx.arc(x, y, 1 + h, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawGlow(x, y, radius, inner, outer) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, inner);
    glow.addColorStop(1, outer);
    ctx.fillStyle = glow;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  function drawSceneOverlay(now, cw, ch, sx, sy) {
    const scene = sceneState.scene;
    if (!scene) return;
    const fade = clamp01((now - sceneState.sceneChangedAt) / 650);
    if (fade <= 0) return;
    const accent = scene.accent || "#f2b75c";
    ctx.save();
    ctx.globalAlpha = fade * 0.72;

    const wash = ctx.createLinearGradient(0, 0, 0, ch);
    wash.addColorStop(0, scene.sky || "rgba(255, 210, 140, 0.12)");
    wash.addColorStop(0.48, scene.tint || "rgba(0,0,0,0)");
    wash.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, cw, ch);
    ctx.globalAlpha = fade;

    if (scene.theme === "ancient") {
      drawGlow(cw * 0.5, ch * 0.62, ch * 0.36, "rgba(255, 180, 86, 0.16)", "rgba(255, 120, 40, 0)");
    } else if (scene.theme === "empire") {
      drawGlow(cw * 0.2, ch * 0.42, ch * 0.24, "rgba(255, 164, 92, 0.15)", "rgba(255, 110, 50, 0)");
      drawGlow(cw * 0.8, ch * 0.42, ch * 0.24, "rgba(255, 164, 92, 0.15)", "rgba(255, 110, 50, 0)");
    } else if (scene.theme === "three_kingdoms") {
      drawGlow(cw * 0.5, ch * 0.58, ch * 0.34, "rgba(255, 156, 62, 0.16)", "rgba(255, 88, 36, 0)");
    } else if (scene.theme === "rivers") {
      ctx.strokeStyle = "rgba(190, 242, 244, 0.2)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 5; i++) {
        const y = ch * (0.64 + i * 0.045);
        ctx.beginPath();
        for (let x = 0; x <= cw; x += 18 * sx) {
          const yy = y + Math.sin(x / (40 * sx) + now / 900 + i) * 2 * sy;
          if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
    } else if (scene.theme === "tang") {
      for (const side of [0.12, 0.88]) {
        const x = cw * side;
        const y = ch * 0.2 + Math.sin(now / 1100 + side * 7) * 3;
        drawGlow(x, y, 26 * sx, "rgba(255, 198, 92, 0.42)", "rgba(255, 140, 42, 0)");
        ctx.fillStyle = "#ffc45d";
        ctx.beginPath();
        ctx.ellipse(x, y, 4.5 * sx, 6.5 * sy, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (scene.theme === "warring") {
      const lightning = Math.sin(now / 540) > 0.955;
      if (lightning) {
        ctx.strokeStyle = "rgba(224, 210, 255, 0.7)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cw * 0.7, 0);
        ctx.lineTo(cw * 0.66, ch * 0.17);
        ctx.lineTo(cw * 0.71, ch * 0.22);
        ctx.lineTo(cw * 0.65, ch * 0.38);
        ctx.stroke();
      }
      drawGlow(cw * 0.5, ch * 0.5, ch * 0.42, "rgba(120, 96, 196, 0.14)", "rgba(72, 52, 126, 0)");
    } else if (scene.theme === "song") {
      drawGlow(cw * 0.5, ch * 0.48, ch * 0.4, "rgba(142, 208, 187, 0.12)", "rgba(74, 132, 116, 0)");
    } else if (scene.theme === "ming") {
      ctx.strokeStyle = "rgba(170, 226, 246, 0.2)";
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 4; i++) {
        const y = ch * (0.7 + i * 0.055);
        ctx.beginPath();
        for (let x = 0; x <= cw; x += 22 * sx) {
          const yy = y + Math.sin(x / (52 * sx) + now / 780 + i * 1.2) * 3 * sy;
          if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
    } else if (scene.theme === "qing") {
      drawGlow(cw * 0.5, ch * 0.46, ch * 0.34, "rgba(224, 190, 144, 0.12)", "rgba(112, 82, 54, 0)");
    } else if (scene.theme === "awakening") {
      drawGlow(cw * 0.5, ch * 0.6, ch * 0.52, "rgba(255, 154, 108, 0.2)", "rgba(255, 60, 60, 0)");
      ctx.strokeStyle = "rgba(255, 190, 142, 0.12)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const angle = -Math.PI * 0.82 + i * 0.13;
        ctx.beginPath();
        ctx.moveTo(cw * 0.5, ch * 0.62);
        ctx.lineTo(cw * 0.5 + Math.cos(angle) * cw, ch * 0.62 + Math.sin(angle) * cw);
        ctx.stroke();
      }
    } else if (scene.theme === "imperial") {
      drawGlow(cw * 0.5, ch * 0.26, ch * 0.58, "rgba(255, 226, 132, 0.24)", "rgba(255, 190, 70, 0)");
      ctx.strokeStyle = "rgba(255, 224, 132, 0.14)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 7; i++) {
        const angle = Math.PI * 0.14 + i * (Math.PI * 0.72 / 6);
        ctx.beginPath();
        ctx.moveTo(cw * 0.5, ch * 0.28);
        ctx.lineTo(cw * 0.5 + Math.cos(angle) * cw, ch * 0.28 + Math.sin(angle) * cw);
        ctx.stroke();
      }
    } else {
      drawGlow(cw * 0.5, ch * 0.55, ch * 0.4, "rgba(255, 190, 110, 0.12)", "rgba(0,0,0,0)");
    }

    drawSceneBanner(18 * sx, 40 * sy, 24 * sx, 34 * sy, accent, scene.emblem, now, 1, sy);
    drawSceneBanner(cw - 42 * sx, 40 * sy, 24 * sx, 34 * sy, accent, scene.emblem, now, -1, sy);
    drawWeather(scene.weather, now, cw, ch, accent);
    ctx.restore();
  }

  function wait(ms) {
    const due = arenaTime() + ms;
    return new Promise(resolve => {
      let timer;
      function schedule() {
        clearTimeout(timer);
        timer = setTimeout(() => {
          rescheduleWait = null;
          resolve();
        }, Math.max(0, (due - arenaTime()) / speed));
      }
      rescheduleWait = schedule;
      schedule();
    });
  }

  function createSceneUnit(u) {
    const uid = [u.side, u.pos, u.id].join("-");
    const template = state.catalog.find(g => g.id === u.id);
    const coord = SLOT_COORDS[u.side]?.[u.pos] || { x: u.x, y: u.y };
    return {
      ...u, uid, ...coord,
      kit: u.kit || template?.kit,
      ultName: template?.skills.find(s => s.type === "ult")?.name,
      hp: u.stats.hp, maxHp: u.stats.hp, shield: 0, rage: u.startRage || 0,
      cc: { freeze: 0, stun: 0, silence: 0 },
      castAt: -Infinity, castDuration: 1, hitAt: -Infinity, hitDir: u.side === "ally" ? -1 : 1,
      targetUid: null, targetX: coord.x, targetY: coord.y,
      attackKind: (u.role ? u.role === "warrior" : !!u.isMinion) ? "melee" : "ranged",
      attackHeavy: false, deathAt: null,
    };
  }

  function setUnits(roster) {
    effects.clear();
    sceneState.shakeUntil = 0;
    sceneState.runStart = null;
    const units = {};
    for (const u of roster) {
      const unit = createSceneUnit(u);
      units[unit.uid] = unit;
    }
    sceneState.units = units;
    return units;
  }

  function setupSceneFromPreview() {
    if (!state || battlePlaying) return;
    const preview = arenaMode === "tower"
      ? state.towerPreview
      : (state.player.stageStuck ? state.farmPreview : state.stagePreview);
    setScene(preview.bg, preview.scene || null);
    const allies = state.formation.map((id, idx) => {
      const g = state.generals.find(g => g.id === id);
      return g && { ...g, side: "ally", pos: idx + 1 };
    }).filter(Boolean);
    setUnits([...allies, ...preview.enemies.map(e => ({ ...e, side: "enemy" }))]);
  }

  // 战斗回放进行中调整阵型时，原地同步我方站位（保留当前血量与战斗事件引用）。
  function syncFormationInScene() {
    if (!state) return;
    const units = sceneState.units;
    if (!units) return;
    const formation = state.formation || [];
    const wanted = new Set(formation.filter(Boolean));
    for (const [uid, unit] of Object.entries(units)) {
      if (unit.side === "ally" && !wanted.has(unit.id)) delete units[uid];
    }
    const genMap = Object.fromEntries(state.generals.map((g) => [g.id, g]));
    for (let slot = 1; slot <= 5; slot++) {
      const gid = formation[slot - 1];
      if (!gid) continue;
      const coord = SLOT_COORDS.ally[slot];
      if (!coord) continue;
      let unit = Object.values(units).find((u) => u.side === "ally" && u.id === gid);
      if (!unit) {
        const g = genMap[gid];
        if (!g) continue;
        unit = createSceneUnit({ ...g, side: "ally", pos: slot });
        units[unit.uid] = unit;
        continue;
      }
      if (unit.pos !== slot || unit.x !== coord.x || unit.y !== coord.y) {
        unit.pos = slot;
        unit.x = coord.x;
        unit.y = coord.y;
        unit.targetX = coord.x;
        unit.targetY = coord.y;
      }
    }
  }

  function drawUnitMotion(u, now, px, groundY, size, running, castT, moveX, sx, sy) {
    if (running) {
      const phase = (now - sceneState.runStart) / 85 + u.x * 0.04;
      for (let i = 0; i < 3; i++) {
        const t = ((phase / (Math.PI * 2) + i * 0.33) % 1 + 1) % 1;
        const x = px - 12 * sx - t * 28 * sx;
        ctx.fillStyle = `rgba(224, 190, 135, ${0.25 * (1 - t)})`;
        ctx.beginPath();
        ctx.ellipse(x, groundY + 2 * sy, (4 + 6 * t) * sx, (2 + 2 * t) * sy, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (u.attackKind === "melee" && castT >= 0.16 && castT <= 0.68) {
      const p = clamp01((castT - 0.16) / 0.52);
      const dir = Math.sign(moveX || (u.side === "ally" ? 1 : -1));
      const tailX = px - dir * size * (0.28 + 0.42 * p);
      ctx.strokeStyle = `rgba(255, 224, 160, ${0.26 * (1 - p)})`;
      ctx.lineWidth = Math.max(1, 2 * sx);
      for (let i = 0; i < 3; i++) {
        const yy = groundY - (8 + i * 7) * sy - p * 4 * sy;
        ctx.beginPath();
        ctx.moveTo(tailX - 12 * sx, yy);
        ctx.lineTo(tailX + 7 * sx, yy);
        ctx.stroke();
      }
    }
  }

  // 战场站位：我方朝右、敌方朝左。武将立绘原生朝右，怪物立绘原生朝左；
  // 以单位阵营为准，若立绘原生朝向与站位要求不一致则水平翻转，确保敌方使用武将立绘时也面向我方。
  function resolveUnitFacing(u) {
    const spritePath = String(u?.sprite || "");
    const nativeFacing = spritePath.includes("sprites/enemies/") ? -1 : 1;
    const desiredFacing = u?.side === "enemy" ? -1 : 1;
    return nativeFacing === desiredFacing ? 1 : -1;
  }

  function drawUnit(u, now, baseSize, sx, sy) {
    const depth = 0.90 + clamp01((u.y - 224) / 72) * 0.14;
    const size = u.size = Math.round(baseSize * depth * (u.visualScale || 1));
    const dir = u.side === "ally" ? 1 : -1;
    const runElapsed = sceneState.runStart !== null && u.side === "ally" ? now - sceneState.runStart : null;
    const running = runElapsed !== null && runElapsed >= 0;
    const runPhase = running ? runElapsed / 85 + u.x * 0.04 : 0;
    const runOffset = running ? Math.min(1, runElapsed / 850) * 46 : 0;
    const idle = now / 460 + u.x * 0.017 + u.y * 0.009;
    let air = 0;
    let moveX = 0;
    let moveY = 0;
    let tilt = 0;
    let scaleX = 1;
    let scaleY = 1;
    let alpha = 1;
    let rotExtra = 0;
    let ghost = 0;

    const breath = u.cc.freeze ? 0 : Math.sin(idle);
    let bob = breath * 1.4;
    scaleX *= 1 + breath * 0.012;
    scaleY *= 1 - breath * 0.008;
    if (running && !u.cc.freeze) {
      const stride = Math.sin(runPhase);
      const bounce = Math.abs(stride);
      bob = -bounce * 7;
      moveX += runOffset;
      tilt += 0.075 + stride * 0.035;
      scaleX *= 1 + bounce * 0.025;
      scaleY *= 1 - bounce * 0.02;
    }

    const castT = (now - u.castAt) / Math.max(1, u.castDuration);
    if (!u.cc.freeze && castT >= 0 && castT <= 1.25) {
      const tx = (u.targetX ?? u.x) - u.x;
      const ty = (u.targetY ?? u.y) - u.y;
      const heavy = u.attackHeavy ? 1 : 0;
      if (u.attackKind === "melee") {
        const reach = heavy ? 0.84 : 0.72;
        if (castT < 0.16) {
          const p = castT / 0.16;
          moveX -= Math.sign(tx || dir) * 7 * p;
          scaleX *= 1 + 0.05 * p;
          scaleY *= 1 - 0.05 * p;
          tilt -= 0.08 * p;
        } else if (castT < 0.62) {
          const p = (castT - 0.16) / 0.46;
          const ease = 1 - Math.pow(1 - p, 3);
          moveX += tx * reach * ease;
          moveY += ty * 0.55 * ease;
          air += Math.sin(Math.PI * p) * (heavy ? 32 : 19);
          tilt += dir * (0.12 + 0.12 * p + heavy * 0.05);
          scaleX *= 1 + 0.08 * Math.sin(Math.PI * p);
          scaleY *= 1 - 0.05 * Math.sin(Math.PI * p);
          ghost = Math.sin(Math.PI * p);
        } else if (castT < 0.78) {
          const p = (castT - 0.62) / 0.16;
          moveX += tx * reach;
          moveY += ty * 0.55;
          tilt += dir * (0.24 - 0.1 * p);
          scaleX *= 1.06 - 0.12 * p;
          scaleY *= 0.94 + 0.12 * p;
          air += 2 * (1 - p);
        } else {
          const p = clamp01((castT - 0.78) / 0.44);
          const back = Math.pow(1 - p, 2);
          moveX += tx * reach * back;
          moveY += ty * 0.55 * back;
          air += Math.sin(Math.PI * p) * 6 * back;
          tilt += dir * 0.14 * back;
        }
      } else if (castT < 0.42) {
        const p = castT / 0.42;
        const ease = 1 - Math.pow(1 - p, 2);
        air += (heavy ? 10 : 5) * ease;
        moveX -= dir * (heavy ? 5 : 2) * ease;
        tilt -= dir * 0.06 * ease;
        scaleX *= 1 + 0.03 * ease;
        scaleY *= 1 + 0.04 * ease;
      } else if (castT < 0.78) {
        const p = (castT - 0.42) / 0.36;
        const ease = Math.sin(Math.PI * p);
        air += (heavy ? 10 : 5) * (1 - p * 0.4);
        moveX += dir * (heavy ? 12 : 7) * ease;
        tilt += dir * 0.1 * ease;
        scaleX *= 1.03 - 0.05 * ease;
        scaleY *= 1.04 + 0.03 * ease;
      } else {
        const p = clamp01((castT - 0.78) / 0.36);
        const settle = Math.pow(1 - p, 2);
        air += (heavy ? 6 : 2) * settle;
        tilt += dir * 0.05 * settle;
      }
    }

    const hitT = Math.max(0, 1 - (now - u.hitAt) / 240);
    if (hitT > 0) {
      const push = Math.sin(hitT * Math.PI) * 11 + hitT * 5;
      moveX += (u.hitDir || -dir) * push * 0.55;
      air += hitT * 3;
      tilt += (u.hitDir || -dir) * 0.12 * hitT;
      scaleX *= 1 + 0.07 * hitT;
      scaleY *= 1 - 0.06 * hitT;
      ghost = Math.max(ghost, hitT * 0.4);
    }

    const fade = u.deathAt === null ? 0 : clamp01((now - u.deathAt) / 360);
    if (fade > 0) {
      alpha = 1 - fade;
      rotExtra = dir * fade * 1.35;
      moveY += fade * 8;
      scaleY *= 1 - fade * 0.12;
    }

    const basePx = u.x * sx + moveX * sx;
    const groundY = u.y * sy + 5 * sy + moveY * sy;
    const px = u.px = Math.round(basePx);
    const py = u.py = Math.round(groundY - size * 0.5 - (bob * sy - air * sy));
    const shadowScale = Math.max(0.45, 1 - air / 70);

    ctx.save();
    ctx.globalAlpha = Math.max(0, 0.42 * (1 - fade) * shadowScale);
    const shadow = ctx.createRadialGradient(px, groundY, 0, px, groundY, size * 0.36);
    shadow.addColorStop(0, "rgba(0,0,0,0.78)");
    shadow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(px, groundY, size * 0.34 * shadowScale, size * 0.105 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (alpha <= 0.01) return;

    drawUnitMotion(u, now, px, groundY, size, running, castT, moveX, sx, sy);

    if (u.side === "enemy" && (u.boss || u.rarity === "UR")) {
      ctx.save();
      ctx.globalAlpha = (0.28 + 0.12 * Math.sin(now / 300)) * alpha;
      ctx.strokeStyle = u.rarity === "UR" ? "#fbbf24" : "#c084fc";
      ctx.lineWidth = Math.max(1.2, 1.6 * sx);
      ctx.beginPath();
      ctx.ellipse(px, groundY, size * 0.42, size * 0.14, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const sp = loadImg(u.sprite);
    if (sp && sp.complete && sp.naturalWidth > 0) {
      const facing = resolveUnitFacing(u);
      let filter = u.filter || "";
      if (u.cc.freeze) filter = (filter ? filter + " " : "") + "hue-rotate(170deg) saturate(0.7) brightness(1.25)";
      if (hitT > 0.55) filter = (filter ? filter + " " : "") + "brightness(2.1)";

      if (ghost > 0.05 && !u.cc.freeze) {
        ctx.save();
        ctx.globalAlpha = alpha * ghost * 0.18;
        ctx.translate(px - moveX * sx * 0.28, py + 2 * sy);
        ctx.rotate(tilt * 0.6);
        ctx.scale(facing, 1);
        if (filter) ctx.filter = filter;
        ctx.drawImage(sp, -size / 2, -size / 2, size, size);
        ctx.restore();
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(px, py - fade * 10);
      ctx.rotate(tilt + rotExtra);
      ctx.scale(facing * scaleX, scaleY);
      if (filter) ctx.filter = filter;
      ctx.drawImage(sp, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
    if (u.deathAt === null) effects.status(u, now);
  }

  function drawVitals(u) {
    const cw = ctx.canvas.width;
    const bw = Math.max(46, Math.min(86, Math.round(u.size * 0.88)));
    const bx = Math.round(Math.max(4, Math.min(cw - bw - 4, u.px - bw / 2)));
    const nameH = 13;
    const hpH = 8;
    const mpH = 4;
    const panelH = nameH + hpH + mpH + 8;
    const top = Math.round(Math.max(4, u.py - u.size * 0.66 - panelH - 2));
    const nameY = top;
    const hpY = nameY + nameH;
    const mpY = hpY + hpH + 2;
    const hpRatio = clamp01(u.hp / Math.max(1, u.maxHp));
    const shieldRatio = clamp01(u.shield / Math.max(1, u.maxHp));
    const rageRatio = clamp01(u.rage / 100);
    const accent = u.side === "ally" ? "#38bdf8" : "#fb7185";
    const rarityColors = { UR: "#fbbf24", SSR: "#c084fc", SR: "#60a5fa", R: "#94a3b8" };

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 1;
    roundRectPath(bx - 2, hpY - 2, bw + 4, hpH + mpH + 7, 5);
    ctx.fillStyle = "rgba(8, 10, 18, 0.88)";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = accent + "99";
    ctx.lineWidth = 1;
    ctx.stroke();

    roundRectPath(bx, hpY, bw, hpH, 3);
    ctx.fillStyle = "rgba(0,0,0,0.68)";
    ctx.fill();
    const hpW = Math.round(bw * hpRatio);
    if (hpW > 0) {
      const hpGrad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      if (u.side === "ally") {
        hpGrad.addColorStop(0, "#15803d");
        hpGrad.addColorStop(0.55, "#22c55e");
        hpGrad.addColorStop(1, "#86efac");
      } else {
        hpGrad.addColorStop(0, "#b91c1c");
        hpGrad.addColorStop(0.55, "#ef4444");
        hpGrad.addColorStop(1, "#fda4af");
      }
      roundRectPath(bx, hpY, hpW, hpH, 3);
      ctx.fillStyle = hpGrad;
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.24)";
      ctx.fillRect(bx + 2, hpY + 1, Math.max(0, hpW - 4), 1);
    }
    if (u.shield > 0 && hpW < bw) {
      const shW = Math.min(bw - hpW, Math.round(bw * shieldRatio));
      if (shW > 0) {
        const shGrad = ctx.createLinearGradient(bx + hpW, 0, bx + hpW + shW, 0);
        shGrad.addColorStop(0, "#67e8f9");
        shGrad.addColorStop(1, "#fde68a");
        roundRectPath(bx + hpW, hpY, shW, hpH, 3);
        ctx.fillStyle = shGrad;
        ctx.fill();
      }
    }
    ctx.fillStyle = "rgba(0,0,0,0.38)";
    for (const ratio of [0.25, 0.5, 0.75]) {
      ctx.fillRect(Math.round(bx + bw * ratio), hpY + 1, 1, hpH - 2);
    }
    ctx.font = 'bold 7px "Microsoft YaHei", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(0,0,0,0.78)";
    const hpText = Math.round(hpRatio * 100) + "%";
    ctx.strokeText(hpText, bx + bw / 2, hpY + hpH / 2 + 0.5);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(hpText, bx + bw / 2, hpY + hpH / 2 + 0.5);

    roundRectPath(bx, mpY, bw, mpH, 2);
    ctx.fillStyle = "rgba(0,0,0,0.72)";
    ctx.fill();
    const mpW = Math.round(bw * rageRatio);
    if (mpW > 0) {
      const mpGrad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      mpGrad.addColorStop(0, "#1d4ed8");
      mpGrad.addColorStop(0.55, "#38bdf8");
      mpGrad.addColorStop(1, "#bae6fd");
      roundRectPath(bx, mpY, mpW, mpH, 2);
      ctx.fillStyle = mpGrad;
      ctx.fill();
    }
    if (u.rage >= 100) {
      ctx.strokeStyle = `rgba(165, 243, 252, ${0.55 + 0.35 * Math.sin(performance.now() / 150)})`;
      ctx.lineWidth = 1;
      roundRectPath(bx - 0.5, mpY - 0.5, bw + 1, mpH + 1, 2.5);
      ctx.stroke();
    }

    const label = u.name.length > 7 ? u.name.slice(0, 6) + "…" : u.name;
    ctx.font = `bold ${Math.max(9, Math.round(u.size * 0.16))}px "Microsoft YaHei", sans-serif`;
    const tw = ctx.measureText(label).width;
    const plateW = Math.min(bw + 30, tw + 18);
    const plateX = Math.round(bx + bw / 2 - plateW / 2);
    roundRectPath(plateX, nameY, plateW, nameH - 1, 4);
    ctx.fillStyle = "rgba(10, 10, 18, 0.8)";
    ctx.fill();
    ctx.fillStyle = rarityColors[u.rarity] || rarityColors.R;
    ctx.beginPath();
    ctx.arc(plateX + 6.5, nameY + (nameH - 1) / 2, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff8ef";
    ctx.fillText(label, plateX + 11, nameY + nameH / 2 - 0.5);
    ctx.restore();
  }

  function renderArenaFrame() {
    const now = arenaTime();
    const cw = canvas.width;
    const ch = canvas.height;
    const sx = cw / BASE_W;
    const sy = ch / BASE_H;
    const baseSize = Math.round(Math.min(cw / 9.2, ch / 4.7));
    const scroll = sceneState.runStart === null ? 0 : (now - sceneState.runStart) * 0.19;
    const bgImg = loadImg(sceneState.bg);
    if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
      drawCoverImage(bgImg, cw, ch, scroll);
    } else {
      ctx.fillStyle = "#1b141c";
      ctx.fillRect(0, 0, cw, ch);
    }
    drawSceneOverlay(now, cw, ch, sx, sy);
    ctx.save();
    const shake = Math.max(0, sceneState.shakeUntil - now) / 36;
    if (shake) ctx.translate(Math.sin(now * 0.11) * shake, Math.cos(now * 0.07) * shake * 0.6);
    const list = Object.values(sceneState.units).sort((a, b) => a.y - b.y);
    for (const u of list) drawUnit(u, now, baseSize, sx, sy);
    for (const u of list) if (u.deathAt === null) drawVitals(u);
    effects.paint(now);
    ctx.restore();
    requestAnimationFrame(renderArenaFrame);
  }
  requestAnimationFrame(renderArenaFrame);

  const statusNames = { freeze: "冰冻", stun: "眩晕", silence: "沉默", burn: "灼烧", poison: "中毒", bleed: "流血" };
  const dotKinds = new Set(["burn", "poison", "bleed"]);

  // Use actual hits in this action, excluding counterattacks and turn-start damage.
  function actionTargets(events, index, units, healing) {
    const source = units[events[index].source];
    const targets = new Set();
    for (let i = index + 1; i < events.length; i++) {
      const e = events[i];
      if (e.type === "action" || e.type === "round" || e.type === "skip") break;
      const target = units[e.target];
      if (!target) continue;
      if (healing && e.type === "heal" && target.side === source.side) targets.add(target);
      if (e.type === "dmg" && e.source === source.uid && !dotKinds.has(e.tag)) targets.add(target);
    }
    return [...targets];
  }

  function thaw(unit, now) {
    if (!unit.cc.freeze) return;
    unit.cc.freeze = 0;
    effects.flash(unit, "shatter", now, true);
  }

  function closeChestOverlay() {
    const overlay = $("chest-overlay");
    if (!overlay) return;
    overlay.classList.add("hidden");
    if (chestAutoCloseTimer) {
      clearTimeout(chestAutoCloseTimer);
      chestAutoCloseTimer = null;
    }
    const resolve = chestCloseResolver;
    chestCloseResolver = null;
    if (resolve) resolve();
  }

  function showChestReward(chest) {
    const overlay = $("chest-overlay");
    if (!overlay || !chest) return Promise.resolve();
    if (chestCloseResolver) closeChestOverlay();
    $("chest-icon").textContent = chest.kind === "golden" ? "🏆" : "🎁";
    $("chest-title").textContent = `${chest.era ? chest.era + " · " : ""}${chest.title} · 自动开启`;
    const rows = [];
    if (chest.emberCoin > 0) {
      rows.push(`<div class="chest-reward"><span>${COIN_ICON} 铜钱</span><b>+${fmtNum(chest.emberCoin)}</b></div>`);
    }
    if (chest.shard) {
      const shard = chest.shard;
      if (shard.convertedCoins) {
        rows.push(`<div class="chest-reward"><span>🧩 ${shard.name}碎片（已满星）</span><b>折算铜钱 +${fmtNum(shard.convertedCoins)}</b></div>`);
      } else {
        const amount = shard.amountGranted ?? shard.amount;
        rows.push(`<div class="chest-reward"><span>🧩 ${shard.name}碎片</span><b>×${fmtNum(amount)}</b>${shard.unlocked ? "<small>解锁新武将！</small>" : ""}</div>`);
      }
    }
    if (chest.torches?.length) {
      const counts = chest.torchCounts || {};
      for (const tier of [1, 2, 3]) {
        const count = counts[tier] || 0;
        if (!count) continue;
        const meta = TORCH_TIER_META[tier] || {};
        rows.push(`<div class="chest-reward chest-torch"><span>🔥 ${TORCH_TIER_NAMES[tier] || "火把"}</span><b>×${count}</b><small>攻击 +${meta.atkBonusPct ?? 0}% · ${meta.durationMinutes ?? 0} 分钟/支</small></div>`);
      }
    }
    $("chest-rewards").innerHTML = rows.join("");
    overlay.classList.remove("hidden");
    return new Promise((resolve) => {
      chestCloseResolver = resolve;
      chestAutoCloseTimer = setTimeout(() => closeChestOverlay(), 4200);
    });
  }

  if ($("chest-close-btn")) $("chest-close-btn").onclick = closeChestOverlay;

  async function playBattleReplay(
    battle,
    bg,
    title,
    { playRunForward = false, lootCoin = 0, scene = null, chestReward = null } = {}
  ) {
    battlePlaying = true;
    setScene(bg, scene);
    const units = setUnits(battle.initialUnits);
    const banner = $("battle-banner");
    banner.textContent = title;
    banner.classList.remove("hidden");
    let attackSource;
    let attackKind;
    let ultimate = false;
    for (const [index, ev] of battle.events.entries()) {
      const src = units[ev.source];
      const tgt = units[ev.target];
      const now = arenaTime();
      if (ev.type === "round") {
        banner.textContent = title + " · 第 " + ev.round + " / 15 回合";
        await wait(260);
      } else if (ev.type === "action" && src) {
        ultimate = ev.kind === "ult";
        attackSource = src;
        attackKind = ultimate ? effects.element(src) : "hit";
        const name = ultimate ? src.ultName || ev.name : null;
        const targets = actionTargets(battle.events, index, units, attackKind === "heal");
        const focus = targets[0]
          || Object.values(units).find((u) => u.side !== src.side && u.deathAt === null)
          || null;
        src.targetUid = focus?.uid || null;
        src.targetX = focus ? focus.x : src.x + (src.side === "ally" ? 80 : -80);
        src.targetY = focus ? focus.y : src.y;
        src.attackKind = (src.role ? src.role === "warrior" : !!src.isMinion) ? "melee" : "ranged";
        src.attackHeavy = ultimate;
        src.rage = ultimate ? 0 : Math.min(100, src.rage + 50);
        src.castAt = now;
        src.castDuration = ultimate ? 650 : 340;
        effects.cast(src, targets, attackKind, name, now, src.castDuration);
        await wait(src.castDuration);
        if (src.cc.silence) src.cc.silence--;
      } else if (ev.type === "dmg" && tgt) {
        const dot = dotKinds.has(ev.tag);
        const major = !dot && ultimate && attackSource === src;
        const kind = dot ? ev.tag : major ? attackKind : "hit";
        tgt.hp = ev.hp;
        tgt.shield = ev.shield ?? Math.max(0, tgt.shield - ev.val);
        if (!dot) {
          tgt.hitAt = now;
          tgt.rage = Math.min(100, tgt.rage + 20);
        }
        if (major || ev.crit) sceneState.shakeUntil = now + 130;
        effects.flash(tgt, kind, now, major || ev.crit);
        const prefix = dot ? statusNames[kind] + " " : ev.crit ? "暴击 " : "";
        const color = dot ? effects.colors[kind] : ev.crit ? "#ffdf62" : "#ff8980";
        effects.label(tgt, prefix + fmtNum(ev.val), color, now, ev.crit);
      } else if (ev.type === "heal" && tgt) {
        tgt.hp = ev.hp;
        effects.flash(tgt, "heal", now, true);
        effects.label(tgt, "+" + fmtNum(ev.val), effects.colors.heal, now);
      } else if (ev.type === "shield" && tgt) {
        tgt.shield = ev.shield;
        effects.flash(tgt, "shield", now, true);
        effects.label(tgt, "护盾 +" + fmtNum(ev.val), effects.colors.shield, now);
      } else if (ev.type === "cc" && tgt) {
        if (ev.kind === "freeze" && !tgt.cc.freeze) tgt.frozenAt = now;
        tgt.cc[ev.kind] = Math.max(tgt.cc[ev.kind], ev.turns);
        const kind = ev.kind === "freeze" ? "frost" : ev.kind;
        effects.flash(tgt, kind, now);
        effects.label(tgt, statusNames[ev.kind], effects.colors[kind], now);
      } else if (ev.type === "dot_apply" && tgt) {
        effects.label(tgt, statusNames[ev.kind], effects.colors[ev.kind], now);
      } else if (ev.type === "skip" && tgt) {
        await wait(tgt.cc.freeze ? 320 : 180);
        if (tgt.cc.freeze === 1) thaw(tgt, arenaTime());
        else if (tgt.cc.freeze) tgt.cc.freeze--;
        if (tgt.cc.stun) tgt.cc.stun--;
      } else if (ev.type === "death" && tgt) {
        tgt.deathAt = now;
        if (tgt.cc.freeze) thaw(tgt, now);
        else effects.flash(tgt, "down", now, true);
        await wait(180);
      } else if (ev.type === "skill" && src) {
        if (ev.name === "心魔狂暴" || ev.name === "背水逆袭") src.berserk = true;
        if (ev.name === "单骑救主") {
          thaw(src, now);
          src.cc.silence = src.cc.stun = 0;
        }
        const kind = ev.name === "遗计冰封" ? "frost" : src.berserk ? "fury" : "shield";
        const skillTargets = actionTargets(battle.events, index, units, false);
        const skillFocus = skillTargets[0] || null;
        src.targetUid = skillFocus?.uid || null;
        src.targetX = skillFocus ? skillFocus.x : src.x;
        src.targetY = skillFocus ? skillFocus.y : src.y;
        src.attackKind = (src.role ? src.role === "warrior" : !!src.isMinion) ? "melee" : "ranged";
        src.attackHeavy = true;
        src.castAt = now;
        src.castDuration = 420;
        effects.cast(src, skillTargets, kind, ev.name, now, 420);
        await wait(420);
      } else if (ev.type === "buff" && tgt) {
        effects.label(tgt, ev.tag, effects.colors.shield, now);
      } else if (ev.type === "rage_drain" && tgt) {
        tgt.rage = Math.max(0, tgt.rage - ev.val);
        effects.label(tgt, "减怒", effects.colors.shadow, now);
      }
    }

    if (battle.win && lootCoin > 0) {
      effects.label(null, "+" + fmtNum(lootCoin) + " 铜钱", "#fde047", arenaTime(), true);
    }
    if (battle.win && playRunForward) {
      banner.textContent = "🎉 过关！奔赴下一战…";
      sceneState.runStart = arenaTime();
      await wait(900);
      sceneState.runStart = null;
    } else if (!battle.win) {
      banner.textContent = "⚔️ 战败 · 转为挂机刷小怪赚铜钱";
      await wait(1200);
    } else {
      await wait(550);
    }
    banner.classList.add("hidden");
    if (battle.win && chestReward) {
      await showChestReward(chestReward);
    }
    battlePlaying = false;
  }

  // ==================== Continuous Always-On Idle Loop ====================
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function runIdleLoop() {
    if (idleLoopStarted) return;
    idleLoopStarted = true;

    while (true) {
      try {
        if (!state || battlePlaying) {
          await sleep(300);
          continue;
        }
        // The server has already settled the last battle. Reload before requesting another.
        if (pendingVersion && !(arenaMode === "stage" && pendingStageChallenge)) {
          reloadPage(pendingVersion);
          return;
        }

        if (arenaMode === "stage") {
          if (pendingStageChallenge > 0) {
            const attempts = pendingStageChallenge;
            pendingStageChallenge = 0;
            const res = await api("/api/battle/stage", "POST", { attempts });
            state = res.state;
            lastBattleResult = res.result.battle;
            renderAll();
            await playBattleReplay(
              res.result.battle,
              res.result.stageInfo.bg,
              res.result.stageInfo.title,
              {
                playRunForward: res.result.battle.win,
                lootCoin: res.result.rewardGranted?.emberCoin || 0,
                scene: res.result.stageInfo.scene || null,
                chestReward: res.result.chestReward || null,
              }
            );
            if (res.result.battle.win) {
              if (res.result.unlockedMap) {
                showToast(`🗺️ 解锁并切换新地图：【${res.result.unlockedMap.name}】！`);
              } else {
                showToast(`🎉 突破成功！进入第 ${state.player.mainStage} 关，恢复自动推图！`);
              }
            } else {
              showToast(`⚠️ 仍未击败第 ${state.player.mainStage} 关，继续挂机刷小怪赚铜钱！`);
            }
            renderAll();
            continue;
          }

          if (!state.player.stageStuck) {
            const res = await api("/api/battle/stage", "POST", { attempts: 1 });
            state = res.state;
            lastBattleResult = res.result.battle;
            renderAll();
            if (res.result.unlockedMap) {
              showToast(`🗺️ 突破第 ${res.result.unlockedMap.unlockStage} 关！解锁并切换地图【${res.result.unlockedMap.name}】`);
            }
            await playBattleReplay(
              res.result.battle,
              res.result.stageInfo.bg,
              res.result.stageInfo.title,
              {
                playRunForward: res.result.battle.win,
                lootCoin: res.result.rewardGranted?.emberCoin || 0,
                scene: res.result.stageInfo.scene || null,
                chestReward: res.result.chestReward || null,
              }
            );
            renderAll();
          } else {
            const res = await api("/api/battle/farm", "POST", {});
            state = res.state;
            lastBattleResult = res.result.battle;
            renderAll();
            await playBattleReplay(
              res.result.battle,
              res.result.farmInfo.bg,
              res.result.farmInfo.title,
              {
                playRunForward: true,
                lootCoin: res.result.rewardGranted?.emberCoin || 0,
                scene: res.result.farmInfo.scene || null,
              }
            );
            renderAll();
          }
        } else if (arenaMode === "tower") {
          if (towerAutoClimb) {
            const res = await api("/api/battle/tower", "POST", { attempts: 1 });
            state = res.state;
            lastBattleResult = res.result.battle;
            renderAll();
            await playBattleReplay(
              res.result.battle,
              res.result.towerInfo.bg,
              res.result.towerInfo.title,
              {
                playRunForward: res.result.battle.win,
                lootCoin: res.result.rewardGranted?.emberCoin || 0,
                scene: null,
              }
            );
            if (!res.result.battle.win) {
              towerAutoClimb = false;
              showToast(`🗼 通天燃塔 ${res.result.towerInfo.label} 遇阻，可调整站位或点「连试10次」`);
            }
            renderAll();
          } else {
            await sleep(250);
          }
        }
      } catch {
        await sleep(800);
      }
    }
  }

  // ==================== UI Rendering ====================
  function renderTopBar() {
    const p = state.player;
    $("today-burn-text").textContent = `今日已烧 ${fmtNum(state.daily.raw_tokens)} Token · 战力 ${fmtNum(state.teamPower)}`;

    const torchEl = $("torch-badge");
    const torchTotal = (p.torchBag || []).reduce((sum, item) => sum + (Number(item.count) || 0), 0);
    if (p.torch?.active) {
      const mins = Math.ceil(p.torch.remainMs / 60000);
      torchEl.textContent = `🔥 ${p.torch.name} +${p.torch.atkBonusPct}% · ${mins}分 · 行囊×${torchTotal}`;
      torchEl.classList.add("lit");
      canvasWrap?.classList.add("torch-lit");
    } else {
      torchEl.textContent = `🕯️ 火把未燃 · 行囊×${torchTotal}`;
      torchEl.classList.remove("lit");
      canvasWrap?.classList.remove("torch-lit");
    }
    torchEl.title = "点击打开火把行囊：主线全队攻击加成；每通过 50 关宝箱额外掉落 5 支随机等级火把";

    const heat = $("overheat-badge");
    heat.textContent = `🔥 ×${p.overheat.mult.toFixed(2)}`;
    heat.classList.toggle("hot", p.overheat.mult > 1.0);

    const fb = Math.min(30000, state.daily.effective_tokens);
    $("first-burn-label").textContent = `${fmtNum(fb)} / 30K`;
    $("first-burn-fill").style.width = `${Math.min(100, (fb / 30000) * 100)}%`;

    $("res-coin").textContent = fmtNum(p.emberCoin);
    $("res-spark").textContent = fmtNum(p.spark);

    const canAnyTeamUpgrade = state.generals.some(
      (g) => state.formation.includes(g.id) && (
        (g.canBreakthrough && p.emberCoin >= g.breakthroughCoinCost) ||
        (g.nextStarCost != null && Number.isFinite(Number(g.nextStarCost)) && Number(g.nextStarCost) > 0 && Number(g.shards) >= Number(g.nextStarCost))
      )
    );
    $("dot-team").classList.toggle("hidden", !canAnyTeamUpgrade);
    $("dot-recruit").classList.toggle("hidden", p.spark < 100);
    const ev = state.weeklyEvent;
    const canClaimWeek = ev.milestones.some((ms, i) => ev.progress >= ms.target && !ev.claimed.includes(i));
    $("dot-events").classList.toggle("hidden", !canClaimWeek);
    $("dot-weekly").classList.toggle("hidden", !canClaimWeek);

    const preview = arenaMode === "tower"
      ? state.towerPreview
      : (p.stageStuck ? state.farmPreview : state.stagePreview);
    $("arena-title").textContent = preview.title;
    const mapPill = $("arena-map-pill");
    if (mapPill) {
      mapPill.textContent = arenaMode === "tower" ? "🗼 通天燃塔大殿" : `🗺️ ${p.activeMapName || "虎牢关城前"}`;
    }

    const curStage = p.mainStage;
    const chapterBase = Math.floor((curStage - 1) / 10) * 10 + 1;
    let chHtml = "";
    for (let i = 0; i < 10; i++) {
      const sNum = chapterBase + i;
      const isBoss = i === 9;
      const cls = sNum < curStage ? "cleared" : sNum === curStage ? "current" : "";
      chHtml += `<div class="ch-node ${cls} ${isBoss ? "boss" : ""}">${isBoss ? `👑${sNum}` : sNum}</div>`;
    }
    $("chapter-track").innerHTML = chHtml;
    $("chapter-track").classList.toggle("hidden", arenaMode !== "stage");

    const storyPanel = $("story-panel");
    if (storyPanel) {
      const story = preview?.story;
      const scene = preview?.scene;
      const showStory = arenaMode === "stage" && !!story;
      storyPanel.classList.toggle("hidden", !showStory);
      if (showStory) {
        storyPanel.style.setProperty("--era-accent", scene?.accent || "#f59e0b");
        $("story-emblem").textContent = story.emblem || scene?.emblem || "史";
        $("story-era").textContent = `${story.era} · ${story.chapterTitle}`;
        $("story-progress").textContent = `第 ${story.beatNumber}/${story.totalBeats} 节 · 本关 ${story.beatProgress}/10`;
        $("story-beat").textContent = story.beatTitle;
        $("story-narrative").textContent = story.narrative;
        const nextChest = p.nextChestStage ?? (Math.ceil(p.mainStage / 10) * 10);
        const nextTorch = p.nextTorchChestStage ?? (Math.ceil(p.mainStage / 50) * 50);
        const toChest = Math.max(1, nextChest - p.mainStage + 1);
        const toTorch = Math.max(1, nextTorch - p.mainStage + 1);
        const hint = $("story-chest-hint");
        if (hint) {
          hint.textContent = `🎁 ${toChest}关 · 🔥 ${toTorch}关`;
          hint.title = `再通过 ${toChest} 关自动开启第 ${nextChest} 关阶段宝箱；再通过 ${toTorch} 关额外掉落 5 支随机等级火把（第 ${nextTorch} 关）`;
        }
      }
    }

    const inStage = arenaMode === "stage";
    const stuck = !!p.stageStuck;
    $("stuck-overlay-pill").classList.toggle("hidden", !(inStage && stuck));
    $("auto-status-pill").classList.toggle("hidden", !(inStage && !stuck));
    $("btn-challenge-boss").classList.toggle("hidden", !(inStage && stuck));
    $("btn-challenge-boss").textContent = `⚔️ 挑战第 ${curStage} 关`;
    $("btn-tower-auto").classList.toggle("hidden", inStage);
    $("btn-tower-auto").textContent = `🗼 自动连爬: ${towerAutoClimb ? "开" : "关"}`;
    $("btn-tower-auto").classList.toggle("active", towerAutoClimb);
    $("btn-tower-once").classList.toggle("hidden", inStage);
    $("btn-retry10").classList.toggle("hidden", inStage && !stuck);
    $("btn-back-stage").classList.toggle("hidden", inStage);

    const deployed = state.generals.filter((g) => state.formation.includes(g.id)).sort((a, b) => b.power - a.power);
    const mainC = deployed[0] || state.generals[0];
    if (mainC) {
      $("quick-c-img").src = "/" + mainC.sprite;
      $("quick-c-name").textContent = mainC.name;
      $("quick-c-lv").textContent = `Lv.${mainC.level} · 战力 ${fmtNum(mainC.power)}`;
      $("btn-quick-lv1").classList.toggle("hidden", mainC.canBreakthrough);
      $("btn-quick-lv10").classList.toggle("hidden", mainC.canBreakthrough);
      $("btn-quick-bt").classList.toggle("hidden", !mainC.canBreakthrough);
      $("btn-quick-lv1").dataset.gid = mainC.id;
      $("btn-quick-lv10").dataset.gid = mainC.id;
      $("btn-quick-bt").dataset.gid = mainC.id;
      $("btn-quick-bt").innerHTML = `突破(${COIN_ICON}${fmtNum(mainC.breakthroughCoinCost)})`;
    }
  }

  function renderTeamTab() {
    $("aura-badge").textContent = `${state.aura.label}${state.aura.atkPct ? ` (攻+${state.aura.atkPct}% 血+${state.aura.hpPct}%)` : ""}`;
    $("owned-count").textContent = state.generals.length;
    const genMap = Object.fromEntries(state.generals.map((g) => [g.id, g]));

    for (let slot = 1; slot <= 5; slot++) {
      const el = $(`slot-${slot}`);
      const gid = state.formation[slot - 1];
      const g = gid ? genMap[gid] : null;
      const renderKey = g ? `${g.id}|${g.level}|${g.starLabel}|${g.power}` : "empty";
      if (el.dataset.renderKey !== renderKey) {
        el.dataset.renderKey = renderKey;
        if (g) {
          el.innerHTML = `<img src="/${g.sprite}" alt="${g.name}"><div class="slot-info"><div class="gen-name">${g.name} <span class="muted">${g.starLabel}</span></div><div class="gen-meta">Lv.${g.level} · 战力 ${fmtNum(g.power)}</div></div><span class="slot-swap-badge" title="双击与其他已上阵武将互换站位">⇄</span>`;
        } else {
          el.innerHTML = `<div class="muted">${slot}号位（空位）</div>`;
        }
      }
      el.classList.toggle("occupied", !!g);
      el.classList.toggle("empty", !g);
      el.classList.toggle("selected", !!gid && selectedGeneralId === gid);
      el.title = g ? "单击查看武将信息，双击与已上阵武将交换站位" : "空阵位：点击下方武将后，在右侧面板上阵";
    }

    const starReadyCount = state.generals.filter((g) => (
      rosterSort.canStarUp
        ? rosterSort.canStarUp(g)
        : g.nextStarCost != null && Number.isFinite(Number(g.nextStarCost)) && Number(g.nextStarCost) > 0 && Number(g.shards) >= Number(g.nextStarCost)
    )).length;
    const starAllBtn = $("btn-starup-all");
    if (starAllBtn) {
      starAllBtn.disabled = starReadyCount === 0;
      starAllBtn.textContent = starReadyCount > 0 ? `⭐ 一键升星 (${starReadyCount})` : "⭐ 一键升星";
    }

    const sorted = rosterSort.sortByRarity(
      state.generals.filter((g) => rosterFilter === "all" || g.faction === rosterFilter),
      { byProgress: true }
    );

    $("owned-roster").innerHTML = sorted.map((g) => {
      const inTeam = state.formation.includes(g.id);
      const starReady = rosterSort.canStarUp
        ? rosterSort.canStarUp(g)
        : g.nextStarCost != null && Number.isFinite(Number(g.nextStarCost)) && Number(g.nextStarCost) > 0 && Number(g.shards) >= Number(g.nextStarCost);
      return `
        <div class="gen-card rarity-${g.rarity} ${selectedGeneralId === g.id ? "selected" : ""}" data-select-gen="${g.id}">
          ${starReady ? '<span class="star-ready-dot" title="碎片已足够升星"></span>' : ""}
          <img src="/${g.sprite}" alt="${g.name}">
          <div class="gen-name">${g.name}</div>
          <div class="gen-meta">${g.rarity} · Lv.${g.level}</div>
          <div class="gen-meta">${g.starLabel} · 碎${g.shards}${inTeam ? " · ✅出战" : ""}</div>
        </div>`;
    }).join("");

    renderInspector(genMap[selectedGeneralId] || sorted[0] || state.generals[0]);
  }

  function renderInspector(g) {
    const box = $("general-inspector");
    if (!g) { box.classList.add("hidden"); return; }
    selectedGeneralId = g.id;
    box.classList.remove("hidden");

    const formationIdx = state.formation.indexOf(g.id);

    const swapOpts = rosterSort.sortByRarity(
      state.generals.filter((x) => x.id !== g.id),
      { byProgress: true }
    )
      .map((x) => `<option value="${x.id}">${x.name} (${x.rarity} · Lv.${x.level})</option>`)
      .join("");

    const starCost = g.nextStarCost == null ? NaN : Number(g.nextStarCost);
    const canStar = Number.isFinite(starCost) && starCost > 0 && Number(g.shards) >= starCost;

    box.innerHTML = `
      <div class="inspector-head">
        <img src="/${g.sprite}" alt="${g.name}">
        <div style="flex:1">
          <div class="card-title" style="margin-bottom:2px">
            <span>${g.name} · <span class="muted">${g.title} (${FACTION_NAMES[g.faction]} / ${ROLE_NAMES[g.role]})</span></span>
            <span class="badge badge-gold">${g.rarity} · ${g.starLabel}</span>
          </div>
          <div class="muted">等级：<b>Lv.${g.level}</b> / 突破点 ${g.nextBreakthroughLevel}（无上限） · 战力 <b>${fmtNum(g.power)}</b></div>
          <div class="muted" style="margin-top:2px">“${g.quote}”</div>
        </div>
      </div>

      <div class="btn-row" style="margin-top:8px">
        ${formationIdx === -1 ? `<button class="btn btn-gold" id="btn-deploy" title="选择目标阵位上阵">⚔️ 上阵</button>` : ""}
        ${g.canBreakthrough
          ? `<button class="btn btn-fire" id="btn-bt">🔥 突破至 ${g.nextBreakthroughLevel}+ 级 (${COIN_ICON}${fmtNum(g.breakthroughCoinCost)})</button>`
          : `<button class="btn btn-primary" id="btn-lv1">升级 +1 (${COIN_ICON}${fmtNum(g.nextLevelCost)})</button>
             <button class="btn btn-gold" id="btn-lv10">+10</button>
             <button class="btn btn-gold" id="btn-lvcap">冲到突破</button>`}
        <button class="btn btn-accent" id="btn-starup" ${canStar ? "" : "disabled"}>⭐ 升星 (${fmtNum(g.shards)}/${Number.isFinite(starCost) && starCost > 0 ? fmtNum(starCost) : "—"})</button>
        <button class="btn btn-sm" id="btn-rebirth" title="100%全额退还已投入的铜钱">♻️ 无损重生</button>
      </div>

      ${swapOpts ? `
      <div class="wish-row" style="margin-top:6px">
        <span>无损等级继承互换：</span>
        <select id="swap-target">${swapOpts}</select>
        <button class="btn btn-sm" id="btn-swap">⇄ 互换养成进度</button>
      </div>` : ""}

      <div class="stats-grid">
        <div class="stat-cell"><span>生命</span><b>${fmtNum(g.stats.hp)}</b></div>
        <div class="stat-cell"><span>攻击</span><b>${fmtNum(g.stats.atk)}</b></div>
        <div class="stat-cell"><span>防御</span><b>${fmtNum(g.stats.def)}</b></div>
        <div class="stat-cell"><span>速度</span><b>${g.stats.spd}</b></div>
        <div class="stat-cell"><span>暴击</span><b>${g.stats.crit}%</b></div>
        <div class="stat-cell"><span>破甲</span><b>${g.stats.armorPen}%</b></div>
        <div class="stat-cell"><span>减伤</span><b>${g.stats.dmgRed}%</b></div>
        <div class="stat-cell"><span>控命</span><b>${g.stats.ctrlHit}%</b></div>
        <div class="stat-cell"><span>免控</span><b>${g.stats.ctrlRes}%</b></div>
      </div>

      <div class="card-title" style="margin-top:6px">
        <span>四件套神装（铜钱无限强化） & 火种淬炼</span>
        <button class="btn btn-sm btn-accent" id="btn-refine">✨ 淬炼词条 (${state.player.refineSparkCost}火种)</button>
      </div>
      <div class="refine-tags">
        ${g.refines.length
          ? g.refines.map((r) => `<span class="badge refine-${r.tier}">${r.name} +${r.val}${r.unit}</span>`).join("")
          : `<span class="muted">暂无淬炼词条（消耗 ${state.player.refineSparkCost} ✨火种可洗炼红词条）</span>`}
      </div>

      <div class="equip-grid">
        ${EQUIP_SLOTS.map((s) => `
          <div class="equip-box">
            <div><b>${s.name} Lv.${g.equips[s.id] || 1}</b><div class="muted">${s.stat}加成</div></div>
            <div class="btn-row">
              <button class="btn btn-sm" data-eq="${s.id}" data-steps="1">+1 (${COIN_ICON}${fmtNum(g.equipCosts[s.id])})</button>
              <button class="btn btn-sm" data-eq="${s.id}" data-steps="10">+10</button>
            </div>
          </div>`).join("")}
      </div>

      <div class="card-title" style="margin-top:6px">武将技能（1 / 100 / 300 / 700 级解锁）</div>
      <div class="skill-list">
        ${g.skills.map((sk) => {
          const unlocked = g.level >= sk.unlock;
          return `<div class="skill-item ${unlocked ? "" : "locked"}">
            <b>【${sk.name}】</b> <span class="badge">${unlocked ? "已激活" : `Lv.${sk.unlock} 解锁`}</span>
            <div class="muted">${sk.desc}</div>
          </div>`;
        }).join("")}
      </div>
    `;

    const bind = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
    bind("btn-deploy", () => openDeployModal(g.id));
    bind("btn-lv1", () => runAction("/api/general/upgrade", { id: g.id, steps: 1 }));
    bind("btn-lv10", () => runAction("/api/general/upgrade", { id: g.id, steps: 10 }));
    bind("btn-lvcap", () => runAction("/api/general/upgrade", { id: g.id, steps: "cap" }));
    bind("btn-bt", () => runAction("/api/general/breakthrough", { id: g.id }, `🔥 ${g.name} 突破成功！`));
    bind("btn-starup", () => runAction("/api/general/starup", { id: g.id }, `⭐ ${g.name} 升星成功！`));
    bind("btn-rebirth", () => runAction("/api/general/rebirth", { id: g.id }, `♻️ 已 100% 无损返还全部铜钱`));
    bind("btn-swap", () => runAction("/api/general/swap", { idA: g.id, idB: $("swap-target").value }, `⇄ 养成进度互换完成`));
    bind("btn-refine", () => runAction("/api/general/refine", { id: g.id }, `✨ 淬炼词条已更新！`));
    box.querySelectorAll("[data-eq]").forEach((btn) => {
      btn.onclick = () => runAction("/api/general/equip", { id: g.id, slot: btn.dataset.eq, steps: Number(btn.dataset.steps) });
    });
  }

  function slotRowLabel(slot) {
    return slot <= 2 ? "前排" : "后排";
  }

  async function applyFormationChange(gid, targetSlot) {
    if (!state) return null;
    const toIdx = Number(targetSlot) - 1;
    if (!Number.isInteger(toIdx) || toIdx < 0 || toIdx >= 5) return null;
    const genMap = Object.fromEntries(state.generals.map((g) => [g.id, g]));
    const g = genMap[gid];
    if (!g) return null;
    const formation = [...state.formation];
    const fromIdx = formation.indexOf(gid);
    const occupantId = formation[toIdx] || null;
    const occupant = occupantId ? genMap[occupantId] : null;
    if (fromIdx === toIdx) {
      showToast(`${g.name} 已在 ${targetSlot} 号位`);
      return null;
    }
    let message = "";
    if (fromIdx !== -1) {
      formation[toIdx] = gid;
      formation[fromIdx] = occupantId;
      message = occupant
        ? `🔄 ${g.name} 与 ${occupant.name} 已互换阵位，战斗站位已同步`
        : `🔄 ${g.name} 已移至 ${targetSlot} 号位，战斗站位已同步`;
    } else {
      formation[toIdx] = gid;
      message = occupant
        ? `⚔️ ${g.name} 已上阵 ${targetSlot} 号位，${occupant.name} 下阵`
        : `⚔️ ${g.name} 已上阵 ${targetSlot} 号位，战斗站位已同步`;
    }
    const res = await runAction("/api/formation", { slots: formation }, message);
    if (res) $("modal-overlay").classList.add("hidden");
    return res;
  }

  function openSlotSwapModal(sourceSlot) {
    if (!state) return;
    const genMap = Object.fromEntries(state.generals.map((g) => [g.id, g]));
    const sourceId = state.formation[sourceSlot - 1];
    const source = sourceId ? genMap[sourceId] : null;
    if (!source) {
      showToast(`⚠️ ${sourceSlot}号位为空，无法交换`);
      return;
    }
    selectedGeneralId = sourceId;
    const others = [];
    const empties = [];
    for (let slot = 1; slot <= 5; slot++) {
      if (slot === sourceSlot) continue;
      const gid = state.formation[slot - 1];
      if (gid && genMap[gid]) others.push({ slot, g: genMap[gid] });
      else empties.push(slot);
    }
    const cards = others.map(({ slot, g }) => `
      <button type="button" class="swap-card" data-swap-slot="${slot}">
        <img src="/${g.sprite}" alt="${g.name}">
        <div class="swap-card-body">
          <div class="swap-card-title">${g.name} <span class="badge">${g.rarity} · ${g.starLabel}</span></div>
          <div class="swap-card-meta">Lv.${g.level} · 战力 ${fmtNum(g.power)}</div>
          <div class="swap-card-slot">${slot}号位 · ${slotRowLabel(slot)}</div>
        </div>
        <span class="swap-card-arrow">⇄</span>
      </button>`).join("");
    const emptyBtns = empties.map((slot) =>
      `<button type="button" class="btn btn-sm" data-swap-slot="${slot}">移至 ${slot}号位 · ${slotRowLabel(slot)}（空）</button>`
    ).join("");
    openModal(`🔄 互换站位 · ${source.name}`, `
      <div class="swap-intro">
        <b>${source.name}</b> 当前在 <b>${sourceSlot}号位（${slotRowLabel(sourceSlot)}）</b>。选择另一名已上阵武将即可直接互换站位，无需先下阵再上阵。
      </div>
      ${others.length
        ? `<div class="swap-grid">${cards}</div>`
        : `<div class="hint">当前只有 1 名已上阵武将，暂无可交换对象。可先为其他武将上阵。</div>`}
      ${emptyBtns ? `<div class="swap-empty"><span class="muted">或移动到空阵位：</span><div class="btn-row">${emptyBtns}</div></div>` : ""}
    `);
    $("modal-body").querySelectorAll("[data-swap-slot]").forEach((btn) => {
      btn.onclick = () => applyFormationChange(sourceId, Number(btn.dataset.swapSlot));
    });
  }

  function openDeployModal(gid) {
    if (!state) return;
    const genMap = Object.fromEntries(state.generals.map((g) => [g.id, g]));
    const g = genMap[gid];
    if (!g) return;
    const rows = [];
    for (let slot = 1; slot <= 5; slot++) {
      const occupantId = state.formation[slot - 1];
      const occupant = occupantId ? genMap[occupantId] : null;
      const actionText = occupant ? `⚔️ 上阵并替换 ${occupant.name}` : `⚔️ 上阵到 ${slot}号位`;
      rows.push(`
        <button type="button" class="swap-card" data-deploy-slot="${slot}">
          ${occupant ? `<img src="/${occupant.sprite}" alt="${occupant.name}">` : `<div class="swap-empty-avatar">空</div>`}
          <div class="swap-card-body">
            <div class="swap-card-title">${slot}号位 · ${slotRowLabel(slot)}</div>
            <div class="swap-card-meta">${occupant ? `${occupant.name} · ${occupant.rarity} ${occupant.starLabel} · Lv.${occupant.level} · 战力 ${fmtNum(occupant.power)}` : "空阵位"}</div>
            <div class="swap-card-slot">${actionText}</div>
          </div>
          <span class="swap-card-arrow">›</span>
        </button>`);
    }
    openModal(`⚔️ 选择上阵阵位 · ${g.name}`, `
      <div class="swap-intro">
        <b>${g.name}</b> 尚未上阵，请选择目标阵位（若该阵位已有武将会被替换下阵）：
      </div>
      <div class="swap-grid">${rows.join("")}</div>
    `);
    $("modal-body").querySelectorAll("[data-deploy-slot]").forEach((btn) => {
      btn.onclick = () => applyFormationChange(gid, Number(btn.dataset.deploySlot));
    });
  }

  function renderRecruitTab() {
    const p = state.player;
    $("pity-ssr").textContent = `${p.pitySsr} / 50`;
    $("pity-ur").textContent = `${p.pityUr} / 100`;

    const urs = state.catalog.filter((g) => g.rarity === "UR");
    const ssrs = state.catalog.filter((g) => g.rarity === "SSR");
    $("wish-ur").innerHTML = urs.map((g) => `<option value="${g.id}" ${p.wishlist.ur === g.id ? "selected" : ""}>${g.name} (${FACTION_NAMES[g.faction]})</option>`).join("");
    const ssrOpts = (sel) => ssrs.map((g) => `<option value="${g.id}" ${sel === g.id ? "selected" : ""}>${g.name} (${FACTION_NAMES[g.faction]})</option>`).join("");
    $("wish-ssr-1").innerHTML = ssrOpts(p.wishlist.ssr?.[0]);
    $("wish-ssr-2").innerHTML = ssrOpts(p.wishlist.ssr?.[1]);

    const pullAllBtn = $("btn-pull-all");
    if (pullAllBtn) {
      const maxAll = 1000;
      const tens = Math.min(Math.floor(maxAll / 10), Math.floor(p.spark / 950));
      const rem = p.spark - tens * 950;
      const singles = Math.min(maxAll - tens * 10, Math.floor(rem / 100));
      const total = tens * 10 + singles;
      const cost = tens * 950 + singles * 100;
      pullAllBtn.disabled = total <= 0;
      pullAllBtn.textContent = total > 0
        ? `⚡ 一次抽完 (${total}抽 · ${fmtNum(cost)}✨)`
        : "⚡ 一次抽完 (火种不足)";
    }
  }

  function renderTowerTab() {
    const t = state.towerPreview;
    $("tower-heading").textContent = t.title;
    $("tower-affix-badge").textContent = t.affix.name;
    $("tower-affix-desc").textContent = `环境词缀：${t.affix.desc}`;
    $("tower-enemies").innerHTML = t.enemies.map((e) => `
      <div class="enemy-chip">
        <img src="/${e.sprite}" alt="${e.name}">
        <div><b>${e.name}</b> <span class="muted">Lv.${e.level}</span></div>
      </div>`).join("");

    const r = t.reward;
    $("tower-reward-preview").innerHTML = `<div class="hint">首通奖励：${COIN_ICON}铜钱 +${fmtNum(r.emberCoin)}${r.bonusShards ? ` · 🧩随机武将碎片 +${r.bonusShards}` : ""}</div>`;

    const baseFloor = (t.towerNum - 1) * 10 + 1;
    let ladderHtml = "";
    for (let i = 0; i < 10; i++) {
      const f = baseFloor + i;
      const cls = f < state.player.towerFloor ? "done" : f === state.player.towerFloor ? "current" : "";
      ladderHtml += `<div class="tower-node ${cls}">${t.towerNum}-${i + 1}${i === 9 ? " 👑" : i === 4 ? " ⭐" : ""}</div>`;
    }
    $("tower-ladder").innerHTML = ladderHtml;
  }

  function renderCodexTab() {
    $("codex-unlocked-cnt").textContent = state.generals.length;
    $("codex-bonus-text").textContent = `图鉴全属性 +${state.codexBonusPct}%`;
    const maps = state.maps || [];
    const unlockedMaps = maps.filter((m) => m.unlocked).length;
    if ($("codex-map-cnt")) $("codex-map-cnt").textContent = unlockedMaps;

    document.querySelectorAll("[data-codex-sub]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.codexSub === codexSubTab);
    });
    $("codex-generals-view").classList.toggle("hidden", codexSubTab !== "generals");
    $("codex-maps-view").classList.toggle("hidden", codexSubTab !== "maps");

    const ownedMap = Object.fromEntries(state.generals.map((g) => [g.id, g]));
    const list = rosterSort.sortByRarity(
      state.catalog
        .filter((g) =>
          (codexFactionFilter === "all" || g.faction === codexFactionFilter) &&
          (codexRarityFilter === "all" || g.rarity === codexRarityFilter)
        )
        .map((g) => ({
          ...g,
          star: ownedMap[g.id]?.star || 0,
          level: ownedMap[g.id]?.level || 0,
          power: ownedMap[g.id]?.power || 0,
        })),
      { byProgress: true }
    );

    $("codex-grid").innerHTML = list.map((tpl) => {
      const own = ownedMap[tpl.id];
      const active = selectedCodexGeneralId ? selectedCodexGeneralId === tpl.id : list[0]?.id === tpl.id;
      return `
        <div class="gen-card rarity-${tpl.rarity} ${own ? "" : "locked"} ${active ? "selected" : ""}" data-codex-gen="${tpl.id}">
          <img src="/${tpl.sprite}" alt="${tpl.name}">
          <div class="gen-name">${tpl.name}</div>
          <div class="gen-meta">${tpl.rarity} · ${FACTION_NAMES[tpl.faction]}</div>
          <div class="gen-meta">${own ? `${own.starLabel} · 碎${own.shards}` : "未解锁"}</div>
        </div>`;
    }).join("");

    $("map-codex-grid").innerHTML = maps.map((m) => `
      <div class="map-card ${m.active ? "active" : ""} ${m.unlocked ? "" : "locked"}" data-codex-map="${m.id}">
        <img class="map-thumb" src="/${m.bg}" alt="${m.name}">
        <div class="map-card-body">
          <div class="map-card-head">
            <span>${m.name}</span>
            <span class="badge ${m.active ? "badge-gold" : ""}">${m.unlocked ? (m.active ? "使用中" : `第${m.unlockStage}关解锁`) : `🔒 第${m.unlockStage}关`}</span>
          </div>
          <div class="map-card-desc">${m.region} · ${m.desc}</div>
          <button class="btn btn-sm ${m.active ? "btn-gold" : m.unlocked ? "btn-primary" : ""}"
            data-select-map="${m.id}" ${!m.unlocked || m.active ? "disabled" : ""}>
            ${m.active ? "当前战场" : m.unlocked ? "切换至此地图" : `需到达第 ${m.unlockStage} 关`}
          </button>
        </div>
      </div>`).join("");

    renderCodexDetail(list, ownedMap, maps);
  }

  function renderCodexDetail(filteredGenerals, ownedMap, maps) {
    const box = $("codex-detail");
    if (!box) return;
    if (codexSubTab === "maps") {
      const m = maps.find((x) => x.id === selectedCodexMapId) || maps.find((x) => x.active) || maps[0];
      if (!m) return;
      selectedCodexMapId = m.id;
      const starCost = g.nextStarCost == null ? NaN : Number(g.nextStarCost);
    const canStar = Number.isFinite(starCost) && starCost > 0 && Number(g.shards) >= starCost;

    box.innerHTML = `
        <div class="card-title">
          <span>🗺️ ${m.name} · <span class="muted">${m.region}</span></span>
          <span class="badge ${m.active ? "badge-gold" : ""}">${m.active ? "当前使用中" : m.unlocked ? `第 ${m.unlockStage} 关已解锁` : `🔒 第 ${m.unlockStage} 关解锁`}</span>
        </div>
        <img class="codex-detail-map-img" src="/${m.bg}" alt="${m.name}">
        <div class="hint" style="margin-bottom:10px">${m.desc}</div>
        <div class="btn-row">
          <button class="btn ${m.active ? "btn-gold" : m.unlocked ? "btn-primary" : ""}" id="btn-codex-detail-map" ${!m.unlocked || m.active ? "disabled" : ""}>
            ${m.active ? "当前正使用此战场" : m.unlocked ? "⚔️ 切换为此战场地图" : `需推图至第 ${m.unlockStage} 关`}
          </button>
        </div>
      `;
      const btn = $("btn-codex-detail-map");
      if (btn && !btn.disabled) {
        btn.onclick = async () => {
          const res = await runAction("/api/map/select", { mapId: m.id });
          if (res?.result?.map) {
            if (arenaMode === "stage") setupSceneFromPreview();
            showToast(`🗺️ 已切换战场地图：【${res.result.map.name}】`);
          }
        };
      }
      return;
    }

    const tpl = state.catalog.find((g) => g.id === selectedCodexGeneralId) || filteredGenerals[0] || state.catalog[0];
    if (!tpl) return;
    selectedCodexGeneralId = tpl.id;
    const own = ownedMap[tpl.id];
    const starCost = g.nextStarCost == null ? NaN : Number(g.nextStarCost);
    const canStar = Number.isFinite(starCost) && starCost > 0 && Number(g.shards) >= starCost;

    box.innerHTML = `
      <div class="inspector-head">
        <img src="/${tpl.sprite}" alt="${tpl.name}">
        <div style="flex:1">
          <div class="card-title" style="margin-bottom:2px">
            <span>${tpl.name} · <span class="muted">${tpl.title} (${FACTION_NAMES[tpl.faction]} / ${ROLE_NAMES[tpl.role]})</span></span>
            <span class="badge badge-gold">${tpl.rarity}</span>
          </div>
          <div class="muted">${own ? `已拥有 · Lv.${own.level} · ${own.starLabel} · 碎片 ${own.shards}` : "尚未拥有（可通过点将台或燃塔碎片解锁）"}</div>
          <div class="muted" style="margin-top:2px">“${tpl.quote}”</div>
        </div>
      </div>
      <div class="stats-grid">
        <div class="stat-cell"><span>基础生命</span><b>${fmtNum(tpl.base.hp)}</b></div>
        <div class="stat-cell"><span>基础攻击</span><b>${fmtNum(tpl.base.atk)}</b></div>
        <div class="stat-cell"><span>基础防御</span><b>${fmtNum(tpl.base.def)}</b></div>
        <div class="stat-cell"><span>速度</span><b>${tpl.base.spd}</b></div>
        <div class="stat-cell"><span>暴击</span><b>${tpl.base.crit}%</b></div>
        <div class="stat-cell"><span>破甲</span><b>${tpl.base.armorPen}%</b></div>
      </div>
      <div class="card-title" style="margin-top:6px">武将技能档案</div>
      <div class="skill-list">
        ${tpl.skills.map((s) => `<div class="skill-item"><b>【${s.name}】</b> <span class="badge">Lv.${s.unlock}</span><div class="muted">${s.desc}</div></div>`).join("")}
      </div>
    `;
  }

  const usage = createUsageLedger(api, openModal);

  function renderEventsTab() {
    const ev = state.weeklyEvent;
    $("weekly-title").textContent = ev.name;
    $("weekly-progress").textContent = `当前进度: ${fmtNum(ev.progress)}`;
    $("weekly-desc").textContent = ev.desc;
    $("weekly-milestones").innerHTML = ev.milestones.map((ms, idx) => {
      const claimed = ev.claimed.includes(idx);
      const ready = ev.progress >= ms.target && !claimed;
      const rwText = ms.reward.emberCoin ? `${COIN_ICON}铜钱 +${fmtNum(ms.reward.emberCoin)}` : `✨火种 +${ms.reward.spark}`;
      return `
        <div class="ms-row">
          <div><b>${ms.label}</b> <span class="muted">(${rwText})</span></div>
          <button class="btn btn-sm ${ready ? "btn-gold" : ""}" data-claim-week="${idx}" ${ready ? "" : "disabled"}>
            ${claimed ? "已领取" : ready ? "领取" : "未达成"}
          </button>
        </div>`;
    }).join("");

    usage.update(state);

    $("save-path-info").textContent = `存档数据库：${state.dbPath}`;
  }

  function gmEscape(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[ch]));
  }

  function gmInt(id, label) {
    const raw = String($(id)?.value ?? "").trim();
    const value = Number(raw);
    if (!raw || !Number.isFinite(value)) throw new Error(`${label} 不能为空`);
    return value;
  }

  function selectedGmGeneral() {
    if (!gmState) return null;
    return gmState.generals.find((g) => g.id === selectedGmGeneralId) || gmState.generals[0] || null;
  }

  function renderGmGeneralEditor() {
    if (!gmState) return;
    const g = selectedGmGeneral();
    if (!g) return;
    selectedGmGeneralId = g.id;
    $("gm-general-select").value = g.id;
    $("gm-general-meta").textContent = `${g.rarity} · ${FACTION_NAMES[g.faction] || g.faction} · ${g.owned ? `已拥有 · Lv.${fmtNum(g.level)}` : "未拥有（保存后解锁）"}`;
    $("gm-g-level").value = g.level;
    $("gm-g-tier").value = g.breakthroughTier;
    $("gm-g-star").value = g.star;
    $("gm-g-shards").value = g.shards;
    for (const slot of ["weapon", "helmet", "armor", "core"]) {
      $(`gm-g-${slot}`).value = g.equips?.[slot] ?? 1;
    }
    $("gm-general-cap").textContent = `当前突破上限：Lv.${fmtNum(g.nextBreakthroughLevel)}（${g.owned ? "已拥有" : "未解锁"}）`;
  }

  function renderGmTab() {
    if (!gmState || !$("tab-gm")) return;
    const p = gmState.player;
    const limits = gmState.limits || {};
    $("gm-player-summary").textContent = `累计 ${fmtNum(p.totalRawTokens)} Token · ${fmtNum(p.totalRequests)} 次请求`;
    $("gm-p-coin").value = p.emberCoin;
    $("gm-p-spark").value = p.spark;
    $("gm-p-stage").value = p.mainStage;
    $("gm-p-tower").value = p.towerFloor;
    $("gm-p-pity-ssr").value = p.pitySsr;
    $("gm-p-pity-ur").value = p.pityUr;
    $("gm-p-farm").value = p.farmKills;
    $("gm-p-combo").value = p.comboCount;
    $("gm-p-torch-tier").value = String(Math.max(0, Math.min(3, p.torchTier || 0)));
    $("gm-p-torch-min").value = Math.max(0, Math.ceil((p.torchRemainingSeconds || 0) / 60));
    $("gm-p-stuck").checked = !!p.stageStuck;

    const maxAttrs = {
      "gm-p-coin": limits.maxResource,
      "gm-p-spark": limits.maxResource,
      "gm-p-stage": limits.maxStage,
      "gm-p-tower": limits.maxTowerFloor,
      "gm-p-pity-ssr": limits.maxPity,
      "gm-p-pity-ur": limits.maxPity,
      "gm-p-farm": limits.maxKills,
      "gm-p-combo": limits.maxCombo,
      "gm-g-level": limits.maxGeneralLevel,
      "gm-g-tier": limits.maxBreakthroughTier,
      "gm-g-star": limits.maxStar,
      "gm-g-shards": limits.maxShards,
      "gm-g-weapon": limits.maxEquipLevel,
      "gm-g-helmet": limits.maxEquipLevel,
      "gm-g-armor": limits.maxEquipLevel,
      "gm-g-core": limits.maxEquipLevel,
    };
    for (const [id, max] of Object.entries(maxAttrs)) {
      if (max !== undefined && $(id)) $(id).max = String(max);
    }

    $("gm-p-map").innerHTML = gmState.maps.map((m) => (
      `<option value="${gmEscape(m.id)}">${gmEscape(m.name)}（需主线 ${m.unlockStage} 关）</option>`
    )).join("");
    $("gm-p-map").value = p.activeMapId;

    $("gm-general-select").innerHTML = gmState.generals.map((g) => (
      `<option value="${gmEscape(g.id)}">${g.owned ? "✓" : "○"} ${gmEscape(g.name)} · ${gmEscape(g.rarity)}${g.owned ? ` · Lv.${g.level}` : ""}</option>`
    )).join("");
    if (!selectedGmGeneralId || !gmState.generals.some((g) => g.id === selectedGmGeneralId)) {
      selectedGmGeneralId = (gmState.generals.find((g) => g.owned) || gmState.generals[0])?.id || null;
    }
    renderGmGeneralEditor();

    const owned = gmState.generals.filter((g) => g.owned);
    for (let slot = 1; slot <= 5; slot++) {
      const select = $(`gm-form-slot-${slot}`);
      select.innerHTML = `<option value="">（空）</option>${owned.map((g) => (
        `<option value="${gmEscape(g.id)}">${gmEscape(g.name)} · Lv.${g.level}</option>`
      )).join("")}`;
      select.value = gmState.formation?.[slot - 1] || "";
    }

    const weekly = gmState.weekly;
    const target = Math.max(...weekly.milestones.map((m) => m.target));
    $("gm-weekly-name").textContent = `${weekly.name} · 当前目标 ${fmtNum(target)}`;
    $("gm-w-combat").value = weekly.combatWins;
    $("gm-w-recruit").value = weekly.recruitCount;
    $("gm-w-burn").value = weekly.burnedTokens;
    if (!gmResetConfirmArm) $("gm-reset-save-btn").textContent = "重置游戏存档（点两次确认）";
  }

  async function refreshGmState(notify = false) {
    try {
      const res = await gmApi("/api/gm/state");
      gmState = res.gm;
      renderGmTab();
      if (notify) showToast("已刷新 GM 调试数据");
      return true;
    } catch (e) {
      showToast("⚠️ GM 后台加载失败：" + e.message);
      return false;
    }
  }

  async function gmAction(action, payload = {}, okToast = null) {
    try {
      const res = await gmApi("/api/gm/action", "POST", { action, payload });
      gmState = res.gm;
      state = res.state;
      renderAll();
      renderGmTab();
      if (okToast) showToast(okToast);
      return res;
    } catch (e) {
      showToast("⚠️ GM 操作失败：" + e.message);
      return null;
    }
  }

  async function gmTry(fn) {
    try {
      await fn();
    } catch (e) {
      showToast("⚠️ " + e.message);
    }
  }

  function renderAll() {
    if (!state) return;
    renderTopBar();
    renderTeamTab();
    renderRecruitTab();
    renderTowerTab();
    renderCodexTab();
    renderEventsTab();
    setupSceneFromPreview();
    syncFormationInScene();
  }

  function reloadPage(version) {
    qs.set("v", version);
    if (state) {
      qs.set("tab", document.querySelector(".nav-tab.active").dataset.tab);
      qs.set("arena", towerAutoClimb && arenaMode === "tower" ? "climb" : arenaMode);
      qs.set("speed", String(speed));
    }
    location.replace(location.pathname + "?" + qs.toString());
  }

  async function refreshState() {
    const duringReplay = battlePlaying;
    try {
      const data = await api("/api/state");
      if (PAGE_ASSET_VER && PAGE_ASSET_VER !== "__ASSET_VER__" && data.assetVersion && data.assetVersion !== PAGE_ASSET_VER) {
        if (idleLoopStarted) pendingVersion = data.assetVersion;
        else reloadPage(data.assetVersion);
        return;
      }
      // Check the version even during continuous autoplay, but never replace a live replay's snapshot.
      if (duringReplay || battlePlaying) return;
      // A direct ledger link can be open alongside Magpie without running a second battle loop.
      if (ledgerOnly) {
        usage.update(data);
        if (!$("tab-events").classList.contains("active")) openMainTab("events");
        return;
      }
      state = data;
      renderAll();
      if (!idleLoopStarted) {
        if (["tower", "climb"].includes(qs.get("arena"))) {
          towerAutoClimb = qs.get("arena") === "climb";
          $("mode-tower-btn").click();
        }
        const tab = qs.get("tab");
        if (tab && $("tab-" + tab)?.classList.contains("panel")) openMainTab(tab);
        runIdleLoop();
      }
    } catch (e) {
      showToast("⚠️ 连接战局服务失败：" + (e?.message ?? e));
    }
  }

  async function runAction(path, body, okToast = null) {
    try {
      const res = await api(path, "POST", body);
      state = res.state;
      renderAll();
      if (okToast) showToast(okToast);
      return res;
    } catch (e) {
      showToast("⚠️ " + e.message);
      return null;
    }
  }

  async function triggerSingleTower(attempts = 1) {
    if (battlePlaying && towerAutoClimb) return;
    try {
      const res = await api("/api/battle/tower", "POST", { attempts });
      state = res.state;
      lastBattleResult = res.result.battle;
      renderAll();
      if (!battlePlaying) {
        await playBattleReplay(res.result.battle, res.result.towerInfo.bg, res.result.towerInfo.title, {
          playRunForward: res.result.battle.win,
          lootCoin: res.result.rewardGranted?.emberCoin || 0,
          scene: null,
        });
      }
      renderAll();
      if (res.result.battle.win) {
        const sh = res.result.rewardGranted?.shardLoot?.map((s) => `${s.name}×${s.amt}`).join("") || "";
        showToast(`🗼 通关 ${res.result.towerInfo.label}！铜钱 +${fmtNum(res.result.rewardGranted.emberCoin)}${sh ? ` 🧩${sh}` : ""}`);
      }
    } catch (e) {
      showToast("⚠️ " + e.message);
    }
  }

  function openTorchBagModal() {
    if (!state) return;
    const p = state.player;
    const bag = Array.isArray(p.torchBag) && p.torchBag.length
      ? p.torchBag
      : [1, 2, 3].map((tier) => ({
          tier,
          name: TORCH_TIER_NAMES[tier],
          count: p.torchInventory?.[tier] || 0,
          atkBonusPct: TORCH_TIER_META[tier].atkBonusPct,
          durationMinutes: TORCH_TIER_META[tier].durationMinutes,
        }));
    const activeHtml = p.torch?.active
      ? `<div class="hint">当前已点燃：<b>🔥 ${p.torch.name}</b> · 主线攻击 +${p.torch.atkBonusPct}% · 剩余约 ${Math.ceil(p.torch.remainMs / 60000)} 分钟</div>`
      : `<div class="hint">当前未点燃火把。点燃后主线全队获得攻击加成；使用同等级或高等级火把会保留最高等级并叠加时长（上限 4 小时）。</div>`;
    const rows = bag.map((item) => {
      const count = Number(item.count) || 0;
      const meta = TORCH_TIER_META[item.tier] || {};
      const atk = item.atkBonusPct ?? meta.atkBonusPct ?? 0;
      const mins = item.durationMinutes ?? meta.durationMinutes ?? 0;
      return `
        <div class="torch-bag-row">
          <div>
            <b>🔥 ${item.name || TORCH_TIER_NAMES[item.tier] || "火把"}</b>
            <span class="muted">×${count}</span>
            <div class="muted">主线攻击 +${atk}% · 单支持续 ${mins} 分钟</div>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-sm ${count > 0 ? "btn-fire" : ""}" data-use-torch="${item.tier}" ${count > 0 ? "" : "disabled"}>
              ${count > 0 ? "点燃 / 延长" : "暂无"}
            </button>
          </div>
        </div>`;
    }).join("");
    openModal("🔥 火把行囊", `
      ${activeHtml}
      <div class="torch-bag-list">${rows}</div>
      <div class="hint" style="margin-top:9px">火把来源：主线每通过 50 关，自动开启的宝箱额外掉落 5 支随机等级火把（1级60% / 2级30% / 3级10%）。</div>
    `);
    $("modal-body").querySelectorAll("[data-use-torch]").forEach((btn) => {
      btn.onclick = async () => {
        const tier = Number(btn.dataset.useTorch);
        btn.disabled = true;
        const res = await runAction("/api/torch/use", { tier }, "🔥 已点燃火把，主线全队攻击提升！");
        if (res) openTorchBagModal();
      };
    });
  }

  // ==================== Event Bindings ====================
  if ($("torch-badge")) $("torch-badge").onclick = openTorchBagModal;

  function openMainTab(tabId, subTab = null) {
    document.querySelectorAll(".nav-tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tabId));
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabId}`));
    if (tabId === "events") usage.open();
    if (tabId === "codex" && subTab) {
      codexSubTab = subTab;
      renderCodexTab();
    }
    if (tabId === "gm") {
      renderGmTab();
      refreshGmState();
    }
  }

  document.querySelectorAll(".nav-tab").forEach((tab) => {
    tab.onclick = () => openMainTab(tab.dataset.tab);
  });

  $("open-usage").onclick = () => {
    openMainTab("events");
    $("view-usage").scrollIntoView({ block: "nearest" });
  };

  if ($("arena-map-pill")) {
    $("arena-map-pill").onclick = () => {
      if (arenaMode === "tower") return;
      openMainTab("codex", "maps");
    };
  }

  $("mode-stage-btn").onclick = () => {
    arenaMode = "stage";
    towerAutoClimb = false;
    $("mode-stage-btn").classList.add("active");
    $("mode-tower-btn").classList.remove("active");
    renderAll();
  };
  $("mode-tower-btn").onclick = () => {
    arenaMode = "tower";
    $("mode-tower-btn").classList.add("active");
    $("mode-stage-btn").classList.remove("active");
    renderAll();
  };
  $("btn-back-stage").onclick = () => $("mode-stage-btn").click();

  $("btn-sync").onclick = async () => {
    const res = await runAction("/api/sync", {});
    if (res) {
      const fed = res.sync?.fed || 0;
      showToast(fed > 0 ? `🔥 同步成功！吸收 ${fed} 笔请求，火把已点燃！` : "已检查，当前已是最新 Token 记录");
    }
  };

  $("btn-challenge-boss").onclick = () => {
    pendingStageChallenge = 1;
    showToast(`⚔️ 本波小怪结束后立即挑战第 ${state.player.mainStage} 关！`);
  };
  $("btn-retry10").onclick = () => {
    if (arenaMode === "tower") triggerSingleTower(10);
    else {
      pendingStageChallenge = 10;
      showToast(`🎲 本波结束后将连试 10 次冲击第 ${state.player.mainStage} 关！`);
    }
  };

  $("btn-tower-auto").onclick = () => {
    towerAutoClimb = !towerAutoClimb;
    renderTopBar();
  };
  $("btn-tower-once").onclick = () => triggerSingleTower(1);
  $("btn-tower-panel-auto").onclick = () => {
    arenaMode = "tower";
    towerAutoClimb = true;
    $("mode-tower-btn").classList.add("active");
    $("mode-stage-btn").classList.remove("active");
    renderAll();
  };
  $("btn-tower-panel-once").onclick = () => {
    arenaMode = "tower";
    towerAutoClimb = false;
    $("mode-tower-btn").classList.add("active");
    $("mode-stage-btn").classList.remove("active");
    triggerSingleTower(1);
  };
  $("btn-tower-panel-retry10").onclick = () => {
    arenaMode = "tower";
    towerAutoClimb = false;
    $("mode-tower-btn").classList.add("active");
    $("mode-stage-btn").classList.remove("active");
    triggerSingleTower(10);
  };

  $("btn-speed").onclick = () => {
    clockOffset = arenaTime();
    clockStart = performance.now();
    speed = speed === 1 ? 2 : speed === 2 ? 3 : 1;
    rescheduleWait?.();
    $("btn-speed").textContent = `${speed}×`;
  };

  $("btn-quick-lv1").onclick = () => runAction("/api/general/upgrade", { id: $("btn-quick-lv1").dataset.gid, steps: 1 });
  $("btn-quick-lv10").onclick = () => runAction("/api/general/upgrade", { id: $("btn-quick-lv10").dataset.gid, steps: 10 });
  $("btn-quick-bt").onclick = () => runAction("/api/general/breakthrough", { id: $("btn-quick-bt").dataset.gid }, "🔥 突破成功！");

  $("btn-report").onclick = () => {
    if (!lastBattleResult) return showToast("请等待当前战斗完成");
    const maxD = Math.max(1, ...lastBattleResult.summary.allies.map((a) => a.totalDmg));
    const rows = lastBattleResult.summary.allies.map((a) => `
      <div style="margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;font-size:12px">
          <b>${a.name}</b>
          <span>输出 ${fmtNum(a.totalDmg)} · 承伤 ${fmtNum(a.totalTaken)} · 治疗 ${fmtNum(a.totalHeal)} · 控制 ${a.ccInflicted}次</span>
        </div>
        <div class="progress-track"><div class="progress-fill fill-fire" style="width:${Math.round((a.totalDmg / maxD) * 100)}%"></div></div>
      </div>`).join("");
    openModal("战斗伤害与控制统计", rows);
  };

  for (let s = 1; s <= 5; s++) {
    const el = $(`slot-${s}`);
    el.onclick = () => {
      const gid = state?.formation?.[s - 1];
      if (gid) {
        selectedGeneralId = gid;
        renderTeamTab();
      } else {
        showToast(`🪑 ${s}号位为空：点击下方未上阵武将，在右侧面板点【上阵】即可编入`);
      }
    };
    el.ondblclick = (e) => {
      e.preventDefault();
      const gid = state?.formation?.[s - 1];
      if (!gid) {
        showToast(`⚠️ ${s}号位为空，无法交换`);
        return;
      }
      openSlotSwapModal(s);
    };
  }
  $("roster-filters").onclick = (e) => {
    const btn = e.target.closest("[data-rf]");
    if (!btn) return;
    $("roster-filters").querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    rosterFilter = btn.dataset.rf;
    renderTeamTab();
  };
  $("owned-roster").onclick = (e) => {
    const card = e.target.closest("[data-select-gen]");
    if (!card) return;
    selectedGeneralId = card.dataset.selectGen;
    renderTeamTab();
  };

  if ($("btn-starup-all")) {
    $("btn-starup-all").onclick = async () => {
      const res = await runAction("/api/general/starup-all", {});
      if (res?.result) {
        showToast(`⭐ 一键升星完成！${res.result.upgradedCount} 名武将共提升 +${res.result.totalStarsGained} 星！`);
      }
    };
  }

  $("btn-save-wish").onclick = () => runAction("/api/settings", {
    wishlist: { ur: $("wish-ur").value, ssr: [$("wish-ssr-1").value, $("wish-ssr-2").value] },
  }, "💖 心愿单已更新");

  async function doPull(cnt) {
    const res = await runAction("/api/recruit", { count: cnt });
    if (!res) return;
    const r = res.result;
    if (cnt === "all" || (r.totalPulls && r.totalPulls > 10 && Array.isArray(r.summary))) {
      const rc = r.rarityCounts || { UR: 0, SSR: 0, SR: 0, R: 0 };
      const banner = `<div class="hint" style="grid-column:1/-1;padding:6px 8px;border:1px solid var(--border);border-radius:7px;background:var(--card-2)">
        本次共抽 <b>${r.totalPulls}</b> 次（消耗 <b>${fmtNum(r.cost)}</b> ✨）·
        <span style="color:#f87171">UR×${rc.UR || 0}</span> ·
        <span style="color:#fbbf24">SSR×${rc.SSR || 0}</span> ·
        <span style="color:#38bdf8">SR×${rc.SR || 0}</span> ·
        R×${rc.R || 0}
      </div>`;
      const cardsHtml = r.summary.map((c) => `
        <div class="gen-card rarity-${c.rarity}">
          <img src="/${c.sprite}" alt="${c.name}">
          <div class="gen-name">${c.name} <span class="muted">×${c.count}</span></div>
          <div class="gen-meta">${c.rarity} · ${c.isNew ? (c.shardsGained > 0 ? `✨新·碎+${fmtNum(c.shardsGained)}` : "✨新武将") : `碎+${fmtNum(c.shardsGained)}`}</div>
        </div>`).join("");
      $("gacha-results").innerHTML = banner + cardsHtml;
      showToast(`⚡ 已一次抽完 ${r.totalPulls} 抽！（UR×${rc.UR || 0} · SSR×${rc.SSR || 0}）`);
      return;
    }
    $("gacha-results").innerHTML = r.cards.map((c) => `
      <div class="gen-card rarity-${c.rarity}">
        <img src="/${c.sprite}" alt="${c.name}">
        <div class="gen-name">${c.name}</div>
        <div class="gen-meta">${c.rarity} · ${c.isNew ? "✨新武将" : c.sparkRefund ? `返✨${c.sparkRefund}` : `碎+${c.shardsGained}`}</div>
      </div>`).join("");
  }
  $("btn-pull-1").onclick = () => doPull(1);
  $("btn-pull-10").onclick = () => doPull(10);
  if ($("btn-pull-all")) $("btn-pull-all").onclick = () => doPull("all");

  document.querySelectorAll("[data-faction]").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll("[data-faction]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      codexFactionFilter = btn.dataset.faction;
      renderCodexTab();
    };
  });
  document.querySelectorAll("[data-rarity]").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll("[data-rarity]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      codexRarityFilter = btn.dataset.rarity;
      renderCodexTab();
    };
  });
  document.querySelectorAll("[data-codex-sub]").forEach((btn) => {
    btn.onclick = () => {
      codexSubTab = btn.dataset.codexSub;
      renderCodexTab();
    };
  });

  $("map-codex-grid").onclick = async (e) => {
    const btn = e.target.closest("[data-select-map]");
    if (btn) {
      if (btn.disabled) return;
      const mapId = btn.dataset.selectMap;
      const res = await runAction("/api/map/select", { mapId });
      if (res?.result?.map) {
        selectedCodexMapId = res.result.map.id;
        if (arenaMode === "stage") setupSceneFromPreview();
        showToast(`🗺️ 已切换战场地图：【${res.result.map.name}】`);
      }
      return;
    }
    const card = e.target.closest("[data-codex-map]");
    if (card) {
      selectedCodexMapId = card.dataset.codexMap;
      renderCodexTab();
    }
  };

  $("codex-grid").onclick = (e) => {
    const card = e.target.closest("[data-codex-gen]");
    if (!card) return;
    selectedCodexGeneralId = card.dataset.codexGen;
    renderCodexTab();
  };

  $("weekly-milestones").onclick = (e) => {
    const btn = e.target.closest("[data-claim-week]");
    if (!btn) return;
    runAction("/api/event/claim", { index: Number(btn.dataset.claimWeek) }, "🎁 活动档位奖励已领取！");
  };

  $("btn-reset-save").onclick = async () => {
    if (!resetConfirmArm) {
      resetConfirmArm = true;
      $("btn-reset-save").textContent = "⚠️ 确认重置存档？再次点击立即生效";
      $("btn-reset-save").classList.add("btn-fire");
      setTimeout(() => {
        resetConfirmArm = false;
        $("btn-reset-save").textContent = "🔄 重置存档（体验百将慢节奏开荒）";
        $("btn-reset-save").classList.remove("btn-fire");
      }, 5000);
      return;
    }
    resetConfirmArm = false;
    $("btn-reset-save").textContent = "🔄 重置存档（体验百将慢节奏开荒）";
    $("btn-reset-save").classList.remove("btn-fire");
    await runAction("/api/reset", {}, "🔄 存档已重置为第 1 关慢节奏开荒！");
  };

  // ==================== Local GM Console ====================
  $("gm-refresh-btn").onclick = () => refreshGmState(true);

  document.querySelectorAll("[data-gm-grant-coin]").forEach((btn) => {
    btn.onclick = () => {
      const emberCoin = Number(btn.dataset.gmGrantCoin);
      gmAction("grant", { emberCoin }, `铜钱 +${fmtNum(emberCoin)} 已到账`);
    };
  });
  document.querySelectorAll("[data-gm-grant-spark]").forEach((btn) => {
    btn.onclick = () => {
      const spark = Number(btn.dataset.gmGrantSpark);
      gmAction("grant", { spark }, `✨ 已增加 ${fmtNum(spark)} 火种`);
    };
  });

  $("gm-unlock-all-btn").onclick = async () => {
    const res = await gmAction("unlockAll", {});
    if (res) showToast(`已解锁全部武将（新增 ${res.result.added} 名）`);
  };
  $("gm-max-all-btn").onclick = () => gmAction(
    "maxGenerals",
    { all: true },
    "全员满配完成（Lv.1200 / 25★ / 红词条）"
  );

  $("gm-sim-btn").onclick = () => gmTry(async () => {
    const tokens = gmInt("gm-sim-tokens", "Token 数");
    const agent = $("gm-sim-agent").value.trim();
    const model = $("gm-sim-model").value.trim();
    const res = await gmAction("simulateUsage", { tokens, agent, model });
    if (res) {
      showToast(`模拟入账成功：有效 ${fmtNum(res.result.effectiveTokens)} Token → ✨ +${fmtNum(res.result.spark)}`);
    }
  });

  $("gm-save-player-btn").onclick = () => gmTry(async () => {
    const minutes = gmInt("gm-p-torch-min", "火把剩余分钟");
    const payload = {
      emberCoin: gmInt("gm-p-coin", "铜钱"),
      spark: gmInt("gm-p-spark", "火种"),
      mainStage: gmInt("gm-p-stage", "主线关卡"),
      towerFloor: gmInt("gm-p-tower", "燃塔层数"),
      pitySsr: gmInt("gm-p-pity-ssr", "SSR 保底计数"),
      pityUr: gmInt("gm-p-pity-ur", "UR 保底计数"),
      farmKills: gmInt("gm-p-farm", "刷怪击杀数"),
      comboCount: gmInt("gm-p-combo", "连燃计数"),
      stageStuck: $("gm-p-stuck").checked,
      activeMapId: $("gm-p-map").value,
      torchTier: Number($("gm-p-torch-tier").value),
      torchRemainingSeconds: Math.round(minutes * 60),
    };
    await gmAction("updatePlayer", payload, "玩家调试数据已保存");
  });

  $("gm-general-select").onchange = () => {
    selectedGmGeneralId = $("gm-general-select").value;
    renderGmGeneralEditor();
  };

  $("gm-general-max-btn").onclick = () => gmTry(async () => {
    const g = selectedGmGeneral();
    if (!g) throw new Error("请先选择武将");
    await gmAction("maxGenerals", { ids: [g.id] }, `${g.name} 已满配（Lv.1200 / 25★ / 红词条）`);
  });

  $("gm-general-remove-btn").onclick = () => gmTry(async () => {
    const g = selectedGmGeneral();
    if (!g) throw new Error("请先选择武将");
    await gmAction("updateGeneral", { id: g.id, owned: false }, `已移除武将：${g.name}`);
  });

  $("gm-save-general-btn").onclick = () => gmTry(async () => {
    const g = selectedGmGeneral();
    if (!g) throw new Error("请先选择武将");
    const payload = {
      id: g.id,
      owned: true,
      level: gmInt("gm-g-level", "武将等级"),
      breakthroughTier: gmInt("gm-g-tier", "突破档位"),
      star: gmInt("gm-g-star", "星级"),
      shards: gmInt("gm-g-shards", "碎片"),
      equips: {
        weapon: gmInt("gm-g-weapon", "神兵等级"),
        helmet: gmInt("gm-g-helmet", "战盔等级"),
        armor: gmInt("gm-g-armor", "宝甲等级"),
        core: gmInt("gm-g-core", "兵符等级"),
      },
    };
    await gmAction("updateGeneral", payload, `已保存武将：${g.name}`);
  });

  $("gm-save-formation-btn").onclick = () => gmTry(async () => {
    const slots = [1, 2, 3, 4, 5].map((slot) => $(`gm-form-slot-${slot}`).value || null);
    await gmAction("setFormation", { slots }, "阵容已保存");
  });

  $("gm-save-weekly-btn").onclick = () => gmTry(async () => {
    const payload = {
      combatWins: gmInt("gm-w-combat", "胜场"),
      recruitCount: gmInt("gm-w-recruit", "招募抽数"),
      burnedTokens: gmInt("gm-w-burn", "燃烧 Token"),
    };
    await gmAction("updateWeekly", payload, "本周活动进度已保存");
  });

  $("gm-fill-weekly-btn").onclick = () => gmTry(async () => {
    if (!gmState?.weekly) throw new Error("活动数据尚未加载");
    const { metric, milestones } = gmState.weekly;
    const target = Math.max(...milestones.map((m) => m.target));
    await gmAction("updateWeekly", { [metric]: target }, `本周活动进度已填满至 ${fmtNum(target)}`);
  });

  $("gm-reset-save-btn").onclick = async () => {
    if (!gmResetConfirmArm) {
      gmResetConfirmArm = true;
      $("gm-reset-save-btn").textContent = "⚠️ 再次点击确认重置游戏存档";
      setTimeout(() => {
        gmResetConfirmArm = false;
        if ($("gm-reset-save-btn")) $("gm-reset-save-btn").textContent = "重置游戏存档（点两次确认）";
      }, 5000);
      return;
    }
    gmResetConfirmArm = false;
    await gmAction("reset", {}, "游戏存档已重置（Token 账本保留）");
  };

  if (ledgerOnly) document.body.classList.add("ledger-only");
  if (["2", "3"].includes(qs.get("speed"))) {
    speed = Number(qs.get("speed"));
    $("btn-speed").textContent = speed + "×";
  }
  refreshState();
  setInterval(refreshState, 15000);
})();
