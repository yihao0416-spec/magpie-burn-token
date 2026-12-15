// Dual-runtime zero-dependency SQLite adapter.
// Uses `bun:sqlite` inside Magpie's Bun host and `node:sqlite` (Node 22+) in local Node tests/CLI.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const isBun = typeof globalThis.Bun !== "undefined";
let cachedImpl = null;

async function loadImpl() {
  if (cachedImpl) return cachedImpl;
  if (isBun) {
    const mod = await import("bun:sqlite");
    cachedImpl = { kind: "bun", Database: mod.Database };
  } else {
    const mod = await import("node:sqlite");
    cachedImpl = { kind: "node", DatabaseSync: mod.DatabaseSync };
  }
  return cachedImpl;
}

export async function openDatabase(dbPath, { readonly = false } = {}) {
  const impl = await loadImpl();
  if (!readonly && dbPath !== ":memory:") {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  let raw;
  if (impl.kind === "bun") {
    raw = readonly ? new impl.Database(dbPath, { readonly: true }) : new impl.Database(dbPath);
  } else {
    raw = readonly ? new impl.DatabaseSync(dbPath, { readOnly: true }) : new impl.DatabaseSync(dbPath);
  }

  if (!readonly) {
    raw.exec("PRAGMA journal_mode = WAL;");
    raw.exec("PRAGMA busy_timeout = 5000;");
    raw.exec("PRAGMA synchronous = NORMAL;");
  }

  return {
    raw,
    exec(sql) {
      raw.exec(sql);
    },
    get(sql, ...params) {
      return raw.prepare(sql).get(...params) ?? null;
    },
    all(sql, ...params) {
      return raw.prepare(sql).all(...params);
    },
    run(sql, ...params) {
      return raw.prepare(sql).run(...params);
    },
    transaction(fn) {
      raw.exec("BEGIN IMMEDIATE;");
      try {
        const res = fn();
        raw.exec("COMMIT;");
        return res;
      } catch (err) {
        try {
          raw.exec("ROLLBACK;");
        } catch {}
        throw err;
      }
    },
    close() {
      raw.close();
    },
  };
}
