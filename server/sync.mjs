// Cloud copy of the ledger: one row in D1, guarded by Cloudflare Access.
// Without a valid Access token every request is refused, so a missing setting never exposes data.

const LEDGER_LIMIT = 1_800_000; // bytes; a D1 value holds at most 2 MB
let accessKeys = { at: 0, team: "", keys: [] };

const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

const base64url = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
const tokenPart = (text) =>
  JSON.parse(new TextDecoder().decode(base64url(text)));

async function signingKey(team, kid) {
  const find = () => accessKeys.keys.find((key) => key.kid === kid);
  const age = Date.now() - accessKeys.at;
  if (accessKeys.team !== team || age > 3_600_000 || (!find() && age > 60_000)) {
    const response = await fetch(`${team}/cdn-cgi/access/certs`);
    if (!response.ok) throw new Error("Access keys unavailable");
    accessKeys = { at: Date.now(), team, keys: (await response.json()).keys };
  }
  return find();
}

export async function authorized(request, env) {
  const { hostname } = new URL(request.url);
  // local testing only: set in .dev.vars, and never honoured on a public host name
  if (env.DEV_NO_AUTH === "1" && ["localhost", "127.0.0.1"].includes(hostname))
    return true;
  const team = env.ACCESS_TEAM_DOMAIN?.replace(/\/+$/, "");
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!team || !env.ACCESS_AUD || !token) return false;
  try {
    const [head, body, signature] = token.split(".");
    const header = tokenPart(head);
    const claims = tokenPart(body);
    if (
      header.alg !== "RS256" ||
      claims.iss !== team ||
      ![claims.aud].flat().includes(env.ACCESS_AUD) ||
      !(claims.exp * 1000 > Date.now())
    )
      return false;
    const jwk = await signingKey(team, header.kid);
    if (!jwk) return false;
    const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
    const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, [
      "verify",
    ]);
    return await crypto.subtle.verify(
      algorithm,
      key,
      base64url(signature),
      new TextEncoder().encode(`${head}.${body}`),
    );
  } catch {
    return false;
  }
}

async function current(db) {
  const row = await db
    .prepare("SELECT version, body FROM ledger WHERE id = 1")
    .first();
  return row
    ? { version: row.version, ledger: JSON.parse(row.body) }
    : { version: 0, ledger: null };
}

export async function ledgerResponse(request, env) {
  if (!env.DB) return reply({ error: "Sync is not configured" }, 404);
  if (!(await authorized(request, env)))
    return reply({ error: "Sign in required" }, 403);
  if (request.method === "GET") return reply(await current(env.DB));
  if (request.method !== "PUT")
    return reply({ error: "Method not allowed" }, 405);

  // another site can neither send JSON without a preflight nor fake the origin
  const origin = request.headers.get("origin");
  if (
    (origin && origin !== new URL(request.url).origin) ||
    !request.headers.get("content-type")?.startsWith("application/json")
  )
    return reply({ error: "Rejected" }, 403);

  const text = await request.text();
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    return reply({ error: "Invalid JSON" }, 400);
  }
  const { version, ledger } = input ?? {};
  if (
    !Number.isInteger(version) ||
    version < 0 ||
    ledger?.version !== 1 ||
    !["trades", "accounts", "events"].every((k) => Array.isArray(ledger[k]))
  )
    return reply({ error: "Invalid ledger" }, 400);
  const body = JSON.stringify(ledger);
  if (new TextEncoder().encode(body).length > LEDGER_LIMIT)
    return reply({ error: "Ledger too large" }, 413);

  // write only on top of the version this device has seen
  const statement = version
    ? env.DB.prepare(
        "UPDATE ledger SET body = ?1, version = version + 1, updated_at = datetime('now') WHERE id = 1 AND version = ?2",
      ).bind(body, version)
    : env.DB.prepare(
        "INSERT OR IGNORE INTO ledger (id, version, body, updated_at) VALUES (1, 1, ?1, datetime('now'))",
      ).bind(body);
  const { meta } = await statement.run();
  return meta.changes
    ? reply({ version: version + 1 })
    : reply(await current(env.DB), 409);
}
