# TypeScript REPL

The Node REPL, but TypeScript. It is **inline**: the prompt, the completion popup
and the footer are the only live region, and what a line prints goes into the
scrollback above them and stays, as it does in `node`. Everything about the line --
the editing, the history, the popup, the highlighting, Ctrl-C and Ctrl-D -- is
sigil's `repl()`; this example is what a line _means_.

```console
$ pnpm build            # once, from the repository root
$ pnpm start            # from this directory
```

Leave with `.exit`, or Ctrl-D on an empty line, or Ctrl-C twice. Without a terminal
it reads lines from stdin and runs them, printing what they came to:

```console
$ echo 'const x: number = 41; x + 1' | pnpm --silent start
42
```

## Try

```text
const point: { x: number; y: number } = { x: 1, y: 2 }
point.            the popup lists x and y, then what every object has
console.lo        Tab completes log
Math.max          the footer says: function max, 2 parameters
const data = await Promise.resolve([1, 2, 3])
data.map(n => n * 2)
function greet(name: string): string {      Enter holds the line: the brace is open
  return `hello ${name}`
}
greet('node')
```

## What it does

- **Types are stripped, not checked.** `node:module`'s `stripTypeScriptTypes()` takes
  the types out and the rest runs in a persistent `node:vm` context, so `const x = 1`
  on one line is there on the next. Nothing tells you `x` is the wrong type; Node does
  not, and neither does this.
- **`enum`, a namespace with a body and a parameter property are refused**, with a
  message that says why: they are code, and a stripper cannot erase code. A const object
  does for an enum.
- **Top-level `await` works.** A line that has one runs as the body of an async function,
  with its declarations written as assignments so that they stay: the binding is then a
  global and not a `const`, so it can be assigned to and declared again. A `function` is
  hoisted, a `var` in a block or a loop is kept, a pattern may nest (`{ a: { b } }`), and
  the line's value is its last expression, as it is in `node` -- `const x = await p; x + 1`
  prints the sum, and `const x = await p` prints `undefined`. What is left is
  different from `node`: a `var` that is never reached is not declared, a function declared
  in a block is not a global, and a last expression that follows a block's `}` has no value.
- **A promise a line evaluates to is printed, not waited for**, as in `node`: `Promise.resolve(3)`
  is `Promise { 3 }`. Only an `await` in the line waits, and Ctrl-C ends the wait: the line is abandoned and
  the prompt is back. What it was waiting on is not stopped -- a promise cannot be -- and
  what it settles with afterwards is not shown. (A synchronous loop that follows an `await` in the same line blocks the event loop the
  key would be heard on, and is ended with Ctrl-\ or `kill`.)
- **Completion** is the properties of what is before a `.`, own first and then each
  prototype's, with what each holds beside it; a bare name completes from the context's
  globals, earlier declarations and the keywords; `.` at the start of a line completes the
  REPL's own commands. **It runs nothing of yours**: a name is read off a property
  descriptor and a getter is listed as one and not read, a proxy is not asked, and a
  chain that goes through a call (`foo().`, `a[0].`) is not completed -- there is no type
  checker here to say what comes back. A string, number, bigint or boolean literal is
  completed from what its kind has (`'abc'.`, `(42).`, `10n.`), since there is nothing to
  run to know it.
- **The footer** says what the name under the caret is, read the same way: a function is
  its name and how many parameters it declared, an object is the class that made it and a
  plain object how many keys it has, a number is a number. It is what the _program_ is,
  not what you annotated it as, which is why it says `function max, 2 parameters` and not
  `(...values: number[]) => number`.
- **Highlighting** is `highlightCode()` with `lang: 'ts'`, drawn as the line is typed and
  left in the scrollback in the same colours when it is run.
- **A line is held** while a bracket, a template literal or a block comment is open, and
  runs as one entry in the history when it ends. A line with a syntax error that no more
  rows could mend is run, so the error is shown, rather than held.
- **History** is `$XDG_STATE_HOME/ts-repl/history`, shared with any other REPL running.
  Up and Down walk it, Ctrl-R searches back through it and Ctrl-S forward.
- **Results** are `util.inspect()`, in colour where the terminal has it. An error is
  `Uncaught` and its name and message, on stderr.

## Commands

| Command  | Does                                   |
| -------- | -------------------------------------- |
| `.help`  | Lists them                             |
| `.clear` | Forgets every binding and starts again |
| `.load`  | Runs a file, a line at a time          |
| `.save`  | Writes this session to a file          |
| `.exit`  | Leaves                                 |

`.save session.ts` writes every line this session was given, as it was typed, types and all,
failed ones included and an abandoned one not, one after another; `.clear` forgets them with the bindings, so the file
is what it takes to get back to where you are. `.load session.ts` runs a file through the
path typed input takes -- a line that leaves a bracket open is held until it closes -- and
prints what each line came to, so a file `.save` wrote loads as it was entered. A file is
TypeScript and not a list of REPL commands: a `.help` in it is a syntax error, like any
other. A line that throws is said and the load goes on, as in `node`; Ctrl-C stops it where the REPL
hears it, though a file of short lines can still end the REPL or ignore the key.

## Experimental

`stripTypeScriptTypes()` and the dynamic `import()` a script gets through
`vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER` are experimental in every Node this
repository supports, and each warns once on stderr the first time it is used. That
warning would land between two prompts, so exactly those two messages are not shown
(`src/quiet.ts`). Both may change in a Node release.
