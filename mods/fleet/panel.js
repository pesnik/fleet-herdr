// The panel: what needs you, then every account with how much of its limits is used and the
// sessions using it, and the computers Fleet knows. What it shows it only reads. What it offers is
// Fleet's own commands: small changes to Fleet's list run as they are, and everything with a
// question to it opens in a tab, where Fleet asks.

import { PathBuilder, div } from "gpui-kit";
import { HoverCard, Input, InputState, h_flex, v_flex } from "gpui-base";
import { agents, checking, exec, home, layout, machines, notify, panes, props, run, settings, shared, spaces, terminals, theme, window } from "herdr";
import { bar, button, heading, icon, iconButton, level, note, plural, spinner, tilde } from "./look.js";
import { accountRows, allRows, machineRows, sessionRows } from "./menus.js";
import * as m from "./model.js";
import { Desk, failed, open } from "./open.js";

// Sessions are read as often as m.pause says, limits less often: they move slowly. All of it
// only while someone can see the window.
const ACCOUNTS_EVERY = 120_000;
const MACHINES_EVERY = 60_000;
const STALE = 180_000;
const NARROW = 270; // px; below it a row keeps its name and a limit its number
const WIDTH = 320; // as in mod.json, until the panel had another
const FORM = 3; // of what is kept from the last reading

const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);
const tall = () => globalThis.window.viewport_size().height / (settings().zoom || 1); // the window
const picture = (c) => icon(c.name ? "server" : "monitor");

// For each layout: the width to open at again, and how the panel stood before it was put away.
const kept = (what) => localStorage.getItem(`${what} ${shared("layout")}`);
const keep = (what, value) => { if (kept(what) !== String(value)) localStorage.setItem(`${what} ${shared("layout")}`, String(value)); };

// Part of a ring, clockwise from the top, as curves of a quarter at most (arc_to goes out of
// round when Herdr is zoomed). Places are shares of its box; the width of a line isn't zoomed.
const RING = 36, LINE = 3, OUT = (RING - LINE) / 2;
const place = (turn, along = 0) => [
  RING / 2 + OUT * Math.sin(turn) + along * Math.cos(turn),
  RING / 2 - OUT * Math.cos(turn) + along * Math.sin(turn)];
const arc = (part) => {
  const at = (turn, along) => place(turn, along).map((px) => `${(px / RING) * 100}%`);
  const pieces = Math.ceil(part * 4), step = (2 * Math.PI * part) / pieces, bend = OUT * (4 / 3) * Math.tan(step / 4);
  let path = PathBuilder.stroke(LINE * (settings().zoom || 1)).move_to(...at(0));
  for (let i = 0; i < pieces; i++) path = path.cubic_bezier_to(...at((i + 1) * step), ...at(i * step, bend), ...at((i + 1) * step, -bend));
  return path.build();
};

export class Panel extends Desk {
  init(_props, cx) {
    this.folded = new Set();
    this.unfolded = new Set(); // accounts of which all sessions show
    this.found = {};
    this.changing = this.next = this.nextVisit = 0;
    // The last reading, so the panel has something to show (with its age) while Fleet looks.
    try { this.data = JSON.parse(localStorage.getItem("last")); } catch { /* unreadable: read again */ }
    if (this.data?.form !== FORM) this.data = { form: FORM, sessions: null, sessionsAt: 0, accounts: [], accountsAt: 0, picks: {}, steps: [], asked: [], agents: {}, nameless: [], found: 0, machines: [], paused: [] };
    if (checking()) return;
    this.listen(cx, { fold: () => this.fold(), hide: () => this.hide(), new: () => this.start(), find: () => this.find(), recent: () => this.recent(), usage: () => this.usage(), ask: () => this.talk() });
    this.read(cx);
    this.visit(cx);
    cx.timer.every(5_000, (cx) => {
      if (!window()?.visible) return;
      if (Date.now() >= this.nextVisit) this.visit(cx);
      if (Date.now() >= this.next && !this.reading) this.read(cx);
      else if (Date.now() - this.drawn > 30_000) cx.notify(); // the ages
    });
  }

  // ---------------------------------------------------------------- asking Fleet

  // Opened from the Dock, Herdr may not see the folder Fleet was installed in, so the
  // panel also looks where Fleet's installers put it. `props.fleet` names it outright.
  async call(args, more) {
    const own = props()?.fleet;
    const places = own ? [own] : this.fleet ? [this.fleet]
      : ["fleet", `${home()}/.cargo/bin/fleet`, "/opt/homebrew/bin/fleet", "/usr/local/bin/fleet", `${home()}/.local/bin/fleet`];
    for (const fleet of places) {
      try {
        const r = await exec(fleet, args, { timeout: 90_000, ...more });
        this.fleet = fleet;
        this.missing = false;
        return r;
      } catch (e) {
        if (!m.notThere(m.problem(e))) throw e;
      }
    }
    this.fleet = null; // moved or removed: look everywhere again next time
    this.missing = true;
    throw new Error("fleet not found");
  }

  async ask(args, more) {
    return this.answer(await this.call(args, more));
  }

  answer(r) {
    if (r.code !== 0) throw new Error(m.problem(r.stderr));
    try { return JSON.parse(r.stdout); } catch { throw new Error("Its answer couldn't be read"); }
  }

  // asked: someone pressed the button, so the agents are asked for their limits again
  // (each agent's own usage command, no model call), as in Fleet's own app.
  read(cx, asked = false) {
    if (this.reading) { // one nobody asked for doesn't show, so a click then is for the next
      if (!asked) this.again ??= "soon";
      else if (!this.asked) this.asked = this.again = "asked";
      cx.notify();
      return;
    }
    this.reading = true;
    this.asked = asked;
    if (asked) cx.notify();
    cx.spawn(async (cx) => {
      const began = Date.now(), data = this.data;
      let answered = null;
      try {
        const due = asked || this.changed || Date.now() - data.accountsAt >= ACCOUNTS_EVERY;
        this.changed = false;
        data.sessions = m.readSessions(await this.ask(["sessions", "--json"]));
        data.sessionsAt = answered = Date.now();
        await this.locate();
        cx.notify();
        // What Fleet suggests, with the accounts or as soon as another session stopped at a limit.
        const stopped = data.sessions.filter((s) => s.status === "limited").map((s) => s.key);
        if (due || stopped.join() !== data.asked.join()) {
          const steps = await this.maybe(["stuck", "--json"]);
          if (steps) Object.assign(data, { steps: m.readSteps(steps), asked: stopped });
          cx.notify();
        }
        if (due) {
          const status = asked
            ? await this.ask(["status", "--json", "--refresh", "--max-age", "60"], { timeout: 180_000 })
            : await this.ask(["status", "--json"]);
          data.accountsAt = Date.now();
          Object.assign(data, { accounts: m.readAccounts(status, data.accountsAt), agents: status.agents ?? {}, nameless: status.per_provider_agents ?? [], found: status.proposed_homes ?? 0 });
          data.picks = m.readPicks(await this.maybe(["pick", "--anywhere", "--json"]));
          data.version = /\d+(\.\d+)+/.exec((await this.call(["--version"])).stdout)?.[0] ?? null;
          if (asked) this.visit(cx); // that asked the other computers too
        }
        this.error = null;
        try { localStorage.setItem("last", JSON.stringify(data)); } catch { /* only the next start is slower */ }
      } catch (e) {
        this.error = m.problem(e);
      }
      const again = this.again;
      this.reading = this.asked = false;
      this.again = null;
      this.next = began + m.pause((answered ?? Date.now()) - began);
      if (again) this.read(cx, again === "asked");
      cx.notify();
    });
  }

  // An answer the panel does without if this Fleet is too old to give it.
  async maybe(args) {
    try { return await this.ask(args); } catch { return null; }
  }

  // The other computers. Fleet asks each once a minute at most, whoever wants to know. That
  // takes as long as ssh does, so nothing else waits for it.
  visit(cx) {
    if (this.visiting) return;
    this.visiting = true;
    this.nextVisit = Date.now() + MACHINES_EVERY;
    cx.spawn(async (cx) => {
      try {
        await this.call(["machines", "check", "--due", "--json"]);
        const all = await this.ask(["machines", "--all", "--json"]);
        Object.assign(this.data, { machines: m.readMachines(all), paused: all.filter((c) => c.state === "paused").map((c) => c.name) });
      } catch { /* a Fleet from before it knew other computers; if there is none, read() says so */ }
      this.visiting = false;
      cx.notify();
    });
  }

  // Which of the sessions run in this window's terminals, to go there on a click.
  async locate() {
    const all = terminals(), here = all.filter((t) => t.pid && !t.address.includes("/"));
    const found = Object.fromEntries(this.data.sessions.map((s) => [s.key, m.farTerminal(s, all.map((t) => t.address))]).filter(([, at]) => at));
    try {
      const ps = here.length ? (await exec("ps", ["-axo", "pid=,ppid="])).stdout : "";
      Object.assign(found, m.findTerminals(this.data.sessions, ps, new Map(here.map((t) => [t.pid, t.address]))));
    } catch { /* no ps here: the rows just don't lead anywhere */ }
    this.found = found;
  }

  // ------------------------------------------------------- what a click or a menu does

  // A small change that Fleet makes without a question; then what the panel shows is read again.
  change(cx, args, done) {
    this.changing += 1;
    cx.spawn(async (cx) => {
      try {
        const r = await this.call(args, { timeout: 120_000 });
        if (r.code !== 0) throw new Error(r.stderr || r.stdout);
        done?.(r.stdout);
      } catch (e) { failed(e); }
      this.changing -= 1;
      this.changed = true;
      this.read(cx);
      if (args[0] === "machines") this.visiting ? this.nextVisit = 0 : this.visit(cx);
      cx.notify();
    });
  }

  // A tab of its own for what Fleet does together with the person: what it asks comes up there.
  // Always in a space on this computer, since this computer's Fleet runs in it. folder: whose files
  // Herdr shows beside it, if that is still there.
  async tab(args, { folder, ...more } = {}) {
    if (folder) try { await exec("true", [], { cwd: folder }); more.folder = folder; } catch { /* Fleet says so in the tab */ }
    this.next = Math.min(this.next, Date.now() + 5_000); // it soon shows here what came of it
    const argv = [this.fleet ?? "fleet", ...args];
    const here = spaces().filter((s) => !s.machine), space = here.find((s) => s.active) ?? here[0];
    if (space) run("tab.new", { space: space.id, argv, ...more });
    else run("space.new", { machine: "", argv, ...more });
  }

  // What a click on a session or conversation does, in words; null where it can't do anything.
  way(s) {
    if (s.ended) return "Open it again in a tab";
    if (this.found[s.key]) return "Go to it";
    return m.showable(s, this.data.version) ? "Show its screen in a tab" : null;
  }

  // To a session: its terminal in this window, or its screen in a tab here, again if there is one.
  show(s) {
    const folder = s.machine ? null : s.cwd;
    if (s.ended) return this.tab(m.again(s, this.data.version), { folder });
    const shown = (t) => t.argv?.includes("show") && t.argv.includes(s.id) && !panes().find((p) => p.terminal === t.address)?.program?.shell;
    const at = this.found[s.key] ?? panes().find((p) => terminals().some((t) => t.address === p.terminal && shown(t)))?.terminal;
    if (at) run("pane.focus", { terminal: at });
    else if (this.way(s)) this.tab(["show", s.id, ...(s.machine ? ["--on", s.machine] : [])], { name: s.name, folder });
  }

  // To another computer: into a space Herdr has there if it knows it too, else into a terminal
  // through Fleet, which knows the way. One that is open is shown again.
  go(c) {
    const same = (name) => name?.toLowerCase() === c.name.toLowerCase();
    const known = machines().find((x) => same(x.name));
    if (known) {
      const space = spaces().find((s) => s.machine === known.name);
      run(space ? "space.select" : "space.new", space ? { id: space.id } : { machine: known.name });
      return;
    }
    const argv = [this.fleet ?? "fleet", "machines", "shell", c.name];
    const space = spaces().find((s) => !s.machine && s.named && same(s.name));
    const open = space && panes().find((p) => space.tabs.some((tab) => tab.id === p.tab) && !p.program?.shell);
    if (open) run("pane.focus", { terminal: open.terminal });
    else if (space) run("tab.new", { space: space.id, argv });
    else run("space.new", { name: c.name, machine: "", argv });
  }

  step(cx, step, choice) {
    if (!choice.quiet) return this.tab(choice.args, { folder: step.cwd });
    this.data.steps = this.data.steps.filter((x) => x !== step);
    this.change(cx, choice.args);
  }

  start(want = {}) {
    open("start", { panel: this, want }, { kind: "dialog", width: 540 });
  }

  // A field over the list, and what it can be narrowed down to. Again: back to everything.
  find() {
    if (this.finding && this.stands() === "open") return this.endFind();
    if (this.stands() !== "open") this.stand("open");
    if (!this.finding) {
      const field = InputState.new({ placeholder: "Find by name, project, account, machine…" });
      const want = this.finding = { field, like: "", kind: null, machine: undefined, at: 0 };
      field.on("change", (_e, cx) => { want.like = field.value(); want.at = 0; cx.notify(); });
      field.on("submit", (_e, cx) => { const s = want.rows?.[want.at]; if (s && this.way(s)) { this.endFind(); this.show(s); } cx.notify(); });
    }
    this.finding.field.focus();
  }

  endFind() {
    this.finding?.field.blur();
    this.finding?.field.release();
    this.finding = null;
  }

  recent() {
    open("recent", { panel: this }, { kind: "dialog", width: 640 });
  }

  usage() {
    open("usage", { panel: this }, { kind: "dialog", width: 560 });
  }

  talk() {
    open("talk", { panel: this }, { kind: "dialog", width: 520 });
  }

  asking(about) {
    open("ask", { panel: this, ...about }, { kind: "dialog", width: 440 });
  }

  rename(a) {
    const far = a.machines.filter(Boolean);
    this.asking({ title: "Rename this account", value: a.name, hint: "Its name", yes: "Rename",
      detail: far.length ? `It gets this name on ${far.join(", ")} too.` : "Only the name Fleet shows changes.",
      act: ([name]) => (cx) => this.change(cx, ["accounts", "--json", "label", a.id, name], (out) => {
        const not = (JSON.parse(out).machines ?? []).filter((c) => c.problem).map((c) => c.name);
        if (not.length) notify({ title: `Not renamed on ${not.join(", ")}`, body: "Fleet tells them again when they answer.", level: "warning" });
      }) });
  }

  addAccount(machine) {
    const nameless = (id) => this.data.nameless.includes(id); // OpenCode: one place for all its providers
    this.asking({ title: machine ? `Add an account on ${machine}` : "Add an account", choices: Object.entries(this.data.agents).map(([id, label]) => ({ id, label, nameless: nameless(id) })),
      hint: "What to call it, like work. For several: work, personal", yes: "Sign in…",
      detail: "The agent's own sign-in opens in a tab. Fleet never sees your password.",
      act: ([names, agent]) => () => this.tab(["account", "add", ...(nameless(agent) ? [`${agent}:`] : m.asNames(names, agent)), ...(machine ? ["--on", machine] : [])]) });
  }

  addMachine() {
    this.asking({ title: "Add a computer", hint: "Its name in ssh, like build, or user@host", yes: "Add…",
      detail: "Fleet uses your own ssh and keeps no password or key. If Fleet isn't there yet, it offers to install it.",
      offers: () => this.ask(["machines", "found", "--json"]),
      act: ([name]) => () => this.tab(["machines", "add", ...m.asMachine(name)]) });
  }

  remove(c) {
    this.asking({ title: `Remove ${c.name}?`, detail: "Fleet forgets this computer. Nothing changes on it.", yes: "Remove",
      act: () => (cx) => this.change(cx, ["machines", "remove", c.name]) });
  }

  // -------------------------------------------------------------- how the panel stands

  stands() {
    return m.stands(m.ownBlock(layout())?.size.px ?? WIDTH);
  }

  stand(how) {
    const block = m.ownBlock(layout());
    if (!block) return;
    if (m.stands(block.size.px) === "open") keep("width", block.size.px);
    run("layout.resize", { id: block.id, px: { open: Number(kept("width")) || WIDTH, strip: m.STRIP, edge: m.EDGE }[how] });
    this.margin(how === "edge");
  }

  // To a strip and back to the width it had, as Herdr's own sidebar does it.
  fold() {
    this.endFind();
    this.stand(this.stands() === "open" ? "strip" : "open");
  }

  // Out of the way, and back to how it was. An edge stays: hidden for good, the panel would get
  // no command any more, and nothing would show that somebody waits.
  hide() {
    const now = this.stands();
    this.endFind();
    if (now !== "edge") keep("before", now);
    this.stand(now === "edge" ? kept("before") ?? "open" : "edge");
  }

  // Shown again only if it was hidden here: someone may like it hidden.
  margin(away) {
    const margin = m.marginBeside(layout());
    if (!margin || Boolean(margin.hidden) === away || (!away && kept("margin") !== "away")) return;
    keep("margin", away ? "away" : "there");
    run(away ? "layout.hide" : "layout.show", { id: margin.id });
  }

  // Its width changed, maybe by dragging its edge. What counts is where that ends: a width to
  // open at again, or a strip or edge, which have one width each.
  settle(cx) {
    this.settling?.cancel();
    this.settling = cx.timer.after(this.stands() === "open" ? 1200 : 400, () => {
      const block = m.ownBlock(layout());
      if (!block) return;
      const px = block.size.px, how = m.stands(px);
      this.margin(how === "edge");
      if (how === "open") keep("width", px);
      else if (how === "edge" ? px !== m.EDGE : px < m.STRIP) run("layout.resize", { id: block.id, px: how === "edge" ? m.EDGE : m.STRIP });
      if (how !== "edge") keep("before", how);
    });
  }

  // ------------------------------------------------------------------- words and parts

  how(s, now) {
    const what = {
      waiting: "Waiting for you", working: "Working", busy: "Working", shell: "Its turn is over, a command of it still runs", idle: "Idle",
      limited: `Stopped at the ${s.limit ?? "usage"} limit${s.resets > now ? `, resets in ${m.duration(s.resets - now)}` : ""}`,
    }[s.status] ?? "Can't tell what it is doing";
    if (s.asOf) return `${what}, as of ${m.duration(now - s.asOf)} ago`;
    return s.since ? `${what} for ${m.duration(now - s.since)}` : what;
  }

  account(s) {
    return this.data.accounts.find((a) => a.id === s.account);
  }

  // Why a session needs the person, and what there is to go on with (known: it stands above).
  why(s, now, known = false) {
    const account = this.account(s);
    const r = m.tightest(account, now)?.room;
    return [s.status === "limited" ? `${m.cap(s.limit ?? "usage")} limit${s.resets > now ? `, resets in ${m.duration(s.resets - now)}` : ""}` : "Waiting for you",
      ...(known ? [] : [account?.name ?? s.accountName, s.status !== "limited" && r && !r.old ? `${r.percent}% used` : null])].filter(Boolean).join(" · ");
  }

  mark(t, s) {
    const box = h_flex().w(14).h(19).flex_none().items_center().justify_center();
    if (m.works(s)) return box.child(icon("spinner", 12).text_color(t.working).spin(900));
    if (m.runs(s)) return box.child(icon("terminal", 11).text_color(t.muted));
    if (m.needsYou(s)) return box.child(div().size(8).rounded_full().bg(t.blocked));
    return box.child(div().size(7).rounded_full().border(1.5).border_color(t.idle ?? t.dim));
  }

  // The three dots at the end of a row someone points at, and the same menu with the right button.
  dots(t, id, rows, otherwise = null) {
    if (this.over !== id) return otherwise;
    return h_flex().id(`dots-${id}`).w(28).h(19).flex_none().items_center().justify_center().rounded(5).text_color(t.muted)
      .role("button").accessibility_label("More").hover((h) => h.bg(t.selected).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); this.menu(rows()); })
      .child(icon("more", 13));
  }

  withMenu(el, id, rows) {
    return this.onRight(el, rows).on_hover((over, cx) => { if (over || this.over === id) { this.over = over ? id : null; cx.notify(); } });
  }

  onRight(el, rows) {
    return el.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu(rows()); });
  }

  // One line; two when there is a reason to give, or another computer to name. there: on that
  // computer's card, where its account is what isn't known. hit: found, so its account isn't either;
  // `on` is the one Enter goes to.
  row(t, s, now, why = null, there = false, hit = null) {
    const id = `${there ? "there" : hit ? "hit" : ""}${s.key}`, way = this.way(s), rows = () => sessionRows(this, s);
    const project = s.project === s.name ? null : s.project;
    const where = [project, there ? null : s.machine].filter(Boolean).join(" on ");
    const below = why ?? ([there || hit ? this.account(s)?.name ?? s.accountName : s.machine ? where : null,
      s.asOf ? `as of ${m.short(now - s.asOf)} ago` : null].filter(Boolean).join(", ") || null);
    const beside = !this.narrow && (why || there || hit || !s.machine) ? where : null;
    const long = m.isLong(s) ? div().flex_none().text_size(11).text_color(t.ansi3).child(`${Math.round(s.tokens / 1000)}k`) : null;
    const age = s.since && !s.asOf ? div().w(28).flex_none().text_right().text_size(11).text_color(t.muted).child(m.short(now - s.since)) : null;
    const end = this.dots(t, id, rows, age), steps = why ? s.step?.choices ?? [] : [];
    const line = this.withMenu(h_flex().id(`session-${id}`), id, rows).flex_none().px(8).py(4).gap(8).rounded(7).line_height("19px")
      .role(way ? "button" : "list_item").accessibility_label(`${s.name}: ${this.how(s, now)}`)
      .tooltip([this.how(s, now), long ? "a long conversation: start something new in a new session" : null, `${s.machine ? `${s.machine}:` : ""}${tilde(s.cwd)}`, way ? `click to ${way.charAt(0).toLowerCase()}${way.slice(1)}` : null].filter(Boolean).join(" · "))
      .when(Boolean(hit?.on), (el) => el.bg(t.selected)).hover((h) => h.bg(t.hover)).when(Boolean(way), (el) => el.cursor_pointer().on_click(() => this.show(s)))
      .child(this.mark(t, s))
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().min_w(0).gap(8)
          .child(div().min_w(0).flex_1().truncate().text_color(m.works(s) || why ? t.foreground : t.muted).child(s.name))
          .when(Boolean(beside), (el) => el.child(div().flex_none().max_w(long ? 84 : 120).truncate().text_size(11.5).text_color(t.muted).child(beside)))
          .when(Boolean(long), (el) => el.child(long)))
        .when(Boolean(below), (el) => el.child(div().min_w(0).truncate().text_size(11.5).line_height("16px").text_color(t.muted).child(below))))
      .when(Boolean(end), (el) => el.child(end));
    return steps.length ? v_flex().flex_none().child(line).child(this.steps(t, s.step).pl(30)) : line;
  }

  // Fleet's own steps for something, as small buttons.
  steps(t, step) {
    return h_flex().flex_none().flex_wrap().gap(6).pt(1).pb(5).children(step.choices.map((c, i) =>
      button(t, `step-${step.id}-${i}`, c.label, (_e, cx) => { cx.stop_propagation(); this.step(cx, step, c); }, { small: true })));
  }

  // Something Fleet says that belongs to no session that waits: little room left, a limit that is over.
  aside(t, step, sessions) {
    const s = step.key && sessions.find((x) => x.key === step.key), way = s && this.way(s);
    const ok = { label: "OK", args: ["stuck", "--dismiss", step.id], quiet: true };
    return h_flex().id(`aside-${step.id}`).flex_none().px(8).py(4).gap(8).rounded(7).line_height("19px")
      .when(Boolean(way), (el) => el.cursor_pointer().hover((h) => h.bg(t.hover)).tooltip(way).on_click(() => this.show(s)))
      .child(h_flex().w(14).h(19).flex_none().items_center().justify_center().child(div().size(7).rounded_full().bg(step.what === "running_low" ? t.ansi3 : t.ansi2)))
      .child(v_flex().flex_1().min_w(0).child(div().truncate().child(step.title)).child(div().text_size(11.5).line_height("16px").text_color(t.muted).child(step.why)))
      .child(button(t, `ok-${step.id}`, "OK", (_e, cx) => { cx.stop_propagation(); this.step(cx, step, ok); }, { small: true }));
  }

  used(t, r) {
    const words = !r ? "–" : r.level === "full" ? "at limit" : `${r.percent}% used`;
    return div().w(56).flex_none().text_right().text_color(r && !r.old ? t.foreground : t.muted).child(words);
  }

  aboutLimit(l, r, now) {
    const read = `read ${m.duration(now - l.readAt)} ago`;
    if (!r) return `${m.cap(l.name)}: ${l.used == null ? "not read yet" : `reset since it was ${read}`}`;
    const reset = l.resets ? `resets in ${m.duration(l.resets - now)} (${new Date(l.resets).toDateString().slice(0, 3)} ${clock(l.resets)})` : null;
    return [`${m.cap(l.name)}: ${Math.round(r.used)}% used`, reset, r.old ? `${read}, it may be more by now` : read].filter(Boolean).join(" · ");
  }

  limitRow(t, id, l, now) {
    const r = m.room(l, now);
    const own = /\((.+)\)$/.exec(l.name)?.[1]; // "weekly (opus)" is that model's week
    return h_flex().id(`limit-${id}-${l.name}`).h(18).flex_none().pl(8).pr(8).gap(8).items_center().text_size(11.5)
      .tooltip(this.aboutLimit(l, r, now))
      .child(div().w(50).flex_none().truncate().text_color(t.muted).child(m.cap(own ?? l.name)))
      .child(bar(t, r)).child(this.used(t, r))
      .when(!this.narrow, (el) => el.child(
        div().w(50).flex_none().text_right().truncate().text_color(t.muted).child(l.resets > now ? m.duration(l.resets - now) : "")));
  }

  // On the account Fleet would use next.
  tag(t, a) {
    const pick = this.data.picks[a?.id];
    return !pick?.next ? null : div().id(`next-${a.id}`).px(5).flex_none().rounded(4).bg(`${t.ansi2}26`).text_color(t.ansi2).text_size(10.5).line_height("15px")
      .tooltip(`Fleet would use this one next${pick.reason ? `: ${pick.reason}` : ""}`).child("next");
  }

  // card: pointed at on the folded panel, so all of it shows and nothing folds.
  group(t, g, now, card = false) {
    const open = card || !this.folded.has(g.id), rest = g.rest ?? [], all = card || this.unfolded.has(g.id), id = `${card ? "card" : ""}${g.id}`, a = g.account, rows = () => accountRows(this, a);
    const limits = m.shownLimits(a), next = this.tag(t, a);
    const read = m.oldReading(a, now); // the numbers below are faded then, and this says why
    const about = div().flex_none().text_size(11).text_color(t.muted).child(
      [open ? null : plural(g.count, "session"), read ? `read ${m.short(now - read)} ago` : null].filter(Boolean).join(" · "));
    const head = h_flex().id(`account-${id}`).h(24).flex_none().px(8).gap(6).items_center().rounded(7);
    return v_flex().flex_none().pt(card ? 0 : 10).child(
      (a ? this.withMenu(head, id, rows) : head)
        .when(!card, (el) => el.cursor_pointer().hover((h) => h.bg(t.hover))
          .tooltip(`${plural(g.count, "session")} on ${g.name}. Click to ${open ? "fold" : "show"} them.`)
          .on_click((_e, cx) => { if (open) this.folded.add(g.id); else this.folded.delete(g.id); cx.notify(); }))
        .child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(g.name))
        .when(Boolean(a?.plan), (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child(a.plan)))
        .when(Boolean(next), (el) => el.child(next))
        .child(div().flex_1())
        .child(a ? this.dots(t, id, rows, about) : about))
      .children(limits.map((l) => this.limitRow(t, id, l, now)))
      .when(!limits.length, (el) => el.child(
        div().px(8).pb(2).text_size(11.5).text_color(t.muted).child(a ? "Room unknown: no limit read yet" : "Room unknown")))
      .when(open && g.rows.length + rest.length > 0, (el) => el.child(v_flex().pt(3).children(g.rows.map((s) => this.row(t, s, now, m.needsYou(s) ? this.why(s, now, true) : null)))
        .when(rest.length > 0 && !card, (el) => el.child(this.rest(t, g, all, now)))
        .when(all, (el) => el.children(rest.map((s) => this.row(t, s, now))))));
  }

  // One line for the sessions nobody has used for a while, and for what is too many; a click shows them.
  rest(t, g, all, now) {
    const words = m.restWords(g.rest, now);
    return h_flex().id(`rest-${g.id}`).h(24).flex_none().px(8).gap(8).items_center().rounded(7).text_size(11.5).text_color(t.muted)
      .role("button").accessibility_label(words).cursor_pointer().hover((h) => h.bg(t.hover))
      .on_click((_e, cx) => { if (all) this.unfolded.delete(g.id); else this.unfolded.add(g.id); cx.notify(); })
      .child(h_flex().w(14).flex_none().justify_center().child(icon(all ? "chevron-down" : "chevron-right", 11))).child(words);
  }

  // Instead of the list: a field, what to narrow it down to with how many there are, and what fits.
  search(t, sessions, now) {
    const want = this.finding, { accounts } = this.data;
    const typed = m.find(sessions, accounts, { like: want.like }); // the words once, for all the counts
    const only = (more) => m.find(typed, accounts, { kind: want.kind, machine: want.machine, ...more });
    const chip = (id, label, on, more, off) => {
      const n = only(more).length;
      return !n && !on ? null : h_flex().id(`only-${id}`).h(22).px(8).gap(5).flex_none().items_center().rounded(6).border(1).text_size(11.5)
        .border_color(on ? t.accent : t.input ?? t.border).when(on, (el) => el.bg(t.selected)).text_color(on ? t.foreground : t.muted)
        .role("button").accessibility_label(`${label}: ${n}`).cursor_pointer().hover((h) => h.bg(t.hover))
        .on_click((_e, cx) => { Object.assign(want, on ? off : more, { at: 0 }); want.field.focus(); cx.notify(); })
        .child(label).child(div().text_size(10.5).opacity(0.7).child(String(n)));
    };
    const all = only({}), rows = want.rows = all.slice(0, m.FOUND), like = want.like.trim().toLowerCase();
    // An account nobody works on has no session to be found by.
    const idle = like && !want.kind ? accounts.filter((a) => a.signedIn && !sessions.some((s) => s.account === a.id) && a.name.toLowerCase().includes(like)) : [];
    return v_flex().flex_none().gap(8)
      .child(h_flex().h(32).flex_none().px(9).gap(8).items_center().rounded(8).border(1).border_color(t.accent).bg(t.background)
        .child(icon("search", 13).text_color(t.muted)).child(Input.new(want.field).flex_1().min_w(0).h_full().text_size(12.8).text_color(t.foreground))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc")))
      .child(h_flex().flex_none().flex_wrap().gap(5).children([
        ...Object.entries(m.KINDS).map(([key, [label]]) => chip(key, label, want.kind === key, { kind: key }, { kind: null })),
        ...this.data.machines.map((c) => chip(`on-${c.name ?? ""}`, c.name ?? "This computer", want.machine === c.name, { machine: c.name }, { machine: undefined })),
      ].filter(Boolean)))
      .child(v_flex().flex_none().children(rows.map((s, i) => this.row(t, s, now, m.needsYou(s) ? this.why(s, now) : null, false, { on: i === want.at }))))
      .when(all.length > rows.length, (el) => el.child(div().px(8).text_size(11.5).text_color(t.muted).child(`${all.length - rows.length} more: type to find them.`)))
      .when(idle.length > 0, (el) => el.child(v_flex().flex_none().child(heading(t, "Accounts not in use")).children(idle.map((a) => this.other(t, a, now, "hit")))))
      .when(!rows.length && !idle.length, (el) => el.child(div().px(8).text_size(12).text_color(t.muted).child("Nothing found. Ended ones are under Recent conversations.")));
  }

  // In the field: the arrows choose, Enter goes there (see find), Esc ends it.
  key(e, cx) {
    const want = this.finding, step = { up: -1, down: 1 }[e.key];
    if (!want || (e.key !== "escape" && !step)) return;
    if (step) want.at = Math.max(0, Math.min((want.rows?.length ?? 1) - 1, want.at + step));
    else this.endFind();
    cx.stop_propagation();
    cx.notify();
  }

  // An account nobody works on now: a click shows what to do with it.
  other(t, a, now, there = "") {
    const tight = m.tightest(a, now), id = `other-${there}${a.id}`, rows = () => accountRows(this, a), next = this.tag(t, a);
    return this.withMenu(h_flex().id(id), id, rows).h(22).flex_none().px(8).gap(8).items_center().rounded(7).text_size(11.5)
      .tooltip([a.name + (a.plan ? ` (${a.plan})` : ""), tight ? this.aboutLimit(tight.limit, tight.room, now) : "room unknown"].join(" · "))
      .role("button").accessibility_label(`${a.name}: ${m.roomWords(a, now)}`).cursor_pointer().hover((h) => h.bg(t.hover)).on_click(() => this.menu(rows()))
      .child(h_flex().w(this.narrow ? 80 : 108).flex_none().gap(5).items_center().child(div().min_w(0).truncate().text_color(t.foreground).child(a.name)).when(Boolean(next), (el) => el.child(next)))
      .child(bar(t, tight?.room)).child(this.used(t, tight?.room));
  }

  // A computer Fleet knows: how busy it is, or why nobody can tell.
  machine(t, c, sessions, now) {
    const r = m.load(c, now), name = c.name ?? "This computer", id = `machine-${c.name ?? ""}`;
    const row = this.onRight(v_flex().id(id), () => machineRows(this, c)).w_full().px(8).py(3).rounded(7).text_size(11.5).hover((h) => h.bg(t.hover))
      .role(c.name ? "button" : "list_item").accessibility_label(`${name}: ${r?.words ?? m.silence(c, now)}`)
      .when(Boolean(c.name), (el) => el.cursor_pointer().on_click(() => this.go(c)))
      .child(this.busyness(t, c, h_flex().h(18).gap(8).items_center().child(picture(c).text_color(t.muted))
        .child(div().w(this.narrow ? 72 : 86).flex_none().truncate().text_color(t.foreground).child(name)), now))
      .child(h_flex().pl(22).gap(4).text_size(11).line_height("15px").text_color(t.muted)
        .children(m.rooms(c, now).filter((x) => x.level === "low" && !x.old).map((x) => div().flex_none().text_color(t.ansi3).child(`${x.what} ${x.percent}% ·`)))
        .child(div().min_w(0).truncate().child(this.there(c, sessions))));
    return this.card(t, `card-machine-${c.name ?? ""}`, row, () => this.about(t, c, sessions, now), 350).w_full();
  }

  // Who and what is on a computer, in a line.
  there(c, sessions) {
    const accounts = this.data.accounts.filter((a) => a.machines?.includes(c.name)).length, open = sessions.filter((s) => s.machine === c.name).length;
    return [plural(accounts, "account"), open ? plural(open, "session") : null, c.out.length ? `${c.out.length} not signed in` : null].filter(Boolean).join(" · ");
  }

  busyness(t, c, row, now) {
    const r = m.load(c, now);
    return !r ? row.child(div().flex_1().min_w(0).truncate().text_right().text_color(t.muted).child(m.silence(c, now)))
      : row.child(bar(t, r)).child(div().w(64).flex_none().text_right().text_color(r.old ? t.muted : t.foreground).child(r.words));
  }

  // All about one computer, for who points at it: how busy it is, what runs there and as whom.
  about(t, c, sessions, now) {
    const r = m.load(c, now), there = sessions.filter((s) => s.machine === c.name);
    const accounts = this.data.accounts.filter((a) => a.machines?.includes(c.name));
    const line = (words) => div().flex_none().px(8).pt(4).text_size(11.5).line_height("16px").text_color(t.muted).child(words);
    const card = v_flex().flex_none()
      .child(h_flex().h(24).flex_none().px(8).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(c.name ?? "This computer"))
        .when(Boolean(c.name), (el) => el.child(div().flex_none().text_size(11).text_color(t.muted)
          .child(r ? `answered ${m.duration(now - c.seen)} ago` : m.silence(c, now)))))
      .when(Boolean(r), (el) => el.child(this.busyness(t, c, h_flex().h(18).flex_none().px(8).gap(8).items_center().text_size(11.5)
        .child(div().flex_none().text_color(t.muted).child(`Load ${c.load.toFixed(1)} on ${plural(c.cores, "core")}`)), now)))
      .children(m.rooms(c, now).map((x) => h_flex().h(18).flex_none().px(8).gap(8).items_center().text_size(11.5)
        .child(div().flex_none().text_color(t.muted).child(`${m.cap(x.what)}: ${x.words}`)).child(bar(t, x))
        .child(div().w(64).flex_none().text_right().text_color(x.old ? t.muted : t.foreground).child(`${x.percent}%`))))
      .when(Boolean(c.problem), (el) => el.child(line(m.cap(c.problem))));
    const act = (id, name, label, action) => h_flex().id(id).flex_1().h(28).gap(6).items_center().justify_center().rounded(7).border(1).border_color(t.border)
      .text_size(12).cursor_pointer().hover((h) => h.bg(t.hover)).role("button").on_click(action).child(icon(name).text_color(t.muted)).child(label);
    const foot = h_flex().flex_none().mx(8).mt(10).mb(4).gap(8)
      .when(Boolean(c.name), (el) => el.child(act("go", "terminal", "Terminal", () => this.go(c))))
      .when(Boolean(c.fleet), (el) => el.child(act("update", "refresh", "Update Fleet", () => this.tab(["machines", "install", c.name]))))
      .child(act("work", "plus", "New work", () => this.start({ machine: c.name })));
    const out = c.out.length > 0 ? line(`Not signed in: ${c.out.map((h) => h.label).join(", ")}`) : null;
    if (!c.name) return card.child(line(`${plural(there.length, "session")} and ${plural(accounts.length, "account")} here`)).children(out ? [out] : []).child(foot);
    return card
      .child(heading(t, there.length ? "Sessions there" : "No sessions there"))
      .children(there.map((s) => this.row(t, s, now, m.needsYou(s) ? this.why(s, now) : null, true)))
      .when(accounts.length > 0, (el) => el.child(heading(t, "Accounts there")).children(accounts.map((a) => this.other(t, a, now, c.name))))
      .when(Boolean(out), (el) => el.child(out))
      .when(Boolean(c.fleet), (el) => el.child(line(`Fleet ${c.fleet} there is older than here.`)))
      .when(c.tmux === false, (el) => el.child(line("There is no tmux: work there stops when the connection does.")))
      .child(foot);
  }

  // What shows beside a thing while someone points at it or at the card itself. Herdr builds
  // the cards with every drawing, shown or not, so only one that can show now gets its content.
  card(t, id, thing, content, delay = 150) {
    const near = id === this.pointed || id === this.shown;
    return HoverCard.new(id).anchor("right_center").open_delay(delay).close_delay(120)
      .on_open_change((open) => { if (open) this.shown = id; else if (this.shown === id) this.shown = null; })
      .trigger(thing.on_hover((over, cx) => { if (over && !near) { this.pointed = id; cx.notify(); } }))
      .content(!near ? div() : h_flex().pr(6).child(v_flex().w(340).rounded(10).bg(t.popover).border(1).border_color(t.border).shadow_lg()
        .text_size(13).text_color(t.foreground)
        .child(v_flex().id(`in-${id}`).max_h(tall() - 24).overflow_y_scrollbar().mode("hover").p(8).child(content()))));
  }

  // An account on the folded panel: how much of its tightest limit is used, or when it is back.
  ring(t, tight, now, busy) {
    const r = tight?.room, color = level(t, r), part = r ? Math.min(1, Math.max(0.03, r.used / 100)) : 0;
    const line = (p, c) => globalThis.window.paint_path(arc(p), c).absolute().top(0).left(0).size_full();
    const end = (p) => { const [x, y] = place(2 * Math.PI * p); return div().absolute().left(x - LINE / 2).top(y - LINE / 2).size(LINE).rounded_full().bg(color); };
    const words = !r ? "–" : r.level === "full" && tight.limit.resets > now ? m.short(tight.limit.resets - now) : `${r.percent}%`;
    return h_flex().relative().size(RING).flex_none().items_center().justify_center()
      .child(line(1, `${color}33`))
      .when(part > 0, (el) => el.child(div().absolute().top(0).left(0).size_full().opacity(r.old ? 0.5 : 1)
        .child(line(part, color)).when(part < 1 && !r.old, (el) => el.child(end(0)).child(end(part)))))
      .child(div().text_size(10.5).font_semibold().text_color(r && !r.old ? t.foreground : t.muted).child(words))
      .when(busy, (el) => el.child(h_flex().absolute().right(-4).bottom(-3).size(15).items_center().justify_center().rounded_full().bg(t.chrome)
        .child(icon("spinner", 11).text_color(t.working).spin(900))));
  }

  needs(t, v, now) {
    return v_flex().child(heading(t, "Needs you", t.blocked).pt(2)).children(v.needs.map((s) => this.row(t, s, now, this.why(s, now))));
  }

  // The folded panel: how many need you, a ring for each account in use, how many others there
  // are, and the other computers. Pointing at one shows what the open panel has on it.
  strip(t, v, sessions, now, stale) {
    const names = this.data.accounts.map((a) => a.name), used = v.inUse.filter((g) => g.account);
    const others = this.data.machines.filter((c) => c.name);
    const disc = (color, words) => h_flex().size(RING).flex_none().items_center().justify_center().rounded_full()
      .bg(`${color}26`).text_color(color).text_size(13).font_semibold().child(words);
    const item = (id, words, image, label, content, rows) => {
      const el = v_flex().id(`strip-item-${id}`).w(m.STRIP - 4).flex_none().py(5).gap(3).items_center().rounded(8)
        .cursor_pointer().hover((h) => h.bg(t.hover)).role("button").accessibility_label(words).on_click(() => this.fold())
        .child(image)
        .child(div().max_w(m.STRIP - 6).truncate().text_size(10).line_height("13px").text_color(t.muted).child(label));
      return this.card(t, `strip-${id}`, rows ? this.onRight(el, rows) : el, content);
    };
    const account = (g) => {
      const tight = m.tightest(g.account, now), r = tight?.room;
      const mine = v.needs.filter((s) => (s.account ?? "") === g.id);
      return item(g.id, `${g.name}: ${!r ? "room unknown" : r.level === "full" ? "at its limit" : `${r.percent}% used`}`,
        this.ring(t, tight, now, g.rows.some(m.works)), m.brief(g.name, names),
        () => this.group(t, { ...g, rows: [...mine, ...g.rows] }, now, true), () => accountRows(this, g.account));
    };
    const machine = (c) => {
      const r = m.load(c, now), short = m.rooms(c, now).find((x) => x.level === "low"), dot = !r || r.old ? t.dim : level(t, short ?? r);
      return item(`machine-${c.name}`, `${c.name}: ${r?.words ?? m.silence(c, now)}${short ? `, ${short.what} ${short.percent}% used` : ""}`,
        div().relative().flex_none().child(picture(c).size(18).text_color(t.muted))
          .child(div().absolute().right(-3).bottom(-2).size(8).rounded_full().bg(dot).border(1.5).border_color(t.chrome)),
        m.brief(c.name, others.map((x) => x.name)), () => this.about(t, c, sessions, now), () => machineRows(this, c));
    };
    return v_flex().id("fleet").size_full().min_h(0).items_center().bg(t.chrome).on_size_change((_size, cx) => this.settle(cx))
      .child(h_flex().h(46).flex_none().pt(11).items_center()
        .child(iconButton(t, "fleet-fold", "Expand panel", icon("fold", 15), () => this.fold())))
      .child(v_flex().id("fleet-strip").w_full().flex_1().min_h(0).pt(2).pb(12).gap(3).items_center().overflow_y_scrollbar().mode("hover")
        .opacity(stale ? 0.65 : 1)
        .when(Boolean(this.error), (el) => el.child(item("error", "Fleet didn't answer", disc(t.muted, "!"), "Fleet", () => this.problem(t).bg(t.popover))))
        .when(!this.data.sessions && !this.error, (el) => el.child(v_flex().py(14).child(spinner(t, 14))))
        .when(v.needs.length > 0, (el) => el.child(item("needs", `${v.needs.length} need you`, disc(t.blocked, String(v.needs.length)), v.needs.length === 1 ? "needs you" : "need you",
          () => this.needs(t, v, now))))
        .children(used.map(account))
        .when(v.others.length > 0, (el) => el.child(item("others", `${v.others.length} ${used.length ? "other " : ""}accounts`,
          disc(t.muted, `${used.length ? "+" : ""}${v.others.length}`), used.length ? "others" : "accounts",
          () => v_flex().child(heading(t, used.length ? "Other accounts" : "Accounts").pt(2)).children(v.others.map((a) => this.other(t, a, now)))))))
      .when(others.length > 0, (el) => el.child(this.bottom(t, "fleet-strip-machines", (list) => list.py(6).items_center().children(others.map(machine)))))
      .child(h_flex().h(36).flex_none().items_center().child(this.more(t)));
  }

  // The panel put away: a margin like Herdr's own, with something to take hold of. It is red while
  // someone needs you.
  edge(t, v, now) {
    const calls = v.needs.length > 0;
    const edge = h_flex().id("fleet-edge").w_full().h(this.high ?? tall()).items_center().justify_center()
      .role("button").accessibility_label(`Show Fleet${calls ? `, ${v.needs.length} need you` : ""}`).cursor_pointer().hover((h) => h.bg(t.hover)).on_click(() => this.hide())
      .child(div().w(4).h(calls ? 56 : 36).rounded_full().bg(calls ? t.blocked : t.dim).opacity(calls ? 1 : 0.55));
    const card = this.card(t, "edge", this.onRight(edge, () => allRows(this)), () => (calls ? this.needs(t, v, now)
      : v_flex().px(8).py(2).gap(2).child(div().font_semibold().child("Fleet"))
        .child(div().text_size(11.5).text_color(t.muted).child(`${this.error ? "Fleet didn't answer" : "Nobody needs you"}${v.count ? `, ${v.working} of ${v.count} working` : ""}. Click to show the panel.`))), 250);
    return div().id("fleet").size_full().bg(t.chrome).child(card.w_full())
      .on_size_change(({ height }, cx) => { this.high = height / (settings().zoom || 1); this.settle(cx); cx.notify(); });
  }

  // Below the list that fills the panel: as high as what is in it, until that is too much.
  bottom(t, id, fill) {
    return v_flex().w_full().flex_none().border_t(1).border_color(t.border)
      .child(fill(v_flex().id(id).max_h(tall() * 0.4)).overflow_y_scrollbar().mode("hover"));
  }

  more(t) {
    return iconButton(t, "fleet-more", "Recent conversations, usage, adding accounts, reading again and more", icon("more", 15), () => this.menu(allRows(this)));
  }

  problem(t) {
    if (this.missing) return note(t, "Can't find Fleet", "This panel shows what Fleet knows. Install it with brew install pesnik/tap/fleet (or see github.com/pesnik/fleet), then run fleet setup.\nIs it somewhere unusual? Name it in the layout: \"props\": { \"fleet\": \"/path/to/fleet\" }.");
    return note(t, "Fleet didn't answer", `${m.cap(this.error)}. ${this.data.sessions ? "Below is what it said last." : "Trying again soon."}`);
  }

  render() {
    const t = theme(), now = this.drawn = Date.now(), { data } = this;
    const live = new Map(agents().map((a) => [a.address, a]));
    const sessions = m.withSteps(data.sessions ?? [], data.steps, data.asked).map((s) => m.withLive(s, live.get(this.found[s.key])));
    const v = m.arrange(sessions, data.accounts, now), stale = data.sessions && now - data.sessionsAt > STALE;
    const block = m.ownBlock(layout()), stands = block ? m.stands(block.size.px) : "open";
    if (stands !== "open") {
      this.narrow = false; // its cards aren't
      return stands === "edge" ? this.edge(t, v, now) : this.strip(t, v, sessions, now, stale);
    }
    const summary = !v.count ? "" : stale ? `as of ${m.duration(now - data.sessionsAt)} ago`
      : v.working ? `${v.working} of ${v.count} working` : plural(v.count, "session");
    const asides = m.asides(data.steps);
    const busy = this.asked || this.changing || (this.reading && !data.sessions);
    return v_flex().id("fleet").size_full().min_h(0).bg(t.chrome).text_size(13).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        this.settle(cx);
        const narrow = width / (settings().zoom || 1) < NARROW;
        if (narrow === this.narrow) return;
        this.narrow = narrow;
        cx.notify();
      })
      .child(h_flex().h(46).flex_none().pt(11).pl(16).pr(15).gap(8).items_center() // level with the tabs
        .child(icon("fleet").text_color(t.foreground))
        .child(div().flex_none().font_semibold().child("Fleet"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(this.narrow ? "" : summary))
        .child(h_flex().flex_none().gap(1)
          .when(Boolean(busy), (el) => el.child(iconButton(t, "fleet-busy", "Asking Fleet…", spinner(t))))
          .child(iconButton(t, "fleet-new", "New work", icon("plus", 15), () => this.start()))
          .child(iconButton(t, "fleet-find", this.finding ? "Show everything" : "Find a session", icon(this.finding ? "x" : "search", 14), (_e, cx) => { this.find(); cx.notify(); }))
          .child(this.more(t))
          .when(Boolean(block), (el) => el.child(iconButton(t, "fleet-fold", "Fold panel", icon("fold", 15), () => this.fold())))))
      .when(Boolean(this.error), (el) => el.child(this.problem(t).mx(8).mt(8)))
      .on_key_down((e, cx) => this.key(e, cx))
      .child(v_flex().id("fleet-list").flex_1().min_h(0).px(8).pb(12).overflow_y_scrollbar().mode("hover")
        .when(!data.sessions && !this.error, (el) => el.child(div().px(8).pt(4).text_size(12).text_color(t.muted).child("Asking Fleet for your sessions…")))
        .when(data.sessions?.length === 0, (el) => el.child(div().px(8).pt(4).text_size(12).text_color(t.muted).child("No sessions are running.")))
        .when(Boolean(this.finding), (el) => el.child(this.search(t, sessions, now).pt(4).opacity(stale ? 0.65 : 1)))
        .when(!this.finding, (el) => el.child(v_flex().flex_none().opacity(stale ? 0.65 : 1)
          .when(v.needs.length > 0, (el) => el.child(this.needs(t, v, now).pt(10)))
          .when(asides.length > 0, (el) => el.child(heading(t, "Fleet suggests")).children(asides.map((x) => this.aside(t, x, sessions))))
          .children(v.inUse.map((g) => this.group(t, g, now)))
          .when(v.others.length > 0, (el) => el.child(heading(t, "Other accounts").mt(6)).children(v.others.map((a) => this.other(t, a, now)))))))
      // Below the list, not in it: they stay in sight however long that gets.
      .when(data.machines.length > 0, (el) => el.child(this.bottom(t, "fleet-machines", (list) => list.px(8).pb(8)
        .child(heading(t, "Machines").pt(8)).children(data.machines.map((c) => this.machine(t, c, sessions, now))))));
  }
}
