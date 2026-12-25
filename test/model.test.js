import assert from "node:assert/strict";
import { test } from "node:test";
import * as m from "../mods/fleet/model.js";

const NOW = Date.parse("2030-01-01T12:00:00Z");
const ago = (minutes) => new Date(NOW - minutes * 60000).toISOString();
const later = (minutes) => new Date(NOW + minutes * 60000).toISOString();
const session = (id, more = {}) => ({ session_id: id, account: "a1", account_name: "work", cwd: "/w/shop",
  name: id, project: { name: "shop" }, status: "idle", status_updated_at: ago(5), pid: 100, ...more });
const limit = (name, percent, more = {}) => ({ name, percent, resets_at: later(90), reset_passed: false, age_secs: 60, ...more });
const account = (id, name, limits, more = {}) => ({ account: id, name, homes_now: [{ id: "h" }], limits, ...more });
const read = (sessions, accounts) =>
  m.arrange(m.readSessions(sessions), m.readAccounts({ accounts }, NOW), NOW);
const room = (l) => m.room(m.readAccounts({ accounts: [account("a", "a", [l])] }, NOW)[0].limits[0], NOW);

test("what needs the person comes first, a question before a limit, and once", () => {
  const v = read([session("idle"), session("limit", { status: "limited" }), session("asks", { status: "waiting" }),
    session("busy", { status: "working" })], []);
  assert.deepEqual(v.needs.map((s) => s.name), ["asks", "limit"]);
  assert.deepEqual(v.inUse[0].rows.map((s) => s.name), ["busy", "idle"]);
  assert.equal(v.inUse[0].count, 4);
  assert.equal(v.working, 1);
});

test("a computer that stopped answering can't need anyone, or be at work", () => {
  const v = read([session("then", { status: "waiting", machine: "m", as_of: ago(30) }),
    session("busy then", { status: "working", machine: "m", as_of: ago(30) })], []);
  assert.equal(v.needs.length, 0);
  assert.equal(v.working, 0);
});

test("the account that runs out first is on top, one with unknown room last", () => {
  const v = read([session("1", { account: "roomy" }), session("2", { account: "tight" }), session("3", { account: "dark" })],
    [account("roomy", "roomy", [limit("weekly", 10)]), account("dark", "dark", []),
      account("tight", "tight", [limit("5-hour", 5), limit("weekly", 85)])]);
  assert.deepEqual(v.inUse.map((g) => g.name), ["tight", "roomy", "dark"]);
});

test("other accounts: signed in only, the most room first", () => {
  const v = read([session("1", { account: "used" })], [
    account("used", "used", []), account("half", "half", [limit("weekly", 50)]), account("free", "free", [limit("weekly", 2)]),
    account("dark", "dark", []), account("full", "full", [limit("weekly", 100)]),
    account("gone", "gone", [limit("weekly", 0)], { homes_now: [] })]);
  assert.deepEqual(v.others.map((a) => a.name), ["free", "half", "full", "dark"]);
});

test("a session without a known account is still listed", () => {
  const v = read([session("1", { account: null, account_name: null })], []);
  assert.equal(v.inUse[0].name, "Unknown account");
  assert.equal(v.inUse[0].rows.length, 1);
});

const machine = (name, more = {}) => ({ name, state: "ok", last_seen: ago(1), load: 2, cores: 8, ...more });

test("computers: this one first, a paused one not at all, and nothing if there is only this one", () => {
  const list = [machine("this computer", { here: true }), machine("build"), machine("away", { state: "paused" })];
  assert.deepEqual(m.readMachines(list).map((c) => c.name), [null, "build"]);
  assert.deepEqual(m.readMachines(list.slice(0, 1)), []);
  assert.deepEqual(m.readMachines(undefined), []);
});

test("how busy a computer is, in Fleet's words; overloaded isn't red, since it still works", () => {
  const load = (l, more) => m.load(m.readMachines([machine("build", { load: l, ...more })])[0], NOW);
  assert.deepEqual([0, 1.9, 2, 4.7, 4.8, 7.9, 8, 40].map((l) => load(l).words),
    ["idle", "idle", "has room", "has room", "busy", "busy", "overloaded", "overloaded"]);
  assert.deepEqual([7.9, 8].map((l) => load(l).level), ["ok", "low"]);
  assert.equal(load(40).used, 100);
  assert.equal(load(2).old, false);
  assert.equal(load(2, { last_seen: ago(6) }).old, true);
  assert.equal(load(null), null);
  assert.equal(load(2, { cores: 0 }), null);
});

test("a computer that doesn't answer says so instead of an old load", () => {
  const c = (state, more) => m.readMachines([machine("build", { state, ...more })])[0];
  assert.equal(m.load(c("unreachable"), NOW), null);
  assert.equal(m.silence(c("unreachable", { last_seen: ago(200) }), NOW), "no answer for 3h");
  assert.equal(m.silence(c("unreachable", { last_seen: null }), NOW), "no answer yet");
  assert.equal(m.silence(c("needs_login"), NOW), "you need to log in");
  assert.equal(m.silence(c("a state from a newer Fleet"), NOW), "no answer for 1m");
  assert.equal(c("unreachable", { problem: "ssh: connect to host build port 22: Operation timed out" }).problem, "connect to host build port 22: Operation timed out");
  assert.equal(c("needs_login", { problem: "ann@build.example: Permission denied (publickey)." }).problem, "••• Permission denied (publickey).");
});

test("an account knows the computers it is signed in on", () => {
  const [a] = m.readAccounts({ accounts: [account("a", "a", [], { homes_now: [{ id: "1" }, { id: "2", machine: "build" }, { id: "3", machine: "build" }] })] }, NOW);
  assert.deepEqual(a.machines, [null, "build"]);
});

test("only a limit that is reached says 100%", () => {
  assert.equal(room(limit("w", 70)).percent, 70);
  assert.equal(room(limit("w", 99.8)).percent, 99);
  assert.equal(room(limit("w", 100)).percent, 100);
  assert.equal(room(limit("w", 104)).percent, 100);
  assert.deepEqual([0, 79.9, 80, 99.9, 100].map((p) => room(limit("w", p)).level), ["ok", "ok", "low", "low", "full"]);
});

test("a number that no longer holds is not shown as one", () => {
  assert.equal(room(limit("w", 70, { reset_passed: true })), null);
  assert.equal(room(limit("w", 70, { resets_at: ago(1) })), null, "reset since Fleet answered");
  assert.equal(room(limit("w", null)), null);
  assert.equal(room(limit("w", 70, { age_secs: 599 })).old, false);
  assert.equal(room(limit("w", 70, { age_secs: 601 })).old, true);
  assert.equal(room(limit("w", 70, { resets_at: null })).percent, 70, "a limit without a reset time still counts");
});

test("an account says how old its numbers are only when they are old", () => {
  const at = (...ages) => m.oldReading(m.readAccounts({ accounts: [account("a", "a", ages.map((s) => limit("w", 5, { age_secs: s })))] }, NOW)[0], NOW);
  assert.equal(at(10, 599), null);
  assert.equal(at(), null);
  assert.equal(at(10, 900, 700), NOW - 900_000);
  assert.equal(m.oldReading(null, NOW), null, "an account Fleet doesn't know");
});

test("a model's own limit shows once the model was used", () => {
  const [a] = m.readAccounts({ accounts: [account("a", "a", [limit("weekly", 0), limit("weekly (opus)", 0), limit("weekly (sonnet)", 3)])] }, NOW);
  assert.deepEqual(m.shownLimits(a).map((l) => l.name), ["weekly", "weekly (sonnet)"]);
});

test("a session is found in the terminal its process started from", () => {
  const list = m.readSessions([session("in", { pid: 30 }), session("direct", { pid: 10 }), session("out", { pid: 40 }),
    session("away", { pid: 30, machine: "m" }), session("nopid", { pid: null })]);
  const ps = "   10     1\n   20    10\n   30    20\n   40     1\n";
  assert.deepEqual(m.findTerminals(list, ps, new Map([[10, "t3"]])), { "/in": "t3", "/direct": "t3" });
});

test("a loop in the process list ends", () => {
  assert.deepEqual(m.findTerminals(m.readSessions([session("x", { pid: 5 })]), "5 6\n6 5\n", new Map()), {});
});

test("Herdr's live status wins, but not over a limit", () => {
  const [idle, limited, shell] = m.readSessions([session("a"), session("b", { status: "limited" }), session("c", { status: "shell" })]);
  assert.equal(m.withLive(idle, { status: "blocked", since: 7 }).status, "waiting");
  assert.equal(m.withLive(idle, { status: "blocked", since: 7 }).since, 7);
  assert.equal(m.withLive(idle, { status: "done" }), idle);
  assert.equal(m.withLive(idle, undefined), idle);
  assert.equal(m.withLive(limited, { status: "idle" }), limited);
  assert.equal(m.withLive(limited, { status: "working" }).status, "working");
  assert.equal(m.withLive(shell, { status: "working" }), shell);
});

test("names fall back to the folder, and rows survive missing fields", () => {
  const [a, b] = m.readSessions([session("x", { name: "  ", cwd: "/w/blog/" }), { session_id: "y" }]);
  assert.equal(a.name, "blog");
  assert.equal(b.name, "untitled");
  assert.equal(m.arrange([a, b], m.readAccounts({}, NOW), NOW).count, 2);
});

test("durations", () => {
  assert.deepEqual([40e3, 5 * 60e3, 182 * 60e3, 52 * 3600e3, -5].map(m.duration), ["40s", "5m", "3h 2m", "2d 4h", "0s"]);
  assert.deepEqual([10e3, 5 * 60e3, 182 * 60e3, 52 * 3600e3].map(m.short), ["<1m", "5m", "3h", "2d"]);
});

test("a problem is one line without an email address", () => {
  assert.equal(m.problem(new Error("fleet: can't read ann@example.com\nmore")), "can't read •••");
  assert.equal(m.problem(""), "It gave no reason");
});

test("Herdr's own words for a missing and a slow program are understood", () => {
  // As Herdr 0.1.21 says them.
  const missing = m.problem(new Error("`herdr.exec`: cannot run fleet: No such file or directory (os error 2)"));
  assert.equal(m.notThere(missing), true);
  assert.equal(m.problem(new Error("`herdr.exec`: fleet took longer than 90 s and was stopped")), "No answer in 90 s");
  assert.equal(m.notThere("No answer in 90 s"), false);
  assert.equal(m.notThere(m.problem("fleet: the database is locked")), false);
});

test("a quick Fleet is asked every 15 seconds, a slow one less often", () => {
  assert.deepEqual([0, 200, 750, 3_000, 90_000].map(m.pause), [15_000, 15_000, 15_000, 60_000, 120_000]);
});

test("the panel finds its own block, and only where it has a width to fold", () => {
  const mine = { id: "b1", type: "block", size: { px: 320 }, content: { mod: "fleet" } };
  const other = { id: "main", type: "block", content: { tab: "active" } };
  const row = (...children) => ({ type: "row", children });
  assert.equal(m.ownBlock(row(other, mine)), mine);
  assert.equal(m.ownBlock(row(other, { type: "column", children: [row(other), row(mine)] })), mine);
  assert.equal(m.ownBlock(row(other, { type: "column", children: [mine] })), null); // px is its height there
  assert.equal(m.ownBlock(row(other, { ...mine, size: { weight: 1 } })), null);
  assert.equal(m.ownBlock(row(other)), null);
  assert.equal(m.ownBlock(null), null);
});

test("folded is what Herdr's sidebar calls folded", () => {
  assert.deepEqual([m.STRIP, 159, 160, 320].map(m.isStrip), [true, true, false, false]);
});

test("an account's name on the folded panel", () => {
  const all = ["acme", "acme-personal", "globex-work", "globex-spare", "Initech Labs · 1f3c", "openai · 9b2e", "my own", "a-b", ""];
  assert.deepEqual(all.map((n) => m.brief(n, all)), ["acme", "personal", "work", "spare", "Initech", "openai", "my own", "a-b", ""]);
  assert.equal(m.brief("acme-personal", ["acme-personal"]), "acme"); // nothing to tell it from
  assert.equal(m.brief("acme-personal", ["acme", "personal", "acme-personal"]), "acme"); // no word of its own
});
