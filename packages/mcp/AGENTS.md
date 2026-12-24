# `packages/mcp` — deliberate decisions

These are the decisions for `@ttylabs/mcp`. The root `AGENTS.md` still applies in
full.

## Deliberate decisions — do not "fix" these

### A sigil app as an MCP server (SIG-721)

- **A package of its own, so `@ttylabs/sigil` keeps no dependencies and none of
  MCP's churn.** The specification revises about twice a year; an app that does
  not serve MCP should not follow it. This is the third shape the root
  `AGENTS.md` describes, after the two config stores.
- **`@ttylabs/sigil` is a peer dependency, not a dependency, in all five opt-in
  packages (SIG-1104).** The manifest says `"workspace:^"` under
  `peerDependencies` and `"workspace:*"` under `devDependencies`, so the workspace
  still links this checkout; pnpm publishes the first as `^<version>` and the
  second as the exact version, which npm ignores for an installed package (read
  out of a real `pnpm pack`: `"peerDependencies": {"@ttylabs/sigil": "^0.0.1"}`).
  Under `dependencies` it published as an exact version, so an app on any other
  release got a second runtime nested under the package -- and an app that wants
  this package has already installed the runtime, so there is nothing the peer
  makes it install that it does not have. A clean `npm install` of the six tarballs
  resolves one `@ttylabs/sigil` with every package `deduped` onto it. `pinned
  dependencies` in `packages/cli/test/cli.test.ts` skips peers by design and
  `should declare the runtime as a peer in every opt-in package` holds all five to
  the shape. One rule across five, including `pty` and `config-*`: two runtimes
  double what an app loads, the packages' types name the runtime's so two copies can
  be two incompatible `Schema`s, and the config stores' errors go through the
  runtime's `__`, whose catalog is a module-level `let` in `i18n/engine.ts` rather
  than a slot -- measured with two copies, a catalog loaded into the app's copy
  translated the app's messages and left the store's in English.
  **What the ticket said broke, and what does.** The report was that with two copies
  `observeProgress()` and `askRemotely()` are called on one and the app reports and
  prompts on the other, so progress and elicitation go nowhere. For those two it is
  not so: `output.ts` keeps its observers on `globalThis` under
  `Symbol.for('@ttylabs/sigil.progressObservers')` and `components/prompt.ts` its asker
  under `Symbol.for('@ttylabs/sigil.remoteAsker')`, so every copy in a process shares
  them (the extension decision "Two copies of the runtime" in
  `packages/sigil/src/extensions/AGENTS.md` is the same rule). Two real copies of
  `dist/` imported side by side were distinct module instances, a report from one was
  heard by an observer from the other, and a prompt in one was answered by an asker
  installed from the other; and the fixture app served through a copy of this
  package whose own `node_modules/@ttylabs/sigil` was a second copy of the runtime
  sent three `notifications/progress` and one `elicitation/create` as with one.
  **What does break is a prompt that reads the parse state.** `child.ts` runs the
  call through `main()` of _this package's_ copy, so the `ParseState` the command
  receives was built by that copy, and the app's `select({ option, state })`
  (SIG-719, the fixture's `deploy`) reads `state[Internal].options` with the app's
  `Internal` -- a per-copy `Symbol('sigil.internal')`, by design. Measured with the
  same two layouts: one copy answers `{"region":"us","sure":true}`, two answer
  `isError: true`, `Cannot read properties of undefined (reading 'options')`, with
  or without arguments. The peer is what keeps an app out of that state; the
  manifest assertion is the guard, and the `Symbol.for` slots are why the two the
  ticket named need none. A module-level `let` added to either file would
  reintroduce the loss the ticket described.
  **Two copies is refused in the prompt, and the server still serves (SIG-1116).**
  `answerSource()` asks `assertOwnParse()` before it reads a parse: a state whose
  first context carries another copy's `Internal` -- found by its description, the one
  thing two copies of the symbol share -- throws `SIGIL_FOREIGN_INTERNAL`, `This prompt
  was handed a parse that another copy of sigil built`, in place of the `reading
  'options'` above. `mcp` does not refuse to serve an app whose runtime is not its own:
  that fails every call, including the commands that read nothing of the parse and work
  across copies today (`status` and `echo` are asserted to). `Internal` is not made a
  `Symbol.for` either, which would let a registry accept another copy's built command --
  the bug `SIGIL_FOREIGN_INTERNAL` was added for -- and would make the parser's whole
  internal shape a contract between every version that can load together. The test is
  the reproduction above, built by `twoCopies()` in `test/mcp.test.ts`: the fixture app
  beside a copy of this package whose own `node_modules/@ttylabs/sigil` is a real copy
  of the runtime (a symlink resolves to the same module, so it has to be a copy). It
  fails with the guard removed, with the `reading 'options'` text back. Where two copies
  still happen: a built host mounting an installed extension that depends on this
  package, and version skew while everything is on `0.0.x`.
  **A store's messages follow the same rule one level down, and it is documented
  rather than fixed (SIG-1116).** The i18n catalog is module state (SIG-1009), so the
  messages of `@ttylabs/config-xml` and `@ttylabs/config-yaml` are translated by the
  catalog of the runtime copy the store resolved; a second copy leaves them in English,
  and it is not a global slot because a catalog is one fact about a copy -- see the
  entry in each store's `AGENTS.md`.
  **A peer is not installed by every path.** `extensions install` installs an
  extension's dependencies with `--legacy-peer-deps`, `auto-install-peers=false` and
  `--omit=peer` on purpose, so an extension that depends on one of these packages and
  not on `@ttylabs/sigil` itself now has no runtime for the package to import
  (`ERR_MODULE_NOT_FOUND`, measured with npm and the installer's flags); before, the
  package brought its own. Such an extension lists `@ttylabs/sigil` under its own
  `dependencies` as well. A `sigil new` app already does, and so does any app that
  imports the runtime; Yarn does not auto-install peers either.
  **`^0.0.1` is exactly `0.0.1`**, since a caret on a `0.0.x` version allows no
  other; the range widens by itself when the version is set to `1.0.0`, and until then
  an app has to be on the version this repository is on.
- **The transport is hand-written.** Newline-delimited JSON-RPC over stdio is a
  line reader and `JSON.stringify`, and a tool server answers five methods. The
  official SDK would be the package's only dependency and most of its size; what
  writing it costs is tracking revisions here, which is `PROTOCOL_VERSIONS`.
- **The protocol layer is a subpath of its own (SIG-1268).** `serveTools()` in `src/protocol.ts`,
  published as `@ttylabs/mcp/protocol`, is the JSON-RPC lines, the negotiation and the five
  methods over a table of tools, and knows nothing of a child process. `serve()` in `server.ts`
  hands it tools whose call spawns one; `sigil mcp` in `@ttylabs/cli` hands it tools whose
  call drives a pty. One definition of the protocol, as the root `AGENTS.md` asks of every
  helper, and the reason it is a subpath and not a copy is that a copy is where two servers
  would come to disagree about `2025-11-25`. A tool's `call` is given an `AbortSignal` rather
  than the child to kill: a cancelled call and a closed input both abort it, a call that was
  cancelled is answered with nothing even if it then throws, and `serveTools()` resolves once
  every call has settled. The protocol is what `test/protocol.test.ts` asserts over streams in
  memory, and `test/mcp.test.ts` is the same code through a real app.
- **A child process per call, because nothing else keeps the protocol clean.** A
  command that prints writes into the JSON-RPC stream if it runs in the server,
  and process-wide state -- `process.exitCode`, the quiet axis, the locale, the
  working directory, `process.exit()` -- leaks between calls. The child is the
  app's own entry started again (`self()` in `server.ts`), so it is the same code
  from source and built; a single executable is started without a script.
- **The child exits once its answer is sent, and the server does not wait for
  ever on its pipes.** The first version disconnected and let the event loop
  drain, and the server answered on the child's `close` -- so a command that
  returned with a pool, a timer or a socket still open never answered and leaked
  the process (found in review). The child flushes stdout and stderr, then
  `process.exit()`s. A process the command started can still hold the pipes open
  past that, so the server answers `EXIT_GRACE_MS` after the child exits if
  `close` has not come by then, with what the child wrote, which it flushed
  before exiting. What that process does afterwards is not the call's: a command
  that means to leave something running detaches it.
- **A child that is told to end is killed if it does not (SIG-1406).** A cancelled
  call and a closed input send `SIGTERM`, and `SIGKILL` follows `KILL_GRACE_MS` later:
  a command with its own handler for the first held the server open until it ended.
  The grace is one second, because a client that closed the server's input signals
  the server itself a few seconds after, and a server that is gone kills nothing. The
  timer is cleared on the child's `exit` and never set for a child that has exited.
  Windows has no `SIGTERM` to handle -- `kill()` ends the process whatever it is
  sent -- so the grace never runs out there. A process the command started is not
  the child and is not killed. All of this is the server's own doing; a server that
  is gone is the entry below. `sigil mcp` does not spawn through this: its
  programs have their own hangup and kill in `packages/cli/src/drive/session.ts`.
- **A child whose server has gone ends itself (SIG-1438).** A server that is
  signalled or killed ends nothing, so a command that never finished ran until
  somebody found it. The IPC channel closes however the server dies, `SIGKILL`
  included, and the server never closes it while a child runs, so a `disconnect`
  in `child.ts` is the server gone. The child does to itself what the server does
  for a cancelled call: `SIGTERM`, so a command's own handler and the terminal's
  restore run, and `SIGKILL` after `KILL_GRACE_MS`. The timer is `unref`ed, so a
  command that ends on the first is not kept for it. A channel already closed
  when `answerCall()` runs, the server having died while the app loaded, is asked
  about with `process.connected`: the `disconnect` may have been emitted before
  anything listened. No signal handler in the server instead: it could not answer
  for `SIGKILL`.
  Once `main()` has returned the listener is taken off, since what is left is the
  answer and the flush of what was printed, and a channel closing then must not
  cut them short. A server that one day closed the channel on purpose with a
  command still running would have to say so in a message first.
  Progress and questions are sent with a callback: without one, a send on a
  closed channel is an `error` event on `process`, which ended a command that
  reported progress in the middle of its own cleanup.
  **What is left.** The event is delivered by the child's own event loop, so a
  command that never yields it is not ended, and one that handles `SIGTERM` and
  then blocks is not killed, the timer being on the same loop. A child that was
  signalled already -- a signal to the whole process group, or a cancel whose
  server then died inside the grace -- is sent `SIGTERM` a second time, so a
  handler can run twice, and a `once` handler is ended by the second. A process the
  command started is not signalled: on POSIX it goes on. On Windows libuv puts
  the children a Node process starts, unless `detached`, in a job that ends with
  it, which is its doing and not this package's; the same job ends the call's
  child when the server dies, so there the command has no cleanup at all.
  `sigil mcp` in `@ttylabs/cli` shares none of this code and needs none: it ends
  its sessions from its own signal handlers, and a server killed outright leaves
  them to the hangup of their closing ptys (`packages/cli/src/drive/server.ts`).
- **One live call per request id (SIG-1406).** A `tools/call` whose id belongs to a
  call still running is answered `-32600`, and the first goes on. The running calls
  are kept by id, so the second took the first's `AbortController` and closing stdin
  left one of them running. The error carries the reused id, so a client that did this
  sees two responses for it; reusing a live id is already a protocol violation. The ids `1` and `"1"` are different.
- **The arguments travel as data, and core grew `input` for it.** Rebuilt as argv
  they lose what argv cannot say: `--` sends what follows to extra arguments, so
  a positional starting with a dash is read as an option, and with unknown options
  allowed it is accepted as one. `main({ input })` and `parse({ input })` put each
  value on its destination, run through the declaration's `transform` (SIG-1404) and
  judged by type, `choices` and the required checks like a typed value. The test that proves it calls `echo` with `-5`.
- **The command's return value is the `value` of what `main()` resolves with.** It
  was read off an `afterRun` hook wrapped around the app's own, because `main()`
  answered with the parse state for a command that returned nothing; since SIG-1227
  it resolves with a `RunResult` and the hook is gone. A value is sent over IPC as JSON, so a `Map` arrives as `{}`;
  a value IPC cannot carry at all is reported as a failure rather than a call that
  never ends.
- **A tool name is the path joined with `_`, and a collision is refused.**
  Numbering two colliding tools would make a name depend on declaration order.
- **Hidden commands are not tools; `exclude` leaves out others.** A per-command
  `mcp: false` was the alternative and is not taken: it would be a property the
  core declares for one package's sake.
- **A command with a `default` subcommand is not a tool (SIG-1405).** A call is the
  command's path and nothing after it, and the parser dispatches the `default` child
  of the command argv stops at -- hidden, excluded or neither. So the parent's tool ran
  the child under the parent's annotations and schema: a hidden `destructive` child
  behind `readOnlyHint: true`. The parent's own `run` cannot be reached anyway, so
  nothing is lost; a visible default child is a tool under its own name, and a chain
  of defaults leaves out each link but the last. The rule is `inputSchemas()`'s since
  SIG-1439, so that `mycli schema` and the tool list cannot differ about it. The root is the same: a `run` on the
  schema beside a `default` command is not a tool. A mounted extension cannot be a
  default child (`default` is dropped from its schema and its declaration has none).
  **The call's child checks what the list cannot see.** The list is read
  off the `default` entries of the surface, which initializes the tree and parses
  nothing: a child a `parse` hook adds is not in it, nor is one the surface leaves out
  because nothing can type its name or because another parent already recorded it. So
  `answerCall()` wraps the schema's `afterParse` and refuses the call where the parse
  went deeper than the tool's path, before any `run()`. Such a tool is listed and
  every call of it fails. The depth is compared and not the names, since a surface
  segment may be an alias. So it is a check for a subcommand nobody named and no
  more: a hook that rewrites the tokens, replaces `state.cmd` or takes a listed
  command away while adding a default one changes what a tool runs, as it changes
  what the same words run at a terminal. Those are the app's own code.
- **Progress and questions travel the same IPC channel, both ways (SIG-722).**
  The child sends `progress`, `elicit` and finally `answer`; the server sends the
  `call` and `elicited` replies. Both are hooks in core rather than in this
  package: `observeProgress()` on `@ttylabs/sigil/output`, which the progress bar
  and the spinner report into, and `askRemotely()` on the prompt subpath, which the
  four prompts consult only with no terminal. Each is a process-wide slot on
  `globalThis` under `Symbol.for`, so an ejected prompt -- a copy -- and a second
  install of the package still reach it. The child installs them only for what the
  client can take: progress where it sent a token, questions where it declared
  elicitation, and the prompt module is loaded only then.
- **A report reads signals untracked.** A spinner or a bar driven from an effect
  must not subscribe that effect to its own state, and `display.test.ts` caught
  the first version doing exactly that.
- **Progress is sent only growing**, by the server, because the specification
  requires it and a bar's draws can repeat a value. A spinner's progress is a
  count of its updates, since it has no measure.
- **Elicitation is the specification's restricted schema**: one property,
  `value` -- a string, a boolean, a string out of the labels, or from
  `2025-11-25` a list of them. A choice is asked by label and mapped back by the
  prompt; duplicate labels cannot be asked. A password never is, because the
  specification forbids requesting sensitive information this way.
- **A prompt that names an option is answered by the call's arguments first
  (SIG-719).** The order is one function's, `answerOr()` in `prompt.ts`: a value
  for the option -- in argv, its variable, a `default`, or the call's `input`,
  which counts for a flag too, so `{ "yes": false }` is an answer -- then, with no
  terminal, a remote asker that can ask this question, then the usage error that
  names the argument to pass. So an elicitation asks only what the arguments left
  out, and a client that cannot elicit is told which argument would have answered
  it rather than that there is no terminal. Found merging #730 under this: the two
  sides taken as written refuse before the asker is asked, so no prompt that named
  an option would ever have been elicited; `answerOr()` takes the asker as its
  last argument for that.
- **Not done:** log messages. The ticket called them optional, and a command's
  stderr is still captured and shown when it fails without an answer.
- **A crashed tool answers with the error's message and no stack, and does not
  follow `crashes` (SIG-823).** `Settings.crashes` keeps a crash's detail from a
  person at a terminal, and a tool call has no such reader: the client is usually
  an agent that can act on "the config has no port" and cannot act on "Something
  went wrong". `described()` in `child.ts` sends the error's `message`, `name` and
  `code` and never a `stack`, which `should answer a crash with the error's message
  and no stack` pins with a plain `TypeError`. A `CLIError` keeps its message
  either way. The one place a stack can still arrive is a child that ended without
  an answer, whose stderr is the result -- that is the process dying rather than a
  command throwing, and it is what the reader has to go on.
