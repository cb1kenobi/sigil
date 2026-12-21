# `packages/sigil/src/debug` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Debug logging

- **A `DEBUG` namespace is a literal with one wildcard, and a pattern that will
  not compile turns logging off rather than the library.** Every token is
  escaped except `*`, which becomes `.*?`. Nothing was escaped before, so
  `DEBUG='('` threw a `SyntaxError` out of `enable()` -- which runs at module
  load, behind every entry point there is -- and the import died before `main()`
  existed to render it as a message, while the quieter half of it had
  `DEBUG='sigil.updates'` matching `sigilXupdates` too. The `new RegExp` calls
  are wrapped anyway, because escaping is a claim about a grammar and the cost
  of being wrong about that one is a library nobody can import; `metaRE` is
  declared above the call that reads it for the same reason, since a `const`
  further down the file is in its temporal dead zone at load and that is the
  identical dead import with a `ReferenceError` on it.
- **A pattern that names nothing leaves logging off.** `,,`, whitespace, and a
  lone `-` all reach the token loop and add neither an allowed namespace nor an
  excluded one, and they used to fall through to the `/./` that means
  "everything the exclusions left" -- so a `DEBUG` naming nothing at all turned
  every logger in the process on. Covered by `test/debug/debug.test.ts`.
- **`node:console` and `node:stream` stay static imports, on every entry
  (SIG-328).** The audit that made six builtins lazy measured these two at about
  0.35 ms and left them: `StdioStream` extends `Writable` at module level, and
  `debug()` is called at load by every logger and returns a `Console`, so a lazy
  version would have to return something that is not one, or be a Proxy, which
  this repository does not use. The table is under "What each entry loads at
  import" in `src/testing/AGENTS.md`.
- **A namespace `DEBUG` did not enable shares one silent `Console` (SIG-1340).**
  `debug()` built `new Console(new StdioStream(stdout), new StdioStream(stderr))`
  for every call, and every module that logs calls it at import --
  `const { log } = debug('ns')` -- whether or not anything is listening. A built
  app's `--version` constructs ten of them before it reads argv, and the sites
  in `src/` are nineteen, in eighteen files. Whether a namespace logs is fixed by `DEBUG` when the
  module loads, so a namespace that did not match can never write, and it gets a
  module-level `Console` over two streams that discard what they are given
  instead of two streams of its own. It is still a real `Console`, which is the
  condition the SIG-328 entry above sets for leaving the builtins static: no
  Proxy, no lazy stand-in, `log` and `error` and `table` all present and all
  silent. Nothing a caller of `log` or `error` can see moves, since the discarded
  writes were already discarded by `StdioStream` when it found no match. What is
  shared is the console's own state: `time()`, `count()` and `group()` labels and
  indentation now span every disabled namespace (two namespaces timing one label warn
  where they did not), and no call site uses them -- all nineteen read only `log` or
  `error`. Twelve consoles cost about 0.4 ms to construct; measured on the `bench-app`
  of the `startup` suite, 60
  interleaved fresh-process runs each at load 20, `--version` read 33.8 -> 33.2
  ms of CPU (x0.981) and 21.9 -> 21.5 ms in-process (x0.979), and `--help`
  moved by less than the noise (x1.000), so it is half a millisecond rather than
  the gap the ticket describes. Covered by four tests in
  `test/debug/debug.test.ts`, which compare identity rather than time.
- **A logger whose namespace `DEBUG` does not name is a `Console` whose writing
  methods do nothing (SIG-1337).** `debug(ns)` replaces `log`, `info`, `debug`,
  `warn` and `error` with an empty function when `isEnabled(ns)` is false, which is
  decided once at construction because `matchers` is read once at load and nothing
  reassigns it. Before, every call was formatted by the `Console`, encoded into a
  `Buffer` and pushed through two streams to be dropped by
  `StdioStream._write()` -- about two microseconds a call, from sites that call a
  dozen times per `main()`, and about 5 % of a three-flag parse. What it
  deliberately does not do is stop returning a `Console` (the entry above), so the
  other methods -- `table`, `dir`, `trace`, `group` -- still go through the
  streams and are still dropped there; nothing in the tree calls them. Covered by
  `should not format what a silenced logger is handed` in `test/debug/debug.test.ts`.
- **The two entries above are one object.** SIG-1337 and SIG-1340 landed on
  separate branches, one making a disabled logger's writing methods empty and the
  other sharing one disabled `Console`; the shared console is the one with the
  empty methods, set once when it is first built. So `log`, `info`, `debug`,
  `warn` and `error` never reach a stream, and `table`, `dir`, `trace` and
  `group` go to the two `NullStream`s rather than to `StdioStream`. Both
  entries' tests hold it, and `should leave the shared console writing nowhere`
  calls those four, since `log` and `error` reach no stream whatever the console is
  built over: building it over `process.stdout` fails that test.
