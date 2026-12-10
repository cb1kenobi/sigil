import { planExtensions, resolution, runtimeVersion } from '../../src/build/bundled-extensions.ts';
import { generateBin } from '../../src/build/generate.ts';
import { checkRelativeExtensions } from '../../src/build/schema-extensions.ts';
import { tempDir } from '../temp.ts';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Which of a schema's `extensions` the build bundles (SIG-1012).
 *
 * What is bundled is a claim that something outside the app is copied into it, so the
 * weight is on what is **not**: a bundle that quietly took the wrong directory, or one
 * built from a place the source never said, is an app that runs from source and means
 * something else built.
 */

/** A directory under `root` holding a sigil extension: a manifest and the module it names. */
function sigilExtension(root: string, name: string, description = 'Greets'): string {
  const dir = join(root, name);
  mkdirSync(join(dir, 'dist'), { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ description, name, sigil: { extension: './dist/extension.mjs' } })
  );
  writeFileSync(join(dir, 'dist', 'extension.mjs'), 'export default () => ({});\n');
  return dir;
}

/** A directory under `root` holding a Node program. */
function nodeProgram(root: string, name: string): string {
  const file = join(root, `${name}.mjs`);
  writeFileSync(file, 'console.log("hi");\n');
  return file;
}

/** An app in a fresh directory whose schema module says `source`, and its root. */
function appOf(source: (root: string) => string): ReturnType<typeof planExtensions> & {
  app: Parameters<typeof planExtensions>[0];
  root: string;
} {
  const root = tempDir('sigil-bundled-extensions-');
  writeFileSync(join(root, 'index.mjs'), source(root));
  const app = {
    entry: join(root, 'index.mjs'),
    manifest: { dependencies: ['@ttylabs/sigil'], path: join(root, 'package.json') },
    root,
  };
  return { ...planExtensions(app), app, root };
}

/** The path as a string literal in source, which a Windows backslash needs. */
const lit = (path: string): string => JSON.stringify(path);

describe('what is bundled', () => {
  it('should bundle a sigil extension with an absolute path, as the manifest has it', () => {
    const outside = tempDir('sigil-bundled-outside-');
    const dir = sigilExtension(outside, 'greeter', 'Say hello');

    const { bundled, settled } = appOf(() => `export default { extensions: { hi: ${lit(dir)} } };`);

    expect(bundled).toEqual([
      {
        declared: dir,
        desc: 'Say hello',
        id: expect.stringMatching(/^[0-9a-f]{16}$/u),
        key: 'hi',
        module: join(dir, 'dist', 'extension.mjs'),
      },
    ]);
    expect([...settled]).toEqual(['hi']);
  });

  it('should give two spellings of one directory one id, since the runtime cannot follow a link there', () => {
    const outside = tempDir('sigil-bundled-outside-');
    const dir = sigilExtension(outside, 'greeter');
    const link = join(outside, 'link');
    symlinkSync(dir, link, 'junction');

    const direct = appOf(() => `export default { extensions: { hi: ${lit(dir)} } };`);
    const linked = appOf(() => `export default { extensions: { hi: ${lit(link)} } };`);

    expect(linked.bundled.map((one) => one.id)).toEqual(direct.bundled.map((one) => one.id));
  });

  it('should bundle the `path` of an object entry, and keep the path as written', () => {
    const outside = tempDir('sigil-bundled-outside-');
    const dir = sigilExtension(outside, 'greeter');

    const { bundled } = appOf(
      () => `export default { extensions: { hi: { path: ${lit(dir)}, desc: 'Hi' } } };`
    );

    expect(bundled.map((one) => one.declared)).toEqual([dir]);
  });

  it('should bundle a relative path against `baseDir: import.meta.dirname`', () => {
    const { bundled, root } = appOf((root) => {
      sigilExtension(root, 'extensions-greeter');
      return `export default {
        baseDir: import.meta.dirname,
        extensions: { hi: './extensions-greeter' },
      };`;
    });

    // resolved here, so it means what it meant from source whatever `dist/` is
    expect(bundled).toEqual([
      expect.objectContaining({
        declared: './extensions-greeter',
        module: join(root, 'extensions-greeter', 'dist', 'extension.mjs'),
      }),
    ]);
  });

  it('should bundle a relative path against an absolute `baseDir` string', () => {
    const outside = tempDir('sigil-bundled-outside-');
    sigilExtension(outside, 'greeter');

    const { bundled } = appOf(
      () => `export default { baseDir: ${lit(outside)}, extensions: { hi: './greeter' } };`
    );

    expect(bundled.map((one) => one.module)).toEqual([
      join(outside, 'greeter', 'dist', 'extension.mjs'),
    ]);
  });

  it('should not bundle an entry a later spread may have replaced', () => {
    const outside = tempDir('sigil-bundled-outside-');
    const dir = sigilExtension(outside, 'greeter');

    const { bundled } = appOf(
      () => `export default { extensions: { hi: ${lit(dir)}, ...installedExtensions(dir) } };`
    );

    // the reader calls it computed, since what runs may not be what is written
    expect(bundled.map((one) => one.key)).toEqual([]);
  });

  it('should bundle an entry written after a spread, which is what wins', () => {
    const outside = tempDir('sigil-bundled-outside-');
    const dir = sigilExtension(outside, 'greeter');

    const { bundled } = appOf(
      () => `export default { extensions: { ...installedExtensions(dir), hi: ${lit(dir)} } };`
    );

    expect(bundled.map((one) => one.key)).toEqual(['hi']);
  });
});

describe('what is left a mount made when the app runs', () => {
  it('should not bundle a relative path when the schema does not say what it is relative to', () => {
    const { app, bundled, settled } = appOf((root) => {
      sigilExtension(root, 'greeter');
      return "export default { extensions: { hi: './greeter' } };";
    });

    // with no `baseDir` a relative path is the working directory of whoever runs the app,
    // and the directory the build happened to run in is not that
    expect(bundled).toEqual([]);
    expect([...settled]).toEqual([]);
    // so the warning about it stands, naming the base directory as the way out
    const [warning] = checkRelativeExtensions(app, settled);
    expect(warning?.message).toContain('"./greeter"');
    expect(warning?.message).toContain('baseDir: import.meta.dirname');
  });

  it.each([
    ['a call', 'baseDir: here(),'],
    ['a name', 'baseDir: here,'],
    ['a relative string', "baseDir: './here',"],
    ['one a spread may replace', 'baseDir: import.meta.dirname, ...other,'],
  ])('should not bundle a relative path when `baseDir` is %s', (_, written) => {
    const { bundled } = appOf((root) => {
      sigilExtension(root, 'greeter');
      return `export default { ${written} extensions: { hi: './greeter' } };`;
    });

    expect(bundled).toEqual([]);
  });

  it('should not bundle a bare word, which is a package name under the other rule', () => {
    const { bundled, diagnostics, settled } = appOf((root) => {
      sigilExtension(root, 'greeter');
      return "export default { baseDir: import.meta.dirname, extensions: { hi: 'greeter' } };";
    });

    expect(bundled).toEqual([]);
    expect(diagnostics).toEqual([]);
    expect([...settled]).toEqual([]);
  });

  it('should not bundle a Node program or an executable, which are run from disk', () => {
    const outside = tempDir('sigil-bundled-outside-');
    const file = nodeProgram(outside, 'tool');

    const { app, bundled, diagnostics, settled } = appOf(
      () => `export default { extensions: { tool: ${lit(file)} } };`
    );

    expect(bundled).toEqual([]);
    expect(diagnostics).toEqual([]);
    expect(checkRelativeExtensions(app, settled)).toEqual([]);
  });

  it('should still warn about a relative Node program, which the build cannot bundle', () => {
    const { app, bundled, settled } = appOf((root) => {
      nodeProgram(root, 'tool');
      return "export default { baseDir: import.meta.dirname, extensions: { tool: './tool.mjs' } };";
    });

    expect(bundled).toEqual([]);
    const [warning] = checkRelativeExtensions(app, settled);
    expect(warning?.message).toContain('"./tool.mjs"');
    expect(warning?.message).toContain('is never bundled');
  });

  it('should not warn about a relative path it bundles', () => {
    const { app, bundled, settled } = appOf((root) => {
      sigilExtension(root, 'greeter');
      return "export default { baseDir: import.meta.dirname, extensions: { hi: './greeter' } };";
    });

    expect(bundled).toHaveLength(1);
    expect(checkRelativeExtensions(app, settled)).toEqual([]);
  });

  it('should not bundle a computed path', () => {
    const { bundled, diagnostics } = appOf(
      () => 'export default { extensions: { hi: resolve("x"), ho: { path: where } } };'
    );

    expect(bundled).toEqual([]);
    expect(diagnostics).toEqual([]);
  });

  it('should not bundle a key that would set a prototype', () => {
    const outside = tempDir('sigil-bundled-outside-');
    const dir = sigilExtension(outside, 'greeter');

    const { bundled } = appOf(
      () => `export default { extensions: { ["__proto__"]: ${lit(dir)}, hi: ${lit(dir)} } };`
    );

    expect(bundled.map((one) => one.key)).toEqual(['hi']);
  });

  it('should say so, once, for a path it tried and could not read, and leave it to the app', () => {
    const outside = tempDir('sigil-bundled-outside-');
    const missing = join(outside, 'not-there');

    const { app, bundled, diagnostics, settled } = appOf(
      () => `export default { extensions: { hi: ${lit(missing)} } };`
    );

    expect(bundled).toEqual([]);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ line: 1, severity: 'warning' });
    expect(diagnostics[0]?.message).toContain('the "hi" extension is not bundled');
    expect(diagnostics[0]?.message).toContain('was not found');
    // and the warning about a relative path does not say it a second time
    expect(checkRelativeExtensions(app, settled)).toEqual([]);
  });

  it('should say a relative path it tried and could not read is not bundled, not that it is relative', () => {
    const { app, diagnostics, settled } = appOf(
      () => "export default { baseDir: import.meta.dirname, extensions: { hi: './not-there' } };"
    );

    expect(diagnostics.map((one) => one.message)).toEqual([
      expect.stringContaining('the "hi" extension is not bundled'),
    ]);
    expect(checkRelativeExtensions(app, settled)).toEqual([]);
  });

  it('should escape what it quotes: the key and the path are the app source', () => {
    // fully qualified on every platform, or a Windows build leaves it a run-time mount
    const path = join(resolve('no'), 'where\u001b[2J');
    const { diagnostics } = appOf(
      () => `export default { extensions: { "a\\u001b[31mb": ${lit(path)} } };`
    );

    expect(diagnostics).toHaveLength(1);
    // the message carries no raw escape
    expect(diagnostics[0]?.message).not.toContain(String.fromCharCode(0x1b));
  });
});

describe('the app it writes', () => {
  /** The generated executable for a tree with no commands and the given extensions. */
  function generated(extensions: Parameters<typeof generateBin>[0]['extensions']): string {
    return generateBin({
      extensions,
      from: resolve('app', 'work'),
      schemaModule: resolve('app', 'index.js'),
      tree: { commands: [], diagnostics: [] },
    });
  }

  it('should write nothing for an app that bundles none', () => {
    expect(generated(undefined)).toBe(generated([]));
    expect(generated([])).not.toContain('bundledExtension');
    expect(generated([])).not.toContain('bundle(');
  });

  it('should import the module lazily and write it over what the schema declares', () => {
    const source = generated([
      {
        declared: './greeter',
        desc: 'Say hello',
        id: 'a1b2c3',
        key: 'hi',
        module: resolve('ext', 'dist', 'extension.mjs'),
      },
    ]);

    // lazily: a function that imports, and not an `import` of the module
    expect(source).toMatch(/load: \(\) => import\("\.\.\/\.\.\/ext\/dist\/extension\.mjs"\),/u);
    expect(source).not.toMatch(/^import .*extension\.mjs/mu);
    expect(source).toContain("Symbol.for('@ttylabs/sigil.bundledExtension')");
    expect(source).toContain('...bundle(schema.extensions),');
    expect(source).toContain('desc: "Say hello"');
    expect(source).toContain('id: "a1b2c3"');
  });

  it('should write no path of the machine that built it, but the specifier the bundler follows', () => {
    const module = resolve('ext', 'dist', 'extension.mjs');
    const source = generated([{ declared: './greeter', id: 'a1b2c3', key: 'hi', module }]);

    // the table holds what the app needs and the bundler's import, and a bundle that
    // carried the builder's directory would publish a layout and name it in an error
    expect(source).not.toContain(resolve('ext'));
    const table = source.slice(
      source.indexOf('const bundled = {'),
      source.indexOf('function bundle')
    );
    expect(table).not.toMatch(/\b(module|path):/u);
  });

  it('should write a key that is not an identifier as a key', () => {
    const source = generated([
      {
        declared: '/x',
        id: 'a1b2c3',
        key: 'my-ext',
        module: resolve('ext', 'extension.mjs'),
      },
    ]);

    expect(source).toMatch(/"my-ext": \{/u);
  });
});

describe('what the generated app does with what the schema declares', () => {
  const BAKED = Symbol.for('@ttylabs/sigil.bundledExtension');

  /** The `bundle()` the generated entry carries, evaluated on its own. */
  function bundleOf(): (extensions: unknown) => { extensions?: Record<string, unknown> } {
    const source = generateBin({
      extensions: [
        {
          declared: './greeter',
          desc: 'Say hello',
          id: 'a1b2c3',
          key: 'hi',
          module: resolve('ext', 'extension.mjs'),
        },
      ],
      from: resolve('app', 'work'),
      schemaModule: resolve('app', 'index.js'),
      tree: { commands: [], diagnostics: [] },
    });
    // from the table to the end of the function, which is everything it reads
    const chunk = source.slice(
      source.indexOf('const bundled = {'),
      source.indexOf('function compose')
    );
    return new Function(`${chunk}\nreturn bundle;`)() as never;
  }

  it('should put what was baked beside a string the schema still declares', () => {
    const { extensions } = bundleOf()({ hi: './greeter' });

    expect(extensions?.hi).toMatchObject({ path: './greeter' });
    expect((extensions!.hi as Record<symbol, unknown>)[BAKED]).toMatchObject({
      desc: 'Say hello',
      id: 'a1b2c3',
    });
  });

  it('should keep every property of an object the schema declares', () => {
    const { extensions } = bundleOf()({ hi: { alias: ['h'], hidden: true, path: './greeter' } });

    expect(extensions?.hi).toMatchObject({ alias: ['h'], hidden: true, path: './greeter' });
    expect((extensions!.hi as Record<symbol, unknown>)[BAKED]).toBeDefined();
  });

  it('should leave an entry that no longer says what the build read a mount made at run time', () => {
    const { extensions } = bundleOf()({ hi: './elsewhere', other: './greeter' });

    expect(extensions).toEqual({ hi: './elsewhere', other: './greeter' });
    expect((extensions as Record<string, unknown>).hi).toBe('./elsewhere');
  });

  it('should not touch the schema it was handed', () => {
    const declared = { hi: './greeter' };

    bundleOf()(declared);

    expect(declared).toEqual({ hi: './greeter' });
  });

  it.each([
    ['nothing', undefined],
    ['a list', ['./greeter']],
    ['null', null],
    ['a string', './greeter'],
    ['a Map', new Map([['hi', './greeter']])],
    ['a Date', new Date(0)],
  ])('should say nothing for %s, which the runtime refuses in its own words', (_, value) => {
    expect(bundleOf()(value)).toEqual({});
  });
});

describe('where a declared path is', () => {
  it("should not name a path with no drive on Windows without a base, which is the base drive's", () => {
    expect(resolution('/opt/ext', undefined, true)).toBeUndefined();
    expect(resolution('/opt/ext', undefined, false)).toBe(resolve('/opt/ext'));
  });

  it('should resolve a path with no drive against the base on Windows', () => {
    expect(resolution('/opt/ext', resolve('base'), true)).toBe(
      resolve(resolve('base'), '/opt/ext')
    );
  });

  it('should not name a bare word, or a relative path with no base', () => {
    expect(resolution('ext', resolve('base'), false)).toBeUndefined();
    expect(resolution('./ext', undefined, false)).toBeUndefined();
  });
});

/**
 * Which form of a sigil extension is bundled (SIG-1013).
 *
 * The shared form is bundled only when the runtime this app inlines satisfies the range the
 * extension declares, and every other answer is the self-contained form with nothing said:
 * a mismatch costs a second runtime and is never an error.
 */
describe('which form of an extension is bundled', () => {
  /** An extension with both forms, whose manifest says `peer`, and the app that mounts it. */
  function plan(
    peer: string | undefined,
    runtime: string | undefined,
    options: { shared?: boolean } = {}
  ) {
    const outside = tempDir('sigil-bundled-outside-');
    const dir = join(outside, 'greeter');
    mkdirSync(join(dir, 'dist'), { recursive: true });
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        description: 'Greets',
        name: 'greeter',
        ...(peer !== undefined && { peerDependencies: { '@ttylabs/sigil': peer } }),
        sigil: {
          extension: './dist/extension.mjs',
          ...(options.shared !== false && { shared: './dist/extension.shared.mjs' }),
        },
      })
    );
    writeFileSync(join(dir, 'dist', 'extension.mjs'), 'export default () => ({});\n');
    writeFileSync(join(dir, 'dist', 'extension.shared.mjs'), 'export default () => ({});\n');

    const root = tempDir('sigil-bundled-shared-');
    writeFileSync(join(root, 'index.mjs'), `export default { extensions: { hi: ${lit(dir)} } };`);
    const app = {
      entry: join(root, 'index.mjs'),
      manifest: { dependencies: ['@ttylabs/sigil'], path: join(root, 'package.json') },
      root,
    };

    return { app, bundled: planExtensions(app, runtime).bundled, dir };
  }

  it('should bundle the shared form when the runtime satisfies the range, scoped to the package', () => {
    const { bundled, dir } = plan('^1.2.0', '1.4.0');

    expect(bundled).toHaveLength(1);
    expect(bundled[0]).toMatchObject({
      module: join(dir, 'dist', 'extension.shared.mjs'),
      scope: dir,
    });
  });

  it('should give one directory one id whichever form is bundled', () => {
    const { app } = plan('^1.2.0', '1.4.0');

    // the id is the digest of the self-contained module and not of the file imported, so it
    // does not move with the runtime that happens to be installed where the app is built
    const shared = planExtensions(app, '1.4.0').bundled[0]!;
    const alone = planExtensions(app, '2.0.0').bundled[0]!;

    expect(shared.module).not.toBe(alone.module);
    expect(shared.id).toBe(alone.id);
  });

  it.each([
    ['a runtime outside the range', '^1.2.0', '2.0.0'],
    ['a 0.x minor, which a caret does not cover', '^0.3.0', '0.4.0'],
    // any range at all, so that a runtime read as some default would not be what failed this
    ['a runtime the app cannot name', '*', undefined],
    ['a range that is not one', 'latest', '1.4.0'],
    ['no range', undefined, '1.4.0'],
  ])('should bundle the self-contained form for %s', (_, peer, runtime) => {
    const { bundled, dir } = plan(peer, runtime);

    expect(bundled).toHaveLength(1);
    expect(bundled[0]!.module).toBe(join(dir, 'dist', 'extension.mjs'));
    expect(bundled[0]!.scope).toBeUndefined();
  });

  it('should bundle the self-contained form of an extension that names no shared form', () => {
    const { bundled, dir } = plan('^1.2.0', '1.4.0', { shared: false });

    expect(bundled[0]!.module).toBe(join(dir, 'dist', 'extension.mjs'));
    expect(bundled[0]!.scope).toBeUndefined();
  });
});

describe('the version of the runtime an app inlines', () => {
  /** An app in a fresh directory whose `node_modules` holds a `@ttylabs/sigil` at `version`. */
  function appWithRuntime(version: unknown): Parameters<typeof runtimeVersion>[0] {
    const root = tempDir('sigil-runtime-version-');
    const pkg = join(root, 'node_modules', '@ttylabs', 'sigil');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      join(pkg, 'package.json'),
      JSON.stringify({
        exports: { './package.json': './package.json' },
        name: '@ttylabs/sigil',
        version,
      })
    );
    return {
      entry: join(root, 'index.mjs'),
      manifest: { dependencies: [], path: join(root, 'package.json') },
      root,
    };
  }

  it("should be the one in the app's own node_modules, read from its manifest", () => {
    expect(runtimeVersion(appWithRuntime('3.1.4'))).toBe('3.1.4');
  });

  it('should be nothing when the version is not a string, or no runtime is installed', () => {
    expect(runtimeVersion(appWithRuntime(7))).toBeUndefined();
    expect(
      runtimeVersion({
        entry: 'x',
        manifest: { dependencies: [], path: '' },
        root: tempDir('sigil-runtime-none-'),
      })
    ).toBeUndefined();
  });
});
