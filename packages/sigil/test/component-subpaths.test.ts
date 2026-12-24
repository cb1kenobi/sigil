import config from '../tsdown.config.js';
import { dist, shippedModules, staticGraph } from './static-graph.js';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * `@ttylabs/sigil/components/<name>`, one per module, held to the directory.
 *
 * SIG-330 published a subpath per component beside the barrel, and every one of
 * them is a name an app can import and so can never quietly change. The rule is
 * mechanical, which is what lets this be a test rather than a review comment:
 * every module in `src/components/` has a subpath named after its file, except
 * the ones in `INTERNAL`; and each subpath is a facade in `subpaths/` exporting
 * what that module publishes. A module added without a subpath, or a subpath left
 * behind by a module that went, fails here naming itself.
 *
 * The barrel is the other half, and since SIG-1266 it is a list of what an app
 * calls rather than the union of the facades: each name it exports comes from a
 * facade, as the very binding the subpath exports, and the rest of what a facade
 * exports is on the subpath alone. What the list may hold is
 * `api-surface.test.ts`'s to say. The reasoning is under "A subpath per component"
 * and "The barrel is what an app uses" in `src/components/AGENTS.md`.
 *
 * The first half reads the source and the manifest; the second reads `dist/`, so
 * it needs a build first, like `dist.test.ts`.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const components = join(root, 'src', 'components');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8')) as {
  exports: Record<string, { default: string; types: string } | string>;
};

/**
 * Modules in `src/components/` with no subpath, each with the reason.
 *
 * A list rather than a rule, so that the next one is a decision somebody makes.
 * `spinner-frames` is the long tail of spinner sets, which ships in the registry
 * for `sigil add` to copy and is imported by nothing in `src/`, so that no app
 * pays for a set it did not ask for (SIG-183): a subpath would publish it.
 */
const INTERNAL = new Set(['spinner-frames']);

/**
 * Names a subpath exports that the barrel must never export, each with the reason.
 *
 * The barrel is a list since SIG-1266, so a name is off it by not being written there
 * and what a subpath exports beyond the barrel is not enumerated here. This is the one
 * name that was on it and left for a reason of its own, so that a `export *` written
 * back in cannot return it. `isAbort()` is `@ttylabs/sigil/input`'s, and `components/keys` keeps it because the
 * menu and the modal `sigil add` copies import it from there -- a copied component's
 * imports are public API, so that spelling can never go. The barrel is the third place
 * it would have been, which is the one SIG-1226 took away.
 */
const NOT_ON_BARREL: Record<string, string> = { isAbort: 'keys' };

/** Every module in the directory, by file name without `.ts`, the barrel aside. */
const modules = readdirSync(components)
  .filter((file) => file.endsWith('.ts') && file !== 'index.ts')
  .map((file) => file.slice(0, -'.ts'.length))
  .sort();

/** Every `./components/<name>` subpath the manifest publishes, by `<name>`. */
const subpaths = Object.keys(pkg.exports)
  .filter((key) => key.startsWith('./components/'))
  .map((key) => key.slice('./components/'.length))
  .sort();

/** Every facade in `src/components/subpaths/`, which is what each subpath exports. */
const facades = readdirSync(join(components, 'subpaths'))
  .filter((file) => file.endsWith('.ts'))
  .map((file) => file.slice(0, -'.ts'.length))
  .sort();

/** Every specifier the barrel re-exports from inside the directory. */
const barrelled = [
  ...readFileSync(join(components, 'index.ts'), 'utf-8').matchAll(/\bfrom '(\.\/[^']+)'/g),
]
  .map(([, spec]) => spec as string)
  .sort();

describe('a subpath per component', () => {
  it('should publish a subpath for every module in src/components', () => {
    const missing = modules.filter((name) => !INTERNAL.has(name) && !subpaths.includes(name));

    expect(
      missing,
      'a module with no subpath: add "./components/<name>" to the exports map, or put it in INTERNAL with the reason'
    ).toEqual([]);
  });

  it('should publish no subpath without a module behind it', () => {
    expect(subpaths.filter((name) => !modules.includes(name))).toEqual([]);
  });

  it('should publish nothing it lists as internal', () => {
    // the escape hatch above is not a way to hide a public module: what is in
    // it has no subpath and the barrel does not export it
    for (const name of INTERNAL) {
      expect(modules, name).toContain(name);
      expect(subpaths, name).not.toContain(name);
      expect(facades, name).not.toContain(name);
    }
  });

  it('should write each subpath as a facade over the one module it is named after', () => {
    // a facade, rather than the module itself as the entry, because an entry's
    // every export is published and a module exports what its siblings share:
    // `addDays()` for the date prompt, the path prompt's segment helpers,
    // nineteen values in all that were never published. So a subpath
    // exports what is published from that module and nothing more: the facade is the list
    expect(facades).toEqual(subpaths);
    for (const name of facades) {
      const source = readFileSync(join(components, 'subpaths', `${name}.ts`), 'utf-8');
      const specs = [...source.matchAll(/\bfrom '([^']+)'/g)].map(([, spec]) => spec);

      expect(specs.length, name).toBeGreaterThan(0);
      expect(new Set(specs), name).toEqual(new Set([`../${name}.js`]));
      // re-exports only, so the facade adds no code of its own to a bundle
      expect(source.replaceAll(/export \{[^}]*\} from '[^']+';/g, '').trim(), name).toBe('');
    }
  });

  it('should export from the barrel only what a subpath exports', () => {
    // so that every name `@ttylabs/sigil/components` exports can be reached from
    // a subpath, and an app moving to subpaths never keeps the barrel for one
    // leftover helper. It re-exports nothing from outside the directory: the
    // theme was the one, and is `@ttylabs/sigil/theme` alone (SIG-1226)
    const facaded = new Set(subpaths.map((name) => `./subpaths/${name}.js`));

    expect(barrelled.filter((specifier) => !facaded.has(specifier))).toEqual([]);
    // an `export *` is the one spelling that lets a module's next export onto the barrel
    // unasked, which is what the list is for (SIG-1266)
    expect(readFileSync(join(components, 'index.ts'), 'utf-8')).not.toMatch(/export \* from/);
  });

  it('should name each subpath after its file, and point it at its own build output', () => {
    for (const name of subpaths) {
      expect(name).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(pkg.exports[`./components/${name}`]).toEqual({
        types: `./dist/components/${name}.d.mts`,
        default: `./dist/components/${name}.mjs`,
      });
    }
  });

  it('should build each subpath from its own module', () => {
    // `tsdown.config.ts` reads these off the manifest, so the two cannot drift
    // apart -- asked anyway, since a config that stopped reading them would
    // build none and `exports.test.ts` would report it as a missing entry
    // rather than as this
    const entry = config.entry as Record<string, string>;
    const built = Object.keys(entry)
      .filter((key) => key.startsWith('components/'))
      .sort();

    expect(built).toEqual(subpaths.map((name) => `components/${name}`));
    for (const name of subpaths) {
      expect(entry[`components/${name}`]).toBe(`./src/components/subpaths/${name}.ts`);
    }
  });
});

describe('a subpath per component, as built', () => {
  it.each(subpaths)('should ship a bundle and its declarations for %s', (name) => {
    expect(existsSync(join(dist, 'components', `${name}.mjs`)), `${name}.mjs`).toBe(true);
    expect(existsSync(join(dist, 'components', `${name}.d.mts`)), `${name}.d.mts`).toBe(true);
  });

  it('should export from the barrel the very bindings the subpaths export, or none', () => {
    // the property "shared, not copied" comes down to for an app: one module
    // instance behind both spellings, so a `PromptError` thrown by a prompt
    // imported one way is `instanceof` the class imported the other, and a
    // live region mounted through a subpath is the one the barrel's components
    // evict. A copy of a component in each would pass every name check and
    // fail this
    //
    // Imported by a plain node, as an app does it. An `import()` in here sends each
    // built file through vitest's own process to be transformed, which took 6 to 13 s
    // on a loaded macOS runner where node reads them all in well under one (SIG-1442)
    const script = `
      const barrel = await import(${JSON.stringify(pathToFileURL(join(dist, 'components.mjs')).href)});
      const exported = {};
      const differ = [];
      for (const [name, url] of ${JSON.stringify(
        subpaths.map((name) => [name, pathToFileURL(join(dist, 'components', `${name}.mjs`)).href])
      )}) {
        const sub = await import(url);
        exported[name] = Object.keys(sub);
        for (const key of exported[name]) {
          // the barrel keeps to what an app calls (SIG-1266), so a name may be missing from it
          // and is never a different binding
          if (key in barrel && barrel[key] !== sub[key]) {
            differ.push(key + ' from components/' + name);
          }
        }
      }
      console.log(JSON.stringify({ barrel: Object.keys(barrel), differ, exported }));
    `;
    const { error, status, stderr, stdout } = spawnSync(process.execPath, ['--input-type=module'], {
      encoding: 'utf-8',
      input: script,
      // vitest's own timeout cannot fire while this blocks, so a component that keeps the
      // child alive once it is loaded is ended here, before that timeout is due
      killSignal: 'SIGKILL',
      timeout: 8_000,
    });
    expect(status, error?.message ?? stderr).toBe(0);
    const { barrel, differ, exported } = JSON.parse(stdout) as {
      barrel: string[];
      differ: string[];
      exported: Record<string, string[]>;
    };

    expect(Object.keys(exported)).toEqual(subpaths);
    expect(differ).toEqual([]);
    // and the barrel has nothing else
    const reached = new Set(Object.values(exported).flat());
    expect(barrel.length).toBeGreaterThan(0);
    expect(barrel.filter((key) => !reached.has(key))).toEqual([]);
    for (const [key, name] of Object.entries(NOT_ON_BARREL)) {
      expect(barrel, `${key} is on the barrel`).not.toContain(key);
      expect(exported[name], `${key} is not on components/${name}`).toContain(key);
    }
  });

  // One definition of each piece of the stack every component is drawn with --
  // the element tree, the signal graph -- in one shipped file that every subpath
  // reaches, rather than a copy inside each subpath's own bundle. A message
  // thrown from each is the marker, since a string literal survives the
  // minifier and a name does not
  it.each(['An element cannot contain itself', 'A Computed may not read itself'])(
    'should ship %s once, in a chunk the subpaths share',
    (marker) => {
      const carriers = shippedModules().filter((name) =>
        readFileSync(join(dist, name), 'utf8').includes(marker)
      );

      expect(carriers).toHaveLength(1);
      for (const name of ['spinner', 'prompt', 'progress']) {
        expect([...staticGraph(`components/${name}.mjs`)], name).toContain(carriers[0]);
      }
    }
  );

  it.each(['MountOptions', 'StyledOptions', 'Key', 'PromptOptions'])(
    'should declare %s in one .d.mts, rather than in each subpath that uses it',
    (type) => {
      // what the declaration build does with a type several subpaths use: it
      // goes in a shared declaration chunk the way shared code goes in a shared
      // chunk, so the declarations an editor loads for two subpaths are not two
      // copies of the stack's types
      const declares = new RegExp(`\\binterface ${type}\\b`);
      const files = readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter(
        (name) => name.endsWith('.d.mts') && declares.test(readFileSync(join(dist, name), 'utf8'))
      );

      expect(files, type).toHaveLength(1);
    }
  );
});
