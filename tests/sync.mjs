import assert from "node:assert/strict";
import { merge, same } from "../dist/sync.js";

const ledger = (...trades) => ({ version: 1, trades, accounts: [], events: [] });
const t = (id, note = "") => ({ id, note });
const ids = (result) => result.ledger.trades.map((r) => r.id + r.note).sort();

// first connection with records on both sides keeps all of them
assert.deepEqual(ids(merge(ledger(), ledger(t("a")), ledger(t("b")))), ["a", "b"]);
// each device added one record
assert.deepEqual(ids(merge(ledger(t("a")), ledger(t("a"), t("b")), ledger(t("a"), t("c")))), ["a", "b", "c"]);
// a one-sided edit wins, in either direction
assert.deepEqual(ids(merge(ledger(t("a")), ledger(t("a", "x")), ledger(t("a")))), ["ax"]);
assert.deepEqual(ids(merge(ledger(t("a")), ledger(t("a")), ledger(t("a", "y")))), ["ay"]);
// both edited: the cloud stays and the clash is reported
const clash = merge(ledger(t("a")), ledger(t("a", "x")), ledger(t("a", "y")));
assert.deepEqual([ids(clash), clash.conflicts], [["ay"], 1]);
// a record removed on one side (account rename) stays removed
assert.deepEqual(ids(merge(ledger(t("a"), t("b")), ledger(t("a")), ledger(t("a"), t("b")))), ["a"]);
assert.ok(same(ledger(t("a"), t("b")), ledger(t("b"), t("a"))));
console.log("sync merge: ok");
