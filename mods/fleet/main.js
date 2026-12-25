// Fleet in Herdr: what needs you, then every account with how much of its limits is used
// and the sessions using it, and the computers Fleet knows. It only reads (`fleet sessions`,
// `fleet status`, `fleet machines`); it never moves work, switches an account or opens a
// sign-in file. A click goes to a session, or opens a terminal on a computer.

import { PathBuilder, View, div, svg } from "gpui-kit";
import { HoverCard, h_flex, v_flex } from "gpui-base";
import { agents, checking, exec, home, layout, machines, nextCommand, panes, props, run, settings, shared, spaces, terminals, theme, window } from "herdr";
import * as m from "./model.js";

// Sessions are read as often as m.pause says, limits less often: they move slowly. All of it
// only while someone can see the panel.
const ACCOUNTS_EVERY = 120_000;
const MACHINES_EVERY = 60_000;
const STALE = 180_000;
const NARROW = 270; // px; below it a row keeps its name and a limit its number
const SPINNER = "mods/workspace-chrome/spinner.svg";
const picture = (machine) => svg(`mods/workspace-chrome/${machine.name ? "server" : "monitor"}.svg`); // Herdr's own
const WIDTH = 320; // as in mod.json, until the panel had another

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const tilde = (path) => (path.startsWith(home()) ? `~${path.slice(home().length)}` : path);
const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);
const tall = () => globalThis.window.viewport_size().height / (settings().zoom || 1); // the window

// The width to open at again, for each layout.
const widthKey = () => `width ${shared("layout")}`;
const keepWidth = (px) => { if (localStorage.getItem(widthKey()) !== String(px)) localStorage.setItem(widthKey(), String(px)); };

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

export default class Fleet extends View {
  init(_props, cx) {
    this.folded = new Set();
    this.found = {};
    this.next = this.nextVisit = 0;
    // The last reading, so the panel has something to show (with its age) while Fleet looks.
    try { this.data = JSON.parse(localStorage.getItem("last")); } catch { /* unreadable: read again */ }
    if (!Array.isArray(this.data?.sessions)) this.data = { sessions: null, sessionsAt: 0, accounts: [], accountsAt: 0 };
    this.data.machines ??= [];
    if (checking()) return;
    cx.spawn(async () => { for (;;) if (await nextCommand() === "fold") this.fold(); });
    this.read(cx);
    this.visit(cx);
    cx.timer.every(5_000, (cx) => {
      if (!window()?.visible) return;
      if (Date.now() >= this.nextVisit) this.visit(cx);
      if (Date.now() >= this.next) this.read(cx);
      else if (Date.now() - this.drawn > 30_000) cx.notify(); // the ages
    });
  }

  // Opened from the Dock, Herdr may not see the folder Fleet was installed in, so the
  // panel also looks where Fleet's installers put it. `props.fleet` names it outright.
  async call(args, timeout) {
    const own = props()?.fleet;
    const places = own ? [own] : this.fleet ? [this.fleet]
      : ["fleet", `${home()}/.cargo/bin/fleet`, "/opt/homebrew/bin/fleet", "/usr/local/bin/fleet", `${home()}/.local/bin/fleet`];
    for (const fleet of places) {
      try {
        const r = await exec(fleet, args, { timeout });
        this.fleet = fleet;
        this.missing = false;
        return r;
      } catch (e) {
        const why = m.problem(e);
        if (!m.notThere(why)) throw e;
      }
    }
    this.fleet = null; // moved or removed: look everywhere again next time
    this.missing = true;
    throw new Error("fleet not found");
  }

  async ask(args, timeout = 90_000) {
    const r = await this.call(args, timeout);
    if (r.code !== 0) throw new Error(m.problem(r.stderr));
    try { return JSON.parse(r.stdout); } catch { throw new Error("Its answer couldn't be read"); }
  }

  // asked: someone pressed the button, so the agents are asked for their limits again
  // (each agent's own usage command, no model call), as in Fleet's own app.
  read(cx, asked = false) {
    if (this.reading) { // one nobody asked for doesn't show, so a click then is for the next
      if (asked && !this.asked) {
        this.again = this.asked = true;
        cx.notify();
      }
      return;
    }
    this.reading = true;
    this.asked = asked;
    if (asked) cx.notify();
    cx.spawn(async (cx) => {
      const began = Date.now();
      let answered = null;
      try {
        this.data.sessions = m.readSessions(await this.ask(["sessions", "--json"]));
        this.data.sessionsAt = answered = Date.now();
        await this.locate();
        cx.notify();
        if (asked || Date.now() - this.data.accountsAt >= ACCOUNTS_EVERY) {
          const status = asked
            ? await this.ask(["status", "--json", "--refresh", "--max-age", "60"], 180_000)
            : await this.ask(["status", "--json"]);
          this.data.accountsAt = Date.now();
          this.data.accounts = m.readAccounts(status, this.data.accountsAt);
          if (asked) this.visit(cx); // that asked the other computers too
        }
        this.error = null;
        try { localStorage.setItem("last", JSON.stringify(this.data)); } catch { /* only the next start is slower */ }
      } catch (e) {
        this.error = m.problem(e);
      }
      this.reading = this.asked = false;
      this.next = began + m.pause((answered ?? Date.now()) - began);
      if (this.again) {
        this.again = false;
        this.read(cx, true);
      }
      cx.notify();
    });
  }

  // The other computers. Fleet asks each once a minute at most, whoever wants to know. That
  // takes as long as ssh does, so nothing else waits for it.
  visit(cx) {
    if (this.visiting) return;
    this.visiting = true;
    this.nextVisit = Date.now() + MACHINES_EVERY;
    cx.spawn(async (cx) => {
      try {
        await this.call(["machines", "check", "--due", "--json"], 90_000);
        this.data.machines = m.readMachines(await this.ask(["machines", "--all", "--json"]));
      } catch { /* a Fleet from before it knew other computers; if there is none, read() says so */ }
      this.visiting = false;
      cx.notify();
    });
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

  // Which of the sessions run in this window's terminals, to go there on a click.
  async locate() {
    const roots = new Map(terminals().filter((t) => t.pid && !t.address.includes("/")).map((t) => [t.pid, t.address]));
    this.found = {};
    if (!roots.size) return;
    try {
      this.found = m.findTerminals(this.data.sessions, (await exec("ps", ["-axo", "pid=,ppid="])).stdout, roots);
    } catch { /* no ps here: the rows just don't lead anywhere */ }
  }

  // To a strip and back to the width it had, as Herdr's own sidebar does it.
  fold() {
    const block = m.ownBlock(layout());
    if (!block) return;
    const strip = m.isStrip(block.size.px);
    if (!strip) keepWidth(block.size.px);
    run("layout.resize", { id: block.id, px: strip ? Number(localStorage.getItem(widthKey())) || WIDTH : m.STRIP });
  }

  // Its width changed, maybe by dragging its edge. What counts is where that ends: a width to
  // open at again, or a strip, which can't be narrower than what is on it.
  settle(cx) {
    this.settling?.cancel();
    const strip = m.isStrip(m.ownBlock(layout())?.size.px);
    this.settling = cx.timer.after(strip ? 400 : 1200, () => {
      const block = m.ownBlock(layout());
      if (!block) return;
      if (!m.isStrip(block.size.px)) keepWidth(block.size.px);
      else if (block.size.px < m.STRIP) run("layout.resize", { id: block.id, px: m.STRIP });
    });
  }

  how(s, now) {
    const what = {
      waiting: "Waiting for you", working: "Working", busy: "Working", shell: "Running a command", idle: "Idle",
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
    return [s.status === "limited" ? `${cap(s.limit ?? "usage")} limit${s.resets > now ? `, resets in ${m.duration(s.resets - now)}` : ""}` : "Waiting for you",
      ...(known ? [] : [account?.name ?? s.accountName, s.status !== "limited" && r && !r.old ? `${r.percent}% used` : null])].filter(Boolean).join(" · ");
  }

  mark(t, s) {
    const box = h_flex().w(14).h(19).flex_none().items_center().justify_center();
    if (m.works(s)) return box.child(svg(SPINNER).size(12).text_color(t.working).spin(900));
    if (m.needsYou(s)) return box.child(div().size(8).rounded_full().bg(t.blocked));
    return box.child(div().size(7).rounded_full().border(1.5).border_color(t.idle ?? t.dim));
  }

  // One line; two when there is a reason to give, or another computer to name. there: on that
  // computer's card, where its account is what isn't known.
  row(t, s, now, why = null, there = false) {
    const at = this.found[s.key];
    const project = s.project === s.name ? null : s.project;
    const where = [project, there ? null : s.machine].filter(Boolean).join(" on ");
    const below = why ?? ([there ? this.account(s)?.name ?? s.accountName : s.machine ? where : null,
      s.asOf ? `as of ${m.short(now - s.asOf)} ago` : null].filter(Boolean).join(", ") || null);
    const beside = !this.narrow && (why || there || !s.machine) ? where : null;
    return h_flex().id(`session-${s.key}`).flex_none().px(8).py(4).gap(8).rounded(7).line_height("19px")
      .role(at ? "button" : "list_item").accessibility_label(`${s.name}: ${this.how(s, now)}`)
      .tooltip([this.how(s, now), `${s.machine ? `${s.machine}:` : ""}${tilde(s.cwd)}`, at ? "click to go to it" : null].filter(Boolean).join(" · "))
      .when(Boolean(at), (el) => el.cursor_pointer().hover((h) => h.bg(t.hover)).on_click(() => run("pane.focus", { terminal: at })))
      .child(this.mark(t, s))
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().min_w(0).gap(8)
          .child(div().min_w(0).flex_1().truncate().text_color(m.works(s) || why ? t.foreground : t.muted).child(s.name))
          .when(Boolean(beside), (el) => el.child(div().flex_none().max_w(120).truncate().text_size(11.5).text_color(t.muted).child(beside))))
        .when(Boolean(below), (el) => el.child(div().min_w(0).truncate().text_size(11.5).line_height("16px").text_color(t.muted).child(below))))
      .when(Boolean(s.since && !s.asOf), (el) => el.child(
        div().w(28).flex_none().text_right().text_size(11).text_color(t.muted).child(m.short(now - s.since))));
  }

  color(t, r) {
    return r ? { ok: t.ansi2, low: t.ansi3, full: t.blocked }[r.level] : t.dim;
  }

  // Bars and rings fill with what is used, and numbers say the same, as everywhere in Fleet.
  bar(t, r) {
    const color = this.color(t, r);
    return div().flex_1().min_w(24).h(5).rounded_full().overflow_hidden().bg(`${color}33`)
      .when(Boolean(r) && r.used > 0, (el) => el.child(
        div().h(5).w(`${Math.max(3, r.used)}%`).rounded_full().bg(color).opacity(r.old ? 0.5 : 1)));
  }

  used(t, r) {
    const words = !r ? "–" : r.level === "full" ? "at limit" : `${r.percent}% used`;
    return div().w(56).flex_none().text_right().text_color(r && !r.old ? t.foreground : t.muted).child(words);
  }

  aboutLimit(l, r, now) {
    const read = `read ${m.duration(now - l.readAt)} ago`;
    if (!r) return `${cap(l.name)}: ${l.used == null ? "not read yet" : `reset since it was ${read}`}`;
    const reset = l.resets ? `resets in ${m.duration(l.resets - now)} (${new Date(l.resets).toDateString().slice(0, 3)} ${clock(l.resets)})` : null;
    return [`${cap(l.name)}: ${Math.round(r.used)}% used`, reset, r.old ? `${read}, it may be more by now` : read].filter(Boolean).join(" · ");
  }

  limitRow(t, id, l, now) {
    const r = m.room(l, now);
    const own = /\((.+)\)$/.exec(l.name)?.[1]; // "weekly (opus)" is that model's week
    return h_flex().id(`limit-${id}-${l.name}`).h(18).flex_none().pl(8).pr(8).gap(8).items_center().text_size(11.5)
      .tooltip(this.aboutLimit(l, r, now))
      .child(div().w(50).flex_none().truncate().text_color(t.muted).child(cap(own ?? l.name)))
      .child(this.bar(t, r)).child(this.used(t, r))
      .when(!this.narrow, (el) => el.child(
        div().w(50).flex_none().text_right().truncate().text_color(t.muted).child(l.resets > now ? m.duration(l.resets - now) : "")));
  }

  // card: pointed at on the folded panel, so all of it shows and nothing folds.
  group(t, g, now, card = false) {
    const open = card || !this.folded.has(g.id);
    const limits = m.shownLimits(g.account);
    const read = m.oldReading(g.account, now); // the numbers below are faded then, and this says why
    return v_flex().flex_none().pt(card ? 0 : 10).child(
      h_flex().id(`account-${g.id}`).h(24).flex_none().px(8).gap(6).items_center().rounded(7)
        .when(!card, (el) => el.cursor_pointer().hover((h) => h.bg(t.hover))
          .tooltip(`${plural(g.count, "session")} on ${g.name}. Click to ${open ? "fold" : "show"} them.`)
          .on_click((_e, cx) => { if (open) this.folded.add(g.id); else this.folded.delete(g.id); cx.notify(); }))
        .child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(g.name))
        .when(Boolean(g.account?.plan), (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child(g.account.plan)))
        .child(div().flex_1())
        .child(div().flex_none().text_size(11).text_color(t.muted).child(
          [open ? null : plural(g.count, "session"), read ? `read ${m.short(now - read)} ago` : null].filter(Boolean).join(" · "))))
      .children(limits.map((l) => this.limitRow(t, g.id, l, now)))
      .when(!limits.length, (el) => el.child(
        div().px(8).pb(2).text_size(11.5).text_color(t.muted).child(g.account ? "Room unknown: no limit read yet" : "Room unknown")))
      .when(open && g.rows.length > 0, (el) => el.child(v_flex().pt(3).children(g.rows.map((s) => this.row(t, s, now, m.needsYou(s) ? this.why(s, now, true) : null)))));
  }

  other(t, a, now) {
    const tight = m.tightest(a, now);
    return h_flex().id(`other-${a.id}`).h(22).flex_none().px(8).gap(8).items_center().text_size(11.5)
      .tooltip([a.name + (a.plan ? ` (${a.plan})` : ""), tight ? this.aboutLimit(tight.limit, tight.room, now) : "room unknown"].join(" · "))
      .child(div().w(this.narrow ? 80 : 108).flex_none().truncate().text_color(t.foreground).child(a.name))
      .child(this.bar(t, tight?.room)).child(this.used(t, tight?.room));
  }

  // A computer Fleet knows: how busy it is, or why nobody can tell.
  machine(t, c, sessions, now) {
    const r = m.load(c, now), name = c.name ?? "This computer";
    const row = h_flex().id(`machine-${c.name ?? ""}`).w_full().h(22).px(8).gap(8).items_center().rounded(7).text_size(11.5).hover((h) => h.bg(t.hover))
      .role(c.name ? "button" : "list_item").accessibility_label(`${name}: ${r?.words ?? m.silence(c, now)}`)
      .when(Boolean(c.name), (el) => el.cursor_pointer().on_click(() => this.go(c)))
      .child(picture(c).size(14).flex_none().text_color(t.muted))
      .child(div().w(this.narrow ? 72 : 86).flex_none().truncate().text_color(t.foreground).child(name));
    return this.card(t, `card-machine-${c.name ?? ""}`, this.busyness(t, c, row, now), () => this.about(t, c, sessions, now), 350).w_full();
  }

  busyness(t, c, row, now) {
    const r = m.load(c, now);
    return !r ? row.child(div().flex_1().min_w(0).truncate().text_right().text_color(t.muted).child(m.silence(c, now)))
      : row.child(this.bar(t, r)).child(div().w(64).flex_none().text_right().text_color(r.old ? t.muted : t.foreground).child(r.words));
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
      .when(Boolean(c.problem), (el) => el.child(line(cap(c.problem))));
    if (!c.name) return card.child(line(`${plural(there.length, "session")} and ${plural(accounts.length, "account")} here`));
    return card
      .child(this.heading(t, there.length ? "Sessions there" : "No sessions there"))
      .children(there.map((s) => this.row(t, s, now, m.needsYou(s) ? this.why(s, now) : null, true)))
      .when(accounts.length > 0, (el) => el.child(this.heading(t, "Accounts there")).children(accounts.map((a) => this.other(t, a, now))))
      .when(Boolean(c.fleet), (el) => el.child(line(`Fleet ${c.fleet} there is older than here. To update it: fleet machines install ${c.name}`)))
      .when(c.tmux === false, (el) => el.child(line("There is no tmux: work there stops when the connection does.")))
      .child(h_flex().id("go").flex_none().mx(8).mt(10).mb(4).h(28).gap(6).items_center().justify_center().rounded(7).border(1).border_color(t.border)
        .text_size(12).cursor_pointer().hover((h) => h.bg(t.hover)).role("button").on_click(() => this.go(c))
        .child(svg("mods/workspace-chrome/terminal.svg").size(14).text_color(t.muted)).child(`Open a terminal on ${c.name}`));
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

  button(t, id, label, icon, action) {
    return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(7).text_color(t.muted)
      .role("button").accessibility_label(label).tooltip(label)
      .when(Boolean(action), (el) => el.cursor_pointer().hover((h) => h.bg(t.hover).text_color(t.foreground)).on_click(action))
      .child(icon);
  }

  // An account on the folded panel: how much of its tightest limit is used, or when it is back.
  ring(t, tight, now, busy) {
    const r = tight?.room, color = this.color(t, r), part = r ? Math.min(1, Math.max(0.03, r.used / 100)) : 0;
    const line = (p, c) => globalThis.window.paint_path(arc(p), c).absolute().top(0).left(0).size_full();
    const end = (p) => { const [x, y] = place(2 * Math.PI * p); return div().absolute().left(x - LINE / 2).top(y - LINE / 2).size(LINE).rounded_full().bg(color); };
    const words = !r ? "–" : r.level === "full" && tight.limit.resets > now ? m.short(tight.limit.resets - now) : `${r.percent}%`;
    return h_flex().relative().size(RING).flex_none().items_center().justify_center()
      .child(line(1, `${color}33`))
      .when(part > 0, (el) => el.child(div().absolute().top(0).left(0).size_full().opacity(r.old ? 0.5 : 1)
        .child(line(part, color)).when(part < 1 && !r.old, (el) => el.child(end(0)).child(end(part)))))
      .child(div().text_size(10.5).font_semibold().text_color(r && !r.old ? t.foreground : t.muted).child(words))
      .when(busy, (el) => el.child(h_flex().absolute().right(-4).bottom(-3).size(15).items_center().justify_center().rounded_full().bg(t.chrome)
        .child(svg(SPINNER).size(11).text_color(t.working).spin(900))));
  }

  // The folded panel: how many need you, a ring for each account in use, how many others there
  // are, and the other computers. Pointing at one shows what the open panel has on it.
  strip(t, v, sessions, now, stale) {
    const open = () => this.fold();
    const names = this.data.accounts.map((a) => a.name), used = v.inUse.filter((g) => g.account);
    const others = this.data.machines.filter((c) => c.name);
    const disc = (color, words) => h_flex().size(RING).flex_none().items_center().justify_center().rounded_full()
      .bg(`${color}26`).text_color(color).text_size(13).font_semibold().child(words);
    const item = (id, words, image, label, content) => this.card(t, `strip-${id}`,
      v_flex().id(`strip-item-${id}`).w(m.STRIP - 4).flex_none().py(5).gap(3).items_center().rounded(8)
        .cursor_pointer().hover((h) => h.bg(t.hover)).role("button").accessibility_label(words).on_click(open)
        .child(image)
        .child(div().max_w(m.STRIP - 6).truncate().text_size(10).line_height("13px").text_color(t.muted).child(label)), content);
    const account = (g) => {
      const tight = m.tightest(g.account, now), r = tight?.room;
      const mine = v.needs.filter((s) => (s.account ?? "") === g.id);
      return item(g.id, `${g.name}: ${!r ? "room unknown" : r.level === "full" ? "at its limit" : `${r.percent}% used`}`,
        this.ring(t, tight, now, g.rows.some(m.works)), m.brief(g.name, names),
        () => this.group(t, { ...g, rows: [...mine, ...g.rows] }, now, true));
    };
    const machine = (c) => {
      const r = m.load(c, now), dot = !r || r.old ? t.dim : this.color(t, r);
      return item(`machine-${c.name}`, `${c.name}: ${r?.words ?? m.silence(c, now)}`,
        div().relative().flex_none().child(picture(c).size(18).text_color(t.muted))
          .child(div().absolute().right(-3).bottom(-2).size(8).rounded_full().bg(dot).border(1.5).border_color(t.chrome)),
        m.brief(c.name, others.map((x) => x.name)), () => this.about(t, c, sessions, now));
    };
    return v_flex().id("fleet").size_full().min_h(0).items_center().bg(t.chrome).on_size_change((_size, cx) => this.settle(cx))
      .child(h_flex().h(46).flex_none().pt(11).items_center()
        .child(this.button(t, "fleet-fold", "Expand panel", svg("mods/fleet/fold.svg").size(15), open)))
      .child(v_flex().id("fleet-strip").w_full().flex_1().min_h(0).pt(2).pb(12).gap(3).items_center().overflow_y_scrollbar().mode("hover")
        .opacity(stale ? 0.65 : 1)
        .when(Boolean(this.error), (el) => el.child(item("error", "Fleet didn't answer", disc(t.muted, "!"), "Fleet", () => this.problem(t).mx(0).mt(0).bg(t.popover))))
        .when(!this.data.sessions && !this.error, (el) => el.child(v_flex().py(14).child(svg(SPINNER).size(14).text_color(t.muted).spin(900))))
        .when(v.needs.length > 0, (el) => el.child(item("needs", `${v.needs.length} need you`, disc(t.blocked, String(v.needs.length)), v.needs.length === 1 ? "needs you" : "need you",
          () => v_flex().child(this.heading(t, "Needs you", t.blocked).pt(2)).children(v.needs.map((s) => this.row(t, s, now, this.why(s, now)))))))
        .children(used.map(account))
        .when(v.others.length > 0, (el) => el.child(item("others", `${v.others.length} ${used.length ? "other " : ""}accounts`,
          disc(t.muted, `${used.length ? "+" : ""}${v.others.length}`), used.length ? "others" : "accounts",
          () => v_flex().child(this.heading(t, used.length ? "Other accounts" : "Accounts").pt(2)).children(v.others.map((a) => this.other(t, a, now)))))))
      .when(others.length > 0, (el) => el.child(this.bottom(t, "fleet-strip-machines", (list) => list.py(6).items_center().children(others.map(machine)))));
  }

  // Below the list that fills the panel: as high as what is in it, until that is too much.
  bottom(t, id, fill) {
    return v_flex().w_full().flex_none().border_t(1).border_color(t.border)
      .child(fill(v_flex().id(id).max_h(tall() * 0.4)).overflow_y_scrollbar().mode("hover"));
  }

  heading(t, words, color = t.muted) {
    return div().flex_none().px(8).pt(12).pb(3).text_size(11.5).font_medium().text_color(color).child(words);
  }

  note(t, title, body) {
    return v_flex().flex_none().mx(8).mt(8).px(10).py(8).gap(3).rounded(8).bg(t.raised).text_size(12)
      .child(div().font_medium().text_color(t.foreground).child(title))
      .child(div().text_color(t.muted).child(body));
  }

  problem(t) {
    if (this.missing) return this.note(t, "Can't find Fleet", "Install it with brew install pesnik/tap/fleet and run fleet setup. If it is somewhere unusual, name it in the layout: \"props\": { \"fleet\": \"/path/to/fleet\" }.");
    return this.note(t, "Fleet didn't answer", `${cap(this.error)}. ${this.data.sessions ? "Below is what it said last." : "Trying again soon."}`);
  }

  render(cx) {
    const t = theme();
    const now = this.drawn = Date.now();
    const live = new Map(agents().map((a) => [a.address, a]));
    const sessions = (this.data.sessions ?? []).map((s) => m.withLive(s, live.get(this.found[s.key])));
    const v = m.arrange(sessions, this.data.accounts, now);
    const stale = this.data.sessions && now - this.data.sessionsAt > STALE;
    const summary = !v.count ? "" : stale ? `as of ${m.duration(now - this.data.sessionsAt)} ago`
      : v.working ? `${v.working} of ${v.count} working` : plural(v.count, "session");
    const block = m.ownBlock(layout());
    if (block && m.isStrip(block.size.px)) {
      this.narrow = false; // its cards aren't
      return this.strip(t, v, sessions, now, stale);
    }
    return v_flex().id("fleet").size_full().min_h(0).bg(t.chrome).text_size(13).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        this.settle(cx);
        const narrow = width / (settings().zoom || 1) < NARROW;
        if (narrow === this.narrow) return;
        this.narrow = narrow;
        cx.notify();
      })
      .child(h_flex().h(46).flex_none().pt(11).pl(16).pr(15).gap(8).items_center() // level with the tabs
        .child(svg("mods/fleet/fleet.svg").size(14).flex_none().text_color(t.foreground))
        .child(div().flex_none().font_semibold().child("Fleet"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(summary))
        .child(h_flex().flex_none().gap(2)
          .child(this.asked || (this.reading && !this.data.sessions) ? this.button(t, "fleet-refresh", "Asking Fleet…", svg(SPINNER).size(13).spin(900))
            : this.button(t, "fleet-refresh", `${this.data.sessionsAt ? `Read ${m.duration(now - this.data.sessionsAt)} ago. ` : ""}Click to read everything again, limits too.`,
              svg("mods/fleet/refresh.svg").size(14), (_e, cx) => this.read(cx, true)))
          .when(Boolean(block), (el) => el.child(this.button(t, "fleet-fold", "Fold panel", svg("mods/fleet/fold.svg").size(15), () => this.fold())))))
      .when(Boolean(this.error), (el) => el.child(this.problem(t)))
      .child(v_flex().id("fleet-list").flex_1().min_h(0).px(8).pb(12).overflow_y_scrollbar().mode("hover")
        .when(!this.data.sessions && !this.error, (el) => el.child(div().px(8).pt(4).text_size(12).text_color(t.muted).child("Asking Fleet for your sessions…")))
        .when(this.data.sessions?.length === 0, (el) => el.child(div().px(8).pt(4).text_size(12).text_color(t.muted).child("No sessions are running.")))
        .child(v_flex().flex_none().opacity(stale ? 0.65 : 1)
          .when(v.needs.length > 0, (el) => el.child(this.heading(t, "Needs you", t.blocked)).children(v.needs.map((s) => this.row(t, s, now, this.why(s, now)))))
          .children(v.inUse.map((g) => this.group(t, g, now)))
          .when(v.others.length > 0, (el) => el.child(this.heading(t, "Other accounts").mt(6)).children(v.others.map((a) => this.other(t, a, now))))))
      // Below the list, not in it: they stay in sight however long that gets.
      .when(this.data.machines.length > 0, (el) => el.child(this.bottom(t, "fleet-machines", (list) => list.px(8).pb(8)
        .child(this.heading(t, "Machines").pt(8)).children(this.data.machines.map((c) => this.machine(t, c, sessions, now))))));
  }
}
