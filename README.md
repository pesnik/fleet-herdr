# Fleet for Herdr

A panel for the [Herdr desktop app](https://herdr.dev) that shows what
[Fleet](https://github.com/pesnik/fleet) knows: which of your coding agents need you, how
much of its limits each account has used, the sessions using it, and how busy your other
computers are.

- **Needs you** is on top: sessions that ask something, then those stopped at a limit, with
  the time it resets.
- **Your accounts**, the one that runs out first on top. A bar fills with what is used
  (green, orange from 80%, red at the limit), with the number and the time until it resets
  beside it.
- **Their sessions**, on this computer and on the others Fleet knows. One that runs in this
  Herdr window is a click away.
- **Other accounts**: signed in and not in use, the one with the most room first.
- **Machines**: this computer and the others Fleet knows (`fleet machines`), always in sight at
  the bottom, with how busy each is or why it doesn't answer. Point at one for the sessions and
  accounts there; a click opens a terminal on it, and shows it again the next time.

Numbers that may be out of date are faded and say how old they are.

The button at the top right folds the panel to a strip, and so does dragging its edge in:

- how many sessions **need you**;
- **a ring for each account in use**, filled with what is used of its tightest limit. At the
  limit it says when it resets. A small spinner means a session is working there;
- how many **other** accounts there are;
- your **other machines**, with a dot: green, orange when overloaded, grey when there is no
  fresh answer.

Point at one and a card shows what the open panel has on it, sessions to click included. A
click on the strip opens the panel again, as wide as it was. From the keyboard it is "Fold or
expand Fleet" in the command palette (`cmd-shift-p`), or a key of your own, under `global` in
`~/.config/herdr-app/keys.json`: `"cmd-alt-b": "fleet.fold"`. Once that file is edited, Herdr
no longer adds its own new shortcuts to it.

The panel only reads. It never moves work, switches an account or opens a sign-in file.

## Two lists of machines

Fleet and Herdr each keep their own. Fleet's are the computers where your accounts and agents
are; it asks them over ssh and installs nothing that stays running. Herdr's are the computers
its terminals can live on (`hc machine add`), and Herdr installs its own background program
there. The panel shows Fleet's. A click on a machine that is on both lists goes to a Herdr
space there, whose terminals keep running when the connection ends. On any other it is
`fleet machines shell`, a plain ssh connection.

## Install

You need Fleet (`brew install pesnik/tap/fleet`, then `fleet setup`) and the Herdr app. Tried
with Fleet 0.9.1 and Herdr 0.1.21 on macOS.

```sh
ln -s "$PWD/mods/fleet" ~/.config/herdr-app/mods/fleet           # in this folder
herdr-app do layout.clone '{"name":"main","as":"fleet"}'         # with Herdr open
```

The second line is there because Herdr's own layouts can't hold extra panels. It copies the
standard one as `fleet` and switches to it, and Herdr docks the panel on the right.
`cmd-shift-l` (`ctrl-shift-l` on Linux and Windows) steps through the layouts. The copy is
yours, so Herdr's later changes to its standard layout don't reach it.

Herdr docks a panel only the first time it sees it. To put it back later, add this as the
last of the root's `children` in `~/.config/herdr-app/layouts/<name>.json`:

```json
{ "type": "block", "size": { "px": 320 }, "content": { "mod": "fleet" } }
```

To remove it, switch to another layout, then delete `layouts/fleet.json` and `mods/fleet`
(the link) in `~/.config/herdr-app`.

Is Fleet somewhere unusual? Name it in the panel's block in the layout file:
`"content": { "mod": "fleet", "props": { "fleet": "/path/to/fleet" } }`.

## What it runs and keeps

- `fleet sessions --json` every 15 seconds (less often if Fleet takes long to answer) and
  `fleet status --json` every other minute, only while the window can be seen. The button at
  the top also asks each agent for its limits again (`fleet status --refresh`: the agent's own
  usage command, no model call).
- `fleet machines check --due --json` every minute, also only while the window can be seen.
  Fleet then asks your other computers over your own ssh, each once a minute at most, also when
  its menu bar app asks too. `fleet machines shell <name>` when you click one.
- `ps`, for process numbers only, to find which session runs in which terminal.
- The last answer, so the panel isn't empty after a start: names of sessions, accounts,
  folders and machines, in `~/.config/herdr-app/data/fleet`. No email addresses. The panel
  itself sends nothing anywhere.

## Work on it

```sh
npm test                                            # the logic (mods/fleet/model.js), no Herdr needed
herdr-app check mods/fleet                          # loads the panel once and reports what is wrong
touch -h ~/.config/herdr-app/mods/fleet             # Herdr doesn't notice edits behind a link by itself
```

`model.js` decides what is shown and in which order, `main.js` draws it.

Apache-2.0. Not affiliated with Herdr or Anthropic.
