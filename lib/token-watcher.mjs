// Polls Magpie's /v1/magpie/usage/requests API and converts completed requests into game resources.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const DEFAULT_GATEWAY = "http://127.0.0.1:3425";

function stateFileFor(dbPath) {
  return join(dirname(dbPath), "watcher-state.json");
}

function loadState(file, backfill) {
  try {
    if (existsSync(file)) {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      if (Number.isFinite(parsed?.since)) return { since: parsed.since };
    }
  } catch {}
  return { since: backfill ? 0 : Date.now() - 5 * 60 * 1000 };
}

export function makeReceiptKey(row) {
  if (typeof row.route_id === "number" || (typeof row.route_id === "string" && row.route_id)) {
    return `route:${row.route_id}`;
  }
  return `row:${row.t}|${row.session ?? ""}|${row.agent ?? ""}|${row.model ?? ""}|${row.in ?? 0}|${row.out ?? 0}`;
}

export function createTokenWatcher({
  store,
  gatewayUrl = DEFAULT_GATEWAY,
  pollSeconds = 20,
  includeCacheTokens = false,
  notifications = true,
  backfill = false,
  fetchImpl,
} = {}) {
  const fetchFn = fetchImpl ?? (typeof fetch === "function" ? fetch : null);
  if (!fetchFn) throw new Error("No fetch available in this runtime");

  const stateFile = stateFileFor(store.dbPath);
  const intervalMs = Math.max(15, Math.min(Number(pollSeconds) || 20, 3600)) * 1000;

  let timer = null;
  let running = false;
  let polling = false;
  let activeTick = null;
  let since = loadState(stateFile, backfill).since;
  let lastError = null;
  let fedTotal = 0;

  function persistState() {
    try {
      mkdirSync(dirname(stateFile), { recursive: true });
      writeFileSync(stateFile, JSON.stringify({ since, savedAt: new Date().toISOString() }));
    } catch {}
  }

  async function pollOnce() {
    const url = `${gatewayUrl.replace(/\/+$/, "")}/v1/magpie/usage/requests`;
    const res = await fetchFn(url);
    if (!running) return { fed: 0, totalChests: 0 };
    if (!res || typeof res.json !== "function") throw new Error("usage API: invalid response");
    if (res.status && res.status !== 200) throw new Error(`usage API: HTTP ${res.status}`);
    const data = await res.json();
    if (!running) return { fed: 0, totalChests: 0 };
    const rows = Array.isArray(data?.rows) ? data.rows : [];
    if (rows.length === 0) return { fed: 0, totalChests: 0 };

    const fresh = rows
      .map((row) => ({ row, key: makeReceiptKey(row), tMs: Date.parse(row.t) || 0 }))
      .filter((x) => x.tMs > 0 && x.tMs >= since)
      .sort((a, b) => a.tMs - b.tMs);

    let fed = 0;
    let totalChests = 0;
    let maxT = since;

    for (const { row, key, tMs } of fresh) {
      if (tMs > maxT) maxT = tMs;
      const status = Number(row.status);
      // Note: Magpie gateway rows use 200; local session log rows (e.g. antigravity) use 0.
      if (Number.isFinite(status) && status >= 400) continue;

      const input = Number(row.in) || 0;
      const output = Number(row.out) || 0;
      const reasoning = Number(row.reasoning) || 0;
      const cacheRead = Number(row.cache_read) || 0;
      const cacheWrite = Number(row.cache_write) || 0;

      const result = store.feedUsage({
        receiptKey: key,
        tMs,
        agent: row.agentName || row.agent || "unknown",
        model: row.served || row.model || "unknown",
        input,
        output,
        reasoning,
        cacheRead,
        cacheWrite,
        includeCacheTokens,
      });

      if (result?.kind === "fed") {
        fed++;
        totalChests += result.chestsDropped?.length || 0;
      }
    }

    since = Math.max(since, maxT - 5 * 60 * 1000);
    persistState();
    return { fed, totalChests };
  }

  async function tick() {
    if (polling) return activeTick || { fed: 0, totalChests: 0 };
    polling = true;
    activeTick = (async () => {
      try {
        const { fed, totalChests } = await pollOnce();
        fedTotal += fed;
        lastError = null;
        if (fed > 0 && notifications) {
          console.log(`[magpie-burn-token] 吸收 ${fed} 笔请求${totalChests > 0 ? `，熔炉掉落 ${totalChests} 个宝箱` : ""}`);
        }
        return { fed, totalChests };
      } catch (e) {
        if (!running) return { fed: 0, totalChests: 0 };
        if (String(e?.message) !== String(lastError)) {
          lastError = e?.message ?? String(e);
          console.log("[magpie-burn-token] poll failed:", lastError);
        }
        return { fed: 0, totalChests: 0, error: lastError };
      } finally {
        polling = false;
        activeTick = null;
      }
    })();
    return activeTick;
  }

  return {
    stateFile,
    stats() {
      return { fedTotal, lastError, intervalMs, since };
    },
    start() {
      if (running) return;
      running = true;
      tick();
      timer = setInterval(tick, intervalMs);
      if (typeof timer.unref === "function") timer.unref();
    },
    async stop() {
      running = false;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (activeTick) {
        await activeTick.catch(() => {});
      }
    },
    async pollNow() {
      const wasRunning = running;
      running = true;
      try {
        return await tick();
      } finally {
        if (!wasRunning) running = false;
      }
    },
  };
}
