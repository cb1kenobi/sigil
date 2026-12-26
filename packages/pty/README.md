# @ttylabs/pty

A pseudo-terminal for a child process, under Node and under Bun: the child reads
`isTTY` as true, learns its size from the terminal, and gets echo, line editing and
Ctrl-C from the terminal's line discipline. It is what lets sigil's `TerminalView`
run a shell, an editor or `top`, which refuse to draw over the pipes
`@ttylabs/sigil/vt` uses.

```sh
npm install @ttylabs/pty
```

`@ttylabs/sigil` is a **peer dependency**: the app and this package share one copy of the
runtime, the app's own, rather than a second one nested under this package. Your
app already depends on `@ttylabs/sigil`; if it does not, install it too.

`@ttylabs/sigil` has no dependencies, and a pty needs native code under Node, so it
is a package of its own. Under Node it is
[`@lydell/node-pty`](https://www.npmjs.com/package/@lydell/node-pty), node-pty's
own build published one package per platform, with no install script to approve.
Under Bun it is Bun's own `terminal`, and node-pty is never loaded.

## In a `TerminalView`

`spawnInEmulator()` takes the place of the one in `@ttylabs/sigil/vt`: the same
`write`, `resize`, `kill` and `exited`, with a terminal behind them where that one
has pipes. It returns `pty` where that one returns `process`, has no `shell`
option (run `sh -c` yourself), and throws for a command that cannot start, where
the pipes version writes the error to the emulator. It takes every option `spawn()`
does but `cols` and `rows`, which are the emulator's, `windowsVerbatimArguments`
included.

```js
import { spawnInEmulator } from '@ttylabs/pty';
import { TerminalView } from '@ttylabs/sigil/components/terminal-view';
import { createEmulator } from '@ttylabs/sigil/vt';

const vt = createEmulator({ cols: 80, rows: 24 });
const child = spawnInEmulator(vt, process.env.SHELL ?? '/bin/sh');
const view = TerminalView({
  emulator: vt,
  onInput: (data) => child.write(data),
  onResize: ({ cols, rows }) => child.resize(cols, rows),
  props: { 'flex-grow': 1 },
});
```

The terminal starts at the emulator's size. What the child writes goes to the
emulator as the bytes it was, and what the emulator says back, such as a cursor
position report, is written to the child. The child's environment is the parent's
with `TERM=xterm-256color` and `COLORTERM=truecolor`, under whatever `env` you pass.
`kill()` sends `SIGHUP`, which is what closing a terminal sends, and `exited`
resolves with `{ code, signal }` once everything the child wrote is on the screen.

An error that an emulator listener throws while the child's output is written goes to
the `onError` option, and without one it is an uncaught exception, as with the pipes
version. What a `child.pty.onData()` listener throws goes the same way.

`runApp()` ends the app on Ctrl-C before the focused element sees the key, so a
child in the view never gets it. Where the view is the app, pass `quit: false` and
bind another key to leave, so that Ctrl-C interrupts the child as it would in any
terminal, and focus the view in `onMount()` so that typing reaches it from the start.

[`demos/pty/01-terminal.js`](https://github.com/cb1kenobi/sigil/blob/main/demos/pty/01-terminal.js) is a shell in a box. It does both, and Ctrl-Q ends it.

## On its own

```js
import { spawn } from '@ttylabs/pty';

const pty = spawn('top', [], { cols: 100, rows: 30 });
const decoder = new TextDecoder();
pty.onData((data) => process.stdout.write(decoder.decode(data, { stream: true })));
pty.write('q');
const { code, signal } = await pty.exited;
```

A listener that throws does not stop the others, and is still called with the next chunk.
What it threw goes to the `onError` option of `spawn()`, and without one it is an uncaught
exception. An `onError` that throws is written to stderr, with what it was given, and sets
the exit code.

| Member               | What it does                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `pid`                | The child's process id, which is also its process group and its session; `undefined` while it is not known, and never `0` |
| `started`            | Resolves with `pid` once it is known, or `undefined` if the child ended first or none came in five seconds                |
| `cols`, `rows`       | The terminal's size, as last set                                                                                          |
| `onData(listener)`   | Calls `listener` with each chunk the child writes, as a `Uint8Array`; returns a stop                                      |
| `write(data)`        | Writes a string or bytes to the terminal, as typing would                                                                 |
| `resize(cols, rows)` | Gives the terminal a new size; the child hears `SIGWINCH`. Below one cell is one cell                                     |
| `kill(signal?)`      | Signals the child, `SIGHUP` by default. On Windows it ends the child, with no signal                                      |
| `exited`             | Resolves with `{ code, signal }` once the child has ended and its output has been read                                    |

`exited` also carries `outputMayBeIncomplete: true` on macOS under Node when the terminal never
closed by itself and node-pty reported the exit only when its own wait for that ran out, which is how
an exit looks after the kernel has thrown unread output away. It is absent on every ordinary run,
one that wrote nothing included, and absent under Bun and on Windows, which have no such signal. It
can be set when nothing was lost (see `PtyExit`).

`spawn()` takes `cols` and `rows` (80 and 24 by default), `cwd`, and `env`, which is
laid over the parent's environment, with `undefined` removing a variable. `TERM` is
`xterm-256color` unless `env` names one, and is always set, because node-pty sets
one whatever it is given: `undefined` and `''` leave the default. An inherited `COLUMNS` or `LINES` is dropped, because a program that reads those first would ignore the terminal's own
size.

Data is **always bytes**, on both runtimes and every platform. A chunk can end in the
middle of a multi-byte character, so read text through one streaming `TextDecoder`,
as above, rather than decoding each chunk on its own.

Everywhere but Node on Windows the `pid` is known as soon as `spawn()` returns. node-pty
there learns it once the child has started, about thirty milliseconds later, so `pid` is
`undefined` until then rather than `0`, which `process.kill()` reads as the caller's
own process group. A caller that needs it awaits `started`:

```js
const pty = spawn('node', ['server.js']);
const pid = await pty.started; // a number; undefined if the child ended first, or none came in five seconds
```

A command that cannot start is refused before anything runs, with the error Node's
`spawn()` raises for one: `code` is `'ENOENT'` and `syscall` is `'spawn <command>'`.
The command is looked up on the `PATH` the child is given, or on `/usr/bin:/bin`
when it is given none, which is where `exec` would look. On Windows a child given
no `PATH` is looked up on the parent's, and the path found is what is started. A
bare name is never looked for in the child's `cwd`, on any platform, and empty or
relative `PATH` entries are skipped, so a `git` in a cloned repository is not the
one that runs; write `./git` for a program that is there. A
`.bat` or `.cmd` is refused there with `code` `'EINVAL'`, as Node's `spawn()`
refuses one: Windows runs a batch file through `cmd.exe`, which would read `&`, `|`,
`^` or `%` in an argument as more commands. So `spawn('npm', ...)` throws on Windows;
run the line through `cmd.exe` yourself, quoted for it, and pass
`windowsVerbatimArguments`, as Node's `spawn()` takes it, so that the line reaches
`cmd.exe` as written rather than with a backslash before each `"`:

```js
spawn('cmd.exe', ['/d', '/s', '/c', '"npm install "C:\\My Dir\\pkg""'], {
  windowsVerbatimArguments: true,
});
```

A name with trailing dots or spaces, such as `run.cmd.`, is the same file to Windows
and is refused too. `write()`, `resize()` and
`kill()` do nothing once the child has ended.

## Platforms

- **macOS and Linux**, on x64 and arm64, under Node and under Bun. Under a Node whose libuv
  is older than 1.52 (Node 22) on Linux, `exited` resolves about 200 ms after the child
  has gone, because the terminal is kept open until its output has been read.
- **Windows 10 1809 or newer**, through ConPTY, under Node and under Bun. `exited`
  resolves about a second after the child has gone, because ConPTY's output is
  drained first. There are no signals, so `kill()` ends the child: the exit is code
  `0xC000013A` under Node and `{ code: null, signal: 'SIGTERM' }` under Bun, as each
  runtime reports it. ConPTY redraws what a child writes rather than passing its bytes
  through, and a Node child hears a resize only while it reads its input in raw mode.
- **Not Alpine**, or any other musl system: node-pty has no build for one.

## Building and packaging an app that uses it

Under Node, node-pty is a native module, and no bundle can carry one. An app built
with `sigil build` keeps `@ttylabs/pty` in `dependencies` and external:

```json
{ "build": { "external": ["@ttylabs/pty"] } }
```

in `sigil.json`, or `sigil build --external @ttylabs/pty`. Left inlined, the app
builds, and the first `spawn()` fails because node-pty is not where the bundle
looks for it -- so `sigil build` warns when it inlines this package and names the
`--external` to add. It knows to from `"sigil": { "external": ["node"] }` in this
package's own `package.json`.

`sigil package --runtime bun` is the way to a single binary: Bun's pty is part of
the runtime, so nothing has to be installed and `@ttylabs/pty` stays inlined (not
external, which `sigil package` refuses). A Node single executable cannot load a
native module at all, so `sigil package --runtime node` refuses an app that inlines
this package, before it compiles, and says to use `--runtime bun`.
