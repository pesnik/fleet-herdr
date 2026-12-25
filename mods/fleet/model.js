// What the panel shows, worked out from `fleet sessions`, `fleet status` and `fleet machines`.
// Nothing in here draws or talks to Herdr, so `node --test` covers it.

/** A limit read longer ago than this is shown as old. Fleet's app reads them every few
 *  minutes in the background, and the panel asks for what it read. */
export const OLD = 600_000;

/** A computer that answered longer ago than this may be different by now, as Fleet sees it. */
export const LATE = 300_000;

const time = (t) => Date.parse(t ?? "") || null;
const text = (s) => (typeof s === "string" && s.trim() ? s.trim() : null);
const folder = (path) => text(String(path ?? "").split(/[\\/]/).filter(Boolean).pop());

/** The sessions Fleet lists, with only what the panel needs. */
export function readSessions(list) {
  return (list ?? []).map((s) => ({
    key: `${s.machine ?? ""}/${s.session_id}`,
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
    pid: s.machine ? null : (s.pid ?? null),
  }));
}

/** The accounts Fleet knows and their limits. `at`: when Fleet answered. */
export function readAccounts(status, at) {
  return (status?.accounts ?? []).map((a) => ({
    id: a.account,
    name: text(a.label) ?? text(a.name) ?? a.account,
    plan: text(a.plan),
    signedIn: (a.homes_now ?? []).length > 0,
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
    fleet: c.outdated ? text(c.fleet) : null, // Fleet's version there, if it is an older one
    tmux: c.tmux ?? null,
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

/** What to say about a computer with no load to show. */
export function silence(machine, now) {
  const since = machine.seen ? ` for ${short(now - machine.seen)}` : " yet";
  return { ok: "answers", late: "not asked lately", never: "not asked yet", needs_login: "you need to log in",
    no_fleet: "Fleet isn't there", bad_answer: "its answer is unclear" }[machine.state] ?? `no answer${since}`;
}

export const needsYou = (s) => !s.asOf && (s.status === "waiting" || s.status === "limited");
export const works = (s) => !s.asOf && ["working", "busy", "shell"].includes(s.status);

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
  for (const g of groups.values()) g.rows.sort((a, b) => works(b) - works(a) || recent(a, b));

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

/** From the start of one reading to the next, by how long Fleet took to answer: 15 seconds, or
 *  longer when it is slow, so that asking doesn't keep the computer busy. */
export const pause = (took) => Math.min(120_000, Math.max(15_000, 20 * took));

/** The folded panel's width, and what counts as folded: as in Herdr's own sidebar, which
 *  also folds when its edge is dragged this far. */
export const STRIP = 56;
export const isStrip = (px) => px < 160;

/** The panel's block in a Herdr layout, if it stands in a row and so has a width to fold. */
export function ownBlock(node) {
  for (const child of node?.children ?? []) {
    if (child.content?.mod === "fleet") return node.type === "row" && child.size?.px ? child : null;
    const found = ownBlock(child);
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
