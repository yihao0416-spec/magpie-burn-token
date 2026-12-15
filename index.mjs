// magpie-burn-token · OpenCode v1 plugin entry for Magpie gateway
import { createGameStore } from "./lib/game-db.mjs";
import { createTokenWatcher } from "./lib/token-watcher.mjs";
import { createGameServer } from "./lib/game-server.mjs";

const DEFAULTS = {
  enabled: true,
  notifications: true,
  includeCacheTokens: false,
  backfill: false,
  pollSeconds: 20,
  gatewayUrl: "http://127.0.0.1:3425",
  dbPath: "",
  port: 3580,
};

let store = null;
let watcher = null;
let server = null;
let activeKey = null;
let lifecycle = Promise.resolve();

async function applyOptions(options) {
  const opts = { ...DEFAULTS, ...(options && typeof options === "object" ? options : {}) };
  if (opts.enabled === false) {
    if (watcher) {
      await watcher.stop();
      watcher = null;
    }
    if (server) {
      await server.close();
      server = null;
    }
    if (store) {
      store.close();
      store = null;
    }
    activeKey = null;
    console.log("[magpie-burn-token] disabled by options");
    return;
  }

  const dbPath = typeof opts.dbPath === "string" && opts.dbPath.trim() ? opts.dbPath.trim() : undefined;
  const port = Number.isFinite(Number(opts.port)) && Number(opts.port) >= 0 ? Number(opts.port) : 3580;
  const nextKey = `${port}::${dbPath ?? ""}`;
  const canReuseServer = server && !server.isClosed() && activeKey === nextKey && store;

  if (watcher) {
    await watcher.stop();
    watcher = null;
  }

  if (!canReuseServer) {
    if (server) {
      await server.close();
      server = null;
    }
    if (store) {
      store.close();
      store = null;
    }
    store = await createGameStore({ dbPath });
    watcher = createTokenWatcher({
      store,
      gatewayUrl: opts.gatewayUrl,
      pollSeconds: opts.pollSeconds,
      includeCacheTokens: opts.includeCacheTokens === true,
      notifications: opts.notifications !== false,
      backfill: opts.backfill === true,
    });
    server = createGameServer({
      store,
      port,
      pollNow: () => watcher?.pollNow(),
      getWatcherStats: () => watcher?.stats(),
    });
    activeKey = nextKey;
    await server.start();
  } else {
    watcher = createTokenWatcher({
      store,
      gatewayUrl: opts.gatewayUrl,
      pollSeconds: opts.pollSeconds,
      includeCacheTokens: opts.includeCacheTokens === true,
      notifications: opts.notifications !== false,
      backfill: opts.backfill === true,
    });
    if (!server.isServing()) await server.start();
  }

  watcher.start();
}

export default {
  id: "magpie-burn-token",
  server: async (_input, options) => {
    lifecycle = lifecycle
      .then(() => applyOptions(options))
      .catch((e) => {
        console.log("[magpie-burn-token] start failed:", e?.message ?? e);
      });
    await lifecycle;
    return {};
  },
};
