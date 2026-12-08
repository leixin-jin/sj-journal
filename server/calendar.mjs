const months =
  "january february march april may june july august september october november december".split(
    " ",
  );
const beaFeed =
  "https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics";
const ny = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const pad = (value) => String(value).padStart(2, "0");
const officialText = (value) =>
  value
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:nbsp|#160);/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#(?:39|x27);/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
const makeEvent = (source, date, time, name, label, impact, url) => ({
  source,
  date,
  time,
  name,
  label,
  impact,
  url,
});

function clock(value, offset = 0) {
  const fields = value.match(/^(\d{1,2}):(\d{2})\s*([ap])\.?m\.?$/i);
  if (!fields) return null;
  const hour = Number(fields[1]);
  if (hour < 1 || hour > 12 || Number(fields[2]) > 59) return null;
  return `${pad(((hour % 12) + (fields[3].toLowerCase() === "p" ? 12 : 0) + offset) % 24)}:${fields[2]}`;
}
async function sourceText(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(6500),
    headers: { accept: "text/calendar, text/plain, text/html" },
  });
  if (!response.ok) throw new Error(`Upstream HTTP ${response.status}`);
  return response.text();
}

export function parseBEA(ics, month) {
  if (!ics.includes("BEGIN:VCALENDAR") || !ics.includes("BEGIN:VEVENT"))
    throw new Error("Invalid BEA calendar");
  const events = [];
  const types = [
    [/^Personal Income and Outlays/i, "个人收入与支出 · PCE", "high"],
    [
      /^Gross Domestic Product(?! by State| for the Territories)/i,
      "国内生产总值 · GDP",
      "high",
    ],
    [
      /^U\.S\. International Trade in Goods and Services/i,
      "国际贸易收支",
      "medium",
    ],
    [/^U\.S\. International Transactions/i, "美国国际收支", "low"],
  ];
  for (const block of ics
    .replace(/\r?\n[ \t]/g, "")
    .split("BEGIN:VEVENT")
    .slice(1)) {
    if (/^STATUS:CANCELLED\r?$/m.test(block)) continue;
    const name = block
      .match(/^SUMMARY(?:;[^:]*)?:(.*)/m)?.[1]
      ?.replace(/\\([,;\\])/g, "$1")
      .trim();
    const type = name && types.find(([pattern]) => pattern.test(name));
    const fields = block.match(
      /^DTSTART(?:;[^:]*)?:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})\d{2}Z\r?$/m,
    );
    if (!type || !fields) continue;
    const [, y, m, d, h, min] = fields;
    const instant = new Date(`${y}-${m}-${d}T${h}:${min}:00Z`);
    if (!Number.isFinite(instant.valueOf())) continue;
    const parts = Object.fromEntries(
      ny.formatToParts(instant).map((part) => [part.type, part.value]),
    );
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    if (!date.startsWith(month)) continue;
    events.push(
      makeEvent(
        "bea",
        date,
        `${parts.hour}:${parts.minute}`,
        name,
        type[1],
        type[2],
        "https://www.bea.gov/news/schedule",
      ),
    );
  }
  return events;
}

// The last two fields serve the API, which gives dates only: the agency's name for the release
// and its usual New York release time.
const fredReleases = [
  [50, "非农就业报告 · NFP", "high", "Employment Situation", "08:30"],
  [10, "消费者物价指数 · CPI", "high", "Consumer Price Index", "08:30"],
  [46, "生产者物价指数 · PPI", "high", "Producer Price Index", "08:30"],
  [192, "职位空缺报告 · JOLTS", "medium", "Job Openings and Labor Turnover Survey", "10:00"],
  [180, "初请失业金人数", "medium", "Unemployment Insurance Weekly Claims Report", "08:30"],
];
function fredUrl(id, month) {
  return `https://fred.stlouisfed.org/releases/calendar?rid=${id}&y=${month.slice(0, 4)}&m=${Number(month.slice(5))}`;
}
export function parseFRED(html, month, [id, label, impact]) {
  if (
    !html.includes('class="release-calendar"') ||
    !html.includes("All times are US Central Time")
  )
    throw new Error("Invalid FRED calendar");
  const body = [...html.matchAll(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/gi)].find(
    (match) => match[1].includes(`/release?rid=${id}"`),
  );
  if (!body) {
    if (/no releases|no release dates|no release data/i.test(html)) return [];
    throw new Error("Missing FRED release rows");
  }
  const events = [];
  let date = "";
  for (const [, row] of body[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const heading = officialText(row).match(
      /\b([A-Za-z]+) (\d{1,2}), (\d{4})\b/,
    );
    if (heading && months.includes(heading[1].toLowerCase())) {
      date = `${heading[3]}-${pad(months.indexOf(heading[1].toLowerCase()) + 1)}-${pad(heading[2])}`;
      continue;
    }
    const link = row.match(
      new RegExp(`<a href="/release\\?rid=${id}">([\\s\\S]*?)</a>`, "i"),
    );
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
    if (!link || !cells.length || !date.startsWith(month)) continue;
    const time = clock(officialText(cells[0][1]), 1);
    if (time)
      events.push(
        makeEvent(
          "fred",
          date,
          time,
          officialText(link[1]),
          label,
          impact,
          fredUrl(id, month),
        ),
      );
  }
  return events;
}

export function parseFREDDates(json, month, [id, label, impact, name, time]) {
  const { release_dates: dates } = JSON.parse(json);
  if (!Array.isArray(dates)) throw new Error("Invalid FRED API response");
  return dates
    .filter(({ date }) => date.startsWith(month))
    .map(({ date }) =>
      makeEvent("fred", date, time, name, label, impact, fredUrl(id, month)),
    );
}

// FRED's web pages refuse requests from Cloudflare, so a deployment uses the official API.
function fredRequest(release, month, key) {
  const [id] = release;
  if (!key)
    return [`fred-${id}`, fredUrl(id, month), (body) => parseFRED(body, month, release)];
  const query = new URLSearchParams({
    release_id: id,
    api_key: key,
    file_type: "json",
    include_release_dates_with_no_data: "true", // without it future dates are missing
    sort_order: "desc",
    limit: "1000",
  });
  return [
    `fred-${id}`,
    `https://api.stlouisfed.org/fred/release/dates?${query}`,
    (body) => parseFREDDates(body, month, release),
  ];
}

export function parseFed(html, month, url) {
  const section = html.match(
    /<h4[^>]*>\s*FOMC Meetings\s*<\/h4>([\s\S]*?)(?=<h4|$)/i,
  );
  if (!html.includes("cal-nojs__rowTitle"))
    throw new Error("Invalid Fed calendar");
  if (!section) return [];
  const types = new Map([
    ["FOMC Meeting", ["FOMC 利率决议", "high"]],
    ["FOMC Minutes", ["FOMC 会议纪要", "medium"]],
    ["FOMC Press Conference", ["美联储新闻发布会", "high"]],
  ]);
  const events = [];
  const rows = section[1].matchAll(
    /class="col-xs-2"[^>]*>\s*<p>([^<]+)<\/p>\s*<\/div>\s*<div class="col-xs-7"[^>]*>\s*<p>([\s\S]*?)<\/p>[\s\S]*?<div class="col-xs-3"[^>]*>\s*<p>(\d{1,2})<\/p>/gi,
  );
  for (const [, timeRaw, nameRaw, day] of rows) {
    const time = clock(officialText(timeRaw));
    const name = officialText(nameRaw);
    const type = types.get(name);
    if (time && type)
      events.push(
        makeEvent("fed", `${month}-${pad(day)}`, time, name, ...type, url),
      );
  }
  if (
    !events.length &&
    /FOMC (?:Meeting|Minutes|Press Conference)/.test(section[1])
  )
    throw new Error("Fed event format changed");
  return events;
}

export function parseCensus(html, month, url) {
  if (!html.includes("sorttable_customkey"))
    throw new Error("Invalid Census calendar");
  const types = [
    [/^Advance Monthly Sales/i, "零售销售", "high"],
    [/^Advance Report on Durable Goods/i, "耐用品订单", "medium"],
    [/^New Residential Construction/i, "新屋开工与建筑许可", "medium"],
    [/^New Residential Sales/i, "新屋销售", "medium"],
  ];
  const events = [];
  for (const [, row] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const dateKey = row.match(
      /sorttable_customkey="(\d{4})(\d{2})(\d{2})\d{4}"/,
    );
    if (!dateKey || `${dateKey[1]}-${dateKey[2]}` !== month) continue;
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
    if (cells.length < 3) continue;
    const name = officialText(cells[0][1]);
    const type = types.find(([pattern]) => pattern.test(name));
    const time = clock(officialText(cells[2][1]));
    if (type && time)
      events.push(
        makeEvent(
          "census",
          `${month}-${dateKey[3]}`,
          time,
          name,
          type[1],
          type[2],
          url,
        ),
      );
  }
  return events;
}

const calendarCache = new Map();
export async function calendarPayload(month, fredKey) {
  const prior = calendarCache.get(month);
  if (prior && Date.now() - Date.parse(prior.fetchedAt) < 600_000) return prior;
  const [year, number] = month.split("-");
  const fedUrl = `https://www.federalreserve.gov/newsevents/${year}-${months[Number(number) - 1]}.htm`;
  const censusUrl = `https://www.census.gov/economic-indicators/calendar-listview-${year}.html`;
  const requests = [
    ["bea", beaFeed, parseBEA],
    ["fed", fedUrl, parseFed],
    ["census", censusUrl, parseCensus],
    ...fredReleases.map((release) => fredRequest(release, month, fredKey)),
  ];
  const results = await Promise.allSettled(
    requests.map(async ([, url, parse]) =>
      parse(await sourceText(url), month, url),
    ),
  );
  const sources = results.map((result, index) => ({
    id: requests[index][0],
    ok: result.status === "fulfilled",
  }));
  const known = new Map();
  for (const event of results.flatMap((result) =>
    result.status === "fulfilled" ? result.value : [],
  )) {
    known.set(
      JSON.stringify([event.source, event.date, event.time, event.name]),
      event,
    );
  }
  const payload = {
    month,
    fetchedAt: new Date().toISOString(),
    sources,
    events: [...known.values()].sort((a, b) =>
      `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`),
    ),
  };
  if (sources.some((source) => source.ok)) {
    calendarCache.set(month, payload);
    if (calendarCache.size > 24)
      calendarCache.delete(calendarCache.keys().next().value);
  }
  return payload;
}
