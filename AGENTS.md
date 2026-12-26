# For agents working here

This repository is a panel for the **Herdr desktop app** (`herdr-app`). Its terminals run in
herdr-core (`hc`, also `herdr-core`). "Herdr" always means that app here, not `herdr`, the
workspace manager for the terminal: that is another program with its own sessions.

The panel is for people: its commands (`fleet.new`, ...) open dialogs. For your own work use
`fleet`, which knows the app and opens tabs in it. Fleet itself is
[another repository](https://github.com/pesnik/fleet).

## Start a worker

```sh
fleet where --json                                                  # the first of `spots`: account, folder, why
fleet run <account> --in <folder> --detach --json -- "<task>"       # a new tab here; gives `pane` and `session_id`
```

- Being asked for a worker is the yes to start one. Leave out `-- "<task>"` if there is no task yet.
- `session_id` is null while the agent asks something first, most often whether to trust the
  folder. `hc read <pane id>` shows it. Tell the person; never answer it for them.
- `fleet wait <session_id>` returns when it stops working.
- Two agents that edit files need a worktree each.

`fleet setup --print skill` prints everything else Fleet can do for you.

## Change the panel

- `mods/fleet/` is the panel, `RECIPE.md` the brief it is built from, `README.md` for people.
  Keep the three in step.
- `node --test` runs the tests. `herdr-app check "$PWD/mods/fleet"` loads the panel once and says
  what is wrong with it.
- `~/.config/herdr-app/AGENTS.md` is the app's own manual for mods. Herdr writes it.
- `gpui-kit.d.ts` and `jsconfig.json` are generated: don't edit them.
