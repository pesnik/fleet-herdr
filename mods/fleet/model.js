// What the panel shows and offers, worked out from Fleet's answers.
// Nothing in here draws or talks to Herdr, so `node --test` covers it.

/** This mod's folder. Whoever installs the mod under another name rewrites this path, as Herdr does
 *  when it duplicates one, so everything that needs the mod's name takes it from here. */
export const HERE = "mods/fleet/";
export const MOD = HERE.split("/")[1];

/** A limit read longer ago than this is shown as old. Fleet's app reads them every few
 *  minutes in the background, and the panel asks for what it read. */
export const OLD = 600_000;

/** A computer that answered longer ago than this may be different by now, as Fleet sees it. */
export const LATE = 300_000;

/** From this many tokens on a conversation is long: each reply reads all of it again, so a new
 *  task is better off in a new session. `fleet here` starts to say so at about the same size. */
export const LONG = 150_000;

/** Idle for longer than this, a session stands folded with the others like it. */
export const QUIET = 3_600_000;

/** So many sessions of an account show, and so many that were found; a line stands for the rest.
 *  Not only to keep it short: Herdr stops a drawing after 50 ms, and rows are what takes the time. */
export const SHOWN = 8, FOUND = 20;

const time = (t) => Date.parse(t ?? "") || null;
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const text = (s) => (typeof s === "string" && s.trim() ? s.trim() : null);
const folder = (path) => text(String(path ?? "").split(/[\\/]/).filter(Boolean).pop());

/** The sessions Fleet lists, with only what the panel needs. */
export function readSessions(list) {
  return (list ?? []).map((s) => ({
    key: `${s.machine ?? ""}/${s.session_id}`,
    id: s.session_id,
    agent: s.agent ?? null,
    pane: s.pane?.id ? { mux: s.pane.mux, id: s.pane.id } : null,
    name: text(s.name) ?? folder(s.cwd) ?? "untitled",
    project: text(s.project?.name),
    cwd: s.cwd ?? "",
    account: s.account ?? null,
    accountName: text(s.account_name),
    machine: s.machine ?? null,
    status: s.status ?? "unknown",
    since: time(s.status_updated_at),
    // Another computer's session, as it was when that computer last answered.
    asOf: time(s.as_of),
    limit: text(s.limit_name),
    resets: time(s.limit_resets_at),
    tokens: s.context_tokens ?? null, // how large its conversation is, if Fleet knows
    pid: s.machine ? null : (s.pid ?? null),
  }));
}

/** The accounts Fleet knows and their limits. `at`: when Fleet answered. */
export function readAccounts(status, at) {
  return (status?.accounts ?? []).map((a) => ({
    id: a.account,
    agent: a.agent ?? null,
    name: text(a.label) ?? text(a.name) ?? a.account,
    plan: text(a.plan),
    // Whether the person alone runs its organization; null when Fleet doesn't know, or there is none.
    yours: a.yours ?? null,
    shared: String(a.account).split(":").length > 2, // it is in an organization
    signedIn: (a.homes_now ?? []).length > 0,
    homes: (a.homes_now ?? []).map((h) => ({ id: h.id, label: h.label ?? h.id, machine: h.machine ?? null })),
    // The computers it is signed in on, null for this one.
    machines: [...new Set((a.homes_now ?? []).map((h) => h.machine ?? null))],
    limits: (a.limits ?? []).map((l) => ({
      name: text(l.name) ?? l.native_kind ?? "limit",
      used: l.percent ?? null,
      resets: time(l.resets_at),
      resetPassed: Boolean(l.reset_passed),
      readAt: at - (l.age_secs ?? 0) * 1000,
    })),
  }));
}

/** The computers Fleet knows, this one (without a name) first, or none if there is only this one.
 *  A paused one stays out of every list, as in Fleet. */
export function readMachines(list) {
  const all = (list ?? []).filter((c) => c.state !== "paused").map((c) => ({
    name: c.here ? null : c.name,
    state: c.state ?? "never",
    problem: text(c.problem) && problem(c.problem),
    seen: time(c.last_seen),
    load: c.load ?? null,
    cores: c.cores ?? null,
    rooms: { memory: c.memory ?? null, disk: c.disk ?? null }, // from Fleet 0.12.0 there
    fleet: c.outdated ? text(c.fleet) : null, // Fleet's version there, if it is an older one
    tmux: c.tmux ?? null,
    out: (c.not_signed_in ?? []).map((h) => ({ id: h.id, label: h.label ?? h.id })), // folders nobody is signed in to
  }));
  return all.some((c) => c.name) ? all : [];
}

/** How busy a computer was when it last answered, in the words of Fleet's own window, and as a
 *  part to draw. Null when it doesn't answer, or didn't say. */
export function load(machine, now) {
  if (!(machine.cores > 0) || machine.load == null || !["ok", "late"].includes(machine.state)) return null;
  const share = machine.load / machine.cores;
  return {
    used: Math.min(100, share * 100),
    words: share < 0.25 ? "idle" : share < 0.6 ? "has room" : share < 1 ? "busy" : "overloaded",
    level: share < 1 ? "ok" : "low", // never "full": it still works, only slower
    old: now - (machine.seen ?? 0) > LATE,
  };
}

/** From this much on, memory or a disk is short enough to say so without being asked. */
const SHORT = 90;

/** How much memory and disk a computer has left, each as a part to draw, with its words. What it
 *  didn't say isn't there, nor what it said before it stopped answering. */
export function rooms(machine, now) {
  if (!["ok", "late"].includes(machine.state)) return [];
  // Memory is counted in 1024s and a disk in 1000s, as systems show them.
  return [["memory", 1024], ["disk", 1000]].flatMap(([what, step]) => {
    const { total, free } = machine.rooms[what] ?? {};
    if (!(total > 0) || !(free >= 0 && free <= total)) return [];
    const used = 100 * (total - free) / total;
    return [{ what, used, percent: Math.round(used), level: used < SHORT ? "ok" : "low", old: now - (machine.seen ?? 0) > LATE,
      words: `${size(free, step)} of ${size(total, step)} free` }];
  });
}

function size(bytes, step) {
  const gb = bytes / step ** 3;
  return gb >= step ? `${(gb / step).toFixed(1)} TB` : `${gb < 10 ? gb.toFixed(1) : Math.round(gb)} GB`;
}

/** What to say about a computer with no load to show. */
export function silence(machine, now) {
  const since = machine.seen ? ` for ${short(now - machine.seen)}` : " yet";
  return { ok: "answers", late: "not asked lately", never: "not asked yet", needs_login: "you need to log in",
    no_fleet: "Fleet isn't there", bad_answer: "its answer is unclear" }[machine.state] ?? `no answer${since}`;
}

export const needsYou = (s) => !s.asOf && (s.status === "waiting" || (s.status === "limited" && !s.waits));
export const works = (s) => !s.asOf && ["working", "busy"].includes(s.status);

/** Its turn is over, but a command it started still runs: often only one that waits for something. */
export const runs = (s) => !s.asOf && s.status === "shell";

export const isLong = (s) => s.tokens >= LONG;
const isQuiet = (s, now) => !s.asOf && s.status === "idle" && s.since != null && now - s.since > QUIET;

/** What one can narrow the sessions down to. */
export const KINDS = { working: ["Working", works], running: ["Command runs", runs], idle: ["Idle", (s) => !s.asOf && s.status === "idle"], long: ["Long", isLong] };

/** The sessions with every typed word in their name, project, folder, account, agent, computer or id;
 *  kind: one of KINDS; machine: only there, null for this computer. Who needs someone comes first. */
export function find(sessions, accounts, { like = "", kind = null, machine } = {}) {
  const words = like.toLowerCase().split(/\s+/).filter(Boolean), names = new Map(accounts.map((a) => [a.id, a.name]));
  const rank = (s) => (needsYou(s) ? 0 : works(s) ? 1 : runs(s) ? 2 : 3);
  return sessions.filter((s) => {
    if ((machine !== undefined && s.machine !== machine) || (kind && !KINDS[kind][1](s))) return false;
    const all = [s.name, s.project, s.cwd, names.get(s.account) ?? s.accountName, s.agent, s.machine ?? "this computer", s.id].join(" ").toLowerCase();
    return words.every((w) => all.includes(w));
  }).sort((a, b) => rank(a) - rank(b) || (b.since ?? 0) - (a.since ?? 0));
}

/** How much of a limit is used now, or null when nobody knows (never read, or reset since). */
export function room(limit, now) {
  if (limit.used == null || limit.resetPassed || (limit.resets && limit.resets <= now)) return null;
  const used = Math.min(100, Math.max(0, limit.used));
  return {
    used,
    // To show: only a limit that is reached says 100; at 99.7 there is still a little left.
    percent: used >= 100 ? 100 : Math.min(99, Math.round(used)),
    level: used >= 100 ? "full" : used >= 80 ? "low" : "ok",
    old: now - limit.readAt > OLD,
  };
}

/** The limit that will stop this account first, with its room. Null when none is known. */
export function tightest(account, now) {
  let found = null;
  for (const limit of account?.limits ?? []) {
    const r = room(limit, now);
    if (r && (!found || r.used > found.room.used)) found = { limit, room: r };
  }
  return found;
}

/** How much room an account has, in words for a menu. */
export function roomWords(account, now) {
  const tight = tightest(account, now);
  if (!tight) return "room unknown";
  if (tight.room.level !== "full") return `${tight.room.percent}% used`;
  return tight.limit.resets > now ? `full, back in ${duration(tight.limit.resets - now)}` : "at its limit";
}

/** What `fleet pick` says about each account: how Fleet may suggest it, and which one is next
 *  for its agent, where there is more than one to choose from. */
export function readPicks(list) {
  const picks = {}, next = {}, many = {};
  (list ?? []).forEach((p, at) => {
    const reason = text(p.reason);
    picks[p.account] = { at, reason, verdict: p.verdict, next: false,
      policy: p.verdict === "never" ? "never" : p.verdict === "ask_first" || reason?.includes("ask before") ? "ask" : "ok" };
    if (p.verdict !== "not_signed_in") many[p.agent] = (many[p.agent] ?? 0) + 1;
    if (p.verdict === "use") next[p.agent] ??= p.account;
  });
  for (const [agent, account] of Object.entries(next)) picks[account].next = many[agent] > 1;
  return picks;
}

/** Who could go on with a session: the other accounts of its agent that are signed in on its
 *  computer, in the order Fleet would pick them. */
export function targets(s, accounts, picks) {
  const at = (a) => picks[a.id]?.at ?? Infinity;
  return accounts.filter((a) => a.id !== s.account && a.agent === s.agent && a.machines.includes(s.machine))
    .sort((a, b) => at(a) - at(b) || a.name.localeCompare(b.name));
}

/** What Fleet suggests (`fleet stuck`). Its steps come as commands; only the kinds the panel knows
 *  go through, as arguments for Fleet. `quiet`: nothing to answer, so no terminal. */
export function readSteps(stuck) {
  return (stuck?.suggestions ?? []).map((s) => ({
    id: s.id, what: s.situation, key: s.session_id ? `${s.machine ?? ""}/${s.session_id}` : null,
    title: text(s.title) ?? "untitled", why: text(s.why) ?? "", cwd: s.machine ? null : text(s.cwd),
    choices: (s.choices ?? []).flatMap((c) => {
      if (c.step === "wait") return [{ label: c.label, args: ["stuck", "--dismiss", s.id], quiet: true }];
      const [program, verb] = c.command ?? [];
      return c.step === "move" && program === "fleet" && verb === "continue" ? [{ label: c.label, args: c.command.slice(1), quiet: false }] : [];
    }),
  }));
}

/** The sessions with Fleet's step for each. One at a limit that Fleet was asked about and has no
 *  step for was put off: the person said they wait. */
export function withSteps(sessions, steps, asked) {
  const by = new Map(steps.map((x) => [x.key, x])), knew = new Set(asked);
  return sessions.map((s) => ({ ...s, step: by.get(s.key) ?? null,
    waits: s.status === "limited" && s.resets != null && knew.has(s.key) && !by.has(s.key) }));
}

/** Suggestions about no session that needs someone: little room left, or a limit that is over. */
export const asides = (steps) => steps.filter((x) => x.what === "running_low" || x.what === "can_go_on");

/** Can Fleet show a session's screen here? It must run in something that lets it. */
export function showable(s, version) {
  if (s.asOf) return false;
  if (s.machine) return true; // Fleet looks there, and says so if it can't
  return s.pane?.mux === "tmux" || (Boolean(s.pane) && atLeast(version, SHOWS_PANES));
}

/** From this Fleet on, `fleet show` opens panes of herdr too, and `fleet continue` needs no account. */
export const SHOWS_PANES = "0.11.0";
export function atLeast(version, wanted) {
  const [a, b] = [version ?? "0", wanted].map((v) => v.split(".").map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < b.length; i++) if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i];
  return true;
}

/** From this Fleet on, `sessions --recent --anywhere` asks the other computers too. */
export const ASKS_ANYWHERE = "0.12.0";

/** The computers that Fleet's list came without, from what it said beside it. */
export const without = (said) => [...said.matchAll(/^fleet: without ([^\s:]+): /gm)].map((found) => found[1]);

/** Two lists of recent conversations as one, the newest first; b knows better. */
export const together = (a, b) => [...new Map([...a, ...b].map((c) => [c.key, c])).values()].sort((x, y) => (y.at ?? 0) - (x.at ?? 0));

/** Recent conversations, running or ended. */
export function readRecent(list) {
  return (list ?? []).map((c) => ({ id: c.session_id, key: `${c.machine ?? ""}/${c.session_id}`, title: text(c.title) ?? "untitled", agent: c.agent ?? null,
    project: folder(c.project), cwd: text(c.project), account: c.account ?? null, accountName: text(c.account_name), alive: Boolean(c.alive), ended: !c.alive,
    at: time(c.last_ts), machine: c.machine ?? null }));
}

/** Opens an ended conversation again where it was. On another computer Fleet wants its account named,
 *  and here too before SHOWS_PANES. */
export const again = (c, version) => ["continue", c.id, ...((!c.machine && atLeast(version, SHOWS_PANES)) || !c.account ? [] : ["--as", c.account]),
  ...(c.machine ? ["--on", c.machine] : [])];

/** Projects Fleet has seen work in, the last used one first. */
export function readProjects(list) {
  return (list ?? []).map((p) => ({ key: p.key, name: text(p.name) ?? p.key, working: p.working ?? 0, at: time(p.last_used) }))
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
}

/** Where Fleet would start work (`fleet where`), the best place first. */
export function readSpots(where) {
  return (where?.spots ?? []).map((s) => {
    const why = (s.why ?? []).map(String), load = why.find((w) => /^(idle|has room|busy|overloaded):/.test(w));
    return { machine: s.machine ?? null, account: s.account, agent: s.agent ?? null, name: text(s.name) ?? s.account, verdict: s.verdict,
      theirs: s.yours === false, background: Boolean(s.background), load: load?.split(":")[0] ?? null, why,
      folders: (s.folders ?? []).map((f) => ({ path: f.path, branch: text(f.branch), working: f.working ?? 0 })) };
  });
}

/** What someone typed as a task, as one line that is no flag: it goes through a terminal, where a
 *  line break would press Enter. */
export const asLine = (task) => task.replace(/[\s\p{Cc}]+/gu, " ").replace(/^[- ]+/, "").trim().slice(0, 8000);

/** Names for accounts, as typed ("work, personal"), in Fleet's words ("codex:work"). */
export const asNames = (typed, agent) => typed.split(",").map((n) => n.trim()).filter(Boolean).map((n) => `${agent}:${n}`);

/** A computer to add, as typed (a name from the ssh config, or user@host), as arguments. */
export function asMachine(typed) {
  const said = typed.trim(), name = said.split("@").pop().replace(/[^\w.-]/g, "-").replace(/^-+/, "");
  return name === said ? [name] : [`--ssh=${said}`, name];
}

/** Usage by day with the days nothing happened, oldest first. */
export function readDays(rows, count, now) {
  const by = new Map((rows ?? []).map((r) => [r.key, r]));
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(now); // by the calendar: a day is not always 24 hours
    d.setDate(d.getDate() - (count - 1 - i));
    const key = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    return { key, requests: by.get(key)?.requests ?? 0, output: by.get(key)?.output_tokens ?? 0 };
  });
}

/** 950, 1.2K, 34M: as Fleet's own window writes large numbers. */
export function num(n) {
  for (const [size, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (n >= size) return `${(n / size).toFixed(n >= 100 * size ? 0 : 1)}${unit}`;
  return String(n ?? 0);
}

/** When this account was last read, if that is too long ago to rely on; else null. */
export function oldReading(account, now) {
  const at = Math.min(...(account?.limits ?? []).filter((l) => room(l, now)?.old).map((l) => l.readAt));
  return Number.isFinite(at) ? at : null;
}

/** A model's own limit ("weekly (opus)") says something only once that model was used. */
export const shownLimits = (account) => (account?.limits ?? []).filter((l) => !/\(.+\)$/.test(l.name) || l.used > 0);

/** Everything in the order the panel shows it. */
export function arrange(sessions, accounts, now) {
  const known = new Map(accounts.map((a) => [a.id, a]));
  const recent = (a, b) => (b.since ?? 0) - (a.since ?? 0);
  const needs = sessions.filter(needsYou)
    .sort((a, b) => (b.status === "waiting") - (a.status === "waiting") || recent(a, b));

  const groups = new Map();
  for (const s of sessions) {
    const id = s.account ?? "";
    if (!groups.has(id)) {
      const account = known.get(id) ?? null;
      groups.set(id, { id, account, name: account?.name ?? s.accountName ?? "Unknown account", count: 0, rows: [] });
    }
    const g = groups.get(id);
    g.count += 1;
    if (!needsYou(s)) g.rows.push(s);
  }
  for (const g of groups.values()) {
    g.rows.sort((a, b) => works(b) - works(a) || runs(b) - runs(a) || recent(a, b));
    // What a line stands for: those idle for long, and what is too many. For a single one that
    // would save no room.
    const awake = g.rows.filter((s) => !isQuiet(s, now)), quiet = g.rows.filter((s) => isQuiet(s, now));
    const rest = [...awake.slice(SHOWN), ...quiet];
    g.rest = rest.length > 1 ? rest : [];
    if (g.rest.length) g.rows = awake.slice(0, SHOWN);
  }

  // The account that runs out first comes first; one whose room is unknown comes last.
  const used = (a) => tightest(a, now)?.room.used ?? -1;
  const inUse = [...groups.values()]
    .sort((a, b) => used(b.account) - used(a.account) || a.name.localeCompare(b.name));
  // Among the others the one with the most room is the one to start work on.
  const free = (a) => 100 - (tightest(a, now)?.room.used ?? 101);
  const others = accounts.filter((a) => a.signedIn && !groups.has(a.id))
    .sort((a, b) => free(b) - free(a) || a.name.localeCompare(b.name));
  return { needs, inUse, others, working: sessions.filter(works).length, count: sessions.length };
}

/** The line that stands for the rest of an account's sessions. */
export function restWords(rest, now) {
  const busy = rest.filter(works).length;
  if (rest.every((s) => isQuiet(s, now))) return `${rest.length} idle for over an hour`;
  return `${rest.length} more${busy ? `, ${busy} working` : ""}`;
}

/** From the start of one reading to the next, by how long Fleet took to answer: 15 seconds, or
 *  longer when it is slow, so that asking doesn't keep the computer busy. */
export const pause = (took) => Math.min(120_000, Math.max(15_000, 20 * took));

/** How the panel stands, by its width: open, folded to a strip (as Herdr's own sidebar, which also
 *  folds when its edge is dragged this far), or put away, with only an edge to bring it back by. */
export const STRIP = 56, EDGE = 12;
export const stands = (px) => (px < (EDGE + STRIP) / 2 ? "edge" : px < 160 ? "strip" : "open");

/** The panel's block in a Herdr layout, if it stands in a row and so has a width to fold. */
export function ownBlock(node) {
  for (const child of node?.children ?? []) {
    if (child.content?.mod === MOD) return node.type === "row" && child.size?.px ? child : null;
    const found = ownBlock(child);
    if (found) return found;
  }
  return null;
}

/** The margin Herdr's layouts leave right of the work, if the panel stands beside it: the edge of a
 *  panel that is put away takes its place, so that nothing but a margin stays. */
export function marginBeside(node) {
  const at = (node?.children ?? []).findIndex((child) => child.content?.mod === MOD);
  if (at > 0) return findNode(node.children[at - 1], "sheet-right-margin");
  for (const child of at < 0 ? node?.children ?? [] : []) {
    const found = marginBeside(child);
    if (found) return found;
  }
  return null;
}

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

/** An account's name on the folded panel, where few letters fit: all of a short one, else the
 *  word that tells it from the others ("personal" of "acme-personal" if there is an "acme"). */
export function brief(name, all = []) {
  const words = (n) => n.split(" · ")[0].split(/[\s._-]+/).filter(Boolean);
  const mine = words(name);
  if (mine.length < 2 || mine.join(" ").length <= 8) return name.split(" · ")[0];
  const others = new Set(all.filter((n) => n !== name).flatMap(words));
  return mine.find((w) => !others.has(w)) ?? mine[0];
}

/** The terminal of another computer's session in this window, if Herdr shows that computer too. */
export function farTerminal(s, addresses) {
  if (!s.machine || s.pane?.mux !== "hc") return null;
  const own = `${s.machine}/${s.pane.id}`.toLowerCase();
  return addresses.find((a) => a.toLowerCase() === own) ?? null;
}

/** Which Herdr terminal each session on this computer runs in. `ps` is the output of
 *  `ps -axo pid=,ppid=`, `roots` a Map from a terminal's process id to its address. */
export function findTerminals(sessions, ps, roots) {
  const parent = new Map();
  for (const line of ps.split("\n")) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (pid) parent.set(pid, ppid);
  }
  const found = {};
  for (const s of sessions) {
    for (let pid = s.pid, steps = 0; pid > 1 && steps < 64; pid = parent.get(pid), steps++) {
      if (roots.has(pid)) { found[s.key] = roots.get(pid); break; }
    }
  }
  return found;
}

/** Herdr hears from an agent in its own terminals at once, Fleet's list can be a minute old:
 *  takes Herdr's word. A session stopped at a limit stays so until it works again. */
export function withLive(s, agent) {
  const status = { working: "working", blocked: "waiting", done: "idle", idle: "idle" }[agent?.status];
  if (!status || status === s.status || (status === "working" && works(s))) return s;
  if (s.status === "limited" && status !== "working") return s;
  // While a command still runs, Herdr goes on saying "working" from before the turn ended, or "done".
  if (s.status === "shell" && (status === "idle" || (status === "working" && !(agent.since > s.since)))) return s;
  return { ...s, status, since: agent.since ?? null };
}

/** "40s", "5m", "3h 2m", "2d 4h", as Fleet's own app writes it. */
export function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

/** One unit, for a narrow column: "<1m", "5m", "3h", "2d". */
export function short(ms) {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  return m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

/** Why Fleet gave no answer, in a line for a person; never with an email address in it. */
export function problem(error) {
  const line = String(error?.message ?? error).split("\n").map((l) => l.trim()).filter(Boolean)[0] ?? "";
  const late = /took longer than (\d+ ?m?s)\b/.exec(line);
  if (late) return `No answer in ${late[1]}`;
  return line.replace(/^(`herdr\.\w+`|Error|fleet|ssh): */i, "").replace(/[^\s@]+@[^\s@]+/g, "•••") || "It gave no reason";
}

/** Did a program fail to start because it isn't there? */
export const notThere = (why) => /no such file|not found|cannot find|can't find|not installed|os error 2\b/i.test(why);
