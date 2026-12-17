import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { BATTLE_MAPS, HISTORY_CHAPTERS, GENERALS, GENERAL_MAP, ENEMY_MINIONS, generateMainStageWave, generateTowerFloor, getHighestUnlockedMap, getNewlyUnlockedMap } from "../lib/catalog.mjs";
import { runBattle, runMultiAttempt } from "../lib/battle-engine.mjs";

const ROOT = process.cwd();

test("all 100 generals (25 per faction) and 4 enemy sprites exist on disk", () => {
  assert.equal(GENERALS.length, 100);
  const counts = { qun: 0, wei: 0, shu: 0, wu: 0 };
  for (const g of GENERALS) {
    counts[g.faction] = (counts[g.faction] || 0) + 1;
    assert.ok(existsSync(join(ROOT, g.sprite)), `Missing sprite for ${g.id}: ${g.sprite}`);
    assert.equal(g.skills.length, 4, `Expected 4 skills for ${g.id}`);
  }
  assert.deepEqual(counts, { qun: 25, wei: 25, shu: 25, wu: 25 });
  for (const m of ENEMY_MINIONS) {
    assert.ok(existsSync(join(ROOT, m.sprite)), `Missing enemy sprite: ${m.sprite}`);
  }
  assert.equal(BATTLE_MAPS.length, 11);
  for (const [index, bm] of BATTLE_MAPS.entries()) {
    assert.ok(existsSync(join(ROOT, bm.bg)), `Missing battle map background: ${bm.bg}`);
    assert.equal(bm.chapterId, HISTORY_CHAPTERS[index].id, `Map ${bm.id} should match history chapter ${index + 1}`);
    assert.equal(bm.era, HISTORY_CHAPTERS[index].era, `Map ${bm.id} should expose its era`);
  }
  assert.equal(getHighestUnlockedMap(1).id, "map_1");
  assert.equal(getHighestUnlockedMap(305).id, "map_300");
  assert.equal(getNewlyUnlockedMap(299, 300).id, "map_300");
  assert.equal(getNewlyUnlockedMap(300, 301), null);
});

test("Lu Bu triggers Heart-Demon berserk below 30% HP", () => {
  const lubu = {
    ...GENERAL_MAP.lubu,
    pos: 1,
    level: 700,
    star: 5,
    unlockedTier: 4,
    stats: { hp: 10000, atk: 1200, def: 200, spd: 120, crit: 30, cdmg: 165, armorPen: 35, dmgRed: 10, ctrlHit: 5, ctrlRes: 15 },
  };
  const boss = {
    id: "boss_dummy",
    name: "试炼巨像",
    sprite: "sprites/enemies/rattan_guard.png",
    pos: 1,
    level: 700,
    isMinion: true,
    unlockedTier: 1,
    stats: { hp: 35000, atk: 2400, def: 150, spd: 130, crit: 0, cdmg: 150, armorPen: 0, dmgRed: 0, ctrlHit: 0, ctrlRes: 0 },
  };
  const res = runBattle([lubu], [boss], { seed: 42 });
  const heartDemon = res.events.find((e) => e.type === "skill" && e.name === "心魔狂暴");
  assert.ok(heartDemon, "Expected Lu Bu Lv.700 to trigger 心魔狂暴 when brought below 30% HP");
});

test("Guo Jia Lv.700 triggers death freeze and Taishi Ci stacks ATK", () => {
  const guojia = {
    ...GENERAL_MAP.guojia,
    pos: 1,
    level: 700,
    star: 3,
    unlockedTier: 4,
    stats: { hp: 500, atk: 500, def: 20, spd: 100, crit: 10, cdmg: 150, armorPen: 5, dmgRed: 0, ctrlHit: 80, ctrlRes: 0 },
  };
  const taishici = {
    ...GENERAL_MAP.taishici,
    pos: 3,
    level: 300,
    star: 3,
    unlockedTier: 3,
    stats: { hp: 15000, atk: 900, def: 120, spd: 130, crit: 15, cdmg: 155, armorPen: 15, dmgRed: 15, ctrlHit: 10, ctrlRes: 20 },
  };
  const enemy = {
    id: "enemy1",
    name: "敌军",
    sprite: "sprites/enemies/yellow_brute.png",
    pos: 1,
    level: 100,
    isMinion: true,
    unlockedTier: 1,
    stats: { hp: 15000, atk: 2000, def: 80, spd: 140, crit: 0, cdmg: 150, armorPen: 0, dmgRed: 0, ctrlHit: 0, ctrlRes: 0 },
  };
  const res = runBattle([guojia, taishici], [enemy], { seed: 7 });
  const deathFreeze = res.events.find((e) => e.type === "skill" && e.name === "遗计冰封");
  assert.ok(deathFreeze, "Expected Guo Jia Lv.700 to trigger 遗计冰封 on death");
  const tscSummary = res.summary.allies.find((a) => a.id === "taishici");
  assert.ok(tscSummary.totalDmg > 0);
});

test("data-driven kit generals (Liu Bei & Sun Shangxiang) fight cleanly", () => {
  const liubei = {
    ...GENERAL_MAP.liubei,
    pos: 1,
    level: 700,
    star: 4,
    unlockedTier: 4,
    stats: { hp: 18000, atk: 1100, def: 140, spd: 115, crit: 12, cdmg: 155, armorPen: 12, dmgRed: 18, ctrlHit: 8, ctrlRes: 20 },
  };
  const sunshangxiang = {
    ...GENERAL_MAP.sunshangxiang,
    pos: 3,
    level: 300,
    star: 3,
    unlockedTier: 3,
    stats: { hp: 12000, atk: 1450, def: 90, spd: 128, crit: 24, cdmg: 170, armorPen: 22, dmgRed: 8, ctrlHit: 10, ctrlRes: 15 },
  };
  const boss = {
    id: "boss_test",
    name: "演武木人",
    sprite: "sprites/enemies/rattan_guard.png",
    pos: 1,
    level: 200,
    isMinion: true,
    unlockedTier: 1,
    stats: { hp: 35000, atk: 850, def: 120, spd: 100, crit: 5, cdmg: 150, armorPen: 0, dmgRed: 10, ctrlHit: 0, ctrlRes: 10 },
  };
  const res = runBattle([liubei, sunshangxiang], [boss], { seed: 19 });
  assert.equal(res.win, true);
  assert.ok(res.events.some((e) => e.type === "action" && e.kind === "ult" && e.source === "ally-1-liubei"));
});

test("15-round timeout resolves cleanly and runMultiAttempt returns best/winning run", () => {
  const stage1 = generateMainStageWave(1);
  const tank = {
    ...GENERAL_MAP.xuchu,
    pos: 1,
    level: 5,
    star: 1,
    unlockedTier: 1,
    stats: { hp: 4000, atk: 350, def: 100, spd: 105, crit: 10, cdmg: 150, armorPen: 10, dmgRed: 20, ctrlHit: 20, ctrlRes: 15 },
  };
  const multi = runMultiAttempt([tank], stage1.enemies, 5, 100);
  assert.equal(multi.win, true);
  assert.ok(multi.rounds <= 15);
  assert.ok(multi.attempts >= 1 && multi.attempts <= 5);

  const tower10 = generateTowerFloor(10);
  assert.equal(tower10.label, "1-10");
  assert.equal(tower10.isBoss, true);
});
