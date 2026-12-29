# Fleet Accounts

A panel for the [Herdr desktop app](https://herdr.dev) with what
[Fleet](https://github.com/pesnik/fleet) knows and does: which of your coding agents need
you, how much of its limits each account has used, the sessions using it, how busy your other
computers are, and the next step for each a click away.

![The panel at the right of a Herdr window: who needs you, each account's limits and sessions, and four machines](preview.png)

The names and numbers in the picture are made up.

## Install

You need the Herdr desktop app and Fleet:

```sh
brew install pesnik/tap/fleet      # or see github.com/pesnik/fleet#install
fleet setup                        # follows the accounts it finds; shows each change and asks first
```

Then give this line to an agent:

```
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/pesnik/fleet-herdr
```

It reads the panel's files, copies them into Herdr's folder, and the panel stands on the right.
For a newer version, ask it to update the mod from the same address.

If you have a mod called `fleet` already, somebody else's, the agent installs this one as
`fleet-accounts`. Then read that name wherever it says `fleet` below.

Tried on macOS with Herdr 0.1.21 and Fleet 0.10.0 and 0.11.0. Linux and Windows are untried.
Before 0.11.0, Fleet can only show the screen of a session here if it runs in tmux.

### By hand

If there is no `fleet` in `~/.config/herdr-app/mods` yet:

```sh
git clone https://github.com/pesnik/fleet-herdr && cd fleet-herdr
ln -s "$PWD/mods/fleet" ~/.config/herdr-app/mods/fleet
herdr-app do layout.clone '{"name":"main","as":"fleet"}'         # with Herdr open
```

The last line is there because Herdr's own layouts can't hold extra panels. It copies the
standard one as `fleet` and switches to it, and Herdr docks the panel on the right.
`cmd-shift-l` (`ctrl-shift-l` on Linux and Windows) steps through the layouts. The copy is
yours, so Herdr's later changes to its standard layout don't reach it. For a newer version of
the panel: `git pull`, then `touch -h ~/.config/herdr-app/mods/fleet`, because Herdr doesn't
notice changes behind a link by itself.

Herdr docks a panel only the first time it sees it. To put it back later, add this as the
last of the root's `children` in `~/.config/herdr-app/layouts/<name>.json`:

```json
{ "type": "block", "size": { "px": 320 }, "content": { "mod": "fleet" } }
```

To remove it, show the panel if it is hidden (hiding it takes away a margin of the layout) and
switch to another layout. Then delete two things in `~/.config/herdr-app`: the layout you copied
for it (`layouts/fleet.json`, if you gave it that name) and the panel's own folder or link
(`mods/fleet`, or `mods/fleet-accounts` if the other name was taken).

Is Fleet somewhere unusual? Name it in the panel's block in the layout file:
`"content": { "mod": "fleet", "props": { "fleet": "/path/to/fleet" } }`.

## What it shows

- **Needs you** is on top: sessions that ask something, then those stopped at a limit, with
  the time it resets and Fleet's own steps as buttons: move to an account with room, or wait.
- **Your accounts**, the one that runs out first on top. A bar fills with what is used
  (green, orange from 80%, red at the limit), with the number and the time until it resets
  beside it.
- **Their sessions**, on this computer and on the others Fleet knows. A click goes to one that
  runs in this Herdr window, and shows the screen of any other in a tab, if Fleet can. A spinner
  is an agent at work; a prompt sign one whose turn is over while a command of it still runs. An
  orange number is a long conversation (150k tokens or more): start something new in a new
  session. The first eight of an account show, and a line stands for the rest and for those idle
  for over an hour; a click on it shows them.
- **Other accounts**: signed in and not in use, the one with the most room first. "next" is on
  the one Fleet would use.
- **Machines**: this computer and the others Fleet knows (`fleet machines`), always in sight at
  the bottom, with how busy each is or why it doesn't answer, how many accounts are signed in and
  sessions run there, and how many folders nobody is signed in to. When memory or the disk is 90%
  full, that stands first, in orange. Point at one for its memory and disk, the sessions and accounts there; a click opens a terminal on it, and shows it again the next time.

Numbers that may be out of date are faded and say how old they are.

## What you can do from it

**+** starts new work: say what to do, and Fleet suggests the project's folder, computer and
account, best first and with its reasons. You choose, and it opens in a tab or starts in the
background.

**The magnifier** finds a session by its name, project, folder, account or computer, and narrows the
list down to those that work, are idle, are long, or run on one computer. The arrows and Enter go
to one, Esc shows everything again.

**A right click**, or the dots that show when you point at a row:

| On | You can |
|---|---|
| a session | go to it, continue as another account (with a short brief, or the whole conversation) or on another computer, copy its id |
| an account | start work with it, open its agent, rename it, say whether Fleet may suggest it and who runs its organization, sign in again |
| a machine | open a terminal, start work, add an account or sign in again there, ask it again, update Fleet, pause or remove it |

**The dots at the top**: recent conversations on all your machines, running or ended, to find one
and go on with it where it is;
token usage by day, account and model; a question to Fleet in your own words (if you gave it a
model: `fleet brain`); adding an account or a computer; folders Fleet found and doesn't read yet;
reading it all again.

Whatever Fleet has questions about opens in a tab with the same command you would type, and Fleet
asks there: before it sends a conversation to an account others can look into, before it
installs something, before you sign in. The panel never answers for you, and never moves work to
another account by itself. Only small changes to Fleet's own list (a name, a pause, whether to
suggest an account) happen at once.

## Out of the way

The button at the top right folds the panel to a strip, and so does dragging its edge in:

- how many sessions **need you**;
- **a ring for each account in use**, filled with what is used of its tightest limit. At the
  limit it says when it resets. A small spinner means a session is working there;
- how many **other** accounts there are;
- your **other machines**, with a dot: green, orange when overloaded or short of memory or
  disk, grey when there is no fresh answer.

Point at one and a card shows what the open panel has on it, sessions to click included. A
click on the strip opens the panel again, as wide as it was.

"Hide the panel", under the dots, puts it away altogether, and so does dragging it shut. All
that stays is Herdr's own margin with a small handle in the middle, red while someone needs
you. Point at it to see who, click it and the panel is back as it was.

From the keyboard, "Hide or show Fleet", "Fold or expand Fleet" and the rest are in the command
palette (`cmd-shift-p`). A key of your own goes under `global` in
`~/.config/herdr-app/keys.json`: `"cmd-alt-b": "fleet.hide"`, `"cmd-alt-f": "fleet.find"`,
`"cmd-alt-n": "fleet.new"` (or `fleet.fold`, `fleet.recent`, `fleet.usage`, `fleet.ask`). Once that file is edited, Herdr no longer adds its
own new shortcuts to it.

## Two lists of machines

Fleet and Herdr each keep their own. Fleet's are the computers where your accounts and agents
are; it asks them over ssh and installs nothing that stays running. Herdr's are the computers
its terminals can live on (`hc machine add`), and Herdr installs its own background program
there. The panel shows Fleet's. A click on a machine that is on both lists goes to a Herdr
space there, whose terminals keep running when the connection ends. On any other it is
`fleet machines shell`, a plain ssh connection.

## What it runs and keeps

- `fleet sessions --json` every 15 seconds (less often if Fleet takes long to answer);
  `fleet status`, `stuck`, `pick` and `--version` every other minute, only while the window can be
  seen. "Read it all again", under the dots, also asks each agent for its limits again (`fleet status
  --refresh`: the agent's own usage command, no model call).
- `fleet machines check --due` and `machines --all` every minute, also only while the window can
  be seen. Fleet then asks your other computers over your own ssh, each once a minute at most,
  also when its menu bar app asks too.
- When you open them: `fleet where` and `projects` (new work), `sessions --recent`
  (with `--anywhere` it asks your other computers at that moment), `usage`,
  `machines found` (names in your ssh config), `homes`, and `ask` with the question you type.
- When you choose it, in a tab: `fleet run`, `continue`, `move`, `show`, `homes login`,
  `account add`, `machines add`, `install` or `shell`, `setup`, `brain add`. At once, without a tab:
  `accounts label`, `policy` or `mine`, `homes adopt`, `machines check`, `pause`, `resume` or
  `remove`, `stuck --dismiss`, and `run --detach` for work in the background elsewhere.
- `ps`, for process numbers only, to find which session runs in which terminal, and `true`, which
  does nothing, to see whether a project's folder is still there.
- The last answer, so the panel isn't empty after a start: names of sessions, accounts,
  folders and machines, in `~/.config/herdr-app/data/fleet`. No email addresses. The panel
  itself sends nothing anywhere; `fleet ask` sends your question and what Fleet knows to the
  model you gave it (`fleet ask --show` prints all of it).

## Work on it

```sh
npm test                                            # the logic and the menus, no Herdr needed
herdr-app check mods/fleet                          # loads the panel once and reports what is wrong
touch -h ~/.config/herdr-app/mods/fleet             # after an edit, if the mod is a link to this folder
```

`model.js` decides what is shown and in which order, `panel.js` draws it. `menus.js` says what
there is to do with each thing. Menus and dialogs (`menu.js`, `start.js`, `recent.js`,
`usage.js`, `talk.js`, `ask.js`) are copies of the mod in an overlay, which `main.js` tells apart;
what one is about waits for it in `open.js`.
[RECIPE.md](RECIPE.md) says how all of it looks and behaves, to build it from.

Apache-2.0. Not affiliated with Herdr, Anthropic or OpenAI.
