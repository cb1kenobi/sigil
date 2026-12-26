# Errors

This guide lists the coded errors that sigil raises when an app misuses its signals, its renderer, its templates, its elements or its styles, and says what each one means and how to fix it.

A coded error is one that the person building the app reads, never the person running it. Its message starts with a code in square brackets and ends with a link to this file. Between the two, when the error is raised while a component is running, is a line saying which one:

```
TypeError: [SIGIL_ASYNC_EFFECT] An effect may not be async: tracking stops at the first await, so nothing read after it is a dependency
in <App> > <Item> > effect
See node_modules/@ttylabs/sigil/docs/errors.md#sigil_async_effect
```

The `in` line is the components the code was running under, outermost first, and ends with `effect` where one of the last component's own effects was running: here the effect `<Item>` created. A component that an effect builds shows as the component alone. An unnamed component function shows as `<anonymous>`, so name the functions you write as components and the path reads. The line is left out when no component is running, such as an error raised from a bare `effect()` or at start-up, and in an app that uses `@ttylabs/sigil/signals` without the renderer. A path longer than twelve components keeps the twelve nearest and starts with `...`. A computed has no place in the path: an error raised in a computed that an effect read says `effect`. A component in an app `sigil build` compiled is in it too. The framework's own components (`For`, `Show`, `Panel` and the rest) keep their names in the package that ships, so they read as written wherever you load it unbundled, in tests and in an app run from source. `sigil build` minifies the whole bundle, the framework included, so in a built app every name in the line is the minifier's; a built app prints a crash as one generic line, so nobody reads it there.

The code is also on the error as `err.code`, with the same spelling, and the error keeps the class it always had: a `TypeError` is still a `TypeError`. Every code starts with `SIGIL_`, which keeps it apart from Node's own `ENOENT` and `ERR_INVALID_ARG_TYPE`, and from the lower-case codes of a `UsageError`. The section for a code is the heading with the code's name, lower-cased, so `SIGIL_ASYNC_EFFECT` is `#sigil_async_effect`.

Nothing a user types gets a code. `Missing value for option --port` and `Unknown option` are for the person running the program, and a link to a file in `node_modules` would mean nothing to them. An app that `sigil build` built prints an error that `main()` catches as one generic line, so its users never see a code or a path there. An error thrown inside an `effect()` outside `runApp()` is reported by the effect error handler, which follows the same rule inside a `main()` call: the one generic line in a built app, with the whole error in `DEBUG=sigil:error`, and the whole message from source or in a script that never called `main()`. `setErrorHandler()` replaces it.

This page covers the signals and the renderer; after them, the invalid declarations the parser finds while a schema is built: a command, an option, an argument or a setting that is wrong; after those, templates, elements and styles; and last the size a layout is given. Other developer errors are plain messages for now and will get codes of their own.

## SIGIL_APP_CASCADE_UNAVAILABLE

App.cascade was read before the app built one, or in an app that never started.

`app.cascade` is the app's stylesheet cascade. `runApp()` builds it before it runs the component, so a component body and everything after it can read it. It is missing in two cases, and the message says which: the read came from code that runs before the app got that far, or `runApp()` refused to start because there was no terminal and so never built one.

**Fix.** Read `app.cascade` from the component or later. For an app that may not have started, check `app.running` first, or run it on a terminal; in a test, hand `runApp()` a testing terminal.

```js
const app = runApp(root); // no terminal: refused, and there is no cascade
app.cascade; // throws
if (app.running) app.cascade.add(extraSheet); // guarded
```

## SIGIL_APP_VIEW_UNAVAILABLE

App.view was read when no renderer exists.

`app.view` is the app's renderer. It is there while the app runs and while the component is mounting, but not inside the component body itself, not in an app that failed to start, and not in an app that refused to start without a terminal. The message says which.

**Fix.** Read `app.view` in `onMount()` or later, and check `app.running` when the app may not have started.

```js
runApp(() => {
  const app = useApp();
  // app.view throws here: the component is still being built
  onMount(() => console.log(app.view)); // fine
  return box();
});
```

## SIGIL_APP_WITHOUT_INPUT

useApp() found an app that has no input router.

`useApp()` answers an `App` whose `input` is an `InputRouter`, so that a component body can register a key without guarding. `runApp()` always provides one: an app that refused to start never runs a component, and one that started has built its router first. This is raised when something else provided `AppContext` with an app of its own and left `input` out, rather than letting the missing router surface as a `TypeError` on `undefined` somewhere later.

**Fix.** Give the app you provide an `input`, or run the component under `runApp()`. A component that can work without a router reads `AppContext` and checks.

```js
provideContext(AppContext, { exit() {} }, () => useApp()); // refused: no input
runApp(() => {
  const app = useApp(); // fine: runApp() built the router
  return box();
});
```

## SIGIL_ASYNC_EFFECT

An effect body may not be async.

An effect tracks the signals it reads while its body runs. An `async` body returns at its first `await`, and everything read after that point is read by something else, so it is not a dependency and the effect never re-runs for it. The returned promise would also be taken for the effect's cleanup, which fails one run later than the mistake.

**Fix.** Read every signal before the first `await`, or move the asynchronous work out of the effect. `resource()` is built for a value that is loaded from a signal.

```js
// refused: the read of `id` after the await is not tracked
effect(async () => {
  const data = await load();
  show(id.get(), data);
});

// fine: read first, then await
effect(() => {
  const key = id.get();
  load().then((data) => show(key, data));
});
```

## SIGIL_BARE_EFFECT_IN_COMPONENT

A bare effect() or resource() was made in a component body.

`effect()` and `resource()` from `@ttylabs/sigil/signals` have no owner: each lives until the disposer it returned is called. A component's body runs again every time it is built, and nothing ends what it made when it goes, so a bare one made there keeps running against a tree that is no longer on screen. The renderer's `createEffect()` and `createResource()` belong to the component that made them and end with it.

The check is for the call of the component function itself, while it runs. It does not apply to an effect's own body, whether on its first run or a later one, where an effect made is that effect's child and ends with it. Nor does it apply to a callback that runs after the body has returned, such as `onMount()`, a key handler or a timer, which is not in a body.

**Fix.** Use `createEffect()` or `createResource()` from `@ttylabs/sigil/renderer`. Where an effect really should outlive the component, wrap the call in `unowned()` from `@ttylabs/sigil/signals` and keep the disposer: what is made inside it is yours to end. `runWithOwner()` opts out the same way, but it does not make a bare `effect()` owned: only `createEffect()` and `onCleanup()` made inside it belong to the owner you give it, so a bare effect made there is yours to end too. A component that no owner is running, such as one called outside `render()` and `createRoot()`, is not checked.

```js
import { createEffect } from '@ttylabs/sigil/renderer';
import { effect, unowned } from '@ttylabs/sigil/signals';

function Clock() {
  effect(() => tick()); // refused: nothing would end it
  createEffect(() => tick()); // fine: ends with Clock
  const stop = unowned(() => effect(() => tick())); // fine: yours to end, so keep `stop`
  return box();
}
```

## SIGIL_COMPUTED_CYCLE

A computed read itself.

A `Computed` that reads itself, directly or through other computeds, has no value to answer with: its value would depend on its own value.

**Fix.** Break the loop. Either the computed does not need to read itself, or what it reads is a `State` that something else updates.

```js
const total = new Signal.Computed(() => total.get() + 1);
total.get(); // refused
```

## SIGIL_COMPUTED_TOO_DEEP

A chain of computeds was too deep to read in one go.

Reading a computed evaluates the ones it depends on first, each inside the one above, and a chain of many thousands of links runs the JavaScript stack out before the first read finishes. Nothing is cached when that happens, so reading the same end again fails again. Reading it from inside a computed or an effect that caught the error is refused for the same reason.

**Fix.** Read the chain in steps, from the bottom up, outside any computed or effect, so that each step finds the one under it already cached. Then read the end. Better still, avoid a chain of that length; a loop over an array of states is flatter than a computed per element.

## SIGIL_COMPUTED_WRITE

A computed wrote to a signal.

A computed is a pure function of what it reads, and a write from inside one would make its answer depend on when it was last evaluated.

**Fix.** Move the write to an effect, or to the code that caused the change. If the value is derived, make it a `Computed` of its own.

```js
const doubled = new Signal.Computed(() => {
  other.set(count.get()); // refused
  return count.get() * 2;
});
```

## SIGIL_EFFECTS_UNSETTLED

Effects kept re-running and did not settle.

Effects run in passes: one writes a signal another reads, and the other runs again. After 100 passes in one flush, or 100 flushes chained one after another, sigil stops and reports this instead of looping forever. This one reaches the effect error handler (`setErrorHandler()`) and is delivered rather than thrown.

**Fix.** Find the two effects, or the two scopes, where each writes what the other reads, and break the cycle: derive one of the values with a `Computed`, or only write when the value changed.

```js
effect(() => b.set(a.get() + 1));
effect(() => a.set(b.get() + 1)); // each makes the other run again
```

## SIGIL_NOTIFY_READ

A watcher notify callback read a signal.

The callback of a `Signal.subtle.Watcher` runs in the middle of a write, while the graph is half updated, so reading a signal there could see a value that is about to change.

**Fix.** Do not read in the callback. Schedule the work and do it afterwards: the callback's job is to say that something changed, and `effect()` already does that for you. If you use a `Watcher` directly, collect what to do in the callback and read after it returns.

```js
const watcher = new Signal.subtle.Watcher(() => {
  count.get(); // refused
});
```

## SIGIL_NOTIFY_WRITE

A watcher notify callback wrote a signal.

The same rule as for reading, and for the same reason: a write from inside the callback starts a second propagation inside the first.

**Fix.** Do not write in the callback. Queue the write, for instance with `queueMicrotask()`, or do it from an effect.

## SIGIL_SHEET_TWO_ROLES

One stylesheet was given as both the theme and an app sheet.

The cascade finds a sheet by identity. If the same object is both the theme and one of the app's sheets, replacing the theme would swap it out of both places.

**Fix.** Give each role its own sheet. Parse the sheet twice, or hand the theme over as source text and keep the app's sheets separate.

```js
const sheet = parseTheme('.row { color: red }');
runApp(app, { theme: sheet, sheets: [sheet] }); // refused
```

## SIGIL_THEME_CASCADE_OPTION

setTheme() cannot swap the theme of a cascade the app was handed.

When `runApp()` is given a `cascade`, the app did not build it and cannot know which of its sheets is the theme.

**Fix.** Swap the sheet on the cascade yourself, with `app.cascade.replace(old, next)`, or do not pass a `cascade` and let the app build it.

## SIGIL_THEME_ORIGIN

A theme must be a stylesheet at origin "theme".

A sheet that is a theme is drawn under the app's own sheets, and a sheet records which of those it is. A sheet that `parseStylesheet()` made is an app sheet.

**Fix.** Make the theme with `parseTheme(css)`, or pass the source text and let sigil parse it.

```js
runApp(app, { theme: parseStylesheet(css) }); // refused: origin is "app"
runApp(app, { theme: parseTheme(css) }); // fine
runApp(app, { theme: css }); // also fine
```

## SIGIL_USE_APP_OUTSIDE_APP

useApp() was called outside runApp().

`useApp()` answers the app that is running the component. Outside `runApp()` there is none, and answering `undefined` would leave every caller to guard against it.

**Fix.** Call it in a component body that `runApp()` runs. A component that can work without an app reads `AppContext` instead, which is `undefined` there.

```js
const app = useApp(); // refused: nothing is running this
runApp(() => {
  const app = useApp(); // fine
  return box();
});
```

## SIGIL_ARGUMENT_INVALID

An argument declaration was malformed.

An argument is declared as a name string (`'<file>'`, `'[out]'`, `'<files...>'`) or as an object with a `name`. This is raised when there is no name, when the name does not read as one, when a declaration is neither a string nor an object, or when an argument that is not the last is variadic: a `...` argument takes every remaining value, so nothing declared after it could be given one.

**Fix.** Give each argument a name in the form the message quotes, and move a variadic argument to the end of the list.

```js
args: ['<files...>', '<out>']; // refused: <out> could never be given a value
args: ['<out>', '<files...>']; // fine
```

## SIGIL_COMMANDS_MANIFEST_INVALID

A commands.json was malformed.

A routed directory may hold a `commands.json` (or `commands.jsonc`, never both) that describes its routes by name. The message names the file and the entry. It is raised when the file is not JSON or JSONC (the syntax error is the `cause`, and the message is English even in an app that ships a translation catalog), when it is not an object, when an entry is not an object, when `desc`, `hidden`, `default` or `alias` is the wrong kind, or when a directory holds both spellings of the file.

**Fix.** Make the file valid JSON or JSONC, an object keyed by route name, each entry an object with the properties the message names, and keep one of the two files.

```json
{
  "deploy": { "desc": "Ship it", "alias": ["d"], "hidden": false }
}
```

## SIGIL_COMMAND_MODULE_UNUSABLE

A command module could not be found, loaded or read as a command.

A command is a module at a `path`, a `load` function, a directory of routes or a package, and sigil reads it when argv matches the command. This is raised when the file is not there, when importing it threw (the original error is the `cause`), when a path is neither a module nor a directory holding routes, when a directory is missing, when a package has no usable `main` or `exports` an unreadable `package.json` or a `name` in it that is not a string, and when the module's default export is not a plain object.

**Fix.** Read the message for the path, then the `cause` for why. A command module's default export is the command: an object, not `null`, an array or a function.

```js
// build.js
export default { desc: 'Build it', run() {} }; // fine
export default 'build'; // refused
```

## SIGIL_COMMAND_NAME_INVALID

A command name or alias was empty, malformed or one a route cannot have.

A command's name and aliases are words typed at a prompt. This is raised for an empty name, for a name string that holds no name, for an alias that holds whitespace, a `,` or a leading `!` or `@`, or is empty, and for a route whose file, directory or package name would be read as one of those, and for a directory called `index`, which is the name of a directory's own command and would leave everything inside it unreachable, or a package whose `package.json` name is `index` or `@scope/index`, which would register a second command by that name, or an alias spelled `index`: a route is named exactly as the file system names it, with none of a name string's syntax. The key an extension is declared under, and each alias in its declaration, is held to the same rule, and for the same reason.

**Fix.** Rename the file or directory (a directory called `index` is renamed to what its commands are for; a package called `index` gets another `name`, or none, in its `package.json`; an alias of `index`, in a declaration or a `commands.json`, is spelled another way), or declare the command with a `name`. For an extension, change the key it is declared under, which is the name it is mounted as. To alias or hide a route, use `commands.json` rather than the file name.

```js
commands: { 'build, b': './build.js' } // fine: a name string
// commands/build, b.js is refused: a route name has no name string syntax
```

## SIGIL_COMMAND_NAME_TAKEN

Two commands, or two files for one command, claimed the same name.

Registering a command that would leave a sibling with no spelling that reaches it is refused rather than letting the later one win. It is raised when an alias is a sibling's name, when a loaded module renames its command onto a sibling's name, when a routed directory holds two entries for one command (`config.js` beside `config/`, or a `.ts` beside a `.js`), when it holds more than one `index` module, and when an `index` module gives a path to a second file for a command the directory already has.

**Fix.** Rename one of the two, remove the alias, or delete the stale file. The message names both.

```js
commands: { ship: {}, other: { alias: 'ship' } }; // refused: nothing could reach "ship"
```

## SIGIL_CONTRADICTORY_DECLARATION

A declaration combined properties that contradict each other.

Each of these asks for two things with no right answer to pick between, so it is refused where the schema is built rather than resolved silently: a command with `path` and `run`, `load` and `run`, or `load` and `path`; a command with inline arguments in its name and an `args` list; `readOnly` and `destructive` together; a command with `passthrough` and `args`, `options`, `commands` or `format`; a `subcommandLoaded` replacement that names a `path` or `load`; an option that is a flag with a value type, a counter that takes a value or collects (`multiple`), or a hint ending in `...`; or a choice that the declared `type` can never produce (`choices: ['1']` on an `int`, where the value is the number `1`) -- on an option, an argument or a config setting -- unless the option or argument has a `transform`, the type is `auto` or `json`, or a `default` that is not a string reaches it.

**Fix.** Keep the one the message says you meant. For a choice, write it as the value the type produces (`choices: [1, 2]` on an `int`), or change the type. An option never takes several values in one use: use `multiple` for repeated uses and a variadic argument for a list of loose values.

```js
{ name: 'build', path: './build.js', run() {} } // refused: the module is the command
{ options: { '--tag <t...>': 'Tags' } } // refused: use multiple: true
```

## SIGIL_DATA_TYPE_UNSUPPORTED

A declaration named a data type sigil does not have.

An option's or argument's `type` is one of the names sigil coerces: `auto`, `bool`, `date`, `int`, `json`, `number`, `string` and `yesno`, and an option that is a flag may also be `count`.

**Fix.** Use a type that exists. `integer` and `boolean` are the two usually typed: they are `int` and `bool`.

```js
{ format: '--port <n>', type: 'integer' } // refused
{ format: '--port <n>', type: 'int' } // fine
```

## SIGIL_DECLARATION_LOCKED

A property of an initialized declaration was assigned.

Once `init*()` has built a command, an option or an argument, the properties it read once to build the spellings, the destination and the environment fallbacks are fixed, and so are the `args`, `commands` and `options` containers. Assigning to one would only appear to reconfigure it.

**Fix.** Change a command through the registries a hook is handed: declare another option and add it with `options.add()`, push an argument with `args.push('[entry]')`, or add a command with `await commands.add({ name: 'go', run() {} })`. Each takes a declaration, and builds it. `choices`, `default`, `multiple`, `required`, `transform` and `type` stay editable.

```js
hooks: {
  init({ cmd }) {
    cmd.options = {}; // refused
  }
}
```

## SIGIL_DECLARATION_TYPE

A declaration property had a value of the wrong kind.

This is the common one: the message says `Expected <property> to be <a kind>` (or, for `run` and `load`, `Invalid run function`) and names the command, option, argument or hook. It covers every property of a schema, command, option or argument that must be a string, a boolean, an array, an object or a function and was not, such as `hooks`, `run`, `load`, `hidden`, `default`, `alias`, `choices`, `complete`, `transform`, `env`, `desc` (and what a description function returns), `group`, `args`, `commands`, `options`, a help section title, a help section (a `help` hook's object, and its `args`), and `topicSeparator`.

**Fix.** Give the property the kind the message names. A `desc` is a string or a function returning one, and a hook is one function, not a list of them.

```js
const refused = { hooks: { afterRun: [log] } }; // a hook is one function
const alsoRefused = { hooks: [] }; // and `hooks` is an object of them, not a list
const stillRefused = { hooks: new Map() }; // a plain object: no class instance, no `Map`, no hook on a prototype
const fine = { hooks: { afterRun: log } };
```

## SIGIL_DEFAULT_COMMAND_CONFLICT

Two sibling commands were both the default.

`default` means the command is implied when argv names none. Two siblings cannot both be it, and picking one would pick it by registration order, which for a directory of modules is the file system's order. This is also raised for two entries marked `default` in one `commands.json`.

**Fix.** Remove `default` from one of them.

```js
commands: { build: { default: true }, test: { default: true } } // refused
```

## SIGIL_DEFAULT_COMMAND_CYCLE

Default commands led back to themselves.

A default command may itself have a default subcommand, and that one another, but a chain that arrives at a command already in it would never end.

**Fix.** Remove `default` from one command in the chain the message prints.

## SIGIL_DEFAULT_INVALID

A default was a value its own declaration refuses.

A `default` is the app's own, so a mistake in it is a mistake in the schema and is not the usage error that the same value from argv would be. It is raised when a string `default` is not a value its `type` takes (`default: 'black'` on a flag, `default: 'x'` on an `int`; the original error is the `cause`), and when a `default` is not one of the `choices`.

**Fix.** Make the default a value of the declared type, and one of the `choices`.

```js
{ format: '--mode <m>', choices: ['fast', 'safe'], default: 'quick' } // refused
```

## SIGIL_FEATURE_INVALID

A feature was declared, named or answered with something that is not one.

A feature is a boolean the schema declares in `features`, with a name that is an identifier (a letter, `_` or `$`, then those and digits) and an object holding an optional `desc` string and an optional `default` that is `true` or `false`. This is raised when `features` is not an object of those, when a declaration's `feature` is not the name of one, when `decideFeatures` answers something that is not an object of booleans, and when `setFeature()` is given anything but `true` or `false`. A feature has two states, because a value with more is ordinary config. [Feature flags](features.md#declare-a-feature-and-gate-by-it) shows a declaration.

**Fix.** Declare each feature as `{ desc, default }`, write `feature: 'name'` with the name as a string, and answer `true` or `false`.

```js
features: { newDeploy: { desc: 'The v2 pipeline', default: 'no' } } // refused: a default is true or false
```

## SIGIL_FEATURE_SETTLED

A feature this build settled was set at run time.

`sigil build` and `sigil package` can settle a feature, with `"features": { "newDeploy": false }` in `sigil.json` or `--features newDeploy,-legacyAuth`. A settled feature is fixed for the life of that build, so what the list variable, the config and `decideFeatures` say about it is not asked, and `setFeature()` refuses it with this error. A feature nobody settled is still a runtime one; see [Settle one at build time](features.md#settle-one-at-build-time).

**Fix.** Do not call `setFeature()` for a settled name, or leave the name out of `sigil.json` and `--features` so the build does not settle it. `getFeature()` answers the settled value.

```js
setFeature('newDeploy', true); // refused in a build that settled newDeploy
```

## SIGIL_FEATURE_UNKNOWN

A declaration or a call named a feature the schema does not declare.

A command, an option or an argument is gated by `feature: 'name'`, and `setFeature('name', value)` writes one, and each has to name a feature in the schema's `features`. Reading one is more forgiving: `getFeature('name')` answers `false` for a name nothing declares, because a built app may have removed the feature. A built app that had a feature settled off is more forgiving still, since it has no declaration of that feature left: a gate that names one it does not declare is closed there rather than refused, which is what a gate on the feature that was removed has to be. A build that settled nothing off keeps the error. [Feature flags](features.md#read-one-in-code) has the calls.

**Fix.** Declare the feature, or correct the name -- the message quotes it and says what carried it.

```js
features: { newDeploy: {} },
commands: { deploy2: { feature: 'newDeplyo', run() {} } } // refused: no such feature
```

## SIGIL_FOREIGN_INTERNAL

An object built by another copy of sigil was handed to this one.

An extension is built against a copy of `@ttylabs/sigil` of its own, and an app that mounts it runs its own. A command or an option is built by one copy and read by the same one, and the state it carries is kept under a key that is different in each. It is raised when a command or an option that the extension's copy built reaches the app's registry: typically a hook of the extension that reached into the parser state of its own copy and added what it found there.

It is raised the other way round as well: a prompt that names an `option` (`select({ option, state })`), and the command catalog, read the parse they are handed, and a parse another copy built cannot be read by this one. The message says `This prompt was handed a parse that another copy of sigil built`. It happens where a package that serves the app, such as `@ttylabs/mcp`, resolved a second `@ttylabs/sigil` and ran the app's command through it, or where an extension's prompt is handed the state of the app that mounted it.

**Fix.** Hand the registry the declaration, and let the app build it. A command is added the same way, with `commands.add()`, or declared in the extension's schema under `commands`. For a prompt or a catalog, make the code that builds the parse and the code that reads it resolve one copy of `@ttylabs/sigil`: `npm ls @ttylabs/sigil` lists what is installed, and a package that takes the runtime as a peer shares the app's when the versions agree. In an extension, do not pass `option` and `state` to a prompt unless the extension is built with the `sigil.shared` form, which is how it runs on the host's copy ("Sharing the host's runtime" in the extensions guide).

```js
hooks: {
  init: async ({ options }) => {
    await options.add(builtByTheExtensionsCopy); // refused: it holds that copy's state
    await options.add({ format: '--region <r>' }); // fine: the app builds it
  },
}
```

## SIGIL_HELP_HOOK_RECURSION

A help hook asked for the help it was contributing to.

A command's `help` hook adds sections to the screen sigil is drawing for that command. It is raised when the hook, or something it calls, asks sigil to draw the help for the same command again: the screen would need the hook's sections to be complete before the hook had finished. Only a hook asking for its own render is refused: the same command's help asked for from outside the hook, including while the hook is still waiting on something, is rendered as usual.

**Fix.** Do not call `resolveHelp()` from the hook. To read the generated screen, use `Command.help`, which is handed to a command that wants it.

```js
hooks: {
  help: ({ state }) => resolveHelp(state);
} // refused: it asks for itself
hooks: {
  help: ({ sections }) => sections.add({ title: 'Extra', options: { '--x': 'X' } });
} // fine
```

## SIGIL_OPTION_FORMAT_INVALID

An option's format, name or alias was malformed.

An option is declared by a format string such as `'-p, --port <n>'` or `'--no-color'`. This is raised for an empty or non-string format, a part that is none of a long name, a short name, a hint or a bare name (`-ws`, `---triple`), a format with no name in it, and an alias that is not a short or long spelling.

**Fix.** Write each part as one of `-x`, `--name`, `<hint>`, `[hint]` or a bare word.

```js
options: { '-ws': 'refused: a short name is one letter' }
```

## SIGIL_OPTION_SPELLING_TAKEN

Two options in one command declared the same spelling.

Each of an option's spellings, long or short, must reach it alone. The one allowed overlap is a flag and its `--no-` twin, which share a destination.

**Fix.** Rename or drop one of the two. The message quotes both formats.

```js
options: { '-v, --verbose': 'Say more', '-v, --version': 'Print it' } // refused: -v
```

## SIGIL_OUTPUT_FORMAT_INVALID

An output format was declared or written wrongly.

A command opts into output formats with `format`, and the schema adds its own with `formats`. This is raised when a serializer answered with something that is not a string (a promise from an `async` function included: a serializer is synchronous, because the error path uses it too), and when `formats` is not an object of names and functions, a name is empty or holds a control character, a command's `format` is not `true`, `false` or a non-empty list of names, a command names a format the app does not provide, or a command declares `format` and also every spelling that would select one.

**Fix.** Declare `formats` as an object literal of functions, list only formats it holds, free `--format` or `--json` on a command that presents formats, and make a serializer return a string.

```js
formats: { yaml: toYaml } // a function of the value
commands: { list: { format: ['yaml'], run() {} } }
```

## SIGIL_OUTPUT_LOSSY

A command returned a value that JSON cannot write faithfully.

The built-in `json` format writes what `run()` returned. It refuses what `JSON.stringify` would silently change or fail on, and names where in the value it was: a `bigint`, a function or symbol or `undefined` (which JSON drops from an object and writes as `null` in an array), `NaN` and the infinities (written as `null`), and an object with no JSON form, such as a `Map`, a `Set` or an `Error` (written as `{}`).

**Fix.** Return plain data: convert the value where the message says, or write a serializer of your own with `formats` for a value that needs one.

```js
run: () => ({ size: 10n }); // refused: JSON has no bigint
run: () => ({ size: String(10n) }); // fine
```

## SIGIL_OUTPUT_NO_DATA

A command that declares a format returned nothing to present.

A command that declares `format` hands what `run()` returns to a serializer when the user selects one, so it has to return the data it presents. It is raised when the command returned `undefined`.

**Fix.** Return the data from `run()`, drawing on stderr or leaving the drawing to the serializer, or drop `format` from a command that has nothing to return.

```js
list: { format: true, run() { console.error('listing'); } } // refused: nothing returned
list: { format: true, run: () => ({ items }) } // fine
```

## SIGIL_REGISTRY_ENTRY_INVALID

A registry was handed something that is not a declaration.

A hook changes a command through the registries it is handed, and each takes a declaration: `commands.add()` and `options.add()` an object, `args.push()` a name string or an object. It is raised when what was handed over is not an object at all, such as `null` from a lookup that found nothing, or a name where a declaration was meant. An argument that is the wrong kind of value is `SIGIL_ARGUMENT_INVALID`, and what is wrong _inside_ a declaration has the code of the property that is wrong.

**Fix.** Pass a declaration.

```js
hooks: {
  init: async ({ commands }) => {
    await commands.add(null); // refused
    await commands.add('go'); // refused: a name is not a declaration
    await commands.add({ name: 'go', run() {} }); // fine
  },
}
```

## SIGIL_SETTINGS_INVALID

A settings value was not one sigil accepts.

`settings` on the schema, and the `settings` given to `main()`, must be objects, `crashes` is `'message'` or `'stack'`, and `featuresEnv` is `false` or the name of an environment variable. A typo in `crashes` would print stacks to the people running a built app, so it is refused.

**Fix.** Pass an object and a value from the message.

```js
const refused = { settings: { crashes: 'messages' } };
const fine = { settings: { crashes: 'message' } };
```

## SIGIL_CASCADE_SHEET_MISSING

A stylesheet that is not in the cascade was replaced.

`cascade.replace(old, next)` swaps one sheet for another in place. It is refused when `old` is not in the cascade, because adding `next` instead would hide a caller that has lost track of which sheet it put in.

**Fix.** Pass the sheet object that was added, not a copy and not one parsed from the same text. If the sheet may have been removed, check before replacing, or use `add()`.

```js
const cascade = new Cascade();
cascade.add(sheet);
cascade.replace(parseStylesheet(css), next); // refused: that is a different sheet
cascade.replace(sheet, next); // fine
```

## SIGIL_ELEMENT_TREE

An element was put where the tree does not allow it.

Three moves are refused: an element inside itself or one of its own descendants, the root of a tree inside another element, and `insertBefore()` with a sibling that is not a child of the element. Each is checked before anything moves, so the tree is as it was after the error.

**Fix.** Build the tree so that a parent never ends up under its own child, and name a `before` that is a child of the element you are inserting into. A root is not moved into another element: build the other tree around it instead.

```js
const parent = box();
parent.insertBefore(parent, undefined); // refused: an element cannot contain itself
parent.insertBefore(child, stranger); // refused: `stranger` is not a child of `parent`
```

## SIGIL_FOCUS_MOVES_UNSETTLED

onMove listeners kept moving the focus and did not settle.

`input.focus.current.onMove()` calls a listener for every move of the focus. A listener that moves the focus makes a move of its own, which every listener is told in turn, and when two listeners hand the focus to each other that goes on for ever. sigil gives up when the move to one element has been announced a hundred times in one go, drops the moves still waiting, and raises this error.

**Fix.** Make the listeners agree. A listener that moves the focus should do it for one reason and then stop, usually by checking where the focus already is. The usual cycle is two listeners that each send the focus back.

```js
input.focus.current.onMove((_, next) => next === first && input.focus.focus(second));
input.focus.current.onMove((_, next) => next === second && input.focus.focus(first)); // a cycle
```

## SIGIL_FOCUS_UNSETTLED

Focus kept moving and did not settle.

Each `onFocusChange` handler is told when its element gains or loses the focus. A handler that moves the focus elsewhere causes another announcement, and when two handlers hand it to each other that goes on for ever. sigil gives up when one element has been told a hundred times in one move, forgets what each element was last told, and raises this error.

**Fix.** Make the handlers agree. A handler that moves the focus should do it for one reason and then stop, usually by checking where the focus already is. The usual cycle is two elements that each send the focus to the other.

```js
first.onFocusChange = (_, focused) => focused && input.focus.focus(second);
second.onFocusChange = (_, focused) => focused && input.focus.focus(first); // a cycle
```

## SIGIL_NO_CHILDREN

A child was put inside an element that cannot hold one.

Only a `box` holds children. A `text` is its words and a `raw` paints its own cells, so a child has nowhere to go. In a template this is an element inside `<text>`, or any child of `<raw>`.

**Fix.** Put the element beside the text rather than inside it, in a `box` that holds both. For text that changes, use a function that returns a string.

```js
ui`<text>Hello ${box()}</text>`; // refused: an element cannot go inside <text>
ui`<box><text>Hello</text>${box()}</box>`; // fine
```

## SIGIL_OWNED_HOOK

A component was given a hook that it sets itself.

A component that spreads its `props` into its host element and then sets a handler of its own, such as `onKey`, would replace the caller's handler without a word. So a component refuses, where it validates, the handlers it sets, and the message names both the component and the handler.

**Fix.** Put the handler on an element around the component, where nothing replaces it. Where the component has an option for the same purpose, such as `onPress`, use that.

```js
Button({ label: 'Save', props: { onKey } }); // refused: Button sets onKey itself
box({ onKey }, Button({ label: 'Save' })); // fine
```

## SIGIL_PROP_HANDLER

A handler prop is not one of the seven.

An element takes seven handlers, spelled `onKey`, `onMouse`, `onPaste`, `onFocusChange`, `onScroll`, `onResize` and `onLayout`. A near miss (`onkey`, `on-key`) and any other `on...` name is refused: a function under it would be taken for a value to compute and called with no arguments while the template builds.

**Fix.** Use the spelling the message names. An event no element has, such as `onClick`, has no replacement under that name: `onKey` and `onMouse` are the input an element can take.

```js
ui`<box on-key=${fn} />`; // refused: write onKey
ui`<box onClick=${fn} />`; // refused: no element has this event
ui`<box onKey=${fn} />`; // fine
```

## SIGIL_PROP_UNKNOWN

An element was given a prop it does not take.

A prop that is a style property, a reserved name (`class`, `id`, `key`, the focus props), a handler, `ref`, or an option of the element's own is read. Any other name would go to the cascade, which refuses an unknown one only when the first frame draws. A template refuses it where it is written, and so does `sigil build`. A link goes on a `<text>`, the words it covers, so `href` on a `<box>` or a `<raw>` is refused too.

**Fix.** Spell the prop as the message says, or remove it. A style property that does not exist is [SIGIL_STYLE_UNKNOWN_PROPERTY](#sigil_style_unknown_property) where a stylesheet or a style object names it.

```js
ui`<box padddding="1" />`; // refused: <box> has no prop `padddding`
ui`<box padding="1" />`; // fine
ui`<box href="https://example.com" />`; // refused: a link goes on a <text>
```

## SIGIL_PROP_VALUE

A prop was given a value it cannot take.

A handler and `ref` take a function. A `<raw>` needs a `measure` and a `paint` function, and its `tracked` is a flag read once, when the element is built. An `href` may not hold a control character, because one would end the link early and let the rest of the text reach the terminal as commands.

**Fix.** Pass what the message says. A function under a style prop is a thunk that follows a signal, but a handler is the function itself and is never called to produce a value.

```js
ui`<box onKey="x" />`; // refused: `onKey` takes a function
ui`<raw tracked="false" measure=${m} paint=${p} />`; // refused: a string is not a flag
ui`<raw tracked=${false} measure=${m} paint=${p} />`; // fine
```

## SIGIL_SELECTOR_SYNTAX

A selector did not parse.

A selector is a comma-separated list of compounds (`box.card > text:first-child`), and the parser says what it was looking for and the characters at which it stopped. A selector inside a stylesheet reports the line of the rule too.

**Fix.** Read the message for the character it stopped at. The usual causes are a dangling `.` or `#`, an unclosed `:not(...)`, a combinator with nothing after it, and a pseudo-class with the wrong argument.

```js
parseStylesheet('.card > { color: red }'); // refused: expected an element type, a class, an id, or *
parseStylesheet('.card > text { color: red }'); // fine
```

## SIGIL_SET_STATE_FOCUS

setState() was asked to set a focus state that is not its to set.

`focus-within` is reported and never set: an element is in it while it or a descendant holds the focus. And `focus` is written only by the input router, so that a move is announced once and in order; writing it while a move or an announcement is in progress would put two orders in one tree.

**Fix.** Move the focus with the router, `input.focus.focus(element)`, and let `focus-within` follow.

```js
element.setState('focus-within'); // refused: it is reported, never set
input.focus.focus(element); // fine
```

## SIGIL_STYLE_UNKNOWN_PROPERTY

A style property does not exist.

Every declaration is checked against the table of properties and shorthands, in either spelling and any case. A name that is in neither is refused rather than ignored, so a misspelling does not quietly draw nothing.

**Fix.** Spell the property as the table does (`padding`, `font-weight`, `border-color`). A prop on a template element is [SIGIL_PROP_UNKNOWN](#sigil_prop_unknown) instead.

```js
parseStylesheet('.a { colour: red }'); // refused: Unknown property "colour"
parseStylesheet('.a { color: red }'); // fine
```

## SIGIL_STYLE_VALUE

A style value could not be read.

A declaration's value is read by the parser for its property: a colour, a length, a time, a keyword, an easing, or a shorthand with its parts. The message names the property, quotes the value and says what it expected. In a stylesheet the line is in the message too.

**Fix.** Write a value of the kind the message expects. A terminal has no fractional cell, so a length is a whole number of cells, and there is no weight between bold and dim.

```js
parseStylesheet('.a { color: nonsense }'); // refused: Invalid colour "nonsense"
parseStylesheet('.a { color: red }'); // fine
```

## SIGIL_STYLESHEET_SYNTAX

A stylesheet did not parse.

The text of a stylesheet is read for its structure: rules and their braces, comments, `@media`, `@keyframes`, `@layer`, and the declarations in each. The message says which line and what was missing or unexpected. A media query that cannot be read is reported here too.

**Fix.** Go to the line in the message and look for an unclosed `{` or comment, a declaration with no `:`, a missing value, or an at-rule sigil does not have. The layers are fixed, and they are `base`, `components` and `utilities`.

```js
parseStylesheet('.a { color: red'); // refused: unclosed rule
parseStylesheet('.a { color }'); // refused: expected "property: value"
parseStylesheet('.a { color: red }'); // fine
```

## SIGIL_TEMPLATE_ROOT

A template did not have exactly one element at its root.

A template produces one node, and so does a component. There is no fragment: a transparent node would have to be transparent to layout, to `:nth-child()` and to paint order, which are three different meanings of "not there". A root that is not an element is the same mistake.

**Fix.** Wrap the group in a `<box>` and give it the layout the group would have had.

```js
ui`<text>a</text><text>b</text>`; // refused: this one produced 2
ui`<box><text>a</text><text>b</text></box>`; // fine
```

## SIGIL_TEMPLATE_SYNTAX

A ui template did not parse.

The `ui` tag reads its markup the way a build does. A template that cannot be read is refused when the tag runs, and by `sigil build` and `sigil check` before then. The message says what it expected and where.

**Fix.** Read what the message expected: a closing tag, a quote, a name after `<`. A component is interpolated rather than named, because the tag has no scope to look a name up in, and the whole value of an attribute is one interpolation or none.

```js
ui`<box><text>hi</box>`; // refused: <text> is closed by </box>
ui`<Panel />`; // refused: names a component, and the tag has no scope for it
ui`<${Panel} />`; // fine: a component is interpolated
```

## SIGIL_TEMPLATE_UNKNOWN_ELEMENT

A template named an element type that does not exist.

A template names three host types, `<box>`, `<text>` and `<raw>`, and nothing else. A component is interpolated into the template, not named in it.

**Fix.** Use one of the three, or interpolate the component function.

```js
ui`<widget />`; // refused: Unknown element <widget>
ui`<${Widget} />`; // fine, when Widget is a component
```

## SIGIL_LAYOUT_SIZE

A layout was given a size that is not a whole number of cells.

`layoutTree()` and `measureSubtree()` lay out in whole cells, so a width, and a height where there is one, is a whole number, `0` or more. `-1` and `NaN` are no room at all, `10.5` is half a cell that cannot be drawn, and `Infinity` is "no limit", which leaving the height out already says. The message names the argument that was wrong: `availableWidth` or `availableHeight` for `measureSubtree()`, and `opts.width` or `opts.height` for `layoutTree()`. A size that is `0` is allowed: a screen no cells wide is a size.

**Fix.** Round a computed size to a whole number first, with `Math.floor()` for a width that must not be exceeded. Leave `height` out where there is none, and pass a large width for "as wide as it likes".

```js
measureSubtree(node, 10.5); // refused: availableWidth of 10.5
measureSubtree(node, Math.floor(10.5)); // fine
layoutTree(node, { width: 80, height: Infinity }); // refused: opts.height of Infinity
layoutTree(node, { width: 80 }); // fine: as tall as it needs
```
