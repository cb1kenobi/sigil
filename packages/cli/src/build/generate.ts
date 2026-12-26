/**
 * Printing a resolved tree as the schema literal a built app carries.
 *
 * What comes out is a `commands` object (or an array, see `printCommands()`),
 * nested as deep as the tree goes, with a `load` where the unbundled tree had a directory to walk:
 *
 * ```js
 * export const commands = {
 *   build: {
 *     desc: "build the app",
 *     load: () => import("./commands/build.js"),
 *   },
 *   db: {
 *     commands: {
 *       migrate: {
 *         desc: "run migrations",
 *         load: () => import("./commands/db/migrate.js"),
 *       },
 *     },
 *   },
 * };
 * ```
 *
 * ## Why a `load` and not a `path`
 *
 * A `path` is a file to `stat` and a URL to build, and a bundled app has
 * neither: its command modules are chunks a bundler named. A dynamic `import()`
 * with a literal specifier is the one thing a bundler can see, follow, and
 * rewrite -- so the deferral that makes `mycli --help` fast survives bundling
 * instead of being flattened into the entry chunk.
 *
 * ## The specifier is a specifier, not a path
 *
 * `relative()` answers with the platform's separator, and a backslash in an
 * import specifier is not a path separator -- it is an escape, so a Windows
 * build would emit `import("./commands\build.js")` and fail at run time on the
 * machine that built it. Every specifier is written with forward slashes and
 * carries an explicit `./`, since a bare `commands/build.js` is a *package*
 * specifier to every resolver there is.
 *
 * ## It prints what the tree says and decides nothing
 *
 * No `name` is emitted in an object, because the key a command is declared under
 * names it and a `name` beside it would be a second answer; an array has no key,
 * so there each declaration carries one. Nothing is emitted for a
 * command the tree gave no module -- a namespace directory -- so it keeps the
 * runtime's behaviour of matching, listing, and having nothing to run. And a
 * `desc` or `hidden` the extractor could not read is simply absent, which
 * leaves the command exactly where an unbundled one is: described once its
 * module loads. An `alias` or a `default` is the exception to that, and is
 * printed whenever the placeholder wrote one: it is read when the command is
 * registered, so there is no later moment at which the module could supply it.
 *
 * ## A translated description is emitted as a thunk
 *
 * A `` desc: __`Build the app` `` is lifted as its catalog *key*, and what is
 * printed here is `` desc: () => __`Build the app` `` over an import of the
 * tag. The thunk is what `Command.desc` takes for exactly this: a value in an
 * object literal is evaluated when the module is imported, which for the tree
 * this prints is before `main()` has loaded a catalog, so the string form would
 * bake the English in. The import is emitted only when something in the tree
 * needs it, since a tree with no translated description should not name a
 * module it never reads.
 */

import { escapeUnseen, objectKey, quote } from '../template/emit.ts';
import type { BundledCommand, BundledExtension } from './bundled-extensions.ts';
import { RUNTIME } from './discover.ts';
import { TAG_EXPORT } from './i18n.ts';
import type { ResolvedCommand, ResolvedTree } from './tree.ts';
import * as nodePath from 'node:path';
import { pathToFileURL } from 'node:url';

/** How to print a tree. */
export interface GenerateOptions {
  /**
   * The directory the generated module will sit in.
   *
   * Every `import()` specifier is written relative to it, because that is what
   * a specifier in that module means.
   */
  readonly from: string;
  /**
   * How the binding is declared.
   *
   * `export const` by default, since the tree is usually a module of its own.
   * The generated executable wants a plain `const`, because there it is a
   * local that `main()` is handed rather than something anybody imports.
   */
  readonly declare?: string;
  /**
   * What to call the binding.
   *
   * Defaults to `commands`, which is the shape a schema wants it in:
   * `schema: { commands }`.
   */
  readonly name?: string;
  /**
   * Where the runtime comes from, for the `__` import a translated
   * description needs. `@ttylabs/sigil` by default, which is the only thing an
   * app depends on; `generateBin()` passes whatever it was told.
   */
  readonly runtime?: string;
}

/** Two spaces, since the repo's formatter uses them. */
const INDENT = '  ';

/**
 * The tag a translated description is printed over.
 *
 * Read from `i18n.ts` rather than spelled again, so the name the lift matched
 * and the name the emitter prints cannot come apart.
 */
const TAG = TAG_EXPORT;

/**
 * Prints a resolved tree as a module.
 *
 * @param tree - The tree.
 * @param options - Where the module lands, and what to call the export.
 * @param commandExtensions - The command modules that have sigil extensions bundled into them
 *   (SIG-1033): their `load` is written over by `bundleCommand()`. Only the generated
 *   executable defines that, so only it passes them, and a tree printed on its own has none.
 * @returns The module's source, newline-terminated.
 */
export function generateCommands(
  tree: ResolvedTree,
  options: GenerateOptions,
  commandExtensions: readonly BundledCommand[] = []
): string {
  const name = options.name ?? 'commands';
  const keyword = options.declare ?? 'export const';

  // the tag, when and only when a description in the tree is a catalog key.
  // Emitted here rather than left to the caller, because this is what knows
  // whether the literal it just printed names `__` -- a caller deciding would
  // be a second reading of the same tree, and the one that got it wrong would
  // print a module with an undefined tag in it
  const tag = translated(tree.commands)
    ? `import { ${TAG} } from ${quote(`${options.runtime ?? RUNTIME}/i18n`)};\n`
    : '';

  // the table each bundled module's `load` is written over with, by index
  const wrapped = new Map(
    commandExtensions.map((one, index) => [one.module, `bundledIn[${index}]`])
  );

  return `${tag}${keyword} ${name} = ${printCommands(tree.commands, options.from, 0, wrapped)};\n`;
}

/**
 * Whether anything in a tree carries a catalog key rather than a description.
 *
 * @param commands - The level to look at, and everything under it.
 * @returns Whether the `__` import is needed.
 */
function translated(commands: readonly ResolvedCommand[]): boolean {
  return commands.some(
    (command) => command.descTranslated === true || translated(command.commands)
  );
}

/**
 * Whether an object literal keyed by name would register a level other than as the
 * tree holds it, which is as the source app registers it.
 *
 * JavaScript lists integer keys first, ascending, whatever order they were written
 * in, and which command keeps a shared alias is the order. A routed `7.js` beside a
 * `+a.js` is moved, and so is a command named `7` under the key `seven` (SIG-1517).
 *
 * @param commands - The level.
 * @returns Whether the object would move or lose one.
 */
function reordered(commands: readonly ResolvedCommand[]): boolean {
  const names = commands.map((command) => command.name);
  const keys = Object.keys(Object.fromEntries(names.map((name) => [name, 0])));

  // fewer keys than names is two commands of one name, of which an object keeps one:
  // the runtime registers both, or the one whose feature is on
  return keys.length !== names.length || keys.some((name, index) => name !== names[index]);
}

/**
 * Prints one level of commands: an object literal keyed by name, or an array of
 * declarations that each carry one, where the object would move or lose one.
 *
 * @param commands - The commands.
 * @param from - The directory specifiers are relative to.
 * @param depth - How far in, for the indentation.
 * @param wrapped - The expression naming what is bundled into a module, by module.
 * @returns The literal.
 */
function printCommands(
  commands: readonly ResolvedCommand[],
  from: string,
  depth: number,
  wrapped: ReadonlyMap<string, string>
): string {
  if (!commands.length) {
    return '{}';
  }

  const pad = INDENT.repeat(depth + 1);
  // the runtime reads an array of declarations as it reads the object, with `name` in
  // the place of the key
  const listed = reordered(commands);
  const body = commands
    .map((command) => {
      const key = listed ? '' : `${quoteKey(command.name)}: `;
      return `${pad}${key}${printCommand(command, from, depth + 1, wrapped, listed)},`;
    })
    .join('\n');
  const [open, close] = listed ? ['[', ']'] : ['{', '}'];

  return `${open}\n${body}\n${INDENT.repeat(depth)}${close}`;
}

/**
 * Prints one command as an object literal.
 *
 * @param command - The command.
 * @param from - The directory specifiers are relative to.
 * @param depth - How far in, for the indentation.
 * @param wrapped - The expression naming what is bundled into a module, by module.
 * @param named - Whether it is in an array, so it says its own name.
 * @returns The literal.
 */
function printCommand(
  command: ResolvedCommand,
  from: string,
  depth: number,
  wrapped: ReadonlyMap<string, string>,
  named: boolean
): string {
  const pad = INDENT.repeat(depth + 1);
  const fields: string[] = named ? [`${pad}name: ${quote(command.name)},`] : [];

  // the keys are written in the order a reader wants them: what it is, then how
  // to get it, then what is under it -- so a nested tree reads top-down rather
  // than opening with a subtree and mentioning the command afterwards
  if (command.desc !== undefined) {
    // a key is printed as a thunk over the tag rather than as the string,
    // because the catalog is loaded after this module is evaluated
    const desc = command.descTranslated
      ? `() => ${TAG}${backtick(command.desc)}`
      : quote(command.desc);
    fields.push(`${pad}desc: ${desc},`);
  }

  // routing a placeholder declares, which a built app has no other source for:
  // the runtime reads both when the command is registered, before its module
  // could be loaded
  if (command.alias?.length) {
    fields.push(`${pad}alias: [${command.alias.map(quote).join(', ')}],`);
  }

  if (command.default !== undefined) {
    fields.push(`${pad}default: ${command.default},`);
  }

  if (command.feature !== undefined) {
    fields.push(`${pad}feature: ${quote(command.feature)},`);
  }

  if (command.hidden !== undefined) {
    fields.push(`${pad}hidden: ${command.hidden},`);
  }

  // read where argv is matched, off the loaded command, and a placeholder's is what
  // the merge hands a module that left it `undefined` -- so a built app that did not
  // carry it would parse the rest of argv as its own
  if (command.passthrough !== undefined) {
    fields.push(`${pad}passthrough: ${command.passthrough},`);
  }

  if (command.module) {
    const load = `import(${quote(specifier(from, command.module))})`;
    // what was bundled into the module is written over what it exports, as the schema's
    // is over the schema's (SIG-1033)
    const table = wrapped.get(command.module);
    fields.push(
      `${pad}load: () => ${table === undefined ? load : `${load}.then((mod) => bundleCommand(mod, ${table}))`},`
    );
  }

  if (command.commands.length) {
    // a directory's subcommands were walked, and its `index` module's own add to them as
    // they do from source, which the runtime cannot tell without being told (SIG-1460)
    if (command.kind === 'directory' && command.module) {
      fields.push(`${pad}[Symbol.for('@ttylabs/sigil.walkedCommands')]: true,`);
    }
    fields.push(`${pad}commands: ${printCommands(command.commands, from, depth + 1, wrapped)},`);
  }

  if (!fields.length) {
    // a directory with nothing in it that this could say anything about. The
    // runtime still registers it, so an empty literal is the honest print
    return '{}';
  }

  return `{\n${fields.join('\n')}\n${INDENT.repeat(depth)}}`;
}

/**
 * The import specifier that reaches a module from the generated one.
 *
 * @param from - The directory the generated module sits in.
 * @param module - The module, as an absolute path.
 * @param path - The path functions that spelled both, this platform's by default; a test
 *   passes `win32` to ask what Windows would write from any machine.
 * @returns The specifier, with forward slashes and an explicit `./`.
 */
export function specifier(
  from: string,
  module: string,
  path: Pick<typeof nodePath, 'relative' | 'sep'> = nodePath
): string {
  // `sep` rather than a literal backslash, so the swap is the running
  // platform's separator rather than a guess about which one it was
  const parts = path.relative(from, module).split(path.sep).join('/');

  // a specifier with no leading `./` is a package specifier to every resolver
  // there is, so `commands/build.js` would be looked for in `node_modules`
  return parts.startsWith('.') ? parts : `./${parts}`;
}

/**
 * A key, quoted only where it has to be.
 *
 * A command name is whatever a file was called, so it may be anything a file
 * name can be -- `my-command` is the ordinary case and is not an identifier,
 * and `__proto__` is the one that is not a key in a literal at all, bare or
 * quoted, so `objectKey()` writes it computed (SIG-634).
 *
 * @param name - The key.
 * @returns It, bare or quoted.
 */
function quoteKey(name: string): string {
  return name !== '__proto__' && /^[A-Za-z_$][\w$]*$/.test(name) ? name : objectKey(name);
}

/**
 * A catalog key as the template literal a `__` tag reads.
 *
 * It has to be a template literal rather than a quoted string, because `__` is
 * a tag and there is no call form of it -- and the key it looks up is built
 * from the *cooked* quasis, so what is emitted has to cook back to exactly the
 * key that was lifted. Hence the escapes: a backtick would end the template, a
 * `${` would open an interpolation, and a backslash would consume whatever came
 * after it. The newlines are escaped for legibility rather than for
 * correctness, since a raw one in a template literal cooks to itself.
 *
 * The backslash goes first, or every escape this adds is then escaped again.
 *
 * @param value - The key.
 * @returns Its source, backticks included.
 */
function backtick(value: string): string {
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll('`', '\\`')
    .replaceAll('${', '\\${')
    .replaceAll('\r', '\\r')
    .replaceAll('\n', '\\n');

  // every other control character and the two line separators, by the rule
  // `quote()` uses: the untranslated path escaped `ESC`, `DEL` and C1 while
  // this one wrote them raw into the module (SIG-353). `\uXXXX` cooks back to
  // the character, so the key the tag looks up is unchanged
  return `\`${escapeUnseen(escaped)}\``;
}

/**
 * What a schema export may be, as the end of the sentence that refuses one.
 *
 * One sentence for the two places that refuse: the entry `sigil build`
 * generates, when the export resolves to something that is not an object, and
 * `sigil reference`, which reads the same export. Two wordings of one rule is
 * how the two came to disagree about it (SIG-353).
 */
export const SCHEMA_EXPORT: string =
  'a sigil app\'s entry has a default export (or a "schema" export) that is the schema object, a function returning one, or a Promise of one';

/**
 * How a generated module reads what the app exported, which is the same text in
 * the executable and in the extension: one rule for what counts as the app's
 * schema, written once so the two cannot come to read it differently.
 */
const DECLARED = `// spread rather than \`app.default ?? app.schema\`, which is a *static*
// reference to a named export the module need not have -- a bundler resolves
// that at build time and warns that it will always be undefined. Copying the
// namespace asks at run time, which is when the answer is known
const exported = { ...app };
const declared = exported.default ?? exported.schema;`;

/**
 * The baked tree as the local the generated module hands `main()`.
 *
 * @param options - What the build bakes in.
 * @returns The `const commands = ...` statement.
 */
function printedTree(options: GenerateBinOptions): string {
  const { commandExtensions, from, runtime = RUNTIME, tree } = options;
  return generateCommands(
    tree,
    { declare: 'const', from, name: 'commands', runtime },
    commandExtensions
  );
}

/**
 * Prints the executable a built app runs, which the app does not write.
 *
 * The Next.js answer to "where is the app's entry": there is not one. Routes
 * are a directory convention and the framework supplies the server -- and in
 * standalone mode it *generates* one. The same applies here. A sigil bin is a
 * shebang, an import, and a call to `main()`; nobody should have to write it,
 * and a build that has to go looking for it is a build that can pick the wrong
 * file.
 *
 * What the app supplies is its `commands/` and a module exporting its schema --
 * the name, the root options, the hooks. This composes the two, so there is no
 * source transform anywhere: the baked tree is passed *over* whatever the
 * schema said about `commands`, which is the one property the build knows
 * better than the app does.
 *
 * The schema export may be a function, because `packages/cli` writes one and
 * because a schema that reads the environment has to be built rather than
 * declared. It is called once, at startup, exactly where the app would have
 * called it -- and **awaited**, as is an export that is itself a Promise, so an
 * `async` schema is a schema rather than a Promise spread into nothing
 * (SIG-353). `sigil reference` awaits the same export, and two commands of one
 * toolchain disagreeing about what a valid schema export is was the defect. A
 * schema that throws or rejects is rendered by `errorHandler()` and sets the
 * exit code, as anything `main()` catches is, rather than reaching Node's
 * uncaught-error report with a stack and a line of minified source.
 *
 * @param options - Where the generated module lands, what it imports, and the
 *   tree it bakes in.
 * @returns The module's source, newline-terminated.
 */
export function generateBin(options: GenerateBinOptions): string {
  const { crashes = 'message', extension, from, runtime = RUNTIME, schemaModule, wrap } = options;

  if (extension !== undefined) {
    return generateMountedBin(options, extension);
  }

  const { bakeSettings, compose } = bakedSchema(options);

  // The schema is resolved, composed with the baked tree and then handed to
  // `main()` in one chain, so that everything the app's export can do before
  // `main()` exists is one rule:
  //
  // - whatever was exported is awaited, a function's result or the export
  //   itself, so an `async` function, a sync one returning a Promise and a
  //   Promise exported outright are all a schema (SIG-353). Awaiting a plain
  //   object hands it straight back
  // - what that resolves to has to be an object, as `sigil reference` requires,
  //   so a Promise of a function or a `null` is refused with the sentence
  //   reference uses rather than spread into an app with no name or options
  // - anything that throws on the way -- the function, a rejection, the refusal
  //   above, or a getter the spread in `compose()` reads -- is rendered by
  //   `errorHandler()`, the message and no stack, with the exit code
  //   `errorExitCode()` gives it, because there is no `main()` yet to catch it
  //   and Node's own report prints a whole minified line of the bundle. The
  //   built-in handler and no other, since the settings that could name another
  //   are on the schema that just failed to arrive
  //
  // The second argument to the **last** `.then()` and not a `.catch()`, so that
  // only what comes before `main()` is routed there: `main()` handles its own
  // errors, and with `errorHandler: false` it rejects on purpose, which has to
  // stay a rejection the app asked for. That is also why the spread is a step of
  // its own rather than inside the call: in the last `.then()`'s fulfilment
  // handler, a getter that throws would escape the handler beside it
  const run = `Promise.resolve()
  .then(() => (typeof declared === 'function' ? declared() : declared))
  .then(compose)
  .then(
    (schema) => main({ schema }),
    (err) => errorHandler(err, { crashes: ${quote(crashes)} }),
  )`;

  // `await` at module scope is the ordinary shape and the one thing a CommonJS
  // bundle cannot hold: rolldown refuses it outright with
  // `Top-level await is currently not supported with the 'cjs' output format`,
  // so the entry a Node single executable is built from awaits the same chain
  // inside an async function instead -- the schema's resolution included, since
  // it is part of the chain. It is the *same* code either way: the IIFE is not
  // caught, so what the chain leaves rejected -- only `main()` with
  // `errorHandler: false` -- is an unhandled rejection exactly as a top-level
  // `await` leaves it
  const dispatch = wrap ? `void (async () => {\n  await ${run};\n})();` : `await ${run};`;

  return `#!/usr/bin/env node
// Generated by sigil build. Do not edit.
import { CLIError, errorHandler, main } from ${quote(runtime)};
import * as app from ${quote(specifier(from, schemaModule))};

${printedTree(options)}
${DECLARED}

// \`commands\` last, because the baked tree is the one property the build knows
// better than the app does -- everything else is the app's own. Anything but an
// object is refused here, as \`sigil reference\` refuses it
${compose}

// what a crash prints: this is a built app, so the answer is baked and the
// schema's own wins
${bakeSettings}

// the schema may be an object, a function (async or not) or a Promise of one,
// and is awaited whichever it is. Anything that throws before \`main()\` is
// called is rendered by \`errorHandler()\`, since there is no \`main()\` yet to
// catch it -- and only that: what \`main()\` rejects with, which
// \`errorHandler: false\` asks for, stays a rejection
${dispatch}
`;
}

/**
 * Prints the module a host mounts, which is the executable with nothing run.
 *
 * A built app's entry calls `main()` at module scope, so importing it runs the
 * app, and nothing it writes exports the schema -- which is all an extension
 * host wants (SIG-994). This is everything the executable has up to and
 * including `compose()`, and the default export is the rest of what the
 * executable does before `main()`: resolve what the app exported and compose it
 * with the baked tree. Importing it runs nothing.
 *
 * It is the same text as the executable's by construction -- `DECLARED` and
 * `bakedSchema()` are shared -- so the schema a host mounts is the schema the
 * app's own bin runs, version and baked tree included. `settings` rides along as
 * the executable's does and is ignored by a host, which has its own.
 *
 * The export is a function of the host's mount context returning a Promise, and the app's
 * own schema, when it is a function, is called with that context (SIG-1060). It is awaited
 * inside it: a function (async or not), a Promise and an object are all a
 * schema, as they are for the executable. What it throws is the host's to
 * report; there is no `main()` here to route it through.
 *
 * @param options - Where the generated module lands, what it imports, and the
 *   tree it bakes in. `wrap` and `extension` are meaningless here.
 * @returns The module's source, newline-terminated.
 */
export function generateExtension(options: GenerateBinOptions): string {
  const { from, runtime = RUNTIME, schemaModule } = options;
  const { bakeSettings, compose } = bakedSchema(options);

  return `// Generated by sigil build. Do not edit.
import { CLIError } from ${quote(runtime)};
import { loadMountedCatalog } from ${quote(`${runtime}/i18n`)};
import * as app from ${quote(specifier(from, schemaModule))};

${printedTree(options)}
${DECLARED}

${compose}

${bakeSettings}

// what a host mounts: the app's schema, resolved and composed with the baked
// tree, and nothing run. Called once by the host when argv names this extension, with
// what the host knows that this copy of the runtime cannot read: its locale. The app's own
// schema function is handed that same context, as a module loaded from source is, so what it
// builds can read the host's locale. The catalog is loaded at the point a built app loads its
// own, once the schema is known, so this copy's __ answers in the host's language and the
// host's own is not touched
export default async (context) => {
  const schema = compose(await (typeof declared === 'function' ? declared(context) : declared));
  await loadMountedCatalog(context, schema.locales);
  return schema;
};
`;
}

/**
 * Prints the executable of an app whose schema lives in a module of its own.
 *
 * The same startup as the single-file executable, minus everything that moved:
 * it imports the extension module for the schema and keeps what has to be
 * the executable's -- the shebang, `main()`, and the routing of what goes wrong
 * before `main()` exists to `errorHandler()`. That routing is the reason the
 * chain is spelled the way it is in `generateBin()`, and it is the same chain:
 * a schema that throws or rejects is rendered rather than reaching Node's
 * uncaught-error report.
 *
 * @param options - What the build bakes in; `crashes` is the one it needs.
 * @param extension - The specifier of the extension module, from the entry.
 * @returns The module's source, newline-terminated.
 */
function generateMountedBin(options: GenerateBinOptions, extension: string): string {
  const { crashes = 'message', runtime = RUNTIME, wrap } = options;

  if (wrap) {
    // not a case to degrade quietly: the two options are about different
    // bundles, and a CommonJS executable has nowhere to put a second entry
    throw new Error('A mountable extension is an ES module; it cannot be built as CommonJS');
  }

  return `#!/usr/bin/env node
// Generated by sigil build. Do not edit.
import { errorHandler, main } from ${quote(runtime)};
import schema from ${quote(extension)};

// the schema is resolved by the extension module, which is what a host mounts
// as well. Anything that throws before \`main()\` is called is rendered by
// \`errorHandler()\`, since there is no \`main()\` yet to catch it -- and only
// that: what \`main()\` rejects with, which \`errorHandler: false\` asks for,
// stays a rejection
await Promise.resolve()
  .then(() => schema())
  .then(
    (schema) => main({ schema }),
    (err) => errorHandler(err, { crashes: ${quote(crashes)} }),
  );
`;
}

/**
 * The two functions every generated schema carries, whichever file they land in.
 *
 * `compose()` is the baked tree written over what the app exported, and `bake()`
 * is what a crash prints. They are one text for the executable that calls
 * `main()` itself and for the extension a host mounts, because two copies of
 * "what a built app's schema is" is how a host would come to see a different app
 * from the one its own bin runs (SIG-994).
 *
 * @param options - What the build bakes in.
 * @returns The two functions' source.
 */
function bakedSchema(options: GenerateBinOptions): { bakeSettings: string; compose: string } {
  const { crashes = 'message', defaultLocale, version } = options;

  // baked as a *fallback*, and a string the schema states wins over it -- so
  // the same app answers `--version` the same from source and built (SIG-536).
  // The bake exists because a bundle has no `package.json` beside it: an app
  // reading its own version off `import.meta.url` is reading a path that points
  // wherever the bundle was written. That reason is about a version the schema
  // *computes*, and it is measured rather than assumed:
  //
  // - a **function** (`version: () => readFileSync(new URL('../package.json',
  //   import.meta.url))`, the spelling `Schema.version` documents for exactly
  //   this) is called only for `--version`, so the bundle answers the manifest's
  //   by coincidence when the schema module sits as deep as `dist/` does and
  //   throws `ENOENT` -- or reads the wrong file, a `package.json` one directory
  //   up -- when it does not. The manifest's version replaces it, as it always
  //   did
  // - a **string** is what the app stated, and replacing it was the defect. The
  //   one string the bake used to rescue is a version computed at import time
  //   from such a read that resolves to the *wrong* file, which is now what the
  //   app prints. One that throws at import never reached this line -- `import
  //   * as app` runs before `compose()` -- so the override was not saving that
  //   case either. A computed string cannot be told from a stated one once it
  //   is a string, and the app that computes its version eagerly -- from a path
  //   or from `process.env.npm_package_version`, unset outside a package
  //   manager -- is told to use the function spelling
  // - nothing declared at all is the ordinary case, and the manifest fills it in
  const bakedVersion =
    version === undefined
      ? ''
      : `\n    version: typeof schema.version === 'string' ? schema.version : ${quote(version)},`;

  // baked for the reason the version is: the runtime cannot read `sigil.json`,
  // because reading a file at startup is what `locales` being a map rather than
  // a directory convention exists to avoid. It is the *bottom* of the locale
  // chain, so this says what the app ships in and every environment variable
  // still beats it. A `defaultLocale` the schema declares wins over it, as a
  // version string does and for the same reason, with none of the version's
  // exception: nothing computes a locale from a path, so there is no case the
  // config has to rescue. The app that states a default in its schema and
  // another in `sigil.json` means the schema's, and gets it built as it does
  // from source
  const bakedLocale =
    defaultLocale === undefined
      ? ''
      : `\n    defaultLocale: schema.defaultLocale ?? ${quote(defaultLocale)},`;

  // what a crash prints, baked because this *is* the "built" the setting is
  // about: nothing at run time can tell a bundle from the source it came from, so
  // the build says so. It rides `schema.settings` rather than the call to
  // `main()`, so that a command composing another app with `schema:
  // state.schema` runs it under the same answer. The schema's own `crashes`
  // wins over it, as a version string does and for the same reason -- an app that
  // says `'stack'` in its schema means it -- and a `settings` that is not
  // an object is handed on as it is, so `main()` refuses it as it refuses it
  // from source. The answer is written a second time under a `Symbol.for()` key on
  // the object `compose()` returns, because `settings` is the one place that can
  // fail to be read: the crash that refusing a bad one is has to print as a built
  // app's does, and a data property of a literal cannot throw when read -- `main()`
  // asks it last, after every setting. The prototype is kept (`Object.create()`, not a spread),
  // because a settings object whose values are on one is read the same from both
  const bakeSettings = `function bake(settings) {
  if (settings === undefined) {
    return { crashes: ${quote(crashes)} };
  }
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    return settings;
  }
  return Object.create(settings, {
    crashes: {
      enumerable: true,
      value: settings.crashes === undefined ? ${quote(crashes)} : settings.crashes,
    },
  });
}`;

  // \`commands\` last, because the baked tree is the one property the build
  // knows better than the app does -- everything else is the app's own, the
  // version and the default locale included: they are written over the spread
  // only to fill in what it did not carry
  const compose = `${bundledExtensions(options)}function compose(schema) {
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
    throw new CLIError(${quote(`This app's entry exports no schema: ${SCHEMA_EXPORT}.`)});
  }
  return {
    ...schema,
    commands,${options.extensions?.length ? '\n    ...bundle(schema.extensions),' : ''}
    settings: bake(schema.settings),
    [Symbol.for('@ttylabs/sigil.builtCrashes')]: ${quote(crashes)},${bakedVersion}${bakedLocale}
  };
}`;

  return { bakeSettings, compose };
}

/**
 * Prints the sigil extensions the build bundled, and the function that writes them onto
 * the schema's own `extensions`.
 *
 * Nothing at all for an app that bundles none, so what is generated for it is what it
 * always was. Each entry is what the build read on the machine that built -- the
 * description, where the module was -- beside a `load` the bundler follows, so the module
 * is a chunk of the app and is imported when argv names the extension. The runtime reads
 * it off the declaration (`BUNDLED` in the runtime's `extensions/extension.ts`) instead of
 * a directory the machine it runs on does not have.
 *
 * It is written **over** the schema's own value and only where that still says what the
 * build read: the declaration the app wrote -- its `alias`, `hidden` and `desc` --
 * is kept whole, and an entry whose path is no longer the literal the build read is left
 * a mount made at run time. `schema.extensions` may be anything by then (a spread of
 * `installedExtensions()` has been resolved, or has not), so a value that is not an
 * object is handed on as it is.
 *
 * @param options - What the build bakes in.
 * @returns The source, or an empty string.
 */
function bundledExtensions(options: GenerateBinOptions): string {
  const { commandExtensions = [], extensions = [], from } = options;
  if (!extensions.length && !commandExtensions.length) {
    return '';
  }

  const inCommands = commandExtensions.length
    ? `
// the same for what the commands declare (SIG-1033): one table for each command module that
// has something bundled, written over what its \`load\` imports. \`site\` is the entries of the
// module's own declaration and of the inline commands it holds, by name
const bundledIn = [
${commandExtensions.map((one) => `  ${printSite(siteOf(one), from, 1)},`).join('\n')}
];

function bundleCommand(mod, site) {
  const def = mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod;
  // what is not an object is the loader's to refuse, in its own words
  return isCommand(def) ? { default: bundleSite(def, site) } : mod;
}

function bundleSite(def, site) {
  const bundled = { ...def, ...(site.extensions && bundle(def.extensions, site.extensions)) };
  if (site.commands && isObject(def.commands)) {
    const commands = { ...def.commands };
    for (const [name, inner] of Object.entries(site.commands)) {
      if (isCommand(commands[name])) {
        commands[name] = bundleSite(commands[name], inner);
      }
    }
    bundled.commands = commands;
  }
  return bundled;
}

// what the loader accepts of a command module, which is any object and not a list
function isCommand(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}
`
    : '';

  return `// the sigil extensions the schema declares with a literal path, read when the app was
// built and bundled into it: a built app has no directory to find them in
const bundled = ${printEntries(extensions, from, 0)};

// \`table\` written over what an \`extensions\` declares, where it still declares what was read
function bundle(extensions, table = bundled) {
  // a plain object only, as the runtime asks, so a Map or a list is refused there in its own words
  if (Object.prototype.toString.call(extensions) !== '[object Object]') {
    return {};
  }
  const mounts = { ...extensions };
  for (const [key, { declared, ...baked }] of Object.entries(table)) {
    const entry = mounts[key];
    if ((typeof entry === 'string' ? entry : entry?.path) === declared) {
      mounts[key] = {
        ...(typeof entry === 'string' ? { path: entry } : entry),
        [Symbol.for('@ttylabs/sigil.bundledExtension')]: baked,
      };
    }
  }
  return { extensions: mounts };
}
${inCommands}
`;
}

/** What is bundled into one command module, as the nest of its inline commands. */
interface Site {
  commands: Map<string, Site>;
  extensions: readonly BundledExtension[];
}

/**
 * The sites of one command module: its own, and each inline command's under its name.
 *
 * @param bundled - The module and where in it each map is.
 * @returns The root site, whose \`commands\` hold the sites of the inline commands.
 */
function siteOf(bundled: BundledCommand): Site {
  const root: Site = { commands: new Map(), extensions: [] };

  for (const { at, bundled: extensions } of bundled.sites) {
    let site: Site = root;
    for (const name of at) {
      let next = site.commands.get(name);
      if (!next) {
        next = { commands: new Map(), extensions: [] };
        site.commands.set(name, next);
      }
      site = next;
    }
    site.extensions = extensions;
  }

  return root;
}

/**
 * Prints a site as an object literal.
 *
 * @param site - The site.
 * @param from - The directory the generated module sits in.
 * @param depth - How far in, for the indentation.
 * @returns The literal.
 */
function printSite(site: Site, from: string, depth: number): string {
  const pad = INDENT.repeat(depth + 1);
  const fields: string[] = [];

  if (site.extensions.length) {
    fields.push(`${pad}extensions: ${printEntries(site.extensions, from, depth + 1)},`);
  }

  if (site.commands.size) {
    const inner = [...site.commands]
      .map(
        ([name, nested]) =>
          `${pad}${INDENT}${quoteKey(name)}: ${printSite(nested, from, depth + 2)},`
      )
      .join('\n');
    fields.push(`${pad}commands: {\n${inner}\n${pad}},`);
  }

  return `{\n${fields.join('\n')}\n${INDENT.repeat(depth)}}`;
}

/**
 * Prints the bundled entries of one map as an object literal.
 *
 * Each is what the build read on the machine that built -- the description, where the
 * module was -- beside a \`load\` the bundler follows.
 *
 * @param extensions - The entries.
 * @param from - The directory the generated module sits in.
 * @param depth - How far in, for the indentation.
 * @returns The literal; \`{}\` for none.
 */
function printEntries(
  extensions: readonly BundledExtension[],
  from: string,
  depth: number
): string {
  if (!extensions.length) {
    return '{}';
  }

  const pad = INDENT.repeat(depth + 1);
  const inner = `${pad}${INDENT}`;
  const entries = extensions
    .map((extension) => {
      const fields = [
        `${inner}declared: ${quote(extension.declared)},`,
        ...(extension.desc === undefined ? [] : [`${inner}desc: ${quote(extension.desc)},`]),
        `${inner}id: ${quote(extension.id)},`,
        `${inner}load: () => import(${quote(moduleSpecifier(from, extension.module))}),`,
      ];
      return `${pad}${quoteKey(extension.key)}: {\n${fields.join('\n')}\n${pad}},`;
    })
    .join('\n');

  return `{\n${entries}\n${INDENT.repeat(depth)}}`;
}

/**
 * The specifier of a bundled extension's module, from the generated entry.
 *
 * It is outside the app as often as not, so `relative()` may answer with something
 * that is not relative at all -- another drive, or a UNC share -- and a path cannot be
 * written relative to the entry. A `file:` URL names such a module wherever the entry is
 * (`file:///D:/ext/index.js`, `file://host/share/ext/index.js`), and percent-escapes what a
 * URL has to. The bundler is the only reader of this specifier -- the entry is its input --
 * and it resolves a `file:` URL to the same module as the path (measured on POSIX; the
 * Windows forms are unverified). A drive path would be a scheme to Node's own loader
 * (SIG-1043).
 *
 * @param from - The directory the generated module sits in.
 * @param module - The module, absolute.
 * @param path - The path functions that spelled both, this platform's by default; a test
 *   passes `win32` to ask what Windows would write from any machine.
 * @returns The specifier, with forward slashes.
 */
export function moduleSpecifier(
  from: string,
  module: string,
  path: Pick<typeof nodePath, 'isAbsolute' | 'relative' | 'sep'> = nodePath
): string {
  return path.isAbsolute(path.relative(from, module))
    ? pathToFileURL(module, { windows: path.sep === '\\' }).href
    : specifier(from, module, path);
}

/** How to print the generated executable. */
export interface GenerateBinOptions {
  /**
   * The sigil extensions to bundle, which the schema declares with a literal path
   * (SIG-1012). Absent or empty leaves the generated module exactly as it was.
   */
  readonly extensions?: readonly BundledExtension[];
  /**
   * The command modules that have sigil extensions bundled into them (SIG-1033): the same
   * entries as `extensions`, for the `extensions` a command declares, written over what its
   * module exports when the tree's `load` imports it.
   */
  readonly commandExtensions?: readonly BundledCommand[];
  /**
   * What a crash prints in the app this writes, from `"crashes"` in `sigil.json`.
   *
   * `'message'` when the config says nothing, which is the whole of what makes a
   * built app print a generic line where the same app from source prints a
   * stack. Baked beneath the schema's own `settings.crashes`, which wins.
   */
  readonly crashes?: 'message' | 'stack';
  /**
   * The locale to fall back on, from `"locale"` in `sigil.json`.
   *
   * Written beside the version and the baked tree, and absent when the config
   * names none -- which leaves whatever the app's own schema said. A value the
   * schema declares wins over this one, the way a version string does.
   */
  readonly defaultLocale?: string;
  /**
   * The specifier of the extension module the executable imports its schema
   * from, which makes the executable the short one (SIG-994).
   *
   * Absent for the ordinary single-file executable, which holds its schema
   * itself. Present when `generateExtension()` wrote the other half, which is
   * what a host mounts and what the executable then only calls. Incompatible
   * with `wrap`: an extension is an ES module.
   */
  readonly extension?: string;
  /**
   * The app's version, read from its manifest at build time.
   *
   * Baked because a bundle has no `package.json` beside it to read at run
   * time, and used where the schema declares no string `version` of its own:
   * a string it states wins, a function it declares is replaced. Left out when
   * the manifest names none, which leaves whatever the app's own schema said.
   */
  readonly version?: string;
  /** The directory the generated module will sit in. */
  readonly from: string;
  /** Where `main` comes from. */
  readonly runtime?: string;
  /** The app module exporting its schema. */
  readonly schemaModule: string;
  /** The command tree to bake in. */
  readonly tree: ResolvedTree;
  /**
   * Whether to put the startup -- resolving the schema and the `main()` call
   * it feeds -- inside an async function.
   *
   * Off by default, which is the ordinary top-level `await` -- the shape every
   * built app has had and the one to leave alone. On is for a bundle that has
   * to come out as CommonJS, where a top-level `await` is not merely
   * discouraged but refused: rolldown answers
   * `Top-level await is currently not supported with the 'cjs' output format`,
   * and CommonJS has no way to express it.
   *
   * What asks for that is `sigil package --runtime node`, because a Node single
   * executable runs its embedded main script as CommonJS. See `compile.ts`.
   */
  readonly wrap?: boolean;
}
