import assert from "node:assert/strict";
import test from "node:test";
import { accountRows, allRows, machineRows, sessionRows } from "../mods/fleet/menus.js";
import { readAccounts, readMachines, readPicks, readSessions } from "../mods/fleet/model.js";

const NOW = Date.now();
const home = (id, machine) => ({ id: `/h/.${id}`, label: `~/.${id}`, ...(machine ? { machine } : {}) });

// A panel that writes down what it is asked to do.
function panel(more = {}) {
  const did = [], say = (what) => (...args) => { did.push([what, ...args.filter((a) => a !== CX && !a?.folder && a?.folder !== null)]); if (what === "tab") p.folder = args[1]?.folder; };
  const p = { did, data: {
    accounts: readAccounts({ accounts: [
      { account: "p:one:org", name: "one", agent: "claude-code", homes_now: [home("one"), home("one", "build")], limits: [] },
      { account: "p:two:org", name: "two", agent: "claude-code", homes_now: [home("two")], limits: [], yours: true },
      { account: "k:three", name: "three", agent: "codex", homes_now: [home("three")], limits: [] }] }, NOW),
    picks: readPicks([{ account: "p:two:org", agent: "claude-code", verdict: "never" }]), agents: { "claude-code": "Claude Code", codex: "Codex" },
    machines: readMachines([{ name: "this computer", here: true }, { name: "build", state: "ok", fleet: "0.8.0", outdated: true }, { name: "bare", state: "no_fleet" }]), found: 0, paused: [], ...more },
  way: () => null, stands: () => "open", ask: async () => [], tab: say("tab"), change: say("change"), start: say("start"), show: say("show"), go: say("go"),
  rename: say("rename"), addAccount: say("addAccount"), addMachine: say("addMachine"), remove: say("remove"), recent: say("recent"), find: say("find"), read: say("read"), usage: say("usage"), talk: say("talk"), fold: say("fold"), hide: say("hide") };
  return p;
}
const CX = { copied: null, write_to_clipboard(text) { this.copied = text; } };
const labels = (rows) => rows.map((r) => r.label ?? `(${r.head})`);

// Follows labels through the menus, and does what the last one says.
async function choose(p, rows, ...path) {
  for (const label of path) {
    const row = rows.find((r) => r.label === label);
    assert.ok(row, `no "${label}" in ${labels(rows)}`);
    if (!row.more) row.act(CX);
    else rows = await row.more();
  }
  return p.did.pop();
}
const session = (more) => readSessions([{ session_id: "s1", name: "a", agent: "claude-code", account: "p:one:org", status: "idle", cwd: "/w/shop", ...more }])[0];

test("a session goes on as another account of its agent: with a brief, or with all of it", async () => {
  const p = panel(), rows = sessionRows(p, session());
  assert.deepEqual(await choose(p, rows, "Continue as", "two"), ["tab", ["continue", "s1", "--as", "p:two:org", "--fresh"]]);
  assert.equal(p.folder, "/w/shop", "Herdr shows the files of its project");
  assert.deepEqual(await choose(p, rows, "Continue as", "Whole conversation", "two"), ["tab", ["continue", "s1", "--as", "p:two:org"]]);
  // Codex can't take a conversation along, and no other account of its agent is there.
  assert.ok(!labels(sessionRows(p, session({ agent: "codex", account: "k:three" }))).includes("Continue as"));
});

test("a session goes on on another computer, from wherever it is", async () => {
  const p = panel();
  assert.deepEqual(await choose(p, sessionRows(p, session()), "Continue on", "build"), ["tab", ["move", "s1", "--to=build"]]);
  const far = sessionRows(p, session({ machine: "build", account: "x" }));
  assert.deepEqual(await choose(p, far, "Continue on", "This computer"), ["tab", ["move", "s1", "--to=here", "--on", "build"]]);
  assert.deepEqual(await choose(p, far, "Continue as", "one"), ["tab", ["continue", "s1", "--as", "p:one:org", "--fresh", "--on", "build"]]);
  assert.equal(p.folder, null, "that folder is not on this computer");
  await choose(p, far, "Copy its id");
  assert.equal(CX.copied, "s1");
});

test("an account opens where it is signed in, and small changes need no tab", async () => {
  const p = panel(), [one, two, three] = p.data.accounts, rows = accountRows(p, one);
  assert.deepEqual(await choose(p, rows, "Open Claude Code on", "build"), ["tab", ["run", "p:one:org", "--on", "build"]]);
  assert.deepEqual(await choose(p, accountRows(p, two), "Open Claude Code"), ["tab", ["run", "p:two:org"]]);
  assert.deepEqual(await choose(p, rows, "Fleet may suggest it", "Never"), ["change", ["accounts", "policy", "p:one:org", "never"]]);
  assert.deepEqual(await choose(p, rows, "Its organization", "Only I run it"), ["change", ["accounts", "mine", "--yes", "p:one:org"]]);
  assert.deepEqual(await choose(p, rows, "Its organization", "Others run it too"), ["change", ["accounts", "mine", "--yes", "--no", "p:one:org"]]);
  assert.deepEqual(await choose(p, rows, "Sign in again in", "~/.one"), ["tab", ["homes", "login", "/h/.one"]]);
  assert.deepEqual(await choose(p, accountRows(p, three), "Sign in again"), ["tab", ["homes", "login", "/h/.three"]]);
  assert.ok(!labels(accountRows(p, three)).includes("Its organization"), "it has none");
});

test("a menu says how things are now", async () => {
  const p = panel(), rows = accountRows(p, p.data.accounts[1]);
  const checked = async (label) => (await rows.find((r) => r.label === label).more()).filter((r) => r.checked).map((r) => r.label);
  assert.deepEqual(await checked("Fleet may suggest it"), ["Never"]);
  assert.deepEqual(await checked("Its organization"), ["Only I run it"]);
});

test("a computer's menu fits what is known about it", async () => {
  const p = panel(), [here, build, bare] = p.data.machines;
  assert.deepEqual(labels(machineRows(p, here)), ["New work here…", "Add an account…"]);
  assert.deepEqual(await choose(p, machineRows(p, build), "Update Fleet there"), ["tab", ["machines", "install", "build"]]);
  assert.deepEqual(await choose(p, machineRows(p, bare), "Install Fleet there"), ["tab", ["machines", "install", "bare"]]);
  assert.deepEqual(await choose(p, machineRows(p, build), "Pause it"), ["change", ["machines", "pause", "build"]]);
  assert.deepEqual((await choose(p, machineRows(p, build), "Remove it…"))[0], "remove", "asks first");
  assert.ok(!labels(machineRows(p, build)).includes("Not signed in"));
  const out = [{ id: "claude-code:/h/.a", label: ".a" }], [mac, far] = readMachines([{ name: "this computer", here: true, not_signed_in: out }, { name: "build", state: "ok", not_signed_in: out }]);
  assert.deepEqual(await choose(p, machineRows(p, far), "Not signed in", ".a"), ["tab", ["homes", "login", "claude-code:/h/.a", "--on", "build"]]);
  assert.deepEqual(await choose(p, machineRows(p, mac), "Not signed in", ".a"), ["tab", ["homes", "login", "claude-code:/h/.a"]]);
});

test("folders are followed one by one or all, and a paused computer goes on", async () => {
  const p = panel({ found: 2, paused: ["attic"] });
  p.ask = async () => [{ id: "/h/.a", label: "~/.a", agent: "codex", status: "proposed" }, { id: "/h/.b", label: "~/.b", agent: "codex", status: "proposed" },
    { id: "/h/.c", label: "~/.c", agent: "codex", status: "followed" }, { id: "/h/.d", label: "~/.d", agent: "codex", status: "proposed", machine: "build" }];
  assert.deepEqual(labels(await allRows(p).find((r) => r.label === "Folders Fleet found").more()), ["(Fleet only reads the ones you follow)", "~/.a", "~/.b", "Follow them all"]);
  assert.deepEqual(await choose(p, allRows(p), "Folders Fleet found", "~/.b"), ["change", ["homes", "adopt", "/h/.b"]]);
  assert.deepEqual(await choose(p, allRows(p), "Folders Fleet found", "Follow them all"), ["change", ["homes", "adopt", "--all"]]);
  assert.deepEqual(await choose(p, allRows(p), "Resume attic"), ["change", ["machines", "resume", "attic"]]);
  assert.ok(!labels(allRows(panel())).includes("Folders Fleet found"));
});

test("reading it all again is in the menu, with how old it is", async () => {
  const p = panel({ sessionsAt: Date.now() - 180_000 }), row = allRows(p).find((r) => r.label === "Read it all again");
  assert.equal(row.hint, "3m old");
  assert.deepEqual(await choose(p, allRows(p), "Read it all again"), ["read", true]);
});

test("nothing that moves work or signs in is agreed to beforehand", async () => {
  const p = panel(), all = [];
  const walk = async (rows) => { for (const r of rows) if (r.more) await walk(await r.more()); else r.act?.(CX); };
  await walk([...sessionRows(p, session()), ...accountRows(p, p.data.accounts[0]), ...machineRows(p, p.data.machines[1]), ...allRows(p)]);
  for (const [what, args] of p.did) if (what === "tab") all.push(args), assert.ok(!args.includes("--yes"), args.join(" "));
  assert.ok(all.length > 8);
});
