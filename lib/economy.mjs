// 2-Currency Economy (Copper Coin from Combat, Spark from Token Burn),
// tightened conversion & pacing, uncapped infinite leveling & breakthroughs.
import { EQUIP_SLOTS, GENERAL_MAP, GENERALS, RARITIES, computeFactionAura, getHistoryChapter } from "./catalog.mjs";

export const DAILY_FIRST_BURN_LIMIT = 30000;
export const DAILY_FIRST_BURN_MULT = 1.5;
export const SPARK_PER_EQUIV_1K = 1.5;
export const REFINE_SPARK_COST = 50;

// Breakthrough milestones: 100, 200, 300, 500, 700, 900, then +300 infinitely.
export const FIXED_BREAKTHROUGHS = [100, 200, 300, 500, 700, 900];

export function nextBreakthroughLevel(breakthroughTier) {
  const t = Math.max(0, Math.floor(breakthroughTier));
  if (t < FIXED_BREAKTHROUGHS.length) return FIXED_BREAKTHROUGHS[t];
  return 900 + (t - FIXED_BREAKTHROUGHS.length + 1) * 300;
}

export function breakthroughTierForLevel(level) {
  let t = 0;
  while (level > nextBreakthroughLevel(t)) t++;
  return t;
}

// Breakthroughs now cost Copper Coins (earned strictly from combat/idle farming/tower).
export function breakthroughCoinCost(breakthroughTier) {
  const t = Math.max(0, Math.floor(breakthroughTier));
  const fixedCosts = [4000, 18000, 55000, 140000, 320000, 700000];
  if (t < fixedCosts.length) return fixedCosts[t];
  const extra = t - fixedCosts.length + 1;
  return Math.round(700000 * Math.pow(1.48, Math.min(extra, 36)) + extra * 250000);
}

// Uncapped level coin cost: smooth escalation without float overflow even past Lv.10000.
export function coinCostForLevel(level) {
  const L = Math.max(1, Math.floor(level));
  if (L <= 100) {
    return Math.round(120 * Math.pow(1.036, L - 1) + L * 18);
  }
  return Math.round(120 * Math.pow(1.036, Math.min(L - 1, 850)) * (1 + Math.max(0, L - 850) * 0.018) + 0.12 * Math.pow(L, 1.72));
}

export function equipCoinCost(equipLevel) {
  const L = Math.max(1, Math.floor(equipLevel));
  return Math.round(90 * Math.pow(1.032, Math.min(L - 1, 800)) + 0.07 * Math.pow(L, 1.62));
}

// Star tiers: 1..20 (5 yellow, 5 purple, 5 orange, 5 red), 21+ uncapped Crown stars (皇冠1★..皇冠999999★+).
export const CROWN_START_STAR = 21;
export const PRESET_CROWN_STAR = 25;

export function shardCostForStar(currentStar) {
  const s = Math.max(1, Math.floor(currentStar));
  if (s < 5) return 15 + (s - 1) * 10;
  if (s < 10) return 60 + (s - 5) * 15;
  if (s < 15) return 140 + (s - 10) * 25;
  if (s < 20) return 260 + (s - 15) * 40;
  const crownStep = s - 20;
  return Math.round(450 + crownStep * 75 + Math.pow(Math.max(0, crownStep - 4), 1.35) * 45);
}

export function formatStarLabel(star) {
  const s = Math.max(1, Math.floor(star));
  if (s >= CROWN_START_STAR) return `皇冠${s - 20}★`;
  const tiers = ["黄", "紫", "橙", "红"];
  const idx = Math.floor((s - 1) / 5);
  const sub = ((s - 1) % 5) + 1;
  return `${tiers[idx]}${sub}★`;
}

export function computeGeneralStats(generalRow, codexBonusPct = 0, aura = { atkPct: 0, hpPct: 0, ctrlHit: 0 }) {
  const tpl = GENERAL_MAP[generalRow.id];
  if (!tpl) throw new Error(`Unknown general id: ${generalRow.id}`);

  const level = Math.max(1, Math.floor(generalRow.level || 1));
  const star = Math.max(1, Math.floor(generalRow.star || 1));
  const bt = Math.max(0, Math.floor(generalRow.breakthroughTier || 0));

  const lvScale = 1 + (level - 1) * 0.16 + Math.pow(Math.max(0, level - 1), 1.42) * 0.055;
  const btMult = Math.pow(1.22, Math.min(bt, 30)) * (1 + Math.max(0, bt - 30) * 0.25);
  const starMult = 1 + (star - 1) * 0.18 + Math.max(0, star - 5) * 0.12;
  const codexMult = 1 + codexBonusPct / 100;

  const equips = generalRow.equips || { weapon: 1, helmet: 1, armor: 1, core: 1 };
  const weaponAtk = EQUIP_SLOTS[0].base + (Math.max(1, equips.weapon || 1) - 1) * EQUIP_SLOTS[0].growth * (1 + Math.floor((equips.weapon || 1) / 100) * 0.5);
  const helmetHp  = EQUIP_SLOTS[1].base + (Math.max(1, equips.helmet || 1) - 1) * EQUIP_SLOTS[1].growth * (1 + Math.floor((equips.helmet || 1) / 100) * 0.5);
  const armorDef  = EQUIP_SLOTS[2].base + (Math.max(1, equips.armor || 1) - 1) * EQUIP_SLOTS[2].growth * (1 + Math.floor((equips.armor || 1) / 100) * 0.5);
  const coreSpd   = EQUIP_SLOTS[3].base + Math.min(80, Math.floor((Math.max(1, equips.core || 1) - 1) * EQUIP_SLOTS[3].growth));

  const refines = Array.isArray(generalRow.refines) ? generalRow.refines : [];
  const bonus = { atkPct: 0, hpPct: 0, armorPen: 0, dmgRed: 0, crit: 0, ctrlRes: 0 };
  for (const r of refines) {
    if (r && typeof bonus[r.stat] === "number") bonus[r.stat] += Number(r.val) || 0;
  }

  const passiveAtkPct = (level >= 100 ? 15 : 0) + (level >= 300 ? 15 : 0);
  const passiveHpPct = (level >= 100 ? 15 : 0) + (level >= 300 ? 15 : 0);

  const hp = Math.round((tpl.base.hp * lvScale * btMult * starMult + helmetHp) * codexMult * (1 + (bonus.hpPct + aura.hpPct + passiveHpPct) / 100));
  const atk = Math.round((tpl.base.atk * lvScale * btMult * starMult + weaponAtk) * codexMult * (1 + (bonus.atkPct + aura.atkPct + passiveAtkPct) / 100));
  const def = Math.round((tpl.base.def * (1 + (level - 1) * 0.08) * Math.pow(1.12, Math.min(bt, 30)) * (1 + (star - 1) * 0.1) + armorDef) * codexMult);
  const spd = Math.round(tpl.base.spd + coreSpd + Math.min(60, bt * 3) + Math.min(40, (star - 1) * 1.5));

  const unlockedTier = level >= 700 ? 4 : level >= 300 ? 3 : level >= 100 ? 2 : 1;

  return {
    hp,
    atk,
    def,
    spd,
    crit: Math.min(95, tpl.base.crit + bonus.crit + (star >= 5 ? 5 : 0) + (level >= 100 && tpl.id === "lubu" ? 15 : 0)),
    cdmg: tpl.base.cdmg + Math.max(0, Math.min(star, PRESET_CROWN_STAR) - 1) * 4 + Math.max(0, star - PRESET_CROWN_STAR) * 1,
    armorPen: Math.min(95, tpl.base.armorPen + bonus.armorPen + (level >= 100 && tpl.id === "lubu" ? 20 : 0)),
    dmgRed: Math.min(78, tpl.base.dmgRed + bonus.dmgRed + (bt >= 3 ? 6 : 0)),
    ctrlHit: Math.min(90, tpl.base.ctrlHit + aura.ctrlHit + (level >= 100 && tpl.role === "control" ? 15 : 0)),
    ctrlRes: Math.min(85, tpl.base.ctrlRes + bonus.ctrlRes + (level >= 300 ? 10 : 0)),
    unlockedTier,
  };
}

export function computePower(stats) {
  return Math.round(
    stats.hp * 0.35 +
    stats.atk * 4.2 +
    stats.def * 2.1 +
    stats.spd * 8 +
    (stats.crit + stats.armorPen + stats.dmgRed) * 35
  );
}

export function computeGlobalCodexBonus(generalRows) {
  let pct = 0;
  for (const g of generalRows) {
    pct += 0.8 + Math.max(0, (g.star || 1) - 1) * 0.25;
  }
  return Math.round(pct * 10) / 10;
}

export function computeOverheatMultiplier(lastBurnAtMs, currentCombo, nowMs) {
  if (!lastBurnAtMs) return { combo: 1, mult: 1.0 };
  const delta = nowMs - lastBurnAtMs;
  if (delta > 15 * 60 * 1000) {
    return { combo: 1, mult: 1.0 };
  }
  const nextCombo = Math.min(20, (currentCombo || 0) + 1);
  const mult = nextCombo >= 12 ? 1.25 : nextCombo >= 6 ? 1.15 : nextCombo >= 3 ? 1.08 : 1.0;
  return { combo: nextCombo, mult };
}

export function torchAtkBonusPct(tier) {
  if (tier >= 3) return 22;
  if (tier === 2) return 15;
  if (tier === 1) return 8;
  return 0;
}

export function torchName(tier) {
  if (tier >= 3) return "焚天火把";
  if (tier === 2) return "赤焰火把";
  if (tier === 1) return "火星火把";
  return "未点燃";
}

export function torchDurationMinutes(tier) {
  if (tier >= 3) return 45;
  if (tier === 2) return 30;
  if (tier === 1) return 15;
  return 0;
}

export function torchDurationMs(tier) {
  return torchDurationMinutes(tier) * 60 * 1000;
}

export function normalizeTorchInventory(value) {
  let source = value;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = {};
    }
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) source = {};
  const inventory = { 1: 0, 2: 0, 3: 0 };
  for (const tier of [1, 2, 3]) {
    const raw = source[tier] ?? source[String(tier)];
    inventory[tier] = Math.max(0, Math.floor(Number(raw) || 0));
  }
  return inventory;
}

// Every 10 cleared main stages opens one stage chest. Every 50th stage adds
// five random-tier torches to the same automatically opened chest.
export function generateStageChest(stage, rng = Math.random) {
  const s = Math.max(1, Math.floor(Number(stage) || 0));
  if (s % 10 !== 0) return null;
  const chapter = getHistoryChapter(s);
  const roll = () => {
    const value = Number(typeof rng === "function" ? rng() : Math.random());
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(0.999999, value));
  };

  const baseCoin = Math.round(
    (48 * Math.pow(1.045, Math.min(s, 300)) + s * 22) * 1.8 + 260 + chapter.index * 140
  );
  const rarityPool = s < 200
    ? ["R", "SR"]
    : s < 400
      ? ["SR", "R", "SSR"]
      : s < 700
        ? ["SR", "SSR", "R"]
        : ["SSR", "UR", "SR"];
  const candidates = GENERALS.filter((g) => rarityPool.includes(g.rarity));
  const general = candidates[Math.min(candidates.length - 1, Math.floor(roll() * candidates.length))] || GENERALS[0];
  const shardAmount = Math.max(2, Math.round(2 + s / 40 + chapter.index * 0.7));

  const torches = [];
  if (s % 50 === 0) {
    for (let i = 0; i < 5; i++) {
      const r = roll();
      const tier = r < 0.6 ? 1 : r < 0.9 ? 2 : 3;
      torches.push({
        tier,
        name: torchName(tier),
        durationMinutes: torchDurationMinutes(tier),
      });
    }
  }

  const torchCounts = torches.reduce((counts, torch) => {
    counts[torch.tier] = (counts[torch.tier] || 0) + 1;
    return counts;
  }, {});

  return {
    id: `stage_chest_${s}`,
    stage: s,
    kind: s % 50 === 0 ? "golden" : "standard",
    title: s % 50 === 0 ? "五十关·鎏金宝箱" : "十关·行军宝箱",
    opened: true,
    era: chapter.era,
    chapterId: chapter.id,
    emberCoin: baseCoin,
    shard: {
      generalId: general.id,
      name: general.name,
      rarity: general.rarity,
      amount: shardAmount,
    },
    torches,
    torchCounts,
  };
}

// Convert a single usage row into Spark (Token-only currency) and Torch state.
// Tightened 100K/day calibration: ~170 Spark/day (~1.7 pulls/day), zero Copper Coins.
export function calculateTokenConversion({
  input = 0,
  output = 0,
  reasoning = 0,
  cacheRead = 0,
  cacheWrite = 0,
  includeCacheTokens = false,
  dailyEffectiveUsed = 0,
  comboMult = 1.0,
  weeklyMult = 1.0,
  accumulators = { sparkFrac: 0 },
}) {
  const effectiveTokens = Math.max(
    0,
    Math.round(
      input * 1.0 +
      output * 1.0 +
      reasoning * 1.5 +
      (includeCacheTokens ? (cacheRead + cacheWrite) * 0.1 : 0)
    )
  );
  if (effectiveTokens <= 0) {
    return {
      effectiveTokens: 0,
      equivTokens: 0,
      spark: 0,
      torchTier: 0,
      nextAccumulators: { sparkFrac: accumulators.sparkFrac || 0 },
    };
  }

  let remaining = effectiveTokens;
  let cursor = dailyEffectiveUsed;
  let equiv = 0;

  // Tier 1: [0, 30K) -> 1.5x
  if (cursor < DAILY_FIRST_BURN_LIMIT && remaining > 0) {
    const take = Math.min(remaining, DAILY_FIRST_BURN_LIMIT - cursor);
    equiv += take * DAILY_FIRST_BURN_MULT;
    remaining -= take;
    cursor += take;
  }
  // Tier 2: [30K, 200K) -> 1.0x
  if (cursor < 200000 && remaining > 0) {
    const take = Math.min(remaining, 200000 - cursor);
    equiv += take * 1.0;
    remaining -= take;
    cursor += take;
  }
  // Tier 3: [200K, 800K) -> 0.60x
  if (cursor < 800000 && remaining > 0) {
    const take = Math.min(remaining, 800000 - cursor);
    equiv += take * 0.60;
    remaining -= take;
    cursor += take;
  }
  // Tier 4: [800K, inf) -> 0.35x
  if (remaining > 0) {
    equiv += remaining * 0.35;
  }

  const finalEquiv = equiv * comboMult * weeklyMult;
  const rawSpark = (accumulators.sparkFrac || 0) + (finalEquiv / 1000) * SPARK_PER_EQUIV_1K;
  const spark = Math.floor(rawSpark);
  const nextSparkFrac = rawSpark - spark;

  const torchTier = (comboMult >= 1.25 || effectiveTokens >= 40000)
    ? 3
    : (comboMult >= 1.15 || effectiveTokens >= 15000)
      ? 2
      : 1;

  return {
    effectiveTokens,
    equivTokens: Math.round(finalEquiv),
    spark,
    torchTier,
    nextAccumulators: {
      sparkFrac: nextSparkFrac,
    },
  };
}

export function rollGachaPulls({
  count,
  pitySsr = 0,
  pityUr = 0,
  wishlist = { ur: "lubu", ssr: ["guojia", "taishici"] },
  wishlistUrGuarantee = false,
  wishlistSsrGuarantee = false,
  rng = Math.random,
}) {
  const results = [];
  let curSsr = pitySsr;
  let curUr = pityUr;
  let urGuar = wishlistUrGuarantee;
  let ssrGuar = wishlistSsrGuarantee;

  const byRarity = {
    UR: GENERALS.filter((g) => g.rarity === "UR"),
    SSR: GENERALS.filter((g) => g.rarity === "SSR"),
    SR: GENERALS.filter((g) => g.rarity === "SR"),
    R: GENERALS.filter((g) => g.rarity === "R"),
  };

  for (let i = 0; i < count; i++) {
    curSsr++;
    curUr++;

    let rarity;
    if (curUr >= 100) {
      rarity = "UR";
    } else if (curSsr >= 50) {
      rarity = rng() < 0.06 ? "UR" : "SSR";
    } else if (count === 10 && i === 9 && !results.some((x) => x.rarity !== "R")) {
      const roll = rng() * 40;
      rarity = roll < 1.5 ? "UR" : roll < 10 ? "SSR" : "SR";
    } else {
      const roll = rng() * 100;
      if (roll < 1.5) rarity = "UR";
      else if (roll < 10.0) rarity = "SSR";
      else if (roll < 40.0) rarity = "SR";
      else rarity = "R";
    }

    let picked;
    if (rarity === "UR") {
      curUr = 0;
      curSsr = 0;
      const wishUr = wishlist?.ur && GENERAL_MAP[wishlist.ur]?.rarity === "UR" ? GENERAL_MAP[wishlist.ur] : null;
      if (wishUr && (urGuar || rng() < 0.5)) {
        picked = wishUr;
        urGuar = false;
      } else {
        const pool = byRarity.UR;
        picked = pool[Math.floor(rng() * pool.length)];
        if (wishUr && picked.id !== wishUr.id) urGuar = true;
      }
    } else if (rarity === "SSR") {
      curSsr = 0;
      const wishList = Array.isArray(wishlist?.ssr)
        ? wishlist.ssr.map((id) => GENERAL_MAP[id]).filter((g) => g && g.rarity === "SSR")
        : [];
      if (wishList.length > 0 && (ssrGuar || rng() < 0.5)) {
        picked = wishList[Math.floor(rng() * wishList.length)];
        ssrGuar = false;
      } else {
        const pool = byRarity.SSR;
        picked = pool[Math.floor(rng() * pool.length)];
        if (wishList.length > 0 && !wishList.some((w) => w.id === picked.id)) ssrGuar = true;
      }
    } else {
      const pool = byRarity[rarity];
      picked = pool[Math.floor(rng() * pool.length)];
    }

    results.push({
      id: picked.id,
      name: picked.name,
      rarity: picked.rarity,
      faction: picked.faction,
      role: picked.role,
      sprite: picked.sprite,
    });
  }

  return {
    results,
    pitySsr: curSsr,
    pityUr: curUr,
    wishlistUrGuarantee: urGuar,
    wishlistSsrGuarantee: ssrGuar,
  };
}

export function rollRefineSlots(rng = Math.random) {
  const REFINE_STATS = [
    { id: "atkPct",    name: "攻击", unit: "%", min: 2, max: 18 },
    { id: "hpPct",     name: "生命", unit: "%", min: 2, max: 18 },
    { id: "armorPen",  name: "破甲", unit: "%", min: 3, max: 22 },
    { id: "dmgRed",    name: "减伤", unit: "%", min: 2, max: 16 },
    { id: "crit",      name: "暴击", unit: "%", min: 2, max: 16 },
    { id: "ctrlRes",   name: "免控", unit: "%", min: 3, max: 20 },
  ];
  const slots = [];
  for (let i = 0; i < 3; i++) {
    const def = REFINE_STATS[Math.floor(rng() * REFINE_STATS.length)];
    const t = Math.pow(rng(), 1.35);
    const val = Math.round((def.min + (def.max - def.min) * t) * 10) / 10;
    const tier = val >= def.max * 0.8 ? "red" : val >= def.max * 0.55 ? "orange" : "blue";
    slots.push({ stat: def.id, name: def.name, val, unit: def.unit, tier });
  }
  return slots;
}
