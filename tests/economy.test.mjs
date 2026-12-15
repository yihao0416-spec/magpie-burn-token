import test from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rmSync } from "node:fs";
import {
  DAILY_FIRST_BURN_LIMIT,
  DAILY_FIRST_BURN_MULT,
  REFINE_SPARK_COST,
  SPARK_PER_EQUIV_1K,
  breakthroughCoinCost,
  calculateTokenConversion,
  coinCostForLevel,
  computeGeneralStats,
  nextBreakthroughLevel,
  rollGachaPulls,
  torchAtkBonusPct,
} from "../lib/economy.mjs";
import { createGameStore } from "../lib/game-db.mjs";
import { makeReceiptKey } from "../lib/token-watcher.mjs";

test("tightened 2-currency token math yields Spark only (no Copper Coins) and lights Torch", () => {
  // 50,001 effective tokens on fresh day: first 30K @ 1.5x (45,000) + remaining 20,001 @ 1.0x = 65,001 equiv
  assert.equal(DAILY_FIRST_BURN_LIMIT, 30000);
  assert.equal(DAILY_FIRST_BURN_MULT, 1.5);
  assert.equal(SPARK_PER_EQUIV_1K, 1.5);
  assert.equal(REFINE_SPARK_COST, 50);

  const conv = calculateTokenConversion({
    input: 30000,
    output: 10000,
    reasoning: 6667, // *1.5 = 10001 => total effective = 50001
    dailyEffectiveUsed: 0,
  });
  assert.equal(conv.effectiveTokens, 50001);
  assert.equal(conv.equivTokens, 65001);
  assert.equal(conv.spark, 97); // floor(65.001 * 1.5)
  assert.equal(conv.emberCoin, undefined, "Tokens must never grant Copper Coins");
  assert.ok(conv.torchTier >= 2);
  assert.equal(torchAtkBonusPct(1), 8);
  assert.equal(torchAtkBonusPct(2), 15);
  assert.equal(torchAtkBonusPct(3), 22);

  // Cache tokens ignored by default, included at 0.1x when enabled
  const noCache = calculateTokenConversion({ input: 0, output: 0, cacheRead: 100000, includeCacheTokens: false });
  assert.equal(noCache.effectiveTokens, 0);
  const withCache = calculateTokenConversion({ input: 0, output: 0, cacheRead: 100000, includeCacheTokens: true });
  assert.equal(withCache.effectiveTokens, 10000);
});

test("uncapped infinite leveling and Copper Coin breakthrough scaling never overflow", () => {
  assert.equal(nextBreakthroughLevel(0), 100);
  assert.equal(nextBreakthroughLevel(5), 900);
  assert.equal(nextBreakthroughLevel(6), 1200);
  assert.equal(nextBreakthroughLevel(10), 2400);
  assert.equal(breakthroughCoinCost(0), 4000);

  for (const lv of [1, 100, 700, 1500, 5000, 12000]) {
    const c = coinCostForLevel(lv);
    assert.ok(Number.isFinite(c) && c > 0);
    const stats = computeGeneralStats({ id: "lubu", level: lv, breakthroughTier: Math.floor(lv / 300), star: 10 });
    assert.ok(Number.isFinite(stats.hp) && stats.hp > 0);
    assert.ok(Number.isFinite(stats.atk) && stats.atk > 0);
  }
});

test("tightened gacha guarantees SR+ on 10-pull, SSR+ at 50, UR at 100", () => {
  const ten = rollGachaPulls({ count: 10, rng: () => 0.99 });
  assert.equal(ten.results.length, 10);
  assert.ok(ten.results.some((r) => r.rarity !== "R"));

  const urPity = rollGachaPulls({ count: 1, pitySsr: 49, pityUr: 99, wishlist: { ur: "lubu", ssr: [] }, wishlistUrGuarantee: true });
  assert.equal(urPity.results[0].rarity, "UR");
  assert.equal(urPity.results[0].id, "lubu");
  assert.equal(urPity.pityUr, 0);
});

test("SQLite store enforces 2-currency split, 100% lossless rebirth, 50-spark refine, and resetSave", async () => {
  const dbPath = join(tmpdir(), `mbt-test-${Date.now()}-${Math.random()}.db`);
  const store = await createGameStore({ dbPath });
  try {
    assert.equal(makeReceiptKey({ route_id: 12345 }), "route:12345");
    const agKey = makeReceiptKey({ t: "2026-12-15T13:26:42.503Z", agent: "antigravity", model: "gemini-4-neon", in: 20218, out: 1574 });
    assert.ok(agKey.startsWith("row:"));

    const coinBeforeFeed = store.getFullSnapshot().player.emberCoin;
    const sparkBeforeFeed = store.getFullSnapshot().player.spark;

    const r1 = store.feedUsage({ receiptKey: agKey, agent: "antigravity", model: "gemini-4-neon", input: 20218, output: 1574 });
    assert.equal(r1.kind, "fed");
    const r2 = store.feedUsage({ receiptKey: agKey, agent: "antigravity", model: "gemini-4-neon", input: 20218, output: 1574 });
    assert.equal(r2.kind, "duplicate");

    const afterFeed = store.getFullSnapshot().player;
    assert.equal(afterFeed.emberCoin, coinBeforeFeed, "feedUsage must never grant Copper Coins");
    assert.ok(afterFeed.spark > sparkBeforeFeed, "feedUsage grants Spark");

    // 100% lossless rebirth refunds Copper Coins
    const up = store.upgradeGeneral("xuchu", 10);
    assert.ok(up.newLevel > 1);
    const reb = store.rebirthGeneral("xuchu");
    assert.equal(reb.refundCoin, up.spentCoin);
    assert.equal(store.getFullSnapshot().player.emberCoin, coinBeforeFeed);

    // Refine deducts 50 Spark
    const sparkPreRefine = store.getFullSnapshot().player.spark;
    const refRes = store.refineEquip("xuchu", [false, false, false]);
    assert.equal(refRes.spentSpark, REFINE_SPARK_COST);
    assert.equal(store.getFullSnapshot().player.spark, sparkPreRefine - REFINE_SPARK_COST);

    // Reset restores starter save while keeping DB clean
    store.fightMainStage(1);
    const resetRes = store.resetSave();
    assert.equal(resetRes.reset, true);
    const afterReset = store.getFullSnapshot();
    assert.equal(afterReset.player.mainStage, 1);
    assert.equal(afterReset.player.emberCoin, 300);
    assert.equal(afterReset.player.spark, 100);
    assert.equal(afterReset.generals.length, 2);
  } finally {
    store.close();
    rmSync(dbPath, { force: true });
    rmSync(dbPath + "-wal", { force: true });
    rmSync(dbPath + "-shm", { force: true });
  }
});

test("every 100 stages unlocks and auto-switches maps while preserving manual fallback until next 100 milestone", async () => {
  const { openDatabase } = await import("../lib/sqlite.mjs");
  const dbPath = join(tmpdir(), `mbt-map-test-${Date.now()}-${Math.random()}.db`);
  const store = await createGameStore({ dbPath });
  // Make Xu Chu overpowering so stage 299 and 399 clear immediately in 1 hit
  const rawDb = await openDatabase(dbPath);
  try {
    rawDb.run("UPDATE player_state SET main_stage = 299, active_map_id = 'map_200' WHERE id = 1");
    rawDb.run("UPDATE generals SET level = 2500, breakthrough_tier = 10, star = 10 WHERE id IN ('xuchu', 'zhangfei')");
    rawDb.close();

    // 299 -> 300 auto-switches to map_300
    const s299 = store.fightMainStage({ attempts: 1 });
    assert.equal(s299.battle.win, true);
    assert.equal(s299.unlockedMap.id, "map_300");
    assert.equal(store.getFullSnapshot().player.activeMapId, "map_300");

    // Manual switch back to map_100
    const sel100 = store.selectMap("map_100");
    assert.equal(sel100.activeMapId, "map_100");
    assert.equal(store.getFullSnapshot().player.activeMapId, "map_100");
    assert.throws(() => store.selectMap("map_400"), /需推进至第 400 关/);

    // Beat stage 300 -> 301 stays on user-chosen map_100
    const s300 = store.fightMainStage({ attempts: 1 });
    assert.equal(s300.battle.win, true);
    assert.equal(s300.unlockedMap, null);
    assert.equal(store.getFullSnapshot().player.activeMapId, "map_100");

    // Jump to 399 and beat 399 -> 400 auto-switches to map_400
    const rawDb2 = await openDatabase(dbPath);
    rawDb2.run("UPDATE player_state SET main_stage = 399 WHERE id = 1");
    rawDb2.run("UPDATE generals SET level = 3500, breakthrough_tier = 12, star = 15 WHERE id IN ('xuchu', 'zhangfei')");
    rawDb2.close();

    const s399 = store.fightMainStage({ attempts: 1 });
    assert.equal(s399.battle.win, true);
    assert.equal(s399.unlockedMap.id, "map_400");
    assert.equal(store.getFullSnapshot().player.activeMapId, "map_400");
  } finally {
    store.close();
    rmSync(dbPath, { force: true });
    rmSync(dbPath + "-wal", { force: true });
    rmSync(dbPath + "-shm", { force: true });
  }
});
