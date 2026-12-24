import test from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rmSync } from "node:fs";
import {
  HISTORY_CHAPTERS,
  getHistoryChapter,
  getHistoryStory,
  generateMainStageWave,
  generateFarmWave,
} from "../lib/catalog.mjs";
import { generateStageChest } from "../lib/economy.mjs";
import { createGameStore } from "../lib/game-db.mjs";

function cleanupDb(dbPath) {
  rmSync(dbPath, { force: true });
  rmSync(dbPath + "-wal", { force: true });
  rmSync(dbPath + "-shm", { force: true });
}

test("history chapters advance by era and stage waves carry story and scene metadata", () => {
  assert.equal(HISTORY_CHAPTERS.length, 11);
  for (const chapter of HISTORY_CHAPTERS) {
    assert.equal(chapter.beats.length, 10);
    assert.ok(chapter.minions.length >= 4);
    assert.ok(chapter.bosses.length >= 3);
  }

  const starts = [1, 101, 201, 301, 401, 501, 601, 701, 801, 901, 1001];
  const ids = starts.map((stage) => getHistoryChapter(stage).id);
  assert.equal(new Set(ids).size, starts.length);

  assert.equal(getHistoryStory(10).beatNumber, 1);
  assert.equal(getHistoryStory(10).beatProgress, 10);
  assert.equal(getHistoryStory(11).beatNumber, 2);
  assert.equal(getHistoryStory(11).beatProgress, 1);
  assert.equal(getHistoryStory(101).era, "秦汉");

  const s1 = generateMainStageWave(1, "map_1");
  const s101 = generateMainStageWave(101, "map_100");
  assert.notEqual(s1.story.chapterId, s101.story.chapterId);
  assert.notEqual(s1.enemies[0].name, s101.enemies[0].name);
  assert.notEqual(s1.scene.theme, s101.scene.theme);
  assert.ok(s1.scene.accent && s1.scene.weather);

  const boss100 = generateMainStageWave(100, "map_100");
  assert.equal(boss100.enemies[0].grand, true);
  assert.equal(boss100.enemies[0].rarity, "UR");

  const farm101 = generateFarmWave(101, "map_100");
  assert.equal(farm101.story.chapterId, "qin_han");
  assert.equal(farm101.scene.chapterId, "qin_han");
});

test("stage chests auto-open every 10 stages and add 5 random torches every 50 stages", () => {
  assert.equal(generateStageChest(9), null);

  const c10 = generateStageChest(10, () => 0.2);
  assert.equal(c10.stage, 10);
  assert.equal(c10.opened, true);
  assert.ok(c10.emberCoin > 0);
  assert.ok(c10.shard && c10.shard.amount > 0);
  assert.equal(c10.torches.length, 0);
  assert.equal(c10.kind, "standard");

  const rolls = [0.5, 0.1, 0.65, 0.9, 0.2, 0.95];
  let idx = 0;
  const c50 = generateStageChest(50, () => rolls[idx++]);
  assert.equal(c50.kind, "golden");
  assert.equal(c50.torches.length, 5);
  assert.deepEqual(c50.torches.map((torch) => torch.tier), [1, 2, 3, 1, 3]);
  assert.deepEqual(c50.torchCounts, { 1: 2, 2: 1, 3: 2 });
  assert.ok(c50.torches.every((torch) => torch.durationMinutes > 0 && torch.name));

  assert.equal(generateStageChest(100, () => 0.2).torches.length, 5);
  assert.equal(generateStageChest(110, () => 0.2).torches.length, 0);
});

test("winning milestone stages grants chest rewards and torches can be consumed", async () => {
  const dbPath = join(tmpdir(), `mbt-chest-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  const store = await createGameStore({ dbPath });
  try {
    assert.throws(() => store.useTorch(1), /数量不足/);
    store.gm.maxGenerals({ ids: ["xuchu", "zhangfei"] });

    store.gm.updatePlayer({ mainStage: 9 });
    const r9 = store.fightMainStage({ attempts: 1 });
    assert.equal(r9.battle.win, true);
    assert.equal(r9.chestReward, null);
    assert.equal(store.getFullSnapshot().player.mainStage, 10);

    const r10 = store.fightMainStage({ attempts: 1 });
    assert.equal(r10.battle.win, true);
    assert.equal(r10.chestReward.stage, 10);
    assert.equal(r10.chestReward.torches.length, 0);
    assert.ok(r10.chestReward.emberCoin > 0);
    assert.ok(r10.chestReward.shard?.name);

    store.gm.updatePlayer({ mainStage: 50 });
    const r50 = store.fightMainStage({ attempts: 1 });
    assert.equal(r50.battle.win, true);
    assert.equal(r50.chestReward.stage, 50);
    assert.equal(r50.chestReward.torches.length, 5);

    const inv = store.getFullSnapshot().player.torchInventory;
    assert.equal([1, 2, 3].reduce((sum, tier) => sum + (inv[tier] || 0), 0), 5);

    const tier = r50.chestReward.torches[0].tier;
    const before = inv[tier] || 0;
    const used = store.useTorch(tier);
    assert.equal(used.tier, tier);
    const after = store.getFullSnapshot().player;
    assert.equal(after.torchInventory[tier], before - 1);
    assert.equal(after.torch.active, true);
    assert.ok(after.torch.atkBonusPct > 0);
  } finally {
    store.close();
    cleanupDb(dbPath);
  }
});

test("roster and codex sorting orders generals by rarity high to low, then star, then progress", async () => {
  await import("../page/roster-sort.js");
  const sort = globalThis.MbtRosterSort;
  assert.ok(sort && typeof sort.sortByRarity === "function");

  const input = [
    { id: "r1", rarity: "R", star: 25, level: 900, power: 9999 },
    { id: "sr1", rarity: "SR", star: 1, level: 100, power: 500 },
    { id: "ssr-low", rarity: "SSR", star: 5, level: 10, power: 500 },
    { id: "ur-lv1-highstar", rarity: "UR", star: 10, level: 1, power: 1 },
    { id: "ur-lv99-lowstar", rarity: "UR", star: 3, level: 99, power: 9999 },
    { id: "ssr-high", rarity: "SSR", star: 5, level: 50, power: 400 },
    { id: "sr2", rarity: "SR", star: 1, level: 100, power: 700 },
  ];
  const sorted = sort.sortByRarity(input, { byProgress: true });
  assert.deepEqual(sorted.map((g) => g.id), ["ur-lv1-highstar", "ur-lv99-lowstar", "ssr-high", "ssr-low", "sr2", "sr1", "r1"]);
  assert.equal(input[0].id, "r1");

  const catalogSorted = sort.sortByRarity([
    { id: "a", rarity: "SR" },
    { id: "b", rarity: "UR" },
    { id: "c", rarity: "R" },
    { id: "d", rarity: "SSR" },
  ]);
  assert.deepEqual(catalogSorted.map((g) => g.rarity), ["UR", "SSR", "SR", "R"]);

  assert.equal(typeof sort.canStarUp, "function");
  assert.equal(sort.canStarUp({ shards: 30, nextStarCost: 30 }), true);
  assert.equal(sort.canStarUp({ shards: 29, nextStarCost: 30 }), false);
  assert.equal(sort.canStarUp({ shards: 99999, nextStarCost: Infinity }), false);
  assert.equal(sort.canStarUp({ shards: 0, nextStarCost: 0 }), false);
});
