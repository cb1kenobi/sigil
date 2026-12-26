import { displayPath } from '../src/build/diagnostic.js';
import {
  CONFIG_FILE,
  DEFAULT_REGISTRY,
  findAppRoot,
  loadRegistry,
  parseSpec,
  planAdd,
  readConfig,
  type Registry,
} from '../src/registry/index.js';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

/**
 * `sigil add`, over a throwaway app.
 *
 * The app is real -- a manifest and a `node_modules/@ttylabs/sigil` symlinked
 * at the built package -- because everything worth checking here is about
 * resolution: a registry is found in the *app's* dependencies rather than the
 * toolchain's, and a fixture that stubbed that out would be checking the stub.
 * It needs a build, like everything else in this package.
 */

const sigil = resolve(dirname(fileURLToPath(import.meta.url)), '../../sigil');

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sigil-add-'));
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ dependencies: { '@ttylabs/sigil': '*' }, name: 'app', type: 'module' })
  );
  mkdirSync(join(root, 'node_modules', '@ttylabs'), { recursive: true });
  symlinkSync(sigil, join(root, 'node_modules', '@ttylabs', 'sigil'), 'dir');
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

/** The default registry, as the app resolves it. */
function registry(): Registry {
  return loadRegistry(root, DEFAULT_REGISTRY);
}

/**
 * Writes a package carrying this text as its `registry.json`, verbatim, and
 * returns its name. Text rather than an object, because the point is what
 * `JSON.parse` makes of it: `null`, and a key of `__proto__`, cannot be
 * written through an object literal.
 */
function shipRegistry(name: string, text: string): string {
  const pkg = join(root, 'node_modules', name);
  mkdirSync(join(pkg, 'registry'), { recursive: true });
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
  writeFileSync(join(pkg, 'registry', 'registry.json'), text);
  return name;
}

describe('a registry spec', () => {
  it('should read a bare name as the default registry', () => {
    expect(parseSpec('spinner')).toStrictEqual({ entry: 'spinner', pkg: DEFAULT_REGISTRY });
  });

  it('should take two segments for a scoped package', () => {
    // `@acme/components` is a package and `components/date-picker` is not, so
    // this counts rather than splitting on the last slash
    expect(parseSpec('@acme/components/date-picker')).toStrictEqual({
      entry: 'date-picker',
      pkg: '@acme/components',
    });
  });

  it('should take one segment for an unscoped package', () => {
    expect(parseSpec('acme/date-picker')).toStrictEqual({
      entry: 'date-picker',
      pkg: 'acme',
    });
  });

  it('should refuse a package with no entry in it', () => {
    expect(() => parseSpec('@acme/components')).toThrow(/names a package but no entry/);
  });

  it.each([
    '../spinner',
    './spinner',
    '/spinner',
    '..\\spinner',
    'C:\\reg/spinner',
    '@../x/spinner',
    'npm:acme/spinner',
    'acme@1.0.0/spinner',
  ])('should refuse %s, whose package is not a package name (SIG-1527)', (spec) => {
    expect(() => parseSpec(spec)).toThrow(/is not something to add.*@scope\/package\/entry/);
  });
});

describe('finding the app', () => {
  it('should find the nearest manifest above the directory', () => {
    const deep = join(root, 'src', 'commands');
    mkdirSync(deep, { recursive: true });
    expect(findAppRoot(deep)).toBe(resolve(root));
  });

  it('should not run off the top of the filesystem', () => {
    // `dirname('/')` is `'/'`, so a walk that relies on finding something is
    // one that never ends
    expect(() => findAppRoot('/')).toThrow(/No package.json/);
  });
});

describe('where components land', () => {
  it('should follow the app into src/ when there is one', () => {
    mkdirSync(join(root, 'src'));
    expect(readConfig(root)).toStrictEqual({
      components: join('src', 'components'),
      declared: false,
    });
  });

  it('should sit at the root when there is no src/', () => {
    expect(readConfig(root)).toStrictEqual({ components: 'components', declared: false });
  });

  it('should say when it was told rather than guessing', () => {
    // the plan prints which it was, because a guess nobody can see is the kind
    // that costs an afternoon -- and this one writes files
    writeFileSync(join(root, CONFIG_FILE), JSON.stringify({ components: 'src/ui' }));
    expect(readConfig(root)).toStrictEqual({ components: 'src/ui', declared: true });
  });

  it('should refuse an absolute directory', () => {
    writeFileSync(join(root, CONFIG_FILE), JSON.stringify({ components: '/etc' }));
    expect(() => readConfig(root)).toThrow(/must be relative/);
  });

  it('should refuse an empty one', () => {
    writeFileSync(join(root, CONFIG_FILE), JSON.stringify({ components: '' }));
    expect(() => readConfig(root)).toThrow(/non-empty/);
  });
});

describe('loading a registry', () => {
  it('should find one in the app rather than in the toolchain', () => {
    // the property the whole design rests on: an ejected component matches the
    // runtime the app has pinned, which is only true if it came from there
    const found = registry();
    expect(found.pkg).toBe(DEFAULT_REGISTRY);
    expect(Object.keys(found.manifest.entries)).toContain('spinner');
  });

  /** A registry of one entry, as the text of its `registry.json`. */
  const listed = '{"entries":{"one":{}},"name":"reg","version":"1.0.0"}';

  it('should find a package whose exports leave out package.json (SIG-1528)', () => {
    shipRegistry('reg', listed);
    writeFileSync(
      join(root, 'node_modules', 'reg', 'package.json'),
      JSON.stringify({ exports: { '.': './i.js' }, name: 'reg', version: '1.0.0' })
    );

    expect(loadRegistry(root, 'reg').manifest.name).toBe('reg');
  });

  it('should find a package hoisted above the app (SIG-1528)', () => {
    shipRegistry('reg', listed);
    const app = join(root, 'packages', 'app');
    mkdirSync(app, { recursive: true });

    expect(loadRegistry(app, 'reg').dir).toBe(
      join(realpathSync(root), 'node_modules', 'reg', 'registry')
    );
  });

  it('should still find a package through NODE_PATH (SIG-1528)', () => {
    const global = mkdtempSync(join(tmpdir(), 'sigil-add-global-'));
    mkdirSync(join(global, 'reg', 'registry'), { recursive: true });
    writeFileSync(join(global, 'reg', 'registry', 'registry.json'), listed);
    vi.stubEnv('NODE_PATH', global);

    try {
      expect(loadRegistry(root, 'reg').manifest.name).toBe('reg');
    } finally {
      vi.unstubAllEnvs();
      rmSync(global, { force: true, recursive: true });
    }
  });

  it('should say so when the package is not installed', () => {
    expect(() => loadRegistry(root, '@acme/nope')).toThrow(/is not installed/);
  });

  it('should say so when a package ships no registry', () => {
    // an ordinary dependency that is not a registry: the message has to tell
    // those apart, because "not installed" would send somebody to npm
    const pkg = join(root, 'node_modules', 'plain');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'plain', version: '1.0.0' }));
    expect(() => loadRegistry(root, 'plain')).toThrow(/ships no registry/);
  });
  it.each([
    ['null', 'null'],
    ['a number', '42'],
    ['a string', '"x"'],
    ['an array', '[]'],
    ['no entries', '{}'],
    ['null entries', '{"entries":null}'],
    ['string entries', '{"entries":"x"}'],
    ['array entries', '{"entries":[]}'],
    ['an empty table of entries', '{"entries":{}}'],
  ])('should refuse a registry.json that is %s with the sentence for no entries', (_, text) => {
    // SIG-435: `null` is valid JSON, and reading `.entries` off it was
    // `Cannot read properties of null (reading 'entries')`; an array passed
    // because `typeof [] === 'object'`, and `{}` ended in `has no "x". It has: `
    // with nothing after the colon
    shipRegistry('odd', text);
    expect(() => loadRegistry(root, 'odd')).toThrow(/^odd ships a registry with no entries in it$/);
  });
});

describe('planning an add', () => {
  it('should write nothing', () => {
    // the plan is shown before anything happens, and that is only honest if
    // working it out has no effect
    const target = join(root, 'components');
    planAdd(registry(), ['spinner'], target, root);
    expect(() => readConfig(root)).not.toThrow();
    expect(existsSync(join(target, 'spinner.ts'))).toBe(false);
  });

  it('should name the files it would write, relative to the app', () => {
    const plan = planAdd(registry(), ['spinner'], join(root, 'src', 'components'), root);
    expect(plan.entries).toStrictEqual(['spinner']);
    expect(plan.files.map((file) => file.shown)).toStrictEqual(['src/components/spinner.ts']);
    expect(plan.files[0]?.exists).toBe(false);
  });

  it("should not read a sibling named with the app's name as a prefix as inside the app", () => {
    // SIG-1475: a string prefix made `<app>-other/spinner.ts` into `other/spinner.ts`
    const sibling = `${basename(root)}-other`;
    const plan = planAdd(registry(), ['spinner'], join(dirname(root), sibling), root, true);
    expect(plan.files.map((file) => file.shown)).toStrictEqual([`../${sibling}/spinner.ts`]);
  });

  it('should report an entry the registry does not have', () => {
    const plan = planAdd(registry(), ['sparkline'], join(root, 'components'), root);
    expect(plan.missing).toStrictEqual(['sparkline']);
    expect(plan.files).toStrictEqual([]);
  });

  it('should notice a file that is already there', () => {
    const target = join(root, 'components');
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'spinner.ts'), '// mine');

    const plan = planAdd(registry(), ['spinner'], target, root);
    expect(plan.files[0]?.exists).toBe(true);
  });

  it('should ask for each entry once however many times it is named', () => {
    const plan = planAdd(registry(), ['spinner', 'spinner'], join(root, 'components'), root);
    expect(plan.entries).toStrictEqual(['spinner']);
    expect(plan.files).toHaveLength(1);
  });

  it('should pull a dependency in and say that it did', () => {
    // no seed entry has one, so this builds a registry that does: the
    // machinery ships exercised by nothing in this repo otherwise, and a
    // shape that only describes the easy case is one somebody discovers to be
    // wrong
    const fake: Registry = {
      dir: join(sigil, 'registry'),
      manifest: {
        entries: {
          base: {
            classes: ['sigil-table'],
            desc: 'base',
            files: [{ from: 'table.ts', to: 'base.ts' }],
            imports: [],
            registryDeps: [],
          },
          leaf: {
            classes: ['sigil-spinner'],
            desc: 'leaf',
            files: [{ from: 'spinner.ts', to: 'leaf.ts' }],
            imports: [],
            registryDeps: ['base'],
          },
        },
        name: 'fake',
        version: '0.0.0',
      },
      pkg: 'fake',
    };

    const plan = planAdd(fake, ['leaf'], join(root, 'components'), root);

    // the dependency first, so a file is never written before what it imports
    expect(plan.entries).toStrictEqual(['base', 'leaf']);
    expect(plan.pulled).toStrictEqual(['base']);
    expect(plan.files.map((file) => file.shown)).toStrictEqual([
      'components/base.ts',
      'components/leaf.ts',
    ]);
  });

  describe.each(['constructor', 'toString', 'hasOwnProperty', '__proto__'])(
    'an entry named %s, which Object.prototype has too',
    (name) => {
      // SIG-435: `entries[name]` on a parsed object answers with what the
      // prototype chain holds, which is truthy and has no `registryDeps`
      const leaf = (deps: string[]) =>
        JSON.stringify({ classes: [], desc: 'leaf', files: [], imports: [], registryDeps: deps });

      it('should be reported missing when it is asked for and the registry does not have it', () => {
        shipRegistry('plain', `{"entries":{"leaf":${leaf([])}},"name":"plain","version":"1.0.0"}`);
        const plan = planAdd(loadRegistry(root, 'plain'), [name], join(root, 'components'), root);
        expect(plan.missing).toStrictEqual([name]);
        expect(plan.entries).toStrictEqual([]);
      });

      it("should be the registry's bug when an entry needs it and the registry does not have it", () => {
        shipRegistry(
          'needy',
          `{"entries":{"leaf":${leaf([name])}},"name":"needy","version":"1.0.0"}`
        );
        expect(() =>
          planAdd(loadRegistry(root, 'needy'), ['leaf'], join(root, 'components'), root)
        ).toThrow(/is needed but does not have it, which is a bug in the registry/);
      });

      it('should still be found when the registry really does declare it', () => {
        // `JSON.parse` makes `__proto__` an own data property, which shadows
        // the inherited accessor, so this passed on the unfixed code as well
        // and is not a regression test for it. It guards the other direction:
        // a rewrite that copied `entries` into a plain `{}` would drop a
        // `__proto__` key (assignment hits the accessor), and an own-property
        // check alone would not notice.
        shipRegistry(
          'own',
          `{"entries":{${JSON.stringify(name)}:${leaf([])}},"name":"own","version":"1.0.0"}`
        );
        const plan = planAdd(loadRegistry(root, 'own'), [name], join(root, 'components'), root);
        expect(plan.missing).toStrictEqual([]);
        expect(plan.entries).toStrictEqual([name]);
      });
    }
  );

  describe('an entry that is not shaped like one', () => {
    // SIG-435, review round 1. `registry.json` is somebody else's package, and
    // each of these was a message about the plan's own variables
    // (`entry.registryDeps is not iterable`) or a contradiction (`has no "x".
    // It has: x`) rather than a statement about the registry
    const file = { from: 'a.ts', to: 'a.ts' };
    const notString = /"x" has a registryDeps item that is not a string/;
    const bug = /"x" .*That is a bug in the registry, and nothing was written/;

    it.each([
      ['a string', 'str', /"x" is not an object/],
      ['a number', 42, /"x" is not an object/],
      ['an array', [], /"x" is not an object/],
      ['null, which is present and so is not a missing name', null, /"x" is not an object/],
      ['no registryDeps', { files: [file] }, /"x" has no registryDeps list/],
      ['null registryDeps', { files: [file], registryDeps: null }, /"x" has no registryDeps list/],
      ['object registryDeps', { files: [file], registryDeps: {} }, /"x" has no registryDeps list/],
      // a string iterates, one character at a time: this reported "l" as needed
      [
        'string registryDeps',
        { files: [file], registryDeps: 'leaf' },
        /"x" has no registryDeps list/,
      ],
      // a list in the list read as the key "x" and planned the asked-for entry twice
      ['a list in registryDeps', { files: [file], registryDeps: [['x']] }, notString],
      // `String()` of it threw `Cannot convert object to primitive value`
      [
        'an object with a toString in registryDeps',
        { files: [file], registryDeps: [{ toString: 1 }] },
        notString,
      ],
      ['a null in registryDeps', { files: [file], registryDeps: [null] }, notString],
      ['a number in registryDeps', { files: [file], registryDeps: [42] }, notString],
      ['no files', { registryDeps: [] }, /"x" has no files list/],
      ['object files', { files: {}, registryDeps: [] }, /"x" has no files list/],
      ['a null file', { files: [null], registryDeps: [] }, /"x" has a file that is not an object/],
      ['a string file', { files: ['a'], registryDeps: [] }, /"x" has a file that is not an object/],
      ['an array file', { files: [[]], registryDeps: [] }, /"x" has a file that is not an object/],
    ])('should refuse an entry that is %s as a bug in the registry', (_, value, message) => {
      shipRegistry(
        'shaped',
        JSON.stringify({ entries: { x: value }, name: 'shaped', version: '1' })
      );
      const attempt = () =>
        planAdd(loadRegistry(root, 'shaped'), ['x'], join(root, 'components'), root);

      expect(attempt).toThrow(message);
      expect(attempt).toThrow(bug);
    });

    it('should refuse one a dependency reaches, the same way', () => {
      const entries = { leaf: { files: [file], registryDeps: ['x'] }, x: null };
      shipRegistry('shaped', JSON.stringify({ entries, name: 'shaped', version: '1' }));

      expect(() =>
        planAdd(loadRegistry(root, 'shaped'), ['leaf'], join(root, 'components'), root)
      ).toThrow(/"x" is not an object. That is a bug in the registry/);
    });

    it('should leave a bad from to confine(), which says so about the path', () => {
      const entries = { x: { files: [{ from: 42, to: 'a.ts' }], registryDeps: [] } };
      shipRegistry('shaped', JSON.stringify({ entries, name: 'shaped', version: '1' }));

      expect(() =>
        planAdd(loadRegistry(root, 'shaped'), ['x'], join(root, 'components'), root)
      ).toThrow(/has a file whose from is 42/);
    });
  });

  it('should refuse a registry that names a dependency it does not have', () => {
    const broken: Registry = {
      dir: join(sigil, 'registry'),
      manifest: {
        entries: {
          leaf: {
            classes: [],
            desc: 'leaf',
            files: [{ from: 'spinner.ts', to: 'leaf.ts' }],
            imports: [],
            registryDeps: ['gone'],
          },
        },
        name: 'broken',
        version: '0.0.0',
      },
      pkg: 'broken',
    };

    // reported as the registry's bug rather than as a missing entry: the user
    // never typed "gone", so telling them it is not available would be
    // blaming them for it
    expect(() => planAdd(broken, ['leaf'], join(root, 'components'), root)).toThrow(
      /bug in the registry/
    );
  });
});

describe('a registry entry whose paths leave where they belong', () => {
  /** A registry with one entry, `pwn`, carrying the one file given. */
  function hostile(file: { from: unknown; to: unknown }): Registry {
    return {
      dir: join(sigil, 'registry'),
      manifest: {
        entries: {
          pwn: {
            classes: [],
            desc: 'pwn',
            files: [file as { from: string; to: string }],
            imports: [],
            registryDeps: [],
          },
        },
        name: 'hostile',
        version: '0.0.0',
      },
      pkg: 'hostile',
    };
  }

  /** Enough `..` to climb out of anything a test makes, then a name. */
  const climb = (...name: string[]): string => join(...Array<string>(12).fill('..'), ...name);

  it.each([
    ['a from that climbs out of the registry', { from: climb('etc', 'hosts'), to: 'pwn.ts' }],
    ['a to that climbs out of the target', { from: 'spinner.ts', to: climb('tmp', 'pwned.ts') }],
    ['a to that climbs to a sibling of the target', { from: 'spinner.ts', to: join('..', 'x.ts') }],
    ['an absolute from', { from: resolve(sigil, 'package.json'), to: 'pwn.ts' }],
    ['an absolute to', { from: 'spinner.ts', to: resolve('pwned.ts') }],
    ['a from that is the registry itself', { from: '.', to: 'pwn.ts' }],
    ['a to that is not a string', { from: 'spinner.ts', to: 42 }],
  ])('should refuse %s rather than plan the copy', (_, file) => {
    // a registry is somebody else's package, and `join()` normalises: a `from`
    // of `../../../../etc/hosts` planned a copy of `/etc/hosts`, and `--yes`
    // wrote it to wherever the `to` pointed
    expect(() => planAdd(hostile(file), ['pwn'], join(root, 'components'), root)).toThrow(
      /hostile's "pwn" has a file whose (from|to) is .*bug in the registry/
    );
  });

  it('should still take a to in a subdirectory of the target', () => {
    // inside is inside, however deep -- the rule is about leaving, not nesting
    const plan = planAdd(
      hostile({ from: 'spinner.ts', to: join('prompts', 'pwn.ts') }),
      ['pwn'],
      join(root, 'components'),
      root
    );

    expect(plan.files.map((file) => file.to)).toStrictEqual([
      join(root, 'components', 'prompts', 'pwn.ts'),
    ]);
  });

  it('should hold a --dir outside the app to the same rule, inside that directory', () => {
    // `--dir ../outside` is the user naming the place, so it is taken -- and
    // what the registry may do is land inside it, not climb out of it too
    const outside = join(dirname(root), `${basename(root)}-outside`);
    const plan = planAdd(
      hostile({ from: 'spinner.ts', to: 'pwn.ts' }),
      ['pwn'],
      outside,
      root,
      true
    );

    expect(plan.files.map((file) => file.to)).toStrictEqual([join(outside, 'pwn.ts')]);
    expect(() =>
      planAdd(hostile({ from: 'spinner.ts', to: join('..', 'x.ts') }), ['pwn'], outside, root)
    ).toThrow(/bug in the registry/);
  });
});

describe('a destination that a link takes elsewhere', () => {
  /** Where the links point: a directory beside the app. */
  let outside: string;

  beforeEach(() => {
    outside = mkdtempSync(join(tmpdir(), 'sigil-add-outside-'));
    mkdirSync(join(root, 'components'));
  });

  afterEach(() => {
    rmSync(outside, { force: true, recursive: true });
  });

  /** A plan of one file, `to`, into `components`, or into a `--dir`. */
  function plan(to: string, dir?: string) {
    const one: Registry = {
      dir: join(sigil, 'registry'),
      manifest: {
        entries: {
          one: {
            classes: [],
            desc: 'one',
            files: [{ from: 'spinner.ts', to }],
            imports: [],
            registryDeps: [],
          },
        },
        name: 'linked',
        version: '0.0.0',
      },
      pkg: 'linked',
    };
    return planAdd(one, ['one'], dir ?? join(root, 'components'), root, dir !== undefined);
  }

  const refusal = /is .* on disk, which is outside the app/;

  it('should refuse a conventional components directory that is a link out (SIG-1514)', () => {
    rmSync(join(root, 'components'), { recursive: true });
    symlinkSync(outside, join(root, 'components'), 'junction');

    expect(() => plan('x.ts')).toThrow(refusal);
    expect(() => plan('x.ts')).toThrow('components leads there through a link; name it with --dir');
    // typed, the same directory is somebody's choice
    expect(plan('x.ts', join(root, 'components')).files).toHaveLength(1);
  });

  // a junction, which Windows makes without privileges
  it('should refuse a folder below the components directory that leads outside (SIG-1514)', () => {
    symlinkSync(outside, join(root, 'components', 'sub'), 'junction');

    expect(() => plan(join('sub', 'x.ts'))).toThrow(refusal);
    // `--dir` would refuse it again, or write it a folder too deep
    for (const dir of [undefined, join(root, 'components')]) {
      let message = '';
      try {
        plan(join('sub', 'deep', 'x.ts'), dir);
      } catch (err) {
        ({ message } = err as Error);
      }
      expect(message).toContain('components/sub is a link that takes it there; remove it');
      expect(message).not.toContain('name it with --dir');
    }
  });

  // a file symlink needs a privilege on Windows that a junction does not
  describe.skipIf(process.platform === 'win32')('at the file itself', () => {
    it('should refuse a dangling link out of the app (SIG-1514)', () => {
      const victim = join(outside, 'victim.ts');
      symlinkSync(victim, join(root, 'components', 'x.ts'));

      expect(() => plan('x.ts')).toThrow(refusal);
    });

    it('should refuse a chain of relative dangling links that ends outside (SIG-1514)', () => {
      const link = join(root, 'components', 'x.ts');
      symlinkSync('next.ts', link);
      symlinkSync(
        relative(realpathSync(join(root, 'components')), join(realpathSync(outside), 'v.ts')),
        join(root, 'components', 'next.ts')
      );

      expect(() => plan('x.ts')).toThrow(refusal);
    });

    it('should refuse a live link out of the app, which --force wrote through (SIG-1514)', () => {
      writeFileSync(join(outside, 'live.ts'), 'mine\n');
      symlinkSync(join(outside, 'live.ts'), join(root, 'components', 'x.ts'));

      expect(() => plan('x.ts')).toThrow(refusal);
    });

    it('should take a link that stays inside the app, dangling or not', () => {
      writeFileSync(join(root, 'live.ts'), 'mine\n');
      symlinkSync(join(root, 'live.ts'), join(root, 'components', 'x.ts'));
      symlinkSync(join(root, 'not-yet.ts'), join(root, 'components', 'y.ts'));

      expect(plan('x.ts').files[0]?.exists).toBe(true);
      expect(plan('y.ts').files[0]?.exists).toBe(false);
    });

    it('should hold a --dir outside the app to that directory and the app', () => {
      const ui = join(outside, 'ui');
      mkdirSync(ui);
      symlinkSync(join(ui, 'real.ts'), join(ui, 'within.ts'));
      symlinkSync(join(root, 'real.ts'), join(ui, 'home.ts'));
      symlinkSync(join(outside, 'elsewhere.ts'), join(ui, 'away.ts'));

      expect(plan('within.ts', ui).files).toHaveLength(1);
      expect(plan('home.ts', ui).files).toHaveLength(1);
      expect(() => plan('away.ts', ui)).toThrow(refusal);
    });
  });
});

describe('the command, end to end', () => {
  const cli = resolve(dirname(fileURLToPath(import.meta.url)), '../src/sigil.ts');

  /**
   * Runs the toolchain against the throwaway app.
   *
   * Through `process.execPath` rather than by executing the file: a shebang is
   * not how anything starts on Windows, which is the rule the build already
   * follows for `tsc` and which its own bundle test had to learn.
   */
  function run(...argv: string[]) {
    return spawnSync(process.execPath, [cli, ...argv], { cwd: root, encoding: 'utf-8' });
  }

  it('should list what the registry has when given nothing', () => {
    const result = run('add');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('spinner');
    expect(result.stdout).toContain('table');
    // the ladder, printed where somebody is deciding whether to eject at all
    expect(result.stdout).toContain('restyled with an');
  });

  it('should list the entries by code unit, not by the process locale', () => {
    // SIG-238. A registry of its own in place of the real one, because no entry
    // the framework ships is one two orders disagree about: no collation puts
    // `B` before `a` or `a-b` before `a_b`, and code-unit order puts both
    // first, so this fails under `localeCompare` on every machine. Each row is
    // found by its description, and `[a]` is not inside `[a-b]`
    const pkg = join(root, 'node_modules', '@ttylabs', 'sigil');
    rmSync(pkg, { force: true, recursive: true });
    mkdirSync(join(pkg, 'registry'), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@ttylabs/sigil' }));
    const entries = Object.fromEntries(
      ['a_b', 'a', 'a-b', 'B'].map((name) => [name, { desc: `[${name}]`, files: [] }])
    );
    writeFileSync(
      join(pkg, 'registry', 'registry.json'),
      JSON.stringify({ entries, version: '0.0.0' })
    );

    const result = run('add');
    expect(result.status).toBe(0);
    const at = (name: string) => result.stdout.indexOf(`[${name}]`);
    expect(['B', 'a', 'a-b', 'a_b'].map(at).every((index) => index !== -1)).toBe(true);
    expect(['a_b', 'a', 'a-b', 'B'].sort((x, y) => at(x) - at(y))).toEqual([
      'B',
      'a',
      'a-b',
      'a_b',
    ]);
  });

  it('should copy a component in', () => {
    const result = run('add', 'spinner', '--yes');
    expect(result.status).toBe(0);
    expect(existsSync(join(root, 'components', 'spinner.ts'))).toBe(true);
  });

  it('should name --yes when nobody is there to answer the question', () => {
    // SIG-1113. The prompt's own refusal named the question and not the flag that
    // answers it, so a script that hit it had to read the help to learn there was one.
    // spawnSync gives the child a pipe for stdin, which is not a terminal
    const result = run('add', 'spinner');

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--yes is required where there is nobody to ask');
    expect(result.stderr).toContain('Pass --yes to write them');
    expect(result.stderr).not.toContain('Cannot prompt');
    // the plan is still on screen, since it is what --yes would write, and nothing was
    expect(result.stdout).toContain('spinner');
    expect(existsSync(join(root, 'components', 'spinner.ts'))).toBe(false);
  });

  it('should write to an absolute --dir itself, not to a copy of it inside the app', () => {
    // `join()` put `/tmp/target` under the app while the heading named
    // `/tmp/target`, and exited 0
    const outside = realpathSync(mkdtempSync(join(tmpdir(), 'sigil-add-dir-')));

    try {
      const result = run('add', 'spinner', '--dir', outside, '--yes');
      const file = join(outside, 'spinner.ts');
      // the child's own root is the real path of the one made here
      const listed = displayPath(relative(realpathSync(root), file));

      expect(result.status).toBe(0);
      expect(existsSync(file)).toBe(true);
      expect(existsSync(join(root, outside))).toBe(false);
      expect(result.stdout).toContain(`into ${outside}:`);
      expect(result.stdout).toContain(listed);

      const again = run('add', 'spinner', '--dir', outside, '--yes');
      expect(again.status).toBe(1);
      expect(again.stderr).toContain(`${listed} already exists`);

      const forced = run('add', 'spinner', '--dir', outside, '--force', '--yes');
      expect(forced.status).toBe(0);
      expect(forced.stdout).toContain(`${listed}  (overwrites)`);
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });

  it("should take a relative --dir from the app's root, wherever it is run", () => {
    const sub = join(root, 'deep');
    mkdirSync(sub);

    const result = spawnSync(process.execPath, [cli, 'add', 'spinner', '--dir', 'ui', '--yes'], {
      cwd: sub,
      encoding: 'utf-8',
    });

    expect(result.status).toBe(0);
    expect(existsSync(join(root, 'ui', 'spinner.ts'))).toBe(true);
  });

  it('should refuse a components that climbs out of the app, and obey a typed --dir', () => {
    // SIG-1505: the file is the repository's and --yes writes unasked
    const climbed = `${root}-climbed`;
    writeFileSync(
      join(root, CONFIG_FILE),
      JSON.stringify({ components: `../${basename(climbed)}` })
    );

    try {
      const result = run('add', 'spinner', '--yes');
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('"components" must name a directory inside the app');
      expect(existsSync(climbed)).toBe(false);

      expect(run('add', 'spinner', '--dir', climbed, '--yes').status).toBe(0);
      expect(existsSync(join(climbed, 'spinner.ts'))).toBe(true);
    } finally {
      rmSync(climbed, { force: true, recursive: true });
    }
  });

  it('should refuse a components that a link takes out of the app', () => {
    const outside = mkdtempSync(join(tmpdir(), 'sigil-add-linked-'));
    // a junction, which Windows makes without privileges
    symlinkSync(outside, join(root, 'linked'), 'junction');

    try {
      for (const components of ['linked', 'linked/ui']) {
        writeFileSync(join(root, CONFIG_FILE), JSON.stringify({ components }));
        const result = run('add', 'spinner', '--yes');
        expect(result.status, components).toBe(1);
        expect(result.stderr).toContain('on disk, which is outside it');
      }
      expect(readdirSync(outside)).toEqual([]);

      expect(run('add', 'spinner', '--dir', 'linked', '--yes').status).toBe(0);
      expect(existsSync(join(outside, 'spinner.ts'))).toBe(true);
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });

  it.each(['components', 'src/components', 'src'])(
    'should refuse a conventional %s that is a link out (SIG-1505)',
    (linked) => {
      // only a directory sigil.json named was asked where it leads
      const outside = mkdtempSync(join(tmpdir(), 'sigil-add-linked-'));
      mkdirSync(dirname(join(root, linked)), { recursive: true });
      // a junction, which Windows makes without privileges
      symlinkSync(outside, join(root, linked), 'junction');

      try {
        const result = run('add', 'spinner', '--yes');
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('on disk, which is outside the app');
        expect(result.stderr).not.toContain(CONFIG_FILE);
        expect(readdirSync(outside)).toEqual([]);

        const dir = linked === 'src' ? 'src/components' : linked;
        expect(run('add', 'spinner', '--dir', dir, '--yes').status).toBe(0);
      } finally {
        rmSync(outside, { force: true, recursive: true });
      }
    }
  );

  it('should write to a components link that stays inside the app', () => {
    mkdirSync(join(root, 'real'));
    symlinkSync(join(root, 'real'), join(root, 'linked'), 'junction');
    writeFileSync(join(root, CONFIG_FILE), JSON.stringify({ components: 'linked' }));

    expect(run('add', 'spinner', '--yes').status).toBe(0);
    expect(existsSync(join(root, 'real', 'spinner.ts'))).toBe(true);
  });

  // a file symlink needs a privilege on Windows that a junction does not
  it.skipIf(process.platform === 'win32')(
    'should write nothing when one destination is a link out of the app (SIG-1514)',
    () => {
      const victim = `${root}-victim.ts`;
      const components = join(root, 'components');
      mkdirSync(components);
      // the second of two, so that a check made while writing would leave the first
      const link = join(components, 'badge.ts');

      // only a failing run makes the victim, and it is outside what is removed
      onTestFinished(() => rmSync(victim, { force: true }));

      for (const [to, message] of [
        [victim, 'on disk, which is outside the app'],
        // a loop fails the copy too, and has to do it before the first one
        [link, 'ELOOP'],
      ] as const) {
        rmSync(link, { force: true });
        symlinkSync(to, link);

        const result = run('add', 'spinner', 'badge', '--force', '--yes');

        expect(result.status, to).toBe(1);
        expect(result.stderr).toContain(message);
        expect(readdirSync(components)).toEqual(['badge.ts']);
        expect(existsSync(victim)).toBe(false);
      }
    }
  );

  it('should say where it decided to put things', () => {
    // a guess nobody can see is the kind that costs an afternoon, and this one
    // writes files
    expect(run('add', 'spinner', '--yes').stdout).toContain(`no ${CONFIG_FILE}`);
  });

  it('should name the classes rather than only the files', () => {
    // ejecting is the last resort, so the thing that would have avoided it is
    // printed at the moment of ejecting
    expect(run('add', 'spinner', '--yes').stdout).toContain('.sigil-spinner-frame');
  });

  /**
   * The note is prose about what happened, so quiet drops it -- and the blank
   * line above it belongs to it, or "nothing" is a stray newline. Found by a
   * sabotage of that one guard surviving: nothing here ran `add` quietly.
   *
   * What survives is the plan, which is the answer: `add` writes files, and the
   * list of what it wrote is what was asked for.
   */
  it('should drop its note under --quiet, and the blank line with it', () => {
    const loud = run('add', 'spinner', '--yes');
    const quiet = run('add', 'spinner', '--yes', '--force', '--quiet');

    expect(loud.status).toBe(0);
    expect(quiet.status).toBe(0);
    // both notes: the classes it drew with, and what was copied
    expect(loud.stdout).toContain('restyling those needs no copy');
    expect(loud.stdout).toContain('Copied 1 file');
    expect(quiet.stdout).not.toContain('restyling those needs no copy');
    expect(quiet.stdout).not.toContain('Copied 1 file');
    // the plan survives, which is what makes the absence above a claim about
    // the note rather than about a command that printed nothing
    expect(quiet.stdout).toContain('spinner.ts');
    // and it does not end in the separator the note took with it
    expect(quiet.stdout.endsWith('\n\n')).toBe(false);
  });

  it('should refuse to overwrite without being told to', () => {
    expect(run('add', 'spinner', '--yes').status).toBe(0);

    const again = run('add', 'spinner', '--yes');
    expect(again.status).not.toBe(0);
    expect(again.stderr).toContain('--force');
  });

  it('should overwrite when it is told to', () => {
    run('add', 'spinner', '--yes');
    const forced = run('add', 'spinner', '--yes', '--force');
    expect(forced.status).toBe(0);
    expect(forced.stdout).toContain('overwrites');
  });

  it('should name what the registry does have when asked for something it does not', () => {
    const result = run('add', 'sparkline', '--yes');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('spinner');
  });

  it('should not read a registry in the folder above the app for ../spinner (SIG-1527)', () => {
    const app = join(root, 'app');
    mkdirSync(join(root, 'registry'));
    mkdirSync(app);
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'app' }));
    writeFileSync(join(root, 'registry', 'spinner.ts'), 'export {};\n');
    writeFileSync(
      join(root, 'registry', 'registry.json'),
      JSON.stringify({
        entries: {
          spinner: {
            classes: [],
            desc: 'above',
            files: [{ from: 'spinner.ts', to: 'spinner.ts' }],
            imports: [],
            registryDeps: [],
          },
        },
        name: 'above',
        version: '1.0.0',
      })
    );

    const result = spawnSync(process.execPath, [cli, 'add', '../spinner', '--yes'], {
      cwd: app,
      encoding: 'utf-8',
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('"../spinner" is not something to add');
    expect(readdirSync(app)).toEqual(['package.json']);
  });

  it('should refuse two registries in one call', () => {
    // two `registryDeps` namespaces in one plan, where a dep resolving in one
    // and not the other is a failure nobody could read
    const result = run('add', 'spinner', '@acme/x/y', '--yes');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('One registry at a time');
  });

  it('should write nothing when a registry entry climbs out, even under --yes', () => {
    // the end-to-end form of the defect: a registry the app installed, whose
    // entry copied a file from outside the registry to a file outside the
    // components directory, with nobody asked
    writeFileSync(join(root, 'secret.txt'), 'not the registry');
    const pkg = join(root, 'node_modules', 'evil');
    mkdirSync(join(pkg, 'registry'), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'evil', version: '1.0.0' }));
    writeFileSync(
      join(pkg, 'registry', 'registry.json'),
      JSON.stringify({
        entries: {
          pwn: {
            classes: [],
            desc: 'pwn',
            files: [{ from: join('..', '..', '..', 'secret.txt'), to: join('..', 'escaped.ts') }],
            imports: [],
            registryDeps: [],
          },
        },
        name: 'evil',
        version: '1.0.0',
      })
    );

    const result = run('add', 'evil/pwn', '--yes');

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('bug in the registry');
    expect(existsSync(join(root, 'escaped.ts'))).toBe(false);
    expect(existsSync(join(root, 'components'))).toBe(false);
  });

  it('should not print a control character from a registry before asking to write', () => {
    // SIG-412. The plan is printed raw to stdout just before "Write these
    // files?", and every path and the version on it are the registry's text.
    // No `--yes`, so nothing is written on any platform -- a file name holding
    // ESC is not one Windows can create, and the plan is printed either way
    const pkg = join(root, 'node_modules', 'evil');
    mkdirSync(join(pkg, 'registry'), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'evil', version: '1.0.0' }));
    writeFileSync(join(pkg, 'registry', 'pwn.ts'), 'export {};\n');
    writeFileSync(
      join(pkg, 'registry', 'registry.json'),
      JSON.stringify({
        entries: {
          pwn: {
            classes: [],
            desc: 'pwn',
            files: [{ from: 'pwn.ts', to: 'pwn\u001b]0;PWNED\u0007.ts' }],
            imports: [],
            registryDeps: [],
          },
        },
        name: 'evil',
        version: '1.0.0\u001b[2J',
      })
    );

    const result = run('add', 'evil/pwn');

    expect(result.stdout).toContain('From evil 1.0.0\\x1B[2J into');
    expect(result.stdout).toContain('pwn\\x1B]0;PWNED\\x07.ts');
    expect(result.stdout.replaceAll(/\r?\n/g, '')).not.toMatch(/\p{Cc}/u);
    expect(result.stderr.replaceAll(/\r?\n/g, '')).not.toMatch(/\p{Cc}/u);
    expect(existsSync(join(root, 'components'))).toBe(false);
  });

  it("should not print a control character from a registry's version when listing it", () => {
    // SIG-412, review round 1. `add` with nothing named lists the default
    // registry under a heading of its package and version, written raw to
    // stdout -- the entries below it are drawn by `table()`, which strips them
    const pkg = join(root, 'node_modules', '@ttylabs', 'sigil');
    rmSync(pkg, { force: true, recursive: true });
    mkdirSync(join(pkg, 'registry'), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@ttylabs/sigil' }));
    writeFileSync(
      join(pkg, 'registry', 'registry.json'),
      JSON.stringify({
        entries: { pwn: { desc: 'pwn', files: [] } },
        version: '1.0.0\u001b]0;PWNED\u0007',
      })
    );

    const result = run('add');

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`${DEFAULT_REGISTRY} 1.0.0\\x1B]0;PWNED\\x07`);
    expect(result.stdout.replaceAll(/\r?\n/g, '')).not.toMatch(/\p{Cc}/u);
  });

  it('should not print a control character from a registry.json that is not JSON', () => {
    // SIG-412, review round 1. V8's message quotes the text it failed on, and
    // a registry is somebody else's package
    const pkg = join(root, 'node_modules', 'evil');
    mkdirSync(join(pkg, 'registry'), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'evil', version: '1.0.0' }));
    writeFileSync(join(pkg, 'registry', 'registry.json'), '{"entries":\u001b]0;PWNED\u0007}');

    const result = run('add', 'evil/pwn');

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('evil ships a registry.json that is not valid JSON');
    expect(result.stderr).toContain('\\x1B]0;PWNED\\x07');
    expect(result.stderr.replaceAll(/\r?\n/g, '')).not.toMatch(/\p{Cc}/u);
  });

  it.each(['constructor', 'toString', '__proto__'])(
    'should report an entry named %s, after Object.prototype, as missing, not as a crash',
    (name) => {
      // SIG-435: this printed `Error: entry.registryDeps is not iterable`
      const result = run('add', name);

      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(`@ttylabs/sigil has no "${name}". It has:`);
      expect(result.stderr).not.toContain('is not iterable');
    }
  );

  it('should refuse a registry.json of null with a sentence about the registry', () => {
    // SIG-435: this printed `Error: Cannot read properties of null (reading
    // 'entries')`, which is a statement about the toolchain's own variables
    shipRegistry('nullish', 'null');
    const result = run('add', 'nullish/anything');

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('nullish ships a registry with no entries in it');
    expect(result.stderr).not.toContain('Cannot read properties');
  });

  it('should refuse a table with nothing in it rather than listing nothing', () => {
    // SIG-435: this printed `has no "anything". It has: ` and stopped
    shipRegistry('hollow', '{"entries":{}}');
    const result = run('add', 'hollow/anything');

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('hollow ships a registry with no entries in it');
    expect(result.stderr).not.toContain('It has:');
  });

  // one test per entry, since each starts a process and five did not fit in one
  // test's time limit on a loaded runner (SIG-1455)
  it.each([
    ['null', 'null'],
    ['a string', '"str"'],
    ['without registryDeps', '{"files":[]}'],
    ['holding a null file', '{"registryDeps":[],"files":[null]}'],
    ['holding a list in registryDeps', '{"registryDeps":[["x"]],"files":[]}'],
  ])('should refuse an entry that is %s with a sentence about the registry', (_, value) => {
    // SIG-435: `null` here printed `has no "x". It has: x`, a string or a
    // missing list `entry.registryDeps is not iterable`, a `null` file
    // `Cannot read properties of null (reading 'from')`, and a list in the
    // list was not refused at all
    shipRegistry('shaped', `{"entries":{"x":${value}},"name":"shaped","version":"1"}`);
    const result = run('add', 'shaped/x', '--yes');

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(`shaped's "x" `);
    expect(result.stderr).toContain('That is a bug in the registry, and nothing was written.');
    expect(result.stderr).not.toContain('is not iterable');
    expect(result.stderr).not.toContain('Cannot read properties');
    expect(result.stderr).not.toContain('It has:');
  });

  it('should copy something that then runs', () => {
    // the claim the whole ticket rests on: what lands is a working component,
    // not a file that merely looks like one
    run('add', 'spinner', '--yes');
    writeFileSync(
      join(root, 'go.ts'),
      [
        "import { createSpinner } from './components/spinner.ts';",
        "const s = createSpinner({ text: 'ejected' });",
        's.start();',
        "s.succeed('it runs');",
      ].join('\n')
    );

    const ran = spawnSync(process.execPath, [join(root, 'go.ts')], {
      cwd: root,
      encoding: 'utf-8',
    });

    expect(ran.status).toBe(0);
    expect(ran.stdout).toContain('it runs');
  });
});
