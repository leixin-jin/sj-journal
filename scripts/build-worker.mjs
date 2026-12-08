import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { extname, join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = join(root, "dist");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".zip": "application/zip",
};
const files = (await readdir(dist, { withFileTypes: true })).filter(
  (entry) => entry.isFile() && Object.hasOwn(mime, extname(entry.name)),
);
const assets = Object.fromEntries(
  await Promise.all(
    files.map(async ({ name }) => [
      `/${name}`,
      [
        mime[extname(name)],
        (await readFile(join(dist, name))).toString("base64"),
      ],
    ]),
  ),
);
const filesToCombine = [
  "server/calendar.mjs",
  "server/rule-documents.mjs",
  "server/sync.mjs",
  "server/index.mjs",
];
const source = await Promise.all(
  filesToCombine.map((file) => readFile(join(root, file), "utf8")),
);
await mkdir(join(dist, "server"), { recursive: true });
await writeFile(
  join(dist, "server", "index.js"),
  `const siteAssets = ${JSON.stringify(assets)};\n${source.join("\n")}\n`,
);
