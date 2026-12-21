# Keep settings in a config file

`tool settings list`, `get` and `set`, over a JSON file in the user's config directory. The file is
one layer of a config stack, a schema says what each setting is and what it is when nobody has said,
and a value the schema refuses is never written.

The code is [`demos/guides/05-settings.js`](https://github.com/cb1kenobi/sigil/blob/main/demos/guides/05-settings.js).
Run with no arguments it walks the four runs below against a temporary directory it removes
afterward, so it never touches a real config; `packages/cli/test/task-guides.test.ts` runs them as
separate processes and reads the file back.

## A schema, and a file

The schema is keyed by dotted path and written in the parser's own type vocabulary, so `int` and
`choices` mean here what they mean on an option. `env` lets a variable beat every file for one run:

```js
// demos/guides/05-settings.js
/** What can be set, and what each setting is when nobody has said. */
const schema = {
  'editor.tabWidth': { type: 'int', default: 2, env: 'TOOL_TAB_WIDTH' },
  'editor.theme': { type: 'string', choices: ['light', 'dark'], default: 'light' },
};

/** The user's file, which is the layer a `set` writes to. */
const file = () =>
  process.env.TOOL_CONFIG || configHome('tool', 'config.json') || join(homedir(), '.tool.json');

const loadConfig = () => createConfig({ layers: [{ name: 'user', store: json(file()) }], schema });
```

`configHome()` is where the platform keeps a user's config, and it answers `undefined` where it has
none, so the demo falls back to a file in the home directory. The demo's `TOOL_CONFIG` is the
override a test or a user can reach for. `json()` reads a `.json` as JSONC and edits what it writes
in place, so a comment somebody left in the file survives a `set`.

Layers are listed bottom first and the last one is on top, so a system file under a user file is
`[{ name: 'system', readOnly: true, store: json('/etc/tool/config.json') }, { name: 'user', ... }]`.
Nothing in `main()` reads config for you: an option is what a user typed for one run, and a setting
persists, so how the two mix is the app's. `argv.port ?? config.get('server.port')` is the whole of it.

## Read, and write one layer

`get()` answers from the merged view, `set()` writes into one layer in memory, and `save()` persists
it. An app that sets and exits without saving loses the write:

```js
// demos/guides/05-settings.js
        set: {
          desc: 'Change a setting, in the user file',
          args: ['<key>', '<value>'],
          format: true,
          async run({ argv, format }) {
            const config = await loadConfig();
            // the schema checks it: a value outside `choices`, or one the type rejects,
            // throws here with the key and what was wrong, and nothing is written
            config.set(argv.key, argv.value);
            await config.save();
            if (format === undefined) {
              console.log(`${argv.key} = ${config.get(argv.key)}`);
            }
            return { key: argv.key, value: config.get(argv.key) };
          },
        },
```

The value comes in from argv as a string, and the schema coerces it, so `settings set
editor.tabWidth 4` stores the number `4`. `format: true` is how `--json` is turned on, as in
[Prompt, show progress, then print a summary](prompt-and-progress.md).

## The four runs

```console
$ node demos/guides/05-settings.js settings list
{
  "editor": {
    "tabWidth": 2,
    "theme": "light"
  }
}
```

Nothing is configured, so every value is the schema's default. After `settings set editor.theme dark`
the next run reads it back from the file, and `settings get editor.theme --json` answers
`{ "key": "editor.theme", "value": "dark" }`. A value outside the choices is refused, and the file
is left alone:

```console
$ node demos/guides/05-settings.js settings set editor.theme mauve
Error: Invalid value for "editor.theme" in user: Invalid value "mauve" for setting "editor.theme"
```

## The APIs it uses

- [`createConfig()`, `json()` and `object()`](../README.md#sigilconfig): the stack of layers, the schema and the stores.
- [`configHome()`](../README.md#sigilpaths): where the platform keeps a user's config.
- [Config files](../README.md#config-files): layers, the merge, `set()` and `save()`, and what core does not do.
- [Output formats](../README.md#output-formats): `format: true` and `--json`.
