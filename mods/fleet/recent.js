// Recent conversations on every computer, running or ended: type to find one, Enter to go on with it.

import { div } from "gpui-kit";
import { ScrollHandle, h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import { icon, list, spinner } from "./look.js";
import { sessionRows } from "./menus.js";
import * as m from "./model.js";
import { Sheet } from "./sheet.js";

const ROW = 44, MOST = 120; // rows drawn at once

export class Recent extends Sheet {
  begin(cx) {
    this.list = this.panel.recently ?? []; // from the last time, until Fleet answers
    this.like = "";
    this.at = 0;
    this.scroll = ScrollHandle.new();
    this.field = this.text({ placeholder: "Find by title, project, account, machine or id…" },
      (typed) => { this.like = typed.trim().toLowerCase(); this.at = 0; this.scroll.scroll_to_item(0); }, () => this.go(this.rows()[this.at]));
    this.looking = true;
    this.without = [];
    cx.spawn(async (cx) => {
      try {
        // The newest here at once, then the older ones and the other computers', which take longer.
        // Put together, so that a busy computer doesn't push out the older ones of this one.
        const { machines, version } = this.panel.data, far = machines.length > 0 && m.atLeast(version, m.ASKS_ANYWHERE);
        let all = [];
        const add = async (since, limit, ...more) => {
          const said = await this.panel.call(["sessions", "--recent", "--json", "--since", since, "--limit", String(limit), ...more]);
          all = m.together(all, m.readRecent(this.panel.answer(said)));
          if (more.length) this.without = m.without(said.stderr);
          // What was there from the last time stays until as much is known again.
          if (all.length >= this.list.length) this.list = this.panel.recently = all;
          cx.notify();
        };
        await add("7d", 30);
        await Promise.all([add("90d", 300), far && add("90d", 300, "--anywhere")]);
        this.list = this.panel.recently = all;
      } catch (e) { this.error = m.problem(e); }
      this.looking = false;
      cx.notify();
    });
  }

  rows() {
    if (!this.like) return this.list;
    const words = this.like.split(/\s+/);
    return this.list.filter((c) => { const all = `${c.title} ${c.project} ${this.who(c)} ${c.machine ?? "this computer"} ${c.id}`.toLowerCase(); return words.every((w) => all.includes(w)); });
  }

  who(c) {
    return this.panel.data.accounts.find((a) => a.id === c.account)?.name ?? c.accountName;
  }

  // One that runs is known better from the panel: its terminal, and whether it can be shown.
  known(c) {
    return this.panel.data.sessions?.find((s) => s.key === c.key) ?? c;
  }

  go(c) {
    if (!c) return;
    this.close();
    this.panel.do(() => this.panel.show(this.known(c)));
  }

  key(e) {
    const step = { up: -1, down: 1, pageup: -8, pagedown: 8 }[e.key];
    if (!step) return false;
    this.at = Math.max(0, Math.min(this.rows().length - 1, MOST - 1, this.at + step));
    this.scroll.scroll_to_item(this.at);
    return true;
  }

  // What its menu offers happens in the panel, and this closes.
  more(c) {
    const { panel } = this, close = this.close.bind(this);
    const through = (rows) => rows.map((r) => ({ ...r, act: r.act && ((cx) => { close(); panel.do(r.act); }), more: r.more && (async () => through(await r.more())) }));
    this.menu(through(sessionRows(panel, this.known(c))));
  }

  render(cx) {
    if (!this.about) return div();
    const t = theme(), now = Date.now(), rows = this.rows();
    const row = (c, i) => {
      const way = this.panel.way(this.known(c)), over = this.over === c.key;
      return h_flex().id(`recent-${c.key}`).h(ROW).px(9).gap(10).flex_none().items_center().rounded(8).when(i === this.at, (el) => el.bg(t.selected)).hover((h) => h.bg(t.hover))
        .role("list_item").accessibility_label(c.title).tooltip(way ?? "It runs in a terminal of its own, which Fleet can't show")
        .cursor_pointer().on_click(() => this.go(c)).on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.more(c); })
        .on_hover((on, cx) => { if (on || over) { this.over = on ? c.key : null; cx.notify(); } })
        .child(div().size(7).flex_none().rounded_full().when(c.alive, (el) => el.bg(t.ansi2)).when(!c.alive, (el) => el.border(1.5).border_color(t.dim)))
        .child(v_flex().flex_1().min_w(0).child(div().truncate().child(c.title))
          .child(div().truncate().text_size(11.5).text_color(t.muted).child([c.project, this.who(c), c.machine && `on ${c.machine}`, c.alive ? "running" : null].filter(Boolean).join(" · "))))
        .child(over ? h_flex().id(`dots-${c.key}`).size(26).flex_none().items_center().justify_center().rounded(7).text_color(t.muted).hover((h) => h.bg(t.selected).text_color(t.foreground))
          .role("button").accessibility_label("More").on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); this.more(c); }).child(icon("more", 14))
          : div().flex_none().text_size(11.5).text_color(t.muted).child(c.at ? m.short(now - c.at) : ""));
    };
    return this.frame(cx, "Recent conversations", [
      h_flex().flex_none().gap(10).items_center().child(this.line(t, this.field)).when(this.looking, (el) => el.child(spinner(t))),
      this.error && div().flex_none().text_size(12).text_color(t.muted).child(m.cap(this.error)),
      !rows.length && !this.looking && !this.error && div().flex_none().py(14).text_color(t.muted).child(this.like ? "Nothing found." : "No conversations in the last 90 days."),
      rows.length > 0 && list("recent", rows.slice(0, MOST).map(row), ROW, 9.5, this.scroll),
      !rows.length && this.looking && div().flex_none().h(6 * ROW),
      rows.length > MOST && div().flex_none().text_size(11.5).text_color(t.muted).child(`${rows.length - MOST} more: type to find them.`),
      this.without.length > 0 && div().flex_none().text_size(11.5).text_color(t.muted).child(`Without ${this.without.join(", ")}: no answer.`),
    ]);
  }
}
