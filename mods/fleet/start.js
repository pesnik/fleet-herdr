// New work: what to do, and where. Fleet says which computer, folder and account suit it best (where
// the code is, how much room is left, how busy each computer is); the person decides.

import { div } from "gpui-kit";
import { TextareaState, Textarea, h_flex, v_flex } from "gpui-base";
import { focused, home, notify, pickFolder, spaces, theme, window } from "herdr";
import { button, icon, list, plural, spinner, tilde } from "./look.js";
import * as m from "./model.js";
import { Sheet } from "./sheet.js";

const FEW = 5; // places, until someone asks for the others

export class Start extends Sheet {
  begin(cx) {
    this.task = this.path = "";
    this.at = 0;
    this.field = this.follow(TextareaState.new({ placeholder: "What should it do? Leave it empty to type it in the agent.", rows: 3 }),
      (typed) => { this.task = m.asLine(typed); }, (e) => { if (e.secondary) this.go(); });
    this.folder = this.text({ placeholder: "~/" }, (typed) => { this.path = typed.trim(); this.own = true; }, () => this.go());
    // For the project the person is in now, if that is on this computer.
    this.here = spaces().find((s) => s.active)?.machine ? null : focused()?.cwd ?? null;
    this.look(cx, null, this.here);
    cx.spawn(async (cx) => {
      try { this.projects = m.readProjects(await this.panel.ask(["projects", "--json"])); } catch { this.projects = []; }
      if (!this.here && !this.project && this.projects[0]) this.look(cx, this.projects[0]);
      cx.notify();
    });
  }

  // Asks Fleet where work on a project would go best; without one, for the project of a folder.
  look(cx, project, cwd = null) {
    const asked = this.asked = {};
    this.project = project;
    this.spots = this.error = null;
    cx.spawn(async (cx) => {
      try {
        const where = await this.panel.ask(["where", "--json", ...(project ? ["--", project.key] : [])], cwd ? { cwd } : {});
        if (this.asked !== asked) return; // another project meanwhile
        this.project = where.project ?? project;
        // What the person opened this for comes first.
        const { account, machine } = this.about.want, fits = (s) => (account == null || s.account === account) && (machine === undefined || s.machine === machine);
        this.spots = m.readSpots(where).map((s, i) => ({ ...s, best: i === 0 })).sort((a, b) => fits(b) - fits(a));
        this.missing = where.cant_tell ?? [];
        this.choose(0);
      } catch (e) {
        if (this.asked === asked) Object.assign(this, { spots: [], error: m.problem(e) });
      }
      cx.notify();
    });
  }

  spot() {
    return this.spots?.[this.at] ?? null;
  }

  // A folder someone chose stays while they compare accounts on the same computer.
  choose(i) {
    const before = this.spot()?.machine;
    this.at = i;
    const s = this.spot();
    if (!s || (this.own && before === s.machine)) return;
    this.put(s.folders[0]?.path ?? (s.machine || this.project ? "" : this.here ?? ""));
    this.own = false;
  }

  put(path) {
    this.path = tilde(path);
    this.folder.set_value(this.path);
  }

  go(behind = false) {
    const s = this.spot(), p = this.panel, { task } = this;
    if (!s || (behind && !task)) return;
    const args = [...(s.machine ? [`--on=${s.machine}`] : []), `--in=${this.path || "~/"}`, s.account, ...(task ? ["--", task] : [])];
    this.close();
    if (behind && s.machine) return p.do((cx) => p.change(cx, ["run", "--detach", ...args], () =>
      notify({ title: `Started on ${s.machine}`, body: "It shows up in Fleet's panel within a minute.", level: "success" })));
    const more = s.machine ? { name: [this.project?.name, s.machine].filter(Boolean).join(" on ") } : { folder: (this.path || "~").replace(/^~(?=$|\/)/, home()) };
    p.do(() => p.tab(["run", ...args], { ...more, ...(behind ? { focus: false } : {}) }));
  }

  projectRows() {
    return (this.projects ?? []).map((p) => ({ label: p.name, icon: "folder", checked: p.key === this.project?.key,
      hint: p.working ? `${p.working} working` : p.at ? m.short(Date.now() - p.at) : null, act: (cx) => { this.own = false; this.look(cx, p); } }));
  }

  folderRows() {
    const s = this.spot();
    return [...s.folders.map((f) => ({ label: tilde(f.path), icon: "folder", hint: [f.branch, f.working ? `${f.working} working` : null].filter(Boolean).join(" · "),
      act: () => { this.put(f.path); this.own = true; } })),
    ...(s.machine ? [] : [{ label: "Another folder…", icon: "folder-plus", line: s.folders.length > 0, act: (cx) => cx.spawn(async (cx) => {
      const folder = await pickFolder({ prompt: "Choose" });
      if (folder) { this.put(folder); this.own = true; cx.notify(); }
    }) }])];
  }

  place(t, s, i) {
    const on = i === this.at, account = this.panel.data.accounts.find((a) => a.id === s.account);
    const where = [this.panel.data.agents[s.agent], s.machine ? `on ${s.machine}` : "on this computer"].filter(Boolean).join(" ");
    return h_flex().id(`place-${i}`).h(31).px(8).gap(9).rounded(7).items_center().flex_none().cursor_pointer().role("radio_button")
      .accessibility_label(`${s.name}, ${where}`).tooltip(s.why.join(" · ")).when(on, (el) => el.bg(t.selected)).hover((h) => h.bg(t.hover))
      .on_click((_e, cx) => { this.choose(i); cx.notify(); })
      .child(h_flex().size(13).flex_none().items_center().justify_center().rounded_full().border(1.5).border_color(on ? t.accent : t.dim)
        .when(on, (el) => el.child(div().size(6).rounded_full().bg(t.accent))))
      .child(div().max_w(150).flex_none().truncate().font_medium().child(account?.name ?? s.name))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(s.load ? `${where}, ${s.load}` : where))
      .when(s.best, (el) => el.child(div().flex_none().px(5).rounded(4).bg(`${t.ansi2}26`).text_color(t.ansi2).text_size(10.5).line_height("15px").child("Fleet suggests")))
      .child(div().flex_none().text_size(12).text_color(t.muted).child(account ? m.roomWords(account, Date.now()) : s.verdict === "blocked" ? "at its limit" : "room unknown"));
  }

  places(t) {
    const few = this.spots.length > FEW + 1 && !this.all ? this.spots.slice(0, FEW) : this.spots;
    return v_flex().flex_none().child(list("places", few.map((s, i) => this.place(t, s, i)), 31, 8.5))
      .when(few.length < this.spots.length, (el) => el.child(h_flex().id("others").h(27).pl(30).flex_none().items_center().rounded(7).cursor_pointer()
        .text_size(12).text_color(t.muted).hover((h) => h.bg(t.hover)).role("button").on_click((_e, cx) => { this.all = true; cx.notify(); })
        .child(`${plural(this.spots.length - few.length, "other place")}…`)));
  }

  render(cx) {
    if (!this.about) return div();
    const t = theme(), s = this.spot(), word = (words) => div().w(58).flex_none().text_size(12).text_color(t.muted).child(words);
    const quiet = (words) => div().flex_none().text_size(12).line_height("17px").text_color(t.muted).child(words);
    const keys = window()?.platform === "macos" ? "⌘↩" : "Ctrl+Enter";
    return this.frame(cx, "New work", [
      h_flex().flex_none().child(this.box(t, Textarea.new(this.field).flex_1().min_w(0).h(74), this.field).py(7)),
      h_flex().flex_none().gap(8).items_center().child(word("Project")).child(this.select(t, "project", this.project?.name ?? (this.spots ? "None: choose one…" : "Looking…"),
        () => this.projectRows(), { hint: this.projects ? null : "…" })),
      !this.spots && h_flex().flex_none().h(62).gap(9).items_center().justify_center().text_color(t.muted).child(spinner(t)).child("Looking for the best place…"),
      this.error && quiet(m.cap(this.error)),
      this.spots?.length === 0 && !this.error && quiet("No account is signed in that could take the work."),
      s && this.places(t),
      s && quiet(m.cap(s.why.join(" · "))),
      s && h_flex().flex_none().gap(8).items_center().child(word("Folder")).child(this.line(t, this.folder))
        .when(s.folders.length > 0 || !s.machine, (el) => el.child(this.box(t, h_flex().id("folders").h(34).items_center(), null).cursor_pointer().hover((h) => h.bg(t.hover))
          .role("button").accessibility_label("Choose a folder").tooltip(s.folders.length ? "Folders where Fleet saw this project" : "Choose a folder")
          .on_click(() => this.menu(this.folderRows(), 340)).child(icon("chevron-down", 11).text_color(t.dim)))),
      s && this.project && !s.folders.length && !this.own && quiet(`The code wasn't found ${s.machine ? `on ${s.machine}` : "here"}: say which folder.`),
      s?.theirs && quiet("Others can look into this account's organization."),
      this.missing?.length > 0 && quiet(`Not counted, no answer lately: ${this.missing.join(", ")}.`),
    ], [this.cancel(t),
      ...(s && s.machine && !s.background ? [] : [button(t, "behind", "Start in background", s && this.task ? () => this.go(true) : null)
        .tooltip(this.task ? "It starts, and you stay where you are" : "Give it a task first")]),
      button(t, "go", `Open in a tab ${keys}`, s ? () => this.go() : null, { main: true })]);
  }
}
