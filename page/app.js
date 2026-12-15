(() => {
  const qs = new URLSearchParams(location.search);
  if (qs.get("theme") === "light") document.body.classList.add("theme-light");
  const PAGE_ASSET_VER = document.querySelector('meta[name="mbt-asset-ver"]')?.content || "";

  const $ = (id) => document.getElementById(id);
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
  let selectedSlot = null;
  let selectedGeneralId = null;
  let rosterFilter = "all";
  let codexSubTab = "generals"; // 'generals' | 'maps'
  let codexFactionFilter = "all";
  let codexRarityFilter = "all";
  let selectedCodexGeneralId = null;
  let selectedCodexMapId = null;
  let lastBattleResult = null;
  let battlePlaying = false;
  let resetConfirmArm = false;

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

  let sceneState = {
    bg: "page/backgrounds/bg_hulao.png",
    units: {},
    floaters: [],
    particles: [],
    shake: 0,
    runScroll: 0,
    runningForward: false,
  };

  function setupSceneFromPreview() {
    if (!state || battlePlaying) return;
    const preview = arenaMode === "tower"
      ? state.towerPreview
      : (state.player.stageStuck ? state.farmPreview : state.stagePreview);
    sceneState.bg = preview.bg;
    const units = {};
    const genMap = Object.fromEntries(state.generals.map((g) => [g.id, g]));
    state.formation.forEach((gid, idx) => {
      if (!gid || !genMap[gid]) return;
      const g = genMap[gid];
      const pos = idx + 1;
      const c = SLOT_COORDS.ally[pos];
      units[`ally-${pos}-${g.id}`] = {
        uid: `ally-${pos}-${g.id}`,
        side: "ally",
        name: g.name,
        sprite: g.sprite,
        x: c.x, y: c.y, baseX: c.x, baseY: c.y,
        hp: g.stats.hp, maxHp: g.stats.hp, shield: 0, rage: 0, alive: true,
        berserk: false,
        cc: { freeze: 0, stun: 0, silence: 0 },
      };
    });
    for (const e of preview.enemies) {
      const c = SLOT_COORDS.enemy[e.pos];
      units[`enemy-${e.pos}-${e.id}`] = {
        uid: `enemy-${e.pos}-${e.id}`,
        side: "enemy",
        name: e.name,
        sprite: e.sprite,
        x: c.x, y: c.y, baseX: c.x, baseY: c.y,
        hp: e.stats.hp, maxHp: e.stats.hp, shield: 0, rage: e.startRage || 0, alive: true,
        berserk: false,
        cc: { freeze: 0, stun: 0, silence: 0 },
      };
    }
    sceneState.units = units;
  }

  function spawnParticles(x, y, color, count = 10) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 3.0;
      sceneState.particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.9,
        life: 32,
        color,
        size: 3 + Math.random() * 3,
      });
    }
  }

  function renderArenaFrame(ts) {
    const cw = canvas.width;
    const ch = canvas.height;
    const sx = cw / BASE_W;
    const sy = ch / BASE_H;
    const baseSpriteSize = Math.round(Math.min(cw / 9.2, ch / 4.7));

    ctx.clearRect(0, 0, cw, ch);
    ctx.save();
    if (sceneState.shake > 0) {
      ctx.translate((Math.random() - 0.5) * sceneState.shake, (Math.random() - 0.5) * sceneState.shake);
      sceneState.shake = Math.max(0, sceneState.shake - 0.55);
    }

    if (sceneState.runningForward) {
      sceneState.runScroll += 3.2 * speed;
    }

    const bgImg = loadImg(sceneState.bg);
    if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
      drawCoverImage(bgImg, cw, ch, sceneState.runScroll);
    } else {
      ctx.fillStyle = "#1b141c";
      ctx.fillRect(0, 0, cw, ch);
    }

    const grad = ctx.createLinearGradient(0, ch * 0.35, 0, ch);
    grad.addColorStop(0, "rgba(0,0,0,0.05)");
    grad.addColorStop(1, "rgba(0,0,0,0.42)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);

    const list = Object.values(sceneState.units).sort((a, b) => a.y - b.y);
    for (const u of list) {
      if (!u.alive) continue;
      // Slower, weightier interpolation so lunges and knockbacks read clearly
      u.x += (u.baseX - u.x) * 0.14;
      u.y += (u.baseY - u.y) * 0.14;

      const depthScale = 0.90 + Math.max(0, Math.min(1, (u.y - 224) / 72)) * 0.14;
      const spriteSize = Math.round(baseSpriteSize * depthScale);
      const px = u.x * sx;
      const py = u.y * sy;
      const stride = sceneState.runningForward && u.side === "ally"
        ? Math.abs(Math.sin(ts / 110 + u.baseX)) * 5 * sy
        : Math.sin(ts / 290 + u.baseX) * 2 * sy;

      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.beginPath();
      ctx.ellipse(px, py + 4 * sy, spriteSize * 0.3, spriteSize * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();

      if (u.berserk) {
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(px, py - spriteSize * 0.4, spriteSize * 0.45, spriteSize * 0.48, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      const sp = loadImg(u.sprite);
      if (sp && sp.complete && sp.naturalWidth > 0) {
        ctx.save();
        if (u.side === "enemy" && !u.sprite.includes("enemies/")) {
          ctx.translate(px, py - spriteSize + 6 * sy - stride);
          ctx.scale(-1, 1);
          ctx.drawImage(sp, -spriteSize / 2, 0, spriteSize, spriteSize);
        } else {
          ctx.drawImage(sp, px - spriteSize / 2, py - spriteSize + 6 * sy - stride, spriteSize, spriteSize);
        }
        ctx.restore();
      }

      if (u.cc.freeze > 0) {
        ctx.fillStyle = "rgba(56, 189, 248, 0.35)";
        ctx.fillRect(px - spriteSize * 0.36, py - spriteSize * 0.85 - stride, spriteSize * 0.72, spriteSize * 0.85);
      } else if (u.cc.stun > 0) {
        ctx.fillStyle = "#facc15";
        ctx.font = `bold ${Math.max(11, Math.round(spriteSize * 0.18))}px sans-serif`;
        ctx.fillText("💫晕", px - 14, py - spriteSize - stride);
      }

      const bw = Math.max(44, Math.round(spriteSize * 0.72));
      const bx = px - bw / 2;
      const by = py - spriteSize - 4 - stride;
      ctx.fillStyle = "rgba(0,0,0,0.8)";
      ctx.fillRect(bx - 1, by - 1, bw + 2, 10);
      const hpPct = Math.max(0, Math.min(1, u.hp / Math.max(1, u.maxHp)));
      ctx.fillStyle = u.side === "ally" ? "#22c55e" : "#ef4444";
      ctx.fillRect(bx, by, Math.round(bw * hpPct), 6);
      const ragePct = Math.max(0, Math.min(1, u.rage / 100));
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(bx, by + 6, Math.round(bw * ragePct), 2);

      ctx.font = `bold ${Math.max(10, Math.round(spriteSize * 0.18))}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(0,0,0,0.88)";
      ctx.fillText(u.name, px + 1, py + Math.max(13, Math.round(14 * sy)) + 1);
      ctx.fillStyle = "#fff";
      ctx.fillText(u.name, px, py + Math.max(13, Math.round(14 * sy)));
    }

    for (let i = sceneState.particles.length - 1; i >= 0; i--) {
      const p = sceneState.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.11;
      p.life--;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x * sx, p.y * sy, p.size * Math.min(sx, sy), p.size * Math.min(sx, sy));
      if (p.life <= 0) sceneState.particles.splice(i, 1);
    }

    for (let i = sceneState.floaters.length - 1; i >= 0; i--) {
      const f = sceneState.floaters[i];
      f.y -= 0.55;
      f.life--;
      const fontSz = Math.round((f.big ? 16 : 12) * Math.max(1, Math.min(sx, sy) * 0.88));
      ctx.font = `bold ${fontSz}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = "#000";
      ctx.fillText(f.text, f.x * sx + 1, f.y * sy + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x * sx, f.y * sy);
      if (f.life <= 0) sceneState.floaters.splice(i, 1);
    }

    ctx.restore();
    requestAnimationFrame(renderArenaFrame);
  }
  requestAnimationFrame(renderArenaFrame);

  // Relaxed, readable 1x battle pacing (user requested slower combat animation)
  async function playBattleReplay(battle, bg, title, { playRunForward = false, lootCoin = 0 } = {}) {
    battlePlaying = true;
    sceneState.bg = bg;
    sceneState.runningForward = false;
    sceneState.runScroll = 0;

    const units = {};
    for (const u of battle.initialUnits) {
      const uid = `${u.side}-${u.pos}-${u.id}`;
      const c = SLOT_COORDS[u.side][u.pos];
      units[uid] = {
        uid,
        side: u.side,
        name: u.name,
        sprite: u.sprite,
        x: c.x, y: c.y, baseX: c.x, baseY: c.y,
        hp: u.stats.hp, maxHp: u.stats.hp, shield: 0, rage: u.startRage || 0, alive: true,
        berserk: false,
        cc: { freeze: 0, stun: 0, silence: 0 },
      };
    }
    sceneState.units = units;
    const banner = $("battle-banner");
    banner.textContent = title;
    banner.classList.remove("hidden");

    const wait = (ms) => new Promise((r) => setTimeout(r, Math.max(40, ms / speed)));

    for (const ev of battle.events) {
      if (ev.type === "round") {
        banner.textContent = `${title} · 第 ${ev.round} / 15 回合`;
        await wait(260);
      } else if (ev.type === "action") {
        const src = units[ev.source];
        if (src) {
          src.x += src.side === "ally" ? 54 : -54;
          if (ev.kind === "ult") {
            src.rage = 0;
            sceneState.shake = 9;
            spawnParticles(src.x, src.y - 30, "#fbbf24", 18);
            sceneState.floaters.push({ x: src.x, y: src.y - 80, text: `⚡${src.name}·${ev.name}`, color: "#fde047", life: 54, big: true });
            await wait(650);
          } else {
            src.rage = Math.min(100, src.rage + 50);
            await wait(340);
          }
        }
      } else if (ev.type === "dmg") {
        const tgt = units[ev.target];
        if (tgt) {
          tgt.hp = ev.hp;
          tgt.x += tgt.side === "ally" ? -14 : 14;
          spawnParticles(tgt.x, tgt.y - 28, ev.crit ? "#f59e0b" : "#ef4444", ev.crit ? 14 : 6);
          sceneState.floaters.push({
            x: tgt.x + (Math.random() - 0.5) * 20,
            y: tgt.y - 54,
            text: (ev.crit ? "暴!" : "") + fmtNum(ev.val),
            color: ev.crit ? "#fde047" : "#f87171",
            life: 50,
            big: ev.crit,
          });
        }
      } else if (ev.type === "heal") {
        const tgt = units[ev.target];
        if (tgt) {
          tgt.hp = ev.hp;
          sceneState.floaters.push({ x: tgt.x, y: tgt.y - 54, text: "+" + fmtNum(ev.val), color: "#4ade80", life: 46 });
        }
      } else if (ev.type === "cc") {
        const tgt = units[ev.target];
        if (tgt) {
          tgt.cc[ev.kind] = ev.turns;
          const lbl = ev.kind === "freeze" ? "❄️冰冻" : ev.kind === "stun" ? "💫眩晕" : "🔇沉默";
          sceneState.floaters.push({ x: tgt.x, y: tgt.y - 72, text: lbl, color: "#38bdf8", life: 52 });
        }
      } else if (ev.type === "skip") {
        const tgt = units[ev.target];
        if (tgt && tgt.cc[ev.kind] > 0) tgt.cc[ev.kind]--;
        await wait(160);
      } else if (ev.type === "death") {
        const tgt = units[ev.target];
        if (tgt) {
          tgt.alive = false;
          spawnParticles(tgt.x, tgt.y - 28, "#ffffff", 16);
          await wait(180);
        }
      } else if (ev.type === "skill") {
        const src = units[ev.source];
        if (src) {
          if (ev.name === "心魔狂暴" || ev.name === "背水逆袭") src.berserk = true;
          sceneState.shake = 11;
          sceneState.floaters.push({ x: src.x, y: src.y - 84, text: `🔥${ev.name}`, color: "#fb923c", life: 56, big: true });
          await wait(320);
        }
      }
    }

    if (battle.win && lootCoin > 0) {
      sceneState.floaters.push({ x: 320, y: 120, text: `🪙 +${fmtNum(lootCoin)} 铜钱`, color: "#fde047", life: 55, big: true });
    }

    if (battle.win && playRunForward) {
      banner.textContent = "🎉 过关！奔赴下一战…";
      sceneState.runningForward = true;
      await wait(900);
      sceneState.runningForward = false;
      sceneState.runScroll = 0;
    } else if (!battle.win) {
      banner.textContent = "⚔️ 战败 · 转为挂机刷小怪赚铜钱";
      await wait(1200);
    } else {
      await wait(550);
    }

    banner.classList.add("hidden");
    battlePlaying = false;
  }

  // ==================== Continuous Always-On Idle Loop ====================
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function runIdleLoop() {
    if (idleLoopStarted) return;
    idleLoopStarted = true;

    while (true) {
      try {
        if (!state) {
          await sleep(300);
          continue;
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
              { playRunForward: res.result.battle.win, lootCoin: res.result.rewardGranted?.emberCoin || 0 }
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
              { playRunForward: res.result.battle.win, lootCoin: res.result.rewardGranted?.emberCoin || 0 }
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
              { playRunForward: true, lootCoin: res.result.rewardGranted?.emberCoin || 0 }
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
              { playRunForward: res.result.battle.win, lootCoin: res.result.rewardGranted?.emberCoin || 0 }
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
    if (p.torch?.active) {
      const mins = Math.ceil(p.torch.remainMs / 60000);
      torchEl.textContent = `🔥 ${p.torch.name} +${p.torch.atkBonusPct}%攻 · ${mins}分`;
      torchEl.classList.add("lit");
      canvasWrap?.classList.add("torch-lit");
    } else {
      torchEl.textContent = "🕯️ 火把未燃(烧Token点亮)";
      torchEl.classList.remove("lit");
      canvasWrap?.classList.remove("torch-lit");
    }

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
        (g.shards >= g.nextStarCost)
      )
    );
    $("dot-team").classList.toggle("hidden", !canAnyTeamUpgrade);
    $("dot-recruit").classList.toggle("hidden", p.spark < 100);
    const ev = state.weeklyEvent;
    const canClaimWeek = ev.milestones.some((ms, i) => ev.progress >= ms.target && !ev.claimed.includes(i));
    $("dot-events").classList.toggle("hidden", !canClaimWeek);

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
      $("btn-quick-bt").textContent = `突破(🪙${fmtNum(mainC.breakthroughCoinCost)})`;
    }
  }

  function renderTeamTab() {
    $("aura-badge").textContent = `${state.aura.label}${state.aura.atkPct ? ` (攻+${state.aura.atkPct}% 血+${state.aura.hpPct}%)` : ""}`;
    $("owned-count").textContent = state.generals.length;
    const genMap = Object.fromEntries(state.generals.map((g) => [g.id, g]));

    for (let slot = 1; slot <= 5; slot++) {
      const el = $(`slot-${slot}`);
      el.classList.toggle("selected", selectedSlot === slot);
      const gid = state.formation[slot - 1];
      const g = gid ? genMap[gid] : null;
      if (g) {
        el.innerHTML = `<img src="/${g.sprite}" alt="${g.name}"><div><div class="gen-name">${g.name} <span class="muted">${g.starLabel}</span></div><div class="gen-meta">Lv.${g.level} · 战力 ${fmtNum(g.power)}</div></div>`;
      } else {
        el.innerHTML = `<div class="muted">${slot}号位（空 · 点击选人）</div>`;
      }
    }

    const sorted = [...state.generals]
      .filter((g) => rosterFilter === "all" || g.faction === rosterFilter)
      .sort((a, b) => b.level - a.level || b.power - a.power);

    $("owned-roster").innerHTML = sorted.map((g) => {
      const inTeam = state.formation.includes(g.id);
      return `
        <div class="gen-card rarity-${g.rarity} ${selectedGeneralId === g.id ? "selected" : ""}" data-select-gen="${g.id}">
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

    const swapOpts = state.generals
      .filter((x) => x.id !== g.id)
      .map((x) => `<option value="${x.id}">${x.name} (Lv.${x.level})</option>`)
      .join("");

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
        ${g.canBreakthrough
          ? `<button class="btn btn-fire" id="btn-bt">🔥 突破至 ${g.nextBreakthroughLevel}+ 级 (🪙${fmtNum(g.breakthroughCoinCost)})</button>`
          : `<button class="btn btn-primary" id="btn-lv1">升级 +1 (🪙${fmtNum(g.nextLevelCost)})</button>
             <button class="btn btn-gold" id="btn-lv10">+10</button>
             <button class="btn btn-gold" id="btn-lvcap">冲到突破</button>`}
        <button class="btn btn-accent" id="btn-starup" ${g.shards < g.nextStarCost ? "disabled" : ""}>⭐ 升星 (${g.shards}/${g.nextStarCost === Infinity ? "满" : g.nextStarCost})</button>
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
              <button class="btn btn-sm" data-eq="${s.id}" data-steps="1">+1 (🪙${fmtNum(g.equipCosts[s.id])})</button>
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
    $("tower-reward-preview").innerHTML = `<div class="hint">首通奖励：🪙铜钱 +${fmtNum(r.emberCoin)}${r.bonusShards ? ` · 🧩随机武将碎片 +${r.bonusShards}` : ""}</div>`;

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
    const list = state.catalog.filter((g) =>
      (codexFactionFilter === "all" || g.faction === codexFactionFilter) &&
      (codexRarityFilter === "all" || g.rarity === codexRarityFilter)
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
            if (arenaMode === "stage") sceneState.bg = res.result.map.bg;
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

  function renderEventsTab() {
    const ev = state.weeklyEvent;
    $("weekly-title").textContent = ev.name;
    $("weekly-progress").textContent = `当前进度: ${fmtNum(ev.progress)}`;
    $("weekly-desc").textContent = ev.desc;
    $("weekly-milestones").innerHTML = ev.milestones.map((ms, idx) => {
      const claimed = ev.claimed.includes(idx);
      const ready = ev.progress >= ms.target && !claimed;
      const rwText = ms.reward.emberCoin ? `🪙铜钱 +${fmtNum(ms.reward.emberCoin)}` : `✨火种 +${ms.reward.spark}`;
      return `
        <div class="ms-row">
          <div><b>${ms.label}</b> <span class="muted">(${rwText})</span></div>
          <button class="btn btn-sm ${ready ? "btn-gold" : ""}" data-claim-week="${idx}" ${ready ? "" : "disabled"}>
            ${claimed ? "已领取" : ready ? "领取" : "未达成"}
          </button>
        </div>`;
    }).join("");

    $("receipt-list").innerHTML = state.recentReceipts.length === 0
      ? `<div class="hint">暂无记录。使用 AI 对话消耗真实 Token 时，每 20 秒会自动按 1.5 火种/1K当量 转化入账并点燃火把！</div>`
      : state.recentReceipts.map((r) => {
        const timeStr = new Date(r.t_ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        return `
          <div class="receipt-item">
            <div><b>${r.agent}</b> · <span class="muted">${r.model}</span> (${timeStr})</div>
            <div>🔥 ${fmtNum(r.raw_tokens)} → ✨+${r.spark}</div>
          </div>`;
      }).join("");

    $("save-path-info").textContent = `存档数据库：${state.dbPath}`;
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
  }

  async function refreshState() {
    try {
      const data = await api("/api/state");
      if (PAGE_ASSET_VER && PAGE_ASSET_VER !== "__ASSET_VER__" && data.assetVersion && data.assetVersion !== PAGE_ASSET_VER) {
        location.replace(location.pathname + "?v=" + encodeURIComponent(data.assetVersion));
        return;
      }
      state = data;
      renderAll();
      if (!idleLoopStarted) runIdleLoop();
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
        });
      }
      renderAll();
      if (res.result.battle.win) {
        const sh = res.result.rewardGranted?.shardLoot?.map((s) => `${s.name}×${s.amt}`).join("") || "";
        showToast(`🗼 通关 ${res.result.towerInfo.label}！🪙+${fmtNum(res.result.rewardGranted.emberCoin)}${sh ? ` 🧩${sh}` : ""}`);
      }
    } catch (e) {
      showToast("⚠️ " + e.message);
    }
  }

  // ==================== Event Bindings ====================
  function openMainTab(tabId, subTab = null) {
    document.querySelectorAll(".nav-tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tabId));
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabId}`));
    if (tabId === "codex" && subTab) {
      codexSubTab = subTab;
      renderCodexTab();
    }
  }

  document.querySelectorAll(".nav-tab").forEach((tab) => {
    tab.onclick = () => openMainTab(tab.dataset.tab);
  });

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
    speed = speed === 1 ? 2 : speed === 2 ? 3 : 1;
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
    $(`slot-${s}`).onclick = () => {
      const gid = state?.formation?.[s - 1];
      if (gid) selectedGeneralId = gid;
      selectedSlot = selectedSlot === s ? null : s;
      renderTeamTab();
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
  $("owned-roster").onclick = async (e) => {
    const card = e.target.closest("[data-select-gen]");
    if (!card) return;
    const gid = card.dataset.selectGen;
    if (selectedSlot !== null) {
      const next = [...state.formation];
      const existingIdx = next.indexOf(gid);
      if (existingIdx !== -1) next[existingIdx] = next[selectedSlot - 1];
      next[selectedSlot - 1] = gid;
      selectedSlot = null;
      await runAction("/api/formation", { slots: next }, "⚔️ 阵型已调整，下一波自动生效");
    } else {
      selectedGeneralId = gid;
      renderTeamTab();
    }
  };

  $("btn-save-wish").onclick = () => runAction("/api/settings", {
    wishlist: { ur: $("wish-ur").value, ssr: [$("wish-ssr-1").value, $("wish-ssr-2").value] },
  }, "💖 心愿单已更新");

  async function doPull(cnt) {
    const res = await runAction("/api/recruit", { count: cnt });
    if (!res) return;
    $("gacha-results").innerHTML = res.result.cards.map((c) => `
      <div class="gen-card rarity-${c.rarity}">
        <img src="/${c.sprite}" alt="${c.name}">
        <div class="gen-name">${c.name}</div>
        <div class="gen-meta">${c.rarity} · ${c.isNew ? "✨新武将" : c.sparkRefund ? `返✨${c.sparkRefund}` : `碎+${c.shardsGained}`}</div>
      </div>`).join("");
  }
  $("btn-pull-1").onclick = () => doPull(1);
  $("btn-pull-10").onclick = () => doPull(10);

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
        if (arenaMode === "stage") sceneState.bg = res.result.map.bg;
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

  refreshState();
  setInterval(() => {
    if (!battlePlaying) refreshState().catch(() => {});
  }, 15000);
})();
