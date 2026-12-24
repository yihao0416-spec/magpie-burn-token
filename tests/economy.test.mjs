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
  formatStarLabel,
  nextBreakthroughLevel,
  rollGachaPulls,
  shardCostForStar,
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

test("star progression is uncapped past crown 5 and never produces null/Infinity shard costs", async () => {
  assert.equal(formatStarLabel(1), "黄1★");
  assert.equal(formatStarLabel(20), "红5★");
  assert.equal(formatStarLabel(21), "皇冠1★");
  assert.equal(formatStarLabel(25), "皇冠5★");
  assert.equal(formatStarLabel(26), "皇冠6★");
  assert.equal(formatStarLabel(1_000_019), "皇冠999999★");

  assert.equal(shardCostForStar(20), 450);
  assert.equal(shardCostForStar(24), 750);
  assert.equal(shardCostForStar(25), 870);
  const giantCost = shardCostForStar(1_000_019);
  assert.ok(Number.isSafeInteger(giantCost) && giantCost > 870);

  const giantStats = computeGeneralStats({ id: "lubu", level: 233, breakthroughTier: 1, star: 1_000_019 });
  assert.ok(Number.isFinite(giantStats.hp) && giantStats.hp > 0);
  assert.ok(Number.isFinite(giantStats.atk) && giantStats.atk > 0);
  assert.ok(Number.isFinite(giantStats.cdmg) && giantStats.cdmg > 0);

  const { openDatabase } = await import("../lib/sqlite.mjs");
  const dbPath = join(tmpdir(), `mbt-star-test-${Date.now()}-${Math.random()}.db`);
  const store = await createGameStore({ dbPath });
  const rawDb = await openDatabase(dbPath);
  try {
    rawDb.run("UPDATE player_state SET spark = 5000 WHERE id = 1");
    rawDb.run("UPDATE generals SET star = 25, shards = 900 WHERE id = 'xuchu'");
    rawDb.close();

    const snapBefore = store.getFullSnapshot().generals.find((g) => g.id === "xuchu");
    assert.equal(snapBefore.starLabel, "皇冠5★");
    assert.equal(snapBefore.nextStarCost, 870);

    const up = store.starUpGeneral("xuchu");
    assert.equal(up.newStar, 26);
    assert.equal(up.starLabel, "皇冠6★");

    const snapAfter = store.getFullSnapshot().generals.find((g) => g.id === "xuchu");
    assert.equal(snapAfter.shards, 30);
    assert.ok(Number.isFinite(snapAfter.nextStarCost) && snapAfter.nextStarCost > 870);
  } finally {
    store.close();
    rmSync(dbPath, { force: true });
    rmSync(dbPath + "-wal", { force: true });
    rmSync(dbPath + "-shm", { force: true });
  }
});

test("recruit('all') maximizes 10-pull bundles, tracks pity/weekly counts, and summarizes drops", async () => {
  const { openDatabase } = await import("../lib/sqlite.mjs");
  const dbPath = join(tmpdir(), `mbt-pullall-${Date.now()}-${Math.random()}.db`);
  const store = await createGameStore({ dbPath });
  const rawDb = await openDatabase(dbPath);
  try {
    rawDb.run("UPDATE player_state SET spark = 2150 WHERE id = 1");
    rawDb.close();

    const res = store.recruit("all");
    assert.equal(res.totalPulls, 22); // 2 * 10 (1900) + 2 * 1 (200)
    assert.equal(res.cost, 2100);
    assert.equal(res.cards.length, 22);
    assert.equal(res.rarityCounts.UR + res.rarityCounts.SSR + res.rarityCounts.SR + res.rarityCounts.R, 22);
    assert.equal(res.summary.reduce((s, x) => s + x.count, 0), 22);

    const snap = store.getFullSnapshot();
    assert.equal(snap.player.spark, 50);
    assert.throws(() => store.recruit("all"), /火种不足/);
  } finally {
    store.close();
    rmSync(dbPath, { force: true });
    rmSync(dbPath + "-wal", { force: true });
    rmSync(dbPath + "-shm", { force: true });
  }
});

test("starUpAllGenerals upgrades all eligible generals across multiple stars including past crown 5", async () => {
  const { openDatabase } = await import("../lib/sqlite.mjs");
  const dbPath = join(tmpdir(), `mbt-starall-${Date.now()}-${Math.random()}.db`);
  const store = await createGameStore({ dbPath });
  const rawDb = await openDatabase(dbPath);
  try {
    rawDb.run("UPDATE generals SET star = 1, shards = 40 WHERE id = 'xuchu'"); // 1->2 (15), 2->3 (25) => +2 stars, left 0
    rawDb.run("UPDATE generals SET star = 25, shards = 1900 WHERE id = 'zhangfei'"); // 25->26 (870), 26->27 (1015) => +2 stars, left 15
    rawDb.close();

    const res = store.starUpAllGenerals();
    assert.equal(res.upgradedCount, 2);
    assert.equal(res.totalStarsGained, 4);

    const gens = Object.fromEntries(store.getFullSnapshot().generals.map((g) => [g.id, g]));
    assert.equal(gens.xuchu.star, 3);
    assert.equal(gens.xuchu.shards, 0);
    assert.equal(gens.zhangfei.star, 27);
    assert.equal(gens.zhangfei.starLabel, "皇冠7★");
    assert.equal(gens.zhangfei.shards, 15);

    assert.throws(() => store.starUpAllGenerals(), /暂无碎片足够/);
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
