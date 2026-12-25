// Fleet in Herdr: what needs you, then every account with the room it has left and
// the sessions using it. It only reads (`fleet sessions`, `fleet status`); it never
// moves work, switches an account or opens a sign-in file.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, exec, home, props, run, settings, terminals, theme, window } from "herdr";
import * as m from "./model.js";

// A reading costs Fleet a look through every agent's files, so it is done gently, and
// only while someone can see the panel.
const SESSIONS_EVERY = 60_000;
const ACCOUNTS_EVERY = 120_000;
const STALE = 180_000;
const NARROW = 270; // px; below it a row keeps its name and a limit its number
const SPINNER = "mods/workspace-chrome/spinner.svg";

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const tilde = (path) => (path.startsWith(home()) ? `~${path.slice(home().length)}` : path);
const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);

export default class Fleet extends View {
  init(_props, cx) {
    this.folded = new Set();
    this.found = {};
    this.next = 0;
    // The last reading, so the panel has something to show (with its age) while Fleet looks.
    try { this.data = JSON.parse(localStorage.getItem("last")); } catch { /* unreadable: read again */ }
    if (!Array.isArray(this.data?.sessions)) this.data = { sessions: null, sessionsAt: 0, accounts: [], accountsAt: 0 };
    if (checking()) return;
    this.read(cx);
    cx.timer.every(5_000, (cx) => {
      if (!window()?.visible) return;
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
    if (this.reading) return;
    this.reading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.data.sessions = m.readSessions(await this.ask(["sessions", "--json"]));
        this.data.sessionsAt = Date.now();
        await this.locate();
        cx.notify();
        if (asked || Date.now() - this.data.accountsAt >= ACCOUNTS_EVERY) {
          const status = asked
            ? await this.ask(["status", "--json", "--refresh", "--max-age", "60"], 180_000)
            : await this.ask(["status", "--json"]);
          this.data.accountsAt = Date.now();
          this.data.accounts = m.readAccounts(status, this.data.accountsAt);
        }
        this.error = null;
        try { localStorage.setItem("last", JSON.stringify(this.data)); } catch { /* only the next start is slower */ }
      } catch (e) {
        this.error = m.problem(e);
      }
      this.reading = false;
      this.next = Date.now() + SESSIONS_EVERY;
      cx.notify();
    });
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

  how(s, now) {
    const what = {
      waiting: "Waiting for you", working: "Working", busy: "Working", shell: "Running a command", idle: "Idle",
      limited: `Stopped at the ${s.limit ?? "usage"} limit${s.resets > now ? `, resets in ${m.duration(s.resets - now)}` : ""}`,
    }[s.status] ?? "Can't tell what it is doing";
    if (s.asOf) return `${what}, as of ${m.duration(now - s.asOf)} ago`;
    return s.since ? `${what} for ${m.duration(now - s.since)}` : what;
  }

  mark(t, s) {
    const box = h_flex().w(14).h(19).flex_none().items_center().justify_center();
    if (m.works(s)) return box.child(svg(SPINNER).size(12).text_color(t.working).spin(900));
    if (m.needsYou(s)) return box.child(div().size(8).rounded_full().bg(t.blocked));
    return box.child(div().size(7).rounded_full().border(1.5).border_color(t.idle ?? t.dim));
  }

  // One line; two when there is a reason to give, or another computer to name.
  row(t, s, now, why = null) {
    const at = this.found[s.key];
    const project = s.project === s.name ? null : s.project;
    const where = [project, s.machine].filter(Boolean).join(" on ");
    const below = why ?? (s.asOf ? `${where}, as of ${m.short(now - s.asOf)} ago` : s.machine ? where : null);
    const beside = !this.narrow && (why || !s.machine) ? where : null;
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

  // A bar that fills with what is used, and in words what is left.
  bar(t, r) {
    const color = r ? { ok: t.ansi2, low: t.ansi3, full: t.blocked }[r.level] : t.dim;
    return div().flex_1().min_w(24).h(5).rounded_full().overflow_hidden().bg(`${color}33`)
      .when(Boolean(r) && r.used > 0, (el) => el.child(
        div().h(5).w(`${Math.max(3, r.used)}%`).rounded_full().bg(color).opacity(r.old ? 0.5 : 1)));
  }

  left(t, r) {
    const words = !r ? "–" : r.level === "full" ? "at limit" : `${r.left}% left`;
    return div().w(56).flex_none().text_right().text_color(r && !r.old ? t.foreground : t.muted).child(words);
  }

  aboutLimit(l, r, now) {
    const read = `read ${m.duration(now - l.readAt)} ago`;
    if (!r) return `${cap(l.name)}: ${l.used == null ? "not read yet" : `reset since it was ${read}`}`;
    const reset = l.resets ? `resets in ${m.duration(l.resets - now)} (${new Date(l.resets).toDateString().slice(0, 3)} ${clock(l.resets)})` : null;
    return [`${cap(l.name)}: ${Math.round(r.used)}% used`, reset, r.old ? `${read}, there may be less left now` : read].filter(Boolean).join(" · ");
  }

  limitRow(t, id, l, now) {
    const r = m.room(l, now);
    const own = /\((.+)\)$/.exec(l.name)?.[1]; // "weekly (opus)" is that model's week
    return h_flex().id(`limit-${id}-${l.name}`).h(18).flex_none().pl(8).pr(8).gap(8).items_center().text_size(11.5)
      .tooltip(this.aboutLimit(l, r, now))
      .child(div().w(50).flex_none().truncate().text_color(t.muted).child(cap(own ?? l.name)))
      .child(this.bar(t, r)).child(this.left(t, r))
      .when(!this.narrow, (el) => el.child(
        div().w(50).flex_none().text_right().truncate().text_color(t.muted).child(l.resets > now ? m.duration(l.resets - now) : "")));
  }

  group(t, g, now) {
    const open = !this.folded.has(g.id);
    const limits = m.shownLimits(g.account);
    const read = m.oldReading(g.account, now); // the numbers below are faded then, and this says why
    return v_flex().flex_none().pt(10).child(
      h_flex().id(`account-${g.id}`).h(24).flex_none().px(8).gap(6).items_center().rounded(7).cursor_pointer().hover((h) => h.bg(t.hover))
        .tooltip(`${plural(g.count, "session")} on ${g.name}. Click to ${open ? "fold" : "show"} them.`)
        .on_click((_e, cx) => { if (open) this.folded.add(g.id); else this.folded.delete(g.id); cx.notify(); })
        .child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(g.name))
        .when(Boolean(g.account?.plan), (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child(g.account.plan)))
        .child(div().flex_1())
        .child(div().flex_none().text_size(11).text_color(t.muted).child(
          [open ? null : plural(g.count, "session"), read ? `read ${m.short(now - read)} ago` : null].filter(Boolean).join(" · "))))
      .children(limits.map((l) => this.limitRow(t, g.id, l, now)))
      .when(!limits.length, (el) => el.child(
        div().px(8).pb(2).text_size(11.5).text_color(t.muted).child(g.account ? "Room unknown: no limit read yet" : "Room unknown")))
      .when(open && g.rows.length > 0, (el) => el.child(v_flex().pt(3).children(g.rows.map((s) => this.row(t, s, now)))));
  }

  other(t, a, now) {
    const tight = m.tightest(a, now);
    return h_flex().id(`other-${a.id}`).h(22).flex_none().px(8).gap(8).items_center().text_size(11.5)
      .tooltip([a.name + (a.plan ? ` (${a.plan})` : ""), tight ? this.aboutLimit(tight.limit, tight.room, now) : "room unknown"].join(" · "))
      .child(div().w(this.narrow ? 80 : 108).flex_none().truncate().text_color(t.foreground).child(a.name))
      .child(this.bar(t, tight?.room)).child(this.left(t, tight?.room));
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
    return this.note(t, "Fleet didn't answer", `${cap(this.error)}. ${this.data.sessions ? "Below is what it said last." : "Trying again every minute."}`);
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
    const names = new Map(this.data.accounts.map((a) => [a.id, a]));
    const why = (s) => {
      const account = names.get(s.account);
      const r = m.tightest(account, now)?.room;
      return [s.status === "limited" ? `${cap(s.limit ?? "usage")} limit${s.resets > now ? `, resets in ${m.duration(s.resets - now)}` : ""}` : "Waiting for you",
        account?.name ?? s.accountName, s.status !== "limited" && r && !r.old ? `${r.left}% left` : null].filter(Boolean).join(" · ");
    };

    return v_flex().id("fleet").size_full().min_h(0).bg(t.chrome).text_size(13).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        const narrow = width / (settings().zoom || 1) < NARROW;
        if (narrow === this.narrow) return;
        this.narrow = narrow;
        cx.notify();
      })
      .child(h_flex().h(46).flex_none().pt(11).pl(16).pr(10).gap(8).items_center() // level with the tabs
        .child(svg("mods/fleet/fleet.svg").size(14).flex_none().text_color(t.foreground))
        .child(div().flex_none().font_semibold().child("Fleet"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(summary))
        .child(h_flex().id("fleet-refresh").size(26).flex_none().items_center().justify_center().rounded(7).text_color(t.muted)
          .role("button").accessibility_label("Read everything again")
          .tooltip(this.reading ? "Asking Fleet…" : `${this.data.sessionsAt ? `Read ${m.duration(now - this.data.sessionsAt)} ago. ` : ""}Click to read everything again, limits too.`)
          .when(!this.reading, (el) => el.cursor_pointer().hover((h) => h.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.read(cx, true)))
          .child(this.reading ? svg(SPINNER).size(13).spin(900) : svg("mods/fleet/refresh.svg").size(14))))
      .when(Boolean(this.error), (el) => el.child(this.problem(t)))
      .child(v_flex().id("fleet-list").flex_1().min_h(0).px(8).pb(12).overflow_y_scrollbar().mode("hover")
        .when(!this.data.sessions && !this.error, (el) => el.child(div().px(8).pt(4).text_size(12).text_color(t.muted).child("Asking Fleet for your sessions…")))
        .when(this.data.sessions?.length === 0, (el) => el.child(div().px(8).pt(4).text_size(12).text_color(t.muted).child("No sessions are running.")))
        .child(v_flex().flex_none().opacity(stale ? 0.65 : 1)
          .when(v.needs.length > 0, (el) => el.child(this.heading(t, "Needs you", t.blocked)).children(v.needs.map((s) => this.row(t, s, now, why(s)))))
          .children(v.inUse.map((g) => this.group(t, g, now)))
          .when(v.others.length > 0, (el) => el.child(this.heading(t, "Other accounts").mt(6)).children(v.others.map((a) => this.other(t, a, now))))));
  }
}
