import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const boot = readFileSync(new URL("../page/boot.js", import.meta.url), "utf8");

// Magpie's guide frame can navigate, but its CSP blocks all network requests.
async function openGuide(magpie) {
  let destination;
  await runInNewContext(boot, {
    window: { magpie },
    location: { href: "https://magpie.test/page/", replace(url) { destination = url; } },
    document: { getElementById: () => null },
    URL, URLSearchParams,
    setTimeout: setImmediate,
  });
  assert.ok(destination, "The guide must reach the game with network access disabled");
  return new URL(destination);
}

test("Magpie guide forwards the service path, query and display settings without network access", async () => {
  const target = await openGuide({
    service: "https://magpie.test/services/game/?view=main",
    ready: Promise.resolve({ dark: true, lang: "zh" }),
    options: { get: async () => ({ port: 3591 }) },
  });
  assert.equal(target.pathname, "/services/game/");
  assert.equal(target.searchParams.get("view"), "main");
  assert.equal(target.searchParams.get("theme"), "dark");
  assert.equal(target.searchParams.get("lang"), "zh");
  assert.ok(target.searchParams.get("v"));
});

test("Magpie guide opens the configured or default desktop port without a service URL", async () => {
  const configured = await openGuide({ options: { get: async () => ({ port: 3591 }) } });
  assert.equal(configured.origin, "http://127.0.0.1:3591");
  const fallback = await openGuide();
  assert.equal(fallback.origin, "http://127.0.0.1:3580");
});
