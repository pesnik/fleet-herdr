// How much the agents on this computer were used: by day, by account and by model.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import { spinner } from "./look.js";
import * as m from "./model.js";
import { Sheet } from "./sheet.js";

const RANGES = { "1d": "Day", "7d": "Week", "30d": "Month", "90d": "3 months" };
const HIGH = 72; // px, the busiest day
const FRESH = 300_000;
const whole = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ","); // 12,345
const date = (key) => new Date(`${key}T12:00`).toDateString().slice(4, 10); // Dec 24

export class Usage extends Sheet {
  begin(cx) {
    this.seen = this.panel.usageSeen ??= {}; // kept while Herdr runs: adding it all up takes seconds
    this.look(cx, "7d");
  }

  look(cx, range) {
    this.range = range;
    this.error = null;
    if (Date.now() - (this.seen[range]?.at ?? 0) < FRESH) return;
    cx.spawn(async (cx) => {
      try {
        const ask = (by) => this.panel.ask(["usage", "--since", range, "--by", by, "--json"]);
        const [day, account, model] = await Promise.all(["day", "account", "model"].map(ask));
        this.seen[range] = { at: Date.now(), day, account, model };
      } catch (e) { if (this.range === range) this.error = m.problem(e); }
      cx.notify();
    });
  }

  // One hue, since every bar says the same thing about something else. Its number stands beside it.
  bars(t, rows, name) {
    const most = Math.max(1, ...rows.map((r) => r.requests));
    return v_flex().flex_none().children(rows.map((r) => h_flex().id(`use-${r.key}`).h(23).gap(10).items_center().text_size(12)
      .tooltip(`${name(r)}: ${whole(r.requests)} requests, ${m.num(r.output_tokens)} output tokens, ${m.num(r.cache_read_tokens)} read from the cache`)
      .child(div().w(150).flex_none().truncate().child(name(r)))
      .child(div().flex_1().child(div().h(6).rounded(3).bg(t.accent).w(`${Math.max(1, (r.requests / most) * 100)}%`)))
      .child(div().w(52).flex_none().text_right().child(m.num(r.requests)))
      .child(div().w(76).flex_none().text_right().text_color(t.muted).child(`${m.num(r.output_tokens)} out`))));
  }

  days(t, rows, count) {
    const days = m.readDays(rows, count, Date.now()), most = Math.max(...days.map((d) => d.requests)), top = days.find((d) => d.requests === most);
    const small = (words) => div().text_size(11).text_color(t.muted).child(words);
    return v_flex().flex_none().gap(5)
      .child(h_flex().justify_between().child(small("Requests per day")).child(small(most ? `most: ${m.num(most)} on ${date(top.key)}` : "")))
      .child(h_flex().h(HIGH).items_end().border_b(1).border_color(t.border).children(days.map((d) => h_flex().id(`day-${d.key}`).flex_1().h_full().px(count > 40 ? 0.7 : 1.5).items_end().justify_center()
        .hover((h) => h.bg(t.hover)).tooltip(`${date(d.key)}: ${whole(d.requests)} requests, ${m.num(d.output)} output tokens`)
        .child(div().w_full().max_w(26).h(d.requests ? Math.max(2, (d.requests / most) * (HIGH - 4)) : 0).rounded_t(count > 40 ? 1 : 3).bg(t.accent)))))
      .child(h_flex().justify_between().child(small(date(days[0].key))).child(small("today")));
  }

  render(cx) {
    if (!this.about) return div();
    const t = theme(), u = this.seen[this.range], accounts = this.panel.data.accounts;
    const sum = (key) => u.account.reduce((n, r) => n + (r[key] ?? 0), 0), sorted = (rows) => rows.filter((r) => r.requests > 0).sort((a, b) => b.requests - a.requests);
    const total = (words, n) => v_flex().flex_1().child(div().text_size(19).font_semibold().child(m.num(n))).child(div().text_size(11.5).text_color(t.muted).child(words));
    const part = (words, rows, name) => rows.length > 0 && v_flex().flex_none().gap(3).child(this.label(t, words)).child(this.bars(t, rows, name));
    const tabs = h_flex().flex_none().gap(3).p(3).rounded(9).bg(t.raised).children(Object.entries(RANGES).map(([range, words]) =>
      h_flex().id(`range-${range}`).flex_1().h(26).items_center().justify_center().rounded(7).text_size(12).cursor_pointer().role("tab").accessibility_label(words)
        .when(range === this.range, (el) => el.bg(t.selected).font_medium()).when(range !== this.range, (el) => el.text_color(t.muted).hover((h) => h.text_color(t.foreground)))
        .on_click((_e, cx) => { this.look(cx, range); cx.notify(); }).child(words)));
    const all = u && sorted(u.model), models = all?.slice(0, 8);
    return this.frame(cx, "Token usage", [tabs,
      this.error && div().flex_none().text_size(12).text_color(t.muted).child(m.cap(this.error)),
      !u && !this.error && h_flex().flex_none().h(180).gap(9).items_center().justify_center().text_color(t.muted).child(spinner(t)).child("Adding it up…"),
      u && v_flex().id("usage").min_h(0).max_h(520).gap(12).overflow_y_scrollbar().mode("hover")
        .child(h_flex().flex_none().child(total("requests", sum("requests"))).child(total("output tokens", sum("output_tokens"))).child(total("read from the cache", sum("cache_read_tokens"))))
        .when(this.range !== "1d", (el) => el.child(this.days(t, u.day, parseInt(this.range, 10))))
        .children([
          part("By account", sorted(u.account), (r) => accounts.find((a) => a.id === r.account)?.name ?? (r.account ? r.key : "no account known")),
          part("By model", models, (r) => r.key),
          all.length > models.length && this.label(t, `and ${all.length - models.length} more, ${m.num(all.slice(models.length).reduce((n, r) => n + r.requests, 0))} requests`),
          this.panel.data.machines.length > 0 && this.label(t, "On this computer. What was used on your others isn't added in."),
        ].filter(Boolean)),
    ]);
  }
}
