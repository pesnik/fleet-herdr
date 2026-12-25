// Menus and dialogs are copies of this mod in an overlay; `part` says which. Copies share their
// modules, so what one is about waits here for it. After a reload it is gone, and that copy closes.

import { nextCommand, notify, openOverlay, run } from "herdr";
import { MOD, problem } from "./model.js";

const waiting = new Map();
let count = 0;

export function open(part, about, place) {
  const key = String(++count);
  waiting.set(key, about);
  if (waiting.size > 8) waiting.delete(waiting.keys().next().value);
  openOverlay({ mod: MOD, props: { part, key }, ...place });
}

export const about = (props) => waiting.get(props?.key) ?? null;

export const failed = (e) => notify({ title: "Fleet couldn't do that", body: problem(e), level: "error" });

/** A copy that takes work from another one: a menu is gone before its choice happens, and only
 *  who stays can draw what comes of it. */
export class Desk {
  listen(cx, commands = {}) {
    this.jobs = [];
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        try {
          if (command === "do") while (this.jobs.length) this.jobs.shift()(cx);
          else commands[command]?.();
        } catch (e) { failed(e); }
        cx.notify();
      }
    });
  }

  do(job) {
    this.jobs.push(job);
    run(`${MOD}.do`);
  }

  /** Rows (see menus.js) at the pointer; what is chosen happens here. */
  menu(rows, width = 250) {
    open("menu", { owner: this, rows }, { kind: "popup", width });
  }
}
