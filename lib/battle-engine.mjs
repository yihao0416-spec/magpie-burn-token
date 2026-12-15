// Deterministic 5v5 Three Kingdoms turn-based auto-battle engine.
// Supports front (pos 1-2) / back (pos 3-5), 15-round limit, SPD order,
// Rage 0-100, CC (freeze/stun/silence), DoTs (burn/poison/bleed), shields,
// on-hit / on-death / low-HP Heart-Demon triggers, and 10x multi-attempt replay.

import { GENERAL_MAP } from "./catalog.mjs";

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cloneUnit(u, side) {
  const s = u.stats;
  return {
    uid: `${side}-${u.pos}-${u.id}`,
    side,
    id: u.id,
    name: u.name,
    sprite: u.sprite,
    faction: u.faction || "qun",
    role: u.role || "warrior",
    rarity: u.rarity || "R",
    isMinion: !!u.isMinion,
    pos: u.pos,
    level: u.level || 1,
    star: u.star || 1,
    tier: u.unlockedTier || (u.level >= 700 ? 4 : u.level >= 300 ? 3 : u.level >= 100 ? 2 : 1),
    maxHp: Math.max(1, Math.round(s.hp)),
    hp: Math.max(1, Math.round(s.hp)),
    shield: 0,
    baseAtk: Math.max(1, Math.round(s.atk)),
    def: Math.max(0, Math.round(s.def ?? 0)),
    atkPctMod: 0,
    defPctMod: 0,
    spd: Math.max(1, Math.round(s.spd)),
    crit: s.crit ?? 10,
    cdmg: s.cdmg ?? 150,
    armorPen: s.armorPen ?? 5,
    dmgRed: s.dmgRed ?? 0,
    dmgRedMod: 0,
    ctrlHit: s.ctrlHit ?? 10,
    ctrlRes: s.ctrlRes ?? 10,
    rage: u.startRage ?? 0,
    kit: u.kit || GENERAL_MAP[u.id]?.kit || null,
    alive: true,
    heartDemonUsed: false,
    daqiaoSaveUsed: false,
    taishiciStacks: 0,
    sunceStacks: 0,
    chengpuProcsThisRound: 0,
    buffs: [], // { kind, val, turns }
    cc: { freeze: 0, stun: 0, silence: 0 },
    dots: [], // { kind: 'burn'|'poison'|'bleed', dmg, turns, sourceUid }
    // Battle telemetry
    totalDmg: 0,
    totalTaken: 0,
    totalHeal: 0,
    ccInflicted: 0,
    kills: 0,
  };
}

function getAtk(u) {
  return Math.max(1, Math.round(u.baseAtk * Math.max(0.25, 1 + u.atkPctMod / 100)));
}

function getDmgRed(u) {
  return Math.min(85, Math.max(-30, u.dmgRed + u.dmgRedMod));
}

function pickTargets(enemies, mode = "frontFirst", count = 1, rng = Math.random) {
  const alive = enemies.filter((e) => e.alive);
  if (!alive.length) return [];
  const front = alive.filter((e) => e.pos <= 2).sort((a, b) => a.pos - b.pos);
  const back = alive.filter((e) => e.pos >= 3).sort((a, b) => a.pos - b.pos);

  if (mode === "all") return alive;
  if (mode === "frontRow") return front.length ? front : back;
  if (mode === "backRow") return back.length ? back : front;
  if (mode === "lowestHp") return [...alive].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, count);
  if (mode === "highestRage") return [...alive].sort((a, b) => b.rage - a.rage).slice(0, count);
  if (mode === "highestAtk") return [...alive].sort((a, b) => getAtk(b) - getAtk(a)).slice(0, count);
  if (mode === "random") {
    const pool = [...alive];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, count);
  }
  // frontFirst
  const ordered = [...front, ...back];
  return ordered.slice(0, count);
}

export function runBattle(allyInput, enemyInput, { seed = 1, maxRounds = 15 } = {}) {
  const rng = mulberry32(seed);
  const allies = allyInput.map((u) => cloneUnit(u, "ally"));
  const enemies = enemyInput.map((u) => cloneUnit(u, "enemy"));
  const allUnits = [...allies, ...enemies];
  const events = [];

  const getTeam = (u) => (u.side === "ally" ? allies : enemies);
  const getFoes = (u) => (u.side === "ally" ? enemies : allies);

  function addRage(u, amt) {
    if (!u.alive || amt === 0) return;
    u.rage = Math.max(0, Math.min(200, u.rage + amt));
  }

  function applyHeal(source, target, rawAmt, label = "heal") {
    if (!target.alive || rawAmt <= 0) return 0;
    const amt = Math.max(1, Math.round(rawAmt));
    const before = target.hp;
    target.hp = Math.min(target.maxHp, target.hp + amt);
    const actual = target.hp - before;
    if (source) source.totalHeal += amt;
    events.push({ type: "heal", target: target.uid, val: amt, hp: target.hp, maxHp: target.maxHp, label });
    return actual;
  }

  function applyShield(target, rawAmt) {
    if (!target.alive || rawAmt <= 0) return;
    const amt = Math.round(rawAmt);
    target.shield += amt;
    events.push({ type: "shield", target: target.uid, val: amt, shield: target.shield });
  }

  function tryApplyCC(source, target, kind, baseChancePct, turns = 1) {
    if (!target.alive) return false;
    const effChance = Math.max(5, Math.min(95, baseChancePct + (source.ctrlHit - target.ctrlRes) * 0.5));
    if (rng() * 100 < effChance) {
      target.cc[kind] = Math.max(target.cc[kind], turns);
      source.ccInflicted++;
      events.push({ type: "cc", source: source.uid, target: target.uid, kind, turns });
      if (source.id === "zhugeliang" && source.tier >= 3) addRage(source, 15);
      return true;
    }
    // Zhuge Liang Lv700 counter thunder on control resist
    if (target.id === "zhugeliang" && target.tier >= 4 && target.alive) {
      const foes = pickTargets(getFoes(target), "random", 2, rng);
      for (const f of foes) {
        dealDamage(target, f, 1.1, { canTriggerCounter: false, tag: "借东风" });
        tryApplyCC(target, f, "stun", 35, 1);
      }
    }
    return false;
  }

  function applyDot(source, target, kind, ratio, turns) {
    if (!target.alive) return;
    const dmg = Math.max(1, Math.round(getAtk(source) * ratio));
    target.dots.push({ kind, dmg, turns, sourceUid: source.uid, ignoreDef: source.id === "zhouyu" && source.tier >= 4 });
    events.push({ type: "dot_apply", target: target.uid, kind, turns });
  }

  function handleDeath(dead, killer) {
    if (!dead.alive) return;
    dead.alive = false;
    dead.hp = 0;
    if (killer) killer.kills++;
    events.push({ type: "death", target: dead.uid, killer: killer?.uid || null });

    const team = getTeam(dead);
    const foes = getFoes(dead);

    // Allies react to ally death (Lu Bu Lv300)
    for (const mate of team) {
      if (mate.alive && mate.id === "lubu" && mate.tier >= 3) {
        mate.atkPctMod += 35;
        mate.crit = Math.min(95, mate.crit + 20);
        mate.dmgRedMod += 15;
        events.push({ type: "buff", target: mate.uid, tag: "贪狼啸天" });
      }
    }

    // On-death passives
    if (dead.id === "guojia" && dead.tier >= 4) {
      events.push({ type: "skill", source: dead.uid, name: "遗计冰封" });
      for (const f of foes.filter((x) => x.alive)) {
        dealDamage(dead, f, 1.2, { canTriggerCounter: false, tag: "遗计" });
        tryApplyCC(dead, f, "freeze", 65, 2);
      }
    }
    if (dead.id === "gongsunzan" && dead.tier >= 4) {
      events.push({ type: "skill", source: dead.uid, name: "慷慨赴义" });
      for (const m of team.filter((x) => x.alive)) {
        m.atkPctMod += 25;
        m.crit = Math.min(95, m.crit + 15);
        m.dmgRedMod += 15;
      }
    }
    if (dead.id === "diaochan" && dead.tier >= 4) {
      for (const f of foes.filter((x) => x.alive)) addRage(f, -50);
      const top = [...team].filter((x) => x.alive).sort((a, b) => getAtk(b) - getAtk(a))[0];
      if (top) {
        addRage(top, 60);
        top.atkPctMod += 25;
      }
    }
    if (dead.id === "jiaxu" && dead.tier >= 4) {
      for (const f of foes.filter((x) => x.alive)) {
        applyDot(dead, f, "poison", 0.5, 3);
        f.defPctMod -= 30;
        addRage(f, -30);
      }
    }
    if (dead.id === "huatuo" && dead.tier >= 4) {
      for (const m of team.filter((x) => x.alive)) {
        applyHeal(dead, m, getAtk(dead) * 2.0, "医者仁心");
        applyShield(m, dead.maxHp * 0.2);
      }
    }
    if (dead.id === "weiyan" && dead.tier >= 4) {
      const topFoe = [...foes].filter((x) => x.alive).sort((a, b) => getAtk(b) - getAtk(a))[0];
      if (topFoe) topFoe.rage = 0;
    }
    // Generic kit onDeath
    if (dead.kit?.onDeath && dead.tier >= 4) {
      if (dead.kit.onDeath === "aoePoison") {
        for (const f of foes.filter((x) => x.alive)) applyDot(dead, f, "poison", 0.45, 3);
      } else if (dead.kit.onDeath === "aoeBurn") {
        for (const f of foes.filter((x) => x.alive)) applyDot(dead, f, "burn", 0.5, 3);
      } else if (dead.kit.onDeath === "teamRage") {
        for (const m of team.filter((x) => x.alive)) { addRage(m, 40); m.atkPctMod += 15; }
      }
    }
  }

  function dealDamage(attacker, target, mult, opts = {}) {
    if (!target.alive) return 0;
    const atk = getAtk(attacker);
    const defFactor = Math.max(0.2, 1 - Math.min(75, Math.max(0, target.def * (1 + target.defPctMod / 100) * (1 - attacker.armorPen / 100) / (target.def + 600))));
    let dmg = atk * mult * (opts.ignoreDef ? 1 : defFactor);

    // Conditional dmg bonuses
    if (target.cc.freeze > 0 && attacker.id === "guojia" && attacker.tier >= 3) dmg *= 1.35;
    if (target.cc.stun > 0 && attacker.id === "zhangjiao" && attacker.tier >= 4) dmg *= 1.3;
    if (target.dots.some((d) => d.kind === "burn") && attacker.id === "zhouyu" && attacker.tier >= 2) dmg *= 1.3;
    if ((target.cc.silence > 0 || target.hp / target.maxHp < 0.45) && attacker.id === "ganning" && attacker.tier >= 4) dmg *= 1.45;
    if (target.dots.some((d) => d.kind === "poison") && getTeam(attacker).some((m) => m.alive && m.id === "jiaxu" && m.tier >= 3)) dmg *= 1.12;

    // Damage reduction
    const red = getDmgRed(target);
    dmg *= Math.max(0.15, 1 - red / 100);

    // Crit roll
    const critChance = Math.min(98, attacker.crit + (opts.extraCrit || 0));
    const isCrit = rng() * 100 < critChance;
    if (isCrit) dmg *= (attacker.cdmg || 150) / 100;

    dmg = Math.max(1, Math.round(dmg * (0.95 + rng() * 0.1)));

    // Da Qiao Lv700 fatal save
    const daqiao = getTeam(target).find((m) => m.alive && m.id === "daqiao" && m.tier >= 4 && !m.daqiaoSaveUsed);
    if (daqiao && dmg >= target.hp + target.shield) {
      daqiao.daqiaoSaveUsed = true;
      applyHeal(daqiao, target, getAtk(daqiao) * 1.2, "并蒂之愿");
    }

    let absorb = 0;
    if (target.shield > 0) {
      absorb = Math.min(target.shield, dmg);
      target.shield -= absorb;
    }
    const hpDmg = dmg - absorb;
    target.hp = Math.max(0, target.hp - hpDmg);
    attacker.totalDmg += dmg;
    target.totalTaken += dmg;

    events.push({
      type: "dmg",
      source: attacker.uid,
      target: target.uid,
      val: dmg,
      crit: isCrit,
      hp: target.hp,
      maxHp: target.maxHp,
      shield: target.shield,
      tag: opts.tag || null,
    });

    if (opts.lifestealPct) {
      applyHeal(attacker, attacker, dmg * (opts.lifestealPct / 100), "吸血");
    }

    // Guan Yu Lv300 crit heal + rage
    if (isCrit && attacker.id === "guanyu" && attacker.tier >= 3) {
      applyHeal(attacker, attacker, attacker.maxHp * 0.15, "单刀");
      addRage(attacker, 25);
    }

    if (target.hp <= 0) {
      handleDeath(target, attacker);
      // Guan Yu Lv700 & kit killReset kill chain
      if (((attacker.id === "guanyu" && attacker.tier >= 4) || (attacker.kit?.killReset && attacker.tier >= 4)) && attacker.alive) {
        addRage(attacker, 100);
        attacker.atkPctMod += 20;
        attacker.cdmg += 15;
      }
      return dmg;
    }

    // Gain rage on hit
    addRage(target, 20);
    if (target.id === "zhangjiao" && target.tier >= 3 && rng() < 0.2) addRage(target, 30);

    // Low-HP triggers
    if (target.id === "lubu" && target.tier >= 4 && !target.heartDemonUsed && target.hp / target.maxHp < 0.3) {
      target.heartDemonUsed = true;
      target.atkPctMod += 100;
      target.defPctMod += 100;
      addRage(target, 100);
      applyHeal(target, target, target.maxHp * 0.35, "心魔狂暴");
      events.push({ type: "skill", source: target.uid, name: "心魔狂暴" });
    }
    if (target.kit?.lowHp === "berserk" && target.tier >= 4 && !target.heartDemonUsed && target.hp / target.maxHp < 0.35) {
      target.heartDemonUsed = true;
      target.atkPctMod += 65;
      target.dmgRedMod += 20;
      addRage(target, 100);
      applyShield(target, target.maxHp * 0.25);
      events.push({ type: "skill", source: target.uid, name: "背水逆袭" });
    }
    if (target.id === "zhaoyun" && target.tier >= 4 && !target.heartDemonUsed && target.hp / target.maxHp < 0.4) {
      target.heartDemonUsed = true;
      target.cc = { freeze: 0, stun: 0, silence: 0 };
      applyShield(target, target.maxHp * 0.35);
      target.atkPctMod += 40;
      events.push({ type: "skill", source: target.uid, name: "单骑救主" });
    }

    // On-hit counter / heal passives
    if (opts.canTriggerCounter !== false && attacker.alive && target.alive) {
      if (target.id === "guojia" && target.tier >= 2) {
        tryApplyCC(target, attacker, "freeze", 35, 2);
      }
      if (target.id === "caiwenji" && target.tier >= 4) {
        tryApplyCC(target, attacker, "freeze", 35, 1);
      }
      if (target.id === "xiahoudun" && target.tier >= 2) {
        const lostSteps = Math.floor(((target.maxHp - target.hp) / target.maxHp) * 10);
        const bonus = target.tier >= 4 ? lostSteps * 0.08 : 0;
        dealDamage(target, attacker, 0.95 + bonus, { canTriggerCounter: false, tag: "刚烈反击" });
        attacker.atkPctMod -= 15;
      }
      if (target.id === "zhaoyun" && target.tier >= 2 && rng() < 0.4) {
        dealDamage(target, attacker, 1.0, { canTriggerCounter: false, tag: "龙胆反击" });
      }
      if (target.id === "sunce" && target.tier >= 2 && rng() < 0.45) {
        const multBoost = target.tier >= 4 ? 1.5 : 1.0;
        const truePart = Math.min(getAtk(target) * 2, attacker.maxHp * 0.06);
        dealDamage(target, attacker, 1.1 * multBoost, { canTriggerCounter: false, tag: "制霸反击" });
        if (attacker.alive) dealDamage(target, attacker, truePart / getAtk(target), { canTriggerCounter: false, ignoreDef: true, tag: "真伤" });
        applyHeal(target, target, target.maxHp * 0.12, "格挡回血");
        if (target.tier >= 3 && target.sunceStacks < 10) {
          target.sunceStacks++;
          target.atkPctMod += 10;
          target.armorPen = Math.min(95, target.armorPen + 8);
        }
      }
      if (target.id === "caocao" && target.tier >= 3) {
        applyHeal(target, target, getAtk(target) * 0.2, "治世");
      }
      if (target.id === "chengpu" && target.tier >= 4 && target.chengpuProcsThisRound < 2) {
        target.chengpuProcsThisRound++;
        applyHeal(target, target, target.maxHp * 0.08, "铁血");
      }
      // Generic kit onHit
      if (target.kit?.onHit && target.tier >= 2) {
        if (target.kit.onHit === "counter") {
          dealDamage(target, attacker, 0.9, { canTriggerCounter: false, tag: "反击" });
        } else if (target.kit.onHit === "heal" && target.chengpuProcsThisRound < 2) {
          target.chengpuProcsThisRound++;
          applyHeal(target, target, target.maxHp * 0.08, "坚毅");
        } else if (target.kit.onHit === "dodgeHeal" && rng() < 0.35) {
          applyHeal(target, target, getAtk(target) * 0.65, "幻化");
        }
      }
    }

    return dmg;
  }

  // Opening passives
  for (const u of allUnits) {
    const team = getTeam(u);
    const foes = getFoes(u);
    if (u.id === "gongsunzan") {
      const bonus = u.tier >= 2 ? 18 : 8;
      for (const m of team) {
        m.atkPctMod += bonus;
        m.dmgRedMod += u.tier >= 2 ? 12 : 8;
      }
    }
    if (u.id === "caocao" && u.tier >= 2) {
      for (const m of team) {
        m.atkPctMod += 15;
        m.dmgRedMod += 10;
      }
    }
    if (u.id === "huangyueying" && u.tier >= 3) {
      for (const m of team) m.armorPen = Math.min(95, m.armorPen + 10);
    }
    if (u.id === "huangyueying" && u.tier >= 4) {
      const top = [...team].sort((a, b) => getAtk(b) - getAtk(a))[0];
      if (top) applyShield(top, u.maxHp * 0.25);
    }
    if (u.id === "xuchu" && u.tier >= 3) applyShield(u, u.maxHp * 0.15);
    if (u.id === "zhangfei" && u.tier >= 4) addRage(u, 50);
    if (u.id === "ganning" && u.tier >= 4) addRage(u, 50);
    if (u.id === "zhouyu" && u.tier >= 4) {
      for (const f of foes) applyDot(u, f, "burn", 0.55, 3);
    }
    if (u.kit && u.tier >= 2) {
      u.atkPctMod += 18;
      if (u.tier >= 3) {
        for (const m of team) { m.atkPctMod += 8; m.dmgRedMod += 6; }
      }
    }
  }

  function performBasic(u) {
    const team = getTeam(u);
    const foes = getFoes(u);
    if (!foes.some((f) => f.alive)) return;
    events.push({ type: "action", source: u.uid, kind: "basic" });

    if (u.id === "lubu" && u.tier >= 2) {
      for (const t of pickTargets(foes, "random", 2, rng)) {
        dealDamage(u, t, 1.0, { lifestealPct: u.heartDemonUsed ? 35 : 0 });
      }
      applyHeal(u, u, (u.maxHp - u.hp) * 0.15, "乱舞");
    } else if (u.id === "zhugeliang" && u.tier >= 2) {
      for (const t of pickTargets(foes, "all")) {
        dealDamage(u, t, 0.85);
        const kinds = ["freeze", "stun", "silence"];
        tryApplyCC(u, t, kinds[Math.floor(rng() * 3)], 18, 1);
      }
    } else if (u.id === "caiwenji" && u.tier >= 2) {
      const t = pickTargets(foes, "frontFirst", 1, rng)[0];
      if (t) {
        dealDamage(u, t, 1.0);
        tryApplyCC(u, t, "freeze", 55, 1);
      }
    } else if (u.id === "weiyan") {
      const t = pickTargets(foes, "highestRage", 1, rng)[0];
      if (t) {
        dealDamage(u, t, 1.05);
        if (u.tier >= 2 && rng() < 0.85) {
          t.rage = 0;
          events.push({ type: "rage_drain", source: u.uid, target: t.uid, val: 100 });
        }
      }
    } else if (u.id === "taishici") {
      const t = pickTargets(foes, "frontFirst", 1, rng)[0];
      if (t) {
        dealDamage(u, t, 1.05);
        if (u.tier >= 3) tryApplyCC(u, t, "silence", 35, 1);
      }
      if (u.tier >= 2) {
        for (const m of team.filter((x) => x.alive)) {
          if (m.taishiciStacks < 15) {
            m.taishiciStacks++;
            m.atkPctMod += 8;
          }
        }
        applyHeal(u, u, getAtk(u) * 1.0, "穿杨");
      }
    } else if (u.id === "ganning" && u.tier >= 2) {
      const t = pickTargets(foes, "backRow", 1, rng)[0];
      if (t) dealDamage(u, t, 1.1, { lifestealPct: u.tier >= 3 ? 25 : 0 });
    } else if (u.id === "zhouyu" && u.tier >= 2) {
      for (const t of pickTargets(foes, "frontRow")) {
        dealDamage(u, t, 0.95);
        applyDot(u, t, "burn", 0.4, 2);
      }
    } else {
      const t = pickTargets(foes, u.kit?.ultMode === "backRow" ? "backRow" : "frontFirst", 1, rng)[0];
      if (t) {
        dealDamage(u, t, 1.0, { lifestealPct: u.id === "lubu" && u.heartDemonUsed ? 35 : (u.kit?.lifesteal || 0) });
        if (u.id === "diaochan" && u.tier >= 2) addRage(t, -25);
        if (u.id === "jiaxu" && u.tier >= 2) { addRage(t, -30); applyDot(u, t, "poison", 0.35, 2); }
        if (u.id === "zhangfei" && u.tier >= 2) { tryApplyCC(u, t, "stun", 40, 1); applyDot(u, t, "bleed", 0.3, 2); }
        if (u.id === "xuchu" && u.tier >= 4) tryApplyCC(u, t, "stun", 30, 1);
        if (u.id === "chengpu" && u.tier >= 3) applyDot(u, t, "burn", 0.35, 2);
        if (u.kit && u.tier >= 2) {
          if (u.kit.basicDot) applyDot(u, t, u.kit.basicDot, 0.35, 2);
          if (u.kit.basicCc) tryApplyCC(u, t, u.kit.basicCc, 38, 1);
          if (u.kit.basicRage) addRage(t, -35);
        }
      }
      if (u.id === "huatuo" && u.tier >= 2) {
        const low = pickTargets(team, "lowestHp", 1)[0];
        if (low) applyHeal(u, low, getAtk(u) * 0.8, "回春");
      }
      if (u.id === "daqiao" && u.tier >= 2) {
        const low = pickTargets(team, "lowestHp", 1)[0];
        if (low) applyShield(low, getAtk(u) * 0.9);
      }
      if (u.id === "caocao" && u.tier >= 4) {
        const top = pickTargets(team, "highestAtk", 1)[0];
        if (top) { addRage(top, 35); top.armorPen = Math.min(95, top.armorPen + 15); }
      }
    }
    addRage(u, 50);
  }

  function performUlt(u) {
    const team = getTeam(u);
    const foes = getFoes(u);
    if (!foes.some((f) => f.alive)) return;
    u.rage = 0;
    const skillName = u.isMinion ? "重击" : "绝技";
    events.push({ type: "action", source: u.uid, kind: "ult", name: skillName });

    // Sima Yi Lv300 ally ult buff
    for (const m of team) {
      if (m.alive && m.id === "simayi" && m.uid !== u.uid && m.tier >= 3) {
        m.atkPctMod += 12;
        addRage(m, 15);
      }
    }

    switch (u.id) {
      case "lubu":
        for (const t of pickTargets(foes, "all")) {
          dealDamage(u, t, 1.95, { lifestealPct: u.heartDemonUsed ? 35 : 0 });
          if (rng() < 0.6) applyDot(u, t, "bleed", 0.45, 2);
        }
        break;
      case "diaochan":
        for (const t of pickTargets(foes, "random", 3, rng)) {
          dealDamage(u, t, 1.4);
          if (rng() < 0.65) addRage(t, -40);
          t.atkPctMod -= 20;
        }
        break;
      case "jiaxu":
        for (const t of pickTargets(foes, "all")) {
          dealDamage(u, t, 1.35);
          applyDot(u, t, "poison", 0.4, 3);
          t.defPctMod -= 20;
        }
        break;
      case "gongsunzan":
        for (const t of pickTargets(foes, "frontRow")) dealDamage(u, t, 1.75);
        for (const m of team.filter((x) => x.alive)) m.dmgRedMod += 15;
        break;
      case "huatuo":
        for (const m of team.filter((x) => x.alive)) {
          applyHeal(u, m, getAtk(u) * 1.3, "青囊");
          if (rng() < 0.6) m.dots = [];
        }
        break;
      case "zhangjiao":
        for (const t of pickTargets(foes, "random", 3, rng)) {
          dealDamage(u, t, 1.45);
          tryApplyCC(u, t, "stun", u.tier >= 4 ? 55 : 35, 1);
        }
        break;
      case "simayi": {
        const targets = pickTargets(foes, "all");
        for (const t of targets) {
          dealDamage(u, t, 1.75, { lifestealPct: 25 });
        }
        if (u.tier >= 4 && targets[0] && targets[0].alive) {
          const trueDmg = Math.min(getAtk(u) * 2.5, targets[0].hp * 0.1);
          dealDamage(u, targets[0], trueDmg / getAtk(u), { ignoreDef: true, tag: "冢虎真伤" });
        }
        break;
      }
      case "guojia":
        for (const t of pickTargets(foes, "all")) {
          dealDamage(u, t, 1.35);
          tryApplyCC(u, t, "freeze", 35, 2);
        }
        break;
      case "caocao":
        for (const t of pickTargets(foes, "all")) dealDamage(u, t, 1.4);
        for (const m of team.filter((x) => x.alive)) {
          m.atkPctMod += 20;
          m.dmgRedMod += 15;
          addRage(m, 20);
        }
        break;
      case "xiahoudun":
        for (const t of pickTargets(foes, "frontRow")) dealDamage(u, t, 2.25);
        applyShield(u, u.maxHp * 0.2);
        u.dmgRedMod += 30;
        break;
      case "caiwenji": {
        for (const t of pickTargets(foes, "random", 3, rng)) {
          dealDamage(u, t, 1.3);
          tryApplyCC(u, t, "freeze", 50, 2);
        }
        const low = pickTargets(team, "lowestHp", 1)[0];
        if (low) applyHeal(u, low, getAtk(u) * 1.2, "胡笳");
        break;
      }
      case "xuchu": {
        const t = pickTargets(foes, "frontFirst", 1)[0];
        if (t) { dealDamage(u, t, 2.4); tryApplyCC(u, t, "stun", 60, 2); }
        break;
      }
      case "zhugeliang":
        for (const t of pickTargets(foes, "all")) {
          dealDamage(u, t, 1.8);
          const r = rng();
          if (r < 0.3) tryApplyCC(u, t, "freeze", 30, 2);
          else if (r < 0.6) tryApplyCC(u, t, "stun", 30, 2);
          else tryApplyCC(u, t, "silence", 30, 2);
        }
        break;
      case "guanyu":
        for (const t of pickTargets(foes, "lowestHp", 2)) {
          dealDamage(u, t, 2.35, { extraCrit: 15, tag: "青龙斩" });
        }
        break;
      case "zhaoyun":
        for (const t of pickTargets(foes, "random", 3, rng)) {
          dealDamage(u, t, 2.1, { extraCrit: 15 });
        }
        break;
      case "zhangfei":
        for (const t of pickTargets(foes, "frontRow")) {
          dealDamage(u, t, 1.9);
          tryApplyCC(u, t, "stun", 65, 2);
          if (u.tier >= 4) t.defPctMod -= 20;
        }
        break;
      case "weiyan":
        for (const t of pickTargets(foes, "highestRage", 2)) {
          dealDamage(u, t, 1.8);
          addRage(t, -60);
        }
        break;
      case "huangyueying": {
        for (const m of team.filter((x) => x.alive)) applyHeal(u, m, getAtk(u) * 1.0, "流马");
        const top = pickTargets(team, "highestAtk", 1)[0];
        if (top) { top.atkPctMod += 25; top.crit = Math.min(95, top.crit + 20); }
        break;
      }
      case "sunce":
        for (const t of pickTargets(foes, "all")) {
          dealDamage(u, t, 1.75);
          applyDot(u, t, "burn", 0.4, 2);
        }
        u.dmgRedMod += 25;
        applyShield(u, u.maxHp * 0.25);
        break;
      case "zhouyu":
        for (const t of pickTargets(foes, "all")) {
          const hasBurn = t.dots.some((d) => d.kind === "burn");
          dealDamage(u, t, hasBurn ? 2.1 : 1.65, { tag: hasBurn ? "引爆" : null });
          applyDot(u, t, "burn", 0.55, 3);
        }
        break;
      case "taishici":
        for (const t of pickTargets(foes, "random", 3, rng)) dealDamage(u, t, 1.7);
        for (const m of team.filter((x) => x.alive)) {
          if (m.taishiciStacks < 15) {
            m.taishiciStacks++;
            m.atkPctMod += 12;
            m.crit = Math.min(95, m.crit + 8);
          }
        }
        break;
      case "ganning":
        for (const t of pickTargets(foes, "backRow").slice(0, 2)) {
          dealDamage(u, t, 2.4, { lifestealPct: u.tier >= 3 ? 25 : 0 });
          tryApplyCC(u, t, "silence", 60, 2);
        }
        break;
      case "daqiao":
        for (const m of team.filter((x) => x.alive)) {
          applyHeal(u, m, getAtk(u) * 1.15, "国色");
          m.dmgRedMod += 15;
          m.atkPctMod += 15;
        }
        break;
      case "chengpu":
        for (const t of pickTargets(foes, "frontRow")) {
          dealDamage(u, t, 1.85);
          applyDot(u, t, "burn", 0.4, 2);
        }
        applyShield(u, u.maxHp * 0.2);
        break;
      default: {
        const k = u.kit;
        if (k) {
          if (k.ultMode === "healAll") {
            for (const m of team.filter((x) => x.alive)) {
              applyHeal(u, m, getAtk(u) * (k.ultMult || 1.2), "救护");
              if (k.teamAtk) m.atkPctMod += k.teamAtk;
              if (k.teamRage) addRage(m, k.teamRage);
              if (k.shieldPct) applyShield(m, u.maxHp * (k.shieldPct / 100));
            }
            if (k.cc) {
              for (const f of pickTargets(foes, "random", 2, rng)) tryApplyCC(u, f, k.cc, k.ccChance || 35, 1);
            }
          } else {
            const count = k.ultMode === "random" ? 3 : k.ultMode === "lowestHp" ? 2 : k.ultMode === "backRow" ? 2 : undefined;
            const targets = pickTargets(foes, k.ultMode || "frontFirst", count || 1, rng);
            for (const t of targets) {
              dealDamage(u, t, k.ultMult || 1.75, { lifestealPct: k.lifesteal || 0 });
              if (k.cc) tryApplyCC(u, t, k.cc, k.ccChance || 40, 2);
              if (k.dot) applyDot(u, t, k.dot, 0.42, 2);
              if (k.rageDelta) addRage(t, k.rageDelta);
            }
            if (k.shieldPct) applyShield(u, u.maxHp * (k.shieldPct / 100));
            if (k.teamAtk) for (const m of team.filter((x) => x.alive)) m.atkPctMod += k.teamAtk;
            if (k.teamRage) for (const m of team.filter((x) => x.alive)) addRage(m, k.teamRage);
          }
        } else {
          const t = pickTargets(foes, "frontFirst", 1)[0];
          if (t) dealDamage(u, t, 1.65);
        }
        break;
      }
    }
  }

  let round = 0;
  for (round = 1; round <= maxRounds; round++) {
    events.push({ type: "round", round });
    for (const u of allUnits) u.chengpuProcsThisRound = 0;

    // Sort by SPD descending
    const order = allUnits.filter((u) => u.alive).sort((a, b) => b.spd - a.spd || (a.side === "ally" ? -1 : 1));

    for (const u of order) {
      if (!u.alive) continue;
      if (!allies.some((a) => a.alive) || !enemies.some((e) => e.alive)) break;

      // Process DoTs at start of unit's turn
      if (u.dots.length > 0) {
        const nextDots = [];
        for (const d of u.dots) {
          if (!u.alive) break;
          const dmg = Math.max(1, Math.round(d.dmg * (d.ignoreDef ? 1 : Math.max(0.25, 1 - getDmgRed(u) / 100))));
          const absorb = Math.min(u.shield, dmg);
          u.shield -= absorb;
          u.hp = Math.max(0, u.hp - (dmg - absorb));
          u.totalTaken += dmg;
          const srcUnit = allUnits.find((x) => x.uid === d.sourceUid);
          if (srcUnit) {
            srcUnit.totalDmg += dmg;
            if (d.kind === "burn" && srcUnit.id === "zhouyu" && srcUnit.tier >= 3 && srcUnit.alive) {
              applyHeal(srcUnit, srcUnit, getAtk(srcUnit) * 0.08, "烈焰回春");
            }
          }
          events.push({ type: "dmg", source: d.sourceUid, target: u.uid, val: dmg, hp: u.hp, maxHp: u.maxHp, tag: d.kind });
          if (u.hp <= 0) {
            handleDeath(u, srcUnit || null);
            break;
          }
          if (d.turns > 1) nextDots.push({ ...d, turns: d.turns - 1 });
        }
        u.dots = nextDots;
        if (!u.alive) continue;
      }

      // Check freeze / stun
      if (u.cc.freeze > 0 || u.cc.stun > 0) {
        const kind = u.cc.freeze > 0 ? "freeze" : "stun";
        events.push({ type: "skip", target: u.uid, kind });
        if (u.cc.freeze > 0) u.cc.freeze--;
        if (u.cc.stun > 0) u.cc.stun--;
        continue;
      }

      const silenced = u.cc.silence > 0;
      if (u.cc.silence > 0) u.cc.silence--;

      if (u.rage >= 100 && !silenced) {
        performUlt(u);
      } else {
        performBasic(u);
        if (u.id === "taishici" && u.tier >= 4 && u.alive && rng() < 0.5) {
          performBasic(u);
        }
      }
    }

    if (!allies.some((a) => a.alive) || !enemies.some((e) => e.alive)) break;

    // End-of-round passives
    for (const u of allUnits.filter((x) => x.alive)) {
      if (u.id === "simayi" && u.tier >= 2) {
        u.atkPctMod += 18;
        u.dmgRedMod += 5;
        if (round === 3 && u.tier >= 4) {
          u.armorPen = Math.min(95, u.armorPen + 40);
          u.crit = Math.min(95, u.crit + 25);
        }
      }
      if (u.id === "sunce" && u.tier >= 4 && u.hp / u.maxHp < 0.5) {
        applyHeal(u, u, u.maxHp * 0.15, "霸王");
      }
      if (u.id === "daqiao" && u.tier >= 3) {
        const top = pickTargets(getTeam(u), "highestAtk", 1)[0];
        if (top) addRage(top, 10);
      }
      if (u.id === "diaochan" && u.tier >= 3) {
        const topFoe = pickTargets(getFoes(u), "highestAtk", 1)[0];
        if (topFoe) addRage(topFoe, -15);
      }
      if (u.kit?.perRound && u.tier >= 2) {
        if (u.kit.perRound === "selfAtk") { u.atkPctMod += 12; u.dmgRedMod += 3; }
        else if (u.kit.perRound === "teamAtk") { for (const m of getTeam(u).filter((x) => x.alive)) m.atkPctMod += 6; }
        else if (u.kit.perRound === "teamHeal") { for (const m of getTeam(u).filter((x) => x.alive)) applyHeal(u, m, getAtk(u) * 0.45, "仁德"); }
      }
    }
  }

  const alliesAlive = allies.some((a) => a.alive);
  const enemiesAlive = enemies.some((e) => e.alive);
  const win = alliesAlive && !enemiesAlive;

  const mapSummary = (list) =>
    list.map((u) => ({
      uid: u.uid,
      id: u.id,
      name: u.name,
      sprite: u.sprite,
      rarity: u.rarity,
      pos: u.pos,
      alive: u.alive,
      hp: u.hp,
      maxHp: u.maxHp,
      totalDmg: u.totalDmg,
      totalTaken: u.totalTaken,
      totalHeal: u.totalHeal,
      ccInflicted: u.ccInflicted,
      kills: u.kills,
    }));

  return {
    win,
    rounds: Math.min(round, maxRounds),
    seed,
    initialUnits: [...allyInput.map((u) => ({ ...u, side: "ally" })), ...enemyInput.map((u) => ({ ...u, side: "enemy" }))],
    events,
    summary: {
      allies: mapSummary(allies),
      enemies: mapSummary(enemies),
    },
  };
}

export function runMultiAttempt(allyInput, enemyInput, maxAttempts = 10, baseSeed = Date.now()) {
  let best = null;
  for (let i = 0; i < maxAttempts; i++) {
    const res = runBattle(allyInput, enemyInput, { seed: (baseSeed + i * 7919) >>> 0 });
    if (res.win) {
      return { ...res, attempts: i + 1 };
    }
    const enemyRemHp = res.summary.enemies.reduce((s, e) => s + e.hp, 0);
    if (!best || enemyRemHp < best.enemyRemHp) {
      best = { res, enemyRemHp };
    }
  }
  return { ...best.res, attempts: maxAttempts };
}
