import assert from "node:assert/strict";
import { calendarPayload } from "../server/calendar.mjs";

const asked = [];
globalThis.fetch = async (url) => {
  asked.push(new URL(url));
  if (!url.includes("api.stlouisfed.org")) return new Response("", { status: 503 });
  return Response.json({
    release_dates: [{ date: "2027-01-08" }, { date: "2026-12-10" }, { date: "2026-11-12" }],
  });
};
const payload = await calendarPayload("2026-12", "test-key");
const api = asked.filter((url) => url.host === "api.stlouisfed.org");
assert.deepEqual(api.map((url) => url.searchParams.get("release_id")), ["50", "10", "46", "192", "180"]);
assert.equal(api[0].searchParams.get("include_release_dates_with_no_data"), "true");
assert.deepEqual(payload.events.map((e) => e.date), Array(5).fill("2026-12-10"));
assert.equal(payload.events.find((e) => e.name.startsWith("Job Openings")).time, "10:00");
// the key stays on the server
assert.ok(!JSON.stringify(payload).includes("test-key"));
// without a key the web pages are read as before
asked.length = 0;
await calendarPayload("2026-10");
assert.equal(asked.filter((url) => url.host === "fred.stlouisfed.org").length, 5);
console.log("calendar: ok");
