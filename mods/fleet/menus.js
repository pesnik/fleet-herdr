// What there is to do with a session, an account, a computer, and in general: the rows of the
// menus. `p` is the panel. What Fleet has questions about (moving work, signing in) opens a tab
// with the same command one would type, and Fleet asks there; nothing is agreed to here.
//
// A row is { label, icon, hint, checked, act } or, with more rows behind it, { label, icon, more }.
// line: a line above it. head: only a title. `act` gets the panel's own cx.

import * as m from "./model.js";

const there = (machine) => (machine ? ["--on", machine] : []);
const place = (machine) => ({ label: machine ?? "This computer", icon: machine ? "server" : "monitor" });
const rows = (...list) => list.flat(Infinity).filter(Boolean);

export function sessionRows(p, s) {
  const others = m.targets(s, p.data.accounts, p.data.picks), folder = s.machine ? null : s.cwd;
  const as = (fresh) => others.map((a) => ({ label: a.name, icon: "user", hint: m.roomWords(a, Date.now()),
    act: () => p.tab(["continue", s.id, "--as", a.id, ...(fresh ? ["--fresh"] : []), ...there(s.machine)], { folder }) }));
  const places = [null, ...p.data.machines.filter((c) => c.name).map((c) => c.name)].filter((name) => name !== s.machine);
  return rows(
    p.way(s) && { label: p.way(s), icon: "terminal", act: () => p.show(s) },
    others.length > 0 && { label: "Continue as", icon: "forward", more: () => rows(
      { head: "Starts new there, with a short brief" }, as(true),
      // The other agents can't take a whole conversation along.
      s.agent === "claude-code" && { label: "Whole conversation", icon: "layers", hint: "costs more", line: true, more: () => as(false) }) },
    places.length > 0 && { label: "Continue on", icon: "server", more: () => places.map((name) => ({ ...place(name),
      act: () => p.tab(["move", s.id, `--to=${name ?? "here"}`, ...there(s.machine)]) })) },
    { label: "Copy its id", icon: "copy", line: true, act: (cx) => cx.write_to_clipboard(s.id) },
  );
}

const POLICY = { ok: "Whenever it has room", ask: "Only after asking me", never: "Never" };

export function accountRows(p, a) {
  const agent = p.data.agents[a.agent] ?? "its agent", policy = p.data.picks[a.id]?.policy ?? "ok";
  const run = (machine) => p.tab(["run", a.id, ...there(machine)]);
  const login = (h) => p.tab(["homes", "login", h.id, ...there(h.machine)]);
  const mine = (label, yours) => ({ label, checked: a.yours === yours,
    act: (cx) => p.change(cx, ["accounts", "mine", "--yes", ...(yours ? [] : ["--no"]), a.id]) });
  return rows(
    { label: "New work…", icon: "plus", act: () => p.start({ account: a.id }) },
    a.machines.length > 1 ? { label: `Open ${agent} on`, icon: "terminal", more: () => a.machines.map((c) => ({ ...place(c), act: () => run(c) })) }
      : { label: `Open ${agent}`, icon: "terminal", hint: a.machines[0], act: () => run(a.machines[0]) },
    { label: "Rename…", icon: "square-pen", line: true, act: () => p.rename(a) },
    { label: "Fleet may suggest it", icon: "circle-check", more: () => Object.entries(POLICY).map(([key, label]) => ({ label, checked: key === policy,
      act: (cx) => p.change(cx, ["accounts", "policy", a.id, key]) })) },
    a.shared && { label: "Its organization", icon: "user", more: () => [
      { head: "Who can look into what runs there?" }, mine("Only I run it", true), mine("Others run it too", false)] },
    a.homes.length > 1 ? { label: "Sign in again in", icon: "forward", line: true, more: () => a.homes.map((h) => ({ label: h.label, icon: "folder", hint: h.machine, act: () => login(h) })) }
      : a.homes.length > 0 && { label: "Sign in again", icon: "forward", line: true, hint: a.homes[0].machine, act: () => login(a.homes[0]) },
  );
}

export function machineRows(p, c) {
  const change = (what) => (cx) => p.change(cx, ["machines", what, c.name]);
  return rows(
    c.name && { label: "Open a terminal there", icon: "terminal", act: () => p.go(c) },
    { label: `New work ${c.name ? "there" : "here"}…`, icon: "plus", act: () => p.start({ machine: c.name }) },
    { label: "Add an account…", icon: "user", act: () => p.addAccount(c.name) },
    c.out.length > 0 && { label: "Not signed in", icon: "folder", hint: String(c.out.length), more: () => [
      { head: "Sign in again in" }, ...c.out.map((h) => ({ label: h.label, icon: "folder", act: () => p.tab(["homes", "login", h.id, ...there(c.name)]) }))] },
    c.name && [
      { label: "Ask it again now", icon: "refresh", line: true, act: change("check") },
      (c.fleet || c.state === "no_fleet") && { label: c.fleet ? "Update Fleet there" : "Install Fleet there", icon: "plus", hint: c.fleet, act: () => p.tab(["machines", "install", c.name]) },
      { label: "Pause it", icon: "pause", act: change("pause") },
      { label: "Remove it…", icon: "x", act: () => p.remove(c) }],
  );
}

export function allRows(p) {
  const { found, paused, sessionsAt } = p.data, open = p.stands() === "open";
  return rows(
    { label: "New work…", icon: "plus", act: () => p.start() },
    { label: "Find a session…", icon: "search", act: () => p.find() },
    { label: "Recent conversations…", icon: "clock", act: () => p.recent() },
    { label: "Token usage…", icon: "chart", act: () => p.usage() },
    { label: "Ask Fleet…", icon: "ask", act: () => p.talk() },
    { label: "Add an account…", icon: "user", line: true, act: () => p.addAccount(null) },
    { label: "Add a computer…", icon: "server", act: () => p.addMachine() },
    paused.map((name) => ({ label: `Resume ${name}`, icon: "play", act: (cx) => p.change(cx, ["machines", "resume", name]) })),
    found > 0 && { label: "Folders Fleet found", icon: "folder-plus", hint: String(found), more: async () => {
      const homes = (await p.ask(["homes", "--json"])).filter((h) => h.status === "proposed" && !h.machine);
      const follow = (label, what) => ({ label, icon: "folder-plus", act: (cx) => p.change(cx, ["homes", "adopt", ...what]) });
      return rows({ head: "Fleet only reads the ones you follow" }, homes.map((h) => ({ ...follow(h.label, [h.id]), hint: p.data.agents[h.agent] })),
        homes.length > 1 && { ...follow("Follow them all", ["--all"]), line: true });
    } },
    { label: "Set up Fleet for your agents…", icon: "settings", act: () => p.tab(["setup"]) },
    { label: "Read it all again", icon: "refresh", line: true, hint: sessionsAt ? `${m.short(Date.now() - sessionsAt)} old` : null, act: (cx) => p.read(cx, true) },
    { label: open ? "Fold to a strip" : "Open the panel", icon: "fold", act: () => p.fold() },
    { label: "Hide the panel", icon: "panel-right", act: () => p.hide() },
  );
}
