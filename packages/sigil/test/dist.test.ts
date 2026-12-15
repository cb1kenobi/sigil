import { dist, graphBytes, shippedModules, staticBuiltins, staticGraph } from './static-graph.js';
import { tempDir } from './temp.js';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

/**
 * What ships, read as bytes.
 *
 * Everything else in this suite tests `src/`, which is the right default: `dist/`
 * is what the bundler made of it and testing the bundler is not this project's
 * job. This file is the exception, because one property of the output cannot be
 * seen from the source at all -- the minifier constant-folds
 * `String.fromCharCode(0x1b)` back into a raw byte, so the care `src/ansi/codes.ts`
 * takes is undone somewhere nobody was looking.
 *
 * Reads `dist/`, so it needs a build first, which is what `pnpm test` does and
 * what `@ttylabs/cli`'s tests already require.
 *
 * The check that no shipped file carries a raw control character is not here:
 * it is `should ship no raw control character` in
 * `packages/cli/test/cli.test.ts`, which reads every package's `dist/` with one
 * definition of the rule. What stays is the half only this package has.
 */

const execFileAsync = promisify(execFile);

/**
 * The limit of a test case that spawns a plain `node` over `dist/` and has it import
 * entries, which is 10 s by default and was not enough for the 130 entries on a cold
 * macOS runner (SIG-1221, CI run 49430328742).
 */
const ENTRIES_TEST = 60_000;

/**
 * One `tsc` over every published declaration entry (SIG-1233).
 *
 * The default is 10s, and a check that imported each entry on its own timed out
 * on CI's macOS runners. This is one compiler run; 60s is the room the
 * entry-import tests already take (`ENTRIES_TEST`) when the runner is loaded.
 */
const DECLARATIONS_TEST = 60_000;

describe('the shipped bundles', () => {
  const files = shippedModules();

  it('should have been built', () => {
    // a missing `dist/` is a build that did not run, not a passing test
    expect(files.length, `no bundles in ${dist}; run \`pnpm build\``).toBeGreaterThan(0);
  });

  it('should still spell the escapes it needs', () => {
    // the other half of it: escaping them must not have taken them away. The
    // styler cannot work without an `ESC`, and a build that dropped one would
    // pass the control-character check in `packages/cli/test/cli.test.ts` by
    // being wrong
    const ansi = readFileSync(join(dist, 'ansi.mjs'), 'utf8');
    const imported = shippedModules()
      .map((name) => readFileSync(join(dist, name), 'utf8'))
      .join('');

    expect(ansi.length).toBeGreaterThan(0);
    expect(imported).toMatch(/\\x1B/i);
  });
});

/**
 * `"sideEffects": false`, and the one module-scope effect it has to survive.
 *
 * The field tells an app's bundler that a shipped file whose exports go unused
 * can be dropped whole. Exactly one module in `src/` does anything at import
 * beyond building its own values: `style/shorthand.ts` ends with
 * `registerShorthandLookup(shorthandLonghands)`, which fills a hook in
 * `style/properties.ts` so that `transition-property: padding` can expand a
 * shorthand -- `properties.ts` cannot import `shorthand.ts`, which imports it.
 * Dropping that file would leave the hook answering `undefined` and the parse
 * would throw `no such property` on a name that is one.
 *
 * It is safe because the two modules ship in one file, so nothing can keep the
 * reader and drop the registration: a bundler drops a file, never half of one,
 * and a call that writes a binding something kept reads is never shaken out of
 * a file that stays. That is a fact about how tsdown chunked the build rather
 * than about the source, so it is asserted here rather than assumed.
 */
describe('what "sideEffects": false relies on', () => {
  const manifest = JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')
  ) as { sideEffects?: unknown };

  /** The shipped file holding a string only the given module writes. */
  function holding(marker: string): string[] {
    return shippedModules().filter((name) =>
      readFileSync(join(dist, name), 'utf8').includes(marker)
    );
  }

  it('should declare the package free of import-time effects', () => {
    expect(manifest.sideEffects).toBe(false);
  });

  it('should ship the shorthand registration in the file that reads it', () => {
    // `parseTransitionProperty()` in properties.ts, and `expandShorthand()` in
    // shorthand.ts, the module whose last statement is the registration. The
    // call itself has no marker that survives minification -- both names in it
    // are mangled -- so this asks for the module it ends, which a bundler
    // never splits across files. More than one reader is a stale `dist/` a
    // cached build left chunks in, which is still fine as long as each one
    // carries the registrar beside it
    const reader = holding('Invalid transition-property');
    const registrar = holding('is not a shorthand');

    expect(reader.length).toBeGreaterThan(0);
    expect(registrar).toStrictEqual(reader);
  });
});

/**
 * What grapheme segmentation looks like in a shipped chunk.
 *
 * The `granularity` the one `Intl.Segmenter` in the package is constructed with,
 * which is a string literal rather than a name -- so the minifier keeps it, where
 * `graphemes` and `Segmenter` are a local and a global it is free to rename. The
 * same reason the mouse markers are an exported name and a mode sequence.
 */
const SEGMENTATION = 'grapheme';

/**
 * The chunk the root entry reaches `parse()` through.
 *
 * A hashed name rather than an entry, because the parser is behind an
 * `await import()` -- which is the whole reason it is off the root entry's
 * graph -- so it has to be read out of the specifier rather than named.
 *
 * The **whole static graph** rather than `index.mjs` alone, because which chunk
 * holds the `import()` is rolldown's to decide and it moves: a second entry
 * sharing code with the root one puts `main()` in a shared chunk, so the
 * specifier went from `index.mjs` to a `src-*.mjs` the day `./testing` landed.
 * What this has to find is the deferral, and that is a property of the graph
 * rather than of one file -- the entry staying small is what the size ceiling
 * below is for, and 18.5 kB of parser joining it blows straight through that.
 *
 * @returns The chunk's file name.
 */
function parseChunk(): string {
  for (const name of staticGraph('index.mjs')) {
    const m = readFileSync(join(dist, name), 'utf8').match(
      /import\(`?\.\/(parse-[^`")]+\.mjs)`?\)/
    );

    if (m) {
      return m[1] as string;
    }
  }

  return expect.fail('the root entry no longer reaches parse() through a dynamic import');
}

/**
 * The chunk the `completion` command reaches the emitters through.
 *
 * A hashed name for `parseChunk()`'s reason: the printer is behind an
 * `await import()`, which is the whole point, so it is read out of the
 * specifier. The parse chunk is where the `import()` is, because that is where
 * the command's `run` lives.
 *
 * @returns The chunk's file name.
 */
function printerChunk(): string {
  for (const name of staticGraph(parseChunk())) {
    const m = readFileSync(join(dist, name), 'utf8').match(
      /import\(`?\.\/(completion-[^`")]+\.mjs)`?\)/
    );

    if (m) {
      return m[1] as string;
    }
  }

  return expect.fail('the completion command no longer reaches the emitters dynamically');
}

describe('what importing the package costs', () => {
  /**
   * Names only a component's implementation defines.
   *
   * Class names would not do: `FRAMEWORK_CSS` carries `.sigil-spinner` and
   * every one of its siblings, and that sheet is on the help path because help
   * is themed -- so a search for the *vocabulary* finds the theme and reports
   * the whole component set as loaded when none of it is.
   */
  // one per component, because the presence half below is what stops the absence
  // half going vacuous -- so a component added without a name here is one whose
  // absence from the root entry is pinned by nothing it can be renamed out of.
  // `ScrollBox` was missing for the same reason `createTypewriter` was: the list
  // is not derived from anything, so it is a list somebody has to add to
  const IMPLEMENTATIONS = [
    'createSpinner',
    'createProgress',
    'createMultiProgress',
    'clockView',
    'createTypewriter',
    'largeTextView',
    'createDecrypt',
    'mountLive',
    'PromptError',
    'renderBar',
    'ScrollBox',
    'describeCollapsible',
    'describeTabs',
    'createPager',
    'tableView',
    'enableDebugOverlay',
    'openModal',
    'TextField',
    'showToast',
    'attachTooltip',
    'openMenuSession',
    'menubarControl',
    'Dropdown',
    'markdownView',
    'qrcodeView',
    'commandPalette',
    'noteView',
    'Panel',
    'paneControl',
    'logView',
    'barChartView',
    'taskLog',
    'calendarView',
    'ruleView',
    'paginatorView',
    'outlineView',
    'filePicker',
    'selectRow',
    'treeView',
    'imageView',
    'describeSlider',
  ];

  /** The bundles in a graph that define any of them. */
  const carriers = (graph: Set<string>, symbol: string): string[] =>
    [...graph].filter((name) => readFileSync(join(dist, name), 'utf8').includes(symbol));

  it.each(IMPLEMENTATIONS)('should not load %s to import the package', (symbol) => {
    // `src/index.ts` exports `main`, `command`, `options` and the error
    // handling, and nothing else -- so a CLI that prints one line pays 4 KB
    // rather than the 124 KB the component set comes to. It is true by
    // omission, which is exactly the kind of thing that stops being true when
    // somebody adds `export * from './components/index.js'` for convenience
    // and nothing says so.
    expect(carriers(staticGraph('index.mjs'), symbol)).toEqual([]);
  });

  it.each(IMPLEMENTATIONS)('should load %s to import the components', (symbol) => {
    // the other half, and it is not decoration: a test that only asserts a
    // symbol is absent passes forever the day the symbol is renamed, and
    // would then be pinning nothing at all
    expect(carriers(staticGraph('components.mjs'), symbol)).not.toEqual([]);
  });

  // `runCommand` among them, which the first version left out: it is the export
  // an app actually imports, and dropping it from the barrel while leaving the
  // module reachable kept the presence half green. Which is this file's own rule
  // about an absence-only test, applied to the one name that matters most
  it.each(['runCommand', 'runOnTerminal', 'createTestTerminal', 'already running'])(
    'should not load %s to import the package',
    (symbol) => {
      // the measurement that decided where the testing helpers live. A subpath
      // of the runtime rather than a package of its own -- which is the version
      // skew argument `sigil add` already records, since `runCommand()` has to
      // run the app's *own* `main()` -- and the cost of that is the question a
      // subpath raises: it is permanent public surface on the package every app
      // depends on at run time.
      //
      // It is zero. Nothing on the root entry's graph imports it, so the graph
      // was 7,532 B over the same six modules it was before the testing subpath
      // landed -- 21 B *less*, which is a shared chunk boundary moving and is
      // noise. That figure is a measurement of **that** change rather than of
      // the tree: the entry is **11,991 B** today, which `afterRun`, the quiet
      // axis, output formats and this branch each moved in turn, and a review round caught this
      // sentence claiming the old one in the present tense -- so it is written
      // as of the merge rather than as a standing fact, which is what the
      // instruction further down means. `testing.mjs` is 48,740 B
      // over fifteen modules and is paid only by a module that asks for it,
      // which is a test file -- the same figure src/testing/AGENTS.md records,
      // because two comments disagreeing about one measurement leave a later
      // reader with no way to tell which was measured.
      //
      // An exported name and a string literal, which survive minification where
      // a name that is only ever called does not
      expect(carriers(staticGraph('index.mjs'), symbol)).toEqual([]);
    }
  );

  it.each(['runCommand', 'runOnTerminal', 'createTestTerminal', 'already running'])(
    'should load %s to import the testing helpers',
    (symbol) => {
      // the other half, and it is not decoration: a test that only asserts an
      // absence passes forever the day the symbol is renamed
      expect(carriers(staticGraph('testing.mjs'), symbol)).not.toEqual([]);
    }
  );

  // Two exported names and two string literals, which is this file's own rule
  // rather than a preference: a name that is only ever *called* is one the
  // minifier renames, so it is in no bundle at all and the absence half passes
  // while saying nothing. `mergeLayers` was the first spelling and is exactly
  // that -- it failed the presence half immediately, which is what the presence
  // half is for.
  //
  // The pair is the one SIG-148 asked for in as many words: "nothing in
  // `main()` or `parse()` loads or accepts a config, and a test that says so"
  const CONFIG_MARKERS = [
    'createConfigSync',
    'isWritableStore',
    'Unsafe config key',
    'No writable config layer',
  ];

  it.each(CONFIG_MARKERS)('should not load %s to import the package', (symbol) => {
    // **Core does not load config, and does not accept one either.** Options
    // and config settings are separate and the app decides how to mix them,
    // which is the opposite call from `--help`, `--version` and `completion`:
    // those three the framework can answer identically for every app, and
    // this it cannot -- the ecosystem does not even agree on what the flag is
    // called.
    expect(carriers(staticGraph('index.mjs'), symbol)).toEqual([]);
  });

  it.each(CONFIG_MARKERS)('should load %s to import the config module', (symbol) => {
    // the other half, for the reason every pair above gives
    expect(carriers(staticGraph('config.mjs'), symbol)).not.toEqual([]);
  });

  // Every one of them a **string literal**, which is this file's own rule
  // arriving a second time: `parseArgv` and `initOption` were the first two
  // spellings and are names the minifier renames, so they are in no bundle at
  // all -- measured, `grep -l` over every `dist/*.mjs` finds neither. Both
  // absence halves therefore passed while saying nothing, which is the
  // `mergeLayers` disease one block up, in the test written right after it.
  //
  // One per parser area rather than one, because a parser module can come in as
  // a chunk of its own: measured, `export { initArg } from
  // '../parser/argument/init-arg.js'` in the config barrel adds an
  // `init-arg-*.mjs` and pulls the parse chunk in not at all, so a marker set
  // keyed on `parse`'s own literals cannot see it
  const PARSER_MARKERS = ['Unknown option', 'Expected command', 'Invalid argument', 'Usage:'];

  it.each(PARSER_MARKERS)('should not reach %s to import the config module', (symbol) => {
    // which the packaging measurement assumed and is now a property rather
    // than a coincidence: a config module usable by an app that does not use
    // sigil's parser is a better module than one wired into it
    expect(carriers(staticGraph('config.mjs'), symbol), symbol).toEqual([]);
  });

  it.each(PARSER_MARKERS)(
    'should have %s somewhere in dist, so the absence means something',
    (symbol) => {
      // the presence half, for the reason the pair above gives: an absence over a
      // marker that is in no bundle is an assertion that cannot fail
      expect(
        shippedModules().filter((name) => readFileSync(join(dist, name), 'utf8').includes(symbol)),
        symbol
      ).not.toEqual([]);
    }
  );

  it('should reach exactly the fifteen modules the measurement names', () => {
    // the markers say what it must not reach and this says it reaches nothing
    // else at all, which is the only form that catches a parser module arriving
    // as a chunk of its own under a name nothing here could have predicted.
    // Fifteen: the entry, `paths.mjs`, `i18n.mjs`, and the `transform`, `debug`,
    // `env-value`, `mkdir-owner-sync`, `atomic`, `array-index`, `jsonc`,
    // `timer`, `error-message`, `escape-controls`, `sleep-sync` and `cli-error` chunks --
    // which is the module list the byte figure below is over, so the two
    // cannot come apart.
    // `mkdir-owner-sync` is the write half's: `save()` creates the directory it
    // writes into, which is the "apply the parent directory's owner under sudo"
    // rule the update cache already reads.
    //
    // It was seven until SIG-151, and the eighth is a chunk boundary rather
    // than a module: `completion/installer.ts` writes a completion script with
    // `writeAtomic()` -- a second *caller* rather than a second writer, which
    // is what keeps the symlink and the chown out of a second resolver -- so
    // `atomic.ts` is shared and rolldown splits it out of this entry instead of
    // inlining it. Measured at 38,101 B over seven before and 38,239 over
    // eight after: 138 bytes of preamble for the sharing.
    //
    // The ninth is the same shape again, from SIG-242: `isArrayIndex()` is one
    // definition now where the output formats and the YAML store each had a
    // spelling, and `format.ts` is on the root entry's graph, so the module is
    // shared and split out. Measured at 38,280 B over eight before and 38,672
    // over nine after, the rest of the difference being the store kit's text
    // half; the root entry went from 12,269 B over seven to 12,326 over eight.
    //
    // The tenth is the same shape a third time, from SIG-324: a routed
    // directory's `commands.json` is read with `parseJsonc()`, so the JSONC
    // reader is shared with `routes.ts` and split out of this entry rather than
    // inlined. Measured at 39,576 B over ten after; the root entry did not move,
    // since it reaches the parser only through a dynamic import.
    //
    // The eleventh is the same shape a fourth time, from SIG-366: the watcher's
    // debounce is clamped to `MAX_TIMER_DELAY`, which the input router, the
    // testing helpers, the clock and the toast share, so the 31-byte constant is
    // a chunk of its own. Measured at 39,646 B over eleven after.
    //
    // The twelfth is the same shape a fifth time, from SIG-343: the i18n
    // catalog loader logs what a loader rejected with through `errorMessage()`,
    // a leaf the signals graph, the components and the error handler share, so
    // it is split out rather than inlined. Measured at 41,258 B over twelve
    // after, and the leaf is 296 B of it.
    //
    // The thirteenth is the same shape a sixth time, from SIG-412: the
    // coercions and the JSONC reader escape the control characters in a value
    // they echo with `escapeControls()`, which the parser's messages, the PNG
    // encoder and the error handler share, so it is split out rather than
    // inlined. Measured at 41,561 B over thirteen after, and the leaf is 144 B
    // of it.
    //
    // The fourteenth is the same shape a seventh time, from SIG-741: the blocking
    // sleep `renameWithRetrySync()` backs off with was written out in three places --
    // here, in `renderer/app.ts` and in the REPL's history lock -- and is one
    // `sleepSync()` now, so `atomic.ts` and the other two share it and rolldown
    // splits it out rather than inlining it. The leaf is 90 B and imports nothing;
    // the graph measured 44,280 B over fourteen after. The sharing adds the leaf's 90 B and
    // a few bytes of import preamble and nothing else: the 2.7 kB since the 41,561 B
    // above is ordinary growth in the modules the entry already had. The root entry does not reach it, and the
    // other two sites sit in graphs whose module counts this file does not pin.
    //
    // The fifteenth is the same shape an eighth time, from SIG-602: the config
    // readers throw `CLIError` for a file that will not parse or read, and the
    // error handler, the parser and the output subpath all ask whether an error is
    // one, so it is a leaf of its own and not a copy in each. It is 356 B and
    // imports nothing.
    expect([...staticGraph('config.mjs')].sort()).toHaveLength(15);
  });

  it('should cost a module rather than a component', () => {
    const graph = staticGraph('config.mjs');
    const bytes = graphBytes(graph);

    // 38,239 B over eight modules, of which 9,880 B over six is what it starts
    // from: `paths.mjs`, `i18n.mjs`, the `transform` and `debug` chunks, the
    // 66-byte `env-value` chunk the parser shares, and the 525-byte
    // `mkdir-owner-sync` one the update cache shares. The eighth is the atomic
    // write, which SIG-151's installer now shares. The graph is 3.19x the root
    // entry's 11,991 B and a sixth of `components.mjs`'s 245,744 B over 29 --
    // all three measured the same way, which is the only comparison that means
    // anything. It read 38,064 B and 5.06x until a review round measured both:
    // this graph is unchanged by `afterRun` and was already 37 bytes out, and
    // the root entry moved under the ratio. It was 20,649 B over six before the write half, so the span
    // writer, the atomic write and the representability check are about 11.5 KB
    // between them; 32,523 B before the store kit, which is the 102 bytes that
    // costs; and 32,625 B before the watcher, which is 5,439 B and **no new
    // module** -- the entry already reached `debug` through `i18n`. Read
    // again after every change that moves it -- a figure only a re-run can
    // confirm is the stale snapshot this file warns about, and review round 2
    // caught this one carrying the pre-store-kit number while the line below
    // said it must agree with src/config/AGENTS.md. A running tally of how many
    // times is a second such figure, and the two copies of it had drifted to
    // five here and six there, so what is kept is the instruction and not the
    // count.
    //
    // A ceiling rather than a measurement, about 2.4x over what it is, so that
    // ordinary growth never touches it and pulling the parser or the renderer
    // onto it does. The **measured** figure is here and in src/config/AGENTS.md
    // and nowhere else, for the reason the root entry's is: two comments
    // disagreeing about one measurement leave a later reader with no way to
    // tell which was measured. The README carries a rounded "about 44 kB over
    // fourteen modules" for an app author deciding whether to import it, which
    // is a different statement and names the same fourteen
    expect(bytes, `${[...graph].join(', ')}`).toBeLessThan(48 * 1024);
  });

  it('should keep the output subpath to node:fs, and let the root entry have it without the terminal', () => {
    // SIG-538 and SIG-542: `main()` guards its streams and writes its own output
    // whole, so the root entry imports `output.mjs` -- and it has to be a module
    // that is only that. `isStreamGone()` was the terminal's, and importing it
    // from there would have put the terminal, the wrapper and the width tables
    // on every app's entry for a three-line predicate
    const graph = staticGraph('output.mjs');

    // and the two leaves it is allowed, which import nothing: `CLIError`, which the
    // cut-off write throws (SIG-602), and the reader of the running call's slot
    // (SIG-905). Both are shared with the error handler and the signals entry, and
    // not copies here
    expect([...graph].filter((name) => !/^(?:cli-error|run-slot)-[\w-]+\.mjs$/.test(name))).toEqual(
      ['output.mjs']
    );
    expect(staticBuiltins(graph)).toEqual(['node:fs']);
    expect(graphBytes(graph)).toBeLessThan(4 * 1024);

    const root = staticGraph('index.mjs');
    expect(root.has('output.mjs')).toBe(true);
    expect([...root].filter((name) => /^(?:terminal|wrap|width)\b/.test(name))).toEqual([]);
    // the other direction, so a renamed chunk fails here rather than passing the
    // absence above forever: the terminal reads the same predicate from it
    expect(staticGraph('terminal.mjs').has('output.mjs')).toBe(true);
  });

  it('should keep the signals entry off the output module, and off node:fs', () => {
    // SIG-905: the default effect error handler asks a `main()` call's slot what a
    // crash prints, and it asks through the leaf that holds the slot's key -- not
    // through `output.ts`, which would put `node:fs` and the write helpers in an
    // entry that has nothing to write but one line
    const graph = staticGraph('signals.mjs');

    expect([...graph].some((name) => /^output\b/.test(name))).toBe(false);
    expect([...graph].some((name) => name.startsWith('run-slot-'))).toBe(true);
    expect(staticBuiltins(graph)).toEqual([]);
  });

  it('should keep the root entry small enough to be worth it', () => {
    const graph = staticGraph('index.mjs');
    const bytes = graphBytes(graph);

    // a ceiling rather than a measurement -- it sits about 1.7x over the 11.7 KB
    // this is today, so ordinary growth never touches it and pulling a
    // rendering path onto the entry blows straight through it. It said 7.5 KB
    // and 2.7x until `afterRun` added 459 B of hook walk and firing to the
    // entry, which a review round caught here as readily as in
    // src/parser/AGENTS.md -- which is the argument for the figure living in
    // two places and no more.
    //
    // 3,825 B of it is SIG-142's output formats, and it is on the entry for one
    // reason: `errorHandler()` serializes an error in the selected format, so
    // the 3,160 B `format` chunk is reachable from the error path every app has.
    // Carrying the resolved serializer on `ParseState` instead would take the
    // chunk off this graph entirely and was weighed and refused -- a name is
    // what a reader, a hook and a test want on the state, and `formatFor()` is
    // deterministic given the schema, so resolving it twice cannot drift.
    //
    // 1,615 B of that chunk is the **loss refusal**, which two review rounds
    // are what bought: `json` walks what it was handed and refuses a value
    // `JSON.stringify` would silently rewrite, so a command returning a `Map`
    // of results no longer pipes `{}`. It cannot be deferred for the reason the
    // rest of the chunk cannot -- `renderError()` is synchronous by design, so
    // there is no `await import()` available on the path that reaches it -- and
    // the trade is 2.3 KB on every app's entry against losing somebody's data
    // without saying so.
    //
    // 4.1 KB of that was the entry before i18n; the 2.2 KB `i18n.mjs` is the
    // tag, the plural and the locale resolution, and it is here because
    // `main()` resolves a locale before `parse()` can throw. Splitting the
    // resolution into a module `main()` imports only when the schema declares
    // `locales` would give about 1.5 KB of it back, and is not done: nothing
    // measures a 1.5 KB module, and it would cost an internal/public split of
    // one barrel. That is the shape to reach for if this ever gets tight.
    //
    // 21,385 B over twelve modules as of SIG-711, from 17,911 over twelve: the
    // 3,474 B is `splitWords()`, `wordAt()` and `quoteWord()`, which the decision
    // put on the root entry rather than behind a subpath of their own. That
    // crossed the 20 KiB this was, and the 17,911 it was measured against had
    // already left under 2.6 KiB of it, so the ceiling moved to 26 KiB -- about
    // 1.2x of the new figure, and still a long way under what a rendering path
    // costs, which is what it is here to catch.
    //
    // 26,658 B over seventeen modules as of SIG-602, which raised the ceiling to
    // 28 KiB. About 3 KB of that is the crash renderer: `errorHandler()` prints a
    // styled stack from source, `renderError()` is synchronous so it cannot be
    // imported when needed, and it is on every app's error path whether built or
    // not. It measured 33,154 B before it stopped using the styler -- two styles
    // and a color decision are written out, which keeps `ansi/index`, `style` and
    // `strip` off this graph; only the 1,182 B `color-support`, the 868 B `codes`
    // and the 356 B `cli-error` come with it.
    //
    // 28,708 B over twenty-one modules as of SIG-903, from 28,233 over twenty
    // (measured with `staticGraph()` on both sides of the change), which raised
    // the ceiling to 30 KiB. The 475 B is what coding the parser's schema errors
    // costs: the 355 B `diagnostic` module the root entry now reaches, and a code
    // beside each `throw`. The titles are not in it, since the table is imported
    // as a type only.
    //
    // 31,000 B over twenty-three modules as of SIG-1009, from 30,689 (measured with
    // `staticGraph()` on both sides), which raised the ceiling to 32 KiB: the
    // extension mount was already 31 B under 30 KiB when it arrived. The 311 B is what
    // handing a mounted extension the host's locale costs the entry -- the question
    // `loadCatalog()` and `setLocale()` keep, the context the mount builds, and the
    // call an extension's own function makes -- all of it in `i18n.mjs`, which the
    // entry already reaches, so no module was added.
    //
    // 31,281 B over twenty-three modules as of SIG-1037, from 31,000, under the ceiling
    // SIG-1009 set. The 281 B is the brand `loadCommand()` asks of a failed import -- a
    // `WeakSet`, `markAsyncModuleError()` and `isAsyncModuleError()` in
    // `import-module.ts` -- which cannot sit in the chunk a single executable loads,
    // because it is asked on every app's path.
    expect(bytes, `${[...graph].join(', ')}`).toBeLessThan(32 * 1024);
  });

  it('should not drag grapheme segmentation in to suggest a command', () => {
    // SIG-143 gave the parser a reason to want `fuzzyMatch()`, which lives
    // beside `highlightRuns()` -- and that one is the only thing in that file
    // that reaches for `graphemes()`. Measured both ways: importing
    // `components/fuzzy.js` from the parser puts `width`, `strip` and `codes`
    // on the parse chunk's graph and takes it from 38.8 KB to 43.5 KB, because
    // rolldown does not shake the segmentation back out of a shared chunk. So
    // `fuzzyMatch()` moved to `src/util/fuzzy.ts`, which is the move `seeded()`
    // already made to `src/util/random.ts` and for the same reason.
    //
    // Keyed on the symbol rather than on the chunk's name, and that is this
    // file's own rule rather than a preference: a name filter asserted empty
    // passes forever the day the chunk is renamed, which is what the pair above
    // is written about. `SEGMENTATION` is the `granularity` the one
    // `Intl.Segmenter` in the package is built with, so it is a string literal
    // the minifier keeps and is named for exactly what is being refused
    expect(carriers(staticGraph(parseChunk()), SEGMENTATION)).toEqual([]);
  });

  it('should still reach it to draw, which is the half a rename would fail', () => {
    // the other half, for the reason the component pair gives: an absence on
    // its own pins nothing once the marker stops existing, and help draws text,
    // so it is where the segmentation legitimately is
    expect(carriers(staticGraph('help.mjs'), SEGMENTATION)).not.toEqual([]);
  });

  it('should not drag the drawing stack in to import the key router', () => {
    // the mouse gave the router a reason to reach into the element tree, and
    // reaching it through `element/paint.js` for two lines of arithmetic put the
    // layout engine, the cascade and the canvas behind `sigil/input`: measured at
    // 29 kB before and 93 kB after, for an app that wanted a key router and no
    // rendering at all. `paintOrder()` and `contains()` live in `element/hit.js`
    // instead, which imports nothing but a type -- so this is 33 kB, and the
    // 3.6 kB is the mouse itself.
    //
    // A ceiling rather than a measurement, at about 3x, so ordinary growth never
    // touches it and a barrel import does
    const graph = staticGraph('input.mjs');
    const bytes = graphBytes(graph);

    expect(bytes, `${[...graph].join(', ')}`).toBeLessThan(100 * 1024);
  });

  it('should not drag the parser in to import the components', () => {
    // the worry the palette was written against, and the measurement says it
    // does not happen: a palette reads the command registries through the
    // `Internal` symbol, which is `src/types.ts` and is a 154 B chunk, and
    // coerces a value with `transformValue()`, which is `src/util/transform.ts`
    // and is 1.8 kB. Neither is in `src/parser/` -- so `parse-*.mjs` (18.5 kB)
    // and `option-registry-*.mjs` (7.2 kB) are both absent from the graph, and
    // the components entry grew by 11,008 B rather than by 26 kB.
    //
    // Asserted as an absence by two string literals, which survive
    // minification where a name that is only ever called does not -- the first
    // spelling of this looked for `parseArgv` and the minifier renames it, so
    // it was in no bundle at all and the test said nothing.
    //
    // What it pins is `parse.ts` specifically rather than everything under
    // `src/parser/`, which a sabotage established: importing `initArg` from
    // there leaves the graph where it was, because that module is a leaf
    // rolldown puts in this chunk. Importing `parse` itself fails this and
    // takes the graph to 253,201 B, about 29 kB more -- which is what the
    // palette does not cost
    const graph = staticGraph('components.mjs');
    const shipped = new Set(shippedModules());

    for (const marker of ['Extra arguments are not allowed', 'Missing required arguments']) {
      // the presence half first, because an absence alone passes forever the
      // day the marker stops being in the output -- `parseArgv` was the first
      // spelling of this and the minifier renames a function nothing exports,
      // so it was in no bundle at all and the test said nothing
      expect(carriers(shipped, marker), marker).not.toEqual([]);
      expect(carriers(graph, marker), marker).toEqual([]);
    }

    // and the other side of it: the coercion really is the parser's own, in the
    // bytes rather than in the source
    expect(carriers(graph, 'Invalid boolean')).not.toEqual([]);
  });

  it('should keep the coerce subpath to the coercion and off the root entry', () => {
    // `@ttylabs/sigil/coerce` is what an ejected `date()`, `number()` or palette
    // reads the parser's own coercion through. It is a subpath and not a name on
    // the root because it is parser weight: a command that only answers
    // `--version` must not load it, and it is not in the root's static graph
    const root = staticGraph('index.mjs');
    const coerce = staticGraph('coerce.mjs');

    expect(
      [...root].filter((name) => name.startsWith('coerce')),
      'coerce in the root'
    ).toEqual([]);

    // the presence half first: the coercion really is in its graph, and the
    // parser proper really is not -- a re-export of `transform.ts` must not
    // grow into an import of `parse.ts`
    expect(carriers(coerce, 'Invalid boolean')).not.toEqual([]);
    for (const marker of ['Extra arguments are not allowed', 'Missing required arguments']) {
      expect(carriers(coerce, marker), marker).toEqual([]);
    }

    // measured at 7,529 B over four modules as of SIG-201, of which the
    // coercion itself is nearly all, and 7,563 as of SIG-328, which moved the
    // ceiling from 24 KiB -- about 3x -- to the 2x the rest of the entries are
    // held to: ordinary growth never touches it and the parser arriving does
    const bytes = graphBytes(coerce);
    expect(bytes, `${[...coerce].join(', ')}`).toBeLessThan(16 * 1024);
  });

  it("should keep zlib out of the canvas, which checks a picture with the codec's own check", () => {
    // `resampleImage()` asks `assertRgbaImage()` from `png/image.ts` rather than
    // from the subpath's barrel, because the barrel is the codec: about 10 kB,
    // and the `node:zlib` it asks for when it encodes or decodes, which since
    // SIG-328 is a `getBuiltinModule()` call rather than an import -- so the
    // specifier is still in the codec's bytes, and still the marker that it
    // arrived. The presence half: the check really is in the canvas
    const canvas = staticGraph('canvas.mjs');
    expect(carriers(canvas, 'node:zlib')).toEqual([]);
    expect(carriers(canvas, 'expects a width and height')).not.toEqual([]);
  });

  it('should keep the png subpath to the codec and off the root entry', () => {
    // `@ttylabs/sigil/png` is read by whatever draws an image and by whatever
    // writes a screenshot, and by nothing that only parses argv -- so it is a
    // subpath, the root entry's graph does not reach it, and its own graph is
    // the codec plus the `__` tag its errors are written in
    const root = staticGraph('index.mjs');
    const png = staticGraph('png.mjs');

    expect(
      [...root].filter((name) => name.startsWith('png')),
      'png in the root'
    ).toEqual([]);

    // the presence half: both directions really are in it, and the parser and
    // the drawing stack really are not
    expect(carriers(png, 'Not a PNG file')).not.toEqual([]);
    expect(carriers(png, 'IEND')).not.toEqual([]);
    for (const marker of ['Missing required arguments', SEGMENTATION]) {
      expect(carriers(png, marker), marker).toEqual([]);
    }

    // measured at 14,344 B over three modules as of SIG-114, of which the codec
    // is 10,365; a ceiling at about 2x, so ordinary growth never touches it and
    // anything that is not a codec arriving does
    const bytes = graphBytes(png);
    expect(bytes, `${[...png].join(', ')}`).toBeLessThan(28 * 1024);
  });

  it('should keep the highlight subpath to the lexers, with nothing they feed behind them', () => {
    // SIG-289: `highlightCode()` imports the seam's span type and no value, so a
    // pager, a log viewer or a browser page can colour code without loading the
    // element tree, the prompts or the theme. A value import from a sibling --
    // `TOKEN_ROLE` from the prompt module is the obvious slip -- would put the
    // whole component stack behind it, which this is here to catch
    const graph = staticGraph('components/highlight.mjs');

    expect([...graph].sort(), 'the facade and the lexers, and nothing else').toEqual([
      'components/highlight.mjs',
      expect.stringMatching(/^highlight-[\w-]+\.mjs$/),
    ]);
    expect(staticBuiltins(graph)).toEqual([]);
  });

  it.each(['code-view', 'diff', 'diff-view', 'markdown', 'text-area'])(
    'should not load the prompt stack to draw highlighted code through components/%s',
    (name) => {
      // SIG-597: `tokensOf()` and `PromptError` were written in `prompt.ts`, so a
      // code view, a diff and a markdown page imported the prompts -- `runPrompt()`,
      // the key reader, the terminal -- to turn a highlighter's spans into tokens.
      // The seam is `token.ts` now, and a value import of the prompt module from a
      // component that only draws is what puts the stack back. `text-area` joined
      // them with SIG-615, which moved `layoutField()` and `offsetIn()`, the last
      // two things it took from `prompt.ts`, into `field-layout.ts`
      const graph = staticGraph(`components/${name}.mjs`);

      expect(carriers(graph, 'Input ended before the prompt was answered'), name).toEqual([]);
      // the presence half, so the marker cannot go stale and pass forever
      expect(
        carriers(staticGraph('components/prompt.mjs'), 'Input ended before the prompt was answered')
      ).not.toEqual([]);
    }
  );

  it.each(['checkbox', 'log', 'radio-set', 'switch', 'text-field'])(
    'should not load the prompt stack to draw a glyph or a window through components/%s',
    (name) => {
      // SIG-399: `PROMPT_SYMBOLS` and the choice helpers were written in
      // `prompt.ts`, and so was `promptWindow()`, so a switch loaded `run()`, the
      // key reader and the terminal -- about 62 kB over 13 modules -- to draw a pointer.
      // A **value** imported from the prompt module is what puts the stack back, and
      // a re-export through it is transparent to the bundler, so `prompt-choice.test.ts`
      // holds the source half of this
      const graph = staticGraph(`components/${name}.mjs`);

      expect(carriers(graph, 'Input ended before the prompt was answered'), name).toEqual([]);
      expect(
        carriers(staticGraph('components/prompt.mjs'), 'Input ended before the prompt was answered')
      ).not.toEqual([]);
    }
  );

  it.each(['command-repl', 'group', 'repl', 'tree-list-view'])(
    'should not load the prompt stack to read a node, a key table or a back through components/%s',
    (name) => {
      // SIG-774: a tree list read its nodes and glyphs from `tree.ts`, which is a prompt;
      // `group()` took `PromptBack` from `prompt.ts`; and the REPL took its key table,
      // its list window and its line-mode switch from it. `tree-choice`, `prompt-back`,
      // `prompt-keys`, `prompt-choice` and `accessible` are what they read now, and the
      // source half is `prompt-stack.test.ts`, since a re-export is transparent here
      const graph = staticGraph(`components/${name}.mjs`);

      expect(carriers(graph, 'Input ended before the prompt was answered'), name).toEqual([]);
      expect(
        carriers(staticGraph('components/prompt.mjs'), 'Input ended before the prompt was answered')
      ).not.toEqual([]);
    }
  );

  it.each(['accessible', 'prompt-back', 'prompt-keys', 'tree-choice'])(
    'should keep components/%s free of the prompt stack',
    (name) => {
      // SIG-774: the four modules the split made, each of which is a thing the prompt
      // module was holding for somebody who asks no question
      const graph = staticGraph(`components/${name}.mjs`);

      expect(
        carriers(graph, 'Input ended before the prompt was answered'),
        [...graph].join(', ')
      ).toEqual([]);
    }
  );

  it('should keep the glyphs and the choice helpers free of the prompt stack', () => {
    // SIG-399: `prompt-choice` is the object of glyphs and the walk over a list of
    // choices, which is arithmetic and a frozen object. It was 654 B over two
    // modules when it was measured, and imports no element, no theme and no input
    const graph = staticGraph('components/prompt-choice.mjs');

    expect(
      carriers(graph, 'Input ended before the prompt was answered'),
      [...graph].join(', ')
    ).toEqual([]);
    expect(carriers(graph, 'PROMPT_SYMBOLS').length).toBeGreaterThan(0);
    expect(graphBytes(graph), [...graph].join(', ')).toBeLessThan(4 * 1024);
    expect(staticBuiltins(graph)).toEqual([]);
  });

  it('should keep the token seam to the two modules it is, with no theme behind it', () => {
    // `components/token` is `tokensOf()` and the class spelling, and throws the
    // `PromptError` in its own module; the theme's `TOKEN_ROLE` is asked for by
    // the caller rather than imported, which is what keeps this one small
    const graph = staticGraph('components/token.mjs');

    expect(carriers(graph, 'sigil-token')).not.toEqual([]);
    expect(carriers(graph, 'themedCascade')).toEqual([]);
    expect(graphBytes(graph), [...graph].join(', ')).toBeLessThan(2 * 1024);
    expect(staticBuiltins(graph)).toEqual([]);
  });

  it('should keep the field layout free of the prompt stack, since the text area wraps with it', () => {
    // SIG-615: `layoutField()` was written in `prompt.ts`, so `components/text-area`
    // was 283,108 B over 45 modules and is 228,143 B over 38. What the layout needs
    // is the canvas's cell width, the element tree's display text and the cluster
    // walk, and none of it is a prompt
    const graph = staticGraph('components/field-layout.mjs');

    expect(
      carriers(graph, 'Input ended before the prompt was answered'),
      [...graph].join(', ')
    ).toEqual([]);
    expect(carriers(graph, 'themedCascade')).toEqual([]);
    expect(carriers(graph, 'layoutField').length).toBeGreaterThan(0);
    expect(graphBytes(graph), [...graph].join(', ')).toBeLessThan(240 * 1024);
    expect(staticBuiltins(graph)).toEqual([]);
  });

  it('should keep the suggest subpath free of anything a browser cannot load', () => {
    // `@ttylabs/sigil/suggest` exists so that the website's 404 page can ask the
    // parser's own "did you mean" rule in the browser. The parser's module
    // reaches i18n and the debug logger, which import `node:` modules, and a
    // bundler building a browser page refuses those -- Turbopack panics on
    // `node:console` from `/components`. So the whole static graph has to be free
    // of them, and of the parser, which is what would bring them back.
    const graph = staticGraph('suggest.mjs');

    for (const name of graph) {
      const source = readFileSync(join(dist, name), 'utf8');
      expect(source, `${name} imports a node: module`).not.toMatch(/\bfrom\s*["']node:/);
      expect(source, `${name} imports a node: module`).not.toMatch(/\bimport\s*\(?\s*["']node:/);
    }

    // the presence half: the edit distance really is in it, and the parser's
    // sentences really are not
    expect([...graph].join(', ')).not.toMatch(/\bparse-|\bi18n|\bdebug-/);
    expect(carriers(graph, 'Unknown command')).toEqual([]);

    // measured at 685 B over the shared `fuzzy` chunk as of SIG-268 and 1,344
    // over two as of SIG-328, which moved the ceiling from 8 KiB -- six times
    // what it guards -- to about 2x: ordinary growth never touches it and the
    // parser arriving does
    const bytes = graphBytes(graph);
    expect(bytes, `${[...graph].join(', ')}`).toBeLessThan(3 * 1024);
  });

  it('should not put the prompts on the path that only prints a script', () => {
    // the whole packaging argument for SIG-151. `app completion bash > file` is
    // the scriptable form and loads the printer: the prompt chunk's own graph is
    // 192,027 B over 24 modules, which is three times the printer's, so a
    // statically imported `confirm()` would make the redirect pay for an
    // installer it never reaches.
    //
    // `interactive.ts` is the module that holds them and the command reaches it
    // through `await import()`, so what is asserted is that the **printer's**
    // graph names no prompt -- and the presence half beside it, because an
    // absence alone passes forever the day the marker is reworded.
    //
    // Measured: the printer is 63,718 B over 12 modules and the interactive
    // path is 261,480 over 37, so the whole of what the installer and the
    // prompts add is +197,762 and +25 -- which is a different subtraction from
    // the figure above and the two were read as one for a commit. The estimate
    // the ticket was taken on was +180 kB, which held.
    //
    // Re-measure rather than quote, which these have now needed twice: they
    // moved by 1,218 B when the first review round's fixes landed in
    // `interactive.ts`, and again when `main` was merged in -- the quiet axis
    // and `afterRun` both grew the graphs underneath. That is the staleness the
    // comment three hundred lines up is written about, and a merge moves these
    // figures exactly as an edit does
    const shipped = new Set(shippedModules());
    const printer = printerChunk();

    for (const marker of ['because the input is not a terminal', 'Choose at least one']) {
      expect(carriers(shipped, marker), marker).not.toEqual([]);
      expect(carriers(staticGraph(printer), marker), marker).toEqual([]);
    }

    // and the other side of it: the printer really is what prints
    expect(carriers(staticGraph(printer), '#compdef ')).not.toEqual([]);
  });

  it('should keep the completion installer off the root entry', () => {
    // it writes files into a home directory, so every module it needs --
    // `config/atomic.ts`, `paths.ts`, `mkdir-owner-sync.ts` -- would be on the
    // path a `--version` takes if the command reached it statically. The
    // command is on the parse path by construction, because a `choices` list
    // has to exist while the schema is built; the installer is two dynamic
    // imports past it
    const shipped = new Set(shippedModules());
    const root = staticGraph('index.mjs');

    for (const marker of ['was not written by sigil', 'bash-completion']) {
      expect(carriers(shipped, marker), marker).not.toEqual([]);
      expect(carriers(root, marker), marker).toEqual([]);
    }
  });

  it('should keep the components entry worth importing for one component', () => {
    // 245,744 B over 29 modules when SIG-136 merged -- re-measured then,
    // because it read 234,912 over 23 while the comment 130 lines up said
    // 239,929 over 26, which is the two-comments-disagreeing-about-one-
    // measurement defect that one is written about, in the same file. Of it the
    // palette is 10,624: its own code, the 1,778 B `transform` chunk, the 154 B
    // `types` chunk and 180 B of class names in `FRAMEWORK_CSS`, which ships
    // because the vocabulary comment is inside the template literal. The QR
    // encoder is another 10,255 of it, which is what moved this figure when
    // SIG-136 merged.
    //
    // 328,125 B over 31 when SIG-181 merged, which crossed the 320 KiB this
    // ceiling was: `main` was already at 324,756, and the outline added 3,369 B
    // of its own code and class names and no module at all. That is ordinary
    // growth, which a ceiling exists not to catch, so the ceiling moved -- to
    // 1.4x of the new figure, which is the ratio it was set at
    //
    // 472,476 B over 37 when SIG-326 added the image component, which crossed
    // the 448 KiB the ceiling had been moved to: `main` was at 457,132 over 36,
    // already 1.003x under it rather than the 1.4x it was set at. Of the 15,344
    // the image added, 5,021 are its own -- the component, the box filter in
    // `canvas/image.ts` and `quantizeColor()` -- and 10,323 are the PNG codec,
    // the one new module, which `imageView()` decodes bytes with. Ordinary
    // growth, so the ceiling moved to 640 KiB, which is 1.39x of the new figure
    //
    // 473,873 B over 38 as of SIG-328, which audited every entry to win that
    // back and did not: what it took out of this entry was load **time** --
    // zlib, `child_process` and `util` became `getBuiltinModule()` calls inside
    // the functions that need them, 15.3 ms to 14.1 ms of a fresh node's import
    // -- and the bytes are where they were, because the codec is decoded when
    // `imageView()` is built and so cannot be loaded later without making that
    // asynchronous. So the ceiling stays: 640 KiB is already 1.38x, under the 2x
    // the other entries are held to, and moving it either way would be a number
    // changed for its own sake. The audit is in src/testing/AGENTS.md
    //
    // 496,422 B over 110 as of SIG-330, which gave every component a subpath of
    // its own: the component code that was all in `components.mjs` is now one
    // chunk per module so that a subpath loads only its own, and the barrel
    // imports all of them. From 473,873 B over 38, and the 22.5 kB is the import
    // and export statements between those chunks, which went from about 14 kB
    // to 38 kB of the graph. The modules are what an unbundled import of the
    // barrel pays for -- about 6 ms more, measured in src/components/AGENTS.md
    // -- and the bytes are ordinary growth, so the ceiling stays, at 1.32x
    //
    // 657,059 B over 151 when SIG-464 gave the line chart a fill under its line
    // and a crosshair, which crossed the 640 KiB: `main` was at 654,056 B over
    // the same 151, 1.002x under it rather than the 1.4x it was set at, after
    // the components added since SIG-330. The chart added 3,003 B of its own code
    // and no module at all -- the module list was the same before and after --
    // so it is ordinary growth, and the ceiling moved to 896 KiB, which is 1.40x
    // of the new figure
    //
    // A ceiling rather than a measurement, at about 1.4x, so ordinary growth
    // never touches it and a second runtime stack does
    const graph = staticGraph('components.mjs');
    const bytes = graphBytes(graph);

    expect(bytes, `${[...graph].join(', ')}`).toBeLessThan(896 * 1024);
  });

  // SIG-183 put seven spinner sets in the components entry and the rest in the
  // registry, at 803 B on the graph above (337,387 to 338,190 over the same 31
  // modules). The point of the split is that the long tail costs an app nothing
  // until it is copied in, which is true only while nothing in `src/` imports
  // `spinner-frames.ts` -- so a glyph only that file draws is asked of every
  // shipped file, beside one from each side of the built-ins as the presence half
  it.each(['✺', '⊶', '◰', '⣾', '◢'])('should leave the long-tail spinner glyph %s out', (glyph) => {
    const shipped = new Set(shippedModules());
    expect(carriers(shipped, glyph)).toEqual([]);
  });

  it.each(['◜', '◴', '↙'])('should ship the built-in spinner glyph %s', (glyph) => {
    expect(carriers(staticGraph('components.mjs'), glyph)).not.toEqual([]);
  });

  // `mouseenter` and the mode sequence rather than `hitTest` and `enableMouse`: a
  // name that is only ever called is renamed by the minifier, while an exported one
  // and a string literal survive. The other half of the ceiling above, for the
  // reason the component list gives -- a test that only asserts an absence passes
  // forever the day the symbol is renamed
  it.each(['parseMouseReport', 'mouseenter', '?1006h', '?1003h'])(
    'should load %s to import the router',
    (symbol) => {
      expect(carriers(staticGraph('input.mjs'), symbol)).not.toEqual([]);
    }
  );

  // The measurement `@ttylabs/sigil/app` is a subpath of its own for: the runner is
  // the one module that needs the router, the framework sheet and the renderer at
  // once, and the renderer keeps the first two off its graph on purpose -- a spinner
  // pays for neither. Folded into `renderer` it would have grown that graph by the
  // 38 KB of the router chunk and the theme. A router string, a framework-sheet
  // selector and the runner's own message, each absent from one graph and present
  // in the other, so that neither half can pass by a rename
  it.each(['mouseenter', '.sigil-text-field', 'outside runApp()'])(
    'should not load %s to import the renderer',
    (symbol) => {
      expect(carriers(staticGraph('renderer.mjs'), symbol)).toEqual([]);
    }
  );

  // The runner captures the console by default (SIG-310), so it needs the ring and
  // the patch -- which live in a module of their own so that it does not need the
  // overlay's pane, scroll box and stats line with them. A string the pane draws,
  // absent from the runner's graph and present in the components one, and the
  // patch's own presence in the runner's, so the split cannot pass by a rename
  it('should not load the debug pane to import the app runner', () => {
    expect(carriers(staticGraph('app.mjs'), 'stats off')).toEqual([]);
    expect(carriers(staticGraph('components.mjs'), 'stats off')).not.toEqual([]);
  });

  it('should load the console patch to import the app runner', () => {
    // `node:util` is asked for by the capture and by nothing else on this graph
    expect(asks(staticGraph('app.mjs'), 'node:util')).not.toEqual([]);
  });

  it.each(['mouseenter', '.sigil-text-field', 'outside runApp()'])(
    'should load %s to import the app runner',
    (symbol) => {
      expect(carriers(staticGraph('app.mjs'), symbol)).not.toEqual([]);
    }
  );
});

/**
 * Whether a graph asks for a builtin lazily, through `process.getBuiltinModule()`.
 *
 * A pattern rather than a fixed string, because the quote is the minifier's to
 * pick: the source says `'node:zlib'` and the bundle says it with backticks,
 * while the update worker -- baked in as text -- keeps the source's.
 */
function asks(graph: Set<string>, builtin: string): string[] {
  const re = new RegExp(`getBuiltinModule\\(\\s*[\`'"]${builtin}[\`'"]\\s*\\)`);
  return [...graph].filter((name) => re.test(readFileSync(join(dist, name), 'utf8')));
}

/**
 * The builtins node has loaded, by name, once `entry` is imported -- and again
 * once each of `then` has been asked for.
 *
 * In a fresh node, because a builtin loaded is loaded for the life of the
 * process. Read off `process.moduleLoadList` whole rather than as a difference
 * from before the import, so that a builtin node had already loaded at startup
 * reads as loaded here and fails the absence below rather than passing it.
 */
function loadedBy(entry: string, then: string[]): { atImport: string[]; asked: string[] } {
  const probe = `
    const names = () => process.moduleLoadList
      .filter((m) => m.startsWith('NativeModule '))
      .map((m) => 'node:' + m.slice('NativeModule '.length));
    await import(process.argv[1]);
    const atImport = names();
    for (const b of process.argv.slice(2)) process.getBuiltinModule(b);
    process.stdout.write(JSON.stringify({ atImport, asked: names() }));
  `;
  // without NODE_OPTIONS, so that whatever loader a test runner was started
  // with is not counted against the entry
  const { NODE_OPTIONS: _ignored, ...env } = process.env;
  return JSON.parse(
    execFileSync(
      process.execPath,
      ['--input-type=module', '-e', probe, pathToFileURL(join(dist, entry)).href, ...then],
      { encoding: 'utf8', env }
    )
  );
}

describe('the builtins an entry loads, and the ones it only asks for', () => {
  // SIG-328's audit, pinned. Each of these is a builtin the entry needs inside
  // a function and not at load, and each was measured as the costliest thing
  // left on that entry's import: `node:https` is `tls`, `net` and `http` behind
  // it, about 3.4 ms of a fresh node's; `node:crypto` about 2 ms; `node:zlib`
  // about 0.7. They are `process.getBuiltinModule()` calls now, which is
  // synchronous, so `decodePng()`, `encodePng()` and every write kept their
  // signatures. `node:util` is in the static half only: node has it loaded
  // before any user code runs, and what its ESM import cost was the
  // `worker_threads` and stream stack the facade pulled in behind it
  const LAZY: [string, string][] = [
    ['components.mjs', 'node:zlib'],
    ['components.mjs', 'node:child_process'],
    ['components.mjs', 'node:util'],
    ['png.mjs', 'node:zlib'],
    ['config.mjs', 'node:crypto'],
    ['updates.mjs', 'node:https'],
    ['updates.mjs', 'node:child_process'],
  ];

  it.each(LAZY)('should not import %s at load: %s', (entry, builtin) => {
    const graph = staticGraph(entry);
    expect(staticBuiltins(graph)).not.toContain(builtin);
    // the presence half, for the reason every pair above gives: the code that
    // needs it is still in the graph and still asks for it, so the absence is
    // about how it is reached rather than about it having gone
    expect(asks(graph, builtin), `${entry} no longer asks for ${builtin}`).not.toEqual([]);
  });

  it('should still see a static import, which is the half that keeps the table honest', () => {
    // `staticBuiltins()` reads one spelling of an import, the minifier's, and a
    // reader that matched nothing would pass every absence above forever. So it
    // is asked about imports that are really there, one per entry in the table
    expect(staticBuiltins(staticGraph('components.mjs'))).toContain('node:fs');
    expect(staticBuiltins(staticGraph('png.mjs'))).toContain('node:buffer');
    expect(staticBuiltins(staticGraph('config.mjs'))).toContain('node:fs/promises');
    expect(staticBuiltins(staticGraph('updates.mjs'))).toContain('node:fs');
  });

  it('should not read an import that is only text in a string', () => {
    // the case the spelling is chosen for: the update worker is baked into
    // `updates.mjs` as a string, imports and all. Asked of a module written for
    // it rather than of the shipped one, because the worker's one remaining
    // import is `node:fs`, which that chunk also imports for real -- so the
    // shipped bytes cannot tell a reader that ignores the string from one that
    // does not, and review round 1 found this assertion passing either way
    const dir = tempDir('sigil-static-builtins-');
    writeFileSync(
      join(dir, 'entry.mjs'),
      'import{a as b}from"node:fs";const w=`import https from \'node:https\';\nimport "node:zlib";`;export{b,w};'
    );
    expect(staticBuiltins(staticGraph('entry.mjs', dir), dir)).toEqual(['node:fs']);
  });

  // the runtime half, which the static one cannot be: a `getBuiltinModule()`
  // call at module level loads the builtin as surely as an import does and is
  // in no import list -- and the encoder's deflate options were one in waiting,
  // an object at module level reading zlib's `constants`, which spelled as a
  // `zlib().constants` would have loaded zlib at import with no import in sight.
  // Here the entry is imported and the process asked what it loaded. `tls` stands for the
  // https stack, since `https` is what was asked for and `tls` is what cost
  const LOADED: [string, string[]][] = [
    ['components.mjs', ['node:zlib', 'node:child_process']],
    ['png.mjs', ['node:zlib']],
    ['config.mjs', ['node:crypto']],
    ['updates.mjs', ['node:https', 'node:tls', 'node:child_process']],
  ];

  it.each(LOADED)('should load none of them to import %s: %j', (entry, builtins) => {
    const { asked, atImport } = loadedBy(entry, builtins);
    for (const builtin of builtins) {
      expect(atImport, `${entry} loads ${builtin} at import`).not.toContain(builtin);
      // the presence half: asking for it does load it, in a list read the same
      // way -- so a `moduleLoadList` that stopped naming builtins like this
      // would fail here rather than pass the absence
      expect(asked, `asking for ${builtin} did not load it`).toContain(builtin);
    }
  });
});

/**
 * Every published entry's byte ceiling, about 2x what it measured as of SIG-635.
 *
 * The convention every dedicated ceiling above already follows, extended to the
 * entries that had none -- which was most of them, so an entry could double and
 * nothing would say so. In KiB, rounded up from twice the measurement; what each
 * measured is the second figure, and it is a measurement **as of SIG-635**
 * rather than a claim about the tree, which is the root AGENTS.md's rule about
 * byte figures. SIG-635 re-measured every one of them with `staticGraph()` after
 * a clean `pnpm build --force`, because the figures had been left at what SIG-328
 * and SIG-330 measured and the entries had since moved in both directions: most
 * grew, by about 10% and by as much as 95% for `i18n-keys`, and a few shrank by
 * 5% to 14%. The comments beside an entry are the history of an earlier
 * figure and say whose it was, so they are left as written. The entries with a
 * test of their own keep it and are listed in `DEDICATED`, so that no entry has
 * two ceilings to disagree.
 */
const CEILINGS: Record<string, [kib: number, measured: number]> = {
  ansi: [17, 8_567],
  app: [454, 231_980],
  canvas: [82, 41_901],
  // a component's subpath, as of SIG-330: its own module and the stack it is
  // drawn with, which is most of every figure here
  // SIG-774: `promptAsLines()` and `forcedAccessible()`, 363 B over two modules
  'components/accessible': [1, 363],
  'components/autocomplete': [535, 273_833],
  'components/badge': [417, 213_490],
  // as of SIG-277, which added these three after the rest were measured
  'components/border-label': [230, 117_674],
  // as of SIG-199, which added the four form controls and `control`, what they
  // share -- button, checkbox, control, radio-set and switch
  'components/button': [420, 214_658],
  'components/calendar': [538, 275_079],
  'components/catalog': [6, 2_800],
  'components/chart': [471, 241_107],
  // SIG-399: the glyphs came out of the prompt module; was 270,357 B at SIG-635
  'components/checkbox': [435, 222_627],
  'components/clock': [422, 216_010],
  // added by SIG-465: 263,687 B, the view's module and
  // `tokensOf()` with the prompt stack it then lived in; SIG-597 moved it out and
  // the graph was 147,669 B, and SIG-615 brought the ceiling down to about 2x that
  'components/code-view': [291, 148_564],
  'components/collapsible': [419, 214_437],
  // added when SIG-309 gave every component one colour-level rule
  'components/color-level': [17, 8_371],
  // SIG-713, measured when it was added: `repl()`'s graph and the facade over it, which
  // reaches the parser and `main()` only through `await import()` -- 312,195 B over 60
  // SIG-774: the prompt stack came out of it; was 324,390 B with it
  'components/command-repl': [576, 294_796],
  // added when SIG-310 split the ring and the console patch out of the overlay
  'components/console-capture': [4, 1_573],
  'components/control': [347, 177_632],
  // added by SIG-685: 939 B over three modules, the check every configured glyph shares
  'components/control-character': [2, 939],
  // added by SIG-281
  'components/data-table': [516, 263_936],
  'components/date': [544, 278_157],
  'components/debug-overlay': [366, 187_031],
  'components/decrypt': [422, 215_995],
  'components/diff': [344, 175_846],
  // added by SIG-367: the diff's module and the scroll box's,
  // which it is built on
  'components/diff-view': [477, 243_835],
  // as of SIG-285, which added the menus and the overlay plumbing they share
  'components/dropdown': [467, 238_887],
  'components/editing': [13, 6_224],
  'components/editor': [529, 270_382],
  // SIG-615: the field layout alone, which the text area and `number()` both import
  'components/field-layout': [241, 122_875],
  'components/file-picker': [544, 278_258],
  'components/fuzzy': [12, 5_734],
  // SIG-774: `PromptBack` came out of the prompt module; was 285,593 B with it
  'components/group': [437, 223_724],
  'components/group-multiselect': [526, 269_187],
  // added by SIG-289: the lexers and nothing else, since the
  // module imports only a type -- which is what lets a highlighter be imported
  // without the component stack it feeds
  'components/highlight': [28, 14_172],
  'components/image': [374, 191_457],
  'components/key-help': [354, 180_747],
  'components/keys': [8, 3_678],
  'components/large-text': [305, 155_807],
  'components/list': [522, 267_131],
  // added by SIG-280
  'components/list-view': [497, 254_016],
  // SIG-399: as above; was 276,815 B at SIG-635
  'components/log': [451, 230_851],
  'components/log-stream': [25, 12_625],
  'components/markdown': [365, 186_876],
  'components/markdown-parse': [36, 18_263],
  // added by SIG-468, measured as 261,492 B over 47 modules when it was: the markdown
  // module and the scroll box it windows with, and the renderer under that
  'components/markdown-viewer': [511, 261_492],
  'components/masked-text': [526, 268_996],
  'components/menu': [457, 233_952],
  'components/menubar': [463, 236_981],
  'components/modal': [441, 225_725],
  'components/mount': [410, 209_821],
  'components/multi-progress': [422, 215_808],
  'components/note': [300, 153_477],
  'components/number': [550, 281_458],
  'components/outline': [423, 216_516],
  'components/overlay': [230, 117_379],
  // added when SIG-305 gave seven components one way to refuse a hook they own
  'components/owned-hooks': [11, 5_388],
  'components/pager': [477, 243_970],
  'components/paginator': [421, 215_042],
  'components/palette': [543, 277_516],
  'components/pane': [466, 238_516],
  'components/panel': [418, 213_976],
  'components/path': [535, 273_656],
  'components/progress': [418, 213_934],
  'components/prompt': [519, 265_496],
  // SIG-399: the glyphs and the choice helpers, 654 B over two modules
  // SIG-774 added `listWindow()`: 804 B over two modules
  'components/prompt-choice': [2, 804],
  // SIG-774: `PromptBack` and the i18n tag its default message is written with
  'components/prompt-back': [11, 5_281],
  'components/prompt-error': [1, 178],
  // SIG-774: the key table, which is the input module's `formatKey()` and `parseKeys()`
  // and the signal graph -- 73,331 B over 23 modules, and no prompt
  'components/prompt-keys': [144, 73_331],
  'components/qrcode': [312, 159_675],
  // SIG-399: as above; was 272,287 B at SIG-635
  'components/radio-set': [439, 224_555],
  // SIG-712, measured when it was added: the REPL's module over the prompt stack it
  // shares a key table and a window with, the key-help footer and the console
  // capture -- 302,670 B over 56 modules, which is the autocomplete prompt's 287,168
  // and the line editor's own
  // SIG-774: the key table, the list window and the line-mode switch came out of the prompt
  // module; was 316,660 B with it
  'components/repl': [561, 287_066],
  // and its history, which is `node:fs`, `paths` and the atomic write: 8,655 B over 6
  'components/repl-history': [17, 8_655],
  'components/rule': [303, 154_822],
  // SIG-280 made a row be built under an owner of its own, which is the renderer's --
  // 174,349 B over 28 modules, from 136,485, which was under the ceiling it had then
  'components/scroll-box': [358, 182_955],
  'components/select-key': [524, 268_207],
  'components/select-row': [529, 270_725],
  // as of SIG-286, which added it
  'components/slider': [427, 218_310],
  'components/sort': [524, 268_072],
  'components/spinner': [422, 215_629],
  // SIG-399: as above; was 271,312 B at SIG-635
  'components/switch': [437, 223_580],
  'components/table': [300, 153_510],
  'components/tabs': [428, 218_795],
  'components/tasks': [439, 224_755],
  // added by SIG-287: the view's own module and the stack it is drawn with, plus the
  // emulator it reads -- 188,699 B over 34 modules, of which `vt` itself is 28,637 B
  'components/terminal-view': [369, 188_699],
  'components/text-area': [448, 229_126],
  // SIG-399: `promptWindow()` came out of the prompt module; was 269,004 B at SIG-635
  'components/text-field': [373, 190_744],
  'components/toast': [425, 217_177],
  'components/toggle': [521, 266_357],
  'components/token': [2, 655],
  'components/tooltip': [425, 217_558],
  'components/tree': [566, 289_620],
  // SIG-774: the node, the guide and the fixed run, 3,121 B over four modules
  'components/tree-choice': [7, 3_121],
  // added by SIG-282: the tree's module and the list view's, which it is built on;
  // SIG-774 took the node and the glyphs out of the tree prompt, and it was 340,565 B with it
  'components/tree-list-view': [481, 245_897],
  // added by SIG-480: the treemap's module, `Pixels`, and the
  // renderer's `trackedRaw()`
  'components/treemap': [495, 253_183],
  'components/typewriter': [416, 212_588],
  element: [229, 117_143],
  'error-handler': [21, 10_554],
  // SIG-992: the mount path, 24,248 B over twelve modules -- the manifest reader, the route
  // name rules it shares with `routes.ts`, and the installed-record reader. The spawn is a
  // chunk of its own that nothing here imports statically
  extensions: [52, 26_146],
  // SIG-993: the commands, the kernel and what they print with, and none of the installer: 8,299 B over
  // seven modules. The installer is behind an `import()`, which `extensions/install` in `test/extensions/install/dist.test.ts` holds.
  // SIG-1013: 17,416 B over nine, from 9,377 over seven, which raised the ceiling to 24 KiB: `isRange()`
  // and `satisfies()` are exported here for the build, and bring the range reader and the update
  // checker's version compare with them. The installer, behind its `import()`, is 79,913 B
  'extensions/install': [24, 17_416],
  help: [344, 175_816],
  i18n: [10, 5_094],
  // 9,446 B at 305 keys when SIG-328 set a ceiling of 18 KiB, 18,518 B at 480
  // once the components' `Expected ...` errors had been tagged with `__`, and
  // 8,610 B at 305 when SIG-658 took them back out, and 8,251 B at 300 when
  // SIG-668 took five more, and 8,197 B at 299 when SIG-677 took the one
  // `new Error` of 92 that only a developer reaches -- see "src/i18n/keys.ts is
  // generated" in `src/i18n/AGENTS.md`. `the internal/i18n-keys entry` below is what
  // says the figure is the key table and not something pulled in beside it
  'internal/i18n-keys': [18, 8_197],
  // SIG-324: a `commands.json` is read with the config module's JSONC reader,
  // which brings `__` and the debug logger with it -- 2,604 B over two before
  'internal/routes': [32, 16_234],
  // SIG-1222: 7,242 B over eight files, the entry included -- `inEnglish()`, the two usage-line rules, `descriptionLine()` and
  // `splitDiagnostic()`, and none of the help screen: `usageTakesOptions()` moved into the leaf
  // `command-slot.ts` for that, since beside `renderHelp()` it brought the whole help graph, 201,390 B
  'internal/toolchain': [16, 7_242],
  'jsx-dev-runtime': [358, 183_070],
  'jsx-runtime': [358, 182_836],
  // SIG-338: the signal graph and the owner tree, which is what `touchOnLeave()`'s effect
  // is made of, and no element, component or terminal -- `Element` is a type-only import
  form: [26, 12_984],
  layout: [28, 14_064],
  // SIG-538, SIG-542: `node:fs` and nothing else, which is what keeps `main()` able
  // to import it without the terminal or the parser coming with it
  output: [4, 1_161],
  paths: [4, 1_855],
  reference: [101, 51_401],
  renderer: [346, 176_845],
  // 12,388 B over 8 modules as of SIG-906, from 9,268 as of SIG-635: the effect error handler
  // asks the running call's slot what a crash prints (SIG-905), and escapes a system error's
  // message with the two leaves `main()` escapes it with -- 865 B of that, and still no `node:fs`
  signals: [25, 12_388],
  style: [157, 79_993],
  template: [366, 186_942],
  terminal: [34, 16_905],
  testing: [118, 60_191],
  theme: [208, 106_113],
  'theme/presets': [9, 4_130],
  // SIG-481: most of it is the C# the Windows half hands PowerShell, which is a
  // string the minifier cannot shorten, and the rest is `__` and `baseDir()`
  trash: [55, 27_768],
  updates: [45, 22_578],
  // added by SIG-287: the parser, the screen model, the key encoding and the pipe spawn
  // -- 28,637 B over 6 modules, most of it the width tables the screen measures with
  vt: [56, 28_637],
  width: [10, 4_960],
  which: [3, 1_446],
  wrap: [20, 10_152],
};

/**
 * What the `internal/i18n-keys` entry is made of, which is its keys and nothing else.
 *
 * The entry doubled between SIG-328 and #646's raise of its ceiling, and SIG-658 asked whether that
 * was growth or a leak. It was neither of the two the ticket offered: the table
 * was exactly what its source declared, and what it declared was 175 developer
 * errors that SIG-53 had decided to leave English. A ceiling records a size and
 * cannot say that, so these two say what a leak would have to break instead --
 * the entry is one module, and that module costs what its strings cost.
 */
describe('the internal/i18n-keys entry', () => {
  it('should be one module and import nothing', () => {
    expect([...staticGraph('internal/i18n-keys.mjs')]).toEqual(['internal/i18n-keys.mjs']);
  });

  it('should cost what its keys cost and little more', async () => {
    const { SIGIL_KEYS, SIGIL_PLURAL_KEYS } = (await import(
      pathToFileURL(join(dist, 'internal/i18n-keys.mjs')).href
    )) as { SIGIL_KEYS: string[]; SIGIL_PLURAL_KEYS: string[] };
    const strings = [...SIGIL_KEYS, ...SIGIL_PLURAL_KEYS];
    const text = strings.reduce((n, key) => n + Buffer.byteLength(key), 0);
    // two backticks and a comma around each string, which is the minifier's
    // spelling of an array of them, and a flat allowance for the two `export`s;
    // measured as of SIG-658 at 61 B past that, so a figure this loose is room
    // for escapes and not for a second module's worth of code
    const expected = text + strings.length * 3;

    expect(graphBytes(staticGraph('internal/i18n-keys.mjs'))).toBeLessThan(expected + 512);
  });
});

/** The entries whose ceiling is a test of its own, above. */
const DEDICATED = ['index', 'coerce', 'components', 'config', 'input', 'png', 'suggest'];

describe('what each entry costs', () => {
  it('should hold every published entry to a ceiling', () => {
    // derived from the manifest rather than listed, because a list somebody has
    // to add to is how `ScrollBox` went unpinned above: a new subpath without a
    // ceiling fails here, naming itself
    const manifest = JSON.parse(
      readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')
    ) as { exports: Record<string, unknown> };
    const published = Object.keys(manifest.exports)
      .filter((key) => key !== './package.json')
      .map((key) => (key === '.' ? 'index' : key.slice(2)))
      .sort();

    expect([...Object.keys(CEILINGS), ...DEDICATED].sort()).toEqual(published);
  });

  it.each(Object.entries(CEILINGS))('should keep %s under its ceiling', (entry, [kib]) => {
    const graph = staticGraph(`${entry}.mjs`);
    expect(graphBytes(graph), [...graph].join(', ')).toBeLessThan(kib * 1024);
  });
});

// `src/updates/worker.ts` is piped into a runtime rather than imported on the
// spawned path, and a file nothing imports is a file no bundler can see -- so
// `workerSource()` read it off a path relative to its own module URL, which
// points wherever the bundle was written. Every app `sigil build` produced
// died on `ENOENT` the first time it checked for an update, with the build
// reporting complete success. `tsdown.config.ts` bakes the worker in as a
// string instead, and a build that quietly stops doing that looks exactly like
// one that does.
describe('the update worker, baked in', () => {
  // everything `updates.mjs` loads rather than the entry alone: the worker
  // lives in a chunk shared with the automatic check, so the entry is a few
  // re-exports and the bytes are one import away. `staticGraph()` is the
  // answer to "which modules does this pull in" and a second implementation
  // of it is how two figures for one entry come to disagree
  const bundle = [...staticGraph('updates.mjs')]
    .map((name) => readFileSync(join(dist, name), 'utf-8'))
    .join('\n');

  it('should carry the worker rather than a path to it', () => {
    // a string the minifier keeps, from the worker and from nowhere else
    expect(bundle).toContain('CHECK_URL is not set');
  });

  it('should not ship a worker file for anything to read', () => {
    // the read is gone, so the file has no reason to be copied -- and leaving
    // it there would let a build that stopped baking go on working from
    // `node_modules` while every bundled app failed, which is this defect
    expect(
      readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((name) =>
        name.includes('worker')
      )
    ).toEqual([]);
  });

  it('should carry the whole worker, not a truncated one', () => {
    // one **line** from each end rather than a span across lines, because a
    // line ending is the one thing that differs between checkouts and there
    // are three forms of it to get wrong: `.gitattributes` forces LF for a
    // `.js` and says nothing about a `.ts`, so `worker.ts` is CRLF on
    // Windows -- and the minifier stores the bake as a template literal with
    // the CR escaped to a two-character `\r`, so normalizing the file's own
    // `\r\n` is not enough either. Matching within a line cannot care.
    //
    // That is the platform-specific-fixture rule in the root AGENTS.md, met
    // through a line ending rather than a path separator, and found by
    // converting the file to CRLF and watching the first two attempts fail.
    const lines = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'updates', 'worker.ts'),
      'utf-8'
    )
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.trim().length >= 15);

    // and taken from the source rather than written out, so the two cannot
    // come apart the way a quoted literal does
    expect(lines.length).toBeGreaterThan(20);
    expect(bundle, 'the first line of the worker').toContain(lines[0]);
    expect(bundle, 'the last line of the worker').toContain(lines.at(-1));
  });
});

describe('what the treemap loads', () => {
  /** The list view's own chunk and the scroll box it windows its rows in. */
  const LIST = /^(?:list-view|scroll-box)-[\w-]+\.mjs$/;

  it('should not load the list view to import the treemap', () => {
    // SIG-496: `describeTreemap()` splits its arguments with `describedHosts()`,
    // and SIG-491 imported that from the list view's module -- which put the list
    // view, its scroll box, the theme and the input router behind a component that
    // has no list in it: 250,875 B over 41 modules, against the 180,470 SIG-480
    // measured. It lives in the footer's module now, which is about describing keys
    const graph = [...staticGraph('components/treemap.mjs')];

    expect(graph.filter((name) => LIST.test(name))).toEqual([]);
    // the presence halves: the list view's subpath does load both under those
    // names, so a chunk renamed out from under the pattern fails here rather than
    // passing the absence forever -- and the treemap still carries the function
    expect(
      [...staticGraph('components/list-view.mjs')].filter((name) => LIST.test(name))
    ).toHaveLength(2);
    const message = 'Expected activate to be a non-empty string';
    expect(graph.some((name) => readFileSync(join(dist, name), 'utf8').includes(message))).toBe(
      true
    );
  });
});

/**
 * What the declarations say, which is what an app's compiler reads of the package.
 *
 * Every `@internal` member in `src/` is an ordinary public one to the compiler until
 * the build is told otherwise, and with `stripInternal` unset the declarations
 * carried 37 of them as writable fields (SIG-1110): `State`, `Computed` and
 * `Watcher` with their `version`, `sinks` and `state`, a `CellBuffer`'s raw views.
 * Removing a typed public field after 1.0 is a breaking change, so the marker has
 * to mean what it says, and this is the half that checks the output rather than
 * the tag.
 */
describe('the shipped declarations', () => {
  /** Every declaration file, subdirectories included, by path relative to `dist/`. */
  function declarations(): string[] {
    return readdirSync(dist, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.d.mts'))
      .map((name) => name.split(sep).join('/'))
      .sort();
  }

  /**
   * Every declaration path an `exports` value names, under `types`.
   *
   * The map nests: a condition holds another, an array is a fallback list, and
   * `types` is the condition this check reads. A string condition is a runtime
   * path and names no declaration.
   */
  function typeTargets(value: unknown): string[] {
    const found: string[] = [];
    const visit = (node: unknown): void => {
      if (Array.isArray(node)) {
        for (const entry of node) visit(entry);
        return;
      }
      if (!node || typeof node !== 'object') return;
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        if (key === 'types' && typeof child === 'string') found.push(child);
        else visit(child);
      }
    };
    visit(value);
    return [...new Set(found)];
  }

  it('should ship no member marked @internal', () => {
    // a count from a clean build: `dist/` can hold chunks an earlier branch left
    // behind when a cached build skipped the `rimraf`, which is also why the
    // message names the file rather than only a number
    const files = declarations();
    expect(files.length, `no declarations in ${dist}; run \`pnpm build\``).toBeGreaterThan(0);

    const marked = files.filter((name) =>
      readFileSync(join(dist, name), 'utf8').includes('@internal')
    );
    expect(marked).toEqual([]);
  });

  it('should not name a member it omitted', { timeout: DECLARATIONS_TEST }, () => {
    // the other half of stripping: `declare class State<T> implements Producer`
    // survives the strip with the members `Producer` needs gone, and an app that
    // compiles without `skipLibCheck` fails TS2420 over a package it did nothing
    // wrong with. An `@internal` tag on a type a public signature still names is
    // the same failure one step over: the declaration is gone and the name is
    // not (SIG-1233). So every types entry of every published package is
    // compiled with the check on, which finds that and any later declaration
    // that refers to a removed member. One compiler run: importing each entry
    // on its own timed out on CI's macOS runners.
    const packagesDir = join(dist, '..', '..');
    const published = readdirSync(packagesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        const dir = join(packagesDir, entry.name);
        const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
          exports?: unknown;
          name: string;
          private?: boolean;
        };
        return { dir, manifest, name: manifest.name };
      })
      .filter(({ manifest }) => manifest.private !== true);
    expect(published.map(({ name }) => name).sort()).toEqual([
      '@ttylabs/cli',
      '@ttylabs/config-xml',
      '@ttylabs/config-yaml',
      '@ttylabs/mcp',
      '@ttylabs/pty',
      '@ttylabs/screenshot',
      '@ttylabs/sigil',
    ]);

    const paths: Record<string, string[]> = {};
    const specifiers: string[] = [];
    const typed: string[] = [];
    for (const { dir, manifest, name } of published) {
      const exports = manifest.exports;
      if (!exports || typeof exports !== 'object' || Array.isArray(exports)) continue;
      let contributed = false;
      for (const [key, value] of Object.entries(exports)) {
        if (key !== '.' && !key.startsWith('./')) continue;
        const targets = typeTargets(value);
        if (targets.length === 0) continue;
        // `paths` uses the first file that exists, so a second declaration for
        // the same specifier would be compiled as if it were not there
        expect(targets, `${name} ${key}`).toHaveLength(1);
        const file = join(dir, targets[0]);
        expect(existsSync(file), `${file} is missing; run \`pnpm build\``).toBe(true);
        const specifier = key === '.' ? name : `${name}/${key.slice(2)}`;
        expect(paths[specifier], specifier).toBeUndefined();
        paths[specifier] = [file];
        specifiers.push(specifier);
        contributed = true;
      }
      if (contributed) typed.push(name);
    }
    specifiers.sort();
    // `@ttylabs/cli` publishes no declarations: its exports name `package.json`
    // and nothing else, so it contributes no specifier. A package that grows
    // one joins `typed` and fails here until the list says so.
    expect(specifiers.length).toBeGreaterThan(40);
    expect(typed.sort()).toEqual([
      '@ttylabs/config-xml',
      '@ttylabs/config-yaml',
      '@ttylabs/mcp',
      '@ttylabs/pty',
      '@ttylabs/screenshot',
      '@ttylabs/sigil',
    ]);

    const dir = tempDir('sigil-declarations-');
    writeFileSync(
      join(dir, 'app.ts'),
      specifiers
        .map((specifier, i) => `import * as m${i} from '${specifier}'; void m${i};`)
        .join('\n')
    );
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          module: 'esnext',
          moduleResolution: 'bundler',
          noEmit: true,
          paths,
          skipLibCheck: false,
          strict: true,
          types: ['node'],
          typeRoots: [join(dist, '..', 'node_modules', '@types')],
        },
        files: ['app.ts'],
      })
    );

    const tsc = join(dist, '..', 'node_modules', 'typescript', 'bin', 'tsc');
    let output = '';
    try {
      execFileSync(process.execPath, [tsc, '-p', join(dir, 'tsconfig.json')], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      // the compiler reports on stdout, so anything on stderr or a bare non-zero exit
      // is a `tsc` that never ran -- which an empty stdout alone would read as clean
      const { stdout, stderr, status } = err as {
        stdout?: string;
        stderr?: string;
        status?: number;
      };
      output = `exit ${status}\n${stdout ?? ''}${stderr ?? ''}`;
    }

    expect(output).toBe('');
  });

  // `id` is stripped from `Context<T>` as @internal, which left the type structural and
  // a literal `{ defaultValue }` a context to an app (SIG-1228). The brand is what
  // is left to refuse it, and it has to survive the same stripping: this compiles an
  // app against the built declarations, where `context-brand.test.ts` reads the source
  it('should refuse a plain object as a context to an app compiled against them', () => {
    // the path comes from the exports map, which is what an app resolves through
    const renderer = (
      JSON.parse(
        readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')
      ) as { exports: Record<string, { types: string }> }
    ).exports['./renderer']!;
    const dir = tempDir('sigil-context-brand-');
    writeFileSync(
      join(dir, 'app.ts'),
      [
        "import { createContext, provideContext, type Context } from '@ttylabs/sigil/renderer';",
        "const made: Context<string> = createContext('plain');",
        "provideContext(made, 'dark', () => 0);",
        "const literal: Context<string> = { defaultValue: 'plain' };",
        'void literal;',
      ].join('\n')
    );
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          module: 'esnext',
          moduleResolution: 'bundler',
          noEmit: true,
          paths: { '@ttylabs/sigil/renderer': [join(dist, '..', renderer.types)] },
          skipLibCheck: false,
          strict: true,
          types: [],
        },
        files: ['app.ts'],
      })
    );

    const tsc = join(dist, '..', 'node_modules', 'typescript', 'bin', 'tsc');
    let output = '';
    try {
      execFileSync(process.execPath, [tsc, '-p', join(dir, 'tsconfig.json')], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      const { stdout, stderr } = err as { stdout?: string; stderr?: string };
      output = `${stdout ?? ''}${stderr ?? ''}`;
    }

    // only the literal is refused: the first lines of the app are what `createContext()`
    // returned, and a second error would be the brand refusing it too
    expect(output).toMatch(/app\.ts\(4,\d+\): error TS2741: Property '\[contextBrand\]'/);
    expect(output.match(/error TS/g)).toHaveLength(1);
  });
});

/**
 * One copy of the locale's state, once its plumbing is out of the public entry
 * (SIG-1221).
 *
 * `saveLocale()` and `mountContext()` read the state in `src/i18n/engine.ts`, and
 * they are no longer exported from `@ttylabs/sigil/i18n`, so the file that holds
 * the state is no longer the entry. What keeps it one copy is the bundler putting
 * `engine.ts` in a chunk of its own that every entry imports, and a build that
 * inlined it twice would still pass every test over `src/`, which has no entries.
 * So this writes the state through one built entry and reads it through another,
 * in a spawned `node` with no bundler or transform of the test runner in between:
 *
 * - `main()` is the root entry's, and it loads the catalog (`loadCatalog()`); the
 *   command reads it back through `@ttylabs/sigil/i18n`.
 * - A nested `main()` puts the outer locale back by `saveLocale()`, which only the
 *   root entry's chunk calls; the i18n entry sees it restored.
 * - A mounted extension is called with `mountContext()`, which the extensions
 *   chunk calls, and imports `@ttylabs/sigil/i18n` itself -- which is the shape of
 *   an extension that shares its host's runtime, where `loadMountedCatalog()` must
 *   find the host's `copy` equal to its own and leave the catalog alone (SIG-1013,
 *   SIG-1116). If the two entries held a copy each the extension's German would
 *   replace the host's.
 *
 * The extension built end to end, from a real `sigil build`, is
 * `extension-locales.test.ts` in `packages/cli`.
 */
describe('the locale state across built entries', { timeout: ENTRIES_TEST }, () => {
  let cached: Record<string, unknown> | undefined;

  /** What the script wrote, by key, from one run shared by the tests below. */
  function probe(): Record<string, unknown> {
    if (cached) {
      return cached;
    }

    const dir = tempDir('sigil-locale-entries-');
    const index = pathToFileURL(join(dist, 'index.mjs')).href;
    const i18n = pathToFileURL(join(dist, 'i18n.mjs')).href;
    mkdirSync(join(dir, 'ext'));
    writeFileSync(
      join(dir, 'ext', 'package.json'),
      JSON.stringify({
        name: '@acme/ext',
        sigil: { extension: './extension.mjs' },
        version: '1.0.0',
      })
    );
    writeFileSync(
      join(dir, 'ext', 'extension.mjs'),
      `import { __, loadMountedCatalog, locale } from ${JSON.stringify(i18n)};
export default async (context) => {
  const seen = (globalThis.seen ??= {});
  seen.context = { copy: typeof context.copy, locale: context.locale };
  await loadMountedCatalog(context, { de: async () => ({ Hello: 'Hallo from the extension' }) });
  seen.mounted = [locale(), __\`Hello\`];
  return { commands: { go: { run() {} } }, desc: 'An extension' };
};
`
    );
    writeFileSync(
      join(dir, 'probe.mjs'),
      `import { main } from ${JSON.stringify(index)};
import { __, locale } from ${JSON.stringify(i18n)};

const seen = (globalThis.seen ??= {});
const inner = {
  locales: { fr: async () => ({ Hello: 'Salut' }) },
  name: 'inner',
  run() {
    seen.inner = [locale(), __\`Hello\`];
  },
};
const outer = {
  commands: {
    nested: {
      async run() {
        seen.before = [locale(), __\`Hello\`];
        await main({ argv: [], locale: 'fr', schema: inner });
        seen.after = [locale(), __\`Hello\`];
      },
    },
  },
  extensions: { ext: ${JSON.stringify(join(dir, 'ext'))} },
  locales: { de: async () => ({ Hello: 'Hallo' }) },
  name: 'outer',
};
await main({ argv: ['nested'], locale: 'de', schema: outer });
await main({ argv: ['ext', 'go'], locale: 'de', schema: outer });
console.log(JSON.stringify(seen));
`
    );

    cached = JSON.parse(
      execFileSync(process.execPath, [join(dir, 'probe.mjs')], { encoding: 'utf8' })
    ) as Record<string, unknown>;
    return cached;
  }

  it('should read through the i18n entry what main() loaded through the root entry', () => {
    const seen = probe();

    expect(seen.before).toEqual(['de', 'Hallo']);
    expect(seen.inner).toEqual(['fr', 'Salut']);
  });

  it('should read through the i18n entry what a nested main() put back by saveLocale()', () => {
    expect(probe().after).toEqual(['de', 'Hallo']);
  });

  it('should leave the host catalog alone for an extension that shares its runtime', () => {
    const seen = probe();

    expect(seen.context).toEqual({ copy: 'symbol', locale: 'de' });
    expect(seen.mounted).toEqual(['de', 'Hallo']);
  });
});

/**
 * The plumbing `main()` and the extension mount use, and no public entry exports
 * (SIG-1221).
 *
 * They were exported because the file holding each one was also its subpath's entry
 * and the state they read is private to it. Nothing outside the package called
 * them, and a name on an entry is semver after 1.0. The entry that names what it
 * publishes is what keeps them off, and this reads every built entry rather than
 * the one a name was last seen on.
 */
describe('the names no entry exports', () => {
  const PLUMBING = [
    'effectCrashLine',
    'mountContext',
    'runCrashes',
    'runStream',
    'saveLocale',
    'setRunExitCode',
  ];

  // measured on the machine that wrote it at 196 ms warm when the entries were imported by the
  // test runner, which transforms every chunk it loads; on a cold macOS runner that import of
  // 130 entries passed 10 s (CI, node 26). One plain `node` that imports them is the cheaper
  // read -- no transform -- and the budget is still named, since a spawn can be slow cold
  it(
    'should not export the plumbing of main() and the locale from any subpath',
    { timeout: ENTRIES_TEST },
    async () => {
      const manifest = JSON.parse(
        readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')
      ) as { exports: Record<string, { default?: string } | string> };
      const entries: Record<string, string> = {};

      for (const [subpath, target] of Object.entries(manifest.exports)) {
        const file = typeof target === 'string' ? target : target.default;
        if (file?.endsWith('.mjs')) {
          entries[subpath] = pathToFileURL(join(dist, '..', file)).href;
        }
      }

      const script = join(tempDir('sigil-plumbing-entries-'), 'probe.mjs');
      writeFileSync(
        script,
        `const entries = ${JSON.stringify(entries)};
const plumbing = ${JSON.stringify(PLUMBING)};
const exporting = [];

for (const [subpath, url] of Object.entries(entries)) {
  const loaded = await import(url);
  exporting.push(...plumbing.filter((name) => name in loaded).map((name) => \`\${subpath} \${name}\`));
}

console.log(JSON.stringify(exporting));
`
      );

      const { stdout } = await execFileAsync(process.execPath, [script], {
        encoding: 'utf8',
        timeout: ENTRIES_TEST,
      });

      expect(Object.keys(entries).length).toBeGreaterThan(100);
      expect(JSON.parse(stdout)).toEqual([]);
    }
  );
});

/**
 * One copy of the locale's state, once its plumbing is out of the public entry
 * (SIG-1221).
 *
 * `saveLocale()` and `mountContext()` read the state in `src/i18n/engine.ts`, and
 * they are no longer exported from `@ttylabs/sigil/i18n`, so the file that holds
 * the state is no longer the entry. What keeps it one copy is the bundler putting
 * `engine.ts` in a chunk of its own that every entry imports, and a build that
 * inlined it twice would still pass every test over `src/`, which has no entries.
 * So this writes the state through one built entry and reads it through another,
 * in a spawned `node` with no bundler or transform of the test runner in between:
 *
 * - `main()` is the root entry's, and it loads the catalog (`loadCatalog()`); the
 *   command reads it back through `@ttylabs/sigil/i18n`.
 * - A nested `main()` puts the outer locale back by `saveLocale()`, which only the
 *   root entry's chunk calls; the i18n entry sees it restored.
 * - A mounted extension is called with `mountContext()`, which the extensions
 *   chunk calls, and imports `@ttylabs/sigil/i18n` itself -- which is the shape of
 *   an extension that shares its host's runtime, where `loadMountedCatalog()` must
 *   find the host's `copy` equal to its own and leave the catalog alone (SIG-1013,
 *   SIG-1116). If the two entries held a copy each the extension's German would
 *   replace the host's.
 *
 * The extension built end to end, from a real `sigil build`, is
 * `extension-locales.test.ts` in `packages/cli`.
 */
describe('the locale state across built entries', { timeout: ENTRIES_TEST }, () => {
  let cached: Record<string, unknown> | undefined;

  /** What the script wrote, by key, from one run shared by the tests below. */
  function probe(): Record<string, unknown> {
    if (cached) {
      return cached;
    }

    const dir = tempDir('sigil-locale-entries-');
    const index = pathToFileURL(join(dist, 'index.mjs')).href;
    const i18n = pathToFileURL(join(dist, 'i18n.mjs')).href;
    mkdirSync(join(dir, 'ext'));
    writeFileSync(
      join(dir, 'ext', 'package.json'),
      JSON.stringify({
        name: '@acme/ext',
        sigil: { extension: './extension.mjs' },
        version: '1.0.0',
      })
    );
    writeFileSync(
      join(dir, 'ext', 'extension.mjs'),
      `import { __, loadMountedCatalog, locale } from ${JSON.stringify(i18n)};
export default async (context) => {
  const seen = (globalThis.seen ??= {});
  seen.context = { copy: typeof context.copy, locale: context.locale };
  await loadMountedCatalog(context, { de: async () => ({ Hello: 'Hallo from the extension' }) });
  seen.mounted = [locale(), __\`Hello\`];
  return { commands: { go: { run() {} } }, desc: 'An extension' };
};
`
    );
    writeFileSync(
      join(dir, 'probe.mjs'),
      `import { main } from ${JSON.stringify(index)};
import { __, locale } from ${JSON.stringify(i18n)};

const seen = (globalThis.seen ??= {});
const inner = {
  locales: { fr: async () => ({ Hello: 'Salut' }) },
  name: 'inner',
  run() {
    seen.inner = [locale(), __\`Hello\`];
  },
};
const outer = {
  commands: {
    nested: {
      async run() {
        seen.before = [locale(), __\`Hello\`];
        await main({ argv: [], locale: 'fr', schema: inner });
        seen.after = [locale(), __\`Hello\`];
      },
    },
  },
  extensions: { ext: ${JSON.stringify(join(dir, 'ext'))} },
  locales: { de: async () => ({ Hello: 'Hallo' }) },
  name: 'outer',
};
await main({ argv: ['nested'], locale: 'de', schema: outer });
await main({ argv: ['ext', 'go'], locale: 'de', schema: outer });
console.log(JSON.stringify(seen));
`
    );

    cached = JSON.parse(
      execFileSync(process.execPath, [join(dir, 'probe.mjs')], { encoding: 'utf8' })
    ) as Record<string, unknown>;
    return cached;
  }

  it('should read through the i18n entry what main() loaded through the root entry', () => {
    const seen = probe();

    expect(seen.before).toEqual(['de', 'Hallo']);
    expect(seen.inner).toEqual(['fr', 'Salut']);
  });

  it('should read through the i18n entry what a nested main() put back by saveLocale()', () => {
    expect(probe().after).toEqual(['de', 'Hallo']);
  });

  it('should leave the host catalog alone for an extension that shares its runtime', () => {
    const seen = probe();

    expect(seen.context).toEqual({ copy: 'symbol', locale: 'de' });
    expect(seen.mounted).toEqual(['de', 'Hallo']);
  });
});

/** The plumbing of `main()` and the locale, which no public entry exports (SIG-1221). */
const PLUMBING = [
  'effectCrashLine',
  'mountContext',
  'runCrashes',
  'runStream',
  'saveLocale',
  'setRunExitCode',
];

/** What `@ttylabs/cli` imports and an app does not, which is on `./internal/toolchain` alone (SIG-1222). */
const TOOLCHAIN = [
  'commandSlotIsOptional',
  'descriptionLine',
  'inEnglish',
  'splitDiagnostic',
  'usageTakesOptions',
];

const packageManifest = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')
) as { exports: Record<string, { default?: string } | string> };

let entriesProbe: Promise<{ count: number; where: Record<string, string[]> }> | undefined;

/**
 * Which built entries export each of `PLUMBING` and `TOOLCHAIN`, read once for every test
 * that asks.
 *
 * Importing all 130 entries through the test runner, which transforms every chunk it
 * loads, passed vitest's 10 s default on a cold macOS runner (CI, node 26: SIG-1221's
 * plumbing test, then this file's toolchain test). One plain `node` that imports them is
 * the cheaper read -- 72 ms against 196 ms warm -- and the budget is still named, since a
 * spawn can be slow cold. **One definition of the pass**, because two copies of it are two
 * passes over 130 modules and two ways to read the manifest.
 *
 * @returns The number of entries read, and for each name the subpaths that export it.
 */
function entriesExporting(): Promise<{ count: number; where: Record<string, string[]> }> {
  entriesProbe ??= (async () => {
    const entries: Record<string, string> = {};

    for (const [subpath, target] of Object.entries(packageManifest.exports)) {
      const file = typeof target === 'string' ? target : target.default;
      if (file?.endsWith('.mjs')) {
        entries[subpath] = pathToFileURL(join(dist, '..', file)).href;
      }
    }

    const script = join(tempDir('sigil-entries-probe-'), 'probe.mjs');
    writeFileSync(
      script,
      `const entries = ${JSON.stringify(entries)};
const names = ${JSON.stringify([...PLUMBING, ...TOOLCHAIN])};
const where = Object.fromEntries(names.map((name) => [name, []]));

for (const [subpath, url] of Object.entries(entries)) {
  const loaded = await import(url);

  for (const name of names) {
    if (name in loaded) {
      where[name].push(subpath);
    }
  }
}

console.log(JSON.stringify(where));
`
    );

    const { stdout } = await execFileAsync(process.execPath, [script], {
      encoding: 'utf8',
      timeout: ENTRIES_TEST,
    });

    return { count: Object.keys(entries).length, where: JSON.parse(stdout) };
  })();

  return entriesProbe;
}

/**
 * The plumbing `main()` and the extension mount use, and no public entry exports
 * (SIG-1221).
 *
 * They were exported because the file holding each one was also its subpath's entry
 * and the state they read is private to it. Nothing outside the package called
 * them, and a name on an entry is semver after 1.0. The entry that names what it
 * publishes is what keeps them off, and this reads every built entry rather than
 * the one a name was last seen on.
 */
describe('the names no entry exports', () => {
  it(
    'should not export the plumbing of main() and the locale from any subpath',
    { timeout: ENTRIES_TEST },
    async () => {
      const { count, where } = await entriesExporting();

      expect(count).toBeGreaterThan(100);
      expect(Object.fromEntries(PLUMBING.map((name) => [name, where[name]]))).toEqual(
        Object.fromEntries(PLUMBING.map((name) => [name, []]))
      );
    }
  );
});

/**
 * What `@ttylabs/cli` imports and an app does not, which is on one subpath and no other
 * (SIG-1222).
 *
 * Each of these was on a public subpath only because the toolchain imports it. A
 * name on a public entry is semver after 1.0, and these are not promised to an app,
 * so `./internal/toolchain` is the only entry that carries them -- and the
 * `./i18n-keys` subpath it replaced is `./internal/i18n-keys`, with no alias left.
 * This reads every built entry rather than the one a name was last seen on.
 */
describe('the toolchain’s names', () => {
  it(
    'should export each name from ./internal/toolchain and from no other subpath',
    { timeout: ENTRIES_TEST },
    async () => {
      const { where } = await entriesExporting();

      expect(Object.fromEntries(TOOLCHAIN.map((name) => [name, where[name]]))).toEqual(
        Object.fromEntries(TOOLCHAIN.map((name) => [name, ['./internal/toolchain']]))
      );
    }
  );

  it('should publish the key table under ./internal/i18n-keys and not under ./i18n-keys', () => {
    expect(Object.keys(packageManifest.exports)).toContain('./internal/i18n-keys');
    expect(Object.keys(packageManifest.exports)).not.toContain('./i18n-keys');
  });
});
