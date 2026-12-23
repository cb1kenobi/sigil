import { planExtensions, resolution } from '../../src/build/bundled-extensions.ts';
import { generateBin, moduleSpecifier } from '../../src/build/generate.ts';
import { runtimeVersion } from '../../src/build/runtime.ts';
import { checkRelativeExtensions } from '../../src/build/schema-extensions.ts';
import { resolveCommandTree } from '../../src/build/tree.ts';
import { tempDir } from '../temp.ts';
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, posix, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  return { ...planExtensions(app, []), app, root };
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
    expect(settled.size).toBe(1);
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

// SIG-1042: a package name is found in node_modules as the runtime finds it, and bundled like a path
describe('a package name', () => {
  it('should bundle a sigil extension installed in node_modules beside `baseDir`', () => {
    const { bundled, root, settled } = appOf((root) => {
      sigilExtension(join(root, 'node_modules'), 'greeter', 'Say hello');
      return "export default { baseDir: import.meta.dirname, extensions: { hi: 'greeter' } };";
    });

    // the module is the real path of what was found, since that is what a package manager that links leaves
    expect(bundled).toEqual([
      {
        declared: 'greeter',
        desc: 'Say hello',
        id: expect.stringMatching(/^[0-9a-f]{16}$/u),
        key: 'hi',
        module: join(realpathSync(root), 'node_modules', 'greeter', 'dist', 'extension.mjs'),
      },
    ]);
    expect(settled.size).toBe(1);
  });

  it('should bundle a scoped name, and the `path` of an object entry', () => {
    const { bundled, root } = appOf((root) => {
      sigilExtension(join(root, 'node_modules', '@acme'), 'cli-auth');
      return "export default { baseDir: import.meta.dirname, extensions: { auth: { path: '@acme/cli-auth', desc: 'Sign in' } } };";
    });

    expect(bundled.map((one) => [one.declared, one.key, one.module])).toEqual([
      [
        '@acme/cli-auth',
        'auth',
        join(realpathSync(root), 'node_modules', '@acme', 'cli-auth', 'dist', 'extension.mjs'),
      ],
    ]);
  });

  it('should look in every directory above `baseDir`, as require() does', () => {
    const { bundled, root } = appOf((root) => {
      sigilExtension(join(root, 'node_modules'), 'greeter');
      const deep = join(root, 'src', 'deep');
      return `export default { baseDir: ${lit(deep)}, extensions: { hi: 'greeter' } };`;
    });

    expect(bundled.map((one) => one.module)).toEqual([
      join(realpathSync(root), 'node_modules', 'greeter', 'dist', 'extension.mjs'),
    ]);
  });

  it('should bundle the real path of a package a package manager links in, and give both spellings one id', () => {
    const store = tempDir('sigil-bundled-store-');
    const dir = sigilExtension(store, 'greeter');

    const linked = appOf((root) => {
      mkdirSync(join(root, 'node_modules'));
      symlinkSync(dir, join(root, 'node_modules', 'greeter'), 'junction');
      return "export default { baseDir: import.meta.dirname, extensions: { hi: 'greeter' } };";
    });
    const direct = appOf(() => `export default { extensions: { hi: ${lit(dir)} } };`);

    expect(linked.bundled.map((one) => one.module)).toEqual([
      join(realpathSync(dir), 'dist', 'extension.mjs'),
    ]);
    expect(linked.bundled.map((one) => one.id)).toEqual(direct.bundled.map((one) => one.id));
  });

  it('should not bundle a package that is a Node program, which is run from disk', () => {
    const { bundled, diagnostics, settled } = appOf((root) => {
      const dir = join(root, 'node_modules', 'tool');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ bin: './cli.mjs', name: 'tool' }));
      writeFileSync(join(dir, 'cli.mjs'), 'console.log("hi");\n');
      return "export default { baseDir: import.meta.dirname, extensions: { hi: 'tool' } };";
    });

    expect(bundled).toEqual([]);
    expect(diagnostics).toEqual([]);
    expect(settled.size).toBe(0);
  });

  it('should say a package it could not read is not bundled, and leave it to the app', () => {
    const { diagnostics } = appOf((root) => {
      const dir = join(root, 'node_modules', 'broken');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({ sigil: { extension: './nope.mjs' } })
      );
      return "export default { baseDir: import.meta.dirname, extensions: { hi: 'broken' } };";
    });

    expect(diagnostics.map((one) => one.message)).toEqual([
      expect.stringContaining('the "hi" extension is not bundled, because it cannot be read here'),
    ]);
    expect(diagnostics[0]?.message).toContain('mounted from `broken` when the app runs');
    expect(diagnostics[0]?.message).not.toContain('cloned repository');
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
    expect(settled.size).toBe(0);
    // so the warning about it stands, naming the base directory as the way out
    const [warning] = checkRelativeExtensions(app, [], settled);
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

  it('should not bundle a bare word that is not in any node_modules, and say so', () => {
    // a directory beside the schema is not what a package name means
    const { bundled, diagnostics, settled } = appOf((root) => {
      sigilExtension(root, 'sigil-1042-not-installed');
      return "export default { baseDir: import.meta.dirname, extensions: { hi: 'sigil-1042-not-installed' } };";
    });

    expect(bundled).toEqual([]);
    expect(settled.size).toBe(1);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('the "hi" extension is not bundled');
    expect(diagnostics[0]?.message).toContain('is not in any node_modules');
  });

  it('should leave a package name with no `baseDir` a mount made when the app runs, and warn', () => {
    // the working directory of whoever runs the app is where it is looked for, and the build's is not
    const { app, bundled, diagnostics, settled } = appOf((root) => {
      sigilExtension(join(root, 'node_modules'), 'greeter');
      return "export default { extensions: { hi: 'greeter' } };";
    });

    expect(bundled).toEqual([]);
    expect(diagnostics).toEqual([]);
    expect(settled.size).toBe(0);
    expect(checkRelativeExtensions(app, [], settled).map((one) => one.message)).toEqual([
      expect.stringContaining('the "hi" extension is the package "greeter"'),
    ]);
  });

  it.each([
    ['a version', 'greeter@1.0.0'],
    ['owner/repo, which is GitHub', 'acme/greeter'],
    ['a .tgz file', 'greeter.tgz'],
    ['a URL', 'https://example.com/greeter.tgz'],
    ['a git source', 'github:acme/greeter'],
    ['the home directory', '~/greeter'],
    ['a file: URL', 'file:///opt/greeter'],
  ])('should not resolve %s as a package name', (_, declared) => {
    const { bundled, diagnostics, settled } = appOf((root) => {
      sigilExtension(join(root, 'node_modules'), 'greeter');
      return `export default { baseDir: import.meta.dirname, extensions: { hi: ${lit(declared)} } };`;
    });

    expect(bundled).toEqual([]);
    expect(diagnostics).toEqual([]);
    expect(settled.size).toBe(0);
  });

  it('should not bundle a Node program or an executable, which are run from disk', () => {
    const outside = tempDir('sigil-bundled-outside-');
    const file = nodeProgram(outside, 'tool');

    const { app, bundled, diagnostics, settled } = appOf(
      () => `export default { extensions: { tool: ${lit(file)} } };`
    );

    expect(bundled).toEqual([]);
    expect(diagnostics).toEqual([]);
    expect(checkRelativeExtensions(app, [], settled)).toEqual([]);
  });

  it('should still warn about a relative Node program, which the build cannot bundle', () => {
    const { app, bundled, settled } = appOf((root) => {
      nodeProgram(root, 'tool');
      return "export default { baseDir: import.meta.dirname, extensions: { tool: './tool.mjs' } };";
    });

    expect(bundled).toEqual([]);
    const [warning] = checkRelativeExtensions(app, [], settled);
    expect(warning?.message).toContain('"./tool.mjs"');
    expect(warning?.message).toContain('is never bundled');
  });

  it('should not warn about a relative path it bundles', () => {
    const { app, bundled, settled } = appOf((root) => {
      sigilExtension(root, 'greeter');
      return "export default { baseDir: import.meta.dirname, extensions: { hi: './greeter' } };";
    });

    expect(bundled).toHaveLength(1);
    expect(checkRelativeExtensions(app, [], settled)).toEqual([]);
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
    expect(checkRelativeExtensions(app, [], settled)).toEqual([]);
  });

  it('should say a relative path it tried and could not read is not bundled, not that it is relative', () => {
    const { app, diagnostics, settled } = appOf(
      () => "export default { baseDir: import.meta.dirname, extensions: { hi: './not-there' } };"
    );

    expect(diagnostics.map((one) => one.message)).toEqual([
      expect.stringContaining('the "hi" extension is not bundled'),
    ]);
    expect(checkRelativeExtensions(app, [], settled)).toEqual([]);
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

/**
 * The specifier a bundled extension's module is imported by, from any platform (SIG-1043).
 *
 * `relative()` answers with an absolute path where there is no relative one -- another
 * drive, a UNC share -- and `D:/ext/index.js` is a URL with the scheme `d:` to Node's own
 * loader, which is not a thing to hand a bundler or a runtime. A `file:` URL names any
 * module wherever the entry is, and is read back to the same path.
 */
describe("a bundled extension's specifier", () => {
  const from = win32.join(`C:${win32.sep}`, 'app', 'work');

  it('should be relative on the same drive', () => {
    const module = win32.join(`C:${win32.sep}`, 'ext', 'dist', 'extension.mjs');

    expect(moduleSpecifier(from, module, win32)).toBe('../../ext/dist/extension.mjs');
  });

  it('should be a file URL for a module on another drive', () => {
    const module = win32.join(`D:${win32.sep}`, 'ext', 'dist', 'extension.mjs');
    const written = moduleSpecifier(from, module, win32);

    expect(written).toBe('file:///D:/ext/dist/extension.mjs');
    expect(fileURLToPath(written, { windows: true })).toBe(module);
  });

  it('should be a file URL for a module on a UNC share', () => {
    const module = win32.join(`${win32.sep}${win32.sep}host`, 'share', 'ext', 'extension.mjs');
    const written = moduleSpecifier(from, module, win32);

    expect(written).toBe('file://host/share/ext/extension.mjs');
    expect(fileURLToPath(written, { windows: true })).toBe(module);
  });

  it('should escape what a URL has to, so that a # in a name is a name', () => {
    const module = win32.join(`D:${win32.sep}`, 'ext #1', 'extension.mjs');
    const written = moduleSpecifier(from, module, win32);

    expect(written).not.toContain('#');
    expect(fileURLToPath(written, { windows: true })).toBe(module);
  });

  it('should be relative on a POSIX platform, where there is always a relative path', () => {
    const module = posix.join(posix.sep, 'ext', 'dist', 'extension.mjs');

    expect(moduleSpecifier(posix.join(posix.sep, 'app', 'work'), module, posix)).toBe(
      '../../ext/dist/extension.mjs'
    );
  });

  it("should be this platform's own when none is named", () => {
    expect(moduleSpecifier(resolve('app', 'work'), resolve('ext', 'extension.mjs'))).toBe(
      '../../ext/extension.mjs'
    );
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
    expect(resolution('/opt/ext', undefined, false)).toEqual({ value: resolve('/opt/ext') });
  });

  it('should resolve a path with no drive against the base on Windows', () => {
    expect(resolution('/opt/ext', resolve('base'), true)).toEqual({
      value: resolve(resolve('base'), '/opt/ext'),
    });
  });

  it('should name a package by what the source wrote, and where to look for it', () => {
    expect(resolution('ext', resolve('base'), false)).toEqual({
      from: resolve('base'),
      value: 'ext',
    });
    expect(resolution('@acme/ext', resolve('base'), false)).toEqual({
      from: resolve('base'),
      value: '@acme/ext',
    });
  });

  it('should not name a package, or a relative path, with no base', () => {
    expect(resolution('ext', undefined, false)).toBeUndefined();
    expect(resolution('./ext', undefined, false)).toBeUndefined();
  });

  it('should not name a spelling the runtime does not read as a package or a path it can know', () => {
    for (const declared of ['ext@1', 'a/b', 'ext.tgz', '~/ext', 'file:///ext', 'https://x/y.tgz']) {
      expect(resolution(declared, resolve('base'), false)).toBeUndefined();
    }
  });
});

describe("a command's extensions (SIG-1033)", () => {
  /** The directory the app's command modules are in. */
  const COMMANDS = 'commands';

  /**
   * An app whose schema routes `./commands`, with the modules `files` writes there: the plan,
   * the app and the tree it was made from.
   */
  function appWith(
    files: (ext: string) => Record<string, string>,
    schema = "export default { commands: './commands' };"
  ): ReturnType<typeof planExtensions> & {
    app: Parameters<typeof planExtensions>[0];
    commandsDir: string;
    tree: ReturnType<typeof resolveCommandTree>['commands'];
  } {
    const root = tempDir('sigil-bundled-commands-');
    const commandsDir = join(root, COMMANDS);
    mkdirSync(commandsDir);
    writeFileSync(join(root, 'index.mjs'), schema);
    // beside `commands/`, since everything in it is a route
    const ext = join(root, 'ext');
    mkdirSync(ext);
    for (const [name, source] of Object.entries(files(ext))) {
      mkdirSync(join(commandsDir, name, '..'), { recursive: true });
      writeFileSync(join(commandsDir, name), source);
    }
    const app = {
      entry: join(root, 'index.mjs'),
      manifest: { dependencies: ['@ttylabs/sigil'], path: join(root, 'package.json') },
      root,
    };
    const { commands: tree } = resolveCommandTree(commandsDir);
    return { ...planExtensions(app, tree), app, commandsDir, tree };
  }

  it('should say which module, and where in it, with what it read', () => {
    const { bundled, commands, commandsDir } = appWith((ext) => {
      sigilExtension(ext, 'greeter');
      return {
        'deploy.mjs': `export default {
          extensions: { hi: '../ext/greeter' },
          commands: { inner: { extensions: { again: '../ext/greeter' } } },
        };`,
      };
    });

    const entry = (key: string) =>
      expect.objectContaining({
        declared: '../ext/greeter',
        key,
        module: join(commandsDir, '..', 'ext', 'greeter', 'dist', 'extension.mjs'),
      });
    // the schema's own is untouched, and these are the module's
    expect(bundled).toEqual([]);
    expect(commands).toEqual([
      {
        module: join(commandsDir, 'deploy.mjs'),
        sites: [
          { at: [], bundled: [entry('hi')] },
          { at: ['inner'], bundled: [entry('again')] },
        ],
      },
    ]);
    // one module is one id, which is what the runtime's cycle guard compares
    const [{ sites }] = commands;
    expect(sites[0]?.bundled[0]?.id).toMatch(/^[0-9a-f]{16}$/u);
    expect(sites[0]?.bundled[0]?.id).toBe(sites[1]?.bundled[0]?.id);
  });

  it('should resolve a relative path against the directory the command module is in', () => {
    const { commands, commandsDir } = appWith((ext) => {
      // two levels up from a module in a subdirectory, which is not where the schema is
      sigilExtension(ext, 'greeter');
      return { 'db/migrate.mjs': "export default { extensions: { hi: '../../ext/greeter' } };" };
    });

    expect(commands.map((one) => one.sites[0]?.bundled[0]?.module)).toEqual([
      join(commandsDir, '..', 'ext', 'greeter', 'dist', 'extension.mjs'),
    ]);
  });

  // SIG-1042: a command module's directory is where a package name is looked for from
  it('should find a package name from the directory the command module is in', () => {
    const { commands, commandsDir } = appWith((ext) => {
      sigilExtension(join(ext, '..', 'node_modules'), 'greeter');
      return { 'db/migrate.mjs': "export default { extensions: { hi: 'greeter' } };" };
    });

    expect(commands.map((one) => one.sites[0]?.bundled[0]?.module)).toEqual([
      join(realpathSync(commandsDir), '..', 'node_modules', 'greeter', 'dist', 'extension.mjs'),
    ]);
  });

  it('should not warn about a package name it bundles into a command module', () => {
    const { app, diagnostics, settled, tree } = appWith((ext) => {
      sigilExtension(join(ext, '..', 'node_modules'), 'greeter');
      return { 'a.mjs': "export default { extensions: { hi: 'greeter' } };" };
    });

    // bundled, and not settled by failing to be read
    expect(diagnostics).toEqual([]);
    expect(settled.size).toBe(1);
    expect(checkRelativeExtensions(app, tree, settled)).toEqual([]);
  });

  it('should warn about a package that is a Node program, which a built app looks for where it is run', () => {
    const { app, diagnostics, settled, tree } = appWith((ext) => {
      const dir = join(ext, '..', 'node_modules', 'tool');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ bin: './cli.mjs', name: 'tool' }));
      writeFileSync(join(dir, 'cli.mjs'), '');
      return { 'a.mjs': "export default { extensions: { hi: 'tool' } };" };
    });

    expect(diagnostics).toEqual([]);
    expect(checkRelativeExtensions(app, tree, settled).map((one) => one.message)).toEqual([
      expect.stringContaining('the "hi" extension is the package "tool"'),
    ]);
  });

  it('should say what a command module with no baseDir risks, once, when the package cannot be read', () => {
    const { app, diagnostics, settled, tree } = appWith(() => ({
      'a.mjs': "export default { extensions: { hi: 'sigil-1415-not-installed' } };",
    }));

    expect(diagnostics.map((one) => one.message)).toEqual([
      expect.stringMatching(
        /is not bundled.*Also, the command sets no `baseDir`.*cloned repository/u
      ),
    ]);
    expect(checkRelativeExtensions(app, tree, settled)).toEqual([]);
  });

  it('should not bundle a package name for a module a load imports, which has no directory of its own', () => {
    const { app, tree } = appWith((ext) => {
      sigilExtension(join(ext, '..', 'node_modules'), 'greeter');
      return { 'a.mjs': "export default { extensions: { hi: 'greeter' } };" };
    });

    expect(
      planExtensions(
        app,
        tree.map((one) => ({ ...one, loaded: true }))
      ).commands
    ).toEqual([]);
  });

  describe('a module a load imports has no directory of its own to resolve against', () => {
    /** The app of `appWith()`, with the plan made again as if each command were a `load`. */
    function loadedWith(
      source: string | ((root: string) => string),
      beside: (root: string) => void = () => {}
    ) {
      const { app, tree } = appWith((ext) => {
        sigilExtension(ext, 'greeter');
        beside(join(ext, '..'));
        return { 'a.mjs': typeof source === 'string' ? source : source(join(ext, '..')) };
      });
      const loaded = tree.map((one) => ({ ...one, loaded: true }));
      return { app, loaded, plan: planExtensions(app, loaded) };
    }

    it('should not bundle a relative path when the module sets no baseDir, and say what it is', () => {
      const { app, loaded, plan } = loadedWith(
        "export default { extensions: { hi: '../ext/greeter' } };"
      );

      expect(plan.commands).toEqual([]);
      const [warning, ...rest] = checkRelativeExtensions(app, loaded, plan.settled);
      expect(rest).toEqual([]);
      expect(warning?.message).toContain('the `baseDir` the command sets');
      expect(warning?.message).not.toContain('directory the command');
    });

    it('should read a module reached both ways as the file it is, whichever came first', () => {
      const { app, tree } = appWith((ext) => {
        sigilExtension(ext, 'greeter');
        return { 'a.mjs': "export default { extensions: { hi: '../ext/greeter' } };" };
      });
      const [path] = tree;
      const both = [
        [path!, { ...path!, loaded: true, name: 'again' }],
        [{ ...path!, loaded: true, name: 'again' }, path!],
      ];

      for (const commands of both) {
        // bundled against the directory the file is in, and said once
        expect(planExtensions(app, commands).commands).toHaveLength(1);
      }
    });

    it('should find a package name from the absolute baseDir the module sets', () => {
      const { plan } = loadedWith(
        (root) => `export default { baseDir: ${lit(root)}, extensions: { hi: 'greeter-1042' } };`,
        (root) => sigilExtension(join(root, 'node_modules'), 'greeter-1042')
      );

      expect(plan.commands.map((one) => one.sites[0]?.bundled.map((entry) => entry.key))).toEqual([
        ['hi'],
      ]);
    });

    it('should resolve it against the absolute baseDir the module sets', () => {
      const { loaded, plan } = loadedWith(
        (root) => `export default { baseDir: ${lit(root)}, extensions: { hi: './ext/greeter' } };`
      );

      expect(loaded).toHaveLength(1);
      expect(plan.commands.map((one) => one.sites[0]?.bundled.map((entry) => entry.key))).toEqual([
        ['hi'],
      ]);
    });
  });

  it('should bundle an absolute path and the `path` of an object entry', () => {
    const outside = tempDir('sigil-bundled-outside-');
    const dir = sigilExtension(outside, 'greeter');

    const { commands } = appWith(() => ({
      'a.mjs': `export default { extensions: { one: ${lit(dir)}, two: { path: ${lit(dir)}, desc: 'x' } } };`,
    }));

    expect(commands[0]?.sites[0]?.bundled.map((one) => one.key)).toEqual(['one', 'two']);
  });

  it('should not warn about a relative path it bundles', () => {
    const { app, settled, tree } = appWith((ext) => {
      sigilExtension(ext, 'greeter');
      return { 'a.mjs': "export default { extensions: { hi: '../ext/greeter' } };" };
    });

    expect(settled.size).toBe(1);
    expect(checkRelativeExtensions(app, tree, settled)).toEqual([]);
    // and does without the plan's say-so
    expect(checkRelativeExtensions(app, tree)).toHaveLength(1);
  });

  it('should still warn about a relative Node program, which the build cannot bundle', () => {
    const { app, commands, settled, tree } = appWith((ext) => {
      nodeProgram(ext, 'tool');
      return { 'a.mjs': "export default { extensions: { tool: '../ext/tool.mjs' } };" };
    });

    expect(commands).toEqual([]);
    const [warning] = checkRelativeExtensions(app, tree, settled);
    expect(warning?.message).toContain('"../ext/tool.mjs"');
    expect(warning?.message).toContain('never bundled');
  });

  it('should say once, and not as relative, what it tried and could not read', () => {
    const { app, commands, diagnostics, settled, tree } = appWith(() => ({
      'a.mjs': "export default { extensions: { hi: './not-there' } };",
    }));

    expect(commands).toEqual([]);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ line: 1, severity: 'warning' });
    expect(diagnostics[0]?.message).toContain('the "hi" extension is not bundled');
    expect(checkRelativeExtensions(app, tree, settled)).toEqual([]);
  });

  it('should keep two maps that share a key apart', () => {
    // the schema's `hi` has no base and is left a mount, and the command's is bundled: the
    // warning about the first must not be lost to the second being settled
    const { app, commands, settled, tree } = appWith((ext) => {
      sigilExtension(ext, 'greeter');
      return { 'a.mjs': "export default { extensions: { hi: '../ext/greeter' } };" };
    }, "export default { commands: './commands', extensions: { hi: './greeter' } };");

    expect(commands).toHaveLength(1);
    const warnings = checkRelativeExtensions(app, tree, settled);
    expect(warnings.map((one) => one.file)).toEqual([app.entry]);
  });

  it('should not bundle an entry a later spread may have replaced', () => {
    const outside = tempDir('sigil-bundled-outside-');
    const dir = sigilExtension(outside, 'greeter');

    const { commands } = appWith(() => ({
      'a.mjs': `export default { extensions: { hi: ${lit(dir)}, ...installedExtensions(dir) } };`,
    }));

    expect(commands).toEqual([]);
  });

  it('should plan nothing for a tree with no module that declares one', () => {
    const { bundled, commands, diagnostics, settled } = appWith(() => ({
      'a.mjs': "export default { desc: 'none' };",
    }));

    expect([bundled, commands, diagnostics, settled.size]).toEqual([[], [], [], 0]);
  });
});

describe("the app it writes for a command's extensions", () => {
  const module = resolve('commands', 'deploy.mjs');
  const extension = resolve('ext', 'dist', 'extension.mjs');
  const bundled = (key: string) => ({
    declared: './greeter',
    desc: 'Say hello',
    id: 'a1b2c3',
    key,
    module: extension,
  });

  /** The generated executable, over a tree with `deploy` in a module and `other` in another. */
  function generated(
    commandExtensions: NonNullable<Parameters<typeof generateBin>[0]['commandExtensions']>
  ): string {
    return generateBin({
      commandExtensions,
      from: resolve('app', 'work'),
      schemaModule: resolve('app', 'index.js'),
      tree: {
        commands: [
          { commands: [], kind: 'module', module, name: 'deploy' },
          { commands: [], kind: 'module', module: resolve('commands', 'other.mjs'), name: 'other' },
        ],
        diagnostics: [],
      },
    });
  }

  it('should write over what only the module that has one imports', () => {
    const source = generated([{ module, sites: [{ at: [], bundled: [bundled('hi')] }] }]);

    expect(source).toContain(
      'load: () => import("../../commands/deploy.mjs").then((mod) => bundleCommand(mod, bundledIn[0])),'
    );
    // the other is the import it always was
    expect(source).toContain('load: () => import("../../commands/other.mjs"),');
    // and the schema's has none to write, so it is not touched
    expect(source).not.toContain('...bundle(schema.extensions)');
    expect(source).toContain('const bundled = {};');
  });

  it('should print nothing of it for an app that has none', () => {
    const source = generated([]);

    expect(source).not.toContain('bundleCommand');
    expect(source).not.toContain('bundledIn');
  });

  it('should write no path of the machine that built it, but the specifier the bundler follows', () => {
    const source = generated([{ module, sites: [{ at: [], bundled: [bundled('hi')] }] }]);
    const table = source.slice(
      source.indexOf('const bundledIn'),
      source.indexOf('function bundleCommand')
    );

    expect(table).toContain('load: () => import("../../ext/dist/extension.mjs"),');
    // as written and as a string literal spells it, which a Windows backslash is not
    expect(table).not.toContain(resolve('ext'));
    expect(table).not.toContain(JSON.stringify(resolve('ext')).slice(1, -1));
    expect(table).not.toMatch(/\b(module|path):/u);
  });

  describe('what it does to a module', () => {
    const BAKED = Symbol.for('@ttylabs/sigil.bundledExtension');

    /** `bundleCommand()` as the generated entry carries it, over the one table. */
    function bundleOf(): (mod: unknown) => unknown {
      const source = generated([
        {
          module,
          sites: [
            { at: [], bundled: [bundled('hi')] },
            { at: ['inner', 'deeper'], bundled: [bundled('again')] },
          ],
        },
      ]);
      const chunk = source.slice(
        source.indexOf('const bundled = {'),
        source.indexOf('function compose')
      );
      const run = new Function(`${chunk}\nreturn (mod) => bundleCommand(mod, bundledIn[0]);`)();
      return run as never;
    }

    /** What the module's `default` came to. */
    const declared = (mod: unknown): Record<string, unknown> =>
      (mod as { default: Record<string, unknown> }).default;

    const baked = (entry: unknown): unknown => (entry as Record<symbol, unknown>)[BAKED];

    it('should write the baked entry over what the module declares, as for the schema', () => {
      const run = bundleOf();
      const def = {
        desc: 'deploy',
        extensions: { hi: { alias: ['h'], path: './greeter' }, other: './other' },
      };

      const { extensions } = declared(run({ default: def })) as {
        extensions: Record<string, unknown>;
      };

      expect(extensions.hi).toMatchObject({ alias: ['h'], path: './greeter' });
      expect(baked(extensions.hi)).toMatchObject({ desc: 'Say hello', id: 'a1b2c3' });
      // one that is not in the table is left as it was
      expect(extensions.other).toBe('./other');
    });

    it('should write over the inline commands by their names, however deep', () => {
      const run = bundleOf();
      const def = {
        commands: { inner: { commands: { deeper: { extensions: { again: './greeter' } } } } },
      };

      const result = declared(run({ default: def })) as {
        commands: { inner: { commands: { deeper: { extensions: Record<string, unknown> } } } };
      };

      expect(baked(result.commands.inner.commands.deeper.extensions.again)).toBeDefined();
    });

    it('should leave an entry that no longer says what the build read a mount made at run time', () => {
      const { extensions } = declared(
        bundleOf()({ default: { extensions: { hi: './elsewhere' } } })
      ) as { extensions: Record<string, unknown> };

      expect(extensions.hi).toBe('./elsewhere');
    });

    it('should not touch the module it was handed, which the loader shares with every importer', () => {
      const run = bundleOf();
      const def = { extensions: { hi: './greeter' } };
      const mod = { default: def };

      run(mod);

      expect(def).toEqual({ extensions: { hi: './greeter' } });
      expect(mod.default).toBe(def);
    });

    it.each([
      ['a module that is not an object', 'text'],
      ['no module at all', undefined],
      ['a default export that is not an object', { default: 'text' }],
      ['a default export that is a list', { default: [] }],
      ['a default export that is null', { default: null }],
    ])('should hand on %s for the loader to refuse in its own words', (_, mod) => {
      expect(bundleOf()(mod)).toBe(mod);
    });

    it('should take what the loader takes for a command, however it describes itself', () => {
      const run = bundleOf();
      // a tag changes what `Object.prototype.toString()` says and nothing the loader asks
      const tagged = { [Symbol.toStringTag]: 'Deploy', extensions: { hi: './greeter' } };
      const asked = declared(run({ default: tagged })) as { extensions: Record<string, unknown> };

      expect(baked(asked.extensions.hi)).toBeDefined();
      // the inline commands of it are asked the same
      const nested = {
        commands: {
          inner: {
            [Symbol.toStringTag]: 'Inner',
            commands: {
              deeper: { [Symbol.toStringTag]: 'Deeper', extensions: { again: './greeter' } },
            },
          },
        },
      };
      const bakedAgain = (declared(run({ default: nested })) as typeof nested).commands.inner
        .commands.deeper.extensions;
      expect(baked(bakedAgain.again)).toBeDefined();
      // and a list is no command however it is tagged, which the loader refuses in its words
      const list = Object.assign([], { [Symbol.toStringTag]: 'Object' });
      expect(run({ default: list })).toEqual({ default: list });
    });

    it('should read a loader that hands back the command itself', () => {
      const result = bundleOf()({ extensions: { hi: './greeter' } });

      expect(
        baked(
          declared(result).extensions &&
            (declared(result).extensions as never as Record<string, unknown>).hi
        )
      ).toBeDefined();
    });

    it.each([
      ['a list', ['./greeter']],
      ['null', null],
      ['a Map', new Map([['hi', './greeter']])],
    ])('should leave an `extensions` that is %s to the runtime to refuse', (_, value) => {
      const result = declared(bundleOf()({ default: { extensions: value } }));

      expect(result.extensions).toBe(value);
    });

    it('should leave inline commands that are not plain objects alone', () => {
      const commands = { inner: './inner.mjs' };

      const result = declared(bundleOf()({ default: { commands } }));

      expect(result.commands).toEqual(commands);
    });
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

    return { app, bundled: planExtensions(app, [], runtime).bundled, dir };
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
    const shared = planExtensions(app, [], '1.4.0').bundled[0]!;
    const alone = planExtensions(app, [], '2.0.0').bundled[0]!;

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
