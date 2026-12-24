// Local HTTP + JSON API + static asset server for the Magpie sidebar page.
import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
const PAGE_ROOT = join(ROOT, "page");
const SPRITES_ROOT = join(ROOT, "sprites");

// Magpie keeps the WebView alive when switching tabs. Local files can also
// change without restarting the plugin host.
const UI_FILES = ["app.html", "app.css", "roster-sort.js", "app.js", "battle-effects.js", "usage.js", "coin.svg"];
function assetVersion() {
  return UI_FILES.map(file => Math.floor(statSync(join(PAGE_ROOT, file)).mtimeMs).toString(36)).join("-");
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

function corsHeaders(req, actualPort) {
  const origin = req.headers.origin;
  const ownOrigins = new Set([
    `http://127.0.0.1:${actualPort}`,
    `http://localhost:${actualPort}`,
  ]);
  const allow = origin === "null"
    ? "null"
    : origin && ownOrigins.has(origin)
      ? origin
      : "null";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-magpie-gm-token",
    "Vary": "Origin",
  };
}

function sendJson(req, res, actualPort, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    ...corsHeaders(req, actualPort),
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function sendPreflight(req, res, actualPort) {
  res.writeHead(204, {
    ...corsHeaders(req, actualPort),
    "Access-Control-Max-Age": "600",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end();
}

async function readBodyJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function safeResolve(baseDir, relPath) {
  const target = resolve(baseDir, relPath.replace(/^\/+/, ""));
  if (!target.startsWith(resolve(baseDir))) return null;
  return target;
}

function isLoopbackAddress(address) {
  const value = String(address || "");
  return value === "127.0.0.1" || value === "::1" || value === "::ffff:127.0.0.1";
}

function tokensEqual(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

function isTrustedGmRequest(req, actualPort, gmToken, { write = false } = {}) {
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return false;
  const origin = req.headers?.origin;
  if (origin) {
    const ownOrigins = new Set([
      `http://127.0.0.1:${actualPort}`,
      `http://localhost:${actualPort}`,
      `http://[::1]:${actualPort}`,
    ]);
    // Magpie's WebView can present an opaque ("null") origin even though the
    // page was served by this loopback service. The per-process GM token below
    // proves the request came from the page we injected.
    if (String(origin) !== "null" && !ownOrigins.has(String(origin))) return false;
  }
  if (!tokensEqual(req.headers?.["x-magpie-gm-token"], gmToken)) return false;
  if (write) {
    const contentType = String(req.headers?.["content-type"] || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (contentType !== "application/json") return false;
  }
  return true;
}

function runGmAction(store, body) {
  if (!store?.gm) throw new Error("GM 调试模块不可用");
  const action = String(body?.action || "");
  const payload = body?.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
    ? body.payload
    : {};
  switch (action) {
    case "updatePlayer":
      return store.gm.updatePlayer(payload);
    case "grant":
      return store.gm.grantResources(payload);
    case "updateGeneral":
      return store.gm.updateGeneral(payload);
    case "unlockAll":
      return store.gm.unlockAllGenerals();
    case "maxGenerals":
      return store.gm.maxGenerals(payload);
    case "updateWeekly":
      return store.gm.updateWeekly(payload);
    case "setFormation":
      return store.setFormation(payload.slots);
    case "simulateUsage":
      return store.gm.simulateUsage(payload);
    case "reset":
      return store.gm.resetGame();
    case "refresh":
      return store.gm.snapshot();
    default:
      throw new Error(`未知 GM 操作：${action || "(空)"}`);
  }
}

export function createGameServer({ store, port = 3580, pollNow, getWatcherStats } = {}) {
  const gmToken = randomBytes(24).toString("hex");
  let httpServer = null;
  let closed = false;
  let serving = false;
  let retryTimer = null;
  let actualPort = port;

  async function handleRequest(req, res) {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
      const path = url.pathname;
      const method = (req.method || "GET").toUpperCase();

      if (method === "OPTIONS") {
        return sendPreflight(req, res, actualPort);
      }

      // Static page & sprites
      if (method === "GET" && !path.startsWith("/api/")) {
        let filePath = null;
        let isAppHtml = false;
        if (path === "/" || path === "/index.html" || path === "/app.html") {
          filePath = join(PAGE_ROOT, "app.html");
          isAppHtml = true;
        } else if (path.startsWith("/sprites/")) {
          filePath = safeResolve(SPRITES_ROOT, path.slice("/sprites/".length));
        } else if (path.startsWith("/page/")) {
          filePath = safeResolve(PAGE_ROOT, path.slice("/page/".length));
        } else {
          filePath = safeResolve(PAGE_ROOT, path.slice(1));
        }
        if (filePath && existsSync(filePath)) {
          const ext = extname(filePath).toLowerCase();
          let body = await readFile(filePath);
          if (isAppHtml) {
            body = Buffer.from(
              body.toString("utf8")
                .replaceAll("__ASSET_VER__", assetVersion())
                .replaceAll("__GM_TOKEN__", gmToken)
            );
          }
          const isStaticImg = ext === ".png" || ext === ".jpg" || ext === ".webp" || ext === ".svg";
          res.writeHead(200, {
            ...(isStaticImg ? corsHeaders(req, actualPort) : {}),
            "Content-Type": MIME[ext] || "application/octet-stream",
            "Cache-Control": isStaticImg ? "public, max-age=86400" : "no-store, no-cache, must-revalidate",
            ...(isStaticImg ? {} : { "Pragma": "no-cache" }),
          });
          res.end(body);
          return;
        }
        res.writeHead(404);
        res.end("Not Found");
        return;
      }

      // Developer GM APIs stay loopback-only and require the random token
      // injected into app.html. Magpie's sandboxed page can have a "null"
      // origin, so the token is the proof of page origin; writes additionally
      // require application/json to block cross-site simple form posts.
      if (path.startsWith("/api/gm/")) {
        if (!isTrustedGmRequest(req, actualPort, gmToken, { write: method === "POST" })) {
          return sendJson(req, res, actualPort, 403, {
            ok: false,
            error: "GM 后台令牌无效或页面已过期，请刷新插件页面",
          });
        }
        if (!store.gm) {
          return sendJson(req, res, actualPort, 404, { ok: false, error: "GM 调试模块不可用" });
        }
        if (method === "GET" && path === "/api/gm/state") {
          return sendJson(req, res, actualPort, 200, { ok: true, gm: store.gm.snapshot() });
        }
      }

      // JSON APIs
      if (method === "GET" && path === "/api/usage") {
        const report = store.getUsageReport({
          period: url.searchParams.get("period") ?? "today",
          page: Number(url.searchParams.get("page") ?? 1),
        });
        return sendJson(req, res, actualPort, 200, { ok: true, ...report });
      }

      if (method === "GET" && path === "/api/state") {
        const snap = store.getFullSnapshot();
        return sendJson(req, res, actualPort, 200, {
          ok: true,
          assetVersion: assetVersion(),
          ...snap,
          watcher: typeof getWatcherStats === "function" ? getWatcherStats() : null,
        });
      }

      if (method !== "POST") {
        return sendJson(req, res, actualPort, 405, { ok: false, error: "Method Not Allowed" });
      }

      const body = await readBodyJson(req);

      if (path === "/api/gm/action") {
        const result = runGmAction(store, body);
        return sendJson(req, res, actualPort, 200, {
          ok: true,
          result,
          gm: store.gm.snapshot(),
          state: store.getFullSnapshot(),
        });
      }

      if (path === "/api/sync") {
        const syncRes = typeof pollNow === "function" ? await pollNow() : { fed: 0 };
        return sendJson(req, res, actualPort, 200, { ok: true, sync: syncRes, state: store.getFullSnapshot() });
      }
      if (path === "/api/recruit") {
        const count = body.count === "all" ? "all" : body.count === 10 ? 10 : 1;
        const result = store.recruit(count);
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/general/upgrade") {
        const result = store.upgradeGeneral(body.id, body.steps ?? 1);
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/general/breakthrough") {
        const result = store.breakthroughGeneral(body.id);
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/general/starup") {
        const result = store.starUpGeneral(body.id);
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/general/starup-all") {
        const result = store.starUpAllGenerals();
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/general/rebirth") {
        const result = store.rebirthGeneral(body.id);
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/general/swap") {
        const result = store.swapGeneralProgress(body.idA, body.idB);
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/general/equip") {
        const result = store.upgradeEquip(body.id, body.slot, body.steps ?? 1);
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/general/refine") {
        const result = store.refineEquip(body.id);
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/formation") {
        const result = store.setFormation(body.slots);
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/battle/stage") {
        const result = store.fightMainStage({ attempts: body.attempts ?? 1 });
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/battle/farm") {
        const result = store.fightFarmWave();
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/battle/tower") {
        const result = store.fightTower({ attempts: body.attempts ?? 1 });
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/torch/use") {
        const result = store.useTorch(body.tier);
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/map/select") {
        const result = store.selectMap(body.mapId);
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/settings") {
        if (body.wishlist) store.setWishlist(body.wishlist);
        return sendJson(req, res, actualPort, 200, { ok: true, state: store.getFullSnapshot() });
      }
      if (path === "/api/event/claim") {
        const result = store.claimWeeklyReward(Number(body.index));
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }
      if (path === "/api/reset") {
        const result = store.resetSave();
        return sendJson(req, res, actualPort, 200, { ok: true, result, state: store.getFullSnapshot() });
      }

      return sendJson(req, res, actualPort, 404, { ok: false, error: "Unknown API route" });
    } catch (e) {
      return sendJson(req, res, actualPort, 400, { ok: false, error: e?.message ?? String(e) });
    }
  }

  function tryListen() {
    return new Promise((resolveStart) => {
      if (closed) return resolveStart(false);
      const srv = createServer(handleRequest);
      srv.once("error", (err) => {
        if (err && err.code === "EADDRINUSE") {
          serving = false;
          try { srv.close(); } catch {}
          if (!retryTimer && !closed && port > 0) {
            retryTimer = setInterval(() => {
              if (!serving && !closed) tryListen();
            }, 15000);
            if (typeof retryTimer.unref === "function") retryTimer.unref();
          }
          resolveStart(false);
          return;
        }
        resolveStart(false);
      });
      srv.listen(port, "127.0.0.1", () => {
        httpServer = srv;
        serving = true;
        const addr = srv.address();
        actualPort = typeof addr === "object" && addr ? addr.port : port;
        if (retryTimer) {
          clearInterval(retryTimer);
          retryTimer = null;
        }
        resolveStart(true);
      });
    });
  }

  return {
    get port() {
      return actualPort;
    },
    isClosed() {
      return closed;
    },
    isServing() {
      return serving;
    },
    async start() {
      return tryListen();
    },
    async close() {
      closed = true;
      serving = false;
      if (retryTimer) {
        clearInterval(retryTimer);
        retryTimer = null;
      }
      if (httpServer) {
        await new Promise((r) => httpServer.close(() => r()));
        httpServer = null;
      }
    },
  };
}
