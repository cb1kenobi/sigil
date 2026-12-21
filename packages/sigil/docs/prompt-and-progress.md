# Prompt, show progress, then print a summary or `--json`

A command that asks a question, shows how far it has got, and ends on a summary for a person or on
data for a script, out of one `run()`. It is the shape of an installer, a deploy or a migration, and
the part worth getting right is the same in all of them: what happens when nobody is there to ask.

The code is [`demos/guides/04-prompt-progress.js`](https://github.com/cb1kenobi/sigil/blob/main/demos/guides/04-prompt-progress.js).
Run it with no arguments and it walks the three runs below; `packages/cli/test/demos.test.ts` runs it
and `packages/cli/test/task-guides.test.ts` checks what each run prints.

## The question names the option that answers it

A prompt with no terminal fails instead of waiting for a key that will never come. `option` and
`state` turn that failure into an instruction: where `--set` was given the prompt is skipped and its
value is the answer, and where it was not, and there is no terminal, the run fails saying what to
pass:

```js
// demos/guides/04-prompt-progress.js
      async run(state) {
        // asks on a terminal; where there is none, `--set` is the answer, and a
        // run without it fails saying so, instead of waiting for a key
        const set = await select({
          choices: Object.keys(SETS),
          message: 'Which set?',
          option: '--set',
          state,
        });
        const packages = SETS[set];
```

On a terminal with neither, it asks as it always did. A value from the option's environment variable
or its `default` answers the prompt too. [Write for agents](agent-friendly.md#never-wait-on-a-prompt-name-the-option-that-answers-it)
has the rest of the rule.

## The bar says how far, and goes quiet for data

`createProgress()` takes a total and is ticked once per unit of work. On a terminal it is a bar that
redraws; piped it writes one line every ten percent, which is a log somebody can read. `done()` ends
it on a line that stays:

```js
// demos/guides/04-prompt-progress.js
const bar = createProgress({ text: 'Installing', total: packages.length });
for (const _ of packages) {
  await sleep(60);
  bar.tick();
}
bar.done(`Installed ${packages.length} packages`);
```

When `--json` is given the bar is not drawn at all, because stdout belongs to the data. A spinner for
work of unknown length is `createSpinner()`, which works the same way.

## One answer, two presentations

The command works out one value and returns it. `format: true` is what turns `--json` on, and when it
is given that value is what is printed. The summary is for a person, so it is written only when no
format was selected:

```js
// demos/guides/04-prompt-progress.js
// one answer, whatever was asked for: the summary is for a person, so it
// is skipped when a format was selected and the data is what is printed
if (state.format === undefined) {
  console.log(`${set}: ${packages.join(', ')}`);
}
return { installed: packages, set };
```

Computing a second answer for `--json` is the mistake this shape avoids: the two drift. The three
runs, as the demo walks them:

```console
$ node demos/guides/04-prompt-progress.js install --set core
Installing 0%
Installing 50%
Installing 100%
Installed 2 packages 100%
core: @ttylabs/sigil, @ttylabs/cli
$ node demos/guides/04-prompt-progress.js install --set all --json
{
  "installed": [
    "@ttylabs/sigil",
    "@ttylabs/cli",
    "@ttylabs/mcp",
    "@ttylabs/pty"
  ],
  "set": "all"
}
$ node demos/guides/04-prompt-progress.js install
Error: Cannot ask "Which set?" without a terminal; pass --set <all|core>
```

The last one exits with code `2` and the error code `missing-option`, and with `--json` the same
failure is `{ "error": { "message", "name", "code" } }` on stderr, so a script can tell a call it got
wrong from a command that broke.

## The APIs it uses

- [`select()`](../README.md#prompts): the prompt, its `option` and its `state`.
- [`createProgress()`](../README.md#progress): the bar, and what it writes where there is no terminal.
- [Output formats](../README.md#output-formats): `format: true`, `--json`, and what `run()` returns.
- [Declaring commands](../README.md#declaring-commands): the schema this is declared in.
