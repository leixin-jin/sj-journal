export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/api/ledger") return ledgerResponse(request, env);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { allow: "GET, HEAD" },
      });
    }
    if (pathname === "/api/calendar") {
      const month = searchParams.get("month") ?? "";
      if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
        return Response.json(
          { error: "Expected month=YYYY-MM" },
          { status: 400 },
        );
      }
      const payload = await calendarPayload(month, env.FRED_API_KEY);
      const count = payload.sources.filter((source) => source.ok).length;
      return Response.json(payload, {
        status: count ? 200 : 502,
        headers: {
          "cache-control": count ? "public, max-age=300" : "no-store",
        },
      });
    }
    if (pathname === "/api/rule-document")
      return readOfficialRuleDocument(searchParams.get("url"));
    const asset = siteAssets[pathname === "/" ? "/index.html" : pathname];
    if (
      !asset ||
      !Object.hasOwn(siteAssets, pathname === "/" ? "/index.html" : pathname)
    ) {
      return new Response("Not found", { status: 404 });
    }
    const [mime, contents] = asset;
    return new Response(
      request.method === "HEAD"
        ? null
        : Uint8Array.from(atob(contents), (character) =>
            character.charCodeAt(0),
          ),
      {
        headers: {
          "content-type": mime,
          "cache-control": mime.includes("woff")
            ? "public, max-age=86400"
            : "no-cache",
          "x-content-type-options": "nosniff",
        },
      },
    );
  },
};
