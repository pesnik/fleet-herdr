// A small question before Fleet does something: a name to give, a computer to add, or whether to
// remove one. `act` turns the answer into work for the panel.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme } from "herdr";
import { button, icon, list } from "./look.js";
import { Sheet } from "./sheet.js";

export class Ask extends Sheet {
  begin(cx) {
    const { hint, value, choices, offers } = this.about;
    this.choice = choices?.[0]?.id ?? null;
    this.typed = value ?? "";
    this.offers = [];
    if (hint) {
      this.field = this.text({ placeholder: hint, value: this.typed }, (typed) => { this.typed = typed; }, () => this.yes());
      if (value) this.field.set_selected_range({ start: 0, end: value.length });
    }
    if (offers) cx.spawn(async (cx) => {
      try { this.offers = await offers(); } catch { /* only suggestions */ }
      cx.notify();
    });
  }

  // Whether there is something to type: an agent that signs in to each provider takes no name.
  asks() {
    return Boolean(this.field) && !this.about.choices?.find((c) => c.id === this.choice)?.nameless;
  }

  yes(said = this.typed.trim()) {
    if (this.asks() && !said) return;
    this.close();
    this.panel.do(this.about.act([said, this.choice]));
  }

  key(e) {
    if (e.key !== "enter" || this.asks()) return false;
    this.yes();
    return true;
  }

  render(cx) {
    if (!this.about) return div();
    const t = theme(), { title, detail, choices, yes } = this.about;
    const like = this.typed.trim().toLowerCase(), offers = this.offers.filter((o) => o.toLowerCase().includes(like));
    return this.frame(cx, title, [
      choices && h_flex().flex_none().flex_wrap().gap(6).children(choices.map((c) =>
        h_flex().id(`choice-${c.id}`).h(28).px(11).items_center().rounded(8).border(1).text_size(12).cursor_pointer().role("radio_button").accessibility_label(c.label)
          .border_color(c.id === this.choice ? t.accent : t.border).bg(c.id === this.choice ? t.selected : t.raised)
          .on_click((_e, cx) => { this.choice = c.id; (this.asks() ? this.field : this.focus).focus(); cx.notify(); }).child(c.label))),
      this.asks() && h_flex().flex_none().child(this.line(t, this.field)),
      offers.length > 0 && list("offers", offers.map((o) =>
        h_flex().id(`offer-${o}`).h(28).px(8).gap(9).flex_none().items_center().rounded(7).cursor_pointer().hover((h) => h.bg(t.hover)).role("button")
          .on_click(() => this.yes(o)).child(icon("server", 13).text_color(t.muted)).child(div().min_w(0).truncate().child(o))), 28, 5.5),
      div().flex_none().text_size(12).line_height("17px").text_color(t.muted).child(detail),
    ], [this.cancel(t), button(t, "yes", yes, this.asks() && !this.typed.trim() ? null : () => this.yes(), { main: true })]);
  }
}
