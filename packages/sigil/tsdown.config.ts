import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type UserConfig } from 'tsdown';

/**
 * The control characters a terminal would act on, escaped in what ships.
 *
 * `src/ansi/codes.ts` builds `ESC` with `String.fromCharCode()` precisely so a
 * raw control character never sits in the source -- and the minifier constant-
 * folds that straight back into a raw byte, which undoes the care where nobody
 * was looking for it. It matters because a raw `ESC` in a *shipped* file is a
 * sequence waiting for something to print it, and Node prints the offending
 * source line on an uncaught error: a crash anywhere inside `style.mjs` wrote
 * `ESC ] 8 ; ;` to the user's terminal and left every line after it inside a
 * hyperlink that nothing ever closed. A CLI that dies must not take the
 * terminal with it, which is the rule the alternate screen and the cursor
 * already follow.
 *
 * `\t`, `\n` and `\r` are left alone: they are the file's own formatting, and a
 * terminal does nothing surprising with them. Everything else in C0, `DEL` and
 * C1 -- where U+009B is a CSI all by itself, and is in `codes.ts` -- becomes a
 * `\xNN` escape, which is the same string to JavaScript and inert to a
 * terminal. Asserted by `should ship no raw control character` in
 * `packages/cli/test/cli.test.ts`, which reads every package's `dist/`, because
 * a build that quietly stops doing this looks exactly like one that does.
 *
 * `\xNN` is the same *cooked* string and not the same `.raw`, so a raw control
 * character inside a tagged template would be rewritten into something a tag
 * reading `strings.raw` sees differently -- and the toolchain's copy of this
 * pass, in `packages/cli/src/build/escape-chunks.ts`, refuses a build rather
 * than do that, and moves the sourcemap with the columns it widens (SIG-394).
 * This copy needs neither: it writes no sourcemap, and `sources.test.ts` holds
 * this package's sources free of a raw control character, which the minifier
 * never folds into a quasi a tag reads. So there is nothing here for either to
 * act on, and a mechanism with nothing to act on is not added.
 */
/**
 * Every control character, as a property rather than as a range.
 *
 * `\p{Cc}` is exactly C0, `DEL` and C1 -- the same set the class
 * `[\u0000-\u0008\u000B...]` spelled out, checked against all 1,112,064 code
 * points -- and it names what is being matched instead of enumerating it. It
 * carries no control character, escaped or otherwise, so `no-control-regex` has
 * nothing to say and there is no suppression to keep in place.
 *
 * Which is the half worth knowing: the class was covered by an
 * `eslint-disable-next-line`, and in the toolchain's copy of this pass the
 * formatter later wrapped the call, moved the regex to its own line, and left
 * the comment above the line it had been written over. A suppression a
 * formatter can detach from its target is one that stops working without
 * anybody editing it.
 */
const CONTROL = /\p{Cc}/gu;

/** The three a file is allowed to keep, because they are its own formatting. */
const FORMATTING = new Set(['\t', '\n', '\r']);

const escapeControls = {
  generateBundle(_options: unknown, bundle: Record<string, { code?: string; type: string }>) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type === 'chunk' && chunk.code) {
        chunk.code = chunk.code.replaceAll(CONTROL, (c) =>
          FORMATTING.has(c)
            ? c
            : `\\x${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`
        );
      }
    }
  },
  name: 'escape-control-characters',
};

/**
 * The update worker, baked into `dist/updates.mjs` as a string.
 *
 * `src/updates/worker.ts` is piped into a runtime rather than imported on the
 * spawned path, and a file nothing imports is a file no bundler can see -- so
 * `workerSource()` read it off a path relative to its own module URL, which
 * points wherever the bundle was written. Every app `sigil build` produced
 * died on `ENOENT` the first time it checked for an update, with the build
 * reporting complete success, and the framework's own module was the one
 * reading a file it could not reach.
 *
 * So the read is replaced with the bytes. The module keeps its disk read from
 * source, which is what lets the worker stay an ordinary type-checked module
 * and what keeps both paths piping the same text; here there is nothing to
 * read from. `test/dist.test.ts` asserts the result, because a build that
 * quietly stops doing this looks exactly like one that does.
 */
const inlineWorker = {
  name: 'inline-update-worker',
  transform: {
    filter: { id: /src[/\\]updates[/\\]worker-source\.ts$/ },
    handler(code: string) {
      // the module is replaced whole, so an export added to it would work
      // from source and be gone once bundled -- which is the same shape as
      // the defect this plugin exists for. Refused here rather than left to
      // a comment, because it already happened once.
      const exports = code.match(/^export /gm) ?? [];
      if (exports.length !== 1) {
        throw new Error(
          `worker-source.ts must export workerSource() and nothing else; found ${exports.length} exports`
        );
      }

      const source = readFileSync(new URL('./src/updates/worker.ts', import.meta.url), 'utf-8');
      return {
        code: `export function workerSource() {\n  return ${JSON.stringify(source)};\n}\n`,
        map: null,
      };
    },
  },
};

/**
 * One entry per component subpath, read off the manifest rather than listed here.
 *
 * `@ttylabs/sigil/components/<name>` is built from `src/components/subpaths/<name>.ts`
 * -- the names the barrel exports from `src/components/<name>.ts`, and nothing
 * else the module exports for its siblings -- for every one of them. So the build
 * entries are a rule over the `exports` map rather than a second list of fifty-odd
 * names to keep beside it: the manifest has to name each subpath anyway, since
 * `exports` cannot be computed, and that makes it the one place a component is
 * published. `test/component-subpaths.test.ts` holds that list to
 * `src/components/` itself, so a module added without a subpath, or a subpath
 * with no module behind it, fails there. The entries below are written out
 * because each maps to a source path of its own.
 */
function componentEntries(): Record<string, string> {
  const manifest = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'));
  const entries: Record<string, string> = {};

  for (const subpath of Object.keys(manifest.exports as Record<string, unknown>)) {
    const name = /^\.\/components\/([a-z][a-z0-9-]*)$/.exec(subpath)?.[1];
    if (name) {
      entries[`components/${name}`] = `./src/components/subpaths/${name}.ts`;
    }
  }

  return entries;
}

/**
 * The names of the framework's own components, which the minifier must leave be.
 *
 * An owner path in a coded error is `in <App> > <For> > effect`, and the `For` in
 * it is `Function.prototype.name`, which a minified build had renamed to `B`
 * (SIG-902). `keepNames` is the blunt answer and costs about ten percent on the
 * renderer and template entries, because it names every function in the bundle;
 * what is wanted is the thirty-one that an app calls as `<Name>`. So they are
 * `mangle.reserved`: a binding already carrying a reserved name keeps it, and a
 * declaration kept is a declaration whose `.name` is what the source says.
 *
 * Read off the source rather than listed, so a component added tomorrow is
 * reserved without anybody remembering to: a component is an exported function
 * whose name is capitalized, which is the convention `<Name>` already relies on
 * and is exactly the set today (`Fragment` is the one that is not called).
 * `test/dist-component-names.test.ts` imports the built entries and asks each one for its name.
 */
function componentNames(): string[] {
  const names = new Set<string>();
  const dir = fileURLToPath(new URL('./src/', import.meta.url));
  for (const file of readdirSync(dir, { recursive: true, encoding: 'utf-8' })) {
    if (file.endsWith('.ts') && !file.endsWith('.d.ts')) {
      const source = readFileSync(join(dir, file), 'utf-8');
      for (const match of source.matchAll(/^export function ([A-Z][A-Za-z0-9_]*)/gm)) {
        names.add(match[1]!);
      }
    }
  }
  return [...names].sort();
}

const config: UserConfig = defineConfig({
  // Every entry here must have a matching subpath in the package's `exports`
  // map, and vice versa; `test/exports.test.ts` asserts they stay in sync.
  entry: {
    ...componentEntries(),
    ansi: './src/ansi/index.ts',
    app: './src/renderer/app.ts',
    canvas: './src/canvas/index.ts',
    coerce: './src/util/coerce.ts',
    components: './src/components/index.ts',
    config: './src/config/index.ts',
    element: './src/element/index.ts',
    'error-handler': './src/error-handler.ts',
    form: './src/form/index.ts',
    help: './src/help/index.ts',
    i18n: './src/i18n/index.ts',
    'i18n-keys': './src/i18n/keys.ts',
    input: './src/input/index.ts',
    'internal/routes': './src/parser/command/routes.ts',
    'jsx-dev-runtime': './src/template/dev-runtime.ts',
    'jsx-runtime': './src/template/runtime.ts',
    layout: './src/layout/index.ts',
    index: './src/index.ts',
    output: './src/output.ts',
    paths: './src/paths.ts',
    png: './src/png/index.ts',
    reference: './src/reference/index.ts',
    renderer: './src/renderer/index.ts',
    signals: './src/signals/index.ts',
    style: './src/style/index.ts',
    suggest: './src/util/near-miss.ts',
    template: './src/template/index.ts',
    testing: './src/testing/index.ts',
    terminal: './src/terminal/index.ts',
    theme: './src/theme/index.ts',
    themes: './src/theme/themes.ts',
    trash: './src/trash/index.ts',
    updates: './src/updates/index.ts',
    vt: './src/vt/index.ts',
    width: './src/width/index.ts',
    which: './src/which.ts',
    wrap: './src/wrap/index.ts',
  },
  format: ['es'],
  minify: { mangle: { reserved: componentNames() } },
  platform: 'node',
  plugins: [inlineWorker, escapeControls],
  tsconfig: './tsconfig.build.json',
});

export default config;
