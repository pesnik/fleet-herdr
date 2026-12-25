// A menu at the pointer, like Herdr's own. A row leads to more rows in its place, which Fleet may
// take a moment for. What a row does happens in the panel, which stays when this closes.

import { div } from "gpui-kit";
import { ScrollHandle, h_flex, v_flex } from "gpui-base";
import { closeOverlay, props, theme } from "herdr";
import { icon, spinner } from "./look.js";
import { problem } from "./model.js";
import { about } from "./open.js";

const MOST = 12; // rows, before it scrolls

export class Menu {
  init(p, cx) {
    this.about = about(p);
    if (!this.about) return void closeOverlay(p.overlay);
    this.path = [{ rows: this.about.rows, at: -1 }];
    this.scroll = ScrollHandle.new();
    this.focus = cx.focus_handle();
    this.focus.focus();
  }

  choose(row, cx) {
    if (!row || row.head) return;
    if (!row.more) {
      closeOverlay(props().overlay);
      return this.about.owner.do(row.act);
    }
    const level = { title: row.label, rows: null, at: -1 };
    this.path.push(level);
    cx.spawn(async (cx) => {
      try { level.rows = await row.more(); } catch (e) { level.rows = [{ head: problem(e) }]; }
      if (!level.rows.length) level.rows = [{ head: "Nothing here" }];
      cx.notify();
    });
  }

  back() {
    if (this.path.length > 1) return void this.path.pop();
    closeOverlay(props().overlay);
    this.about.owner.field?.focus(); // in a dialog, back to typing
  }

  key(e, cx) {
    const level = this.path.at(-1), rows = level.rows ?? [];
    const step = { up: -1, down: 1 }[e.key];
    if (step) {
      let at = level.at < 0 && step < 0 ? rows.length : level.at;
      do at += step; while (rows[at]?.head);
      if (rows[at]) this.scroll.scroll_to_item(level.at = at);
    } else if (/^[\p{L}\p{N}]$/u.test(e.key)) { // to the first row that starts with what is typed
      this.typed = Date.now() - this.typedAt < 900 ? this.typed + e.key : e.key;
      this.typedAt = Date.now();
      const at = rows.findIndex((r) => r.label?.toLowerCase().startsWith(this.typed));
      if (at >= 0) this.scroll.scroll_to_item(level.at = at);
    } else if (e.key === "enter" || (e.key === "right" && rows[level.at]?.more)) this.choose(rows[level.at], cx);
    else if (e.key === "escape" || e.key === "left") this.back();
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  render() {
    if (!this.path) return div();
    const t = theme(), level = this.path.at(-1), rows = level.rows ?? [];
    const line = () => div().flex_none().mx(7).my(4).h(1).bg(t.border);
    const row = (r, i) => (r.head ? div().flex_none().px(8).pt(i ? 8 : 4).pb(3).text_size(11.5).text_color(t.muted).child(r.head)
      : h_flex().id(`row-${this.path.length}-${i}`).h(31).px(8).gap(9).rounded(7).items_center().flex_none().cursor_pointer()
        .role("menu_item").accessibility_label(r.label).when(i === level.at, (el) => el.bg(t.selected)).hover((h) => h.bg(t.hover))
        .on_click((_e, cx) => { this.choose(r, cx); cx.notify(); })
        .child(r.icon ? icon(r.icon).text_color(t.muted) : div().w(14).flex_none().when(Boolean(r.checked), (el) => el.child(icon("check"))))
        .child(div().flex_1().min_w(0).truncate().child(r.label))
        .when(Boolean(r.hint), (el) => el.child(div().flex_none().max_w(110).truncate().text_size(11).text_color(t.muted).child(r.hint)))
        .when(Boolean(r.more), (el) => el.child(icon("chevron-right", 11).text_color(t.dim))));
    return v_flex().id("fleet-menu").track_focus(this.focus).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8).text_color(t.foreground)
      .on_key_down((e, cx) => this.key(e, cx))
      .when(this.path.length > 1, (el) => el.child(h_flex().id("back").h(27).px(8).gap(9).rounded(7).items_center().flex_none().cursor_pointer().hover((h) => h.bg(t.hover))
        .on_click((_e, cx) => { this.back(); cx.notify(); })
        .child(icon("chevron-left", 12).text_color(t.dim)).child(div().text_size(12).font_medium().text_color(t.muted).child(level.title))))
      .when(!level.rows, (el) => el.child(h_flex().h(31).px(8).gap(9).items_center().text_color(t.muted).child(spinner(t)).child("Asking Fleet…")))
      .child(v_flex().id("rows").min_h(0).when(rows.length > MOST, (el) => el.h(MOST * 31).overflow_y_scrollbar().mode("hover").track_scroll(this.scroll))
        .children(rows.map((r, i) => (r.line ? v_flex().flex_none().child(line()).child(row(r, i)) : row(r, i)))));
  }
}
