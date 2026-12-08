import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { calendarPayload } from "../server/calendar.mjs";
import { readOfficialRuleDocument } from "../server/rule-documents.mjs";

const directory = fileURLToPath(new URL("../dist/", import.meta.url));
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".zip": "application/zip",
};
const port = Number(process.env.SJ_JOURNAL_PORT ?? 8765);
createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname === "/api/calendar") {
    const month = url.searchParams.get("month") ?? "";
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
      res.writeHead(400).end();
      return;
    }
    const data = await calendarPayload(month, process.env.FRED_API_KEY);
    res.writeHead(data.sources.some((source) => source.ok) ? 200 : 502, {
      "content-type": "application/json",
    });
    res.end(JSON.stringify(data));
    return;
  }
  if (url.pathname === "/api/rule-document") {
    const response = await readOfficialRuleDocument(
      url.searchParams.get("url"),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
    return;
  }
  const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  if (!/^[A-Za-z0-9_.-]+$/.test(name) || !Object.hasOwn(mime, extname(name))) {
    res.writeHead(404).end();
    return;
  }
  try {
    const file = await readFile(resolve(directory, name));
    res.writeHead(200, { "content-type": mime[extname(name)] }).end(file);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, "127.0.0.1", () =>
  console.log(`SJ Journal: http://127.0.0.1:${port}/`),
);
