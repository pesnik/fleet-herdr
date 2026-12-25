// What the dialogs have in common: Herdr's own look, closing, text fields and choices.

import { div } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import { closeOverlay, props, theme } from "herdr";
import { button, icon } from "./look.js";
import { Desk, about } from "./open.js";

export class Sheet extends Desk {
  init(p, cx) {
    this.about = about(p);
    if (!this.about) return void closeOverlay(p.overlay);
    this.panel = this.about.panel;
    this.focus = cx.focus_handle();
    this.focus.focus();
    this.listen(cx);
    this.begin(cx);
    this.field?.focus();
    cx.timer.after(600, () => { if (!this.active) this.field?.focus(); }); // as Herdr's own dialogs
  }

  close() {
    closeOverlay(props().overlay);
  }

  // Follows a text field: what is typed, and whether the keyboard is on it.
  follow(state, change, submit) {
    state.on("change", (_e, cx) => { change(state.value(), cx); cx.notify(); });
    state.on("submit", submit);
    state.on("focus", (_e, cx) => { this.active = state; cx.notify(); });
    state.on("blur", (_e, cx) => { if (this.active === state) this.active = null; cx.notify(); });
    return state;
  }

  text(options, change, submit) {
    return this.follow(InputState.new(options), change, submit);
  }

  // How a field looks, whatever kind it is.
  box(t, el, state) {
    return el.px(10).rounded(8).border(1).border_color(state && this.active === state ? t.accent : t.input ?? t.border)
      .bg(t.background).text_size(12.8).text_color(t.foreground);
  }

  line(t, state) {
    return this.box(t, Input.new(state).h(34).flex_1().min_w(0), state);
  }

  // One of several: a click shows them at the pointer.
  select(t, id, words, rows, { hint = null, width = 300 } = {}) {
    return this.box(t, h_flex().id(id).h(34).flex_1().min_w(0).gap(8).items_center()).cursor_pointer().hover((h) => h.bg(t.hover))
      .role("button").accessibility_label(words).on_click(() => this.menu(rows(), width))
      .child(div().flex_1().min_w(0).truncate().child(words))
      .when(Boolean(hint), (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child(hint)))
      .child(icon("chevron-down", 11).text_color(t.dim));
  }

  label(t, words) {
    return div().flex_none().pt(4).text_size(11.5).text_color(t.muted).child(words);
  }

  frame(cx, title, body, buttons = []) {
    const t = theme();
    return v_flex().id("fleet-sheet").track_focus(this.focus).w_full().min_h(0).p(18).gap(12).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (this.key?.(e, cx)) { cx.stop_propagation(); cx.notify(); } })
      .child(h_flex().flex_none().items_center().child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(title))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc")))
      .children(body.filter(Boolean))
      .when(buttons.length > 0, (el) => el.child(h_flex().flex_none().pt(4).gap(8).justify_end().children(buttons)));
  }

  cancel(t) {
    return button(t, "cancel", "Cancel", () => this.close());
  }
}
