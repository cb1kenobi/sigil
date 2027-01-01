# Making a CLI agent-friendly

Coding agents run command-line tools the way a script does: they pass arguments,
read stdout, and check the exit code. They can't see a prompt waiting for input,
and they can't tell from a command's name whether running it will delete
something. This guide covers the five things sigil gives an app so an agent can
use it safely: prompts that never wait, a description of every command's input,
a statement of what running each command does, a generated agent skill, and an
MCP server. A sixth is for the full-screen app: `sigil mcp` lets an agent run
it and read the screen.

The examples continue the `my-cli` app from [Getting started](getting-started.md).
They add two commands: `status`, which only reads, and `deploy`, which asks two
questions.

## Return data, and let `--json` present it

Everything below works best when a command returns its result rather than
printing it. A command that declares `format` gets `--json` (and `--format`),
and sigil writes what `run()` returned:

```ts
// src/commands/status.ts
export default {
  desc: 'Show which version each region runs',
  format: true,
  idempotent: true,
  readOnly: true,

  run() {
    return { eu: '1.3.2', us: '1.4.0' };
  },
};
```

```console
$ my-cli status --json
{
  "eu": "1.3.2",
  "us": "1.4.0"
}
```

An error comes out in the same format, on stderr, with a `code` for a usage
error. See [Output formats](../README.md#output-formats) for the rest.

## Never wait on a prompt: name the option that answers it

A prompt with no terminal fails instead of waiting forever. On its own that
failure doesn't tell an agent what to do next. Name the option that answers the
prompt, and pass the `state` that `run()` was given:

```ts
// src/commands/deploy.ts
import type { ParseState } from '@ttylabs/sigil';
import { confirm, select } from '@ttylabs/sigil/components/prompt';

export default {
  desc: 'Ship the current build to a region',
  destructive: true,
  format: true,
  options: {
    '--region [name]': { choices: ['us', 'eu'], desc: 'Where to ship it' },
    '--yes': { desc: 'Skip the confirmation' },
  },

  async run(state: ParseState) {
    const region = await select({
      choices: ['us', 'eu'],
      message: 'Which region?',
      option: '--region',
      state,
    });
    const sure = await confirm({ message: `Ship to ${region}?`, option: '--yes', state });
    return { region, shipped: sure };
  },
};
```

When the option was given, the prompt is skipped and its value is the answer:

```console
$ my-cli deploy --region eu --yes --json
{
  "region": "eu",
  "shipped": true
}
```

When it wasn't and there is no terminal, the run fails with a usage error that
says what to pass. It exits with code 2 and the code `missing-option`:

```console
$ my-cli deploy --yes < /dev/null
Error: Cannot ask "Which region?" without a terminal; pass --region <us|eu>
```

```console
$ my-cli deploy --region eu --json < /dev/null
{
  "error": {
    "message": "Cannot ask \"Ship to eu?\" without a terminal; pass --yes",
    "name": "UsageError",
    "code": "missing-option"
  }
}
```

On a terminal with nothing given, the prompt asks as before. A value from the
option's environment variable or its `default` answers the prompt too. A flag's
implied `false` doesn't, because nobody said it. A given value is checked the
way a typed answer is: a value outside the choices is an `invalid-value` usage
error. [Prompts](../README.md#prompts) has the details.

## Describe the input: the `schema` command

Every app has a `schema` command, added the way `help` and `completion` are. It
prints each runnable command's input as JSON Schema, keyed by the names `run()`
reads (`argv.region`, not `--region`), so an agent can build a correct call
without parsing `--help`:

```console
$ my-cli schema deploy
{
  "commands": [
    {
      "annotations": {
        "destructiveHint": true
      },
      "description": "Ship the current build to a region",
      "inputSchema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false,
        "properties": {
          "verbose": {
            "type": "boolean",
            "description": "Say more",
            "default": false
          },
          "region": {
            "type": "string",
            "enum": [
              "us",
              "eu"
            ],
            "description": "Where to ship it"
          },
          "yes": {
            "type": "boolean",
            "description": "Skip the confirmation",
            "default": false
          }
        },
        "type": "object"
      },
      "path": [
        "deploy"
      ]
    }
  ],
  "program": "my-cli"
}
```

`my-cli schema` with no command prints all of them. A command with a `default`
subcommand is left out, since naming it runs the subcommand, which is listed
under its own path. An option's `choices` become
an `enum`, a type becomes a JSON type, and a required option or argument is
listed in `required`. `schema: false` on the app's schema turns the command off.
`sigil reference --json-schema` prints the same document from the toolchain, for
a build step that wants it in a file.

## Say what running a command does: annotations

Three properties on a command say what running it does:

| Property      | Means                                                     |
| ------------- | --------------------------------------------------------- |
| `readOnly`    | It changes nothing.                                       |
| `destructive` | It may delete or overwrite something.                     |
| `idempotent`  | Running it again with the same input has no extra effect. |

`status` above is `readOnly` and `idempotent`. They appear in the `schema`
output as the MCP tool annotations `readOnlyHint`, `destructiveHint` and
`idempotentHint`, in the generated skill, and in the MCP server's tool list. An
agent uses them to decide whether to ask before running a command, so declare
only what is true: a command that declares none of the three says nothing
either way.

## Ship a skill: `sigil reference --skill`

Coding agents such as Claude Code load Agent Skills: a `SKILL.md` whose short
description stays in context, with a body the agent reads only when it needs it.
`sigil reference --skill` writes one for the app from its own command
declarations:

```console
$ npx sigil reference --skill

my-cli (src/index.ts): 2 files into skills/my-cli
```

`SKILL.md` lists each command with what running it does, then explains how to
call the app: read the input with `my-cli schema`, ask for `--json` where a
command offers it, pass every value on the command line, and read the exit code
and the usage error codes. `reference.md` beside it has every option of every
command.

For `my-cli`, two rows of its command table read:

```md title="skills/my-cli/SKILL.md"
| `my-cli deploy` | Ship the current build to a region | **destructive** |
| `my-cli status` | Show which version each region runs | read-only, idempotent |
```

Commit the skill and ship it with the package. If `package.json` has a `files`
list that leaves `skills` out, the command warns, and it never edits the
manifest itself. Keep the skill out of your formatter: a formatter that realigns
its tables makes the next check report a skill nobody changed.
`sigil reference --skill --check` fails when the skill is out of date, which
makes it a good CI step. See
[the command reference](https://github.com/ttylabs/sigil/blob/main/packages/cli/README.md#the-command-reference-and-the-surface-snapshot).

## Serve it over MCP: `@ttylabs/mcp`

A skill tells an agent how to run the app. MCP lets an agent call the app's
commands directly, as tools. `@ttylabs/mcp` is a separate package, so an app that
doesn't use it pays nothing:

```sh
npm install @ttylabs/mcp
```

Add one command:

```ts
// src/commands/mcp.ts
import { mcpCommand } from '@ttylabs/mcp';

export default mcpCommand();
```

Then point an MCP client at it. For Claude Code:

```sh
claude mcp add my-cli -- my-cli mcp
```

Every runnable command is a tool, named after its path (`db migrate` is
`db_migrate`). Its input schema is the one `my-cli schema` prints, and its
annotations are the ones the command declares. The `mcp` command itself, hidden
commands, a namespace that only lists its subcommands, anything named in
`mcpCommand({ exclude: ['db migrate'] })` and a command with a `default`
subcommand, since calling it would run the subcommand, are left out. `mcpCommand({ version })`
sets the version the server reports, which is the schema's `version` otherwise.

Each call runs the command in a child process of its own, so:

- what `run()` returns is the tool result, and an object is its
  `structuredContent`;
- a usage error comes back with `isError` and its `code`, so an agent can tell a
  call it got wrong from a command that broke;
- the arguments arrive as data, so a value like `-5` is never mistaken for an
  option;
- a command that prints can't corrupt the protocol stream.

A progress bar or spinner the command runs is sent as progress notifications,
when the client asks for them. A prompt is asked of the client's user as an
elicitation, but only when the call's arguments didn't answer it. A client that
can't elicit gets the same "pass `--region`" error as a run without a terminal,
and a `password()` prompt is never elicited, since the MCP specification says a
server must not ask a client for sensitive information that way.

[demos/mcp/01-server.js](https://github.com/ttylabs/sigil/blob/main/demos/mcp/01-server.js) runs a server and a
client together and prints every exchange, and the
[`@ttylabs/mcp` README](https://github.com/ttylabs/sigil/blob/main/packages/mcp/README.md) covers the protocol details.

## Let an agent see a full-screen app: `sigil mcp`

Everything above is for a command-line tool, whose result is text. A full-screen
app's result is what it draws, and an agent that writes one can run a test but
cannot see the screen. `sigil mcp`, in `@ttylabs/cli`, is an MCP server that
closes that gap: it starts a program under a pseudo-terminal, presses keys, and
hands the screen back as text. It is the toolchain's, not the app's, so there is
nothing to add to the app:

```sh
claude mcp add sigil -- npx -y @ttylabs/cli mcp
```

It is a different thing from `mcpCommand()` above. That one runs each call in a
fresh process, which is right for a command and cannot work for a screen: the app
has to keep running between "press down" and "what is on screen now". Here a
session does.

| Tool         | What it does                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------- |
| `app_start`  | Runs `command` with `args`, in `cwd`, at `cols` by `rows`; answers a session id                    |
| `app_keys`   | Presses keys and answers the screen once the output has gone quiet                                 |
| `app_type`   | Types text, a line break being Enter, and answers the screen the same way                          |
| `app_screen` | Reads the screen now: the rows, the cursor, the title and whether the program still runs, or a PNG |
| `app_wait`   | Waits for `text` to be on the screen, for `idle_ms` of quiet, or for the program to end            |
| `app_resize` | Gives the terminal a new size, which the program hears as `SIGWINCH`, and answers with the screen  |
| `app_stop`   | Hangs the program up (and kills it if it ignores that), answers how it ended and its screen        |
| `app_list`   | Lists the sessions, running and ended, until `app_stop` forgets them; for when an id is lost       |
| `api_lookup` | Looks an export of the installed `@ttylabs/sigil` up, or lists a subpath's exports; starts nothing |

`api_lookup` is the other thing an agent that writes a screen needs from the same server, and it
is not about a session. It is `sigil api` as a tool: `name: "createResource"` answers which
subpath exports it, its signature and the guide that shows it, and `name: "./components"` lists
what a subpath exports, so an import is read off the version the app has installed rather than
guessed. From a shell, `sigil api createResource` and `sigil api ./components --json` say the
same. It reads from the server's `--cwd` or the directory it was started in.

A session of the `hello` example, as an agent sees it:

```text
app_start    { "command": "node", "args": ["dist/hello.mjs"], "cols": 60, "rows": 16 }
             Started s1: node (pid 4121), 60x16. Use app_wait to see its screen.
app_wait     { "session": "s1", "text": "hello, full screen" }
app_wait     { "session": "s1" }
app_keys     { "session": "s1", "keys": "enter down enter" }
             ╭──────────────────────────────────────────────────────────╮
             │ hello, full screen                                       │
             │ Tab or the arrows move, Enter counts, q quits            │
             │                                                          │
             │  parser                                               1  │
             │  canvas                                               1  │
             │  layout                                               0  │
             ...
             │ 2 presses                                                │
             ╰──────────────────────────────────────────────────────────╯
             -- 60x16 | cursor hidden (last at row 14 col 3) | running
```

- **Keys are the spelling a key binding is written in.** `down`, `enter`,
  `ctrl+c`, `alt+x`, `shift+tab`, `g g` for two presses; it is the grammar
  `bind()` reads, so a binding `'ctrl+x ctrl+s'` is driven by `"ctrl+x ctrl+s"`.
  What is sent is what a terminal would send for each key, given what the program
  asked for. A key that is not one is an error that lists the names.
- **The optional arguments.** `app_start` takes an `env` object laid over the server's own
  environment, and there is no shell: `command` is one program and `args` its arguments, so a
  shell line is `command: "sh"` with `args: ["-c", "..."]`. `app_keys`, `app_type` and
  `app_resize` return once the output has been quiet for `settle_ms` (100 by default, at most
  2000, and `0` returns at once). Every tool that returns the screen as text takes `scrollback`,
  the rows of history to include above it. `app_type` takes `paste: true` to send the text as one
  bracketed paste where the program asked for them, and `app_stop` takes `force: true` to kill
  at once instead of hanging up first. `app_wait` takes `timeout_ms` (5000 by default).
- **The screen is plain cells.** Rows as drawn, trailing blanks cut, then a line
  with the size, the cursor (row then column, from 0), the title and whether the
  program is running. A full-screen app often shows its focus only as a colour, so
  `format: "styled"` adds the runs of cells that are bold, coloured or
  highlighted: `row 5 col 2-57: fg=ansi:7 bg=ansi:4`. `ansi:N` is a palette
  colour and `#rrggbb` a 24-bit one. To judge how a screen _looks_, `app_screen` with
  `format: "png"` answers an image of it at the terminal's own size, drawn by
  `@ttylabs/screenshot` in its default colours and font, with the status line and
  no rows. It is refused above 20,000 cells (200 by 100) and takes no `scrollback`.
- **A program can draw before it reads the keyboard.** `app_wait` for its text and
  then for a quiet moment (`app_wait` with nothing else) before the first key.
  Waiting for `text` is what to do for a program that animates, since it never
  goes quiet; a timeout is a result that says so, not an error.
- **A screen can be answered half drawn.** Output arrives in pieces. No wait answers inside
  a frame marked with synchronized output (DECSET 2026) until it ends, has been open a
  second or the program ends, so a wait whose `timeout_ms` runs out inside such a frame can
  end up to a second late. A sigil app marks every frame if its
  `@ttylabs/sigil` is later than 0.0.3. For an older one, or another program that marks none, wait for text that belongs in the part
  that is missing.
- **A program that ended with "output may be incomplete" on its footer is not one that
  printed nothing.** On macOS a program that writes and exits before the server has read its
  terminal can lose what it wrote, and the screen is then blank or short. The footer and
  `app_stop` say so, and `structuredContent.exit.outputMayBeIncomplete` is `true`; run it
  again, or keep it running for a moment after it prints, as
  `sh -c 'program; s=$?; sleep 1; exit $s'` does: it keeps the program's exit code rather
  than `sleep`'s. Without
  the note the screen is what the pty delivered, which is not a promise on Windows.
- **There is one output stream.** A pty gives a program one terminal, so what it
  wrote to stderr is in the screen with the rest, and `app_stop` returns the
  screen from just before it ended and what it left behind after.

By default it starts **any program the server's user can run**, with the arguments and in
the directory the client names, the way a shell tool does, and an MCP client's own
approval of each tool call is the control. The host can narrow that in the server's
arguments: `sigil mcp --cwd <dir>` holds every session to that directory or inside it,
and `sigil mcp --allow <command>` (repeatable) starts only the commands it names. A
refusal says what is allowed. Neither is a sandbox -- `--allow` limits which program starts and not what it does: a program that was allowed can
still do whatever the user can, `--allow node` still runs `node -e`, and its arguments and environment are the client's
(`NODE_OPTIONS` and `LD_PRELOAD` load code before the program's own first line). The server prints one line on stderr as it starts when an
entry is a common interpreter such as `node` or `sh`; silence is not a promise that the program is closed. Every program is ended
when the client closes its input, when the server gets `SIGTERM`, `SIGINT` or
`SIGHUP`, and when it exits any other way -- a hangup first and a kill for what
ignores it, with the process group of what it started. A server that is itself
killed outright cannot do that; its terminals close with it, and the kernel hangs
up what was on them, which ends a program that does not ignore the hangup.

## Which to use

The `schema` command is already there. Returning data, annotations and prompts
that name their option cost a few properties per command, and they help every
caller that has no terminal: an agent, a CI job, or a script. Add the skill when
agents work in repositories that use your CLI, and the MCP server when you want
an agent to call the commands as tools rather than through a shell.
`sigil mcp` is for the one thing none of them show: what a full-screen app looks
like while it runs.
