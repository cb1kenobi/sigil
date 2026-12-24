# Features: commands, options and arguments that stay off until turned on

A feature is a boolean the app declares, and a command, an option or an argument that names it is **absent** until it is on. Until then it is out of help, out of completion, out of "did you mean" and out of `schema`, and typing it is an error. It is how a half-built command ships in a build and stays off for everyone until somebody turns it on.

This page covers declaring a feature and gating a declaration by it, what decides whether it is on, reading one in code, and settling one at build time. `demos/parser/15-features.js` runs the gates and the list variable.

## Declare a feature and gate by it

Features are declared in the schema's `features`, and a declaration names one with `feature`:

```js
export default {
  name: 'deployer',
  features: {
    newShip: { desc: 'The v2 pipeline' },
    dryRuns: { default: true, desc: 'Say what would happen' },
  },
  commands: {
    ship: {
      feature: 'newShip',
      options: { '--turbo': { desc: 'Skip the checks', feature: 'newShip' } },
      run() {},
    },
  },
};
```

- `feature` is a string literal and never a function, so a build can read it.
- A name is an identifier, a letter, `_` or `$` followed by those and digits.
- A feature is on or off and nothing else.
- Naming one that is not declared is a mistake, and the schema refuses it with [`SIGIL_FEATURE_UNKNOWN`](errors.md#sigil_feature_unknown). The exception is an app built with a feature settled off, which has no declaration of that feature left: there a gate naming a feature nothing declares is closed rather than refused.

Where a feature is not on, the declaration is not registered. With `newShip` off, `deployer ship` is `Unexpected argument "ship"`. An option gated by a feature that is off, on a command that is there, is `Unknown option` even with `allowUnknownOptions` on: it was never an undeclared option, and an app that passed it through would be answering a question the end user cannot see the answer to.

Nothing an end user can read names a feature, and a feature that is on shows exactly as it would with no gate.

A gated parent gates everything under it. A gated `default` command leaves its parent's `run`, or help, to answer (the root's for a bare argv), wherever the gate is written, the command's own module included.

### A routed command

A command module that says `feature` only inside itself is gated once it loads, and until then a routed command is listed. So name the gate where it is read before anything loads, on the placeholder or in the `commands.json` entry:

```json
{ "ship": { "feature": "newShip" } }
```

`sigil check` and `sigil build` warn about a command that is gated only inside its module.

## What decides it

Highest first:

1. **The environment's list**, `DEPLOYER_FEATURES=newShip,-dryRuns`. `name` turns one on, `-name` turns it off, and a name nothing declares is ignored. Nothing else about features is read from the environment.
   - The variable is the schema's `name` upper-cased, with anything that is not an ASCII letter, a digit or `_` turned into `_`, then `_FEATURES`, so `my-deployer` reads `MY_DEPLOYER_FEATURES`.
   - Where there is no `name` it is `SIGIL_FEATURES`, which every sigil app reads, so name the app.
   - `settings: { featuresEnv: 'DEPLOYER_ON' }` chooses another variable, and `false` reads none.
2. **The config** handed to `main({ config })`, at `features.newShip`. That is a `Config`, or anything with a synchronous `get(path)`. A value that is not a boolean is a `CLIError`: a message for the person who wrote the file, with no stack.
3. **The app's own function**, `main({ decideFeatures })`. It is called once before argv is read, and awaited if it is async, so it can ask an account, a remote flag service or a file. It returns an object of booleans. It is not called when the first two have already decided every feature.
4. **The declared `default`**, which is `false` where it is not written.

There is no `--enable-feature`: a flag is for the person running one command, and a feature is for the person shipping the build.

## Read one in code

A read is a call you import. `run()` is not handed an object of features:

```js
import { getFeature, listFeatures, setFeature } from '@ttylabs/sigil';
import { useFeature } from '@ttylabs/sigil/renderer';

getFeature('newShip'); // false, and false for a name nothing declares
setFeature('newShip', true); // for this run, over everything above
listFeatures(); // [{ name, desc, default, value, source }], for a debug screen or a log line
useFeature('newShip').get(); // a read-only signal, which follows the config
```

`setFeature()` changes the answer, not what was already built. Commands and options are registered when the schema is, so `setFeature()` is for a test and for the code that reads `getFeature()`. A feature has to be declared to be set, or the call fails with the same `SIGIL_FEATURE_UNKNOWN`.

## The types, from `@ttylabs/sigil`

| Type                 | What it is                                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `FeatureDeclaration` | one value of `features`: `{ desc, default }`                                                                                     |
| `FeatureName`        | what a `feature` takes: any string, or one of the keys of `FeatureNames` once an app has declared some                           |
| `FeatureNames`       | an empty interface an app fills in by declaration merging, `interface FeatureNames { newShip: true }`, so a typo is a type error |
| `FeatureInfo`        | one entry of `listFeatures()`: `name`, `desc`, `default`, `value` and the `source` that answered                                 |
| `FeatureSource`      | `'settled'`, `'environment'`, `'set'`, `'config'`, `'decided'` or `'default'`                                                    |
| `FeatureConfig`      | what `main({ config })` takes: a `Config`, or anything with a synchronous `get(path)`                                            |
| `FeatureDecider`     | `main({ decideFeatures })`: `(declared) => { [name]: boolean }`, or a promise of one                                             |

To have the compiler check a name, merge the names into `FeatureNames` from the module that declares them:

```ts
declare module '@ttylabs/sigil' {
  interface FeatureNames {
    newShip: true;
  }
}
```

After that `getFeature('newShp')`, `setFeature()`, `useFeature()` and a `feature` property are type errors for a name that is not listed. The value of a key is not read, so write `true`. A `FeatureConfig` may also have a `watch(path, handler)` that returns a function to stop it, as a `Config` does, and a `useFeature()` signal then follows the config as it changes.

## Extensions, the REPL and the reference

- A schema an extension mounts is outside all of this. Its `features` are not read, and a `feature` inside it is neither applied nor refused.
- A command line that a REPL or a completion popup reads is gated by the host's answers. Where there is no host, it is gated by the declared defaults and the list variable.
- `sigil reference` resolves from the declared defaults and prints no feature name.
- The surface snapshot records every declaration with its gate.

## Settle one at build time

A feature the environment can turn on is a runtime feature. `sigil build` and `sigil package` can instead fix one for the life of that build, in `sigil.json`:

```jsonc
{ "features": { "newShip": false, "dryRuns": true } }
```

`--features newShip,-dryRuns` on either command does the same for one build, in the list variable's syntax, merged over the file name by name.

- A settled name is not asked of the environment, the config or `decideFeatures`.
- **Settled on:** a read of it is the constant `true`, its gates are dropped so what they gated is ordinary, and `setFeature()` refuses the name with [`SIGIL_FEATURE_SETTLED`](errors.md#sigil_feature_settled).
- **Settled off:** a command or an argument it gates is deleted, inline `run` included, and a routed command it gates is left out with its subcommands, so its module is not in the bundle. An option it gates is kept only as a spelling that is refused, so the spelling itself ships. A read of it is the constant `false` (write `useFeature('x').get()` where it is asked, since a signal kept in a variable is a constant the bundler cannot drop a branch over), and the name is not in the built app at all, so `setFeature()` of it fails with `SIGIL_FEATURE_UNKNOWN`.
- A name the schema does not declare fails the build, and `sigil check` reports it.

A feature settled off leaves no recognisable reference to itself in what the build writes, for the modules of your own app. Where the build cannot read what such a feature touches, it fails and names the file and the place, rather than leaving the name behind. Import what a feature gates **inside** the branch that reads it, so a settled-off branch takes the module with it:

```ts
if (getFeature('newShip')) {
  const { ship } = await import('./ship-v2.js');
  await ship();
}
```

The `sigil.json` guide says [what the promise is](sigil-json.md#what-the-promise-is) in full, and [what it does not cover](sigil-json.md#what-the-promise-does-not-cover).

## Where next

- [`sigil.json`](sigil-json.md#features) is the reference for the `features` key and the `--features` flag.
- [Errors](errors.md#sigil_feature_invalid) lists the three feature codes and how to fix each.
- [A `commands.json`](parser.md#a-commandsjson) in the parser reference covers what a routed directory's entries say.
