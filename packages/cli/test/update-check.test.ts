import {
  assertUpdateCheckDeclared,
  bakedUpdateCheck,
  bundleApp,
  checkSchemaUpdateCheck,
  discoverApp,
  handCalledCheckWarning,
  importsCheckFunction,
  readSchemaUpdateCheck,
  schemaWantsUpdateCheck,
  resolveCommandTree,
  updateCheckDefine,
  UPDATE_CHECK_DEFINE,
  updateCheckVerdict,
  wrappedCheckWarning,
} from '../src/build/index.ts';
import { binaryName, hostTarget } from '../src/build/index.ts';
import { objectLiteral } from '../src/build/literals.ts';
import { parseModule } from '../src/build/parse-module.ts';
import { readSigilConfig, type SigilConfig } from '../src/config.ts';
import { run } from '../src/index.ts';
import { tempDir } from './temp.js';
import { checkedChecker } from '@ttylabs/sigil/updates';
import { whichSync } from '@ttylabs/sigil/which';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Expression } from 'oxc-parser';
import { afterAll, describe, expect, it, vi } from 'vitest';

/**
 * The update check, from `sigil.json` to a built app that really runs it.
 *
 * `src/updates/` read its worker off a path relative to its own module URL,
 * and nothing imports that file -- so no bundler could see it, every app
 * `sigil build` produced died on `ENOENT` the first time it checked for an
 * update, and the build reported complete success throughout. The suite could
 * not see it because it tested the check from **source**, where the file is
 * right there. So the test that matters here builds an app and runs it.
 *
 * It needs `dist/`, like everything else in this package, and it reaches no
 * network: the app is pointed at a port nothing is listening on, which fails
 * for a reason that says which half ran. A connection refused comes from the
 * worker and proves it was found; an `ENOENT` is the defect.
 */

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const app = join(fixtures, 'updates');

// inside the fixture's own `out/` rather than beside it: `cli.test.ts` asserts
// that every file under `test/fixtures` is tracked by git, and allows exactly
// two places for output a test writes -- an `out/` with a `.gitignore` of its
// own, and anything under a `node_modules`. A directory of untracked variants
// anywhere else fails that guard, and fails it *intermittently*, because
// whether the files are still there when `cli.test.ts` runs depends on which
// file vitest finishes first.
//
// It also has to sit under `packages/cli`, because the app imports
// `@ttylabs/sigil` by name and node resolves that by walking up from the file
// -- the nearest copy is `packages/cli/node_modules`, which is why a temp
// directory would need a symlink to work at all.
const variants = join(app, 'out', 'variants');

/** Packaging needs a runtime to embed; without one there is no binary to ask. */
const hasBun = Boolean(whichSync('bun'));

afterAll(() => {
  rmSync(variants, { force: true, recursive: true });
});

/**
 * The fixture app, copied, with a `sigil.json` of the caller's beside it.
 *
 * One fixture built against several declarations rather than a fixture per
 * declaration -- and inside the repository rather than in a temp directory,
 * because the app imports `@ttylabs/sigil` by name and node resolves that by
 * walking up from the file.
 */
function variant(name: string, config?: unknown, entry?: string, file = 'index.js'): string {
  const root = join(variants, name);
  rmSync(root, { force: true, recursive: true });
  mkdirSync(root, { recursive: true });
  cpSync(join(app, 'package.json'), join(root, 'package.json'));
  cpSync(join(app, 'src'), join(root, 'src'), { recursive: true });
  if (entry !== undefined) {
    writeFileSync(join(root, 'src', file), entry);
  }
  if (config !== undefined) {
    writeFileSync(join(root, 'sigil.json'), JSON.stringify(config, null, 2));
  }
  return root;
}

/**
 * An entry module holding a schema with `schemaBody` in it, written into a variant of its own.
 *
 * `file` is `index.ts` for anything with `<T>x` in it: oxc reads the language off
 * the filename, and in a `.js` file the angle bracket opens JSX.
 */
function entryOf(schemaBody: string, preamble = '', file = 'index.js'): string {
  const root = variant(
    `schema-${Math.random().toString(36).slice(2, 8)}`,
    undefined,
    [preamble, `export default { name: 'x', commands: './commands', ${schemaBody} };`, ''].join(
      '\n'
    ),
    file
  );
  return join(root, 'src', file);
}

/** `expression` under each wrapper `unwrapShallow()` looks through that changes nothing at run time. */
const WRAPPERS: [string, (expression: string) => string][] = [
  ['<T>', (expression) => `<Type>${expression}`],
  ['as', (expression) => `${expression} as Type`],
  ['satisfies', (expression) => `${expression} satisfies Type`],
];

/**
 * Runs the CLI with both streams captured.
 *
 * `main()` handles errors rather than rejecting -- it renders the message and
 * sets `process.exitCode` -- so a refusal is read off stderr here rather than
 * awaited as a rejection. `console.error` is captured beside
 * `process.stderr.write` because vitest replaces `globalThis.console`, which
 * is the trap `build-command.test.ts` already records.
 */
async function sigil(...argv: string[]): Promise<{ code: unknown; err: string }> {
  const chunks: string[] = [];
  const spies: { mockRestore: () => void }[] = (['stdout', 'stderr'] as const).map((stream) =>
    vi.spyOn(process[stream], 'write').mockImplementation(((chunk: string | Uint8Array) => {
      chunks.push(chunk.toString());
      return true;
    }) as never)
  );
  for (const level of ['error', 'warn'] as const) {
    spies.push(
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        chunks.push(args.map(String).join(' '));
      })
    );
  }

  const before = process.exitCode;
  try {
    await run(argv);
    return { code: process.exitCode, err: chunks.join('') };
  } finally {
    process.exitCode = before;
    for (const spy of spies) {
      spy.mockRestore();
    }
  }
}

/** Builds an app root and hands back the executable. */
async function build(root: string): Promise<string> {
  const out = tempDir('sigil-upd-');
  const { code, err } = await sigil('build', root, '--out', out);
  expect(code, err).toBeFalsy();
  return join(out, 'fixture-updates.mjs');
}

/** Runs a built app against a port nothing is listening on. */
function runApp(bin: string): string {
  const result = spawnSync(process.execPath, [bin], {
    encoding: 'utf-8',
    env: {
      ...process.env,
      UPDATE_CACHE_DIR: tempDir('sigil-upd-cache-'),
      UPDATE_REGISTRY: 'https://127.0.0.1:1',
    },
  });
  return `${result.stdout}${result.stderr}`;
}

/**
 * What a packaged binary is run with (SIG-1091): the environment of this process, with every
 * place the binary could keep a cache pointed at a directory of its own.
 *
 * `XDG_CACHE_HOME` is what `cache()` reads first on every platform, which is where the
 * automatic check keeps its file, and `UPDATE_CACHE_DIR` is what the fixture app hands to its
 * own `check()`. A child process is out of the suite's reach -- its `fetch` guard cannot see
 * inside one -- so what keeps a binary off the real cache is the environment it is given, and
 * what keeps it off the network is a checker that names an unroutable address. Neither is
 * the binary's to decide, which is the point of deciding both here.
 *
 * @param extra - Variables the case adds, which win.
 * @returns The environment, and the directory the caches are in.
 */
function packagedEnv(extra: Record<string, string> = {}): {
  cache: string;
  env: NodeJS.ProcessEnv;
} {
  const cache = tempDir('sigil-upd-cache-');
  return {
    cache,
    env: { ...process.env, UPDATE_CACHE_DIR: cache, XDG_CACHE_HOME: cache, ...extra },
  };
}

/**
 * Whether a `sigil.json` names a server a test must not ask: a checker that is not `none` and
 * whose address (`url`, or `registry` for npm) is not `https://127.0.0.1:1`.
 *
 * `github` can never pass, because `sigil.json` has no `apiURL` -- a GitHub checker that
 * is run is one that reaches api.github.com, which is how `wrapped-declared` and
 * `confirmed-declared` came to.
 */
function asksARealServer(config: unknown): boolean {
  const declared = (config as { updateCheck?: Record<string, unknown> } | undefined)?.updateCheck;
  if (!declared || declared.type === 'none') {
    return false;
  }
  // only the field that is the address, and only the port nothing listens on
  const address = declared.type === 'npm' ? declared.registry : declared.url;
  return typeof address !== 'string' || !/^https:\/\/127\.0\.0\.1:1(?:\/|$)/.test(address);
}

/**
 * Packages an app variant into a directory of its own with `sigil package`, and runs the
 * binary unless the case is about what packaging said and not about what the binary does.
 *
 * The one place this file packages and runs a binary (SIG-1091), where each `describe` used
 * to carry a `packaged()` of its own; `should run a packaged binary in one place only` holds
 * it to that. `run: false` is for a case that reads only what `sigil package` wrote to
 * stderr: running its binary proves nothing the case asserts, and costs one more just-exited
 * executable on Windows (SIG-1086).
 *
 * The binary is run in `packagedEnv()`'s environment, and not at all against a `sigil.json`
 * that names a real server: a child process is outside the suite's fetch guard, so this is
 * the only place that can refuse.
 */
async function packageApp(
  name: string,
  config: unknown,
  entry: string | undefined,
  { env, run = true }: { env?: Record<string, string>; run?: boolean } = {}
) {
  if (run && asksARealServer(config)) {
    throw new Error(`${name}: its sigil.json names a real server, so its binary must not be run`);
  }
  const root = variant(name, config, entry);
  const out = tempDir('sigil-upd-pkg-');
  const { code, err } = await sigil('package', root, '--runtime', 'bun', '--out', out);
  const ran =
    code || !run
      ? undefined
      : spawnSync(join(out, binaryName('fixture-updates', hostTarget())), [], {
          encoding: 'utf-8',
          env: packagedEnv(env).env,
        });
  return { code, err, ran };
}

// SIG-1091: a child process is outside the suite's fetch guard, so the only thing that keeps a
// packaged binary off the real update cache is the environment it is run with, and the only
// thing that keeps it off the network is the address its checker names. Two cases packaged an
// app whose `sigil.json` declared a real GitHub checker, ran it with neither, and never read
// what it printed: confirmed by hand, the run made its request to api.github.com (a 404, for
// `acme/mycli`) from a test that asserts nothing about the answer. The cache stayed empty
// because a hand-called `check()` with no `cacheDir` has no file, and the automatic check is
// skipped without a terminal -- which is luck rather than a guarantee, so the environment is
// given anyway.
describe('how a packaged binary is run', () => {
  it('should point every cache a packaged run could use at a directory of its own', () => {
    const { cache, env } = packagedEnv();
    const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    // `cache()` is what the automatic check asks, so it is asked here the way the binary would
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import { cache } from '@ttylabs/sigil/paths'; process.stdout.write(cache('probe') ?? '')",
      ],
      { cwd: pkg, encoding: 'utf-8', env }
    );
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(join(cache, 'probe'));
    expect(env.UPDATE_CACHE_DIR).toBe(cache);
  });

  it.skipIf(!hasBun)(
    'should hand the binary the environment packagedEnv() made',
    async () => {
      // the binary says where it was told to keep a cache: the case that fails when
      // `packageApp()` stops passing the environment, which nothing else here reads
      const { code, err, ran } = await packageApp(
        'env-probe',
        undefined,
        [
          'export default {',
          "  name: 'fixture-env',",
          "  version: '1.0.0',",
          '  run() { process.stdout.write(`${process.env.XDG_CACHE_HOME}|${process.env.UPDATE_CACHE_DIR}`); },',
          '};',
          '',
        ].join('\n')
      );
      expect(code, err).toBeFalsy();
      const [xdg, dir] = (ran?.stdout ?? '').split('|');
      expect(xdg).toBeTruthy();
      expect(xdg).toBe(dir);
      // not the ambient one, and the one `tempDir()` made
      expect(xdg).not.toBe(process.env.XDG_CACHE_HOME);
      expect(basename(xdg ?? '')).toMatch(/^sigil-upd-cache-/);
    },
    180000
  );

  it('should refuse to run a binary against a sigil.json that names a real server', () => {
    const github = { updateCheck: { repo: 'acme/mycli', type: 'github' } };
    const loopback = { path: ['version'], type: 'custom', url: 'https://127.0.0.1:1/v.json' };
    expect(asksARealServer(github)).toBe(true);
    expect(asksARealServer({ updateCheck: { package: 'x', type: 'npm' } })).toBe(true);
    expect(
      asksARealServer({ updateCheck: { ...loopback, url: 'https://localhost:1/v.json' } })
    ).toBe(true);
    expect(
      asksARealServer({ updateCheck: { ...loopback, url: 'https://127.0.0.1:443/v.json' } })
    ).toBe(true);
    expect(
      asksARealServer({ updateCheck: { ...github.updateCheck, note: 'https://127.0.0.1:1' } })
    ).toBe(true);
    expect(asksARealServer({ updateCheck: loopback })).toBe(false);
    expect(asksARealServer({ updateCheck: { type: 'npm', registry: 'https://127.0.0.1:1' } })).toBe(
      false
    );
    expect(asksARealServer({ updateCheck: { type: 'none' } })).toBe(false);
    expect(asksARealServer(undefined)).toBe(false);
  });

  it('should run a packaged binary in one place only, which is where the environment is given', () => {
    // every other `spawnSync()` here runs node, and the one that does not is `packageApp()`'s
    const source = readFileSync(fileURLToPath(import.meta.url), 'utf-8');
    const raw = source.match(/spawnSync\((?!\s*(?:process\.execPath|\)))/g) ?? [];
    expect(raw, 'run a packaged binary through packageApp()').toHaveLength(1);
  });
});

describe('a built app that checks for updates', () => {
  it('should reach its worker rather than a path that is not there', async () => {
    const out = runApp(await build(app));

    // the defect, named: the parent could not find the worker to pipe
    expect(out).not.toContain('ENOENT');
    expect(out).not.toContain('worker.ts');

    // and the worker ran, which is the only thing that can produce this
    expect(out).toContain('ECONNREFUSED');
  }, 60000);

  it('should honour a declaration that it checks nothing', async () => {
    const out = runApp(await build(variant('none', { updateCheck: { type: 'none' } })));

    // `check()` returned without looking at anything, which is the whole of
    // what `"none"` buys -- and the pair with the test above is what proves
    // the declaration reached the runtime rather than being read and dropped
    expect(out).toContain('OK ');
    expect(out).not.toContain('ECONNREFUSED');
    expect(out).not.toContain('FAILED');
  }, 60000);

  it('should bake a declared checker into the bundle', async () => {
    // a second port nothing is listening on rather than a real host: the
    // declaration is proved by *which* address the check reached for, and the
    // first version of this named a GitHub repository and went to the
    // network to find out it did not exist
    const bin = await build(
      variant('custom', {
        updateCheck: { path: ['version'], type: 'custom', url: 'https://127.0.0.1:2/v.json' },
      })
    );
    const out = runApp(bin);

    // port 2, which only the declaration names -- the app itself passes a
    // `registryURL` of port 1, so this is also the declaration beating the
    // default rather than merely being present
    expect(out).toContain('127.0.0.1:2');
    expect(out).not.toContain('127.0.0.1:1');
  }, 60000);
});

describe('what the build bakes in', () => {
  it('should say nothing where the app declared nothing', () => {
    // absent rather than `null`: an app that said nothing falls through to
    // `check()`'s own default, and `null` is the app saying it checks nothing
    const baked = bakedUpdateCheck({ compiled: false, config: {}, packageName: 'mycli' });
    expect(baked).toEqual({ compiled: false, packageName: 'mycli' });
    expect('checker' in baked).toBe(false);
  });

  it('should say which kind of host it is building', () => {
    for (const compiled of [false, true]) {
      expect(bakedUpdateCheck({ compiled, config: {}, packageName: 'a' }).compiled).toBe(compiled);
    }
  });

  it('should turn "none" into a null checker', () => {
    const baked = bakedUpdateCheck({
      compiled: true,
      config: { updateCheck: { type: 'none' } },
      packageName: 'mycli',
    });
    expect(baked.checker).toBe(null);
  });

  it('should build an npm checker off the app name', () => {
    const baked = bakedUpdateCheck({
      compiled: true,
      config: { updateCheck: { type: 'npm' } },
      packageName: '@acme/mycli',
    });
    expect(baked.checker?.url).toBe(
      'https://registry.npmjs.org/-/package/%40acme%2Fmycli/dist-tags'
    );
    expect(baked.checker?.path).toEqual(['latest']);
  });

  it('should let the declaration name a package, a tag and a registry', () => {
    const baked = bakedUpdateCheck({
      compiled: true,
      config: {
        updateCheck: {
          distTag: 'next',
          package: 'other',
          registry: 'https://npm.example.com',
          type: 'npm',
        },
      },
      packageName: 'mycli',
    });
    expect(baked.checker?.url).toBe('https://npm.example.com/-/package/other/dist-tags');
    expect(baked.checker?.path).toEqual(['next']);
  });

  it('should refuse an npm check with no package to ask about', () => {
    expect(() =>
      bakedUpdateCheck({ compiled: true, config: { updateCheck: { type: 'npm' } } })
    ).toThrow(/needs a package name/);
  });

  it('should build a github checker', () => {
    const baked = bakedUpdateCheck({
      compiled: true,
      config: { updateCheck: { repo: 'acme/mycli', type: 'github' } },
      packageName: 'mycli',
    });
    expect(baked.checker?.url).toBe('https://api.github.com/repos/acme/mycli/releases/latest');
    expect(baked.checker?.prefix).toBe('v');
  });

  it.each(['o/n\nx', 'o /n', 'o/n x', 'o/..'])(
    'should refuse a github repo that is not a name GitHub allows: %j',
    (repo) => {
      // SIG-541, from the `build` and `package` side: the same function `check` asks
      expect(() =>
        bakedUpdateCheck({
          compiled: true,
          config: { updateCheck: { repo, type: 'github' } },
          packageName: 'mycli',
        })
      ).toThrow(/must be "owner\/name"/);
    }
  );

  it.each(['not a url', 'ftp://npm.example.com', 'http://npm.example.com', 'https://h/a\nb'])(
    'should refuse an npm registry that is not an absolute https URL: %j',
    (registry) => {
      // SIG-544: `registry` is the one root `sigil.json` can set, and it was
      // joined to the request path as written
      expect(() =>
        bakedUpdateCheck({
          compiled: true,
          config: { updateCheck: { package: 'other', registry, type: 'npm' } },
          packageName: 'mycli',
        })
      ).toThrow(/"updateCheck.registry" must be an absolute https:\/\/ URL/);
    }
  );

  it('should name the key the author wrote, and not the option a builder calls it (SIG-547)', () => {
    // `registry` is `npmChecker()`'s `registryURL`, `package` is its
    // `packageName`: a refusal that said so told an author about a word they
    // never typed. One row per key that is renamed on the way in, and `repo`,
    // `url` and `path` beside them because each is refused by the same path
    const refused = (updateCheck: object, packageName = 'mycli'): string => {
      try {
        bakedUpdateCheck({ compiled: true, config: { updateCheck } as never, packageName });
      } catch (error) {
        return (error as Error).message;
      }
      return '';
    };

    const cases: [key: string, builderWord: string, updateCheck: object][] = [
      ['updateCheck.registry', 'registryURL', { registry: 'http://r.example', type: 'npm' }],
      ['updateCheck.package', 'package name', { package: 42, type: 'npm' }],
      ['updateCheck.distTag', 'dist tag', { distTag: 42, package: 'p', type: 'npm' }],
      ['updateCheck.repo', 'repo', { repo: 'notarepo', type: 'github' }],
      ['updateCheck.url', 'url', { path: ['v'], type: 'custom', url: 'ftp://h' }],
      ['updateCheck.path', 'path', { path: [1], type: 'custom', url: 'https://h/x' }],
      [
        'updateCheck.prefix',
        'prefix',
        { path: ['v'], prefix: '', type: 'custom', url: 'https://h/x' },
      ],
    ];

    for (const [key, word, updateCheck] of cases) {
      const message = refused(updateCheck);
      expect(message, key).toMatch(new RegExp(`^Update check "${key}" `));
      expect(message, key).not.toContain(`Update check ${word}`);
    }
    // the sentence the builder wrote survives, so what was wrong is still said
    expect(refused({ registry: 'http://r.example', type: 'npm' })).toBe(
      'Update check "updateCheck.registry" must be an absolute https:// URL with no ' +
        'credentials, query or fragment, got "http://r.example"'
    );
    expect(refused({ repo: 'notarepo', type: 'github' })).toBe(
      'Update check "updateCheck.repo" must be "owner/name", got "notarepo"'
    );
  });

  it('should not re-word anything but the refusal of a declared key', () => {
    // an error from somewhere else keeps its own words, and its own class
    expect(() =>
      bakedUpdateCheck({
        compiled: true,
        config: { updateCheck: { type: 'npm' } },
        packageName: '',
      })
    ).toThrow(/needs a package name/);
  });

  it.each([
    'ftp://h/latest.json',
    'http://h/latest.json',
    'https://h/\nx',
    'https://h/a b',
    'latest.json',
    'https://',
    'https:///x',
    'https://user:pass@h/latest.json',
    'https://h/latest.json#frag',
  ])('should refuse a custom url that is not an absolute https URL: %j', (url) => {
    // SIG-546: it was copied across as written, so each of these was baked into
    // a worker that fetches `https:` only and swallows the failure
    expect(() =>
      bakedUpdateCheck({
        compiled: true,
        config: { updateCheck: { path: ['version'], type: 'custom', url } },
        packageName: 'mycli',
      })
    ).toThrow(/^Update check "updateCheck.url" must be an absolute https:\/\/ URL/);
  });

  it('should keep the query of a custom url, which an endpoint may need', () => {
    const baked = bakedUpdateCheck({
      compiled: true,
      config: {
        updateCheck: {
          path: ['version'],
          type: 'custom',
          url: 'https://h/api/latest?channel=stable',
        },
      },
      packageName: 'mycli',
    });
    expect(baked.checker?.url).toBe('https://h/api/latest?channel=stable');
  });

  it("should carry a custom check's prefix, which strips what the endpoint puts in front of a version (SIG-555)", () => {
    const baked = bakedUpdateCheck({
      compiled: true,
      config: {
        updateCheck: { path: ['tag'], prefix: 'v', type: 'custom', url: 'https://h/latest.json' },
      },
      packageName: 'mycli',
    });
    expect(baked.checker).toEqual({
      path: ['tag'],
      prefix: 'v',
      type: 'custom',
      url: 'https://h/latest.json',
    });
  });

  it('should refuse a custom prefix that is empty, naming the key', () => {
    const prefix = '';
    expect(() =>
      bakedUpdateCheck({
        compiled: true,
        config: { updateCheck: { path: ['tag'], prefix, type: 'custom', url: 'https://h/x' } },
        packageName: 'mycli',
      })
    ).toThrow(
      'Update check "updateCheck.prefix" must be a non-empty string with no leading whitespace or ' +
        'control character, got ""'
    );
  });

  it('should build a custom checker', () => {
    const baked = bakedUpdateCheck({
      compiled: true,
      config: {
        updateCheck: { path: ['releases', 'stable'], type: 'custom', url: 'https://e.com/v.json' },
      },
      packageName: 'mycli',
    });
    expect(baked.checker).toEqual({
      path: ['releases', 'stable'],
      type: 'custom',
      url: 'https://e.com/v.json',
    });
  });

  it('should hand the bundler a string literal rather than an object', () => {
    // `define` replaces an identifier with a snippet of *source*, so the
    // value is stringified twice -- once into JSON and once into a literal
    // that JSON. Getting that wrong splices an object where an expression
    // goes and the bundle does not parse.
    const define = updateCheckDefine({ compiled: true });
    expect(JSON.parse(JSON.parse(define[UPDATE_CHECK_DEFINE]!))).toEqual({ compiled: true });
  });

  it('should print that literal with quote(), so no separator is left raw', () => {
    // SIG-353: the one helper for a string printed as source. JSON leaves
    // U+2028 raw and V8 counts it as a line break. Built from a code point so
    // that no tool between here and the file turns an escape into the character
    const separator = String.fromCharCode(0x2028);
    const packageName = `pkg${separator}name`;
    const literal = updateCheckDefine({ compiled: true, packageName })[UPDATE_CHECK_DEFINE]!;

    expect(literal.includes(separator)).toBe(false);
    expect(JSON.parse(JSON.parse(literal))).toEqual({ compiled: true, packageName });
  });

  it('should carry the package name even when nothing was declared', () => {
    // the program is `sigil` and the package is `@ttylabs/cli`, and an
    // automatic check has only the first in hand
    for (const config of [{}, { updateCheck: { type: 'none' } }] satisfies SigilConfig[]) {
      expect(
        bakedUpdateCheck({ compiled: false, config, packageName: '@ttylabs/cli' }).packageName
      ).toBe('@ttylabs/cli');
    }
  });

  it('should leave the name out where the manifest has none', () => {
    expect('packageName' in bakedUpdateCheck({ compiled: false, config: {} })).toBe(false);
  });
});

// a compiled app has no runtime to spawn and no npm default -- npm is the
// right answer for something somebody installed and a guess for a binary
// somebody downloaded. So one that imports the check and declares nothing
// ships a feature that silently does nothing, which is a build reporting
// success over something that cannot work
describe('what sigil package refuses', () => {
  it('should refuse a binary whose check has nothing to look at', () => {
    expect(() => assertUpdateCheckDeclared({}, true)).toThrow(/@ttylabs\/sigil\/updates/);
    expect(() => assertUpdateCheckDeclared({}, true)).toThrow(/sigil\.json/);
  });

  it('should say how to say it checks nothing', () => {
    // the error has to name the way out, because an app that passes a
    // `checker` to `check()` in its own source is doing nothing wrong and
    // this cannot see that it did
    expect(() => assertUpdateCheckDeclared({}, true)).toThrow(/"none"/);
  });

  it('should allow an app that declared one', () => {
    for (const updateCheck of [
      { type: 'none' },
      { type: 'npm' },
      { repo: 'a/b', type: 'github' },
    ] satisfies SigilConfig['updateCheck'][]) {
      expect(() => assertUpdateCheckDeclared({ updateCheck }, true)).not.toThrow();
    }
  });

  it('should say nothing about an app that does not check at all', () => {
    expect(() => assertUpdateCheckDeclared({}, false)).not.toThrow();
  });
});

describe('what sigil.json will take', () => {
  function read(config: unknown): SigilConfig {
    const root = variant(`cfg-${Math.random().toString(36).slice(2, 8)}`, config);
    return readSigilConfig(root);
  }

  it('should require a kind', () => {
    expect(() => read({ updateCheck: { repo: 'a/b' } })).toThrow(/"updateCheck.type" is required/);
  });

  it('should refuse a kind it does not know', () => {
    expect(() => read({ updateCheck: { type: 'carrier-pigeon' } })).toThrow(/updateCheck.type/);
  });

  it('should refuse a field that belongs to another kind', () => {
    // almost always somebody who changed the kind and left the old field
    // behind, and taking it silently bakes a check that looks at something
    // the author stopped meaning
    expect(() => read({ updateCheck: { repo: 'a/b', type: 'npm' } })).toThrow(
      /"updateCheck.repo" does not belong to a "npm" check/
    );
    expect(() => read({ updateCheck: { distTag: 'next', repo: 'a/b', type: 'github' } })).toThrow(
      /"updateCheck.distTag" does not belong to a "github" check/
    );
  });

  it('should refuse a github check with no repo and a custom one with no url', () => {
    expect(() => read({ updateCheck: { type: 'github' } })).toThrow(/needs "updateCheck.repo"/);
    expect(() => read({ updateCheck: { path: ['v'], type: 'custom' } })).toThrow(
      /needs "updateCheck.url" and "updateCheck.path"/
    );
    expect(() => read({ updateCheck: { type: 'custom', url: 'https://e.com' } })).toThrow(
      /needs "updateCheck.url" and "updateCheck.path"/
    );
  });

  it('should take an empty github prefix, which is a real answer', () => {
    // `""` is how a repository whose tags are already versions says so, so
    // this is the one name in the file that is not refused for being empty
    const config = read({ updateCheck: { prefix: '', repo: 'a/b', type: 'github' } });
    expect(config.updateCheck?.prefix).toBe('');
  });

  it('should take a prefix on a custom check, and still refuse one on an npm check', () => {
    expect(
      read({ updateCheck: { path: ['a'], prefix: 'v', type: 'custom', url: 'https://e.com' } })
        .updateCheck?.prefix
    ).toBe('v');
    expect(() => read({ updateCheck: { package: 'x', prefix: 'v', type: 'npm' } })).toThrow(
      /"updateCheck.prefix" does not belong to a "npm" check/
    );
  });

  it('should not carry headers into the build, which would put a credential in a committed file', () => {
    // an unknown key beside the section is ignored, as `config.test.ts` pins for
    // `build`, so this is a file that was read and a key that went nowhere
    const config = read({
      updateCheck: {
        headers: { authorization: 'hunter2' },
        path: ['a'],
        type: 'custom',
        url: 'https://e.com',
      },
    });
    expect(config.updateCheck).not.toHaveProperty('headers');
    const baked = bakedUpdateCheck({ compiled: true, config, packageName: 'mycli' });
    expect(JSON.stringify(baked)).not.toContain('hunter2');
    expect(baked.checker).not.toHaveProperty('headers');
  });

  it('should take each kind written correctly', () => {
    expect(read({ updateCheck: { type: 'none' } }).updateCheck?.type).toBe('none');
    expect(
      read({ updateCheck: { distTag: 'next', package: 'x', type: 'npm' } }).updateCheck?.distTag
    ).toBe('next');
    expect(
      read({ updateCheck: { path: ['a', 'b'], type: 'custom', url: 'https://e.com' } }).updateCheck
        ?.path
    ).toEqual(['a', 'b']);
  });
});

// the join between the two halves above: `sigil package` refuses an app that
// imports the update check, and `bundleApp()` is what answers whether it
// does. Asked of the **specifier** rather than of a resolved path, because
// the path is a different string in a monorepo, in an install and under a
// link, while the specifier is what an app writes
describe('whether the bundle reached the update check', () => {
  it('should see an app that imports it', async () => {
    const out = mkdtempSync(join(tmpdir(), 'sigil-upd-uses-'));
    try {
      const result = await bundleApp({
        app: discoverApp(app),
        binName: 'fixture-updates',
        out,
        tree: { commands: [], diagnostics: [] },
      });
      expect(result.usesUpdateCheck).toBe(true);
    } finally {
      rmSync(out, { force: true, recursive: true });
    }
  }, 60000);

  it('should not see one in an app that does not', async () => {
    // the negative matters more than the positive: a detector that always
    // answers yes refuses every packaged app, and this file already records
    // what an error that fires on correct code costs
    const buildable = join(fixtures, 'buildable');
    const out = mkdtempSync(join(tmpdir(), 'sigil-upd-unused-'));
    try {
      const result = await bundleApp({
        app: discoverApp(buildable),
        binName: 'buildable',
        out,
        tree: resolveCommandTree(join(buildable, 'src', 'commands')),
      });
      expect(result.usesUpdateCheck).toBe(false);
    } finally {
      rmSync(out, { force: true, recursive: true });
    }
  }, 60000);
});

// SIG-609: the bundler's watch sees `@ttylabs/sigil/updates` and not what was imported
// from it, so an app that writes `updateCheck: githubChecker(...)` and one that also calls
// `check()` by hand were the same to the build -- and only the second has a call that reads
// `sigil.json` rather than the schema
describe('whether the bundle reached check() itself', () => {
  const SPEC = '@ttylabs/sigil/updates';

  /** `source` as an app's entry, bundled, with `extra` written beside it. */
  async function reached(
    source: string,
    extra: Record<string, string> = {}
  ): Promise<{ check: boolean; specifier: boolean }> {
    const root = variant(`reach-${Math.random().toString(36).slice(2, 8)}`, undefined, source);
    for (const [name, body] of Object.entries(extra)) {
      writeFileSync(join(root, 'src', name), body);
    }
    const out = mkdtempSync(join(tmpdir(), 'sigil-upd-reach-'));
    try {
      const result = await bundleApp({
        app: discoverApp(root),
        binName: 'reach',
        out,
        tree: { commands: [], diagnostics: [] },
      });
      return { check: result.importsCheck, specifier: result.usesUpdateCheck };
    } finally {
      rmSync(out, { force: true, recursive: true });
    }
  }

  it('should see an app that imports check', async () => {
    const source = `import { check } from '${SPEC}';\nexport default { name: 'reach', run: check };\n`;
    expect(await reached(source)).toEqual({ check: true, specifier: true });
  });

  it('should see check imported under an alias', async () => {
    expect(
      (await reached(`import { check as ping } from '${SPEC}';\nvoid ping;\nexport default {};\n`))
        .check
    ).toBe(true);
  });

  it('should not see an app that imports only a builder, which is the documented path', async () => {
    // the negative matters more: a detector that always answers yes warns every
    // app that names its checker, which is the warning on the documented path
    // this ticket exists to avoid
    const result = await reached(
      [
        `import { githubChecker } from '${SPEC}';`,
        "export default { name: 'reach', updateCheck: githubChecker({ repo: 'a/b' }) };",
        '',
      ].join('\n')
    );
    expect(result).toEqual({ check: false, specifier: true });
  });

  // `type` modifiers are TypeScript, so these are read off `.ts` modules directly: nothing
  // type-only reaches a bundle, and what is asked is what `importsCheckFunction()` says
  it.each([
    ['an import', `import { githubChecker, type check } from '${SPEC}';\nvoid githubChecker;\n`],
    ['an import statement', `import type { check } from '${SPEC}';\n`],
    ['a re-export', `export type { check } from '${SPEC}';\n`],
    ['a star re-export', `export type * from '${SPEC}';\n`],
  ])('should not see a type-only %s of check', (_what, source) => {
    const root = variant(`reach-type-${Math.random().toString(36).slice(2, 8)}`, undefined);
    const file = join(root, 'src', 'types.ts');
    writeFileSync(file, source);
    expect(importsCheckFunction(file)).toBe(false);
  });

  it.each([
    ['a namespace import', `import * as updates from '${SPEC}';\nvoid updates;`, true],
    ['a re-export of check', `export { check } from '${SPEC}';`, true],
    ['a re-export of everything', `export * from '${SPEC}';`, true],
    ['a re-export of the namespace', `export * as updates from '${SPEC}';`, true],
    ['a re-export of a builder', `export { githubChecker } from '${SPEC}';`, false],
  ])('should read %s through a barrel the app imports', async (_what, barrel, expected) => {
    const result = await reached("import './barrel.js';\nexport default { name: 'reach' };\n", {
      'barrel.js': `${barrel}\n`,
    });
    expect(result.specifier).toBe(true);
    expect(result.check).toBe(expected);
  });

  // the realistic layout: the schema's module imports a builder and a command imports check
  it('should see check imported by a second module when the first imports only a builder', async () => {
    const result = await reached(
      [
        `import { githubChecker } from '${SPEC}';`,
        "import './update.js';",
        "export default { name: 'reach', updateCheck: githubChecker({ repo: 'a/b' }) };",
        '',
      ].join('\n'),
      { 'update.js': `import { check } from '${SPEC}';\nexport const update = () => check;\n` }
    );
    expect(result).toEqual({ check: true, specifier: true });
  });

  // `check` is as generic a name as there is, and a module binding it again somewhere
  // must not turn the answer off: the detector asks what was imported, not which use
  it('should still see check when the module binds the name again elsewhere', async () => {
    const result = await reached(
      [
        `import { check } from '${SPEC}';`,
        "export default { name: 'reach', run: () => [1].filter((check) => check) && check };",
        '',
      ].join('\n')
    );
    expect(result.check).toBe(true);
  });

  it('should answer false for a module it cannot read', () => {
    expect(importsCheckFunction(join(variants, 'no-such-module.js'))).toBe(false);
  });
});

// the other half of SIG-609: a confirmed `'names'` plus a hand-called `check()` ships an
// update check that does nothing, and the warning says why
describe('a checker named in the schema and a check() called by hand', () => {
  it('should warn that check() reads sigil.json and not the schema', () => {
    const warning = handCalledCheckWarning({}, true, 'names');
    expect(warning).toContain('check()');
    expect(warning).toContain('@ttylabs/sigil/updates');
    expect(warning).toContain('sigil.json');
    expect(warning).toContain('"updateCheck"');
  });

  it.each([
    ['sigil.json declares where to look', { updateCheck: { type: 'none' } }, true, 'names'],
    [
      'sigil.json declares a checker',
      { updateCheck: { repo: 'a/b', type: 'github' } },
      true,
      'names',
    ],
    ['only a builder was imported, which is the documented path', {}, false, 'names'],
    ['the checker is named through a call, which is the other warning', {}, true, 'wrapped'],
    ['the schema asks and says nothing, which is refused instead', {}, true, 'asks'],
    ['the schema does not ask', {}, true, undefined],
  ] as const)('should say nothing when %s', (_what, config, importsCheck, schema) => {
    expect(handCalledCheckWarning(config as SigilConfig, importsCheck, schema)).toBeUndefined();
  });
});

// the half of the ticket that `sigil build` cannot reach: inside a
// single-file executable `process.execPath` is the app's **own binary**, so
// the spawned path would re-run the CLI rather than start a runtime. These
// package a real binary and ask it, because nothing short of that can tell a
// check that ran in process from one that was never attempted
//
// SIG-1086: the directory a binary was packaged into comes from `tempDir()`, so
// it is removed when the file ends, with the retries that helper gives `rm`,
// and not by an `rmSync()` in the test the moment the binary has exited. That
// one had no `maxRetries` at all, and on Windows a freshly run `.exe` is still
// open to whatever scans it for a moment (`EBUSY`, `EPERM`), which is where it
// failed about one run in several. There is no worker to wait for: a compiled
// binary checks in process, so the child `spawnSync()` waited for is the only
// process there is.
describe('a packaged binary', () => {
  it.skipIf(!hasBun)(
    'should be refused when its check has nothing to look at',
    async () => {
      const out = tempDir('sigil-upd-pkg-');
      const { code, err } = await sigil('package', app, '--runtime', 'bun', '--out', out);
      expect(code).toBeTruthy();
      expect(err).toContain('@ttylabs/sigil/updates');
      expect(err).toContain('"none"');

      // and it refused before writing one, which is the half that makes
      // this worth doing after the bundle rather than after the compile
      expect(readdirSync(out)).toEqual([]);
    },
    180000
  );

  it.skipIf(!hasBun)(
    'should check in process rather than re-running itself',
    async () => {
      const { code, err, ran } = await packageApp(
        'pkg',
        { updateCheck: { path: ['version'], type: 'custom', url: 'https://127.0.0.1:1/v.json' } },
        undefined
      );
      expect(code, err).toBeFalsy();

      const text = `${ran?.stdout}${ran?.stderr}`;

      // the check was attempted, here, and reached the declared address
      expect(text).toContain('127.0.0.1:1');

      // and the binary ran once: re-executing itself would print this twice,
      // which is what spawning `process.execPath` inside an executable does
      expect(text.match(/FAILED/g) ?? []).toHaveLength(1);
    },
    180000
  );
});

// `updateCheck: true` on the schema is the app asking for a check without ever
// importing `@ttylabs/sigil/updates`, so the bundler's watch on that specifier
// cannot see it. The schema is read instead -- and it errs towards **not**
// refusing, because a false refusal stops a correct build while a missed one
// costs a notice that never appears
describe('whether the schema asks for an update check', () => {
  /** Read the way `sigil package` reads it. */
  function wants(schemaBody: string, preamble = ''): boolean {
    return schemaWantsUpdateCheck(entryOf(schemaBody, preamble));
  }

  it.each([
    ['true', 'updateCheck: true'],
    ['an options object', "updateCheck: { distTag: 'next' }"],
    ['a message and no checker of its own', 'updateCheck: { message: () => "update" }'],
    ['a computed value', 'updateCheck: process.env.CHECK === "1"'],
    ['a quoted key', '"updateCheck": true'],
    ['a computed key written as a string', "['updateCheck']: true"],
  ])('should see %s', (_what, body) => {
    expect(wants(body)).toBe(true);
  });

  it.each([
    ['nothing', ''],
    ['false', 'updateCheck: false'],
    [
      'a checker of its own',
      "updateCheck: { checker: { type: 'x', path: ['v'], url: 'https://e.com' } }",
    ],
    ['a call building its own checker', "updateCheck: { checker: githubChecker({ repo: 'a/b' }) }"],
    // the shorthand: where to look is all there is to say
    [
      'a checker written out and given bare',
      "updateCheck: { type: 'x', path: ['v'], url: 'https://e.com' }",
    ],
    // a key this cannot read is a key it will not refuse over
    ['a computed key', '[key]: true'],
    ['a method', 'updateCheck() { return true; }'],
  ])('should not refuse over %s', (_what, body) => {
    expect(wants(body)).toBe(false);
  });
});

// `updateCheck: githubChecker({ repo })` is `{ checker: githubChecker({ repo }) }`
// said shorter, and the build has to read it as the same thing: the call is a
// binding of the import rather than a spelling, and `objectLiteral()` looks
// through a call with one object argument, so a reader that asked it first
// would take `{ repo }` for the options and refuse a correct build
describe('whether the schema names its own checker', () => {
  const builders = "import { githubChecker, npmChecker } from '@ttylabs/sigil/updates';";
  const UPDATES_NAMESPACE = "import * as updates from '@ttylabs/sigil/updates';";

  function reads(
    schemaBody: string,
    preamble = builders
  ): ReturnType<typeof readSchemaUpdateCheck> {
    return readSchemaUpdateCheck(entryOf(schemaBody, preamble));
  }

  it.each([
    ['a github checker given bare', "updateCheck: githubChecker({ repo: 'a/b' })"],
    ['an npm checker given bare', "updateCheck: npmChecker({ packageName: 'x' })"],
    ['one inside the options', "updateCheck: { checker: githubChecker({ repo: 'a/b' }) }"],
    ['one in parentheses', "updateCheck: (githubChecker({ repo: 'a/b' }))"],
    ['one written out', "updateCheck: { type: 'x', path: ['v'], url: 'https://e.com' }"],
  ])('should see %s', (_what, body) => {
    expect(reads(body)).toBe('names');
  });

  it('should read the last of an `updateCheck` written twice, not the first (SIG-1473)', () => {
    expect(reads('updateCheck: false, updateCheck: true')).toBe('asks');
    expect(reads('updateCheck: true, updateCheck: false')).toBeUndefined();
  });

  it('should see a builder imported under another name', () => {
    expect(
      reads(
        "updateCheck: gh({ repo: 'a/b' })",
        "import { githubChecker as gh } from '@ttylabs/sigil/updates';"
      )
    ).toBe('names');
    expect(
      reads(
        "updateCheck: updates.githubChecker({ repo: 'a/b' })",
        "import * as updates from '@ttylabs/sigil/updates';"
      )
    ).toBe('names');
  });

  it.each([
    ['true', 'updateCheck: true'],
    ['options with no checker', "updateCheck: { distTag: 'next' }"],
    // not the builder: a local of that name, or one from somewhere else, is
    // not a statement about where to look
    ['a call that is not the builder', "updateCheck: somethingElse({ repo: 'a/b' })"],
  ])('should see %s as asking without saying where', (_what, body) => {
    expect(reads(body)).toBe('asks');
  });

  it('should not take a local of the same name for the builder', () => {
    expect(
      reads(
        "updateCheck: githubChecker({ repo: 'a/b' })",
        'const githubChecker = (options) => options;'
      )
    ).toBe('asks');
  });

  it('should say nothing for a schema that does not ask', () => {
    expect(reads('')).toBe(undefined);
    expect(reads('updateCheck: false')).toBe(undefined);
  });

  // SIG-575: `unwrapShallow()` gained `<T>x` in SIG-569 and only `schema-module.ts`
  // had a test for it. Without the case a wrapped builder call is "asks" rather
  // than "names", and the build refuses an app that did say where to look
  describe.each(WRAPPERS)('under %s', (_wrapper, wrap) => {
    const readsTs = (body: string): ReturnType<typeof readSchemaUpdateCheck> =>
      readSchemaUpdateCheck(entryOf(body, builders, 'index.ts'));

    it.each([
      ['a builder given bare', `updateCheck: ${wrap("githubChecker({ repo: 'a/b' })")}`],
      [
        'a checker written out',
        `updateCheck: ${wrap("{ type: 'x', path: ['v'], url: 'https://e.com' }")}`,
      ],
    ])('should see %s as the bare form is seen', (_what, body) => {
      expect(readsTs(body)).toBe('names');
    });

    it('should still see options with no checker as asking without saying where', () => {
      expect(readsTs(`updateCheck: ${wrap("{ distTag: 'next' }")}`)).toBe('asks');
    });
  });

  // SIG-579: the same wrappers on the *callee*. `bindingName()` takes the
  // parentheses off and nothing else, so `(<T>githubChecker)({ ... })` was a
  // call to something it could not name -- "asks", and a refusal of a binary that
  // had said where to look
  describe.each([...WRAPPERS, ['!', (expression: string) => `${expression}!`]])(
    'a builder under %s',
    (_wrapper, wrap) => {
      const readsTs = (
        body: string,
        preamble = builders
      ): ReturnType<typeof readSchemaUpdateCheck> =>
        readSchemaUpdateCheck(entryOf(body, preamble, 'index.ts'));

      it('should be seen when it is the callee', () => {
        expect(readsTs(`updateCheck: (${wrap('githubChecker')})({ repo: 'a/b' })`)).toBe('names');
      });

      it('should be seen through an alias and through a namespace', () => {
        expect(
          readsTs(
            `updateCheck: (${wrap('gh')})({ repo: 'a/b' })`,
            "import { githubChecker as gh } from '@ttylabs/sigil/updates';"
          )
        ).toBe('names');
        expect(
          readsTs(
            `updateCheck: (${wrap('updates.githubChecker')})({ repo: 'a/b' })`,
            "import * as updates from '@ttylabs/sigil/updates';"
          )
        ).toBe('names');
      });

      it('should not be taken for the builder when it is a local of that name', () => {
        expect(
          readsTs(
            `updateCheck: (${wrap('githubChecker')})({ repo: 'a/b' })`,
            'const githubChecker = (options: object) => options;'
          )
        ).toBe('asks');
      });
    }
  );

  it('should see a callee under several wrappers at once', () => {
    expect(
      readSchemaUpdateCheck(
        entryOf(
          "updateCheck: ((<Type>githubChecker) satisfies Type)!({ repo: 'a/b' })",
          builders,
          'index.ts'
        )
      )
    ).toBe('names');
  });

  // SIG-588: an instantiation expression, `fn<T>`, is type syntax that erases.
  // SIG-589: so is a wrapper on the namespace object of `updates.githubChecker`.
  // SIG-590: `?.` puts a `ChainExpression` around the call, which the reader did
  // not look inside -- and an import is never nullish, so it never short-circuits.
  // Each read as "asks", and a compiled build refused an app that said where to look
  describe.each([
    ['an instantiation', builders, '(githubChecker<Type>)'],
    ['a namespace under as', UPDATES_NAMESPACE, '(updates as any).githubChecker'],
    ['a namespace under !', UPDATES_NAMESPACE, 'updates!.githubChecker'],
    ['a namespace under <T>', UPDATES_NAMESPACE, '(<any>updates).githubChecker'],
    ['a namespace under satisfies', UPDATES_NAMESPACE, '(updates satisfies object).githubChecker'],
    ['an optional call', builders, 'githubChecker?.'],
    ['an optional namespace member', UPDATES_NAMESPACE, 'updates?.githubChecker'],
    ['an optional call under as', builders, '(githubChecker as any)?.'],
  ])('a builder called through %s', (_what, preamble, callee) => {
    const readsTs = (body: string, extra = ''): ReturnType<typeof readSchemaUpdateCheck> =>
      readSchemaUpdateCheck(entryOf(body, `${preamble}\n${extra}`, 'index.ts'));

    it('should be seen as naming its checker', () => {
      expect(readsTs(`updateCheck: ${callee}({ repo: 'a/b' })`)).toBe('names');
    });

    it('should not be taken for the builder when the module binds the name again', () => {
      expect(
        readsTs(
          `updateCheck: ${callee}({ repo: 'a/b' })`,
          'function f(githubChecker: unknown, updates: unknown) {}'
        )
      ).toBe('asks');
    });
  });

  // SIG-590: only a chain whose outermost node is the call is the call. A member
  // read off the result is some other value, whatever it holds
  it('should not read a member of the builder call as the call', () => {
    expect(
      readSchemaUpdateCheck(
        entryOf("updateCheck: githubChecker?.({ repo: 'a/b' })?.self", builders, 'index.ts')
      )
    ).toBe('asks');
  });

  it('should see a callee in parentheses alone, which bindingName() already took off', () => {
    expect(reads("updateCheck: (githubChecker)({ repo: 'a/b' })")).toBe('names');
    expect(reads("updateCheck: ((githubChecker))({ repo: 'a/b' })")).toBe('names');
  });

  // SIG-591: an optional call to something that is not a builder. `wrap` may be
  // nullish, and then the schema has no `updateCheck` at all -- so reading it as
  // the options it wraps costs a declaration the build did not demand, which is
  // the direction this reader errs in. `wrap({ checker })` already read as naming
  // -- as `'wrapped'` since SIG-593, which is the same refusal-free answer with a
  // warning behind it, because the call is the one thing that may not return it
  describe("an optional call to a wrapper of the app's own", () => {
    const wrapper = 'const wrap = <T>(options: T) => options;';
    const readsWrapped = (body: string): ReturnType<typeof readSchemaUpdateCheck> =>
      readSchemaUpdateCheck(entryOf(body, `${builders}\n${wrapper}`, 'index.ts'));

    it.each([
      ['the plain call', 'wrap({ checker: githubChecker({ repo: "a/b" }) })'],
      ['the optional call', 'wrap?.({ checker: githubChecker({ repo: "a/b" }) })'],
      ['the optional call in parentheses', '(wrap?.({ checker: githubChecker({ repo: "a/b" }) }))'],
      [
        'the optional call under as',
        'wrap?.({ checker: githubChecker({ repo: "a/b" }) }) as object',
      ],
      [
        'an optional call inside a call',
        'wrap(wrap?.({ checker: githubChecker({ repo: "a/b" }) }))',
      ],
      ['an optional member call', 'ns?.wrap({ checker: githubChecker({ repo: "a/b" }) })'],
    ])('should read %s as naming its checker through a call', (_what, value) => {
      expect(readsWrapped(`updateCheck: ${value}`)).toBe('wrapped');
    });

    // SIG-593: the call is what makes it unconfirmed, so a literal is not
    it.each([
      ['a builder given bare', 'githubChecker({ repo: "a/b" })'],
      ['the options', '{ checker: githubChecker({ repo: "a/b" }) }'],
      [
        'the options in parentheses, as and satisfies',
        '({ checker: x } as object) satisfies object',
      ],
      ['a checker written out', '{ type: "x", path: ["v"], url: "https://e.com" }'],
      ['a builder called optionally', 'githubChecker?.({ repo: "a/b" })'],
    ])('should still read %s as naming its checker, confirmed', (_what, value) => {
      expect(readsWrapped(`updateCheck: ${value}`)).toBe('names');
    });

    // two schemas in one module: the weaker answer is the module's, in either order
    it.each([
      ['confirmed first', 'githubChecker({ repo: "a/b" })', 'wrap?.({ checker: githubChecker() })'],
      ['confirmed last', 'wrap?.({ checker: githubChecker() })', 'githubChecker({ repo: "a/b" })'],
    ])('should answer wrapped when one of two schemas is unconfirmed, %s', (_what, one, two) => {
      const entry = entryOf(
        `updateCheck: ${one}`,
        `${builders}\n${wrapper}\nexport const other = { name: 'o', commands: './commands', updateCheck: ${two} };`,
        'index.ts'
      );
      expect(readSchemaUpdateCheck(entry)).toBe('wrapped');
    });

    it('should still read one that names nothing as asking, optional or not', () => {
      expect(readsWrapped("updateCheck: wrap({ distTag: 'next' })")).toBe('asks');
      expect(readsWrapped("updateCheck: wrap?.({ distTag: 'next' })")).toBe('asks');
    });

    it('should not read a member of the optional call as the call', () => {
      expect(
        readsWrapped('updateCheck: wrap?.({ checker: githubChecker({ repo: "a/b" }) })?.checker')
      ).toBe('asks');
    });
  });
});

// SIG-591: the one-argument-call look-through in `objectLiteral()` is shared by the
// module lift and the command tree, where a nullish wrapper is not harmless -- the
// build would bake a `desc` for a command that is `undefined` when it runs. So `?.`
// is something a caller asks for, and only the update-check reader does
describe('objectLiteral() and an optional call', () => {
  const expressionOf = (source: string): Expression => {
    const parsed = parseModule('probe.ts', `(${source});`);
    const [statement] = parsed.program.body;
    return (statement as { expression: Expression }).expression;
  };

  it('should read the plain call and leave the optional one unread by default', () => {
    expect(objectLiteral(expressionOf("wrap({ desc: 'a' })"))).toBeDefined();
    expect(objectLiteral(expressionOf("wrap?.({ desc: 'a' })"))).toBeUndefined();
    expect(objectLiteral(expressionOf("a?.b({ desc: 'a' })"))).toBeUndefined();
  });

  it('should read it when the caller opts in, and nothing past the call', () => {
    const optional = { optional: true };
    expect(objectLiteral(expressionOf("wrap?.({ desc: 'a' })"), optional)).toBeDefined();
    expect(objectLiteral(expressionOf("a?.b({ desc: 'a' })"), optional)).toBeDefined();
    expect(objectLiteral(expressionOf("wrap?.({ desc: 'a' })?.desc"), optional)).toBeUndefined();
    expect(objectLiteral(expressionOf('wrap?.(...args)'), optional)).toBeUndefined();
  });
});

// SIG-564: `check()` refuses a hand-written checker that could never work, and a
// schema's `updateCheck` reaches it through `beginUpdateCheck()`, which swallows the
// refusal -- so the notice went silent and nothing told the author. The toolchain
// asks the same function of the source, and it is an error, because the app would
// never show an update notice
describe('a schema checker the update check would refuse', () => {
  const written = (url: string, path = "['version']", extra = ''): string =>
    `{ type: 'custom', url: ${url}, path: ${path}${extra} }`;

  function refused(schemaBody: string, preamble = ''): string[] {
    return checkSchemaUpdateCheck(entryOf(schemaBody, preamble)).map((d) => d.message);
  }

  it.each([
    ['a URL that is not https', `updateCheck: { checker: ${written("'http://e.com/v'")} }`, /url/],
    ['the same given bare', `updateCheck: ${written("'ftp://e.com/v'")}`, /url/],
    [
      'a URL with credentials, which is never quoted',
      `updateCheck: { checker: ${written("'https://user:hunter2@e.com/v'")} }`,
      /^(?!.*hunter2)/s,
    ],
    ['an empty path', `updateCheck: { checker: ${written("'https://e.com/v'", '[]')} }`, /path/],
    [
      'a path that is not a list',
      `updateCheck: { checker: ${written("'https://e.com/v'", "'version'")} }`,
      /path/,
    ],
    [
      'a header holding a newline',
      'updateCheck: { checker: ' +
        written("'https://e.com/v'", "['v']", ", headers: { Accept: 'a\\nb' }") +
        ' }',
      /header "Accept"/,
    ],
    [
      'a header name that is not a token',
      'updateCheck: { checker: ' +
        written("'https://e.com/v'", "['v']", ", headers: { 'Bad Name': 'x' }") +
        ' }',
      /header name/,
    ],
    [
      'a header whose value is written as an object',
      'updateCheck: { checker: ' +
        written("'https://e.com/v'", "['v']", ', headers: { Accept: {} }') +
        ' }',
      /header "Accept"/,
    ],
    [
      'a header whose value is written as a function',
      'updateCheck: { checker: ' +
        written("'https://e.com/v'", "['v']", ', headers: { Accept: () => 1 }') +
        ' }',
      /header "Accept"/,
    ],
    [
      'a header whose value is written as a bigint',
      'updateCheck: { checker: ' +
        written("'https://e.com/v'", "['v']", ', headers: { Accept: 1n }') +
        ' }',
      /header "Accept"/,
    ],
    [
      'a url that a spread before it does not replace',
      `updateCheck: { checker: { ...base, ...${written("'http://e.com/v'")} } }`,
      /url/,
    ],
    [
      'a url whose key is a computed string',
      `updateCheck: { checker: { ['url']: 'http://e.com/v', type: 'custom', path: ['v'] } }`,
      /url/,
    ],
    [
      'the last of two urls',
      `updateCheck: { checker: { url: 'https://e.com/v', url: 'http://e.com/v', path: ['v'] } }`,
      /url/,
    ],
    [
      'a checker in parentheses',
      `updateCheck: { checker: (${written("'http://e.com/v'")}) }`,
      /url/,
    ],
    [
      'headers written as a list of pairs',
      'updateCheck: { checker: ' +
        written("'https://e.com/v'", "['v']", ", headers: [['a', 'b']]") +
        ' }',
      /headers must be an object/,
    ],
    // a name is read as the type it needs, so these are still checkers written bare
    [
      'a bare literal whose path is a name',
      "updateCheck: { type: 'custom', url: 'http://e.com/v', path: keys }",
      /url/,
    ],
    [
      'a bare literal whose url is a name',
      "updateCheck: { type: 'custom', url: base, path: [] }",
      /path/,
    ],
    [
      'a bare literal beside a valid checker key, which the runtime never reads',
      `updateCheck: { ...${written("'http://e.com/v'")}, checker: ${written("'https://e.com/v'")} }`,
      /url/,
    ],
    [
      'a bare literal after a spread that may carry a checker key',
      `updateCheck: { ...opts, ${written("'http://e.com/v'").slice(2)}`,
      /url/,
    ],
    [
      'a checker with no url at all',
      "updateCheck: { checker: { type: 'custom', path: ['v'] } }",
      /url/,
    ],
  ])('should refuse %s', (_what, body, message) => {
    const found = refused(body);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/never shows an update notice/);
    expect(found[0]).toMatch(message);
  });

  it('should say what the runtime says, from the one definition of the rules', () => {
    const [message] = refused(`updateCheck: { checker: ${written("'http://e.com/v'")} }`);
    let said = '';
    try {
      checkedChecker({ path: ['version'], type: 'custom', url: 'http://e.com/v' });
    } catch (err) {
      said = (err as Error).message;
    }
    expect(said).not.toBe('');
    expect(message).toContain(said);
  });

  it('should point at the checker', () => {
    const [diagnostic] = checkSchemaUpdateCheck(
      entryOf(`updateCheck: { checker: ${written("'http://e.com/v'")} }`)
    );
    expect(diagnostic?.severity).toBe('error');
    expect(diagnostic?.line).toBe(2);
    expect(diagnostic?.column).toBeGreaterThan(1);
  });

  // what the source does not settle is read as valid, for the reason the schema's
  // other readers err towards not refusing: a false refusal stops a correct build
  it.each([
    ['a good literal', `updateCheck: { checker: ${written("'https://e.com/v'")} }`],
    ['a good literal given bare', `updateCheck: ${written("'https://e.com/v?c=stable'")}`],
    ['a URL that is a name', `updateCheck: { checker: ${written('base')} }`],
    ['a URL with a substitution', `updateCheck: { checker: ${written('`${base}/v`')} }`],
    ['a path that is a name', `updateCheck: { checker: ${written("'https://e.com/v'", 'keys')} }`],
    [
      'a header whose value is a template',
      'updateCheck: { checker: ' +
        written("'https://e.com/v'", "['v']", ', headers: { Authorization: `Bearer ${token}` }') +
        ' }',
    ],
    [
      'headers that are a name',
      `updateCheck: { checker: ${written("'https://e.com/v'", "['v']", ', headers')} }`,
    ],
    [
      'a spread that may carry the url',
      `updateCheck: { checker: { ...base, type: 'custom', path: ['v'] } }`,
    ],
    // a list is a header value Node sends
    [
      'a header whose value is a list',
      'updateCheck: { checker: ' +
        written("'https://e.com/v'", "['v']", ", headers: { Accept: ['a', 'b'] }") +
        ' }',
    ],
    [
      'a header that is an accessor',
      'updateCheck: { checker: ' +
        written("'https://e.com/v'", "['v']", ", headers: { get Accept() { return 'x'; } }") +
        ' }',
    ],
    // a spread after the url may have replaced it
    [
      'a url a later spread may replace',
      `updateCheck: { checker: { url: 'http://e.com/v', ...base, type: 'custom', path: ['v'] } }`,
    ],
    // what the runtime reads as options, which check npm and refuse nothing
    [
      'a bare literal whose path is a string',
      "updateCheck: { type: 'custom', url: 'http://e.com/v', path: 'version' }",
    ],
    ['a bare literal with no path', "updateCheck: { type: 'custom', url: 'http://e.com/v' }"],
    ['a bare literal with no type', "updateCheck: { url: 'http://e.com/v', path: ['v'] }"],
    [
      'an updateCheck a later spread may replace',
      `updateCheck: { checker: ${written("'http://e.com/v'")} }, ...overrides`,
    ],
    // `isChecker()` is asked first at run time: not a list, or a name, or a type
    // that is not a string, is not a checker written bare
    [
      'a bare literal whose path is an object',
      "updateCheck: { type: 'custom', url: 'http://e.com/v', path: {} }",
    ],
    [
      'a bare literal whose path is a pattern',
      "updateCheck: { type: 'custom', url: 'http://e.com/v', path: /v/ }",
    ],
    [
      'a bare literal whose type is a number',
      "updateCheck: { type: 1, url: 'http://e.com/v', path: ['v'] }",
    ],
    [
      'a bare literal whose url is a number',
      "updateCheck: { type: 'custom', url: 42, path: ['v'] }",
    ],
    // the bare form wins over a `checker` beside it, and the refusal is of the bare one
    [
      'a valid bare literal beside a refused checker key',
      `updateCheck: { ...${written("'https://e.com/v'")}, checker: ${written("'http://e.com/v'")} }`,
    ],
    ['a checker held in a variable', 'updateCheck: { checker }'],
    ['a function call that builds it', 'updateCheck: { checker: build() }'],
    ['true', 'updateCheck: true'],
    ['options with no checker', "updateCheck: { distTag: 'next' }"],
    ['false', 'updateCheck: false'],
    ['nothing', ''],
    // a builder refuses where it is called, which is the app failing to start
    ['a builder, whatever it is given', "updateCheck: customChecker({ url: 'http://e.com' })"],
  ])('should leave %s alone', (_what, body) => {
    expect(refused(body)).toEqual([]);
  });

  // SIG-575: the readers of a checker look through `<T>`, `as` and `satisfies` at
  // every level, because `updateCheck: <Options>{ checker: <Checker>{ ... } }` is
  // what an app writes to have its literal typed. A reader that stopped seeing
  // through one read the wrapped checker as no checker, and a refusal that went
  // missing is the notice that never appears, which is what SIG-564 is about
  describe.each(WRAPPERS)('written under %s', (_wrapper, wrap) => {
    const refusedTs = (body: string): string[] =>
      checkSchemaUpdateCheck(entryOf(body, '', 'index.ts')).map((d) => d.message);

    it.each([
      ['the options', `updateCheck: ${wrap(`{ checker: ${written("'http://e.com/v'")} }`)}`, /url/],
      [
        'the checker inside them',
        `updateCheck: { checker: ${wrap(written("'http://e.com/v'"))} }`,
        /url/,
      ],
      ['a checker given bare', `updateCheck: ${wrap(written("'ftp://e.com/v'"))}`, /url/],
      ['a path', `updateCheck: { checker: ${written("'https://e.com/v'", wrap('[]'))} }`, /path/],
      [
        'the headers',
        `updateCheck: { checker: ${written(
          "'https://e.com/v'",
          "['v']",
          `, headers: ${wrap("{ Accept: 'a\\nb' }")}`
        )} }`,
        /header "Accept"/,
      ],
      [
        'a header value',
        `updateCheck: { checker: ${written(
          "'https://e.com/v'",
          "['v']",
          `, headers: { Accept: ${wrap('1n')} }`
        )} }`,
        /header "Accept"/,
      ],
      [
        'a path inside a bare literal',
        `updateCheck: { type: 'custom', url: 'https://e.com/v', path: ${wrap('[]')} }`,
        /path/,
      ],
    ])(
      'should refuse a checker with %s wrapped as it refuses the bare one',
      (_what, body, message) => {
        const found = refusedTs(body);
        expect(found).toHaveLength(1);
        expect(found[0]).toMatch(/never shows an update notice/);
        expect(found[0]).toMatch(message);
      }
    );

    it.each([
      // a list is a header value Node sends, and only a wrapped one is read through line by line
      [
        'a header value that is a list',
        `updateCheck: { checker: ${written(
          "'https://e.com/v'",
          "['v']",
          `, headers: { Accept: ${wrap("['a', 'b']")} }`
        )} }`,
      ],
      ['the options', `updateCheck: ${wrap(`{ checker: ${written("'https://e.com/v'")} }`)}`],
      ['the checker', `updateCheck: { checker: ${wrap(written("'https://e.com/v'"))} }`],
      ['a path', `updateCheck: { checker: ${written("'https://e.com/v'", wrap("['v']"))} }`],
    ])('should leave a good checker with %s wrapped alone', (_what, body) => {
      expect(refusedTs(body)).toEqual([]);
    });
  });

  it('should reach `sigil check`, `sigil build` and `sigil package` and fail each', async () => {
    const root = variant(
      'schema-refused',
      undefined,
      [
        'export default {',
        "  name: 'fixture-refused',",
        "  version: '1.0.0',",
        "  updateCheck: { checker: { type: 'custom', url: 'http://e.com/v', path: ['v'] } },",
        '  run() {},',
        '};',
        '',
      ].join('\n')
    );

    const checked = await sigil('check', root);
    expect(checked.code).toBeTruthy();
    expect(checked.err).toContain('never shows an update notice');

    const out = tempDir('sigil-upd-');
    const built = await sigil('build', root, '--out', out);
    expect(built.code).toBeTruthy();
    expect(built.err).toContain('never shows an update notice');
    expect(readdirSync(out)).toEqual([]);

    // before any runtime is chosen or fetched, so this needs neither bun nor a network
    const packaged = await sigil('package', root, '--out', out);
    expect(packaged.code).toBeTruthy();
    expect(packaged.err).toContain('never shows an update notice');
    expect(readdirSync(out)).toEqual([]);
  });
});

describe('what the refusal says', () => {
  it('should name the schema when that is how the app asked', () => {
    expect(() => assertUpdateCheckDeclared({}, 'schema')).toThrow(/sets updateCheck in its schema/);
    expect(() => assertUpdateCheckDeclared({}, 'schema')).toThrow(/"none"/);
  });

  it('should name the import when that is how the app asked', () => {
    expect(() => assertUpdateCheckDeclared({}, 'import')).toThrow(
      /imports @ttylabs\/sigil\/updates/
    );
  });

  it('should be satisfied by a declaration whichever way the app asked', () => {
    for (const use of ['import', 'schema'] as const) {
      expect(() => assertUpdateCheckDeclared({ updateCheck: { type: 'none' } }, use)).not.toThrow();
    }
  });
});

// SIG-593: a schema that names its checker through a call of the app's own is not
// refused for importing the check, because `updateCheck: githubChecker(...)` imports
// the builder and nothing else -- but `wrap?.({ checker })` is `undefined` when `wrap`
// is, and an app that then calls `check()` itself with no checker ships a binary
// whose update check does nothing, with the build saying nothing at all
describe('a checker named through a call the build cannot read', () => {
  it('should warn when the app imports the check and says nothing in sigil.json', () => {
    const warning = wrappedCheckWarning({}, true, 'wrapped');
    expect(warning).toContain('through a call');
    expect(warning).toContain('@ttylabs/sigil/updates');
    expect(warning).toContain('imports check()');
    expect(warning).toContain('"updateCheck"');
  });

  // SIG-676: a wrapper that drops the checker, in an app that imports no check(), is
  // the 'asks' shape at run time. The build cannot tell it from a wrapper that passes
  // the checker through, which is why it is a warning and not the refusal 'asks' gets
  it('should warn about the wrapper when the app imports no check()', () => {
    const warning = wrappedCheckWarning({}, false, 'wrapped');
    expect(warning).toContain('through a call');
    expect(warning).toContain('automatic update check does nothing');
    expect(warning).toContain('"updateCheck"');
    // about the wrapper, which is all there is to say: no check() is imported
    expect(warning).not.toContain('check()');
    expect(warning).not.toContain('@ttylabs/sigil/updates');
  });

  it.each([
    ['sigil.json declares where to look', { updateCheck: { type: 'none' } }, true, 'wrapped'],
    [
      'sigil.json declares a checker',
      { updateCheck: { repo: 'a/b', type: 'github' } },
      true,
      'wrapped',
    ],
    [
      'sigil.json declares where to look and no check() is imported',
      { updateCheck: { type: 'none' } },
      false,
      'wrapped',
    ],
    ['the checker is confirmed', {}, true, 'names'],
    ['the checker is confirmed and no check() is imported', {}, false, 'names'],
    ['the schema asks and says nothing, which is refused instead', {}, true, 'asks'],
    ['the schema does not ask', {}, true, undefined],
    ['the schema does not ask and no check() is imported', {}, false, undefined],
  ] as const)('should say nothing when %s', (_what, config, importsCheck, schema) => {
    expect(wrappedCheckWarning(config as SigilConfig, importsCheck, schema)).toBeUndefined();
  });
});

// SIG-676: what `sigil package` decides, asked without a runtime to package with. The
// bun-gated cases below prove the same through a real build; these are the ones that
// run everywhere, and the ones that fail when the decision reads the specifier where it
// should read check() (SIG-666) or stops asking about a wrapper at all
describe('what sigil package decides about the update check', () => {
  const verdict = (
    config: SigilConfig,
    bundle: { importsCheck: boolean; usesUpdateCheck: boolean },
    schema: Parameters<typeof updateCheckVerdict>[2]
  ) => updateCheckVerdict(config, bundle, schema);

  it('should read check() and not the specifier, for a wrapped schema that imports a builder', () => {
    // SIG-666: the specifier is in the graph for the builder alone. What is said is
    // the wrapper's and not check()'s, which this app does not import
    const { declare, notes } = verdict(
      {},
      { importsCheck: false, usesUpdateCheck: true },
      'wrapped'
    );
    expect(declare).toBe(false);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('through a call');
    expect(notes[0]).not.toContain('check()');
  });

  it('should add check() to what it says once the app imports it', () => {
    const { declare, notes } = verdict(
      {},
      { importsCheck: true, usesUpdateCheck: true },
      'wrapped'
    );
    expect(declare).toBe(false);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('imports check()');
  });

  it('should warn a wrapped schema that imports nothing from the updates subpath', () => {
    const { declare, notes } = verdict(
      {},
      { importsCheck: false, usesUpdateCheck: false },
      'wrapped'
    );
    expect(declare).toBe(false);
    expect(notes).toHaveLength(1);
  });

  it('should say nothing once sigil.json declares the check, whatever the app imports', () => {
    for (const importsCheck of [true, false]) {
      expect(
        verdict(
          { updateCheck: { type: 'none' } },
          { importsCheck, usesUpdateCheck: true },
          'wrapped'
        )
      ).toEqual({ declare: false, notes: [] });
    }
  });

  it('should say the handCalled note for a confirmed checker only when check() is imported', () => {
    expect(verdict({}, { importsCheck: false, usesUpdateCheck: true }, 'names')).toEqual({
      declare: false,
      notes: [],
    });
    const { declare, notes } = verdict({}, { importsCheck: true, usesUpdateCheck: true }, 'names');
    expect(declare).toBe(false);
    expect(notes).toEqual([handCalledCheckWarning({}, true, 'names')]);
  });

  it('should demand a declaration for an import that names nothing, and for a schema that asks', () => {
    expect(verdict({}, { importsCheck: true, usesUpdateCheck: true }, undefined).declare).toBe(
      'import'
    );
    expect(verdict({}, { importsCheck: false, usesUpdateCheck: false }, 'asks').declare).toBe(
      'schema'
    );
    expect(verdict({}, { importsCheck: false, usesUpdateCheck: false }, undefined).declare).toBe(
      false
    );
  });
});

describe('a packaged binary that asks in its schema', () => {
  const source = [
    'export default {',
    "  name: 'fixture-auto',",
    "  version: '1.0.0',",
    '  updateCheck: true,',
    "  run() { process.stdout.write('ran\\n'); },",
    '};',
    '',
  ].join('\n');

  it.skipIf(!hasBun)(
    'should be refused without ever importing the update check',
    async () => {
      const root = variant('auto-refused', undefined, source);
      const out = tempDir('sigil-upd-pkg-');
      const { code, err } = await sigil('package', root, '--runtime', 'bun', '--out', out);
      expect(code).toBeTruthy();
      expect(err).toContain('sets updateCheck in its schema');
      expect(readdirSync(out)).toEqual([]);
    },
    180000
  );

  // the checker is where to look, so an app that gives one in its schema has
  // said it -- and importing the builder to do so is what puts the update check
  // in the graph, which used to be refused as a second thing to declare
  it.skipIf(!hasBun)(
    'should package with a checker given bare in the schema, and no sigil.json',
    async () => {
      const { code, err, ran } = await packageApp(
        'auto-bare',
        undefined,
        [
          "import { githubChecker } from '@ttylabs/sigil/updates';",
          'export default {',
          "  name: 'fixture-bare',",
          "  version: '1.0.0',",
          // an address nothing listens on: the automatic check does not start without a
          // terminal, but a binary that ever did start it must not be asking GitHub (SIG-1091)
          "  updateCheck: githubChecker({ apiURL: 'https://127.0.0.1:1', repo: 'acme/mycli' }),",
          "  run() { process.stdout.write('ran\\n'); },",
          '};',
          '',
        ].join('\n')
      );
      expect(code, err).toBeFalsy();
      // the documented path, which imports the builder and nothing else, gets no
      // warning (SIG-609)
      expect(err.replace(/\s+/g, ' ')).not.toContain('serves the automatic check only');

      expect(ran?.stdout).toBe('ran\n');
      expect(ran?.stderr).toBe('');
    },
    180000
  );

  // SIG-593: the empty check, end to end. `wrap` is nullish at run time, so the
  // schema ends with no `updateCheck` and the hand-called `check()` has no checker:
  // the binary's check does nothing, and the build used to say nothing either
  describe.skipIf(!hasBun)('naming its checker through a call, and calling check() by hand', () => {
    const entry = (): string =>
      [
        "import { check, githubChecker } from '@ttylabs/sigil/updates';",
        'const wrap = process.env.WRAP ? (options) => options : undefined;',
        'export default {',
        "  name: 'fixture-wrapped',",
        "  version: '1.0.0',",
        "  updateCheck: wrap?.({ checker: githubChecker({ apiURL: 'https://127.0.0.1:1', repo: 'acme/mycli' }) }),",
        '  async run() {',
        "    const result = await check({ packageName: 'fixture-wrapped', packageVersion: '1.0.0', wait: true });",
        '    process.stdout.write(`${JSON.stringify(result)}\\n`);',
        '  },',
        '};',
        '',
      ].join('\n');

    const flat = (text: string): string => text.replace(/\s+/g, ' ');

    it('should warn that the check may be empty, and still package', async () => {
      const { code, err, ran } = await packageApp('wrapped-empty', undefined, entry(), {
        env: { WRAP: '' },
      });
      expect(code, err).toBeFalsy();
      // `writeNote()` wraps to `COLUMNS`, which can break a phrase across a line
      expect(flat(err)).toContain('through a call');
      expect(flat(err)).toContain('"updateCheck"');

      // the defect the warning is about: a check that ran and found nothing to look at
      expect(ran?.stdout).toBe('{"current":"1.0.0"}\n');
    }, 180000);

    it('should say nothing once sigil.json says where to look', async () => {
      // SIG-1091: not run. It reads what `sigil package` said and nothing the binary prints,
      // and the declaration it bakes in is a real GitHub checker, which a run would ask
      const { code, err } = await packageApp(
        'wrapped-declared',
        { updateCheck: { repo: 'acme/mycli', type: 'github' } },
        entry(),
        { run: false }
      );
      expect(code, err).toBeFalsy();
      expect(flat(err)).not.toContain('through a call');
    }, 180000);

    // SIG-666 narrowed the warning to an app that imports check(), and SIG-676 put back
    // what that left silent: a wrapped schema that imports only the builder has no
    // check() to be told about, but its wrapper may still drop the checker, and then the
    // automatic check does nothing. The words are the wrapper's, so a reader who never
    // wrote a check() is not told about one
    it('should warn about the wrapper, and not about check(), for a wrapped schema that imports only a builder', async () => {
      const root = variant(
        'wrapped-builder-only',
        undefined,
        [
          "import { githubChecker } from '@ttylabs/sigil/updates';",
          'const wrap = process.env.WRAP ? (options) => options : undefined;',
          'export default {',
          "  name: 'fixture-wrapped-builder',",
          "  version: '1.0.0',",
          "  updateCheck: wrap?.({ checker: githubChecker({ repo: 'acme/mycli' }) }),",
          "  run() { process.stdout.write('ran\\n'); },",
          '};',
          '',
        ].join('\n')
      );
      const out = tempDir('sigil-upd-pkg-');
      const { code, err } = await sigil('package', root, '--runtime', 'bun', '--out', out);
      expect(code, err).toBeFalsy();
      expect(flat(err)).toContain('through a call');
      expect(flat(err)).toContain('automatic update check does nothing');
      expect(flat(err)).not.toContain('imports check()');
    }, 180000);
  });

  // SIG-609: the hole under SIG-593's, with nothing unconfirmed about it. The schema
  // names its checker with the documented builder call and `run()` also calls `check()`
  // with none: the schema's checker serves the automatic check and `check()` reads only
  // its own `checker` or the baked one, so the binary's check found nothing to look at
  // and the build said nothing at all
  describe.skipIf(!hasBun)('naming its checker in the schema, and calling check() by hand', () => {
    const entry = [
      "import { check, githubChecker } from '@ttylabs/sigil/updates';",
      'export default {',
      "  name: 'fixture-confirmed',",
      "  version: '1.0.0',",
      "  updateCheck: githubChecker({ apiURL: 'https://127.0.0.1:1', repo: 'acme/mycli' }),",
      '  async run() {',
      "    const result = await check({ packageName: 'fixture-confirmed', packageVersion: '1.0.0', wait: true });",
      '    process.stdout.write(`${JSON.stringify(result)}\\n`);',
      '  },',
      '};',
      '',
    ].join('\n');

    const flat = (text: string): string => text.replace(/\s+/g, ' ');

    it('should say why the check is empty, and still package', async () => {
      const { code, err, ran } = await packageApp('confirmed-empty', undefined, entry);
      expect(code, err).toBeFalsy();
      expect(flat(err)).toContain('serves the automatic check only');
      expect(flat(err)).toContain('"updateCheck"');

      // the defect the warning is about: a check that ran and found nothing to look at
      expect(ran?.stdout).toBe('{"current":"1.0.0"}\n');
    }, 180000);

    it('should say nothing once sigil.json says where to look', async () => {
      // SIG-1091: not run, for the reason `wrapped-declared` is not
      const { code, err } = await packageApp(
        'confirmed-declared',
        { updateCheck: { repo: 'acme/mycli', type: 'github' } },
        entry,
        { run: false }
      );
      expect(code, err).toBeFalsy();
      expect(flat(err)).not.toContain('serves the automatic check only');
    }, 180000);
  });

  // the other direction, because relaxing a refusal is only safe if the one
  // case it was written for still gets it: switching the check on, importing
  // the builder, and naming no place to look
  it.skipIf(!hasBun)(
    'should still be refused when it imports a builder and never gives it to updateCheck',
    async () => {
      const root = variant(
        'auto-unused-builder',
        undefined,
        [
          "import { githubChecker } from '@ttylabs/sigil/updates';",
          'void githubChecker;',
          'export default {',
          "  name: 'fixture-unused',",
          "  version: '1.0.0',",
          '  updateCheck: true,',
          "  run() { process.stdout.write('ran\\n'); },",
          '};',
          '',
        ].join('\n')
      );
      const out = tempDir('sigil-upd-pkg-');
      const { code, err } = await sigil('package', root, '--runtime', 'bun', '--out', out);
      expect(code).toBeTruthy();
      expect(err).toContain('"none"');
      expect(readdirSync(out)).toEqual([]);
    },
    180000
  );

  it.skipIf(!hasBun)(
    'should package once it says where to look, and run',
    async () => {
      // a declaration that names somewhere to look and nowhere that exists: any one does for
      // what this asserts, and a `github` one would be run against api.github.com (SIG-1091)
      const { code, err, ran } = await packageApp(
        'auto-declared',
        { updateCheck: { path: ['version'], type: 'custom', url: 'https://127.0.0.1:1/v.json' } },
        source
      );
      expect(code, err).toBeFalsy();

      // stderr is not a terminal here, so the check never starts and the
      // command is unaffected -- which is the half of the contract a script
      // depends on
      expect(ran?.stdout).toBe('ran\n');
      expect(ran?.stderr).toBe('');
    },
    180000
  );
});

// The worker had a `close` listener and no `error` one, and a runtime that
// cannot be started is reported as an `error` on the child -- so an app whose
// `process.execPath` was not there crashed with `Unhandled 'error' event ...
// spawn ENOENT` **after** `main()` had resolved and the command had succeeded,
// and a run that did its job exited 1 with a stack. Spawned rather than run
// in process because what is asserted is the exit code and stderr of a real
// process: in a vitest worker the same crash is an unhandled error charged to
// the run rather than to the test that caused it. `-e` resolves
// `@ttylabs/sigil` from the working directory, which is this package.
describe('an update worker that cannot be spawned', () => {
  const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..');

  /** Runs `body` in a node whose `process.execPath` names nothing, at a pretend terminal. */
  function withNoRuntime(body: string): { cache: string; result: ReturnType<typeof spawnSync> } {
    const dir = tempDir('sigil-upd-spawn-');
    // not created: `check()` makes it just before it spawns, so it existing
    // afterwards is what says the spawn was reached rather than skipped
    const cache = join(dir, 'cache');
    const script = [
      `import { main } from '@ttylabs/sigil';`,
      `import { check } from '@ttylabs/sigil/updates';`,
      `Object.defineProperty(process, 'execPath', { value: process.env.NO_RUNTIME });`,
      // `skipReason()` reads this, and a pty would say the same
      `process.stderr.isTTY = true;`,
      body,
    ].join('\n');

    // `CI` and `NO_UPDATE_NOTIFIER` are dropped because either one skips the
    // check, and CI sets the first -- which would make this pass by never
    // spawning anything
    const { CI: _ci, NO_UPDATE_NOTIFIER: _quiet, ...env } = process.env;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: pkg,
      encoding: 'utf-8',
      env: { ...env, CACHE_DIR: cache, NO_RUNTIME: join(dir, 'no-such-runtime') },
      timeout: 30000,
    });
    return { cache, result };
  }

  it('should not fail a command that succeeded', () => {
    const { cache, result } = withNoRuntime(
      [
        `await main({`,
        `  argv: [],`,
        `  schema: {`,
        `    help: false,`,
        `    name: 'spawn-fails',`,
        `    run: () => { process.stdout.write('ran\\n'); },`,
        `    updateCheck: { cacheDir: process.env.CACHE_DIR, registryURL: 'https://127.0.0.1:1' },`,
        `    version: '1.0.0',`,
        `  },`,
        `});`,
      ].join('\n')
    );

    expect(readdirSync(cache)).toEqual([]);
    expect(result.stdout).toBe('ran\n');
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('should reject a check that waited, rather than crash', () => {
    // `wait` is the caller asking for the answer, so a worker that never
    // started is a rejection it can catch -- the same as a worker that timed
    // out -- and not an exception nobody can
    const { result } = withNoRuntime(
      [
        `try {`,
        `  await check({`,
        `    cacheDir: process.env.CACHE_DIR,`,
        `    force: true,`,
        `    packageName: 'spawn-fails',`,
        `    packageVersion: '1.0.0',`,
        `    registryURL: 'https://127.0.0.1:1',`,
        `    wait: true,`,
        `  });`,
        `  process.stdout.write('resolved\\n');`,
        `} catch (err) {`,
        `  process.stdout.write('rejected: ' + err.message + '\\n');`,
        `}`,
      ].join('\n')
    );

    expect(result.stdout).toMatch(/^rejected: spawn .*no-such-runtime ENOENT\n$/);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });
});
