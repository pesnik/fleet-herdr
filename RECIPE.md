# Fleet Accounts

See which of your coding agents need you, how much of its limits each of your accounts has used,
and how busy your other computers are, in a panel beside your work. Start work from it or go on
with it, on the account and the computer you choose. For people with several Claude Code, Codex or
other accounts, or several computers. Needs Fleet, a free command line tool. Folds to a strip, or
goes away altogether.

![Fleet Accounts](preview.png)

The names and numbers in the picture are made up. This file is the brief: enough to build the
panel from an empty folder. `mods/fleet/` beside it is one build of it.

**Before you add it,** tell the person:

- It needs [Fleet](https://github.com/pesnik/fleet), 0.11 or newer for everything below. If there
  is no `fleet`, ask before you install it: `brew install pesnik/tap/fleet` on macOS and Linux, or
  as its page says. Then the person runs `fleet setup`, which shows each change and asks.
- It runs programs: `fleet`, which reads the sessions, accounts and limits of the agents here and
  asks the other computers on its own list over the person's ssh, and `ps`, to see which session
  runs in which terminal. What the person chooses in the panel runs `fleet` too; `README.md` lists
  it all.
- The panel itself sends nothing anywhere. Ask Fleet, when the person uses it, sends the question
  and what Fleet knows to the model they set up in Fleet.
- It was tried on macOS with Herdr 0.1.21, not on Linux or Windows.

**To add it:**

1. Look whether `mods/` of the Herdr home already has a `fleet`. Others share a mod by that name.
   If it is somebody else's, leave it alone: this one is called `fleet-accounts` then, and that
   name stands for `fleet` in every command and layout below.
2. Copy `mods/fleet/` there, under its name. Nothing else from here is needed. If the name is
   `fleet-accounts`, write it in two places of the copy: `HERE` at the top of `model.js`, from
   which all the code takes it, and the seven `fleet.` commands in `mod.json`.
3. If one of Herdr's own layouts is shown, duplicate it, since those take no other panels:
   `herdr-app do layout.clone '{"name":"main","as":"fleet"}'`. If there is a layout by that name,
   Herdr refuses, so take another. Say that the copy is the person's from then on, so Herdr's
   later changes to its own don't reach it. A layout the person made needs none of this.
4. Herdr docks the panel on the right by itself. That can take ten seconds if its window is behind
   others.

**To update it,** put the newer files in its folder, and if that isn't called `fleet`, write its
name in those two places again. What the panel remembers is not in that folder.

## What you see

A column right of the work, 320 px wide, on the window's own background (`chrome`). Text is 13 px.
All colors are the theme's, so the panel looks like the rest of the window.

- **Header,** 46 px, level with the tabs: Fleet's mark, `Fleet` in semibold, what goes on in 12 px
  `muted` (`3 of 6 working`, or `6 sessions` if none works), then four 26 px icon buttons: `+` for
  new work, a magnifier to find a session, three dots for everything else, and the fold button. A
  spinner stands before them while Fleet is asked for something the person wanted.
- **Needs you,** an 11.5 px heading in `blocked` red. Sessions that wait for an answer, then those
  stopped at a limit, the latest first in each. A red 8 px dot, the title, right of it the project
  (`shop`, `infra on build-server`: 11.5 px, 120 px at most) and for how long (`2m`, 11 px). Below
  the title, why: `Waiting for you · personal · 86% used`, or
  `5-hour limit, resets in 40m · work`. Below one at a limit, what Fleet offers for it, as 22 px
  buttons.
- **Fleet suggests,** only when it does: an account with little room left (orange dot) or a
  session whose limit is over (green dot), a line that says why, and `OK` to put it away.
- **The accounts in use,** the one that runs out first on top. A line of 24 px: its name in
  semibold, its plan in 11 px, and a small green `next` on the one Fleet would use next. Then 18
  px for each limit: its name (`5-hour`, `Weekly`), a 5 px bar, `62% used`, the time until it
  resets (`1h 51m`). The bar is green (`ansi2`), from 80% orange (`ansi3`), and at the limit red
  (`blocked`), with `at limit` for the number. A model's own limit gets its line once that model
  was used. Then its sessions: a spinner and the title if it works, else a hollow 7 px ring and
  the title in `muted`. One whose turn is over while a command of it still runs has a small prompt
  sign (`terminal`) instead of the ring. From 150k tokens on, the size of a conversation stands
  before its age, orange, 11 px: `253k`. Eight sessions show at most; one line of 24 px with a
  small arrow stands for the others and for those idle for over an hour (`22 more, 14 working`,
  `4 idle for over an hour`), and a click on it shows them. It never stands for a single one.
- **Other accounts:** signed in, with no session now, the one with the most room first. 22 px
  each: the name, the bar of its fullest limit, `9% used`.
- **Machines,** below a thin line at the bottom, so always in sight: this computer and the others
  Fleet knows. Two lines each: an icon, the name, a bar of its load per core, and a word for that;
  below, in 11 px `muted`, `4 accounts · 22 sessions · 1 not signed in`. The words are
  `idle` (under 25%), `has room` (under 60%), `busy`, or `overloaded` with an orange bar. From 90%
  on, `memory 93% ·` or `disk 96% ·` stands before the accounts, in orange (`ansi3`). Without
  an answer it says why: `no answer for 2h`, `you need to log in`, `Fleet isn't there`. The part
  takes 40% of the window's height at most, then it scrolls. It isn't there if Fleet knows only
  this computer.

**Folded** it is a strip of 56 px, like Herdr's own sidebar. From the top: the fold button; a red
36 px disc with how many need you; for each account in use a 36 px ring whose 3 px line fills
clockwise with what is used of its fullest limit, the number inside (at the limit, the time until
it resets) and a small spinner at its corner while a session works; a grey disc like `+2` for the
other accounts; at the bottom the other machines, each with a dot (green, orange when overloaded
or short of memory or disk,
grey without a fresh answer), and the three dots. A 10 px name stands below each.

**Put away,** all that stays is a margin like Herdr's own, 12 px, with a 4 by 36 px handle in the
middle. While someone needs you the handle is red, and 56 px high.

**Cards,** 340 px wide, stand left of what you point at: on the strip and on the handle, what the
open panel says about it; on a machine, its load, memory and disk (`Disk: 43 GB of 995 GB free`,
a bar, `96%`), the sessions and accounts there, and the buttons
`Terminal`, `New work` and, if its Fleet is older than here, `Update Fleet`.

**Dialogs** look like Herdr's own (`popover`, 18 px around, a 15 px title):

- **New work,** 540 px: what to do, the project, the five best places to do it (account, agent and
  computer; the others on a click) with Fleet's choice first and marked, the reasons, and the
  folder. `Start in background` or `Open in a tab`.
- **Recent conversations,** 640 px: a field to find one by title, project, account, machine or id,
  and rows of 44 px, running ones with a green dot, those elsewhere with `on build`. This computer's
  come first, the others are added when they answer; a line at the end names who didn't.
- **Token usage,** 560 px: a day, a week, a month or three; three totals, a bar for each day, then
  bars by account and by model.
- **Ask Fleet,** 520 px: a question in your own words, and the answer.
- Small questions, 440 px: a name for an account, a computer to add, whether to remove one.

## How it behaves

- **Working:** the spinner, and it counts in the header. **A command runs** (Fleet's `shell`): its
  turn is over, so it doesn't count. Herdr goes on calling that `working`; its word counts only if
  it is newer than Fleet's. **Waiting
  for you** (`blocked`): under Needs you. **Stopped at a limit:** under Needs you, until the
  person chooses to wait; then it is back with its account. **Idle** and **done:** the ring. Of an
  agent in this window Herdr's word counts, because it comes at once; only a limit stands until
  the agent works again.
- **A click on a session** goes to its terminal if that is in this window. Else it opens the
  session's screen in a tab (`fleet show`), if it runs in tmux, in Herdr's terminal program or on
  another computer, and the next click returns to that tab. If neither is possible, the row
  doesn't react. Its tooltip says which.
- **A right click,** or the dots at the end of a row you point at, opens a menu like Herdr's own,
  with arrow keys, Enter, Esc and typing the first letters. For a session: go to it, continue as
  another account (new with a short brief, or the whole conversation) or on another computer, copy
  its id. For an account: new work, open its agent, rename it, whether Fleet may suggest it, who
  runs its organization, sign in again. For a machine: a terminal, new work, add an account, the
  folders there nobody is signed in to, ask it again, install or update Fleet there, pause or remove it.
- **The magnifier,** or `fleet.find`, puts a text field with the keyboard on it over the list, below
  it small buttons with a count: `Working`, `Command runs`, `Idle`, `Long`, and each computer. One
  of the first four and one computer can be on together; a second click takes it off, and one with
  nothing behind it isn't there. In place of the accounts stand the sessions with every typed word
  in their name, project, folder, account, agent, computer or id: who needs you first, then who
  works, 20 at most. Below each, its account. Typing also finds accounts nobody works on. The
  arrows choose, Enter goes there, Esc or the button shows everything again.
- **A click on an account in use** folds its sessions into a count; on another account it opens
  its menu.
- **A click on a machine** opens a terminal there: in Herdr's space on it if Herdr knows it too,
  else with `fleet machines shell` in a space named after it. The next click goes back to that.
- **Folding:** the button, `fleet.fold`, or dragging the edge below 160 px. A click anywhere on
  the strip opens the panel again, as wide as it was. Cards show after 150 ms, on a machine after
  350.
- **Putting away:** `Hide the panel` under the dots, `fleet.hide`, or dragging it shut. A click on
  the margin brings it back, as strip or panel, whichever it was.
- **The palette** has New work, Find a session, Recent conversations, Token usage, Ask Fleet, Hide or show Fleet,
  and Fold or expand Fleet. The mod sets no keys; `fleet.hide` and the others can get one in
  `keys.json`.
- **The person decides.** The panel never moves work to another account by itself, at a limit or
  at any other time, and has no setting for it. What Fleet has a question about (going on as
  another account, another computer, signing in, installing) opens a tab with the command one
  would type, and Fleet asks there. Only small changes to Fleet's own list happen at once: a name,
  a pause, whether an account may be suggested.
- **Reading:** sessions every 15 seconds, less often if Fleet is slow (20 times what it took, two
  minutes at most); accounts and suggestions every two minutes; machines every minute. Only while
  the window can be seen. `Read it all again`, under the dots, does that and has each agent asked for its limits
  again, without a call to a model. After a start the last answer shows until there is a new one.
- **Old numbers look old.** A limit read over ten minutes ago has a pale bar, and its account says
  `read 25m ago`. If Fleet hasn't answered for three minutes, all of it is pale and the header
  says `as of 4m ago`. Sessions of a computer that doesn't answer say since when, and count
  neither as working nor as waiting.
- Nothing moves but the spinners.

## Built from

One mod, `mods/fleet/`. No layout and no `keys.json`.

- `mod.json`: `"place": "right"`, `"size": 320`, and the seven palette entries, each a command of
  the mod.
- `main.js`: the view. With no `part` in its props it is the panel. The menus and dialogs are
  copies of the same mod in an overlay, and `part` says which.
- `panel.js`: asks Fleet, and draws the panel, the strip, the margin and the cards. The ring is a
  `PathBuilder` stroke.
- `model.js`: makes of Fleet's answers what is shown, in which order and words. It neither draws
  nor knows Herdr. `menus.js`: the rows of every menu and the command behind each. The tests in
  `test/` are for these two (`node --test`, in this folder: they expect the name `fleet`).
- `menu.js` draws a menu; `start.js`, `recent.js`, `usage.js`, `talk.js` and `ask.js` are the
  dialogs, `sheet.js` what they share; `open.js` opens an overlay and keeps what it is about;
  `look.js` has icons, bars and buttons.

The one prop to set is `fleet`, the program's path, if it isn't where its installers put it.

From `herdr`: `agents`, `checking`, `closeOverlay`, `exec`, `focused`, `home`, `layout`,
`machines`, `nextCommand`, `notify`, `openOverlay`, `panes`, `pickFolder`, `props`, `run`,
`settings`, `shared`, `spaces`, `terminals`, `theme`, `window`. Commands: `tab.new`, `space.new`,
`space.select`, `pane.focus`, `layout.resize`, `layout.hide`, `layout.show`, and its own
`fleet.new`, `.find`, `.recent`, `.usage`, `.ask`, `.fold`, `.hide` and `.do`.

Programs: by itself it runs `fleet sessions`, `status`, `stuck`, `pick`, `machines` (each with
`--json`) and `--version`, and `ps -axo pid=,ppid=`. The rest runs when it is chosen; the README
lists it. `true` with a folder as its place tells whether the folder is still there.

It keeps, in its `localStorage`, the last answer (names of sessions, accounts, folders and
machines, no email addresses), and for each layout the width to open at, how the panel stood
before it was put away, and whether it hid the layout's margin.

Art: eleven icons of its own beside the code, Fleet's mark and ten line icons (24 px box, round
ends, tinted), and from Herdr's `workspace-chrome`: `check`, `chevron-down`, `chevron-left`,
`chevron-right`, `circle-check`, `clock`, `folder`, `folder-plus`, `layers`, `monitor`,
`panel-right`, `plus`, `search`, `server`, `settings`, `spinner`, `square-pen`, `terminal`, `x`.

## Watch out

- Herdr docks a mod only the first time it sees it. To put it back by hand, add this as the last
  of the root's `children` in the layout, with the name its folder has. It has to stand in a row:
  in a column its size is a height, so it has no fold button.

  ```json
  { "type": "block", "size": { "px": 320 }, "content": { "mod": "fleet" } }
  ```

- A mod's own commands reach only a copy that is shown. So the panel never hides its block: 12 px
  stay, or nothing could bring it back and nobody would see that someone waits.
- Put away, it hides `sheet-right-margin` of the standard layout, or there would be two margins.
  It shows it again only if it hid it itself. Bring the panel back before you remove the mod.
- Opened from the Dock, Herdr has a bare `PATH`. So the panel takes the first `fleet` it finds
  there, in `~/.cargo/bin`, `/opt/homebrew/bin`, `/usr/local/bin` or `~/.local/bin`. That can be
  another one than your own shell runs.
- Herdr stops a drawing after 50 ms and says so over the panel. Rows are what takes the time, most
  of all on a busy computer, so never draw all of a long list. A lazy list is no way out: its rows
  can't take clicks. And the content of a hover card is part of every drawing,
  shown or not. Give content only to the card that can show now.
- A menu is gone before its choice happens, so the panel does it: the menu leaves the work with it
  and runs `fleet.do`. After a reload of the mod an overlay no longer knows what it was about, and
  closes.
- The argument of `init` is not the copy's props: read `props()`. There is no `Intl`.
- `fleet` always runs on this computer. If the shown space is on another one, open its tabs in a
  space that is here.
- What someone types as a task goes through a terminal: make it one line that doesn't start with
  `-`.
- An error of Fleet's can hold an email address. Show `•••` for it.
- An older Fleet lacks some commands. Go on without what they say; only `sessions` and `status`
  must work.
- Without `ps`, as on Windows, a row can't lead to its terminal.

## Done when

- `herdr-app check` passes for the mod, and `herdr-app status` lists no errors.
- The panel stands right of the work, 320 px wide, its header level with the tabs.
- Without Fleet it says `Can't find Fleet` and how to get it. Once Fleet is installed, the
  sessions show within 15 seconds, without a restart.
- It lists every session of `fleet sessions --json` once, and every signed-in account of
  `fleet status --json`, in use or under Other accounts.
- `herdr-app do fleet.find` puts the keyboard in the field; the counts on its buttons are those of
  `fleet sessions --json`, and Esc brings the accounts back.
- `herdr-app do fleet.new`, `fleet.recent`, `fleet.usage` and `fleet.ask` each open their dialog,
  and Esc closes it.
- When an agent in this window asks something, it moves to Needs you at once, and a click on it
  goes to its terminal.
- The fold button, or `herdr-app do fleet.fold`, leaves 56 px with a ring for each account in use.
  A click on a ring brings back the width from before, also after a restart of Herdr.
- `fleet.hide` leaves 12 px with a handle, red while someone needs you. `fleet.hide` again brings
  back what was there, strip or panel.
- `Continue as` opens a tab in which Fleet says what it is about to do and asks. Closing that tab
  changes nothing.
- Once it has its first answer, no `fleet` starts while the window is hidden.
