# Confirm before a destructive command

A `clean` that asks "Delete 3 files?" on a terminal, goes ahead on `--yes`, and fails with an
instruction rather than hanging where nobody can answer. It also says it is destructive, in the
three places that read it: the `schema` command an agent calls, the generated skill and the MCP
server's tool list.

The code is [`demos/guides/06-confirm.js`](https://github.com/cb1kenobi/sigil/blob/main/demos/guides/06-confirm.js).
Run with no arguments it walks the three runs below; `packages/cli/test/task-guides.test.ts` checks
each of them, and `demos.test.ts` runs the demo.

## Declare what the command does

`destructive`, `idempotent` and `readOnly` are three properties on a command. They say what running
it does, and an agent decides whether to ask before running it on the strength of them, so declare
only what is true. A command that declares none of them says nothing either way:

```js
// demos/guides/06-confirm.js
    clean: {
      desc: 'Delete the build output',
      // what running it does, for an agent reading `schema` and the skill built from it
      destructive: true,
      idempotent: true,
      format: true,
      options: {
        '--yes': { desc: 'Do not ask first' },
      },
```

## Ask, and say which option answers

`confirm()` takes the same `option` and `state` that every prompt does. Where `--yes` was given the
question is not asked and the answer is yes. On a terminal without it, it asks, and `default: false`
makes an Enter alone mean no, because `confirm()` otherwise defaults to yes. Without a terminal and
without it, the run fails with a usage error that names the option to pass:

```js
// demos/guides/06-confirm.js
      async run(state) {
        // `option` names what answers the question where nobody can: without a
        // terminal and without `--yes` this throws a usage error that says to pass it
        const sure = await confirm({
          message: `Delete ${files.length} files?`,
          option: '--yes',
          // an Enter alone is no, where `confirm()` would otherwise take it as yes
          default: false,
          state,
        });
        if (!sure) {
          return { deleted: [] };
        }
        // the deleting is where the command's own work goes
        return { deleted: files };
      },
```

A flag's implied `false` does not answer the prompt, because nobody said it, so a bare `clean` on a
terminal asks and does not read "no `--yes`" as "no". The answer to a refused question is `deleted: []`
and not an error, because declining is the user's choice rather than a failure.

`clean --yes=false` already says no, with nothing more declared. A caller can only say no with `--no-yes` if the command declares it: add `'--no-yes': { desc: 'Decline' }`
beside `'--yes'` and `clean --no-yes` is the user's no, answered without asking. This demo declares
only `--yes`, where `--no-yes` is an undeclared option, and an undeclared `no-` is not read as negation
(see [Undeclared options](parser.md#undeclared-options)), so `clean --no-yes` is the same as a bare
`clean`: the prompt still asks, and with no terminal the run fails with `pass --yes`.

```console
$ node demos/guides/06-confirm.js clean --yes --json
{
  "deleted": [
    "dist/a.mjs",
    "dist/b.mjs",
    "dist/c.mjs"
  ]
}
$ node demos/guides/06-confirm.js clean
Error: Cannot ask "Delete 3 files?" without a terminal; pass --yes
```

The second exits with code `2`, the usage error code `missing-option`, so a script and an agent can
tell a call it got wrong from a command that broke.

## What an agent reads

`schema` is a command of every app, and `schema clean` prints the annotations as the MCP tool hints
an agent already understands, beside the input schema with `--yes` as a boolean:

```console
$ node demos/guides/06-confirm.js schema clean
{
  "commands": [
    {
      "annotations": {
        "destructiveHint": true,
        "idempotentHint": true
      },
      "description": "Delete the build output",
      "inputSchema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false,
        "properties": {
          "yes": {
            "type": "boolean",
            "description": "Do not ask first",
            "default": false
          }
        },
        "type": "object"
      },
      "path": [
        "clean"
      ]
    }
  ],
  "program": "tool"
}
```

An agent that sees `destructiveHint` asks its user before it passes `--yes`, which is the point of
having both: the flag is for a script or a person who has decided, and the hint is how a client knows
when to make somebody decide. [Write for agents](agent-friendly.md) covers the generated skill and the
MCP server over the same declarations.

## The APIs it uses

- [`confirm()`](../README.md#prompts): the prompt, its `option` and its `state`.
- [Write for agents](agent-friendly.md#say-what-running-a-command-does-annotations): the annotations, `schema` and the usage error codes.
- [Output formats](../README.md#output-formats): `format: true` and `--json`.
- [Declaring options](../README.md#declaring-options): `--yes` and the rest.
