// Local-only developer GM tools. All mutations are explicit, validated and
// persisted in the same SQLite save as normal gameplay.
import { randomUUID } from "node:crypto";
import {
  BATTLE_MAPS,
  BATTLE_MAP_BY_ID,
  EQUIP_SLOTS,
  GENERAL_MAP,
  GENERALS,
  REFINE_STATS,
  getHighestUnlockedMap,
} from "./catalog.mjs";
import {
  PRESET_CROWN_STAR,
  REFINE_SPARK_COST,
  breakthroughTierForLevel,
  nextBreakthroughLevel,
  normalizeTorchInventory,
} from "./economy.mjs";

const DEFAULT_EQUIPS = Object.freeze({ weapon: 1, helmet: 1, armor: 1, core: 1 });

export const GM_LIMITS = Object.freeze({
  maxResource: 999_999_999_999_999,
  maxStage: 1_000_000,
  maxTowerFloor: 1_000_000,
  maxGeneralLevel: 1_000_000,
  maxBreakthroughTier: 100_000,
  maxEquipLevel: 1_000_000,
  maxShards: 999_999_999_999,
  maxPity: 1_000_000,
  maxKills: 9_999_999_999,
  maxCombo: 1_000_000,
  maxUsageTokens: 999_999_999_999,
  maxStar: 1_000_019,
  presetStar: PRESET_CROWN_STAR,
  presetLevel: 1200,
  presetEquipLevel: 1000,
  presetShards: 99_999,
  refineSparkCost: REFINE_SPARK_COST,
});

const PLAYER_NUMERIC_FIELDS = Object.freeze({
  emberCoin: ["ember_coin", 0, GM_LIMITS.maxResource],
  spark: ["spark", 0, GM_LIMITS.maxResource],
  mainStage: ["main_stage", 1, GM_LIMITS.maxStage],
  towerFloor: ["tower_floor", 1, GM_LIMITS.maxTowerFloor],
  pitySsr: ["pity_ssr", 0, GM_LIMITS.maxPity],
  pityUr: ["pity_ur", 0, GM_LIMITS.maxPity],
  farmKills: ["farm_kills", 0, GM_LIMITS.maxKills],
  comboCount: ["combo_count", 0, GM_LIMITS.maxCombo],
  totalRawTokens: ["total_raw_tokens", 0, GM_LIMITS.maxResource],
  totalEffectiveTokens: ["total_effective_tokens", 0, GM_LIMITS.maxResource],
  totalRequests: ["total_requests", 0, GM_LIMITS.maxKills],
});

const WEEKLY_FIELDS = Object.freeze({
  combatWins: ["combat_wins", 0, GM_LIMITS.maxResource],
  recruitCount: ["recruit_count", 0, GM_LIMITS.maxResource],
  burnedTokens: ["burned_tokens", 0, GM_LIMITS.maxResource],
});

const PERFECT_REFINES = Object.freeze([
  { stat: "atkPct", name: "攻击", val: 18, unit: "%", tier: "red" },
  { stat: "hpPct", name: "生命", val: 18, unit: "%", tier: "red" },
  { stat: "armorPen", name: "破甲", val: 22, unit: "%", tier: "red" },
]);

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function hasValue(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key)
    && obj[key] !== ""
    && obj[key] !== null
    && obj[key] !== undefined;
}

function toInt(value, label, min, max) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new Error(`${label} 需为 ${min}~${max} 的整数`);
  }
  return n;
}

function toBool(value, label) {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || value === "true") return true;
  if (value === 0 || value === "0" || value === "false") return false;
  throw new Error(`${label} 需为布尔值`);
}

function safeJson(text, fallback) {
  try {
    const parsed = JSON.parse(text);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function normalizeEquips(raw) {
  const source = isPlainObject(raw) ? raw : {};
  const result = {};
  for (const slot of EQUIP_SLOTS) {
    const value = Number(source[slot.id]);
    result[slot.id] = Number.isSafeInteger(value) && value >= 1 ? value : 1;
  }
  return result;
}

function readGeneral(row) {
  return {
    id: row.id,
    level: row.level,
    breakthroughTier: row.breakthrough_tier,
    star: row.star,
    shards: row.shards,
    spentCoin: row.spent_coin || 0,
    equips: normalizeEquips(safeJson(row.equips_json, DEFAULT_EQUIPS)),
    refines: Array.isArray(safeJson(row.refines_json, []))
      ? safeJson(row.refines_json, []).slice(0, 3)
      : [],
  };
}

function cleanLabel(value, maxLength) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function createGmTools({
  db,
  getPlayerRow,
  feedUsage,
  getOrCreateWeeklyRow,
  localDateKey,
}) {
  function snapshot() {
    const p = getPlayerRow();
    const ownedRows = db.all("SELECT * FROM generals").map(readGeneral).filter((g) => GENERAL_MAP[g.id]);
    const ownedMap = new Map(ownedRows.map((g) => [g.id, g]));
    const formRows = db.all("SELECT slot, general_id FROM formation ORDER BY slot ASC");
    const formMap = new Map(formRows.map((row) => [row.slot, row.general_id || null]));
    const formation = Array.from({ length: 5 }, (_, i) => formMap.get(i + 1) || null);
    const { ev, row: weekRow } = getOrCreateWeeklyRow();
    const todayKey = localDateKey();
    const daily = db.get("SELECT * FROM daily_stats WHERE date_key = ?", todayKey)
      || { date_key: todayKey, raw_tokens: 0, effective_tokens: 0, requests: 0 };

    const rawMap = BATTLE_MAP_BY_ID[p.active_map_id];
    const activeMapId = rawMap && p.main_stage >= rawMap.unlockStage
      ? rawMap.id
      : getHighestUnlockedMap(p.main_stage).id;
    const nowMs = Date.now();
    const torchRemainingSeconds = Math.max(0, Math.ceil(((p.torch_until_ms || 0) - nowMs) / 1000));
    const claimed = safeJson(weekRow.claimed_json, []);

    return {
      player: {
        emberCoin: p.ember_coin,
        spark: p.spark,
        mainStage: p.main_stage,
        towerFloor: p.tower_floor,
        pitySsr: p.pity_ssr,
        pityUr: p.pity_ur,
        stageStuck: !!p.stage_stuck,
        farmKills: p.farm_kills || 0,
        activeMapId,
        torchTier: p.torch_tier || 0,
        torchRemainingSeconds,
        torchInventory: normalizeTorchInventory(p.torch_inventory_json),
        comboCount: p.combo_count || 0,
        totalRawTokens: p.total_raw_tokens || 0,
        totalEffectiveTokens: p.total_effective_tokens || 0,
        totalRequests: p.total_requests || 0,
      },
      daily: {
        dateKey: daily.date_key,
        rawTokens: daily.raw_tokens || 0,
        effectiveTokens: daily.effective_tokens || 0,
        requests: daily.requests || 0,
      },
      generals: GENERALS.map((tpl) => {
        const g = ownedMap.get(tpl.id);
        const breakthroughTier = g?.breakthroughTier || 0;
        return {
          id: tpl.id,
          name: tpl.name,
          title: tpl.title,
          rarity: tpl.rarity,
          faction: tpl.faction,
          role: tpl.role,
          sprite: tpl.sprite,
          owned: !!g,
          level: g?.level ?? 1,
          breakthroughTier,
          nextBreakthroughLevel: nextBreakthroughLevel(breakthroughTier),
          star: g?.star ?? 1,
          shards: g?.shards ?? 0,
          equips: g ? { ...g.equips } : { ...DEFAULT_EQUIPS },
          refines: g ? g.refines : [],
        };
      }),
      formation,
      weekly: {
        weekId: weekRow.week_id,
        eventId: ev.id,
        name: ev.name,
        metric: ev.metric,
        milestones: ev.milestones,
        combatWins: weekRow.combat_wins || 0,
        recruitCount: weekRow.recruit_count || 0,
        burnedTokens: weekRow.burned_tokens || 0,
        claimed: Array.isArray(claimed) ? claimed.filter(Number.isInteger) : [],
      },
      maps: BATTLE_MAPS.map((m) => ({
        id: m.id,
        name: m.name,
        unlockStage: m.unlockStage,
      })),
      equipSlots: EQUIP_SLOTS.map((s) => ({ id: s.id, name: s.name, stat: s.stat })),
      refineStats: REFINE_STATS,
      limits: GM_LIMITS,
    };
  }

  function updatePlayer(patch) {
    if (!isPlainObject(patch)) throw new Error("玩家参数格式无效");
    const p = getPlayerRow();
    const sets = [];
    const values = [];
    const updated = [];

    for (const [key, [column, min, max]] of Object.entries(PLAYER_NUMERIC_FIELDS)) {
      if (!hasValue(patch, key)) continue;
      sets.push(`${column} = ?`);
      values.push(toInt(patch[key], key, min, max));
      updated.push(key);
    }

    const nextStage = hasValue(patch, "mainStage")
      ? toInt(patch.mainStage, "mainStage", 1, GM_LIMITS.maxStage)
      : p.main_stage;

    if (hasValue(patch, "stageStuck")) {
      sets.push("stage_stuck = ?");
      values.push(toBool(patch.stageStuck, "stageStuck") ? 1 : 0);
      updated.push("stageStuck");
    }

    if (hasValue(patch, "activeMapId")) {
      const map = BATTLE_MAP_BY_ID[String(patch.activeMapId)];
      if (!map) throw new Error("未知战斗地图");
      if (nextStage < map.unlockStage) {
        throw new Error(`地图【${map.name}】需主线至少 ${map.unlockStage} 关`);
      }
      sets.push("active_map_id = ?");
      values.push(map.id);
      updated.push("activeMapId");
    } else if (hasValue(patch, "mainStage")) {
      sets.push("active_map_id = ?");
      values.push(getHighestUnlockedMap(nextStage).id);
      updated.push("activeMapId");
    }

    const hasTorchTier = hasValue(patch, "torchTier");
    const hasTorchRemaining = hasValue(patch, "torchRemainingSeconds");
    if (hasTorchTier || hasTorchRemaining) {
      const tier = hasTorchTier
        ? toInt(patch.torchTier, "torchTier", 0, 3)
        : Math.min(3, p.torch_tier || 0);
      const remaining = hasTorchRemaining
        ? toInt(patch.torchRemainingSeconds, "torchRemainingSeconds", 0, 7 * 24 * 3600)
        : Math.max(0, Math.ceil(((p.torch_until_ms || 0) - Date.now()) / 1000));
      if (tier === 0 || remaining === 0) {
        sets.push("torch_tier = ?", "torch_until_ms = ?");
        values.push(0, 0);
      } else {
        sets.push("torch_tier = ?", "torch_until_ms = ?");
        values.push(tier, Date.now() + remaining * 1000);
      }
      updated.push("torch");
    }

    if (sets.length === 0) throw new Error("没有可更新的玩家字段");
    db.run(`UPDATE player_state SET ${sets.join(", ")} WHERE id = 1`, ...values);
    return { updated, player: snapshot().player };
  }

  function grantResources(payload = {}) {
    if (!isPlainObject(payload)) throw new Error("资源参数格式无效");
    const emberCoin = hasValue(payload, "emberCoin")
      ? toInt(payload.emberCoin, "emberCoin", 0, GM_LIMITS.maxResource)
      : 0;
    const spark = hasValue(payload, "spark")
      ? toInt(payload.spark, "spark", 0, GM_LIMITS.maxResource)
      : 0;
    if (emberCoin === 0 && spark === 0) throw new Error("至少增加一种资源");
    const p = getPlayerRow();
    if ((p.ember_coin || 0) + emberCoin > GM_LIMITS.maxResource
      || (p.spark || 0) + spark > GM_LIMITS.maxResource) {
      throw new Error("资源数量超过可保存上限");
    }
    db.run(
      "UPDATE player_state SET ember_coin = ember_coin + ?, spark = spark + ? WHERE id = 1",
      emberCoin,
      spark
    );
    return { granted: { emberCoin, spark }, player: snapshot().player };
  }

  function updateGeneral(payload = {}) {
    if (!isPlainObject(payload)) throw new Error("武将参数格式无效");
    const id = String(payload.id || "");
    const tpl = GENERAL_MAP[id];
    if (!tpl) throw new Error("未知武将");
    const existing = db.get("SELECT * FROM generals WHERE id = ?", id);

    if (hasValue(payload, "owned") && !toBool(payload.owned, "owned")) {
      db.transaction(() => {
        db.run("DELETE FROM generals WHERE id = ?", id);
        db.run("UPDATE formation SET general_id = NULL WHERE general_id = ?", id);
      });
      return { id, owned: false, removed: !!existing };
    }

    const current = existing
      ? readGeneral(existing)
      : {
          id,
          level: 1,
          breakthroughTier: 0,
          star: 1,
          shards: 0,
          equips: { ...DEFAULT_EQUIPS },
          refines: [],
        };
    const next = { ...current, equips: { ...current.equips } };

    if (hasValue(payload, "level")) {
      next.level = toInt(payload.level, "level", 1, GM_LIMITS.maxGeneralLevel);
    }
    if (hasValue(payload, "breakthroughTier")) {
      next.breakthroughTier = toInt(payload.breakthroughTier, "breakthroughTier", 0, GM_LIMITS.maxBreakthroughTier);
    }
    if (hasValue(payload, "star")) {
      next.star = toInt(payload.star, "star", 1, GM_LIMITS.maxStar);
    }
    if (hasValue(payload, "shards")) {
      next.shards = toInt(payload.shards, "shards", 0, GM_LIMITS.maxShards);
    }
    if (hasValue(payload, "equips")) {
      if (!isPlainObject(payload.equips)) throw new Error("装备参数格式无效");
      for (const slot of EQUIP_SLOTS) {
        if (!hasValue(payload.equips, slot.id)) continue;
        next.equips[slot.id] = toInt(payload.equips[slot.id], `${slot.name}等级`, 1, GM_LIMITS.maxEquipLevel);
      }
    }

    db.transaction(() => {
      if (existing) {
        db.run(
          `UPDATE generals SET
             level = ?,
             breakthrough_tier = ?,
             star = ?,
             shards = ?,
             equips_json = ?
           WHERE id = ?`,
          next.level,
          next.breakthroughTier,
          next.star,
          next.shards,
          JSON.stringify(next.equips),
          id
        );
      } else {
        db.run(
          `INSERT INTO generals
             (id, level, breakthrough_tier, star, shards, spent_coin, spent_stone, equips_json, refines_json)
           VALUES (?, ?, ?, ?, ?, 0, 0, ?, '[]')`,
          id,
          next.level,
          next.breakthroughTier,
          next.star,
          next.shards,
          JSON.stringify(next.equips)
        );
      }
    });
    return { id, owned: true, created: !existing, general: snapshot().generals.find((g) => g.id === id) };
  }

  function unlockAllGenerals() {
    let added = 0;
    const equipsJson = JSON.stringify(DEFAULT_EQUIPS);
    db.transaction(() => {
      for (const tpl of GENERALS) {
        const result = db.run(
          `INSERT OR IGNORE INTO generals
             (id, level, breakthrough_tier, star, shards, spent_coin, spent_stone, equips_json, refines_json)
           VALUES (?, 1, 0, 1, 0, 0, 0, ?, '[]')`,
          tpl.id,
          equipsJson
        );
        added += Number(result?.changes || 0);
      }
    });
    return { added, total: GENERALS.length };
  }

  function maxGenerals(payload = {}) {
    if (!isPlainObject(payload)) throw new Error("满配参数格式无效");
    const all = payload.all === true || payload.all === "true";
    let ids;
    if (all) {
      ids = GENERALS.map((g) => g.id);
    } else {
      if (!Array.isArray(payload.ids) || payload.ids.length === 0) {
        throw new Error("请选择至少一名武将");
      }
      ids = [...new Set(payload.ids.map(String))];
      for (const id of ids) {
        if (!GENERAL_MAP[id]) throw new Error(`未知武将：${id}`);
      }
    }

    const level = hasValue(payload, "level")
      ? toInt(payload.level, "level", 1, GM_LIMITS.maxGeneralLevel)
      : GM_LIMITS.presetLevel;
    const equipLevel = hasValue(payload, "equipLevel")
      ? toInt(payload.equipLevel, "equipLevel", 1, GM_LIMITS.maxEquipLevel)
      : GM_LIMITS.presetEquipLevel;
    const star = hasValue(payload, "star")
      ? toInt(payload.star, "star", 1, GM_LIMITS.maxStar)
      : GM_LIMITS.presetStar;
    const shards = hasValue(payload, "shards")
      ? toInt(payload.shards, "shards", 0, GM_LIMITS.maxShards)
      : GM_LIMITS.presetShards;
    const breakthroughTier = breakthroughTierForLevel(level);
    const equipsJson = JSON.stringify(Object.fromEntries(EQUIP_SLOTS.map((slot) => [slot.id, equipLevel])));
    const refinesJson = JSON.stringify(PERFECT_REFINES);

    db.transaction(() => {
      for (const id of ids) {
        const existing = db.get("SELECT id FROM generals WHERE id = ?", id);
        if (existing) {
          db.run(
            `UPDATE generals SET
               level = ?,
               breakthrough_tier = ?,
               star = ?,
               shards = ?,
               equips_json = ?,
               refines_json = ?
             WHERE id = ?`,
            level,
            breakthroughTier,
            star,
            shards,
            equipsJson,
            refinesJson,
            id
          );
        } else {
          db.run(
            `INSERT INTO generals
               (id, level, breakthrough_tier, star, shards, spent_coin, spent_stone, equips_json, refines_json)
             VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)`,
            id,
            level,
            breakthroughTier,
            star,
            shards,
            equipsJson,
            refinesJson
          );
        }
      }
    });

    return {
      count: ids.length,
      ids,
      level,
      breakthroughTier,
      star,
      shards,
      equipLevel,
    };
  }

  function updateWeekly(payload = {}) {
    if (!isPlainObject(payload)) throw new Error("活动参数格式无效");
    const { row: weekRow } = getOrCreateWeeklyRow();
    const sets = [];
    const values = [];
    const updated = [];
    for (const [key, [column, min, max]] of Object.entries(WEEKLY_FIELDS)) {
      if (!hasValue(payload, key)) continue;
      sets.push(`${column} = ?`);
      values.push(toInt(payload[key], key, min, max));
      updated.push(key);
    }
    if (hasValue(payload, "claimed")) {
      if (!Array.isArray(payload.claimed)) throw new Error("claimed 需为数组");
      const claimed = [...new Set(payload.claimed.map((v) => toInt(v, "claimed", 0, 3)))].sort((a, b) => a - b);
      sets.push("claimed_json = ?");
      values.push(JSON.stringify(claimed));
      updated.push("claimed");
    }
    if (sets.length === 0) throw new Error("没有可更新的活动字段");
    db.run(
      `UPDATE weekly_events SET ${sets.join(", ")} WHERE week_id = ?`,
      ...values,
      weekRow.week_id
    );
    return { updated };
  }

  function simulateUsage(payload = {}) {
    if (!isPlainObject(payload)) throw new Error("模拟入账参数格式无效");
    const tokens = toInt(payload.tokens, "tokens", 1, GM_LIMITS.maxUsageTokens);
    const agent = cleanLabel(payload.agent, 48) || "gm-console";
    const model = cleanLabel(payload.model, 80) || "gm-simulator";
    const receiptKey = `gm:${Date.now()}:${randomUUID()}`;
    const result = feedUsage({
      receiptKey,
      tMs: Date.now(),
      agent,
      model,
      input: tokens,
      output: 0,
      reasoning: 0,
    });
    if (result?.kind !== "fed") {
      throw new Error(`模拟入账未生效：${result?.reason || result?.kind || "unknown"}`);
    }
    return {
      receiptKey,
      rawTokens: result.rawTokens,
      effectiveTokens: result.effectiveTokens,
      spark: result.spark,
      combo: result.combo,
      comboMult: result.comboMult,
    };
  }

  function resetGame() {
    db.transaction(() => {
      db.run(
        `UPDATE player_state SET
           ember_coin = 300,
           spark = 100,
           ascend_stone = 0,
           thinking_crystal = 0,
           omni_shard = 0,
           furnace_charge = 0,
           spark_frac = 0,
           crystal_frac = 0,
           chest_points = 0,
           chest_milestones_claimed = 0,
           main_stage = 1,
           tower_floor = 1,
           pity_ssr = 0,
           pity_ur = 0,
           wishlist_json = '{"ur":"lubu","ssr":["guojia","taishici"]}',
           wishlist_ur_guar = 0,
           wishlist_ssr_guar = 0,
           pace = 'standard',
           combo_count = 0,
           last_burn_at = 0,
           total_raw_tokens = 0,
           total_effective_tokens = 0,
           total_requests = 0,
           stage_stuck = 0,
           torch_tier = 0,
           torch_until_ms = 0,
           torch_inventory_json = '{"1":0,"2":0,"3":0}',
           farm_kills = 0,
           active_map_id = 'map_1'
         WHERE id = 1`
      );
      db.run("DELETE FROM generals");
      db.run("INSERT INTO generals (id, level, star, shards) VALUES ('xuchu', 1, 1, 0)");
      db.run("INSERT INTO generals (id, level, star, shards) VALUES ('zhangfei', 1, 1, 0)");
      for (let slot = 1; slot <= 5; slot++) {
        db.run("UPDATE formation SET general_id = NULL WHERE slot = ?", slot);
      }
      db.run("UPDATE formation SET general_id = 'xuchu' WHERE slot = 1");
      db.run("UPDATE formation SET general_id = 'zhangfei' WHERE slot = 3");
      db.run("DELETE FROM weekly_events");
    });
    return { reset: true, ledgerPreserved: true };
  }

  return {
    snapshot,
    updatePlayer,
    grantResources,
    updateGeneral,
    unlockAllGenerals,
    maxGenerals,
    updateWeekly,
    simulateUsage,
    resetGame,
  };
}
