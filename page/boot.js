// Magpie blocks fetch on the guide page (connect-src 'none'). Navigate first
// so the game can load /api/state from its own service.
const withTimeout = (promise, ms) =>
  Promise.race([
    Promise.resolve(promise).catch(() => null),
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ]);

(async () => {
  const theme = await withTimeout(window.magpie?.ready, 350);
  const options = await withTimeout(window.magpie?.options?.get?.(), 350);
  const port = Number(options?.port);
  const localPort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : 3580;
  let target = new URL(`http://127.0.0.1:${localPort}/`);
  try {
    const service = window.magpie?.service;
    if (typeof service === "string" && service.trim()) {
      const url = new URL(service, location.href);
      if (url.protocol === "http:" || url.protocol === "https:") target = url;
    }
  } catch {
    // A missing or invalid bridge URL falls back to the local service.
  }

  if (typeof theme?.dark === "boolean") target.searchParams.set("theme", theme.dark ? "dark" : "light");
  if (typeof theme?.lang === "string") target.searchParams.set("lang", theme.lang);
  target.searchParams.set("v", String(Date.now()));

  // A WebView can stay on the guide page if the service is still starting.
  setTimeout(() => {
    const said = document.getElementById("said");
    if (!said) return;
    said.textContent = "战局服务暂未响应，请稍后重试";
    const retry = document.getElementById("boot-retry");
    retry.hidden = false;
    retry.addEventListener("click", () => location.reload());
  }, 4500);

  location.replace(target.href);
})();
