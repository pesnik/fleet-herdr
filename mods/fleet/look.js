// What several parts of the panel draw, in Herdr's colors and sizes.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { home } from "herdr";
import { HERE } from "./model.js";

const OWN = ["ask", "chart", "copy", "fleet", "fold", "forward", "more", "pause", "play", "refresh", "user"];
export const icon = (name, size = 14) =>
  svg(`${OWN.includes(name) ? HERE : "mods/workspace-chrome/"}${name}.svg`).size(size).flex_none();
export const spinner = (t, size = 13) => icon("spinner", size).text_color(t.muted).spin(900);

export const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
export const tilde = (path) => (path.startsWith(home()) ? `~${path.slice(home().length)}` : path);

/** The color of how much is used. */
export const level = (t, r) => (r ? { ok: t.ansi2, low: t.ansi3, full: t.blocked }[r.level] : t.dim);

// Bars and rings fill with what is used, and numbers say the same, as everywhere in Fleet.
export function bar(t, r) {
  const color = level(t, r);
  return div().flex_1().min_w(24).h(5).rounded_full().overflow_hidden().bg(`${color}33`)
    .when(Boolean(r) && r.used > 0, (el) => el.child(
      div().h(5).w(`${Math.max(3, r.used)}%`).rounded_full().bg(color).opacity(r.old ? 0.5 : 1)));
}

export function iconButton(t, id, label, image, action) {
  return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(7).text_color(t.muted)
    .role("button").accessibility_label(label).tooltip(label)
    .when(Boolean(action), (el) => el.cursor_pointer().hover((h) => h.bg(t.hover).text_color(t.foreground)).on_click(action))
    .child(image);
}

/** A button with words. main: what Enter does; small: beside a row; action null: not now. */
export function button(t, id, label, action, { main = false, small = false } = {}) {
  return h_flex().id(id).h(small ? 22 : 32).px(small ? 8 : 14).flex_none().items_center().rounded(small ? 6 : 8).border(1)
    .border_color(main ? t.solid : t.input ?? t.border).bg(main ? t.solid : t.raised).text_color(main ? t.solid_foreground : t.foreground)
    .text_size(small ? 11.5 : 12).role("button").accessibility_label(label)
    .when(Boolean(action), (el) => el.cursor_pointer().hover((h) => h.opacity(0.88)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action))
    .when(!action, (el) => el.opacity(0.45))
    .child(label);
}

/** Rows of one height; from `most` on it scrolls, with half a row to show that there is more. */
export function list(id, rows, high, most, scroll = null) {
  const el = v_flex().id(id).flex_none().h(Math.min(rows.length, most) * high);
  return (rows.length > most ? (scroll ? el.track_scroll(scroll) : el).overflow_y_scrollbar().mode("hover") : el).children(rows);
}

export const heading = (t, words, color = t.muted) =>
  div().flex_none().px(8).pt(12).pb(3).text_size(11.5).font_medium().text_color(color).child(words);

export const note = (t, title, body) =>
  v_flex().flex_none().px(10).py(8).gap(3).rounded(8).bg(t.raised).text_size(12)
    .child(div().font_medium().text_color(t.foreground).child(title))
    .child(div().text_color(t.muted).child(body));
