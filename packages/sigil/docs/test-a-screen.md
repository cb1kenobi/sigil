# Test a full-screen screen

Mount the screen on a test terminal, press keys, and read what is on it. The terminal is a model of
one in the test's own process, so there is no pty, no timing and no flake, and the test reads the
same rows a person would see.

The code is [`demos/guides/07-test-a-screen.js`](https://github.com/cb1kenobi/sigil/blob/main/demos/guides/07-test-a-screen.js),
a script that tests the list and detail pane of [Show a list with a detail pane](list-and-detail.md)
and exits `0`. In a test file the same body is an `it()` with `expect()` where it says `assert`, and
`packages/cli/test/task-guides.test.ts` does exactly that for all three screens of these guides. The
[Testing guide](testing.md#a-full-screen-app) has the whole program, spawned, and a counter built
from nothing.

## Export the component and start the app last

The screen is a function, and a test can only mount what it can import. The demo exports `App` and
its stylesheet and starts itself only when node was told to run the file, so importing it from a test
draws nothing:

```js
// demos/guides/01-list-detail.js
if (import.meta.main) {
  process.exitCode = await runApp(App, { sheets: [stylesheet] }).exited;
}
```

`import.meta.main` needs Node 22.18 or later on 22, or 24.2 or later on 24. On Node 23 and on 24.0
and 24.1 it is `undefined`, so the screen never starts: the file draws nothing and exits `0`.

An app built with `sigil new` has the same split without that check, which is the way to write it for
every Node version sigil runs on: `src/commands/<name>.ts` runs `runApp()` and the component is its
own module.

## Mount it on a terminal that is a model

`createTestTerminal()` is a terminal and a keyboard. Hand it to `runApp()` as `terminal`, with
`detect: false` because a model cannot answer what a real terminal is asked:

```js
// demos/guides/07-test-a-screen.js
const term = createTestTerminal({ columns: 50, rows: 7 });
// `detect: false` skips asking the terminal what it supports, which a model cannot answer
const app = runApp(App, { detect: false, sheets: [stylesheet], terminal: term.terminal });

// the app draws on a clock of its own, so ask for the frame it owes
await frame(app);
// the pointer is `❯`, or `>` on a terminal that cannot draw it, so the row takes either
assert.match(term.viewport[1], /^│[❯>] parser +parser/);
```

The app draws about thirty frames a second and not once per key, so `press()` returning does not mean
the screen has been redrawn. `frame(app)` paints the frame it owes now. `term.viewport` is the rows
of the screen, so a test reads them as it would read the page: by row, with the border in them.

## Press keys, and read the next frame

`press()` takes the strings a terminal sends, and `KEYS` has the named ones: `KEYS.down`, `KEYS.tab`,
`KEYS.enter`, and `ctrl('c')` for a chord. A letter is itself:

```js
// demos/guides/07-test-a-screen.js
await term.press(KEYS.down);
await frame(app);
// the cursor moved, and the detail pane followed it
assert.match(term.viewport[2], /^│[❯>] canvas +A grid of cells/);
```

## Check that the terminal is given back

A full-screen app that exits must leave the terminal as it found it, and that is the half of a test
that never gets written until a terminal is left broken. `exited` resolves with the exit code, and the
model says which screen it is on:

```js
// demos/guides/07-test-a-screen.js
await term.press('q');
assert.equal(await app.exited, 0);
// and the terminal is given back: out of the alternate screen, nothing left behind
assert.equal(term.screen.alternate, false);
```

Two things this does not cover, each with a tool for it. A screen that loads data needs a loader the
test controls, which is why [Load data in a full-screen app](load-data.md) builds its component over
one: the test hands it a function that resolves, or rejects, when it says. And the command around
the screen, with its parse and its own `main()`, is tested with `runOnTerminal()`, which spawns the
program on a terminal it can type into.

## The APIs it uses

- [`createTestTerminal()`, `frame()` and `KEYS`](../README.md#sigiltesting): the model terminal, its clock and its keys.
- [`runApp()`](../README.md#sigilapp): the app, and the `terminal` option a test hands it.
- [Testing](testing.md): commands, prompts and spawned programs.
