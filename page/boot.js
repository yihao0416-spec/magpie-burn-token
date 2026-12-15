// CSP-safe Magpie guide page: waits until local HTTP service is ready before redirecting.
const withTimeout = (promise, ms) =>
  Promise.race([
    Promise.resolve(promise).catch(() => null),
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const DEFAULT_PORT = 3580;
  let port = DEFAULT_PORT;

  const theme = await withTimeout(window.magpie?.ready, 350);
  const options = await withTimeout(window.magpie?.options?.get?.(), 350);
  if (options && Number.isFinite(Number(options.port)) && Number(options.port) > 0) {
    port = Number(options.port);
  }

  let service = "";
  try {
    const s = window.magpie?.service;
    if (typeof s === "string" && /^https?:\/\//.test(s)) service = s;
  } catch {}

  const q = new URLSearchParams();
  if (theme && typeof theme.dark === "boolean") q.set("theme", theme.dark ? "dark" : "light");
  if (theme && typeof theme.lang === "string") q.set("lang", theme.lang);
  q.set("v", String(Date.now()));

  const baseUrl = service || `http://127.0.0.1:${port}/`;
  const targetOrigin = new URL(baseUrl).origin;
  const sep = baseUrl.includes("?") ? "&" : "?";
  const targetUrl = baseUrl + sep + q.toString();

  const said = document.getElementById("said");
  let ready = false;
  for (let i = 0; i < 30; i++) {
    try {
      const r = await withTimeout(fetch(`${targetOrigin}/api/state`, { cache: "no-store" }), 600);
      if (r && r.ok) {
        ready = true;
        break;
      }
    } catch {}
    if (said && i >= 1) {
      said.textContent = `正在启动本地战局服务（127.0.0.1:${port}）…`;
    }
    await sleep(350);
  }

  if (ready) {
    location.replace(targetUrl);
    return;
  }

  if (said) {
    said.textContent = `战局服务暂未响应（127.0.0.1:${port}），请确认插件已启用`;
    if (!document.getElementById("boot-retry")) {
      const btn = document.createElement("button");
      btn.id = "boot-retry";
      btn.type = "button";
      btn.textContent = "重试连接";
      btn.style.cssText = "margin-left:10px;padding:2px 12px;font:inherit;cursor:pointer;";
      btn.addEventListener("click", () => location.reload());
      said.parentNode.appendChild(btn);
    }
  }
})();
