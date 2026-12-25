// Asks Fleet something in one's own words. Its model gets the question and what Fleet knows, as
// `fleet ask` shows with --show; which model that is, if any, is chosen with `fleet brain`.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import { button, spinner } from "./look.js";
import * as m from "./model.js";
import { Sheet } from "./sheet.js";

export class Talk extends Sheet {
  begin() {
    this.typed = "";
    this.field = this.text({ placeholder: "Which account has the most room? What needs me first?" }, (typed) => { this.typed = m.asLine(typed); }, (_e, cx) => this.question(cx));
  }

  question(cx) {
    const { typed } = this;
    if (!typed || this.busy) return;
    this.busy = true;
    this.answer = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const said = await this.panel.ask(["ask", "--json", "--", typed], { timeout: 180_000 });
        this.answer = { say: said.say, from: said.brain, step: this.step(said.step) };
      } catch (e) {
        const why = m.problem(e);
        this.answer = { say: `${m.cap(why)}.`, brainless: /brain/.test(why) };
      }
      this.busy = false;
      cx.notify();
    });
  }

  // What it offers is one of Fleet's own steps, so it goes the way the panel's buttons go.
  step(offer) {
    if (offer?.kind === "run") return { label: offer.label, act: () => this.panel.tab(["run", offer.account]) };
    const step = this.panel.data.steps.find((x) => x.id === offer?.id), choice = step?.choices.find((c) => c.label === offer.short);
    return choice ? { label: choice.label, act: (cx) => this.panel.step(cx, step, choice) } : null;
  }

  render(cx) {
    if (!this.about) return div();
    const t = theme(), { answer } = this;
    const then = (label, act) => button(t, "then", label, () => { this.close(); this.panel.do(act); }, { main: true });
    return this.frame(cx, "Ask Fleet", [
      h_flex().flex_none().gap(10).items_center().child(this.line(t, this.field)).when(Boolean(this.busy), (el) => el.child(spinner(t))),
      answer && v_flex().flex_none().gap(6).child(div().line_height("20px").child(answer.say))
        .when(Boolean(answer.from), (el) => el.child(this.label(t, `Answered by ${answer.from}`))),
      !answer && this.label(t, this.busy ? "Thinking…" : "It knows your accounts, limits, sessions and computers, and what you tell it here."),
    ], [answer?.step && then(answer.step.label, answer.step.act),
      answer?.brainless && then("Choose a model…", () => this.panel.tab(["brain", "add"]))].filter(Boolean));
  }
}
