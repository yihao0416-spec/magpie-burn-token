(async () => {
  await magpie.ready;

  const DEFAULTS = {
    enabled: true,
    notifications: true,
    includeCacheTokens: false,
    backfill: false,
    pollSeconds: 20,
    port: 3580,
  };
  const $ = (id) => document.getElementById(id);
  const els = {
    enabled: $("enabled"),
    notifications: $("notifications"),
    includeCacheTokens: $("includeCacheTokens"),
    backfill: $("backfill"),
    pollSeconds: $("pollSeconds"),
    port: $("port"),
  };
  const result = $("result");
  const saveBtn = $("save");

  let opts = { ...DEFAULTS };
  try {
    const saved = await magpie.options.get();
    opts = { ...DEFAULTS, ...(typeof saved === "object" && saved ? saved : {}) };
  } catch {}

  const paint = () => {
    els.enabled.checked = opts.enabled !== false;
    els.notifications.checked = opts.notifications !== false;
    els.includeCacheTokens.checked = opts.includeCacheTokens === true;
    els.backfill.checked = opts.backfill === true;
    els.pollSeconds.value = Number.isFinite(Number(opts.pollSeconds)) ? Number(opts.pollSeconds) : 20;
    els.port.value = Number.isFinite(Number(opts.port)) ? Number(opts.port) : 3580;
  };

  saveBtn.onclick = async () => {
    result.textContent = "";
    result.className = "";
    saveBtn.disabled = true;
    saveBtn.textContent = "保存中…";
    try {
      opts = await magpie.options.set({
        enabled: els.enabled.checked,
        notifications: els.notifications.checked,
        includeCacheTokens: els.includeCacheTokens.checked,
        backfill: els.backfill.checked,
        pollSeconds: Math.max(15, Math.min(3600, Number(els.pollSeconds.value) || 20)),
        port: Math.max(1024, Math.min(65535, Number(els.port.value) || 3580)),
      });
      result.textContent = "已保存。开关立即生效；补录/端口改动需重载插件。";
      result.className = "ok";
    } catch (e) {
      result.textContent = "保存失败：" + (e?.message ?? e);
      result.className = "bad";
    }
    saveBtn.disabled = false;
    saveBtn.textContent = "保存配置";
    paint();
  };

  paint();
})();
