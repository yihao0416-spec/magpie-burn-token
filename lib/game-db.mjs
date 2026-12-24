// SQLite persistence & transactional 2-currency game state store.
// User save DB lives outside the plugin folder:
//   Windows: %APPDATA%\magpie-burn-token\save.db
//   Others:  ~/.config/magpie-burn-token/save.db
import { homedir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "./sqlite.mjs";
import {
  BATTLE_MAPS,
  BATTLE_MAP_BY_ID,
  EQUIP_SLOTS,
  GENERAL_MAP,
  GENERALS,
  RARITIES,
  computeFactionAura,
  generateFarmWave,
  generateMainStageWave,
  generateTowerFloor,
  getHighestUnlockedMap,
  getNewlyUnlockedMap,
  getWeeklyEventByDate,
} from "./catalog.mjs";
import {
  REFINE_SPARK_COST,
  breakthroughCoinCost,
  calculateTokenConversion,
  coinCostForLevel,
  computeGeneralStats,
  computeGlobalCodexBonus,
  computeOverheatMultiplier,
  computePower,
  equipCoinCost,
  formatStarLabel,
  generateStageChest,
  nextBreakthroughLevel,
  normalizeTorchInventory,
  rollGachaPulls,
  rollRefineSlots,
  shardCostForStar,
  torchAtkBonusPct,
  torchDurationMinutes,
  torchDurationMs,
  torchName,
} from "./economy.mjs";
import { runBattle, runMultiAttempt } from "./battle-engine.mjs";
import { createGmTools } from "./gm.mjs";

export function userDataDir() {
  if (process.platform === "win32") {
    const appData = process.env.APPDATA || join(homedir(), "AppData", "Roaming");
    return join(appData, "magpie-burn-token");
  }
  return join(homedir(), ".config", "magpie-burn-token");
}

export function defaultDatabasePath() {
  return join(userDataDir(), "save.db");
}

export function localDateKey(ms = Date.now()) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export async function createGameStore({ dbPath = defaultDatabasePath() } = {}) {
  const db = await openDatabase(dbPath);

  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS usage_receipts (
      receipt_key TEXT PRIMARY KEY,
      t_ms INTEGER NOT NULL,
      agent TEXT,
      model TEXT,
      raw_tokens INTEGER NOT NULL,
      effective_tokens INTEGER NOT NULL,
      ember_coin INTEGER NOT NULL DEFAULT 0,
      spark INTEGER NOT NULL,
      chests_json TEXT NOT NULL DEFAULT '[]',
      crystals INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS usage_receipts_time ON usage_receipts(t_ms);
    CREATE TABLE IF NOT EXISTS daily_stats (
      date_key TEXT PRIMARY KEY,
      raw_tokens INTEGER NOT NULL DEFAULT 0,
      effective_tokens INTEGER NOT NULL DEFAULT 0,
      requests INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS player_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      ember_coin INTEGER NOT NULL DEFAULT 300,
      spark INTEGER NOT NULL DEFAULT 100,
      ascend_stone INTEGER NOT NULL DEFAULT 0,
      thinking_crystal INTEGER NOT NULL DEFAULT 0,
      omni_shard INTEGER NOT NULL DEFAULT 0,
      furnace_charge REAL NOT NULL DEFAULT 0,
      spark_frac REAL NOT NULL DEFAULT 0,
      crystal_frac REAL NOT NULL DEFAULT 0,
      chest_points INTEGER NOT NULL DEFAULT 0,
      chest_milestones_claimed INTEGER NOT NULL DEFAULT 0,
      main_stage INTEGER NOT NULL DEFAULT 1,
      tower_floor INTEGER NOT NULL DEFAULT 1,
      pity_ssr INTEGER NOT NULL DEFAULT 0,
      pity_ur INTEGER NOT NULL DEFAULT 0,
      wishlist_json TEXT NOT NULL DEFAULT '{"ur":"lubu","ssr":["guojia","taishici"]}',
      wishlist_ur_guar INTEGER NOT NULL DEFAULT 0,
      wishlist_ssr_guar INTEGER NOT NULL DEFAULT 0,
      pace TEXT NOT NULL DEFAULT 'standard',
      combo_count INTEGER NOT NULL DEFAULT 0,
      last_burn_at INTEGER NOT NULL DEFAULT 0,
      total_raw_tokens INTEGER NOT NULL DEFAULT 0,
      total_effective_tokens INTEGER NOT NULL DEFAULT 0,
      total_requests INTEGER NOT NULL DEFAULT 0,
      stage_stuck INTEGER NOT NULL DEFAULT 0,
      torch_tier INTEGER NOT NULL DEFAULT 0,
      torch_until_ms INTEGER NOT NULL DEFAULT 0,
      torch_inventory_json TEXT NOT NULL DEFAULT '{"1":0,"2":0,"3":0}',
      farm_kills INTEGER NOT NULL DEFAULT 0,
      active_map_id TEXT NOT NULL DEFAULT 'map_1'
    );
    CREATE TABLE IF NOT EXISTS generals (
      id TEXT PRIMARY KEY,
      level INTEGER NOT NULL DEFAULT 1,
      breakthrough_tier INTEGER NOT NULL DEFAULT 0,
      star INTEGER NOT NULL DEFAULT 1,
      shards INTEGER NOT NULL DEFAULT 0,
      spent_coin INTEGER NOT NULL DEFAULT 0,
      spent_stone INTEGER NOT NULL DEFAULT 0,
      equips_json TEXT NOT NULL DEFAULT '{"weapon":1,"helmet":1,"armor":1,"core":1}',
      refines_json TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS formation (
      slot INTEGER PRIMARY KEY CHECK (slot BETWEEN 1 AND 5),
      general_id TEXT
    );
    CREATE TABLE IF NOT EXISTS weekly_events (
      week_id INTEGER PRIMARY KEY,
      event_id TEXT NOT NULL,
      chest_points INTEGER NOT NULL DEFAULT 0,
      recruit_count INTEGER NOT NULL DEFAULT 0,
      burned_tokens INTEGER NOT NULL DEFAULT 0,
      combat_wins INTEGER NOT NULL DEFAULT 0,
      claimed_json TEXT NOT NULL DEFAULT '[]'
    );
  `);

  function ensureInitialized() {
    db.transaction(() => {
      const pCols = new Set(db.all("PRAGMA table_info(player_state)").map((c) => c.name));
      const hadActiveMapCol = pCols.has("active_map_id");
      for (const [col, def] of [
        ["stage_stuck", "INTEGER NOT NULL DEFAULT 0"],
        ["torch_tier", "INTEGER NOT NULL DEFAULT 0"],
        ["torch_until_ms", "INTEGER NOT NULL DEFAULT 0"],
        ["torch_inventory_json", `TEXT NOT NULL DEFAULT '{"1":0,"2":0,"3":0}'`],
        ["farm_kills", "INTEGER NOT NULL DEFAULT 0"],
        ["active_map_id", "TEXT NOT NULL DEFAULT 'map_1'"],
      ]) {
        if (!pCols.has(col)) db.exec(`ALTER TABLE player_state ADD COLUMN ${col} ${def}`);
      }
      if (!hadActiveMapCol) {
        const curPlayer = db.get("SELECT main_stage FROM player_state WHERE id = 1");
        if (curPlayer) {
          const best = getHighestUnlockedMap(curPlayer.main_stage);
          db.run("UPDATE player_state SET active_map_id = ? WHERE id = 1", best.id);
        }
      }

      const wCols = new Set(db.all("PRAGMA table_info(weekly_events)").map((c) => c.name));
      if (!wCols.has("combat_wins")) {
        db.exec("ALTER TABLE weekly_events ADD COLUMN combat_wins INTEGER NOT NULL DEFAULT 0");
      }

      const player = db.get("SELECT id FROM player_state WHERE id = 1");
      if (!player) {
        db.run(
          `INSERT INTO player_state (id, ember_coin, spark, main_stage, tower_floor)
           VALUES (1, 300, 100, 1, 1)`
        );
      }
      for (let slot = 1; slot <= 5; slot++) {
        db.run("INSERT OR IGNORE INTO formation (slot, general_id) VALUES (?, NULL)", slot);
      }
      const existingGenCount = db.get("SELECT COUNT(*) AS c FROM generals").c;
      if (existingGenCount === 0) {
        db.run("INSERT INTO generals (id, level, star, shards) VALUES ('xuchu', 1, 1, 0)");
        db.run("INSERT INTO generals (id, level, star, shards) VALUES ('zhangfei', 1, 1, 0)");
        db.run("UPDATE formation SET general_id = 'xuchu' WHERE slot = 1");
        db.run("UPDATE formation SET general_id = 'zhangfei' WHERE slot = 3");
      }
    });
  }

  ensureInitialized();

  function parseGeneral(row) {
    return {
      id: row.id,
      level: row.level,
      breakthroughTier: row.breakthrough_tier,
      star: row.star,
      shards: row.shards,
      spentCoin: row.spent_coin,
      equips: JSON.parse(row.equips_json || '{"weapon":1,"helmet":1,"armor":1,"core":1}'),
      refines: JSON.parse(row.refines_json || "[]"),
    };
  }

  function getOrCreateWeeklyRow(nowMs = Date.now()) {
    const ev = getWeeklyEventByDate(new Date(nowMs));
    let row = db.get("SELECT * FROM weekly_events WHERE week_id = ?", ev.weekId);
    if (!row) {
      db.run(
        "INSERT OR IGNORE INTO weekly_events (week_id, event_id, recruit_count, burned_tokens, combat_wins, claimed_json) VALUES (?, ?, 0, 0, 0, '[]')",
        ev.weekId,
        ev.id
      );
      row = db.get("SELECT * FROM weekly_events WHERE week_id = ?", ev.weekId);
    }
    return { ev, row };
  }

  function getPlayerRow() {
    return db.get("SELECT * FROM player_state WHERE id = 1");
  }

  function activeTorch(p, nowMs = Date.now()) {
    const remainMs = Math.max(0, (p.torch_until_ms || 0) - nowMs);
    const active = remainMs > 0 && (p.torch_tier || 0) > 0;
    const tier = active ? p.torch_tier : 0;
    return {
      active,
      tier,
      name: torchName(tier),
      atkBonusPct: torchAtkBonusPct(tier),
      remainMs,
    };
  }

  function getTorchInventory(p = getPlayerRow()) {
    return normalizeTorchInventory(p.torch_inventory_json);
  }

  function torchBag(inventory) {
    return [1, 2, 3].map((tier) => ({
      tier,
      name: torchName(tier),
      count: inventory[tier] || 0,
      atkBonusPct: torchAtkBonusPct(tier),
      durationMinutes: torchDurationMinutes(tier),
    }));
  }

  function buildAlliedBattleUnits({ mainStageMode = false } = {}) {
    const p = getPlayerRow();
    const torch = mainStageMode ? activeTorch(p) : { active: false, atkBonusPct: 0 };
    const rows = db.all("SELECT * FROM generals").map(parseGeneral).filter((r) => GENERAL_MAP[r.id]);
    const rowMap = Object.fromEntries(rows.map((r) => [r.id, r]));
    const formRows = db.all("SELECT slot, general_id FROM formation ORDER BY slot ASC");
    const slotted = formRows.filter((f) => f.general_id && rowMap[f.general_id]);
    const codexBonus = computeGlobalCodexBonus(rows);
    const aura = computeFactionAura(slotted.map((f) => f.general_id));

    return slotted.map((f) => {
      const g = rowMap[f.general_id];
      const tpl = GENERAL_MAP[g.id];
      const stats = computeGeneralStats(g, codexBonus, aura);
      if (torch.active && torch.atkBonusPct > 0) {
        stats.atk = Math.round(stats.atk * (1 + torch.atkBonusPct / 100));
      }
      return {
        id: tpl.id,
        name: tpl.name,
        sprite: tpl.sprite,
        faction: tpl.faction,
        role: tpl.role,
        rarity: tpl.rarity,
        kit: tpl.kit || null,
        isMinion: false,
        pos: f.slot,
        level: g.level,
        star: g.star,
        unlockedTier: stats.unlockedTier,
        stats,
      };
    });
  }

  function feedUsage({
    receiptKey,
    tMs = Date.now(),
    agent = "unknown",
    model = "unknown",
    input = 0,
    output = 0,
    reasoning = 0,
    cacheRead = 0,
    cacheWrite = 0,
    includeCacheTokens = false,
  }) {
    const rawTokens = Math.max(0, Math.round(input + output + reasoning + (includeCacheTokens ? cacheRead + cacheWrite : 0)));
    if (rawTokens <= 0) return { kind: "skipped", reason: "zero_tokens" };

    return db.transaction(() => {
      const dup = db.get("SELECT receipt_key FROM usage_receipts WHERE receipt_key = ?", receiptKey);
      if (dup) return { kind: "duplicate" };

      const p = getPlayerRow();
      const dateKey = localDateKey(tMs);
      db.run("INSERT OR IGNORE INTO daily_stats (date_key, raw_tokens, effective_tokens, requests) VALUES (?, 0, 0, 0)", dateKey);
      const daily = db.get("SELECT * FROM daily_stats WHERE date_key = ?", dateKey);

      const { combo, mult: comboMult } = computeOverheatMultiplier(p.last_burn_at, p.combo_count, tMs);
      const { ev, row: weekRow } = getOrCreateWeeklyRow(tMs);
      const weeklyMult = ev.id === "burn_week" ? 1.15 : 1.0;

      const conv = calculateTokenConversion({
        input,
        output,
        reasoning,
        cacheRead,
        cacheWrite,
        includeCacheTokens,
        dailyEffectiveUsed: daily.effective_tokens,
        comboMult,
        weeklyMult,
        accumulators: { sparkFrac: p.spark_frac },
      });

      if (conv.effectiveTokens <= 0) return { kind: "skipped", reason: "zero_effective" };

      const nowMs = Date.now();
      const baseUntil = Math.max(nowMs, p.torch_until_ms || 0);
      const nextTorchUntil = Math.min(nowMs + 30 * 60 * 1000, Math.max(nowMs + 15 * 60 * 1000, baseUntil + 5 * 60 * 1000));
      const nextTorchTier = (p.torch_until_ms || 0) > nowMs
        ? Math.max(p.torch_tier || 1, conv.torchTier || 1)
        : (conv.torchTier || 1);

      db.run(
        `UPDATE player_state SET
          spark = spark + ?,
          spark_frac = ?,
          combo_count = ?,
          last_burn_at = ?,
          torch_tier = ?,
          torch_until_ms = ?,
          total_raw_tokens = total_raw_tokens + ?,
          total_effective_tokens = total_effective_tokens + ?,
          total_requests = total_requests + 1
        WHERE id = 1`,
        conv.spark,
        conv.nextAccumulators.sparkFrac,
        combo,
        Math.max(p.last_burn_at, tMs),
        nextTorchTier,
        nextTorchUntil,
        rawTokens,
        conv.effectiveTokens
      );

      db.run(
        "UPDATE daily_stats SET raw_tokens = raw_tokens + ?, effective_tokens = effective_tokens + ?, requests = requests + 1 WHERE date_key = ?",
        rawTokens,
        conv.effectiveTokens,
        dateKey
      );

      db.run(
        "UPDATE weekly_events SET burned_tokens = burned_tokens + ? WHERE week_id = ?",
        conv.effectiveTokens,
        weekRow.week_id
      );

      db.run(
        `INSERT INTO usage_receipts (receipt_key, t_ms, agent, model, raw_tokens, effective_tokens, ember_coin, spark, chests_json, crystals, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, '[]', 0, ?)`,
        receiptKey,
        tMs,
        agent,
        model,
        rawTokens,
        conv.effectiveTokens,
        conv.spark,
        Date.now()
      );

      return { kind: "fed", ...conv, rawTokens, combo, comboMult };
    });
  }

  const MAX_PULL_ALL = 1000;

  function recruit(count = 1) {
    const isAll = count === "all";
    return db.transaction(() => {
      const p = getPlayerRow();
      let tenBundles = 0;
      let singles = 0;
      if (isAll) {
        if (p.spark < 100) throw new Error("火种不足（至少需要 100 火种）");
        tenBundles = Math.min(Math.floor(MAX_PULL_ALL / 10), Math.floor(p.spark / 950));
        const remSpark = p.spark - tenBundles * 950;
        singles = Math.min(MAX_PULL_ALL - tenBundles * 10, Math.floor(remSpark / 100));
      } else if (count === 10) {
        tenBundles = 1;
      } else {
        singles = 1;
      }
      const totalPulls = tenBundles * 10 + singles;
      const cost = tenBundles * 950 + singles * 100;
      if (p.spark < cost) throw new Error(`火种不足（需要 ${cost} 火种）`);

      const wishlist = JSON.parse(p.wishlist_json || '{"ur":"lubu","ssr":["guojia","taishici"]}');
      let pitySsr = p.pity_ssr;
      let pityUr = p.pity_ur;
      let urGuar = !!p.wishlist_ur_guar;
      let ssrGuar = !!p.wishlist_ssr_guar;
      const allResults = [];

      for (let i = 0; i < tenBundles; i++) {
        const pullRes = rollGachaPulls({
          count: 10,
          pitySsr,
          pityUr,
          wishlist,
          wishlistUrGuarantee: urGuar,
          wishlistSsrGuarantee: ssrGuar,
        });
        pitySsr = pullRes.pitySsr;
        pityUr = pullRes.pityUr;
        urGuar = pullRes.wishlistUrGuarantee;
        ssrGuar = pullRes.wishlistSsrGuarantee;
        allResults.push(...pullRes.results);
      }
      if (singles > 0) {
        const pullRes = rollGachaPulls({
          count: singles,
          pitySsr,
          pityUr,
          wishlist,
          wishlistUrGuarantee: urGuar,
          wishlistSsrGuarantee: ssrGuar,
        });
        pitySsr = pullRes.pitySsr;
        pityUr = pullRes.pityUr;
        urGuar = pullRes.wishlistUrGuarantee;
        ssrGuar = pullRes.wishlistSsrGuarantee;
        allResults.push(...pullRes.results);
      }

      db.run(
        `UPDATE player_state SET
          spark = spark - ?,
          pity_ssr = ?,
          pity_ur = ?,
          wishlist_ur_guar = ?,
          wishlist_ssr_guar = ?
        WHERE id = 1`,
        cost,
        pitySsr,
        pityUr,
        urGuar ? 1 : 0,
        ssrGuar ? 1 : 0
      );

      const { row: weekRow } = getOrCreateWeeklyRow();
      db.run("UPDATE weekly_events SET recruit_count = recruit_count + ? WHERE week_id = ?", totalPulls, weekRow.week_id);

      const rarityCounts = { UR: 0, SSR: 0, SR: 0, R: 0 };
      const summaryMap = new Map();
      const cards = [];
      for (const item of allResults) {
        rarityCounts[item.rarity] = (rarityCounts[item.rarity] || 0) + 1;
        const existing = db.get("SELECT id, star FROM generals WHERE id = ?", item.id);
        let isNew = false;
        let shardsGained = 0;
        if (!existing) {
          db.run("INSERT INTO generals (id, level, star, shards) VALUES (?, 1, 1, 0)", item.id);
          isNew = true;
          cards.push({ ...item, isNew: true, shardsGained: 0 });
        } else {
          shardsGained = RARITIES[item.rarity].shardReward;
          db.run("UPDATE generals SET shards = shards + ? WHERE id = ?", shardsGained, item.id);
          cards.push({ ...item, isNew: false, shardsGained });
        }
        const prev = summaryMap.get(item.id);
        if (prev) {
          prev.count += 1;
          prev.shardsGained += shardsGained;
          if (isNew) prev.isNew = true;
        } else {
          summaryMap.set(item.id, { ...item, count: 1, isNew, shardsGained });
        }
      }

      const rank = { UR: 4, SSR: 3, SR: 2, R: 1 };
      const summary = [...summaryMap.values()].sort(
        (a, b) => (rank[b.rarity] - rank[a.rarity]) || ((b.isNew ? 1 : 0) - (a.isNew ? 1 : 0)) || (b.count - a.count)
      );

      return { cost, totalPulls, cards, summary, rarityCounts, pitySsr, pityUr };
    });
  }

  function upgradeGeneral(generalId, steps = 1) {
    return db.transaction(() => {
      const p = getPlayerRow();
      const g = db.get("SELECT * FROM generals WHERE id = ?", generalId);
      if (!g) throw new Error("尚未拥有该武将");

      const cap = nextBreakthroughLevel(g.breakthrough_tier);
      if (g.level >= cap) throw new Error(`已达当前突破上限（${cap} 级），请消耗铜钱突破！`);

      let coinLeft = p.ember_coin;
      let curLv = g.level;
      let totalCost = 0;
      const targetSteps = steps === "cap" ? cap - curLv : Math.max(1, Math.min(200, Math.floor(steps)));

      let gained = 0;
      for (let i = 0; i < targetSteps && curLv < cap; i++) {
        const c = coinCostForLevel(curLv);
        if (coinLeft < c) break;
        coinLeft -= c;
        totalCost += c;
        curLv++;
        gained++;
      }
      if (gained === 0) throw new Error(`铜钱不足（升至 ${curLv + 1} 级需要 ${coinCostForLevel(curLv)} 铜钱）`);

      db.run("UPDATE player_state SET ember_coin = ember_coin - ? WHERE id = 1", totalCost);
      db.run("UPDATE generals SET level = ?, spent_coin = spent_coin + ? WHERE id = ?", curLv, totalCost, generalId);
      return { generalId, newLevel: curLv, gained, spentCoin: totalCost };
    });
  }

  function breakthroughGeneral(generalId) {
    return db.transaction(() => {
      const p = getPlayerRow();
      const g = db.get("SELECT * FROM generals WHERE id = ?", generalId);
      if (!g) throw new Error("尚未拥有该武将");
      const cap = nextBreakthroughLevel(g.breakthrough_tier);
      if (g.level < cap) throw new Error(`需先升至 ${cap} 级方可突破`);
      const cost = breakthroughCoinCost(g.breakthrough_tier);
      if (p.ember_coin < cost) throw new Error(`铜钱不足（突破需要 ${cost} 铜钱）`);

      db.run("UPDATE player_state SET ember_coin = ember_coin - ? WHERE id = 1", cost);
      db.run(
        "UPDATE generals SET breakthrough_tier = breakthrough_tier + 1, spent_coin = spent_coin + ? WHERE id = ?",
        cost,
        generalId
      );
      return {
        generalId,
        newTier: g.breakthrough_tier + 1,
        nextCap: nextBreakthroughLevel(g.breakthrough_tier + 1),
        spentCoin: cost,
      };
    });
  }

  function starUpGeneral(generalId) {
    return db.transaction(() => {
      const g = db.get("SELECT * FROM generals WHERE id = ?", generalId);
      if (!g) throw new Error("尚未拥有该武将");
      const need = shardCostForStar(g.star);
      if (g.shards < need) throw new Error(`碎片不足（需要 ${need} 碎片）`);
      db.run("UPDATE generals SET star = star + 1, shards = shards - ? WHERE id = ?", need, generalId);
      return { generalId, newStar: g.star + 1, starLabel: formatStarLabel(g.star + 1) };
    });
  }

  function starUpAllGenerals() {
    return db.transaction(() => {
      const rows = db.all("SELECT id, star, shards FROM generals");
      const details = [];
      let totalStarsGained = 0;

      for (const row of rows) {
        const fromStar = row.star;
        let star = row.star;
        let shards = row.shards;
        let starsGained = 0;
        let spentShards = 0;

        while (true) {
          const need = shardCostForStar(star);
          if (!Number.isSafeInteger(need) || need <= 0 || shards < need) break;
          shards -= need;
          spentShards += need;
          star += 1;
          starsGained += 1;
        }

        if (starsGained > 0) {
          db.run("UPDATE generals SET star = ?, shards = ? WHERE id = ?", star, shards, row.id);
          totalStarsGained += starsGained;
          details.push({
            id: row.id,
            name: GENERAL_MAP[row.id]?.name || row.id,
            fromStar,
            toStar: star,
            fromLabel: formatStarLabel(fromStar),
            toLabel: formatStarLabel(star),
            starsGained,
            spentShards,
          });
        }
      }

      if (totalStarsGained === 0) {
        throw new Error("暂无碎片足够的武将可升星");
      }
      return { upgradedCount: details.length, totalStarsGained, details };
    });
  }

  function rebirthGeneral(generalId) {
    return db.transaction(() => {
      const g = db.get("SELECT * FROM generals WHERE id = ?", generalId);
      if (!g) throw new Error("尚未拥有该武将");
      const refundCoin = g.spent_coin || 0;
      if (g.level <= 1 && g.breakthrough_tier === 0 && refundCoin === 0) {
        throw new Error("该武将处于初始 1 级状态，无需重生");
      }
      db.run("UPDATE player_state SET ember_coin = ember_coin + ? WHERE id = 1", refundCoin);
      db.run(
        `UPDATE generals SET
          level = 1,
          breakthrough_tier = 0,
          spent_coin = 0,
          spent_stone = 0,
          equips_json = '{"weapon":1,"helmet":1,"armor":1,"core":1}'
        WHERE id = ?`,
        generalId
      );
      return { generalId, refundCoin };
    });
  }

  function swapGeneralProgress(idA, idB) {
    if (idA === idB) throw new Error("请选择不同的武将进行继承");
    return db.transaction(() => {
      const a = db.get("SELECT * FROM generals WHERE id = ?", idA);
      const b = db.get("SELECT * FROM generals WHERE id = ?", idB);
      if (!a || !b) throw new Error("双方武将均须已拥有");
      db.run(
        "UPDATE generals SET level = ?, breakthrough_tier = ?, spent_coin = ?, equips_json = ? WHERE id = ?",
        b.level, b.breakthrough_tier, b.spent_coin, b.equips_json, idA
      );
      db.run(
        "UPDATE generals SET level = ?, breakthrough_tier = ?, spent_coin = ?, equips_json = ? WHERE id = ?",
        a.level, a.breakthrough_tier, a.spent_coin, a.equips_json, idB
      );
      return { swapped: [idA, idB] };
    });
  }

  function upgradeEquip(generalId, slotId, steps = 1) {
    if (!EQUIP_SLOTS.some((s) => s.id === slotId)) throw new Error("无效装备槽位");
    return db.transaction(() => {
      const p = getPlayerRow();
      const g = db.get("SELECT * FROM generals WHERE id = ?", generalId);
      if (!g) throw new Error("尚未拥有该武将");
      const equips = JSON.parse(g.equips_json || '{"weapon":1,"helmet":1,"armor":1,"core":1}');
      let lv = equips[slotId] || 1;
      let coinLeft = p.ember_coin;
      let spent = 0;
      let gained = 0;
      const maxSteps = Math.max(1, Math.min(100, Math.floor(steps)));
      for (let i = 0; i < maxSteps; i++) {
        const c = equipCoinCost(lv);
        if (coinLeft < c) break;
        coinLeft -= c;
        spent += c;
        lv++;
        gained++;
      }
      if (gained === 0) throw new Error(`铜钱不足（需要 ${equipCoinCost(lv)} 铜钱）`);
      equips[slotId] = lv;
      db.run("UPDATE player_state SET ember_coin = ember_coin - ? WHERE id = 1", spent);
      db.run("UPDATE generals SET equips_json = ?, spent_coin = spent_coin + ? WHERE id = ?", JSON.stringify(equips), spent, generalId);
      return { generalId, slotId, newLevel: lv, gained, spent };
    });
  }

  function refineEquip(generalId) {
    return db.transaction(() => {
      const p = getPlayerRow();
      if (p.spark < REFINE_SPARK_COST) throw new Error(`火种不足（淬炼每次需要 ${REFINE_SPARK_COST} 火种）`);
      const g = db.get("SELECT id FROM generals WHERE id = ?", generalId);
      if (!g) throw new Error("尚未拥有该武将");
      const nextSlots = rollRefineSlots();
      db.run("UPDATE player_state SET spark = spark - ? WHERE id = 1", REFINE_SPARK_COST);
      db.run("UPDATE generals SET refines_json = ? WHERE id = ?", JSON.stringify(nextSlots), generalId);
      return { generalId, refines: nextSlots, spentSpark: REFINE_SPARK_COST };
    });
  }

  function setFormation(slotsArray) {
    if (!Array.isArray(slotsArray) || slotsArray.length !== 5) throw new Error("阵容必须包含 5 个槽位");
    return db.transaction(() => {
      const seen = new Set();
      for (let i = 0; i < 5; i++) {
        const gid = slotsArray[i] || null;
        if (gid) {
          if (seen.has(gid)) throw new Error("同一名武将不能重复上阵");
          const owned = db.get("SELECT id FROM generals WHERE id = ?", gid);
          if (!owned) throw new Error(`尚未拥有武将：${gid}`);
          seen.add(gid);
        }
      }
      if (seen.size === 0) throw new Error("至少需要上阵 1 名武将");
      for (let i = 0; i < 5; i++) {
        db.run("UPDATE formation SET general_id = ? WHERE slot = ?", slotsArray[i] || null, i + 1);
      }
      return { formation: slotsArray };
    });
  }

  function recordCombatWin() {
    const { row: weekRow } = getOrCreateWeeklyRow();
    db.run("UPDATE weekly_events SET combat_wins = combat_wins + 1 WHERE week_id = ?", weekRow.week_id);
  }

  function resolveActiveMapId(p) {
    const chosen = p?.active_map_id && BATTLE_MAP_BY_ID[p.active_map_id];
    if (chosen && p.main_stage >= chosen.unlockStage) {
      return chosen.id;
    }
    return getHighestUnlockedMap(p?.main_stage || 1).id;
  }

  function fightMainStage({ attempts = 1 } = {}) {
    return db.transaction(() => {
      const p = getPlayerRow();
      const curMapId = resolveActiveMapId(p);
      const allies = buildAlliedBattleUnits({ mainStageMode: true });
      if (allies.length === 0) throw new Error("请先上阵至少 1 名武将");
      const stageInfo = generateMainStageWave(p.main_stage, curMapId);
      const battle = attempts > 1
        ? runMultiAttempt(allies, stageInfo.enemies, Math.min(10, attempts))
        : { ...runBattle(allies, stageInfo.enemies, { seed: (Date.now() ^ (p.main_stage * 977)) >>> 0 }), attempts: 1 };

      let rewardGranted = null;
      let unlockedMap = null;
      let chestReward = null;
      if (battle.win) {
        const r = stageInfo.reward;
        const prevStage = p.main_stage;
        const nextStage = prevStage + 1;
        unlockedMap = getNewlyUnlockedMap(prevStage, nextStage);
        const chest = generateStageChest(prevStage);
        const chestCoin = chest?.emberCoin || 0;
        if (unlockedMap) {
          db.run(
            "UPDATE player_state SET main_stage = ?, stage_stuck = 0, ember_coin = ember_coin + ?, active_map_id = ? WHERE id = 1",
            nextStage,
            r.emberCoin + chestCoin,
            unlockedMap.id
          );
        } else {
          db.run(
            "UPDATE player_state SET main_stage = ?, stage_stuck = 0, ember_coin = ember_coin + ? WHERE id = 1",
            nextStage,
            r.emberCoin + chestCoin
          );
        }
        if (chest) {
          chestReward = chest;
          const existing = db.get("SELECT id, star FROM generals WHERE id = ?", chest.shard.generalId);
          if (!existing) {
            db.run(
              "INSERT INTO generals (id, level, star, shards) VALUES (?, 1, 1, ?)",
              chest.shard.generalId,
              chest.shard.amount
            );
            chest.shard.unlocked = true;
            chest.shard.amountGranted = chest.shard.amount;
          } else {
            db.run("UPDATE generals SET shards = shards + ? WHERE id = ?", chest.shard.amount, chest.shard.generalId);
            chest.shard.amountGranted = chest.shard.amount;
          }
          if (chest.torches.length > 0) {
            const inventory = getTorchInventory(p);
            for (const torch of chest.torches) {
              inventory[torch.tier] = (inventory[torch.tier] || 0) + 1;
            }
            db.run("UPDATE player_state SET torch_inventory_json = ? WHERE id = 1", JSON.stringify(inventory));
          }
        }
        recordCombatWin();
        rewardGranted = r;
      } else {
        db.run("UPDATE player_state SET stage_stuck = 1 WHERE id = 1");
      }
      return { stageInfo, battle, rewardGranted, unlockedMap, chestReward };
    });
  }

  function useTorch(tierInput) {
    return db.transaction(() => {
      const tier = Math.floor(Number(tierInput));
      if (![1, 2, 3].includes(tier)) throw new Error("无效的火把等级");
      const p = getPlayerRow();
      const inventory = getTorchInventory(p);
      if ((inventory[tier] || 0) <= 0) throw new Error(`${torchName(tier)}数量不足`);
      inventory[tier] -= 1;

      const nowMs = Date.now();
      const active = (p.torch_until_ms || 0) > nowMs && (p.torch_tier || 0) > 0;
      const nextTier = active ? Math.max(p.torch_tier || 1, tier) : tier;
      const baseUntil = active ? Math.max(nowMs, p.torch_until_ms || 0) : nowMs;
      const nextUntil = Math.min(nowMs + 4 * 3600 * 1000, baseUntil + torchDurationMs(tier));
      db.run(
        "UPDATE player_state SET torch_tier = ?, torch_until_ms = ?, torch_inventory_json = ? WHERE id = 1",
        nextTier,
        nextUntil,
        JSON.stringify(inventory)
      );
      return {
        tier,
        name: torchName(tier),
        activeTier: nextTier,
        remainMs: Math.max(0, nextUntil - nowMs),
        atkBonusPct: torchAtkBonusPct(nextTier),
        torchInventory: inventory,
      };
    });
  }

  function fightFarmWave() {
    return db.transaction(() => {
      const p = getPlayerRow();
      const curMapId = resolveActiveMapId(p);
      const allies = buildAlliedBattleUnits({ mainStageMode: true });
      if (allies.length === 0) throw new Error("请先上阵至少 1 名武将");
      const farmInfo = generateFarmWave(p.main_stage, curMapId);
      const battle = {
        ...runBattle(allies, farmInfo.enemies, { seed: (Date.now() ^ ((p.farm_kills + 1) * 613)) >>> 0 }),
        attempts: 1,
      };
      let rewardGranted = null;
      if (battle.win) {
        const r = farmInfo.reward;
        db.run(
          "UPDATE player_state SET ember_coin = ember_coin + ?, farm_kills = farm_kills + 1 WHERE id = 1",
          r.emberCoin
        );
        recordCombatWin();
        rewardGranted = r;
      }
      return { farmInfo, battle, rewardGranted };
    });
  }

  function selectMap(mapId) {
    return db.transaction(() => {
      const p = getPlayerRow();
      const m = BATTLE_MAP_BY_ID[mapId];
      if (!m) throw new Error("未知战斗地图");
      if (p.main_stage < m.unlockStage) {
        throw new Error(`需推进至第 ${m.unlockStage} 关方可在地图图鉴解锁【${m.name}】`);
      }
      db.run("UPDATE player_state SET active_map_id = ? WHERE id = 1", m.id);
      return { activeMapId: m.id, map: m };
    });
  }

  function fightTower({ attempts = 1 } = {}) {
    return db.transaction(() => {
      const p = getPlayerRow();
      const allies = buildAlliedBattleUnits({ mainStageMode: false });
      if (allies.length === 0) throw new Error("请先上阵至少 1 名武将");
      const towerInfo = generateTowerFloor(p.tower_floor);
      const battle = attempts > 1
        ? runMultiAttempt(allies, towerInfo.enemies, Math.min(10, attempts))
        : { ...runBattle(allies, towerInfo.enemies, { seed: (Date.now() ^ (p.tower_floor * 1307)) >>> 0 }), attempts: 1 };

      let rewardGranted = null;
      if (battle.win) {
        const r = towerInfo.reward;
        db.run(
          "UPDATE player_state SET tower_floor = tower_floor + 1, ember_coin = ember_coin + ? WHERE id = 1",
          r.emberCoin
        );
        recordCombatWin();
        const shardLoot = [];
        if (r.bonusShards > 0) {
          const g = GENERALS[(p.tower_floor * 7) % GENERALS.length];
          const existing = db.get("SELECT id, star FROM generals WHERE id = ?", g.id);
          if (!existing) {
            db.run("INSERT INTO generals (id, level, star, shards) VALUES (?, 1, 1, ?)", g.id, r.bonusShards);
          } else {
            db.run("UPDATE generals SET shards = shards + ? WHERE id = ?", r.bonusShards, g.id);
          }
          shardLoot.push({ id: g.id, name: g.name, amt: r.bonusShards });
        }
        rewardGranted = { ...r, shardLoot };
      }
      return { towerInfo, battle, rewardGranted };
    });
  }

  function setWishlist({ ur, ssr }) {
    const validUr = GENERAL_MAP[ur]?.rarity === "UR" ? ur : "lubu";
    const validSsr = Array.isArray(ssr)
      ? ssr.filter((id) => GENERAL_MAP[id]?.rarity === "SSR").slice(0, 2)
      : ["guojia", "taishici"];
    db.run("UPDATE player_state SET wishlist_json = ? WHERE id = 1", JSON.stringify({ ur: validUr, ssr: validSsr }));
    return { ur: validUr, ssr: validSsr };
  }

  function claimWeeklyReward(index) {
    return db.transaction(() => {
      const { ev, row } = getOrCreateWeeklyRow();
      const ms = ev.milestones[index];
      if (!ms) throw new Error("无效活动档位");
      const claimed = JSON.parse(row.claimed_json || "[]");
      if (claimed.includes(index)) throw new Error("该档位奖励已领取");
      const curVal = ev.metric === "combatWins"
        ? (row.combat_wins || 0)
        : ev.metric === "recruitCount"
          ? row.recruit_count
          : row.burned_tokens;
      if (curVal < ms.target) throw new Error("尚未达到该档位目标");

      claimed.push(index);
      db.run("UPDATE weekly_events SET claimed_json = ? WHERE week_id = ?", JSON.stringify(claimed), row.week_id);

      const r = ms.reward;
      db.run(
        "UPDATE player_state SET ember_coin = ember_coin + ?, spark = spark + ? WHERE id = 1",
        r.emberCoin || 0,
        r.spark || 0
      );
      return { claimedIndex: index, reward: r };
    });
  }

  function resetSave() {
    return db.transaction(() => {
      db.run(
        `UPDATE player_state SET
          ember_coin = 300,
          spark = 100,
          spark_frac = 0,
          main_stage = 1,
          stage_stuck = 0,
          farm_kills = 0,
          tower_floor = 1,
          pity_ssr = 0,
          pity_ur = 0,
          wishlist_ur_guar = 0,
          wishlist_ssr_guar = 0,
          torch_tier = 0,
          torch_until_ms = 0,
          torch_inventory_json = '{"1":0,"2":0,"3":0}',
          active_map_id = 'map_1'
        WHERE id = 1`
      );
      db.run("DELETE FROM generals");
      db.run("INSERT INTO generals (id, level, star, shards) VALUES ('xuchu', 1, 1, 0)");
      db.run("INSERT INTO generals (id, level, star, shards) VALUES ('zhangfei', 1, 1, 0)");
      for (let slot = 1; slot <= 5; slot++) {
        const gid = slot === 1 ? "xuchu" : slot === 3 ? "zhangfei" : null;
        db.run("UPDATE formation SET general_id = ? WHERE slot = ?", gid, slot);
      }
      db.run("UPDATE weekly_events SET recruit_count = 0, burned_tokens = 0, combat_wins = 0, claimed_json = '[]'");
      return { reset: true };
    });
  }

  function getUsageReport({ period = "today", page = 1 } = {}) {
    if (!["today", "yesterday", "7d", "30d"].includes(period)) throw new Error("请选择有效的统计时段");
    if (!Number.isSafeInteger(page) || page < 1) throw new Error("页码无效");
    const days = period === "30d" ? 30 : period === "7d" ? 7 : 1;
    const now = new Date();
    const endDay = now.getDate() + (period === "yesterday" ? 0 : 1);
    const midnight = day => new Date(now.getFullYear(), now.getMonth(), day).getTime();
    const start = midnight(endDay - days);
    const end = midnight(endDay);
    const hourly = days === 1;
    const buckets = Array.from({ length: hourly ? 24 : days }, (_, i) => {
      const key = hourly ? String(i).padStart(2, "0") : localDateKey(midnight(endDay - days + i));
      return { key, tokens: 0, spark: 0 };
    });
    const byKey = new Map(buckets.map(b => [b.key, b]));
    const total = { tokens: 0, effective: 0, requests: 0, spark: 0, coins: 0 };
    const agents = new Map();
    const models = new Map();
    function addSource(sources, name, row) {
      const entry = sources.get(name) || { name, requests: 0, tokens: 0, spark: 0, coins: 0 };
      entry.requests += row.requests;
      entry.tokens += row.tokens;
      entry.spark += row.spark;
      entry.coins += row.coins;
      sources.set(name, entry);
    }

    // Receipts preserve the actual payouts, including fractional carry and older rules.
    const rows = db.all(
      `SELECT strftime(?, t_ms / 1000, 'unixepoch', 'localtime') AS bucket, agent, model,
              COUNT(*) AS requests, SUM(raw_tokens) AS tokens, SUM(effective_tokens) AS effective,
              SUM(spark) AS spark, SUM(ember_coin) AS coins
         FROM usage_receipts WHERE t_ms >= ? AND t_ms < ? GROUP BY bucket, agent, model`,
      hourly ? "%H" : "%Y-%m-%d", start, end
    );
    for (const row of rows) {
      const bucket = byKey.get(row.bucket);
      bucket.tokens += row.tokens;
      bucket.spark += row.spark;
      for (const key of Object.keys(total)) total[key] += row[key];
      addSource(agents, row.agent || "unknown", row);
      addSource(models, row.model || "unknown", row);
    }
    const pageSize = 20;
    const pages = Math.max(1, Math.ceil(total.requests / pageSize));
    const currentPage = Math.min(page, pages);
    const receipts = db.all(
      `SELECT t_ms, agent, model, raw_tokens AS tokens, effective_tokens AS effective,
              spark, ember_coin AS coins
         FROM usage_receipts WHERE t_ms >= ? AND t_ms < ?
         ORDER BY t_ms DESC, rowid DESC LIMIT ? OFFSET ?`,
      start, end, pageSize, (currentPage - 1) * pageSize
    );
    const ranked = map => [...map.values()].sort((a, b) => b.tokens - a.tokens);
    return {
      period, from: localDateKey(start), to: localDateKey(end - 1), hourly, total, buckets,
      agents: ranked(agents), models: ranked(models), receipts, page: currentPage, pages,
    };
  }

  function getFullSnapshot() {
    const p = getPlayerRow();
    const todayKey = localDateKey();
    const daily = db.get("SELECT * FROM daily_stats WHERE date_key = ?", todayKey) || { date_key: todayKey, raw_tokens: 0, effective_tokens: 0, requests: 0 };
    const genRows = db.all("SELECT * FROM generals").map(parseGeneral).filter((r) => GENERAL_MAP[r.id]);
    const codexBonusPct = computeGlobalCodexBonus(genRows);
    const formRows = db.all("SELECT slot, general_id FROM formation ORDER BY slot ASC");
    const formationIds = formRows.map((f) => f.general_id);
    const aura = computeFactionAura(formationIds.filter(Boolean));

    const enrichedGenerals = genRows.map((g) => {
      const tpl = GENERAL_MAP[g.id];
      const stats = computeGeneralStats(g, codexBonusPct, aura);
      const nextCap = nextBreakthroughLevel(g.breakthroughTier);
      return {
        ...g,
        name: tpl.name,
        title: tpl.title,
        faction: tpl.faction,
        role: tpl.role,
        rarity: tpl.rarity,
        sprite: tpl.sprite,
        quote: tpl.quote,
        skills: tpl.skills,
        starLabel: formatStarLabel(g.star),
        nextLevelCost: coinCostForLevel(g.level),
        nextBreakthroughLevel: nextCap,
        breakthroughCoinCost: breakthroughCoinCost(g.breakthroughTier),
        canBreakthrough: g.level >= nextCap,
        nextStarCost: shardCostForStar(g.star),
        equipCosts: Object.fromEntries(EQUIP_SLOTS.map((s) => [s.id, equipCoinCost(g.equips[s.id] || 1)])),
        stats,
        power: computePower(stats),
      };
    });

    const { ev, row: weekRow } = getOrCreateWeeklyRow();
    const receipts = db.all("SELECT * FROM usage_receipts ORDER BY t_ms DESC LIMIT 20");

    const nowMs = Date.now();
    const activeCombo = p.last_burn_at && (nowMs - p.last_burn_at <= 15 * 60 * 1000)
      ? computeOverheatMultiplier(p.last_burn_at, Math.max(0, p.combo_count - 1), nowMs)
      : { combo: 0, mult: 1.0 };

    const teamPower = enrichedGenerals
      .filter((g) => formationIds.includes(g.id))
      .reduce((sum, g) => sum + g.power, 0);

    const activeMapId = resolveActiveMapId(p);
    const activeMap = BATTLE_MAP_BY_ID[activeMapId];
    const torchInventory = getTorchInventory(p);
    const maps = BATTLE_MAPS.map((m) => ({
      ...m,
      unlocked: p.main_stage >= m.unlockStage,
      active: m.id === activeMapId,
    }));

    return {
      dbPath,
      player: {
        emberCoin: p.ember_coin,
        spark: p.spark,
        refineSparkCost: REFINE_SPARK_COST,
        mainStage: p.main_stage,
        stageStuck: !!p.stage_stuck,
        farmKills: p.farm_kills || 0,
        towerFloor: p.tower_floor,
        activeMapId,
        activeMapName: activeMap.name,
        pitySsr: p.pity_ssr,
        pityUr: p.pity_ur,
        wishlist: JSON.parse(p.wishlist_json || '{"ur":"lubu","ssr":["guojia","taishici"]}'),
        overheat: activeCombo,
        torch: activeTorch(p, nowMs),
        torchInventory,
        torchBag: torchBag(torchInventory),
        nextChestStage: Math.ceil(p.main_stage / 10) * 10,
        nextTorchChestStage: Math.ceil(p.main_stage / 50) * 50,
        totalRawTokens: p.total_raw_tokens,
        totalEffectiveTokens: p.total_effective_tokens,
        totalRequests: p.total_requests,
      },
      daily,
      formation: formationIds,
      aura,
      teamPower,
      codexBonusPct,
      generals: enrichedGenerals,
      catalog: GENERALS,
      maps,
      stagePreview: generateMainStageWave(p.main_stage, activeMapId),
      farmPreview: generateFarmWave(p.main_stage, activeMapId),
      towerPreview: generateTowerFloor(p.tower_floor),
      weeklyEvent: {
        ...ev,
        progress: ev.metric === "combatWins"
          ? (weekRow.combat_wins || 0)
          : ev.metric === "recruitCount"
            ? weekRow.recruit_count
            : weekRow.burned_tokens,
        claimed: JSON.parse(weekRow.claimed_json || "[]"),
      },
      recentReceipts: receipts,
    };
  }

  const gm = createGmTools({
    db,
    getPlayerRow,
    feedUsage,
    getOrCreateWeeklyRow,
    localDateKey,
  });

  return {
    dbPath,
    close() {
      db.close();
    },
    feedUsage,
    recruit,
    upgradeGeneral,
    breakthroughGeneral,
    starUpGeneral,
    starUpAllGenerals,
    rebirthGeneral,
    swapGeneralProgress,
    upgradeEquip,
    refineEquip,
    setFormation,
    fightMainStage,
    useTorch,
    fightFarmWave,
    fightTower,
    selectMap,
    setWishlist,
    claimWeeklyReward,
    resetSave,
    getUsageReport,
    getFullSnapshot,
    gm,
  };
}
