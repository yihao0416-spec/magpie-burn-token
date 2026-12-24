import test from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rmSync } from "node:fs";
import { createGameStore } from "../lib/game-db.mjs";
import { createGameServer } from "../lib/game-server.mjs";

test("HTTP server serves split-layout UI with cache-busting, 100-general API, gacha, refine, stage, farm, tower, and reset", async () => {
  const dbPath = join(tmpdir(), `mbt-e2e-${Date.now()}.db`);
  const store = await createGameStore({ dbPath });
  // Feed tokens so player can afford a 10-pull (950 Spark) and equipment refine (50 Spark)
  store.feedUsage({ receiptKey: "route:999001", input: 900000, output: 200000, reasoning: 50000 });
  const srv = createGameServer({ store, port: 0 });
  const started = await srv.start();
  assert.equal(started, true);
  const base = `http://127.0.0.1:${srv.port}`;

  try {
    const htmlResp = await fetch(`${base}/`);
    assert.equal(htmlResp.status, 200);
    const htmlText = await htmlResp.text();
    assert.ok(htmlText.includes("燃烧吧Token"));
    assert.ok(htmlText.includes("app.css?v="), "Expected cache-busted CSS link");
    assert.ok(htmlText.includes("app.js?v="), "Expected cache-busted JS link");
    assert.ok(htmlText.includes("workspace-grid"), "Expected left-right split layout container");

    const sp = await fetch(`${base}/sprites/generals/lubu.png`);
    assert.equal(sp.status, 200);
    assert.equal(sp.headers.get("content-type"), "image/png");

    const stResp = await fetch(`${base}/api/state`, { headers: { Origin: "null" } });
    assert.equal(stResp.headers.get("access-control-allow-origin"), "null");
    const stRes = await stResp.json();
    assert.equal(stRes.ok, true);
    assert.equal(stRes.catalog.length, 100);
    assert.equal(stRes.maps.length, 11);
    assert.equal(stRes.player.activeMapId, "map_1");
    assert.equal(stRes.player.torch.active, true);
    assert.ok(stRes.player.spark >= 1000);
    assert.equal(stRes.player.emberCoin, 300, "Token feed must not add Copper Coins");

    const mapOk = await fetch(`${base}/api/map/select`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ mapId: "map_1" }),
    }).then((r) => r.json());
    assert.equal(mapOk.ok, true);
    assert.equal(mapOk.result.activeMapId, "map_1");

    const mapLocked = await fetch(`${base}/api/map/select`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ mapId: "map_300" }),
    });
    assert.equal(mapLocked.status, 400);

    const optResp = await fetch(`${base}/api/recruit`, { method: "OPTIONS", headers: { Origin: "null" } });
    assert.equal(optResp.status, 204);
    assert.equal(optResp.headers.get("access-control-allow-origin"), "null");

    const pullRes = await fetch(`${base}/api/recruit`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ count: 10 }),
    }).then((r) => r.json());
    assert.equal(pullRes.ok, true);
    assert.equal(pullRes.result.cards.length, 10);

    const ownedIds = pullRes.state.generals.slice(0, 5).map((g) => g.id);
    while (ownedIds.length < 5) ownedIds.push(null);
    const formRes = await fetch(`${base}/api/formation`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ slots: ownedIds }),
    }).then((r) => r.json());
    assert.equal(formRes.ok, true);

    const refineRes = await fetch(`${base}/api/general/refine`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ id: "xuchu", locks: [false, false, false] }),
    }).then((r) => r.json());
    assert.equal(refineRes.ok, true);
    assert.equal(refineRes.result.spentSpark, 50);

    const pullAllRes = await fetch(`${base}/api/recruit`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ count: "all" }),
    }).then((r) => r.json());
    assert.equal(pullAllRes.ok, true);
    assert.ok(pullAllRes.result.totalPulls >= 1);
    assert.ok(Array.isArray(pullAllRes.result.summary) && pullAllRes.result.summary.length > 0);
    assert.ok(pullAllRes.state.player.spark < 100);

    const starAllResp = await fetch(`${base}/api/general/starup-all`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({}),
    });
    const starAllJson = await starAllResp.json();
    assert.ok(starAllResp.status === 200 || starAllResp.status === 400);
    assert.equal(typeof starAllJson.ok, "boolean");

    const stageRes = await fetch(`${base}/api/battle/stage`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ attempts: 1 }),
    }).then((r) => r.json());
    assert.equal(stageRes.ok, true);
    assert.equal(stageRes.result.battle.win, true);
    assert.ok(stageRes.result.rewardGranted.emberCoin > 0);
    assert.equal(stageRes.result.rewardGranted.spark, undefined);

    const farmRes = await fetch(`${base}/api/battle/farm`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({}),
    }).then((r) => r.json());
    assert.equal(farmRes.ok, true);
    assert.equal(farmRes.result.battle.win, true);
    assert.ok(farmRes.result.rewardGranted.emberCoin > 0);
    assert.equal(farmRes.state.player.farmKills, 1);

    const upRes = await fetch(`${base}/api/general/upgrade`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ id: "xuchu", steps: 1 }),
    }).then((r) => r.json());
    assert.equal(upRes.ok, true);
    assert.ok(upRes.result.newLevel >= 2);

    const towerRes = await fetch(`${base}/api/battle/tower`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ attempts: 10 }),
    }).then((r) => r.json());
    assert.equal(towerRes.ok, true);
    assert.equal(typeof towerRes.result.battle.win, "boolean");
    if (towerRes.result.battle.win) {
      assert.ok(towerRes.result.rewardGranted.emberCoin > 0);
      assert.equal(towerRes.result.rewardGranted.spark, undefined);
    } else {
      assert.equal(towerRes.result.rewardGranted, null);
    }

    const resetRes = await fetch(`${base}/api/reset`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({}),
    }).then((r) => r.json());
    assert.equal(resetRes.ok, true);
    assert.equal(resetRes.state.player.mainStage, 1);
    assert.equal(resetRes.state.player.spark, 100);
  } finally {
    await srv.close();
    store.close();
    rmSync(dbPath, { force: true });
    rmSync(dbPath + "-wal", { force: true });
    rmSync(dbPath + "-shm", { force: true });
  }
});
