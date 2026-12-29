import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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

test("how much memory and disk a computer has left, and nothing that can't be true", () => {
  const GB = 1024 ** 3, rooms = (more) => m.rooms(m.readMachines([machine("build", more)])[0], NOW);
  const [memory, disk] = rooms({ memory: { total: 32 * GB, free: 8 * GB }, disk: { total: 2e12, free: 5.5e9 } });
  assert.deepEqual([memory.what, memory.percent, memory.level, memory.words], ["memory", 75, "ok", "8.0 GB of 32 GB free"]);
  assert.deepEqual([disk.what, disk.level, disk.words], ["disk", "low", "5.5 GB of 2.0 TB free"]);
  assert.deepEqual(rooms({}), [], "a Fleet from before it said so");
  assert.deepEqual(rooms({ memory: { total: 0, free: 0 }, disk: { total: 5, free: 9 } }), []);
  assert.deepEqual(rooms({ state: "unreachable", disk: { total: 9, free: 5 } }), []);
  assert.equal(rooms({ last_seen: ago(6), disk: { total: 9, free: 5 } })[0].old, true);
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

test("a turn that is over doesn't count as work while a command of it still runs", () => {
  const v = read([session("waits for a command", { status: "shell" }), session("busy", { status: "working" }), session("idle")], []);
  assert.equal(v.working, 1);
  assert.deepEqual(v.inUse[0].rows.map((s) => s.name), ["busy", "waits for a command", "idle"]);
  // Herdr's "working" is from before the turn ended, unless it is newer than what Fleet says.
  const [s] = m.readSessions([session("s", { status: "shell", status_updated_at: ago(10) })]);
  assert.equal(m.withLive(s, { status: "working", since: NOW - 60 * 60000 }).status, "shell");
  assert.equal(m.withLive(s, { status: "working", since: null }).status, "shell");
  assert.equal(m.withLive(s, { status: "done", since: NOW }).status, "shell");
  assert.equal(m.withLive(s, { status: "working", since: NOW }).status, "working");
  assert.equal(m.withLive(s, { status: "blocked", since: NOW }).status, "waiting");
});

test("sessions idle for over an hour stand together, but a single one stays where it is", () => {
  const words = (g) => m.restWords(g.rest, NOW);
  const old = (id) => session(id, { status_updated_at: ago(61) });
  const [g] = read([old("1"), old("2"), session("new"), session("busy", { status: "working", status_updated_at: ago(300) }),
    session("asks", { status: "waiting", status_updated_at: ago(300) })], []).inUse;
  assert.deepEqual([g.rows.map((s) => s.name), g.rest.map((s) => s.name), g.count], [["busy", "new"], ["1", "2"], 5]);
  assert.equal(words(g), "2 idle for over an hour");
  const [one] = read([old("1"), session("new")], []).inUse;
  assert.deepEqual([one.rows.length, one.rest.length], [2, 0]);

  const busy = (n) => Array.from({ length: n }, (_, i) => session(`w${i}`, { status: "working" }));
  const [many] = read([...busy(10), session("new"), old("1")], []).inUse;
  assert.deepEqual([many.rows.length, many.rest.length, words(many)], [m.SHOWN, 4, "4 more, 2 working"]);
  const [nine] = read(busy(m.SHOWN + 1), []).inUse;
  assert.deepEqual([nine.rows.length, nine.rest.length], [9, 0]);
});

test("a session is found by any of its words, a kind and a computer", () => {
  const list = m.readSessions([session("Fix the cart", { status: "working" }), session("Load test", { machine: "build", account: "a2", context_tokens: 150_000 }),
    session("Ask me", { status: "waiting", context_tokens: 149_999 }), session("Watch", { status: "shell", project: null, cwd: "/w/api" })]);
  const accounts = m.readAccounts({ accounts: [account("a1", "home", []), account("a2", "acme", [])] }, NOW);
  const found = (want) => m.find(list, accounts, want).map((s) => s.name);
  assert.deepEqual(found({}), ["Ask me", "Fix the cart", "Watch", "Load test"]);
  assert.deepEqual(found({ like: " CART  shop " }), ["Fix the cart"]);
  assert.deepEqual(found({ like: "acme" }), ["Load test"], "by its account's name");
  assert.deepEqual(found({ like: "api" }), ["Watch"], "by its folder");
  assert.deepEqual(found({ machine: "build" }), ["Load test"]);
  assert.deepEqual(found({ machine: null, kind: "idle" }), []);
  assert.deepEqual(["working", "running", "idle", "long"].map((kind) => found({ kind })), [["Fix the cart"], ["Watch"], ["Load test"], ["Load test"]]);
  assert.deepEqual(found({ like: "nothing" }), []);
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

test("how the panel stands: folded is what Herdr's sidebar calls folded, and it can be put away", () => {
  assert.deepEqual([12, 33, 34, 56, 159, 160, 320].map(m.stands), ["edge", "edge", "strip", "strip", "strip", "open", "open"]);
});

test("the edge takes the place of the margin beside it, and of no other", () => {
  const margin = { id: "sheet-right-margin", size: { px: 8 } }, fleet = { id: "f", content: { mod: "fleet" } };
  const work = { id: "work", children: [{ id: "sheet" }, margin] };
  assert.equal(m.marginBeside({ type: "row", children: [{ id: "sidebar" }, work, fleet] }), margin);
  assert.equal(m.marginBeside({ type: "column", children: [{ type: "row", children: [work, fleet] }, { id: "foot" }] }), margin);
  assert.equal(m.marginBeside({ type: "row", children: [fleet, work] }), null, "the panel is on its other side");
  assert.equal(m.marginBeside({ type: "row", children: [work, { id: "notes" }, fleet] }), null, "something is between them");
  assert.equal(m.marginBeside(null), null);
});

test("an account's name on the folded panel", () => {
  const all = ["acme", "acme-personal", "globex-work", "globex-spare", "Initech Labs · 1f3c", "openai · 9b2e", "my own", "a-b", ""];
  assert.deepEqual(all.map((n) => m.brief(n, all)), ["acme", "personal", "work", "spare", "Initech", "openai", "my own", "a-b", ""]);
  assert.equal(m.brief("acme-personal", ["acme-personal"]), "acme"); // nothing to tell it from
  assert.equal(m.brief("acme-personal", ["acme", "personal", "acme-personal"]), "acme"); // no word of its own
});

const at = (list) => m.readSessions(list);

test("a session stopped at a limit that was put off no longer needs anyone", () => {
  const list = at([session("1", { status: "limited", limit_resets_at: later(60) }), session("2", { status: "limited", limit_resets_at: later(60) }),
    session("new", { status: "limited", limit_resets_at: later(60) }), session("odd", { status: "limited" }), session("asks", { status: "waiting" })]);
  const steps = m.readSteps({ suggestions: [{ id: "s1", situation: "stopped", session_id: "1", title: "one", why: "It is full.", choices: [
    { step: "move", label: "Move to spare", command: ["fleet", "continue", "1", "--as", "spare", "--fresh"] }, { step: "wait", label: "Wait 1h" },
    { step: "move", label: "odd", command: ["rm", "-rf", "x"] }, { step: "show", label: "Show me" }] }] });
  assert.deepEqual(steps[0].choices, [{ label: "Move to spare", args: ["continue", "1", "--as", "spare", "--fresh"], quiet: false },
    { label: "Wait 1h", args: ["stuck", "--dismiss", "s1"], quiet: true }]);
  // Fleet was asked about 1, 2 and odd; "new" came after that.
  const seen = m.withSteps(list, steps, ["/1", "/2", "/odd"]);
  assert.deepEqual(seen.filter(m.needsYou).map((s) => s.name), ["1", "new", "odd", "asks"]);
  assert.equal(seen[0].step, steps[0]);
});

test("the next account to use, for each agent that has a choice", () => {
  const picks = m.readPicks([{ account: "a", agent: "x", verdict: "ask_first", reason: "week 1% used" }, { account: "b", agent: "x", verdict: "use", reason: "week 5% used" },
    { account: "c", agent: "x", verdict: "never" }, { account: "only", agent: "y", verdict: "use" }, { account: "out", agent: "y", verdict: "not_signed_in" }]);
  assert.deepEqual(Object.entries(picks).filter(([, p]) => p.next).map(([a]) => a), ["b"]);
  assert.deepEqual(["a", "b", "c"].map((a) => picks[a].policy), ["ask", "ok", "never"]);
  assert.deepEqual(m.readPicks(null), {});
});

test("who can go on with a session: its agent's other accounts, on its computer", () => {
  const here = { id: "h", label: ".x" }, there = { id: "t", label: ".x", machine: "m" };
  const accounts = m.readAccounts({ accounts: [account("a1", "own", [], { agent: "x", homes_now: [here] }), account("full", "full", [], { agent: "x", homes_now: [here] }),
    account("free", "free", [], { agent: "x", homes_now: [here, there] }), account("far", "far", [], { agent: "x", homes_now: [there] }),
    account("else", "else", [], { agent: "y", homes_now: [here] })] }, NOW);
  const picks = m.readPicks([{ account: "free", agent: "x", verdict: "use" }, { account: "full", agent: "x", verdict: "blocked" }]);
  const names = (more) => m.targets(at([session("1", { agent: "x", ...more })])[0], accounts, picks).map((a) => a.name);
  assert.deepEqual(names({}), ["free", "full"]);
  assert.deepEqual(names({ machine: "m" }), ["free", "far"]);
});

test("a screen is only offered where Fleet can show it", () => {
  const can = (more, version) => m.showable(at([session("1", more)])[0], version);
  assert.equal(can({}, "0.12.0"), false, "in a terminal of its own");
  assert.equal(can({ pane: { mux: "tmux", id: "%1" } }, "0.8.0"), true);
  assert.deepEqual([null, "0.10.9", "0.11.0", "1.0"].map((v) => can({ pane: { mux: "herdr", id: "w1:p1" } }, v)), [false, false, true, true]);
  assert.equal(can({ machine: "m" }, "0.8.0"), true);
  assert.equal(can({ machine: "m", as_of: ago(9) }, "0.11.0"), false);
});

test("another computer's session is found if Herdr shows that computer as well", () => {
  const [s] = at([session("1", { machine: "Build", pane: { mux: "hc", id: "t3" } })]);
  assert.equal(m.farTerminal(s, ["t3", "build/t3"]), "build/t3");
  assert.equal(m.farTerminal(s, ["t3"]), null);
  assert.equal(m.farTerminal(at([session("1", { pane: { mux: "hc", id: "t3" } })])[0], ["t3"]), null, "here its process says more");
});

test("a task becomes one line that is no flag", () => {
  assert.equal(m.asLine("  --fix it\n\tthen \u001b[31mtest\r\n"), "fix it then [31mtest");
  assert.equal(m.asLine(" - \n"), "");
  assert.deepEqual(m.asNames("work, , personal ", "codex"), ["codex:work", "codex:personal"]);
});

test("the best places for new work, with what is known about them", () => {
  const [a, b] = m.readSpots({ spots: [{ account: "a", name: "work", verdict: "use", yours: false, background: true, machine: "build", why: ["the code is here", "idle: load 0.2 on 8 cores"],
    folders: [{ path: "/w/shop", branch: "main", working: 1 }] }, { account: "b", why: [] }] });
  assert.deepEqual([a.load, a.theirs, a.machine, a.folders[0].branch], ["idle", true, "build", "main"]);
  assert.deepEqual([b.load, b.theirs, b.name, b.folders], [null, false, "b", []]);
});

test("usage by day includes the days without any", () => {
  const days = m.readDays([{ key: "2029-12-30", requests: 4, output_tokens: 9 }], 3, new Date(2030, 0, 1, 0, 30).getTime());
  assert.deepEqual(days.map((d) => [d.key, d.requests]), [["2029-12-30", 4], ["2029-12-31", 0], ["2030-01-01", 0]]);
  assert.deepEqual([0, 950, 1234, 123456, 45_600_000, 2.1e9].map(m.num), ["0", "950", "1.2K", "123K", "45.6M", "2.1B"]);
});

test("room in words for a menu", () => {
  const words = (...l) => m.roomWords(m.readAccounts({ accounts: [account("a", "a", l)] }, NOW)[0], NOW);
  assert.equal(words(limit("5-hour", 10), limit("weekly", 39)), "39% used");
  assert.equal(words(limit("weekly", 100)), "full, back in 1h 30m");
  assert.equal(words(limit("weekly", 100, { resets_at: null })), "at its limit");
  assert.equal(words(), "room unknown");
});

test("an ended conversation opens again where it was, also with an older Fleet", () => {
  const [c, odd] = m.readRecent([{ session_id: "1", account: "a", alive: false }, { session_id: "2" }]);
  assert.equal(c.ended, true);
  assert.deepEqual(m.again(c, "0.11.0"), ["continue", "1"]);
  assert.deepEqual(m.again(c, "0.10.0"), ["continue", "1", "--as", "a"]);
  assert.deepEqual(m.again(odd, null), ["continue", "2"], "Fleet says what is missing");
});

test("on another computer it opens there, as the account it had", () => {
  const [c, odd] = m.readRecent([{ session_id: "1", account: "a", machine: "build" }, { session_id: "2", machine: "build" }]);
  assert.deepEqual([c.key, c.machine], ["build/1", "build"]);
  assert.deepEqual(m.again(c, "0.12.0"), ["continue", "1", "--as", "a", "--on", "build"]);
  assert.deepEqual(m.again(odd, "0.12.0"), ["continue", "2", "--on", "build"], "Fleet says what is missing");
});

test("recent conversations of all computers are one list, and who is missing is known", () => {
  const read = (...list) => m.readRecent(list.map(([session_id, at, more]) => ({ session_id, last_ts: ago(at), ...more })));
  const all = m.together(read(["old", 90], ["a", 5]), read(["a", 1, { title: "Now named" }], ["a", 3, { machine: "build" }]));
  assert.deepEqual(all.map((c) => [c.key, c.title]), [["/a", "Now named"], ["build/a", "untitled"], ["/old", "untitled"]]);
  assert.deepEqual(m.without("fleet: without build: ssh: connect to host x: timed out\nfleet: .a: odd\nfleet: without lab-2: no\n"), ["build", "lab-2"]);
  assert.deepEqual(m.without(""), []);
});

test("projects: the last used one first", () => {
  assert.deepEqual(m.readProjects([{ key: "a", last_used: ago(9) }, { key: "b", name: "shop", last_used: ago(2), working: 1 }, { key: "c" }]).map((p) => [p.name, p.working]), [["shop", 1], ["a", 0], ["c", 0]]);
});

test("a computer to add is a name ssh knows, or an address that gets a name", () => {
  assert.deepEqual(m.asMachine(" build "), ["build"]);
  assert.deepEqual(m.asMachine("ann@build.example.com"), ["--ssh=ann@build.example.com", "build.example.com"]);
  assert.deepEqual(m.asMachine("-oProxyCommand=x"), ["--ssh=-oProxyCommand=x", "oProxyCommand-x"], "never a flag of its own");
});

test("recent conversations keep going without a title or a folder", () => {
  const [c] = m.readRecent([{ session_id: "1", title: null, project: "/w/shop", last_ts: ago(3), alive: true }]);
  assert.deepEqual([c.title, c.project, c.alive, c.at], ["untitled", "shop", true, NOW - 180000]);
});

test("installed under another name, only its path and the palette's commands need that name", () => {
  const mod = new URL("../mods/fleet/", import.meta.url), read = (f) => readFileSync(new URL(f, mod), "utf8");
  const named = readdirSync(mod).filter((f) => f.endsWith(".js")).flatMap((f) => (read(f).match(/mods\/fleet\b|\bmod\b[^,\n]*"fleet"|["'`]fleet\.\w/g) ?? []).map((x) => `${f}: ${x}`));
  assert.deepEqual(named, ["model.js: mods/fleet"]);
  assert.equal(m.MOD, "fleet");
  const { title, palette } = JSON.parse(read("mod.json"));
  assert.equal(title, "Fleet");
  assert.ok(palette.every((p) => p.command.startsWith(`${m.MOD}.`)));
});
