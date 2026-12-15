// Read payout history only while the ledger is open. Battle snapshots keep it current.
function createUsageLedger(api, openModal) {
  const $ = id => document.getElementById(id);
  const integer = new Intl.NumberFormat("zh-CN");
  const fmt = n => integer.format(n);
  const periods = { today: "今日", yesterday: "昨日", "7d": "近 7 天", "30d": "近 30 天" };
  const receiptTime = new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  });
  let period = "today";
  let metric = "tokens";
  let mode = "agents";
  let page = 1;
  let selectedBucket = null;
  let report;
  let revision;
  let requestId = 0;

  function select(group, key, value) {
    for (const button of $(group).querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset[key] === value));
    }
  }

  function drawSummary() {
    const { total, from, to } = report;
    $("usage-dates").textContent = from === to ? from : from + " 至 " + to;
    $("usage-spent-label").textContent = periods[period] + "消耗 Token";
    $("usage-earned-label").textContent = periods[period] + "获得火种";
    $("usage-tokens").textContent = fmt(total.tokens);
    $("usage-spark").textContent = "+" + fmt(total.spark);
    $("usage-requests").textContent = fmt(total.requests) + " 笔请求";
    $("usage-effective").textContent = "有效 Token " + fmt(total.effective);
    $("usage-rate").textContent = total.tokens
      ? "每万 Token 实得 " + (total.spark * 10000 / total.tokens).toFixed(2) + " 火种"
      : "";
    $("usage-coins").classList.toggle("hidden", !total.coins);
    $("usage-coins").textContent = "旧版另获铜钱 +" + fmt(total.coins);
  }

  function drawChart() {
    const { buckets, hourly, total } = report;
    const chart = $("usage-chart");
    chart.replaceChildren();
    chart.dataset.metric = metric;
    $("usage-chart-title").textContent = hourly ? "分时趋势" : "每日趋势";
    if (!total.requests) {
      $("usage-cursor").textContent = "这段时间暂无入账记录";
      return;
    }
    const max = Math.max(...buckets.map(b => b[metric]));
    const active = selectedBucket ?? buckets.findIndex(b => b[metric] === max);
    const interval = hourly ? 4 : buckets.length === 7 ? 1 : 5;
    for (const [i, b] of buckets.entries()) {
      const button = document.createElement("button");
      const date = hourly ? b.key + ":00" : b.key.slice(5).replace("-", "/");
      const description = date + "　" + fmt(b.tokens) + " Token　+" + fmt(b.spark) + " 火种";
      button.setAttribute("aria-label", description);
      button.style.setProperty("--value", max ? b[metric] / max * 100 + "%" : "0%");
      if (b[metric] > 0) button.className = "has-value";
      const tick = document.createElement("span");
      if (i % interval === 0 || (hourly && i === 23)) tick.textContent = hourly ? b.key : date;
      button.append(tick);
      const highlight = () => {
        chart.querySelector(".current")?.classList.remove("current");
        button.classList.add("current");
        $("usage-cursor").textContent = description;
      };
      button.onpointerenter = button.onfocus = button.onclick = () => {
        selectedBucket = i;
        highlight();
      };
      chart.append(button);
      if (i === active) highlight();
    }
  }

  function drawRows() {
    const byRequest = mode === "receipts";
    const withCoins = report.total.coins > 0;
    const container = $("usage-rows");
    container.replaceChildren();
    $("usage-pages").classList.toggle("hidden", !byRequest || report.pages <= 1);
    $("usage-page").textContent = report.page + " / " + report.pages;
    $("usage-prev").disabled = report.page <= 1;
    $("usage-next").disabled = report.page >= report.pages;
    if (!report.total.requests) {
      container.textContent = "这里会显示已同步的 AI 请求和实际入账。";
      return;
    }
    const table = document.createElement("table");
    if (withCoins) table.className = "with-coins";
    const titles = { agents: "应用", models: "模型", receipts: "时间 / 应用 / 模型" };
    const headings = [titles[mode], byRequest ? "有效 Token" : "请求数", "消耗 Token", "获得火种"];
    if (withCoins) headings.push("旧版铜钱");
    const header = table.createTHead().insertRow();
    for (const text of headings) {
      const cell = document.createElement("th");
      cell.textContent = text;
      header.append(cell);
    }
    const body = table.createTBody();
    for (const entry of report[mode]) {
      const row = body.insertRow();
      const source = row.insertCell();
      if (byRequest) {
        source.textContent = receiptTime.format(entry.t_ms);
        const name = document.createElement("small");
        name.textContent = [entry.agent, entry.model].join(" · ");
        source.append(name);
      } else {
        source.textContent = entry.name;
        const bar = document.createElement("div");
        bar.className = "usage-share";
        const share = entry.tokens / report.total.tokens * 100;
        bar.title = "消耗占比 " + share.toFixed(1) + "%";
        bar.style.width = share + "%";
        source.append(bar);
      }
      row.insertCell().textContent = fmt(byRequest ? entry.effective : entry.requests);
      row.insertCell().textContent = fmt(entry.tokens);
      row.insertCell().textContent = "+" + fmt(entry.spark);
      if (withCoins) row.insertCell().textContent = entry.coins ? "+" + fmt(entry.coins) : "—";
      for (let i = 1; i < row.cells.length; i++) row.cells[i].dataset.title = headings[i];
    }
    container.append(table);
  }

  async function load() {
    const id = ++requestId;
    const message = $("usage-message");
    if (report?.period !== period) {
      $("usage-content").classList.add("hidden");
      message.textContent = "正在读取入账记录…";
      message.classList.remove("hidden");
    }
    try {
      const result = await api("/api/usage?period=" + period + "&page=" + page);
      if (id !== requestId) return;
      report = result;
      page = result.page;
      drawSummary();
      drawChart();
      drawRows();
      message.classList.add("hidden");
      $("usage-content").classList.remove("hidden");
    } catch {
      if (id !== requestId) return;
      message.textContent = "账本加载失败。";
      const retry = document.createElement("button");
      retry.className = "btn btn-sm";
      retry.textContent = "重新加载";
      retry.onclick = load;
      message.append(retry);
      message.classList.remove("hidden");
      revision = null;
    }
  }

  function showBook(visible) {
    $("view-usage").setAttribute("aria-pressed", String(visible));
    $("view-weekly").setAttribute("aria-pressed", String(!visible));
    $("usage-period").classList.toggle("hidden", !visible);
    $("usage-book").classList.toggle("hidden", !visible);
    $("weekly-view").classList.toggle("hidden", visible);
    if (visible) load();
  }
  $("view-usage").onclick = () => showBook(true);
  $("view-weekly").onclick = () => showBook(false);
  $("usage-period").onclick = e => {
    if (!e.target.dataset.period) return;
    period = e.target.dataset.period;
    page = 1;
    selectedBucket = null;
    select("usage-period", "period", period);
    load();
  };
  $("usage-metric").onclick = e => {
    if (!e.target.dataset.metric) return;
    metric = e.target.dataset.metric;
    selectedBucket = null;
    select("usage-metric", "metric", metric);
    drawChart();
  };
  $("usage-mode").onclick = e => {
    if (!e.target.dataset.mode) return;
    mode = e.target.dataset.mode;
    select("usage-mode", "mode", mode);
    drawRows();
  };
  $("usage-prev").onclick = () => { page = report.page - 1; load(); };
  $("usage-next").onclick = () => { page = report.page + 1; load(); };
  $("usage-rules").onclick = () => openModal("Token 如何换成火种", `
    <div class="usage-rules">
      <p><b>消耗 Token</b> 按请求发生的本地日期汇总，包含输入、输出和推理。启用缓存统计后也会计入缓存读写。</p>
      <p><b>有效 Token</b> 按输入和输出 ×1、推理 ×1.5、已计入的缓存读写 ×0.1 计算。</p>
      <p><b>当前换算规则</b> 每天按有效 Token 分段折算，前 3 万 ×1.5，3 万至 20 万部分 ×1，20 万至 80 万部分 ×0.6，超过 80 万部分 ×0.35。</p>
      <p>再乘以连燃和活动加成，每 1,000 当量获得 1.5 火种。小数部分会累积到之后的请求。</p>
      <p><b>实际入账</b> 按每笔记录汇总。旧版发放的铜钱单列，战斗、活动领奖和消费均不计入这里的收益。</p>
    </div>`);

  return {
    open() {
      $("tab-events").scrollTop = 0;
      showBook(true);
    },
    update(state) {
      $("usage-balance").textContent = "当前余额 " + fmt(state.player.spark) + " 火种";
      const key = state.daily.date_key + "/" + state.player.totalRequests;
      if (revision !== key && $("tab-events").classList.contains("active") && !$("usage-book").classList.contains("hidden")) load();
      revision = key;
    },
  };
}
