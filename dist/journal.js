import { same, startSync } from "./sync.js";
import { syncSelects } from "./select-ui.js";
import { evaluateAccount, ruleTemplates } from "./prop-rules.js";
import { openRuleLibrary } from "./rule-library.js";
import { renderHelp, bindHelp } from "./help.js";
import {
  normalizeRuleFields,
  prepareRulesForm,
  snapshotFields,
  updateRulesForm,
  validatedSnapshot,
} from "./prop-input.js";

const $ = (id) => document.getElementById(id);
const titles = {
  overview: "交易总览",
  calendar: "盈亏日历",
  trades: "逐笔成交",
  accounts: "平台与账号",
  strategies: "策略表现",
  economy: "经济日历",
  help: "帮助中心",
};
const phases = { Challenge: "考核", Funded: "资金", Live: "实盘", Sim: "模拟" };
const directions = { long: "做多", short: "做空" };
const modes = { eod: "EOD 跟踪", static: "固定底线", intraday: "盘中跟踪" };
const csvFields = [
  "id",
  "group",
  "date",
  "platform",
  "account",
  "stage",
  "instrument",
  "signal",
  "side",
  "quantity",
  "gross",
  "net",
  "entry",
  "exit",
  "note",
];
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const cents = (n) => Math.round(n * 100);
const usd = (n) => money.format(n / 100);
const sign = (n) => (n > 0 ? "positive" : n < 0 ? "negative" : "");
const signed = (n) => `${n > 0 ? "+" : ""}${usd(n)}`;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ],
  );
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const packKey = (...parts) => JSON.stringify(parts);
const accountKey = (r) => packKey(r.platform, r.account, r.stage);
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const shift = (iso, by) => {
  const day = new Date(`${iso}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + by);
  return day.toISOString().slice(0, 10);
};
const modeLabel = (rows) =>
  rows.length && rows.every((r) => r.net !== null) ? "净盈亏" : "毛盈亏";
const pnl = (r, metric) => cents(metric === "净盈亏" ? r.net : r.gross);
const sum = (rows, metric) =>
  rows.reduce((value, r) => value + pnl(r, metric), 0);
const buttons = (id, label, name) =>
  `<button id="${id}" type="button" class="icon-button" aria-label="${label}">${icon(name)}</button>`;
const resultEmpty = (message) => `<p class="empty">${message}</p>`;

const demoMode = new URLSearchParams(location.search).has("demo");
const STORAGE = demoMode ? "sj-journal.demo.v1" : "sj-journal.v1";
const demoSeed = () => {
  const values = [
    105, -51, 295, 184, -126, 122, 74, 315, -92, 211, 128, -220, 78, 105, 365,
    -90, 161, 278, -153, 207, 266,
  ];
  const days = [
    2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27,
    30,
  ];
  const trades = days.flatMap((d, i) => {
    const sequence = i % 4 === 1 ? 2 : 1;
    return Array.from({ length: sequence }, (_, j) => {
      const platform = i % 3 === 0 ? "Apex" : "FundedNext",
        account = i % 3 === 0 ? "评估 A" : "Flex " + (j === 0 ? "A" : "B");
      const net = values[i] + (j ? -12 : 0);
      return {
        id: `sample-${i}-${j}`,
        group: `sample-${i}`,
        date: `2026-11-${String(d).padStart(2, "0")}`,
        platform,
        account,
        stage: i % 3 === 0 ? "Challenge" : "Funded",
        instrument: i % 4 === 0 ? "MES" : "MNQ",
        signal: ["开盘区间突破", "趋势回踩", "区间反转"][i % 3],
        side: i % 2 ? "short" : "long",
        quantity: 1 + (i % 4),
        gross: net + 4,
        net,
        entry: null,
        exit: null,
        note: "",
      };
    });
  });
  const accounts = [
    {
      platform: "Apex",
      account: "评估 A",
      program: "示例 50K",
      stage: "Challenge",
      mode: "intraday",
      size: 50000,
      drawdown: 2000,
      dll: 900,
      target: 3000,
      equity: 50785,
      floor: 49000,
      dayStart: 50519,
      snapshot: { source: "demo", balance: 50785 },
      note: "",
    },
    {
      platform: "FundedNext",
      account: "Flex A",
      program: "示例 50K",
      stage: "Funded",
      mode: "eod",
      size: 50000,
      drawdown: 1500,
      dll: null,
      target: null,
      equity: 51462,
      floor: 50000,
      dayStart: 51385,
      ruleId: "fn-flex-50000-funded-202612",
      snapshot: {
        source: "demo",
        balance: 51462,
        eodPeak: 51500,
        cycleProfit: 1462,
        eligibleDays: 4,
        payoutCount: 0,
      },
      note: "",
    },
  ];
  return { version: 1, trades, accounts, events: [] };
};
let data;
try {
  const stored = JSON.parse(localStorage.getItem(STORAGE));
  data =
    stored?.version === 1
      ? stored
      : demoMode
        ? demoSeed()
        : { version: 1, trades: [], accounts: [], events: [] };
} catch {
  data = { version: 1, trades: [], accounts: [], events: [] };
}
if (demoMode) {
  $("example-link").textContent = "示例 · 返回工作区";
  $("example-link").classList.add("sample");
  $("example-link").href = "./#overview";
}
let month = (
  data.trades
    .map((r) => r.date)
    .sort()
    .at(-1) ?? today()
).slice(0, 7);
let selectedDay =
  data.trades
    .map((r) => r.date)
    .sort()
    .at(-1) ?? null;
let timer;
let visibleTrades = [];
let previousRoute;
let chartRange = "all";
let chartMode = "pnl";
let snapshotHandle;
let lastSnapshotFile;
let snapshotBusy = false;
let snapshotSyncStatus = "账户快照保存在当前浏览器。";
const calendarSources = {
  bea: "BEA",
  fed: "Federal Reserve",
  census: "U.S. Census",
  fred: "FRED / St. Louis Fed",
};
const macro = new Map();
let economyMonth = today().slice(0, 7);
let economyDay = "";
let economyLevel = "";
let economySource = "";
let economyQuery = "";
function monthOffset(value, offset) {
  const date = new Date(`${value}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}
function localReleaseDate(date) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(new Date(`${date}T12:00:00Z`));
}
const officialEvents = (value) => macro.get(value)?.data?.events ?? [];
async function loadCalendar(value, force = false) {
  if (!/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(value)) return;
  let state = macro.get(value);
  if (!state) {
    state = {};
    macro.set(value, state);
    if (macro.size > 15) macro.delete(macro.keys().next().value);
    try {
      const saved = JSON.parse(
        localStorage.getItem("sj-journal.calendar." + value),
      );
      if (
        saved?.month === value &&
        Array.isArray(saved.events) &&
        Array.isArray(saved.sources)
      )
        state.data = saved;
    } catch {
      // The calendar works without local storage.
    }
  }
  if (
    state.loading ||
    (!force && Date.now() - (state.checked ?? 0) < 300_000)
  ) {
    if (state.data) refreshCalendarViews(value);
    return;
  }
  state.loading = true;
  if (state.data || force) refreshCalendarViews(value);
  try {
    const response = await fetch(`/api/calendar?month=${value}`, {
      cache: force ? "reload" : "default",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Calendar currently unavailable");
    const payload = await response.json();
    if (
      payload.month !== value ||
      !Array.isArray(payload.events) ||
      !Array.isArray(payload.sources)
    )
      throw new Error("Invalid calendar response");
    state.data = payload;
    state.offline = false;
    try {
      localStorage.setItem(
        "sj-journal.calendar." + value,
        JSON.stringify(payload),
      );
    } catch {
      // Keep the fetched calendar available for this tab.
    }
  } catch {
    state.offline = true;
  } finally {
    state.checked = Date.now();
    state.loading = false;
    refreshCalendarViews(value);
  }
}
function showEconomyDate(date) {
  economyMonth = date.slice(0, 7);
  economyDay = date;
  economyQuery = economySource = economyLevel = "";
  if ($("trade-dialog").open) $("trade-dialog").close();
  if (location.hash === "#economy") render();
  else location.hash = "economy";
}
const themeKey = "sj-journal.theme";
function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const button = $("theme-toggle");
  const label = dark ? "切换浅色模式" : "切换深色模式";
  button.setAttribute("aria-label", label);
  button.title = label;
  button
    .querySelector("path")
    .setAttribute(
      "d",
      dark
        ? "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z"
        : "M20 15.5A9 9 0 0 1 8.5 4 9 9 0 1 0 20 15.5Z",
    );
}
let syncSoon = () => {};
const save = (next) => {
  localStorage.setItem(STORAGE, JSON.stringify(next));
  data = next;
  syncSoon();
};
function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("toast").hidden = true), 2800);
}

function select(id, choices, all) {
  const element = $(id),
    previous = element.value;
  element.replaceChildren(
    new Option(all, ""),
    ...choices.map(([key, value]) => new Option(value, key)),
  );
  if (choices.some(([key]) => key === previous)) element.value = previous;
}
function names(rows, field) {
  return [...new Set(rows.map((r) => r[field]))].sort().map((s) => [s, s]);
}
function filters() {
  const rows = [...data.trades, ...data.accounts];
  select("platform", names(rows, "platform"), "所有平台");
  const platformRows = rows.filter(
    (r) => !$("platform").value || r.platform === $("platform").value,
  );
  const accounts = new Map(
    platformRows.map((r) => [
      packKey(r.platform, r.account),
      `${r.account} · ${r.platform}`,
    ]),
  );
  select(
    "account",
    [...accounts.entries()].sort((a, b) => a[1].localeCompare(b[1])),
    "所有账号",
  );
  select(
    "stage",
    names(platformRows, "stage").map(([k]) => [k, phases[k] ?? k]),
    "所有阶段",
  );
  select("signal", names(data.trades, "signal"), "所有策略");
  $("account-picker-open").querySelector("span").textContent =
    $("account").selectedOptions[0].textContent;
}
function renderAccountOptions() {
  const select = $("account");
  const term = $("account-query").value.trim().toLocaleLowerCase();
  const matches = [];
  for (const option of select.options) {
    const [platform, account] = option.value
      ? JSON.parse(option.value)
      : ["", "所有账号"];
    const profiles = option.value
      ? data.accounts.filter(
          (r) => r.account === account && r.platform === platform,
        )
      : [];
    const properties = [
      ...new Set(
        profiles.flatMap((r) =>
          [
            r.program,
            phases[r.stage],
            r.size ? usd(cents(r.size)).replace(/\.00$/, "") : "",
          ].filter(Boolean),
        ),
      ),
    ];
    const detail = [platform, ...properties].filter(Boolean).join(" · ");
    if (term && !`${account} ${detail}`.toLocaleLowerCase().includes(term))
      continue;
    const current = option.value === select.value;
    matches.push(
      `<button type="button" class="picker-row" data-pick-account="${esc(option.value)}"${current ? ' aria-current="true"' : ""}><span class="picker-icon">${icon("building")}</span><span><strong>${esc(account)}</strong>${detail ? `<small>${esc(detail)}</small>` : ""}</span>${current ? '<span class="picker-check" aria-hidden="true">✓</span>' : ""}</button>`,
    );
  }
  $("account-options").innerHTML =
    matches.join("") || resultEmpty("没有匹配的账号");
  $("account-picker-count").textContent = `${matches.length} 个选项`;
}
function scoped(rows, rulesOnly = false) {
  const end = $("range").value === "custom" ? $("end-date").value : "";
  const start =
    $("range").value === "custom"
      ? $("start-date").value
      : /^\d+$/.test($("range").value)
        ? shift(today(), 1 - Number($("range").value))
        : "";
  const inverted = Boolean(start && end && start > end);
  $("date-error").textContent = inverted
    ? "开始日期需早于或等于结束日期。"
    : "";
  return rows.filter(
    (r) =>
      (!$("platform").value || r.platform === $("platform").value) &&
      (!$("account").value ||
        packKey(r.platform, r.account) === $("account").value) &&
      (!$("stage").value || r.stage === $("stage").value) &&
      (rulesOnly ||
        (!inverted &&
          (!$("signal").value || r.signal === $("signal").value) &&
          (!start || r.date >= start) &&
          (!end || r.date <= end))),
  );
}
function stats(rows, metric) {
  const daily = new Map(),
    signals = new Map();
  for (const r of rows) {
    daily.set(r.date, (daily.get(r.date) ?? 0) + pnl(r, metric));
    const key = r.group ? packKey(r.platform, r.group, r.date) : r.id;
    signals.set(key, (signals.get(key) ?? 0) + pnl(r, metric));
  }
  const values = [...signals.values()];
  const winners = values.filter((n) => n > 0),
    losers = values.filter((n) => n < 0);
  const gains = winners.reduce((a, b) => a + b, 0),
    losses = -losers.reduce((a, b) => a + b, 0);
  return {
    count: values.length,
    wins: winners.length,
    losses: losers.length,
    gains,
    absLoss: losses,
    averageWin: winners.length ? gains / winners.length : null,
    averageLoss: losers.length ? losses / losers.length : null,
    rate: values.length ? winners.length / values.length : null,
    factor: losses > 0 ? gains / losses : null,
    payoff:
      winners.length && losers.length
        ? gains / winners.length / (losses / losers.length)
        : null,
    total: sum(rows, metric),
    daily,
  };
}
const pct = (number) =>
  number === null ? "—" : `${(number * 100).toFixed(1)}%`;
const ratio = (number) => (number === null ? "—" : number.toFixed(2));

function metricCard(key, label, value, detail, visual = "", trend = "") {
  return `<button type="button" class="metric" data-metric="${key}" aria-haspopup="dialog"><span class="metric-main"><span class="metric-label">${label}</span><strong class="value number ${trend}">${value}</strong><span class="hint">${detail}</span></span>${visual}</button>`;
}
function metricStrip(rows, metric) {
  const s = stats(rows, metric);
  const winningDays = [...s.daily.values()].filter((v) => v > 0).length;
  const dayRate = s.daily.size ? winningDays / s.daily.size : null;
  const ring = (n) =>
    n === null
      ? ""
      : `<div class="metric-ring" style="--portion:${Math.round(n * 100)}%" aria-hidden="true"></div>`;
  const mix = (a, b) =>
    a === null || b === null
      ? ""
      : `<div class="metric-mix" style="--portion:${Math.round((a / (a + b)) * 100)}%" aria-hidden="true"></div>`;
  return `<div class="metrics">${metricCard(
    "total",
    metric,
    rows.length ? signed(s.total) : "—",
    rows.length
      ? `${rows.length} 笔账户成交${metric === "毛盈亏" ? " · 含费用待核实记录" : ""}`
      : "暂无已平仓交易",
    `<span class="metric-icon">${icon("up")}</span>`,
    sign(s.total),
  )}
    ${metricCard("win", "信号胜率", pct(s.rate), `${s.wins} 胜 · ${s.losses} 负 · ${s.count} 个信号`, ring(s.rate))}
    ${metricCard("factor", "盈利因子", ratio(s.factor), s.losses ? "盈利总额 ÷ 亏损总额" : "需要亏损样本", s.absLoss ? mix(s.gains, s.absLoss) : "")}
    ${metricCard("days", "盈利日占比", pct(dayRate), `${winningDays} / ${s.daily.size} 个活跃日`, ring(dayRate))}
    ${metricCard("payoff", "平均盈亏比", ratio(s.payoff), s.payoff === null ? "需要盈利和亏损样本" : `${usd(s.averageWin)} / ${usd(s.averageLoss)}`, mix(s.averageWin, s.averageLoss))}</div>`;
}
function calendar(rows, metric) {
  const grouped = new Map();
  for (const r of rows)
    grouped.set(r.date, [...(grouped.get(r.date) ?? []), r]);
  const [year, mon] = month.split("-").map(Number);
  const current = today();
  const first = new Date(Date.UTC(year, mon - 1, 1)).getUTCDay();
  const max = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const left = (first + 6) % 7;
  const weekCount = Math.ceil((left + max) / 7);
  const compact = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
  });
  const valueText = (n) => `${n > 0 ? "+" : ""}${compact.format(n / 100)}`;
  const maxDaily = Math.max(
    1,
    ...[...grouped]
      .filter(([d]) => d.startsWith(month))
      .map(([, list]) => Math.abs(sum(list, metric))),
  );
  const cell = (i) => {
    const d = i - left + 1;
    if (d < 1 || d > max)
      return '<span class="day blank" aria-hidden="true"></span>';
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const done = grouped.get(date) ?? [];
    const n = sum(done, metric);
    const cls = done.length ? sign(n) || "neutral" : "";
    const text = done.length
      ? `<span class="day-values"><em class="day-money">${signed(n)}</em><em class="day-money-short" aria-hidden="true">${valueText(n)}</em><small>${done.length} 笔</small></span><span class="day-bar" style="--daily:${Math.round((Math.abs(n) / maxDaily) * 100)}%" aria-hidden="true"></span>`
      : "";
    const label = `${date}${done.length ? ` ${metric} ${signed(n)} ${done.length} 笔` : " 无交易"}`;
    return `<button class="day ${cls}${i % 7 >= 5 ? " weekend" : ""}" data-day="${date}" data-day-label="${label}" aria-label="${label}" aria-pressed="${selectedDay === date}"${current === date ? ' aria-current="date"' : ""}><span class="day-heading"><span>${d}</span><span class="day-news" hidden></span></span>${text}</button>`;
  };
  const cells = Array.from({ length: weekCount }, (_, week) => {
    const offset = week * 7;
    const start = Math.max(1, offset - left + 1);
    const end = Math.min(max, offset - left + 7);
    const trades = rows.filter(
      (r) =>
        r.date.startsWith(month) &&
        Number(r.date.slice(-2)) >= start &&
        Number(r.date.slice(-2)) <= end,
    );
    const amount = sum(trades, metric);
    return `${Array.from({ length: 7 }, (_, day) => cell(offset + day)).join("")}<div class="week-total"><small>第 ${week + 1} 周</small><strong class="number ${sign(amount)}">${trades.length ? valueText(amount) : "—"}</strong></div>`;
  }).join("");
  const monthRows = rows.filter((r) => r.date.startsWith(month));
  const monthly = monthRows.length
    ? `<span class="month-total ${sign(sum(monthRows, metric))}">${signed(sum(monthRows, metric))}</span>`
    : "";
  return `<section class="panel calendar"><div class="panel-head"><h2>盈亏日历 ${monthly}</h2><div class="month-nav">${buttons("prev-month", "上个月", "left")}<strong>${year} 年 ${mon} 月</strong>${buttons("next-month", "下个月", "right")}</div></div>
    <div class="calendar-labels">${"一二三四五六日"
      .split("")
      .map((d) => `<span>周${d}</span>`)
      .join(
        "",
      )}<span class="week-total">周盈亏</span></div><div class="calendar-grid">${cells}</div>
    <div class="calendar-key"><span><i class="green"></i>盈利</span><span><i class="red"></i>亏损</span><span><i class="macro-dot"></i>重要发布</span></div></section>`;
}
function dayPanel(rows, metric) {
  const same = selectedDay ? rows.filter((r) => r.date === selectedDay) : [];
  return `<section class="panel day-review" tabindex="-1"><div class="panel-head"><div><h2>当日复盘</h2><p>${selectedDay ?? "点选日期"}</p></div><button class="text-button" data-add type="button">＋ 记一笔</button></div>
    <strong class="day-total number ${sign(sum(same, metric))}">${same.length ? signed(sum(same, metric)) : "—"}</strong>${same.length ? `<div class="day-trades">${same.map((r) => `<button type="button" class="day-trade" data-trade="${esc(r.id)}"><div><strong>${esc(r.signal)}</strong><small>${esc(r.account)} · ${r.quantity} 手</small></div><strong class="number ${sign(pnl(r, metric))}">${signed(pnl(r, metric))}</strong></button>`).join("")}</div>` : resultEmpty("这一天暂无已平仓交易")}<div id="day-macro"></div></section>`;
}
function tradesTable(rows, metric, limit = Infinity) {
  if (!rows.length) return resultEmpty("暂无符合筛选条件的成交");
  return `<div class="table-wrap" tabindex="0" aria-label="逐笔成交表"><table class="trades-table trade-table"><thead><tr><th>交易日</th><th>平台 / 账号</th><th>策略</th><th>品种 · 方向</th><th class="number-right">手数</th><th class="number-right">${metric}</th></tr></thead><tbody>${[
    ...rows,
  ]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit)
    .map(
      (r) =>
        `<tr><td>${r.date}</td><td>${esc(r.account)}<span class="subtext">${esc(r.platform)} · ${esc(phases[r.stage])}</span></td><td><button type="button" class="table-link" data-trade="${esc(r.id)}">${esc(r.signal)}</button></td><td>${esc(r.instrument)} &nbsp;<span class="tag ${r.side}">${directions[r.side]}</span></td><td class="number-right">${r.quantity}</td><td class="number number-right ${sign(pnl(r, metric))}">${signed(pnl(r, metric))}</td></tr>`,
    )
    .join("")}</tbody></table></div>`;
}
function curveSeries(entries, mode) {
  let running = 0;
  let peak = 0;
  return entries.map(([date, delta]) => {
    running += delta;
    peak = Math.max(peak, running);
    return [date, mode === "drawdown" ? running - peak : running];
  });
}
function chartRows(rows) {
  if (chartRange === "all" || !rows.length) return rows;
  const last = rows.reduce(
    (date, r) => (r.date > date ? r.date : date),
    rows[0].date,
  );
  const first = shift(last, 1 - Number(chartRange));
  return rows.filter((r) => r.date >= first);
}
function reviewChartDate(date) {
  selectedDay = date;
  month = date.slice(0, 7);
  const matches = visibleTrades.filter((r) => r.date === date);
  render();
  if (matches.length === 1) {
    $("curve")?.focus({ preventScroll: true });
    showTrade(matches[0].id);
  } else {
    document.querySelector(".day-review")?.focus();
  }
}
function drawChart(canvas, data, daily) {
  if (!canvas || !data.length) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (w < 80 || h < 80) return;
  const scale = Math.min(2, devicePixelRatio || 1);
  canvas.width = w * scale;
  canvas.height = h * scale;
  ctx.scale(scale, scale);
  const theme = getComputedStyle(document.documentElement);
  const colors = (name) => theme.getPropertyValue(name).trim();
  const line = colors("--line-chart");
  const series = daily
    ? data
    : [[shift(data[0][0], -1), 0], ...curveSeries(data, chartMode)];
  const [lowest, highest] = series.reduce(
    ([lo, hi], [, value]) => [Math.min(lo, value), Math.max(hi, value)],
    [0, 100],
  );
  const raw = (highest - lowest) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const tick =
    power * [1, 2, 2.5, 5, 10].find((factor) => factor * power >= raw);
  const low = daily
    ? Math.floor(lowest / tick) * tick
    : Math.min(0, lowest - (highest - lowest) * 0.04);
  const high = Math.ceil(highest / tick) * tick;
  const range = high - low,
    left = 62,
    right = w - 12,
    top = 15,
    bottom = h - 24;
  const firstDate = Date.parse(series[0][0]);
  const dateRange = Date.parse(series.at(-1)[0]) - firstDate;
  const yOf = (value) => bottom - ((bottom - top) * (value - low)) / range;
  const positions = series.map(([date, n], i) => [
    daily
      ? left + ((right - left) * (i + 0.5)) / series.length
      : left + ((right - left) * (Date.parse(date) - firstDate)) / dateRange,
    yOf(n),
    date,
    n,
  ]);
  ctx.font = '500 11px "Plex Mono", Consolas, monospace';
  ctx.fillStyle = colors("--muted");
  ctx.textAlign = "right";
  for (let value = Math.ceil(low / tick) * tick; value <= high; value += tick) {
    const y = bottom - ((value - low) * (bottom - top)) / range;
    ctx.strokeStyle = colors(value === 0 ? "--zero-chart" : "--edge");
    ctx.setLineDash(value === 0 ? [] : [3, 4]);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillText(
      usd(Math.round(value) || 0).replace(/\.00$/, ""),
      left - 6,
      y + 3,
    );
  }
  ctx.setLineDash([]);
  const zero = yOf(0);
  if (daily) {
    const barWidth = Math.min(
      25,
      Math.max(1, ((right - left) / positions.length) * 0.65),
    );
    for (const [x, y, , n] of positions) {
      ctx.fillStyle = colors(n < 0 ? "--loss-chart" : "--win-chart");
      ctx.beginPath();
      const barHeight = Math.max(1, Math.abs(y - zero));
      ctx.roundRect(
        x - barWidth / 2,
        Math.min(y, zero),
        barWidth,
        barHeight,
        Math.min(3, barWidth / 3, barHeight / 2),
      );
      ctx.fill();
    }
  } else {
    const gradient = ctx.createLinearGradient(0, top, 0, bottom);
    gradient.addColorStop(0, colors("--fill-chart"));
    gradient.addColorStop(1, colors("--halo"));
    const trace = () => {
      for (let i = 1; i < positions.length; i++) {
        const [x, y] = positions[i];
        ctx.lineTo(x, positions[i - 1][1]);
        ctx.lineTo(x, y);
      }
    };
    ctx.beginPath();
    ctx.moveTo(left, zero);
    trace();
    ctx.lineTo(right, zero);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(positions[0][0], positions[0][1]);
    trace();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = line;
    ctx.stroke();
    const [x, y] = positions.at(-1);
    ctx.beginPath();
    ctx.arc(x, y, 3.6, 0, 2 * Math.PI);
    ctx.fillStyle = line;
    ctx.fill();
  }
  ctx.fillStyle = colors("--muted");
  ctx.textAlign = "left";
  ctx.fillText(data[0][0].slice(5), left, bottom + 16);
  ctx.textAlign = "right";
  if (data.length > 1)
    ctx.fillText(data.at(-1)[0].slice(5), right, bottom + 16);
  const middle = positions[Math.floor(positions.length / 2)];
  if (positions.length > 5) {
    ctx.textAlign = "center";
    ctx.fillText(middle[2].slice(5), middle[0], bottom + 16);
  }
  const tip = canvas.parentElement.querySelector(".plot-tip");
  const cursor = canvas.parentElement.querySelector(".plot-cursor");
  const firstIndex = daily ? 0 : 1;
  const setTip = (index) => {
    const [x, y, date, value] = positions[index];
    tip.textContent = `${date} · ${signed(value)}`;
    tip.style.left = `${Math.min(w - 165, Math.max(4, x - 80))}px`;
    tip.style.top = `${Math.max(0, y - 35)}px`;
    tip.hidden = false;
    cursor.style.left = `${x}px`;
    cursor.style.setProperty("--plot-point", `${y}px`);
    cursor.hidden = false;
  };
  let keyIndex = positions.length - 1;
  const nearest = (e) => {
    const x = e.clientX - canvas.getBoundingClientRect().left;
    return positions.reduce(
      (best, point, i) =>
        i >= firstIndex &&
        Math.abs(point[0] - x) < Math.abs(positions[best][0] - x)
          ? i
          : best,
      firstIndex,
    );
  };
  canvas.onpointermove = (e) => {
    keyIndex = nearest(e);
    setTip(keyIndex);
  };
  canvas.onclick = (e) => reviewChartDate(positions[nearest(e)][2]);
  canvas.onpointerleave = canvas.onblur = () => {
    tip.hidden = true;
    cursor.hidden = true;
  };
  canvas.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      reviewChartDate(positions[keyIndex][2]);
      return;
    }
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    keyIndex = Math.min(
      positions.length - 1,
      Math.max(firstIndex, keyIndex + (e.key === "ArrowRight" ? 1 : -1)),
    );
    setTip(keyIndex);
  };
}
function draw(rows, metric) {
  const daily = [...stats(chartRows(rows), metric).daily.entries()].sort(
    ([a], [b]) => a.localeCompare(b),
  );
  drawChart($("curve"), daily, false);
  drawChart($("daily-pnl"), daily, true);
}
function chart(rows, metric, daily) {
  const title = daily
    ? `每日${metric}`
    : chartMode === "drawdown"
      ? "已实现回撤"
      : `累计${metric}`;
  const id = daily ? "daily-pnl" : "curve";
  const entries = [...stats(rows, metric).daily.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const amount = daily
    ? `${entries.length} 个交易日`
    : signed(curveSeries(entries, chartMode).at(-1)?.[1] ?? 0);
  return `<section class="chart-panel ${daily ? "daily-compact" : "main-chart"}"><div class="panel-head"><h2>${title}</h2><span class="chart-value">${rows.length ? amount : ""}</span></div>${rows.length ? `<div class="plot"><canvas id="${id}" role="button" tabindex="0" aria-label="${title} · ${esc(amount)} · 方向键查看日期，回车打开复盘"></canvas><div class="plot-cursor" aria-hidden="true" hidden></div><div class="plot-tip" role="status" hidden></div></div>` : resultEmpty("暂无已平仓交易")}</section>`;
}
function performance(rows, metric) {
  const rangeRows = chartRows(rows);
  const buttons = (attribute, choices, value) =>
    choices
      .map(
        ([key, label]) =>
          `<button type="button" data-chart-${attribute}="${key}" aria-pressed="${value === key}">${label}</button>`,
      )
      .join("");
  return `<div class="performance-layout"><section class="panel chart-layout"><div class="panel-head perf-heading"><h2>收益走势</h2><div class="chart-controls"><div class="segmented" role="group" aria-label="走势类型">${buttons(
    "mode",
    [
      ["pnl", "盈亏"],
      ["drawdown", "回撤"],
    ],
    chartMode,
  )}</div><div class="segmented" role="group" aria-label="图表时间范围">${buttons(
    "range",
    [
      ["7", "7D"],
      ["30", "30D"],
      ["all", "全部"],
    ],
    chartRange,
  )}</div></div></div>${chart(rangeRows, metric, false)}${chart(rangeRows, metric, true)}</section>${outcomes(rows, metric)}</div>`;
}
function outcomes(rows, metric) {
  const s = stats(rows, metric);
  const days = [...s.daily.values()];
  const accounts = scoped(data.accounts, true);
  const profile =
    $("account").value && accounts.length === 1 ? accounts[0] : null;
  const num = (label, value, color = "") =>
    `<div><span>${label}</span><strong class="number ${color}">${value}</strong></div>`;
  const range = days.reduce(
    ([best, worst], value) => [Math.max(best, value), Math.min(worst, value)],
    [-Infinity, Infinity],
  );
  const status = profile ? evaluateAccount(profile) : null;
  const count = new Set(
    [...rows, ...accounts].map((r) => packKey(r.platform, r.account)),
  ).size;
  return `<section class="panel metric-panel"><div class="panel-head"><h2>交易结果</h2><span class="chart-value">${count} 个账号</span></div><div class="outcome-summary"><div class="metric-ring" style="--portion:${Math.round((s.rate ?? 0) * 100)}%" aria-hidden="true"></div><div><small>独立信号胜率</small><strong class="number">${pct(s.rate)}</strong></div></div><div class="fact-list">${num("盈利信号", s.wins, "positive")}${num("亏损信号", s.losses, "negative")}${num("最好交易日", days.length ? signed(range[0]) : "—", sign(days.length ? range[0] : 0))}${num("最差交易日", days.length ? signed(range[1]) : "—", sign(days.length ? range[1] : 0))}</div><div class="account-snapshot"><div class="panel-head"><h3>账户规则</h3><a class="text-button" href="#accounts">详情 →</a></div>${profile ? `<p class="subtext">${esc(profile.platform)} · ${esc(profile.program || profile.account)} · ${phases[profile.stage]}</p><div class="fact-list">${num("回撤模式", modes[status.rules.mode] ?? "—")}${num("可用回撤", ruleMoney(status.risk.available))}${num("日亏剩余", ruleMoney(status.risk.dailyAvailable))}${status.kind === "payout" ? num("距最低出金 · 金额", ruleMoney(status.balanceGap)) : num("距过考盈利要求", ruleMoney(status.missing))}</div><p class="subtext">${snapshotCaption(profile)}</p>` : `<p class="subtext">${$("account").value ? "选择单一阶段并填写账户规则后可查看余额余量。" : "选择一个账号，查看考核、出金与回撤进度。"}</p>`}</div></section>`;
}

const ruleMoney = (value) => (value == null ? "—" : usd(cents(value)));
function snapshotCaption(account) {
  const snapshot = account.snapshot;
  if (!snapshot?.at)
    return snapshot?.source === "demo" ? "演示快照" : "快照时间未记录";
  const format = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "America/New_York",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return `${snapshot.source === "file" ? "文件快照" : "录入快照"} · ${format.format(new Date(snapshot.at))} ET`;
}
const ruleLine = (label, value) =>
  `<div><small>${label}</small><strong>${value}</strong></div>`;
function ruleDetails(account) {
  if (!account.mode)
    return resultEmpty("配置规则模板后可跟踪回撤、考核和出金。");
  const state = evaluateAccount(account);
  const { rules, risk } = state;
  const floorType =
    risk.official !== null
      ? "面板快照"
      : risk.computed !== null
        ? "按规则计算"
        : "待补快照";
  const riskLabel =
    risk.available !== null && risk.available <= 0 ? "已触及底线" : floorType;
  const riskBlock = `<div class="account-risk"><span class="subtext">距 Maximum Loss Limit</span><strong class="${risk.available !== null && risk.available <= 0 ? "negative" : ""}">${ruleMoney(risk.available)}</strong><span class="subtext">${riskLabel} · ${modes[rules.mode] ?? "—"}</span></div>
    <div class="detail-grid">${ruleLine("当前 MLL 底线", ruleMoney(risk.floor))}${ruleLine("底线锁定值", ruleMoney(rules.lockAt))}${ruleLine("当日亏损余量", ruleMoney(risk.dailyAvailable))}${ruleLine("最大回撤参数", ruleMoney(rules.drawdown))}</div>
    ${risk.mismatch ? `<p class="rule-warning">按峰值计算为 ${ruleMoney(risk.computed)}，当前显示已填的面板底线。</p>` : ""}
    ${risk.floor === null ? `<p class="subtext">${rules.requiresOfficialFloor ? "同步该账号的官方面板底线。" : "填官方面板底线，或填对应的最高结算余额／最高盘中权益。"}</p>` : ""}`;
  let stage = "";
  if (state.kind === "evaluation") {
    stage = `<div class="rule-stage"><h3>考核进度</h3><div class="detail-grid">${ruleLine("距盈利要求", ruleMoney(state.missing))}${ruleLine("当前盈利", ruleMoney(state.profit))}${ruleLine("基础目标", ruleMoney(state.target))}${ruleLine("一致性调整后", ruleMoney(state.required))}</div>${rules.consistency != null ? `<p class="subtext">最佳交易日不得超过总净利润的 ${rules.consistency}%。按已实现余额与已确认最佳日计算。</p>` : ""}</div>`;
  } else if (state.kind === "payout") {
    const payout = rules.payout;
    const label = state.limitReached
      ? "已达到计划出金次数"
      : state.payoutPossible
        ? "金额和天数达到门槛"
        : state.dataEnough
          ? "尚有条件未满足"
          : "待补出金周期数据";
    stage = `<div class="rule-stage"><h3>出金进度</h3><p class="subtext">${label}</p><div class="detail-grid">${ruleLine("距最低出金 · 金额", ruleMoney(state.balanceGap))}${ruleLine("尚需合格日", state.daysGap == null ? "—" : `${state.daysGap} 天`)}${ruleLine("最高可申请（估算）", ruleMoney(state.maxRequest))}${ruleLine("按当前分成到账", ruleMoney(state.maxNet))}${ruleLine("按上限申请后距底线", ruleMoney(state.afterReserve))}${ruleLine("本次适用单笔上限", ruleMoney(state.ceiling))}</div>
    <p class="subtext">${payout.days ? `需要 ${payout.days} 个${payout.daily ? `净利 ≥ ${ruleMoney(payout.daily)} 的` : ""}交易日。 ` : ""}${payout.consistency != null ? `${payout.bestDayEver ? "账户全程" : "本周期"}最佳日需${payout.strict ? "低于" : "不超过"}当期净利润的 ${payout.consistency}%。` : ""}</p>
    ${state.afterReserve != null && state.afterReserve <= 0 ? '<p class="rule-warning">估算按上限申请后，权益将触及或低于出金后的底线。</p>' : ""}
    ${rules.payoutNote ? `<p class="subtext">${esc(rules.payoutNote)}</p>` : ""}</div>`;
  }
  if (state.kind === "evaluation" && rules.minDays) {
    stage += `<p class="subtext">考核交易日要求 ${rules.minDays} 天 · ${state.daysGap == null ? "待确认天数" : `还差 ${state.daysGap} 天`}</p>`;
  }
  const sources =
    rules.sources
      ?.map(
        (url, index) =>
          `<a href="${esc(url)}" class="text-button" target="_blank" rel="noopener noreferrer">${index === 0 ? "官方计划" : `参考条款 ${index + 1}`} ↗</a>`,
      )
      .join("") ?? "";
  const customSource = rules.sourceUrl
    ? `<a href="${esc(rules.sourceUrl)}" class="text-button" target="_blank" rel="noopener noreferrer">自定义规则来源 ↗</a>`
    : "";
  return `${riskBlock}${stage}<p class="subtext rule-timing">${esc(rules.timing ?? "")}</p>${sources ? `<div class="rule-sources">${sources}<span class="subtext">${rules.reviewed} 核对</span></div>` : customSource}`;
}

function accountsPage(rows) {
  const all = new Map(
    scoped(data.accounts, true).map((r) => [accountKey(r), r]),
  );
  for (const r of rows) if (!all.has(accountKey(r))) all.set(accountKey(r), r);
  return `<section class="panel"><div class="panel-head account-head"><div><h2>账户规则</h2><p class="subtext" id="account-sync-status">${esc(snapshotSyncStatus)}</p><a class="text-button account-guide" href="#help/account-buttons">账号与快照教程 →</a></div><div class="account-actions"><button type="button" class="button secondary" data-open-rule-library>平台规则库</button><button type="button" class="button secondary" data-snap-upload>导入快照</button>${typeof window.showOpenFilePicker === "function" ? `<button type="button" class="button secondary" data-snap-watch>${snapshotHandle ? "停止跟随快照" : "跟随本机快照"}</button>` : ""}<button type="button" class="button secondary" data-snap-template>快照格式</button><button type="button" class="button primary" data-account-new>＋ 添加账号</button></div></div>
    ${
      all.size
        ? `<div class="accounts-grid">${[...all]
            .map(([k, r]) => {
              const entries = rows.filter((t) => accountKey(t) === k),
                metric = modeLabel(entries),
                value = sum(entries, metric);
              return `<article class="account-card"><span class="subtext">${esc(r.platform)} · ${phases[r.stage] ?? r.stage}${r.program ? ` · ${esc(r.program)}` : ""}</span><strong>${esc(r.account)}</strong><p class="subtext"><span class="${sign(value)}">${entries.length ? signed(value) : "—"}</span> · 账本${metric} · ${entries.length} 笔</p>${ruleDetails(r)}<div class="rule-foot"><span class="subtext">${snapshotCaption(r)}</span><button class="text-button" type="button" data-account="${esc(k)}">编辑规则 / 快照</button></div></article>`;
            })
            .join("")}</div>`
        : resultEmpty("添加你的第一个平台和账号，或导入一份交易账本。")
    }</section>`;
}
function strategiesPage(rows, metric) {
  const grouped = new Map();
  for (const r of rows)
    grouped.set(r.signal, [...(grouped.get(r.signal) ?? []), r]);
  return `<section class="panel"><div class="panel-head"><h2>按策略统计</h2></div>${
    grouped.size
      ? `<div class="table-wrap" tabindex="0"><table class="trades-table"><thead><tr><th>策略</th><th>独立信号</th><th>胜率</th><th>盈利因子</th><th class="number-right">${metric}</th></tr></thead><tbody>${[
          ...grouped,
        ]
          .sort((a, b) => sum(b[1], metric) - sum(a[1], metric))
          .map(([name, list]) => {
            const s = stats(list, metric);
            return `<tr><td><button class="table-link" data-signal="${esc(name)}">${esc(name)}</button></td><td>${s.count}</td><td>${pct(s.rate)}</td><td>${ratio(s.factor)}</td><td class="number-right ${sign(s.total)}">${signed(s.total)}</td></tr>`;
          })
          .join("")}</tbody></table></div>`
      : resultEmpty("记录或导入交易后查看策略表现")
  }</section>`;
}
const impact = { high: "高", medium: "中", low: "低" };
const option = (name, value, selected) =>
  `<option value="${esc(value)}"${value === selected ? " selected" : ""}>${esc(name)}</option>`;
function economyPage() {
  const [year, monthNumber] = economyMonth.split("-").map(Number);
  return `<div class="economy-layout"><section class="panel economy-ledger"><div class="panel-head economy-head"><div><h2>${year} 年 ${monthNumber} 月</h2><p id="macro-status" role="status" aria-live="polite"></p></div><div class="month-nav">${buttons("macro-prev", "上个月", "left")}<button type="button" class="button secondary" id="macro-today">本月</button>${buttons("macro-next", "下个月", "right")}<button type="button" class="button secondary" id="macro-refresh">刷新日程</button></div></div>
    <div class="economy-controls"><label>搜索事件<input type="search" id="macro-query" value="${esc(economyQuery)}" placeholder="CPI、非农、FOMC…"></label>
    <label class="impact-filter">重要度<select id="impact-filter">${option("全部重要度", "", economyLevel)}${Object.entries(
      impact,
    )
      .map(([k, v]) => option(v, k, economyLevel))
      .join("")}</select></label>
    <label>来源<select id="macro-source">${option("所有来源", "", economySource)}${Object.entries(
      { ...calendarSources, manual: "手动记录" },
    )
      .map(([k, v]) => option(v, k, economySource))
      .join("")}</select></label></div>
    ${economyDay ? `<div class="macro-day-scope">${localReleaseDate(economyDay)}<button type="button" id="macro-clear" class="text-button">查看整月</button></div>` : ""}
    <div id="event-list"></div></section>
    <aside class="economy-side"><section class="panel next-macro"><div class="panel-head"><h2>下一项重要发布</h2></div><div id="macro-next-release"></div></section>
    <section class="panel macro-manual"><div class="panel-head"><h2>添加个人事件</h2></div>
    <form id="event-form" class="event-form"><label>日期<input type="date" name="date" required value="${economyDay || today()}"></label><label>美东时间<input type="time" name="time" required></label><label>事件<input name="name" maxlength="120" placeholder="例如公司公布财报" required></label><label>重要度<select name="impact"><option value="high">高</option><option value="medium">中</option><option value="low">低</option></select></label><button class="button secondary" type="submit">添加事件</button></form></section></aside></div>`;
}
function eventLink(event) {
  const name = esc(event.label || event.name);
  return event.url?.startsWith("https://") &&
    Object.hasOwn(calendarSources, event.source)
    ? `<a class="macro-link" href="${esc(event.url)}" target="_blank" rel="noopener noreferrer">${name}${icon("arrow")}</a>`
    : name;
}
const impactTag = (entry) =>
  `<span class="impact impact-${esc(entry.impact)}"><i aria-hidden="true"></i>${impact[entry.impact] ?? "—"}</span>`;
function renderMacroList() {
  if (!$("event-list")) return;
  const current = today();
  const state = macro.get(economyMonth);
  const term = economyQuery.trim().toLowerCase();
  const events = [
    ...officialEvents(economyMonth),
    ...data.events.map((m) => ({ ...m, source: "manual" })),
  ]
    .filter(
      (entry) =>
        entry.date.startsWith(economyMonth) &&
        (!economyDay || entry.date === economyDay) &&
        (!economyLevel || entry.impact === economyLevel) &&
        (!economySource || entry.source === economySource) &&
        (!term ||
          [entry.label, entry.name, calendarSources[entry.source]]
            .join(" ")
            .toLowerCase()
            .includes(term)),
    )
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const groups = new Map();
  for (const entry of events) {
    if (!groups.has(entry.date)) groups.set(entry.date, []);
    groups.get(entry.date).push(entry);
  }
  $("event-list").innerHTML = groups.size
    ? [...groups]
        .map(
          ([date, entries]) =>
            `<section class="macro-group"><h3><time datetime="${esc(date)}">${localReleaseDate(date)}</time>${date === current ? "<span>今天</span>" : ""}</h3>${entries.map((event) => `<div class="macro-entry"><time class="number">${esc(event.time)}</time><div>${eventLink(event)}<small>${esc(calendarSources[event.source] || "手动记录")}${event.label && event.name ? ` · ${esc(event.name)}` : ""}</small></div>${impactTag(event)}</div>`).join("")}</section>`,
        )
        .join("")
    : resultEmpty(
        state?.loading || !state?.checked
          ? "正在读取发布日程…"
          : "该筛选范围暂无事件",
      );
  const dataStamp = state?.data?.fetchedAt
    ? new Intl.DateTimeFormat("zh-CN", {
        timeZone: "America/New_York",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(state.data.fetchedAt))
    : "";
  const missing = state?.data?.sources?.filter((source) => !source.ok) ?? [];
  const reading = state?.loading || !state?.checked;
  $("macro-status").textContent = [
    "美国 · 美东时间",
    reading
      ? "同步中"
      : state.offline
        ? dataStamp
          ? `离线缓存 ${dataStamp}`
          : "暂时无法连接数据源"
        : dataStamp
          ? `已同步 ${dataStamp}${missing.length ? ` · ${missing.length} 项来源未响应` : ""}`
          : "",
  ]
    .filter(Boolean)
    .join(" · ");
  $("macro-refresh").disabled = Boolean(state?.loading);
  const following = monthOffset(current.slice(0, 7), 1);
  const timeET = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
  const upcoming = [current.slice(0, 7), following]
    .flatMap(officialEvents)
    .find(
      (event) =>
        event.impact === "high" &&
        `${event.date}${event.time}` >= current + timeET,
    );
  $("macro-next-release").innerHTML = upcoming
    ? `<div class="next-macro-time"><strong class="number">${esc(upcoming.time)}</strong><span>ET</span></div><p>${localReleaseDate(upcoming.date)}</p><div>${eventLink(upcoming)}</div><small>${calendarSources[upcoming.source]}</small>`
    : resultEmpty("暂无已读取的后续高重要度事件");
}
function refreshCalendarViews(value) {
  if (value === economyMonth || $("event-list")) renderMacroList();
  const drawer = $("drawer-macro");
  if (drawer?.dataset.date.startsWith(value))
    renderDayReleases(drawer, drawer.dataset.date);
  if (value !== month) return;
  const events = officialEvents(value);
  const dates = new Map();
  for (const event of events) {
    if (event.impact !== "high") continue;
    dates.set(event.date, (dates.get(event.date) ?? 0) + 1);
  }
  document.querySelectorAll("[data-day]").forEach((cell) => {
    const count = dates.get(cell.dataset.day);
    const marker = cell.querySelector(".day-news");
    marker.hidden = !count;
    marker.textContent = count ?? "";
    cell.setAttribute(
      "aria-label",
      cell.dataset.dayLabel + (count ? ` · ${count} 项重要发布` : ""),
    );
  });
  renderDayReleases($("day-macro"), selectedDay);
}
function renderDayReleases(box, date) {
  if (!box || !date) return;
  const forDay = officialEvents(date.slice(0, 7)).filter(
    (event) => event.date === date,
  );
  box.innerHTML = forDay.length
    ? `<div class="panel-head"><h3>当日经济发布</h3><button type="button" class="text-button" data-econ-day="${esc(date)}">查看日程 →</button></div>${forDay
        .slice(0, 4)
        .map(
          (event) =>
            `<div class="day-release"><time class="number">${esc(event.time)}</time>${eventLink(event)}</div>`,
        )
        .join("")}`
    : "";
}

function render() {
  const raw = location.hash.slice(1),
    route = raw.startsWith("help/")
      ? "help"
      : Object.hasOwn(titles, raw)
        ? raw
        : "overview";
  const rows = scoped(data.trades),
    metric = modeLabel(rows);
  visibleTrades = rows;
  $("breadcrumb").textContent = titles[route];
  $("page-title").textContent =
    route === "overview" ? "交易日志" : titles[route];
  $("filters").hidden = route === "economy" || route === "help";
  document.body.classList.toggle("help-active", route === "help");
  $("export").disabled = rows.length === 0;
  $("updated").textContent = `${data.trades.length} 笔已存记录`;
  document
    .querySelectorAll("[data-view]")
    .forEach((a) =>
      a.dataset.view === route
        ? a.setAttribute("aria-current", "page")
        : a.removeAttribute("aria-current"),
    );
  $("content").classList.toggle("route-enter", route !== previousRoute);
  previousRoute = route;
  if (route === "help") {
    $("content").innerHTML = renderHelp(raw);
    return;
  }
  const calendarView = `<div class="dashboard-grid">${calendar(rows, metric)}${dayPanel(rows, metric)}</div>`;
  const table = `<section class="panel"><div class="panel-head"><h2>${route === "trades" ? "已平仓交易" : "近期成交"}</h2>${route === "overview" ? '<a class="text-button" href="#trades">查看全部 →</a>' : ""}</div>${tradesTable(rows, metric, route === "trades" ? Infinity : 8)}</section>`;
  const welcome = `<section class="panel empty-workspace"><div><h2>开始记录你的交易</h2><p>导入成交，或先添加一个账号及其考核规则。</p><a class="text-button" href="#help/first-session">第一次使用指南 →</a></div><div><a href="#accounts" class="button secondary">添加账号</a><button type="button" class="button primary" data-open-import>导入 CSV</button></div></section>`;
  const view = {
    overview: () =>
      data.trades.length || data.accounts.length
        ? metricStrip(rows, metric) +
          performance(rows, metric) +
          `<div class="review-layout"><div>${table}</div><div>${calendarView}</div></div>`
        : welcome + calendarView,
    calendar: () => calendarView,
    trades: () => table,
    accounts: () => accountsPage(rows),
    strategies: () => strategiesPage(rows, metric),
    economy: economyPage,
  };
  $("content").innerHTML = view[route]();
  syncSelects();
  draw(rows, metric);
  if (route === "overview" || route === "calendar") {
    refreshCalendarViews(month);
    void loadCalendar(month);
  } else if (route === "economy") {
    const current = today().slice(0, 7);
    renderMacroList();
    void loadCalendar(economyMonth);
    if (economyMonth !== current) void loadCalendar(current);
    void loadCalendar(monthOffset(current, 1));
  }
}

function optionalMoney(value, name) {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) > 1e9)
    throw new Error(`${name}金额格式无效`);
  return cents(n) / 100;
}
function validDay(value) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
function requiredText(value, name, size = 80) {
  const s = String(value ?? "").trim();
  if (!s || s.length > size) throw new Error(`${name}需要 1–${size} 个字符`);
  return s;
}
function tradeRow(input) {
  const r = {};
  for (const [field, label, max] of [
    ["platform", "平台", 80],
    ["account", "账号", 80],
    ["instrument", "品种", 32],
    ["signal", "策略", 80],
  ])
    r[field] = requiredText(input[field], label, max);
  r.date = String(input.date ?? "").trim();
  if (!validDay(r.date)) throw new Error("交易日必须是有效的 YYYY-MM-DD");
  r.stage = input.stage;
  if (!Object.hasOwn(phases, r.stage))
    throw new Error("阶段使用 Challenge、Funded、Live 或 Sim");
  r.side = String(input.side ?? "").toLowerCase();
  if (!Object.hasOwn(directions, r.side))
    throw new Error("方向使用 long 或 short");
  r.quantity = Number(input.quantity);
  if (!Number.isInteger(r.quantity) || r.quantity < 1 || r.quantity > 100000)
    throw new Error("手数必须是正整数");
  r.gross = optionalMoney(input.gross, "毛盈亏");
  if (r.gross === null) throw new Error("必须提供毛盈亏");
  r.net = optionalMoney(input.net, "净盈亏");
  r.entry = optionalMoney(input.entry, "入场价");
  r.exit = optionalMoney(input.exit, "出场价");
  r.group = String(input.group ?? "").slice(0, 120);
  r.note = String(input.note ?? "").slice(0, 2000);
  r.id = input.id ? requiredText(input.id, "记录 ID", 500) : "";
  return r;
}
function parseCSV(text) {
  const rows = [];
  let row = [],
    field = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else field += char;
    } else if (char === "," || char === "\n" || char === "\r") {
      row.push(field);
      field = "";
      closed = false;
      if (char !== ",") {
        if (char === "\r" && text[i + 1] === "\n") i++;
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (char === '"' && !field && !closed) quoted = true;
    else {
      if (closed || char === '"') throw new Error("CSV 的引号格式不正确");
      field += char;
    }
  }
  if (quoted) throw new Error("CSV 的引号没有闭合");
  if (row.length || field) rows.push([...row, field]);
  return rows;
}
async function importTrades(file) {
  if (!file || file.size > 8_000_000)
    throw new Error("请选择不超过 8 MB 的 CSV");
  const [keys, ...rows] = parseCSV((await file.text()).replace(/^\uFEFF/, ""));
  const columns = keys?.map((v) => v.trim().toLowerCase());
  const required = [
    "date",
    "platform",
    "account",
    "stage",
    "instrument",
    "signal",
    "side",
    "quantity",
    "gross",
  ];
  if (
    !columns ||
    new Set(columns).size !== columns.length ||
    required.some((k) => !columns.includes(k))
  )
    throw new Error("表头不匹配，请使用交易模板");
  if (!rows.length) throw new Error("文件没有交易行");
  const parsed = rows.map((row, i) => {
    try {
      if (row.length !== columns.length) throw new Error("列数与表头不同");
      return tradeRow(
        Object.fromEntries(columns.map((key, j) => [key, row[j]])),
      );
    } catch (error) {
      throw new Error(`第 ${i + 2} 行：${error.message}`);
    }
  });
  const duplicates = new Map(),
    next = new Map(data.trades.map((r) => [r.id, r]));
  for (const r of parsed) {
    if (!r.id) {
      const identity = JSON.stringify([
        r.platform,
        r.account,
        r.stage,
        r.date,
        r.instrument,
        r.signal,
        r.side,
        r.quantity,
        r.gross,
        r.net,
        r.entry,
        r.exit,
        r.group,
      ]);
      const repeat = (duplicates.get(identity) ?? 0) + 1;
      duplicates.set(identity, repeat);
      let bytes = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(identity),
      );
      r.id = `csv-${Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, "0")).join("")}-${repeat}`;
    }
    if (!next.has(r.id)) next.set(r.id, r);
    else if (
      JSON.stringify(next.get(r.id)) !== JSON.stringify(r) &&
      r.id.startsWith("manual-")
    )
      throw new Error("该 CSV 的记录 ID 与现有手动记录冲突");
  }
  const added = next.size - data.trades.length;
  save({ ...data, trades: [...next.values()] });
  return added;
}
function download(name, fields, rows) {
  const csvCell = (raw) => {
    const text = String(raw ?? "");
    const safe =
      typeof raw === "string" && /^[\t\r ]*[=+@-]/.test(text)
        ? `'${text}`
        : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const payload =
    "\uFEFF" +
    [
      fields.join(","),
      ...rows.map((r) => fields.map((k) => csvCell(r[k])).join(",")),
    ].join("\r\n");
  downloadBlob(name, payload, "text/csv;charset=utf-8");
}
function downloadBlob(name, payload, type) {
  const url = URL.createObjectURL(new Blob([payload], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function mergeBackup(file) {
  if (!file || file.size > 8_000_000)
    throw new Error("请选择不超过 8 MB 的 JSON");
  const incoming = JSON.parse(await file.text());
  if (
    incoming?.version !== 1 ||
    !["trades", "accounts", "events"].every((k) => Array.isArray(incoming[k]))
  )
    throw new Error("不支持这个备份格式");
  const trades = new Map(data.trades.map((r) => [r.id, r]));
  const accounts = new Map(data.accounts.map((r) => [accountKey(r), r]));
  const events = new Map(
    data.events.map((e) => [packKey(e.date, e.time, e.name), e]),
  );
  for (const raw of incoming.trades) {
    const r = tradeRow(raw);
    if (!r.id) throw new Error("备份交易缺少 ID");
    if (!trades.has(r.id)) trades.set(r.id, r);
  }
  for (const raw of incoming.accounts) {
    const r = accountRow(raw);
    const key = accountKey(r);
    if (!accounts.has(key)) accounts.set(key, r);
  }
  for (const raw of incoming.events) {
    const r = eventRow(raw);
    const key = packKey(r.date, r.time, r.name);
    if (!events.has(key)) events.set(key, r);
  }
  const added =
    trades.size +
    accounts.size +
    events.size -
    data.trades.length -
    data.accounts.length -
    data.events.length;
  save({
    version: 1,
    trades: [...trades.values()],
    accounts: [...accounts.values()],
    events: [...events.values()],
  });
  return added;
}
function accountRow(input) {
  const r = {
    platform: requiredText(input.platform, "平台"),
    account: requiredText(input.account, "账号"),
    program: String(input.program ?? "").slice(0, 80),
    note: String(input.note ?? "").slice(0, 1500),
    stage: input.stage,
    mode: input.mode,
  };
  if (!Object.hasOwn(phases, r.stage) || !Object.hasOwn(modes, r.mode))
    throw new Error("账号的阶段或回撤模式无效");
  for (const field of [
    "size",
    "drawdown",
    "dll",
    "target",
    "equity",
    "floor",
    "dayStart",
  ]) {
    r[field] = optionalMoney(input[field], field);
    if (
      r[field] !== null &&
      r[field] < 0 &&
      ["size", "drawdown", "dll", "target"].includes(field)
    )
      throw new Error("账号规则金额不能为负数");
  }
  if (r.size === null || r.size <= 0) throw new Error("请填写账户规模");
  return { ...r, ...normalizeRuleFields(input, r) };
}
function eventRow(raw) {
  const { date, time, impact: level } = raw;
  if (
    !validDay(date) ||
    !Object.hasOwn(impact, level) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  )
    throw new Error("检查事件日期和时间");
  return {
    date,
    time,
    impact: level,
    name: requiredText(raw.name, "事件", 120),
  };
}

let inspectedMetric;
const closeDetail = `<button class="icon-button" data-close type="button" aria-label="关闭">${icon("close")}</button>`;
function showMetric(key) {
  const rows = visibleTrades;
  const metric = modeLabel(rows);
  const s = stats(rows, metric);
  const winningDays = [...s.daily.values()].filter((value) => value > 0).length;
  const amount = (value) => (value === null ? "—" : usd(value));
  const metrics = {
    total: [
      metric,
      rows.length ? signed(s.total) : "—",
      [
        ["已平仓成交", rows.length],
        ["独立信号", s.count],
        ["活跃交易日", s.daily.size],
      ],
    ],
    win: [
      "信号胜率",
      pct(s.rate),
      [
        ["盈利信号", s.wins],
        ["亏损信号", s.losses],
        ["持平信号", s.count - s.wins - s.losses],
        ["独立信号", s.count],
      ],
    ],
    factor: [
      "盈利因子",
      ratio(s.factor),
      [
        ["盈利信号总额", amount(s.gains)],
        ["亏损信号总额", amount(-s.absLoss)],
      ],
    ],
    days: [
      "盈利日占比",
      pct(s.daily.size ? winningDays / s.daily.size : null),
      [
        ["盈利日", winningDays],
        ["活跃交易日", s.daily.size],
      ],
    ],
    payoff: [
      "平均盈亏比",
      ratio(s.payoff),
      [
        ["平均盈利", amount(s.averageWin)],
        ["平均亏损", amount(s.averageLoss)],
      ],
    ],
  };
  const [label, value, facts] = metrics[key];
  inspectedMetric = key;
  const list = rows.length
    ? `<div class="day-trades">${[...rows]
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 8)
        .map(
          (r) =>
            `<button type="button" class="day-trade" data-trade="${esc(r.id)}"><div><strong>${esc(r.signal)}</strong><small>${r.date} · ${esc(r.account)}</small></div><strong class="number ${sign(pnl(r, metric))}">${signed(pnl(r, metric))}</strong></button>`,
        )
        .join("")}</div>`
    : resultEmpty("当前范围暂无成交");
  $("trade-detail").innerHTML =
    `<div class="dialog-head"><h2 id="trade-title">${label}</h2>${closeDetail}</div><div class="drawer-overview"><strong class="drawer-pnl number">${value}</strong><p class="subtext">当前筛选范围 · ${metric}</p><div class="fact-list">${facts.map(([k, v]) => `<div><span>${k}</span><strong>${v}</strong></div>`).join("")}</div></div><div class="panel-head"><h3>近期成交</h3></div>${list}${rows.length > 8 ? '<a class="text-button drawer-all" data-close-detail href="#trades">查看全部 →</a>' : ""}`;
  if (!$("trade-dialog").open) $("trade-dialog").showModal();
  else $("trade-detail").querySelector("button").focus();
}
function showTrade(id) {
  const r = data.trades.find((x) => x.id === id);
  if (!r) return;
  const fields = [
    ["平台", r.platform],
    ["账号", r.account],
    ["阶段", phases[r.stage]],
    ["美东交易日", r.date],
    ["品种", r.instrument],
    ["方向 / 手数", `${directions[r.side]} · ${r.quantity}`],
    ["毛盈亏", usd(cents(r.gross))],
    ["净盈亏", r.net == null ? "待核实" : usd(cents(r.net))],
    ["入场价", r.entry],
    ["出场价", r.exit],
  ];
  $("trade-detail").innerHTML =
    `<form id="note-form"><div class="dialog-head"><h2 id="trade-title">${esc(r.signal)}</h2>${closeDetail}</div>${inspectedMetric ? '<button class="text-button drawer-back" data-metric-back type="button">← 返回指标明细</button>' : ""}<div class="drawer-overview"><span class="subtext">${esc(r.instrument)} · ${directions[r.side]} · ${r.quantity} 手</span><div class="drawer-pnl number ${sign(cents(r.net ?? r.gross))}">${signed(cents(r.net ?? r.gross))}</div><span class="subtext">${r.net == null ? "毛盈亏 · 费用待核实" : "净盈亏"}</span></div><div class="detail-grid">${fields.map(([k, v]) => `<div><small>${k}</small>${esc(v ?? "—")}</div>`).join("")}</div><label>复盘备注<textarea name="note" maxlength="2000">${esc(r.note)}</textarea></label><p class="field-error" role="alert" id="note-error"></p><div class="dialog-actions"><button class="button secondary delete-trade" type="button" data-delete-trade>删除这笔</button><button class="button primary" type="submit">保存备注</button></div></form>`;
  const releases = document.createElement("div");
  releases.id = "drawer-macro";
  releases.dataset.date = r.date;
  $("note-form").querySelector("label").before(releases);
  renderDayReleases(releases, r.date);
  void loadCalendar(r.date.slice(0, 7));
  // two clicks, so a stray tap on a phone cannot remove a record
  $("note-form")
    .querySelector("[data-delete-trade]")
    .addEventListener("click", (e) => {
      const button = e.currentTarget;
      if (!button.dataset.armed) {
        button.dataset.armed = "1";
        button.textContent = "再点一次确认删除";
        return;
      }
      try {
        save({ ...data, trades: data.trades.filter((t) => t.id !== id) });
        $("trade-dialog").close();
        commit();
        toast("交易已删除");
      } catch {
        $("note-error").textContent = "未能删除，请检查浏览器存储。";
      }
    });
  $("note-form").addEventListener("submit", (e) => {
    e.preventDefault();
    try {
      const note = new FormData(e.target).get("note");
      save({
        ...data,
        trades: data.trades.map((t) => (t.id === id ? { ...t, note } : t)),
      });
      $("trade-dialog").close();
      toast("备注已保存");
    } catch {
      $("note-error").textContent = "备注未保存，请检查浏览器存储。";
    }
  });
  if (!$("trade-dialog").open) $("trade-dialog").showModal();
  else $("trade-detail").querySelector("[data-metric-back]").focus();
}
function openEntry() {
  const form = $("entry-form");
  form.reset();
  $("entry-error").textContent = "";
  form.elements.date.value = selectedDay ?? today();
  form.elements.platform.value = $("platform").value;
  if ($("account").value) {
    const [platform, account] = JSON.parse($("account").value);
    form.elements.platform.value = platform;
    form.elements.account.value = account;
  }
  if ($("stage").value) form.elements.stage.value = $("stage").value;
  for (const field of ["platform", "account", "signal"])
    $(field + "-list").replaceChildren(
      ...names(
        [...data.accounts, ...data.trades].filter((x) => x[field]),
        field,
      ).map(([k]) => new Option(k)),
    );
  $("entry-dialog").showModal();
  syncSelects($("entry-dialog"));
}
function openAccount(key, draft) {
  const form = $("account-form");
  form.reset();
  $("account-error").textContent = "";
  const r = [...data.accounts, ...data.trades].find(
    (x) => accountKey(x) === key,
  );
  form.dataset.edit =
    r && data.accounts.some((a) => accountKey(a) === key) ? key : "";
  if (r)
    for (const name of [
      "platform",
      "account",
      "stage",
      "mode",
      "program",
      "size",
      "drawdown",
      "dll",
      "target",
      "equity",
      "floor",
      "dayStart",
    ])
      if (r[name] != null) form.elements[name].value = r[name];
  prepareRulesForm(form, r);
  if (draft?.ruleId) {
    form.elements.ruleId.value = draft.ruleId;
    updateRulesForm(form, true);
  } else if (draft) {
    form.elements.customSource.value = draft.sourceUrl || "";
    for (const [field, value] of Object.entries(draft.values ?? {})) {
      if (value && form.elements[field]) form.elements[field].value = value;
    }
    form.querySelector("#custom-rules").open = true;
  }
  form.elements.note.value =
    data.accounts.find((a) => accountKey(a) === key)?.note ?? "";
  $("account-dialog").showModal();
  syncSelects($("account-dialog"));
  previewAccount();
}
function previewAccount() {
  const form = $("account-form");
  const fields = Object.fromEntries(new FormData(form));
  const output = $("account-live-preview");
  try {
    if (!fields.size) {
      output.innerHTML =
        '<p class="subtext">选择模板或填写账户规模后，预览回撤与阶段进度。</p>';
      return;
    }
    const account = accountRow({
      ...fields,
      platform: fields.platform || "未填平台",
      account: fields.account || "预览",
    });
    const state = evaluateAccount(account);
    const second =
      state.kind === "payout"
        ? `${ruleLine("距最低出金 · 金额", ruleMoney(state.balanceGap))}${ruleLine("尚需合格日", state.daysGap == null ? "—" : `${state.daysGap} 天`)}`
        : ruleLine("距过考盈利要求", ruleMoney(state.missing));
    output.innerHTML = `<div class="detail-grid">${ruleLine("距 MLL 底线", ruleMoney(state.risk.available))}${second}</div>`;
  } catch (error) {
    output.textContent = error.message;
  }
}
function accountSnapshotExample() {
  return {
    version: 1,
    accounts: [
      {
        platform: "FundedNext",
        account: "填写已创建的账号",
        stage: "Funded",
        at: new Date().toISOString(),
        equity: null,
        balance: null,
        floor: null,
        dayStart: null,
        eodPeak: null,
        intradayPeak: null,
        cycleProfit: null,
        bestDay: null,
        eligibleDays: null,
        payoutCount: null,
        payoutLockApplied: false,
      },
    ],
  };
}
async function applySnapshotFile(file, manual) {
  if (file.size > 1_000_000) throw new Error("账户快照文件须小于 1 MB");
  const content = await file.text();
  if (!manual && content === lastSnapshotFile) return;
  const input = JSON.parse(content);
  if (
    input?.version !== 1 ||
    !Array.isArray(input.accounts) ||
    input.accounts.length > 200
  )
    throw new Error("快照须使用版本 1 的 accounts 数组");
  const changes = new Map();
  let unmatched = 0;
  for (const row of input.accounts) {
    if (
      !row ||
      typeof row.platform !== "string" ||
      typeof row.account !== "string" ||
      !Object.hasOwn(phases, row.stage)
    )
      throw new Error("快照缺少平台、账号或阶段");
    const key = accountKey(row);
    const prior = data.accounts.find((account) => accountKey(account) === key);
    if (!prior) {
      unmatched++;
      continue;
    }
    const snapshot = validatedSnapshot({ ...row, source: "file" });
    if (!snapshot.at || Date.parse(snapshot.at) > Date.now() + 300_000)
      throw new Error("快照需要有效的观测时间");
    if (Date.parse(prior.snapshot?.at ?? "") >= Date.parse(snapshot.at))
      continue;
    if (changes.has(key))
      throw new Error("一个文件中同一账号和阶段只能有一份快照");
    const observed = Object.fromEntries(
      ["equity", "floor", "dayStart"].map((field) => [
        field,
        optionalMoney(row[field], field),
      ]),
    );
    if (observed.equity === null && snapshot.balance === null)
      throw new Error("快照至少需要当前净值或已实现余额");
    changes.set(key, { ...prior, ...observed, snapshot });
  }
  if (changes.size)
    save({
      ...data,
      accounts: data.accounts.map((row) => changes.get(accountKey(row)) ?? row),
    });
  if (!manual) lastSnapshotFile = content;
  snapshotSyncStatus = `${snapshotHandle ? "跟随中" : "已读取"} · ${changes.size} 个新快照${unmatched ? ` · ${unmatched} 个账号未匹配` : ""}`;
  if (
    location.hash === "#accounts" ||
    (changes.size && ["", "#overview"].includes(location.hash))
  )
    render();
  if (manual) toast(snapshotSyncStatus);
}
async function followAccountFile() {
  if (!snapshotHandle || snapshotBusy || document.visibilityState === "hidden")
    return;
  const handle = snapshotHandle;
  snapshotBusy = true;
  try {
    const file = await handle.getFile();
    if (handle === snapshotHandle) await applySnapshotFile(file, false);
  } catch (error) {
    snapshotSyncStatus = `快照读取失败 · ${error.message}`;
    if ($("account-sync-status"))
      $("account-sync-status").textContent = snapshotSyncStatus;
  } finally {
    snapshotBusy = false;
  }
}
async function toggleSnapshotFollow() {
  if (snapshotHandle) {
    snapshotHandle = null;
    lastSnapshotFile = null;
    snapshotSyncStatus = "已停止跟随 · 保留最后一份快照";
    render();
    return;
  }
  try {
    [snapshotHandle] = await window.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: "SJ Journal 账户快照",
          accept: { "application/json": [".json"] },
        },
      ],
    });
    lastSnapshotFile = null;
    snapshotSyncStatus = "跟随本机文件中";
    render();
    await followAccountFile();
  } catch (error) {
    if (error.name !== "AbortError") toast(error.message);
  }
}
setInterval(followAccountFile, 5000);
document.addEventListener("visibilitychange", followAccountFile);
$("account-snapshot-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    await applySnapshotFile(file, true);
  } catch (error) {
    toast(error.message);
  }
});
$("account-form").addEventListener("input", previewAccount);
$("account-form").addEventListener("change", (e) => {
  if (e.target.name === "ruleId") {
    updateRulesForm(e.currentTarget, true);
    syncSelects(e.currentTarget);
  }
  previewAccount();
});
function commit() {
  filters();
  render();
}
$("filters").addEventListener("submit", (e) => e.preventDefault());
$("filters").addEventListener("change", (e) => {
  if (e.target.id === "platform" || e.target.id === "account") filters();
  $("custom-range").hidden = $("range").value !== "custom";
  render();
});
$("reset-filters").addEventListener("click", () => {
  $("filters").reset();
  $("custom-range").hidden = true;
  commit();
});
$("export").addEventListener("click", () =>
  download("sj-journal-trades.csv", csvFields, visibleTrades),
);
$("template").addEventListener("click", () =>
  download("sj-journal-template.csv", csvFields, []),
);
$("backup-download").addEventListener("click", () =>
  downloadBlob(
    "sj-journal-backup.json",
    JSON.stringify(data, null, 2),
    "application/json",
  ),
);
$("backup-restore").addEventListener("click", () => $("backup-file").click());
$("backup-file").addEventListener("change", async (e) => {
  try {
    const added = await mergeBackup(e.target.files[0]);
    $("import-dialog").close();
    commit();
    toast(`备份已合并，新增 ${added} 条`);
  } catch (error) {
    $("import-error").textContent = error.message;
  } finally {
    e.target.value = "";
  }
});
function openImport() {
  $("import-form").reset();
  $("import-error").textContent = "";
  $("import-dialog").showModal();
}
$("import").addEventListener("click", openImport);
$("import-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const submit = e.submitter;
  submit.disabled = true;
  $("import-error").textContent = "";
  try {
    const added = await importTrades($("import-file").files[0]);
    selectedDay = data.trades
      .map((r) => r.date)
      .sort()
      .at(-1);
    month = selectedDay.slice(0, 7);
    $("import-dialog").close();
    commit();
    toast(`导入完成，新增 ${added} 笔`);
  } catch (error) {
    $("import-error").textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});
$("entry-form").addEventListener("submit", (e) => {
  e.preventDefault();
  try {
    const r = tradeRow({
      ...Object.fromEntries(new FormData(e.target)),
      id: `manual-${crypto.randomUUID()}`,
    });
    save({ ...data, trades: [...data.trades, r] });
    selectedDay = r.date;
    month = r.date.slice(0, 7);
    $("entry-dialog").close();
    commit();
    toast("交易已保存");
  } catch (error) {
    $("entry-error").textContent = error.message;
  }
});
$("account-form").addEventListener("submit", (e) => {
  e.preventDefault();
  try {
    const form = e.target,
      r = accountRow(Object.fromEntries(new FormData(form)));
    const prior = data.accounts.find(
      (row) => accountKey(row) === form.dataset.edit,
    );
    const updated =
      ["equity", "floor", "dayStart"].some(
        (field) => (r[field] ?? null) !== (prior?.[field] ?? null),
      ) ||
      r.snapshot.payoutLockApplied !==
        Boolean(prior?.snapshot?.payoutLockApplied) ||
      Object.keys(snapshotFields).some(
        (field) => r.snapshot[field] !== (prior?.snapshot?.[field] ?? null),
      );
    if (updated)
      Object.assign(r.snapshot, {
        source: "manual",
        at: new Date().toISOString(),
      });
    else if (prior?.snapshot)
      Object.assign(r.snapshot, {
        source: prior.snapshot.source,
        at: prior.snapshot.at,
      });
    const key = accountKey(r);
    if (
      form.dataset.edit &&
      form.dataset.edit !== key &&
      data.trades.some((t) => accountKey(t) === form.dataset.edit)
    )
      throw new Error("已有成交的账号身份需保留，可另外创建新阶段。");
    const others = data.accounts.filter(
      (a) => accountKey(a) !== key && accountKey(a) !== form.dataset.edit,
    );
    save({ ...data, accounts: [...others, r] });
    $("account-dialog").close();
    commit();
    toast("账号规则已保存");
  } catch (error) {
    $("account-error").textContent = error.message;
  }
});
$("content").addEventListener("submit", (e) => {
  if (e.target.id !== "event-form") return;
  e.preventDefault();
  try {
    const row = eventRow(Object.fromEntries(new FormData(e.target)));
    save({ ...data, events: [...data.events, row] });
    economyMonth = row.date.slice(0, 7);
    economyDay = "";
    economyQuery = economySource = economyLevel = "";
    render();
    toast("事件已保存");
  } catch (error) {
    toast(error.message);
  }
});
$("content").addEventListener("change", (e) => {
  if (e.target.id === "impact-filter") economyLevel = e.target.value;
  else if (e.target.id === "macro-source") economySource = e.target.value;
  else return;
  renderMacroList();
});
$("content").addEventListener("input", (e) => {
  if (e.target.id !== "macro-query") return;
  economyQuery = e.target.value;
  renderMacroList();
});
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-close-detail]")) $("trade-dialog").close();
  const a = e.target.closest("button");
  if (!a) return;
  if (a.hasAttribute("data-snap-upload")) $("account-snapshot-file").click();
  if (a.hasAttribute("data-open-rule-library"))
    openRuleLibrary((draft) => openAccount(null, draft));
  if (a.hasAttribute("data-snap-watch")) void toggleSnapshotFollow();
  if (a.hasAttribute("data-snap-template"))
    downloadBlob(
      "sj-account-snapshot.json",
      JSON.stringify(accountSnapshotExample(), null, 2),
      "application/json",
    );
  if (a.dataset.econDay) showEconomyDate(a.dataset.econDay);
  if (a.id === "macro-refresh") void loadCalendar(economyMonth, true);
  if (
    ["macro-next", "macro-prev", "macro-today", "macro-clear"].includes(a.id)
  ) {
    if (a.id === "macro-today") economyMonth = today().slice(0, 7);
    else if (a.id !== "macro-clear")
      economyMonth = monthOffset(economyMonth, a.id === "macro-prev" ? -1 : 1);
    economyDay = "";
    render();
    ($(a.id) ?? $("macro-query"))?.focus({ preventScroll: true });
  }
  if (a.hasAttribute("data-close")) a.closest("dialog").close();
  if (a.hasAttribute("data-pick-account")) {
    $("account").value = a.dataset.pickAccount;
    $("account-picker").close();
    $("account").dispatchEvent(new Event("change", { bubbles: true }));
  }
  if (a.dataset.chartMode || a.dataset.chartRange) {
    const { chartMode: mode, chartRange: range } = a.dataset;
    if (mode) chartMode = mode;
    if (range) chartRange = range;
    render();
    document
      .querySelector(
        `[data-chart-${mode ? "mode" : "range"}="${mode ?? range}"]`,
      )
      ?.focus({ preventScroll: true });
  }
  if (a.hasAttribute("data-add")) openEntry();
  if (a.hasAttribute("data-open-import")) openImport();
  if (a.hasAttribute("data-account-new") || a.dataset.account)
    openAccount(a.dataset.account);
  if (a.dataset.trade) showTrade(a.dataset.trade);
  if (a.dataset.metric) showMetric(a.dataset.metric);
  if (a.hasAttribute("data-metric-back") && inspectedMetric)
    showMetric(inspectedMetric);
  if (a.dataset.day) {
    selectedDay = a.dataset.day;
    render();
    document
      .querySelector(`[data-day="${selectedDay}"]`)
      ?.focus({ preventScroll: true });
  }
  if (a.dataset.signal) {
    $("signal").value = a.dataset.signal;
    location.hash = "trades";
  }
  if (a.id === "prev-month" || a.id === "next-month") {
    const d = new Date(`${month}-01T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + (a.id === "prev-month" ? -1 : 1));
    month = d.toISOString().slice(0, 7);
    selectedDay = null;
    render();
    $(a.id)?.focus({ preventScroll: true });
  }
});
$("trade-dialog").addEventListener("close", () => {
  if (!$("trade-dialog").open) inspectedMetric = null;
});
$("account-picker-open").addEventListener("click", () => {
  $("account-query").value = "";
  renderAccountOptions();
  $("account-picker").showModal();
});
$("account-query").addEventListener("input", renderAccountOptions);
$("account-picker").addEventListener("keydown", (e) => {
  const input = $("account-query");
  if (e.key === "Escape") {
    e.preventDefault();
    $("account-picker").close();
    return;
  }
  const options = [...$("account-options").querySelectorAll("button")];
  if (e.key === "Enter" && e.target === input && options.length) {
    e.preventDefault();
    options[0].click();
  }
  if (!["ArrowUp", "ArrowDown"].includes(e.key) || !options.length) return;
  const active = options.indexOf(e.target);
  if (e.target !== input && active === -1) return;
  e.preventDefault();
  const next = active + (e.key === "ArrowDown" ? 1 : -1);
  (options[next] ?? (active === -1 ? options.at(-1) : input)).focus();
});
$("theme-toggle").addEventListener("click", () => {
  const dark = document.documentElement.dataset.theme !== "dark";
  setTheme(dark);
  try {
    localStorage.setItem(themeKey, dark ? "dark" : "light");
  } catch {
    toast("浏览器未保存主题设置");
  }
  draw(visibleTrades, modeLabel(visibleTrades));
});
$("menu-toggle").addEventListener("click", () => {
  const visible = $("rail").classList.toggle("open");
  $("menu-toggle").setAttribute("aria-expanded", String(visible));
});
window.addEventListener("hashchange", () => {
  $("rail").classList.remove("open");
  $("menu-toggle").setAttribute("aria-expanded", "false");
  const showHelp =
    location.hash === "#help" || location.hash.startsWith("#help/");
  if (showHelp)
    document
      .querySelectorAll("dialog[open]")
      .forEach((dialog) => dialog.close());
  render();
  if (showHelp) {
    window.scrollTo(0, 0);
    const heading =
      $("content").querySelector(".help-article") ?? $("page-title");
    if (heading === $("page-title")) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
});
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(
    () => draw(visibleTrades, modeLabel(visibleTrades)),
    80,
  );
});
function refreshActiveCalendar() {
  if (document.visibilityState !== "visible") return;
  if (location.hash === "#economy") void loadCalendar(economyMonth);
  else if (!location.hash || ["#overview", "#calendar"].includes(location.hash))
    void loadCalendar(month);
}
document.addEventListener("visibilitychange", refreshActiveCalendar);
setInterval(refreshActiveCalendar, 300_000);
void document.fonts
  ?.load('500 11px "Plex Mono"')
  .then(() => {
    draw(visibleTrades, modeLabel(visibleTrades));
  })
  .catch(() => {});
try {
  setTheme(localStorage.getItem(themeKey) === "dark");
} catch {
  setTheme(false);
}
document.querySelectorAll("[data-view]").forEach((link) => {
  link.title = titles[link.dataset.view];
});
bindHelp($("content"));
commit();
if (!demoMode) {
  syncSoon = startSync({
    storageKey: STORAGE,
    apply(next) {
      localStorage.setItem(STORAGE, JSON.stringify(next));
      if (same(next, data)) return;
      data = next;
      selectedDay ??= data.trades.map((r) => r.date).sort().at(-1) ?? null;
      if (selectedDay) month = selectedDay.slice(0, 7);
      commit();
    },
    notify: toast,
    button: $("sync-status"),
  });
  // another tab of this browser saved: never keep working on an older ledger
  window.addEventListener("storage", (e) => {
    if (e.key !== STORAGE || !e.newValue) return;
    data = JSON.parse(e.newValue);
    commit();
  });
}
