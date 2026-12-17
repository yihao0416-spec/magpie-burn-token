import test from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rmSync } from "node:fs";
import { createGameStore } from "../lib/game-db.mjs";
import { createGameServer } from "../lib/game-server.mjs";

function cleanupDb(dbPath) {
  rmSync(dbPath, { force: true });
  rmSync(dbPath + "-wal", { force: true });
  rmSync(dbPath + "-shm", { force: true });
}

test("GM tools mutate player, resources, generals, formation, weekly progress and simulated usage", async () => {
  const dbPath = join(tmpdir(), `mbt-gm-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  const store = await createGameStore({ dbPath });
  try {
    let snap = store.gm.snapshot();
    assert.equal(snap.generals.length, 100);
    assert.equal(snap.player.mainStage, 1);
    assert.equal(snap.formation[0], "xuchu");

    store.gm.updatePlayer({
      emberCoin: 123456,
      spark: 789,
      mainStage: 1000,
      towerFloor: 321,
      pitySsr: 42,
      pityUr: 77,
      farmKills: 9,
      comboCount: 4,
      stageStuck: true,
      activeMapId: "map_1000",
      torchTier: 3,
      torchRemainingSeconds: 600,
    });
    snap = store.gm.snapshot();
    assert.equal(snap.player.emberCoin, 123456);
    assert.equal(snap.player.spark, 789);
    assert.equal(snap.player.mainStage, 1000);
    assert.equal(snap.player.towerFloor, 321);
    assert.equal(snap.player.activeMapId, "map_1000");
    assert.equal(snap.player.stageStuck, true);
    assert.equal(snap.player.torchTier, 3);
    assert.ok(snap.player.torchRemainingSeconds > 590);

    const full = store.getFullSnapshot();
    assert.equal(full.player.mainStage, 1000);
    assert.equal(full.player.activeMapId, "map_1000");
    assert.equal(full.player.torch.tier, 3);

    store.gm.grantResources({ emberCoin: 1000, spark: 11 });
    snap = store.gm.snapshot();
    assert.equal(snap.player.emberCoin, 124456);
    assert.equal(snap.player.spark, 800);

    const created = store.gm.updateGeneral({
      id: "lubu",
      owned: true,
      level: 700,
      breakthroughTier: 4,
      star: 12,
      shards: 345,
      equips: { weapon: 50, helmet: 40, armor: 30, core: 20 },
    });
    assert.equal(created.created, true);
    store.setFormation(["lubu", "xuchu", null, null, null]);

    store.gm.maxGenerals({ ids: ["lubu"] });
    snap = store.gm.snapshot();
    let lubu = snap.generals.find((g) => g.id === "lubu");
    assert.equal(lubu.level, 1200);
    assert.equal(lubu.breakthroughTier, 6);
    assert.equal(lubu.star, 25);
    assert.equal(lubu.equips.weapon, 1000);
    assert.equal(lubu.refines.length, 3);
    assert.equal(lubu.refines[0].tier, "red");

    const unlocked = store.gm.unlockAllGenerals();
    assert.equal(unlocked.added, 97);
    snap = store.gm.snapshot();
    assert.equal(snap.generals.filter((g) => g.owned).length, 100);

    store.gm.updateWeekly({ combatWins: 123, recruitCount: 45, burnedTokens: 6789 });
    snap = store.gm.snapshot();
    assert.equal(snap.weekly.combatWins, 123);
    assert.equal(snap.weekly.recruitCount, 45);
    assert.equal(snap.weekly.burnedTokens, 6789);

    const beforeUsage = snap;
    const sim = store.gm.simulateUsage({ tokens: 50000, agent: "test-agent", model: "test-model" });
    assert.ok(sim.spark > 0);
    assert.ok(sim.effectiveTokens > 0);
    snap = store.gm.snapshot();
    assert.ok(snap.player.spark > beforeUsage.player.spark);
    assert.equal(snap.player.totalRequests, beforeUsage.player.totalRequests + 1);
    assert.ok(snap.daily.requests >= 1);

    store.gm.updateGeneral({ id: "lubu", owned: false });
    snap = store.gm.snapshot();
    assert.equal(snap.formation[0], null);
    assert.equal(snap.generals.find((g) => g.id === "lubu").owned, false);

    store.gm.resetGame();
    snap = store.gm.snapshot();
    assert.equal(snap.player.emberCoin, 300);
    assert.equal(snap.player.spark, 100);
    assert.equal(snap.player.mainStage, 1);
    assert.equal(snap.player.totalRequests, 0);
    assert.equal(snap.generals.filter((g) => g.owned).length, 2);
    assert.deepEqual(snap.formation, ["xuchu", null, "zhangfei", null, null]);
    assert.ok(snap.daily.requests >= 1, "GM reset keeps the Token usage ledger");
  } finally {
    store.close();
    cleanupDb(dbPath);
  }
});

test("GM mainStage-only jumps auto-sync the active map to the matching historical chapter", async () => {
  const dbPath = join(tmpdir(), `mbt-gm-map-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  const store = await createGameStore({ dbPath });
  try {
    store.gm.updatePlayer({ mainStage: 110 });
    let snap = store.gm.snapshot();
    assert.equal(snap.player.mainStage, 110);
    assert.equal(snap.player.activeMapId, "map_100");
    assert.equal(store.getFullSnapshot().player.activeMapId, "map_100");

    store.gm.updatePlayer({ mainStage: 210 });
    snap = store.gm.snapshot();
    assert.equal(snap.player.activeMapId, "map_200");
    assert.equal(store.getFullSnapshot().player.activeMapId, "map_200");

    store.gm.updatePlayer({ mainStage: 310, activeMapId: "map_100" });
    snap = store.gm.snapshot();
    assert.equal(snap.player.activeMapId, "map_100");
  } finally {
    store.close();
    cleanupDb(dbPath);
  }
});

test("GM HTTP API accepts Magpie's opaque origin with its page token and rejects cross-site requests", async () => {
  const dbPath = join(tmpdir(), `mbt-gm-http-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  const store = await createGameStore({ dbPath });
  const srv = createGameServer({ store, port: 0 });
  assert.equal(await srv.start(), true);
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    const html = await fetch(`${base}/`).then((r) => r.text());
    assert.ok(html.includes('data-tab="gm"'));
    assert.ok(html.includes('id="tab-gm"'));
    const tokenMatch = html.match(/<meta name="mbt-gm-token" content="([^"]+)">/);
    assert.ok(tokenMatch, "Expected a per-process GM token in app.html");
    const gmToken = tokenMatch[1];
    const gmHeaders = { "X-Magpie-GM-Token": gmToken };

    const noToken = await fetch(`${base}/api/gm/state`);
    assert.equal(noToken.status, 403);

    const stateRes = await fetch(`${base}/api/gm/state`, {
      headers: { Origin: "null", ...gmHeaders },
    });
    assert.equal(stateRes.status, 200);
    const stateJson = await stateRes.json();
    assert.equal(stateJson.ok, true);
    assert.equal(stateJson.gm.generals.length, 100);

    const badOrigin = await fetch(`${base}/api/gm/state`, {
      headers: { Origin: "https://evil.example", ...gmHeaders },
    });
    assert.equal(badOrigin.status, 403);

    const simplePost = await fetch(`${base}/api/gm/action`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "text/plain;charset=UTF-8", ...gmHeaders },
      body: JSON.stringify({ action: "grant", payload: { spark: 500 } }),
    });
    assert.equal(simplePost.status, 403);
    assert.equal(store.gm.snapshot().player.spark, 100);

    const badOriginPost = await fetch(`${base}/api/gm/action`, {
      method: "POST",
      headers: { Origin: "https://evil.example", "Content-Type": "application/json", ...gmHeaders },
      body: JSON.stringify({ action: "grant", payload: { spark: 500 } }),
    });
    assert.equal(badOriginPost.status, 403);
    assert.equal(store.gm.snapshot().player.spark, 100);

    const granted = await fetch(`${base}/api/gm/action`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json", ...gmHeaders },
      body: JSON.stringify({ action: "grant", payload: { spark: 500 } }),
    });
    assert.equal(granted.status, 200);
    const grantedJson = await granted.json();
    assert.equal(grantedJson.ok, true);
    assert.equal(grantedJson.gm.player.spark, 600);
    assert.equal(grantedJson.state.player.spark, 600);

    const ownOrigin = await fetch(`${base}/api/gm/action`, {
      method: "POST",
      headers: { Origin: base, "Content-Type": "application/json;charset=UTF-8", ...gmHeaders },
      body: JSON.stringify({
        action: "updatePlayer",
        payload: { mainStage: 200, towerFloor: 50, activeMapId: "map_100" },
      }),
    });
    assert.equal(ownOrigin.status, 200);
    const ownJson = await ownOrigin.json();
    assert.equal(ownJson.gm.player.mainStage, 200);
    assert.equal(ownJson.gm.player.activeMapId, "map_100");
    assert.equal(ownJson.state.player.towerFloor, 50);

    const invalid = await fetch(`${base}/api/gm/action`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json", ...gmHeaders },
      body: JSON.stringify({ action: "updatePlayer", payload: { mainStage: 1, activeMapId: "map_1000" } }),
    });
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error, /需主线至少 1000 关/);
  } finally {
    await srv.close();
    store.close();
    cleanupDb(dbPath);
  }
});
