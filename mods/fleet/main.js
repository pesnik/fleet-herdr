// Fleet in Herdr. In the layout this is the panel (panel.js); the menus and dialogs it opens are
// copies of the same mod in an overlay.

import { View } from "gpui-kit";
import { props } from "herdr";
import { Ask } from "./ask.js";
import { Menu } from "./menu.js";
import { Panel } from "./panel.js";
import { Recent } from "./recent.js";
import { Start } from "./start.js";
import { Talk } from "./talk.js";
import { Usage } from "./usage.js";

const PARTS = { ask: Ask, menu: Menu, recent: Recent, start: Start, talk: Talk, usage: Usage };

export default class Fleet extends View {
  init(_props, cx) {
    const given = props() ?? {};
    this.part = new (PARTS[given.part] ?? Panel)();
    this.part.init(given, cx);
  }

  render(cx) {
    return this.part.render(cx);
  }
}
