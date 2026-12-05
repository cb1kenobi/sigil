# Cloud shell

A full-screen interactive shell in the shape of `gcloud interactive` and
`aws-shell`. It is a transcript of what you typed and what it printed, a prompt
under it with a completion menu that opens upward from the word, and a help pane
under the line that follows what you are typing. The cloud is simulated, so nothing
has to be running.

```console
$ pnpm build
$ pnpm start        # the JSX twin, built by sigil build
$ pnpm start:ui     # the ui-tag twin, run by plain node
$ pnpm start --mouse   # the wheel scrolls the transcript
```

Run these from this directory. Leave with `exit`, or Ctrl-D on an empty line, which
end with 0, or with Ctrl-C, which ends with 130. `q` is a letter here. Without a
terminal on both ends, `runApp()` refuses: one line on stderr, and exit 1.

The mouse is off unless you pass `--mouse`. While a terminal reports the mouse to an
app, it stops doing its own text selection, and copying what a command printed is half
of why you keep a transcript -- so with `--mouse` the app selects for itself: a drag
selects, and letting go copies it to the clipboard, and an alt-drag selects a rectangle.
The copy is an OSC 52 sequence, which the terminal has to accept: iTerm2 asks for
"Applications in terminal may access clipboard" in its settings, and tmux
needs `set -g set-clipboard on`. The header and the help pane's text are not selectable. A dialog open over the
screen takes the mouse, so the F1 help cannot be selected. There is
no answer to a copy, so nothing says whether it arrived. In iTerm2 alt-drag is the
terminal's own selection, which is what option does there, and it never reaches the app.

## Try

```text
compute instances list
compute instances list --status TERMINATED
compute instances list --json
compute instances describe web-1
compute instances create web-3 --zone europe-west1-b --machine-type e2-small
compute instances migrate web-1 --zone asia-east1-a   # fails once it has tried
storage buckets create my-bucket --location EU
iam service-accounts list --all
config set zone us-central1-b
history
help storage
```

A command that changes something takes about half a second, and the line is held
until it is done. `reset` puts the cloud back as it started, and is not listed.

## What the screen shows

- **The transcript** keeps every line and what it printed, and follows the newest
  output. PageUp and PageDown scroll it, and with `--mouse` so does the wheel. A `list` is a table, a `describe` a list of
  fields, and an error is red with the exit code beside the line that caused it.
- **The completion menu** opens above the line, at the word being typed. Each
  candidate has what it does beside it. Up and Down move in it, Tab completes as far
  as the candidates agree, Escape closes it. An instance's name is completed from
  the world as it is: `describe`, `start`, `stop`, `migrate` and `delete` offer the
  instances that exist now, so one you just created is there and one you deleted is not.
  Each has its zone and status beside it.
- **The help pane** is five rows under the line and never moves it: the usage with the
  part your cursor is in marked, what the command is for, the option or argument you
  are on with what it is for and whether it is required, and its choices once you are
  at the value.
- **F1** opens the full help for the deepest command the line names, which scrolls.
  It is as wide as the terminal, up to 100 columns, and wraps to it. Escape gives the
  line back.
- **History** is kept in the state directory (`$XDG_STATE_HOME/cloud-shell/history`)
  and shared with any other shell running, so Up recalls what you typed last week.

## Keys

| Key              | Does                                                    |
| ---------------- | ------------------------------------------------------- |
| Tab              | Complete the word, as far as the candidates agree       |
| Up, Down         | Walk the history, or the menu where one is open         |
| Enter            | Run the line                                            |
| F1               | The full help for the command the line names            |
| PageUp, PageDown | Scroll the transcript                                   |
| Wheel            | Scroll the transcript, with `--mouse`                   |
| Drag, Alt-drag   | Select and copy, with `--mouse`: text, then a rectangle |
| Ctrl-D           | On an empty line, leave                                 |
| Ctrl-C           | Leave, with 130                                         |

The line editor is `Repl()`, the same one `repl()` mounts inline, so what it does there
-- its editing keys, its history search, a quote left open continuing the line -- it does here.

## How it is made

`src/cloud.ts` is the simulated cloud and a schema over it, with no screen in it: three
levels of commands, `choices`, required arguments and a hidden command. `commandLine()`
reads that schema and runs it, `Repl()` is the line and its menu, and `helpView()` is the
full help. A command returns its data, `run()` hands that back with the exit code, and the
shell draws it as a table or a record unless `--json` already wrote it. `src/shell.ts` is the glue between them and a layout, and `src/root.tsx` and
`src/root.ui.ts` are the same markup in the two syntaxes. `examples/AGENTS.md` records
the decisions.
