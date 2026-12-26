import { compileCacheIgnored, displayPath, type Diagnostic } from '../src/build/index.ts';
import { checkReport, type Inspection } from '../src/commands/_inspect.ts';
import { run, schema } from '../src/index.js';
import { linkedFixture } from './copy-fixture.ts';
import { readRoutes } from '@ttylabs/sigil/internal/routes';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures');

/** Captures a stream, since `run()` writes through the framework. */
function capture(stream: 'stdout' | 'stderr') {
  const chunks: string[] = [];
  const spy = vi.spyOn(process[stream], 'write').mockImplementation(((
    chunk: string | Uint8Array
  ) => {
    chunks.push(chunk.toString());
    return true;
  }) as typeof process.stdout.write);

  return {
    restore: () => spy.mockRestore(),
    get text() {
      return chunks.join('');
    },
  };
}

/** Runs the CLI with both streams captured, and hands back what they got. */
async function sigil(...argv: string[]) {
  const out = capture('stdout');
  const err = capture('stderr');
  try {
    await run(argv);
  } finally {
    out.restore();
    err.restore();
  }
  return { err: err.text, out: out.text };
}

/**
 * `sigil check`, wired into the CLI.
 *
 * It is not a stub standing in for `build`: it is the whole of what it claims
 * to be, and `build` will run it rather than replace it. The rule the schema
 * carries -- that a command which exists and refuses is worse than one that does
 * not exist yet -- is what these assert it keeps.
 */
const commandsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'commands');

/** The commands the filesystem says exist, which is the source of truth. */
function routeNames(): string[] {
  return (readRoutes(commandsDir)?.routes ?? []).map((route) => route.name).sort();
}

describe('sigil check', () => {
  let exitCode: typeof process.exitCode;

  beforeEach(() => {
    exitCode = process.exitCode;
  });

  afterEach(() => {
    // a leaked exit code would fail the entire test run
    process.exitCode = exitCode;
    vi.restoreAllMocks();
  });

  describe('the wiring', () => {
    it('should be routed beside build, both complete', () => {
      // a command that exists and refuses is worse than one that does not
      // exist yet; both of these are the whole of what they claim, and
      // `build` runs `check`'s pass rather than replacing it. They are files
      // in a directory now rather than keys in a map, so that is what is read
      expect(schema().commands).toBe('./commands');
      expect(routeNames()).toStrictEqual([
        'add',
        'api',
        'build',
        'check',
        'mcp',
        'new',
        'package',
        'reference',
      ]);
    });

    it('should keep its description in its own module', () => {
      // where a filesystem route keeps one. `sigil build` lifts it statically
      // into the tree it bakes, so `sigil --help` still names the command
      // without importing the native parser behind it
      const source = readFileSync(join(commandsDir, 'check.ts'), 'utf-8');
      expect(source).toContain("desc: 'Check an app without building it'");
    });

    it('should be listed in help without loading its module', async () => {
      // by name alone from source, which is what an unbuilt filesystem tree
      // has always done: the description is inside `check.ts` and reading it
      // means importing the module, which is the one thing the deferral
      // exists to avoid. `sigil build` lifts it statically and bakes it in,
      // so the *built* toolchain names and describes it -- asserted in
      // `commands.test.ts`, against the artifact that has the lift in it
      const { out } = await sigil('--help');

      expect(out).toContain('check');
    });

    it('should describe its own options once it is asked', async () => {
      const { out } = await sigil('check', '--help');

      expect(out).toContain('--commands');
      expect(out).toContain('--entry');
      expect(out).toContain('--tree');
      expect(out).toContain('[dir]');
    });
  });

  describe('discovery', () => {
    it('should find the app and name the entry it chose', async () => {
      // choosing the entry is a heuristic -- source conventions before the
      // manifest -- and a guess nobody can see is the kind that costs an
      // afternoon
      const { err } = await sigil('check', join(fixtures, 'app'));

      expect(err).toContain('fixture-app');
      expect(err).toContain('index.ts');
    });

    it('should refuse a directory that does not depend on the runtime', async () => {
      const { err } = await sigil('check', join(fixtures, 'discover', 'not-an-app'));

      expect(err).toContain('does not depend on @ttylabs/sigil');
      expect(process.exitCode).toBe(1);
    });

    it('should follow a schema that writes its commands out', async () => {
      const { out } = await sigil('check', join(fixtures, 'discover', 'inline-app'), '--tree');

      expect(out).toContain('build it');
      expect(out).toContain('commands/build.ts');
    });

    it('should take an entry the caller names', async () => {
      const { err } = await sigil(
        'check',
        join(fixtures, 'discover', 'built-app'),
        '--entry',
        'dist/cli.mjs'
      );
      expect(err).toContain('dist/cli.mjs');
    });

    it('should say so once when a schema names commands it cannot read', async () => {
      // one problem said twice, with the second telling wrong, is worse than
      // the problem
      const { err } = await sigil('check', join(fixtures, 'ts-app'));

      expect(err).toContain('"commands" is computed');
      expect(err).not.toContain('no "commands" found');
      expect(process.exitCode).toBe(1);
    });

    it('should warn, and not fail, for an entry that exports no schema', async () => {
      // SIG-567. `check` reads apps that are only ever run from source, which
      // `build` and `package` refuse -- so it says what a build would say and
      // leaves the verdict to what else is wrong
      const { err } = await sigil('check', join(fixtures, 'discover', 'inline-main'));

      expect(err).toContain('warning: this entry exports none');
      expect(err).toContain('1 warning');
      expect(err).not.toContain('error:');
      expect(process.exitCode).toBeFalsy();
    });

    it('should take a schema that is itself the command', async () => {
      // a `run` and no `commands` is a single-command app -- the
      // `--layout single` layout -- where `main()` dispatches the root. It used to be refused
      // outright, so that layout scaffolded an app which ran from source and
      // could not be built
      const { err } = await sigil('check', join(fixtures, 'discover', 'single-app'));

      expect(err).not.toContain('no "commands" found');
      expect(err).toContain('no problems found');
      expect(process.exitCode).toBeFalsy();
    });

    it('should call it the root command rather than 0 commands', async () => {
      // `0 commands` is what a tree this failed to read says, and telling the
      // two apart is the whole of what the count is for
      const { err } = await sigil('check', join(fixtures, 'discover', 'single-app'));

      expect(err).toContain('the root command');
      expect(err).not.toContain('0 commands');
    });

    it('should still refuse a schema with neither commands nor a run', async () => {
      // the other half: without the `run` test an app that simply forgot its
      // `commands` would check out in silence. This is the only positive
      // assertion of that message there is -- it was asserted nowhere before,
      // only as the `not.toContain` above
      const { err } = await sigil('check', join(fixtures, 'discover', 'no-run'));

      expect(err).toContain('no "commands" found');
      expect(process.exitCode).toBe(1);
    });

    it('should point at a getter of commands it did not take for the schema, and not say there is none (SIG-738)', async () => {
      // a schema exported through a `let` is not followed, so the getter is not
      // claimed; the module still visibly spells commands, and the error says where
      const { err } = await sigil('check', join(fixtures, 'discover', 'let-getter'));

      expect(err).toContain('index.js:6:3: error: no "commands" found that the build reads');
      expect(err).toContain('this getter or method of "commands" is not in an object it takes');
      expect(err).not.toContain('no "commands" found in this module');
      expect(process.exitCode).toBe(1);
    });
  });

  describe('an app that checks out', () => {
    it('should report what it found and leave the exit code alone', async () => {
      const { err } = await sigil('check', join(fixtures, 'app'));

      expect(err).toContain('commands');
      expect(process.exitCode).toBeFalsy();
    });

    it('should report a description it could not read as a warning, not a failure', async () => {
      // the command keeps exactly the help it would have had unbundled, which
      // is none until its module loads -- so this is worth saying and is not
      // worth failing over
      const { err } = await sigil('check', join(fixtures, 'app'));

      expect(err).toContain('warning');
      expect(err).toContain('"desc" is computed');
      expect(process.exitCode).toBeFalsy();
    });

    it('should name the file relative to the app', async () => {
      // an absolute path per line is mostly the same prefix repeated, and the
      // interesting part is at the end of it
      const { err } = await sigil('check', join(fixtures, 'app'));
      const [diagnostic] = err.split('\n');

      expect(diagnostic).toContain('commands/computed.js');
      expect(diagnostic).not.toContain(fixtures);
    });
  });

  describe('an app that does not', () => {
    it('should fail on a type error', async () => {
      const { err } = await sigil('check', join(fixtures, 'typecheck', 'broken'));

      expect(err).toContain('TS2322');
      expect(process.exitCode).toBe(1);
    });

    it('should fail, rather than throw a stack, when a tree cannot exist', async () => {
      // two routes claiming one name is a tree that cannot be built at all,
      // which is a diagnostic rather than something to take the process down
      // with
      const { err } = await sigil('check', join(fixtures, 'discover', 'bad-tree'));

      expect(err).toContain('both declare a "dupe" command');
      expect(process.exitCode).toBe(1);
      expect(err).not.toContain('at Object.');
    });

    it('should say so when the directory its entry names is not there', async () => {
      const { err } = await sigil('check', join(fixtures, 'discover', 'no-commands-dir'));

      expect(err).toContain('no command directory here');
      expect(err).toContain('--commands');
      expect(process.exitCode).toBe(1);
    });
  });

  describe('sigil.json, which build refuses and check used to pass', () => {
    /** A copy of an app that builds, so the file beside it is the only thing wrong. */
    function app(): string {
      return linkedFixture(join(fixtures, 'buildable'), 'sigil-check-config-');
    }

    it('should fail on a value the config schema refuses, as build does', async () => {
      // `check` never read the file: `{ "build": { "out": 5 } }` was "no problems
      // found" and then `Invalid value for "build.out"` from the build
      const dir = app();
      writeFileSync(join(dir, 'sigil.json'), JSON.stringify({ build: { out: 5 } }));

      const { err } = await sigil('check', dir);

      expect(err).toContain('Invalid value for "build.out" in sigil.json: Invalid string: 5');
      expect(err).not.toContain('no problems found');
      expect(process.exitCode).toBe(1);
    });

    it('should fail on both sigil.json and sigil.jsonc, as build does', async () => {
      const dir = app();
      writeFileSync(join(dir, 'sigil.json'), '{}');
      writeFileSync(join(dir, 'sigil.jsonc'), '{}');

      const { err } = await sigil('check', dir);

      expect(err).toContain('has both sigil.json and sigil.jsonc; keep one.');
      expect(err).not.toContain('no problems found');
      expect(process.exitCode).toBe(1);
    });

    it('should answer with the sentence build raises, from one reader', async () => {
      // one function gives one verdict: whatever `build` says about the file is
      // what `check` printed, word for word
      const dir = app();
      writeFileSync(join(dir, 'sigil.json'), JSON.stringify({ build: { out: 5 } }));

      const checked = await sigil('check', dir);
      process.exitCode = undefined;
      const built = await sigil('build', dir);

      expect(built.err).toContain('Invalid value for "build.out" in sigil.json: Invalid string: 5');
      expect(checked.err).toContain(
        'Invalid value for "build.out" in sigil.json: Invalid string: 5'
      );
    });

    it('should check a section only another command reads, and say which file', async () => {
      // `check` is about the app, so a `reference` or `updateCheck` mistake is
      // one too, and a `.jsonc` is named as the `.jsonc` it is
      const dir = app();
      writeFileSync(
        join(dir, 'sigil.jsonc'),
        '{ // not a github repo\n "updateCheck": { "type": "github" } }'
      );

      const { err } = await sigil('check', dir);

      expect(err).toContain(
        'sigil.jsonc: error: sigil.jsonc: a "github" check needs "updateCheck.repo"'
      );
      expect(process.exitCode).toBe(1);
    });

    it.each([
      ['a runtime that is not one', { runtime: 'deno' }, '"deno" is not a runtime'],
      ['a target that is not one', { target: ['linux-x64', 'linux'] }, '"linux" is not a target'],
    ])('should fail on %s, which only package used to ask', async (_name, packaging, message) => {
      const dir = app();
      writeFileSync(join(dir, 'sigil.json'), JSON.stringify({ package: packaging }));

      const { err } = await sigil('check', dir);

      expect(err).toContain(message);
      expect(process.exitCode).toBe(1);
    });

    describe('"compileCache" beside a package section (SIG-1364)', () => {
      /** The sentence `sigil package` prints, asked of the one definition both read. */
      const sentence = compileCacheIgnored('sigil.json', 'package').message;

      it.each([
        ['a runtime', { runtime: 'node' }],
        ['a target', { target: ['linux-x64'] }],
        ['an output directory', { out: 'release' }],
      ])('should warn when the file packages the app, with %s', async (_name, packaging) => {
        const dir = app();
        writeFileSync(
          join(dir, 'sigil.json'),
          JSON.stringify({ compileCache: true, package: packaging })
        );

        const { err } = await sigil('check', dir);

        expect(err).toContain(`sigil.json: warning: ${sentence}`);
        expect(err.match(/"compileCache" is ignored/g)).toHaveLength(1);
        expect(err).toContain('1 warning');
        // a warning, which is the lowest severity a report has, and not a failure
        expect(process.exitCode).not.toBe(1);
      });

      it('should carry it in --json as a warning at the file', async () => {
        const dir = app();
        writeFileSync(
          join(dir, 'sigil.json'),
          JSON.stringify({ compileCache: true, package: { runtime: 'node' } })
        );

        const { out } = await sigil('check', dir, '--json');
        const { diagnostics } = JSON.parse(out) as { diagnostics: Diagnostic[] };

        expect(diagnostics).toContainEqual(
          expect.objectContaining({ file: 'sigil.json', message: sentence, severity: 'warning' })
        );
      });

      it('should say it beside the error for an output directory build would refuse to clean', async () => {
        // the file was read and shows the app is packaged, so the error does not take the warning with it
        const dir = app();
        writeFileSync(
          join(dir, 'sigil.json'),
          JSON.stringify({
            build: { out: 'src' },
            compileCache: true,
            package: { runtime: 'node' },
          })
        );

        const { err } = await sigil('check', dir);

        expect(err).toContain('sigil.json: error:');
        expect(err).toContain(`sigil.json: warning: ${sentence}`);
        expect(process.exitCode).toBe(1);
      });

      it.each([
        ['no package section', { compileCache: true }],
        ['an empty package section', { compileCache: true, package: {} }],
        [
          'a package section with an empty target list',
          {
            compileCache: true,
            package: { target: [] },
          },
        ],
        ['the cache off', { compileCache: false, package: { runtime: 'node' } }],
        ['a package section and no cache setting', { package: { runtime: 'node' } }],
      ])('should say nothing with %s', async (_name, config) => {
        const dir = app();
        writeFileSync(join(dir, 'sigil.json'), JSON.stringify(config));

        const { err } = await sigil('check', dir);

        expect(err).not.toContain('compileCache');
        expect(err).toContain('no problems found');
      });
    });

    it('should fail on an update check build would refuse to bake', async () => {
      // `repo` has to be `owner/name`, and only `build` and `package` asked
      const dir = app();
      writeFileSync(
        join(dir, 'sigil.json'),
        JSON.stringify({ updateCheck: { repo: 'notarepo', type: 'github' } })
      );

      const { err } = await sigil('check', dir);

      expect(err).toContain('Update check "updateCheck.repo" must be "owner/name", got "notarepo"');
      expect(process.exitCode).toBe(1);
    });

    it('should not let a github repo in the file forge a diagnostic line', async () => {
      // three parts, because two is a valid repo and is accepted
      const dir = app();
      writeFileSync(
        join(dir, 'sigil.json'),
        JSON.stringify({
          updateCheck: { repo: 'o/n/a\nsrc/forged.ts:1:1: error: forged', type: 'github' },
        })
      );

      const { err } = await sigil('check', dir);

      expect(err).toContain('o/n/a\\x0Asrc/forged.ts');
      expect(err.split('\n').some((line) => line.startsWith('src/forged.ts'))).toBe(false);
      expect(process.exitCode).toBe(1);
    });

    it.each([
      ['a newline', 'o/n\nx'],
      ['a space in the owner', 'o /n'],
      ['a space in the name', 'o/n x'],
      ['a name that is a path segment', 'o/..'],
    ])('should refuse a github repo with %s, which cannot be a repository', async (_name, repo) => {
      // SIG-541: two non-empty parts was the whole of the rule, so each of
      // these was accepted and then asked GitHub for a 404 the check swallows
      const dir = app();
      writeFileSync(
        join(dir, 'sigil.json'),
        JSON.stringify({ updateCheck: { repo, type: 'github' } })
      );

      const { err } = await sigil('check', dir);

      expect(err).toContain('Update check "updateCheck.repo" must be "owner/name"');
      expect(process.exitCode).toBe(1);
    });

    it('should name updateCheck.registry for a registry that is not https (SIG-547)', async () => {
      // `registryURL` is `npmChecker()`'s option and the file never says it
      const dir = app();
      writeFileSync(
        join(dir, 'sigil.json'),
        JSON.stringify({
          updateCheck: { package: 'p', registry: 'http://registry.example.com', type: 'npm' },
        })
      );

      const { err } = await sigil('check', dir);

      expect(err).toContain('Update check "updateCheck.registry" must be an absolute https://');
      expect(err).not.toContain('registryURL');
      expect(process.exitCode).toBe(1);
    });

    it.each([
      ['a protocol the worker refuses', 'ftp://h/latest.json'],
      ['a newline', 'https://h/\nx'],
      ['a space', 'https://h/a b'],
      ['no host', 'https:///latest.json'],
      ['credentials', 'https://user:hunter2@h/latest.json'],
    ])('should refuse a custom url with %s (SIG-546)', async (_name, url) => {
      const dir = app();
      writeFileSync(
        join(dir, 'sigil.json'),
        JSON.stringify({ updateCheck: { path: ['version'], type: 'custom', url } })
      );

      const { err } = await sigil('check', dir);

      expect(err).toContain('Update check "updateCheck.url" must be an absolute https://');
      expect(err).not.toContain('hunter2');
      // a newline in the value is echoed escaped, never as a line of its own
      expect(err.split('\n').some((line) => line.startsWith('x'))).toBe(false);
      expect(process.exitCode).toBe(1);
    });

    it("should show a refused custom url's query by name and never by value (SIG-556)", async () => {
      const dir = app();
      writeFileSync(
        join(dir, 'sigil.json'),
        JSON.stringify({
          updateCheck: {
            path: ['version'],
            type: 'custom',
            url: 'https://h/latest json?channel=stable&token=hunter2',
          },
        })
      );

      const { err } = await sigil('check', dir);

      expect(err).toContain('got "https://h/latest json?channel=***&token=***"');
      expect(err).not.toContain('hunter2');
      expect(process.exitCode).toBe(1);
    });

    it('should name updateCheck.prefix for a custom prefix that is empty (SIG-555)', async () => {
      const dir = app();
      writeFileSync(
        join(dir, 'sigil.json'),
        JSON.stringify({
          updateCheck: { path: ['version'], prefix: '', type: 'custom', url: 'https://h/x' },
        })
      );

      const { err } = await sigil('check', dir);

      expect(err).toContain('Update check "updateCheck.prefix" must be a non-empty string');
      expect(process.exitCode).toBe(1);
    });

    it('should accept a custom url with a query', async () => {
      const dir = app();
      writeFileSync(
        join(dir, 'sigil.json'),
        JSON.stringify({
          updateCheck: {
            path: ['version'],
            type: 'custom',
            url: 'https://h/api/latest?channel=stable',
          },
        })
      );

      const { err } = await sigil('check', dir);

      expect(err).not.toContain('updateCheck.url');
      expect(process.exitCode).not.toBe(1);
    });

    it('should fail on a file that is not JSON, as a diagnostic and not a stack', async () => {
      const dir = app();
      writeFileSync(join(dir, 'sigil.json'), '{ "build": ');

      const { err } = await sigil('check', dir);

      expect(err).toContain('sigil.json: error:');
      expect(err).not.toContain('no problems found');
      expect(err).not.toContain('at Object.');
      expect(process.exitCode).toBe(1);
    });

    it.each([
      ['a runtime', { runtime: 'a\nsrc/forged.ts:1:1: error: forged' }],
      ['a runtime version', { runtime: 'node@a\nsrc/forged.ts:1:1: error: forged' }],
      ['a target', { target: ['a\nsrc/forged.ts:1:1: error: forged'] }],
    ])('should not let %s in the file forge a diagnostic line', async (_name, packaging) => {
      // the value is echoed in the message, and a newline in an echoed value is
      // a second line the toolchain never wrote
      const dir = app();
      writeFileSync(join(dir, 'sigil.json'), JSON.stringify({ package: packaging }));

      const { err } = await sigil('check', dir);

      expect(err).toContain('a\\x0Asrc/forged.ts');
      expect(err.split('\n').some((line) => line.startsWith('src/forged.ts'))).toBe(false);
      expect(process.exitCode).toBe(1);
    });

    it('should pass a file that is valid in every section', async () => {
      const dir = app();
      writeFileSync(
        join(dir, 'sigil.json'),
        JSON.stringify({
          build: { out: 'built', sourcemap: 'off' },
          components: 'src/ui',
          package: { runtime: 'bun@1.3.14', target: ['linux-x64'] },
          reference: { out: 'docs' },
        })
      );

      const { err } = await sigil('check', dir);

      expect(err).toContain('no problems found');
      expect(process.exitCode).toBeFalsy();
    });
  });

  it('should warn of a src/components that is a link out, and fail one the file names (SIG-1505)', async () => {
    // `add` refuses to write to either; only the second is a wrong value in a file
    const dir = linkedFixture(join(fixtures, 'buildable'), 'sigil-check-components-');
    const outside = mkdtempSync(join(tmpdir(), 'sigil-check-linked-'));
    onTestFinished(() => rmSync(outside, { force: true, recursive: true }));
    // a junction, which Windows makes without privileges
    symlinkSync(outside, join(dir, 'src', 'components'), 'junction');

    const conventional = await sigil('check', dir);
    expect(conventional.err).toMatch(
      /warning: The components directory "src\/components" is .* on disk/
    );
    expect(conventional.err).not.toContain('error:');
    expect(process.exitCode).toBeFalsy();

    writeFileSync(join(dir, 'sigil.json'), JSON.stringify({ components: 'src/components' }));
    const named = await sigil('check', dir);
    expect(named.err).toContain('sigil.json: error: "components" in sigil.json must name');
    expect(process.exitCode).toBe(1);
  });

  describe('a build.out that build refuses because it would empty the app (SIG-540)', () => {
    /** A copy of an app that builds, with `sigil.json` saying where it builds to. */
    function appBuildingTo(out: string): string {
      const dir = linkedFixture(join(fixtures, 'buildable'), 'sigil-check-out-');
      writeFileSync(join(dir, 'sigil.json'), JSON.stringify({ build: { out } }));
      return dir;
    }

    it.each([
      ['src', (dir: string) => `Refusing to empty ${displayPath(join(dir, 'src'))}, which holds`],
      [
        '.',
        (dir: string) =>
          `Refusing to empty ${displayPath(dir)}, which holds the app itself. Name a directory inside it, or pass --no-clean.`,
      ],
    ])('should fail on "build.out": %j, with the sentence build gives', async (out, message) => {
      // `check` reported nothing for either, and `build` refused with SIG-350's
      // guard: the output directory holds the app's own source, or the app
      const dir = appBuildingTo(out);

      const checked = await sigil('check', dir);
      const checkedCode = process.exitCode;
      process.exitCode = undefined;
      const built = await sigil('build', dir);

      expect(built.err).toContain(message(dir));
      expect(checked.err).toContain(message(dir));
      expect(checked.err).toContain('sigil.json: error:');
      expect(checked.err).not.toContain('no problems found');
      expect(checkedCode).toBe(1);
    });

    it('should name the file the output directory would take with it', async () => {
      const dir = appBuildingTo('src');

      const { err } = await sigil('check', dir);

      expect(err).toContain(`Name a directory that holds none of the app's source.`);
      expect(err).toContain(displayPath(join('src', 'index.ts')));
    });

    it('should pass a build.out that holds none of the app', async () => {
      const dir = appBuildingTo('built');

      const { err } = await sigil('check', dir);

      expect(err).toContain('no problems found');
      expect(process.exitCode).toBeFalsy();
    });

    it('should pass the default output directory, with no sigil.json at all', async () => {
      const dir = linkedFixture(join(fixtures, 'buildable'), 'sigil-check-out-default-');

      const { err } = await sigil('check', dir);

      expect(err).toContain('no problems found');
      expect(process.exitCode).toBeFalsy();
    });

    it('should report the default directory against the entry, when no file chose it', async () => {
      // the source lives in `dist`, which is where a build with no `sigil.json`
      // goes: the refusal is about the app, and there is no file to blame
      const dir = linkedFixture(join(fixtures, 'buildable'), 'sigil-check-out-entry-');
      renameSync(join(dir, 'src'), join(dir, 'dist'));
      const flags = ['--entry', join('dist', 'index.ts')];

      const checked = await sigil('check', dir, ...flags);
      const checkedCode = process.exitCode;
      process.exitCode = undefined;
      const built = await sigil('build', dir, ...flags);

      const message = `Refusing to empty ${displayPath(join(dir, 'dist'))}, which holds`;
      expect(built.err).toContain(message);
      expect(checked.err).toContain(message);
      expect(checked.err).toContain(`${displayPath(join('dist', 'index.ts'))}: error:`);
      expect(checked.err).not.toContain('sigil.json');
      expect(checkedCode).toBe(1);
    });

    it('should report a file that does not set build.out against the entry too', async () => {
      const dir = linkedFixture(join(fixtures, 'buildable'), 'sigil-check-out-other-');
      renameSync(join(dir, 'src'), join(dir, 'dist'));
      writeFileSync(join(dir, 'sigil.json'), JSON.stringify({ build: { sourcemap: false } }));

      const { err } = await sigil('check', dir, '--entry', join('dist', 'index.ts'));

      expect(err).toContain(`${displayPath(join('dist', 'index.ts'))}: error:`);
      expect(err).not.toContain('sigil.json: error');
      expect(process.exitCode).toBe(1);
    });

    it('should not ask the guard about a file it could not read', async () => {
      // a bad value is the file's own error, and one diagnostic is enough
      const dir = appBuildingTo('src');
      writeFileSync(join(dir, 'sigil.json'), JSON.stringify({ build: { out: 5 } }));

      const { err } = await sigil('check', dir);

      expect(err).toContain('Invalid value for "build.out" in sigil.json');
      expect(err).not.toContain('Refusing');
    });
  });

  describe('a schema whose paths mean two things', () => {
    it('should warn when a relative commands path has no baseDir', async () => {
      // the build resolves it against the entry module and the runtime
      // resolves it against the working directory, so the app builds and then
      // throws `Unsupported command module` the moment it is run from source.
      // Before this, `check` said "no problems found" about exactly that.
      const { err } = await sigil('check', join(fixtures, 'discover', 'no-basedir'));

      expect(err).toContain('"baseDir"');
      expect(err).toContain('import.meta.dirname');
      expect(err).toContain('1 warning');
      expect(err).not.toContain('error:');
    });

    it('should stay quiet when the schema says what it is relative to', async () => {
      // a warning that fires on correct code teaches people to ignore warnings
      const { err } = await sigil('check', join(fixtures, 'buildable'));
      expect(err).not.toContain('"baseDir"');
    });

    it('should not call it fatal', async () => {
      // the *built* app is genuinely fine, and an app that only ever ships
      // bundled is not wrong. What was wrong is this command having nothing
      // to say about it
      const { err } = await sigil('check', join(fixtures, 'discover', 'no-basedir'));
      expect(err).not.toContain('error:');
    });
  });

  describe("a routed module's own name, alias and default", () => {
    // a module is read only after argv has matched the name it is routed by,
    // so `name: 'list, ls'` in `list.ts` never routed `ls`, and help printed
    // `Alias: ls` anyway (SIG-316). Help leaves it out now; this is the half
    // that tells the author why, in the file
    const warnings = (err: string): string[] =>
      err.split('\n').filter((line) => line.includes(': warning: "'));

    it('should warn about a walked module that names a spelling it cannot route', async () => {
      const { err } = await sigil('check', join(fixtures, 'discover', 'module-routing'));

      const [list] = warnings(err).filter((line) => line.startsWith('src/commands/list.ts:'));
      expect(list).toContain('"name" declares "ls", which does not route');
      expect(list).toContain('"list"');
      // a walked route has no schema key, so the advice is its commands.json
      // (SIG-324)
      expect(list).toContain(
        'the commands.json beside this module instead, such as `{ "list": { "alias": ["ls"] } }`'
      );
      expect(process.exitCode).toBeFalsy();
    });

    it("should warn about a directory's index module, and its alias and its default", async () => {
      const { err } = await sigil('check', join(fixtures, 'discover', 'module-routing'));
      const index = warnings(err).filter((line) => line.startsWith('src/commands/db/index.ts:'));

      expect(index).toHaveLength(2);
      expect(index[0]).toContain('"alias" declares "database", which does not route');
      expect(index[1]).toContain('"default" has no effect here');
      // described in the parent's file, which can make a directory the default
      // where a schema key cannot
      expect(index[0]).toContain(
        'the commands.json beside this directory instead, such as `{ "db": { "alias": ["database"] } }`'
      );
      expect(index[1]).toContain('`{ "db": { "default": true } }`');
    });

    it('should say nothing where a module repeats the name it is routed by', async () => {
      // a warning that fires on correct code teaches people to ignore warnings:
      // `plain.ts` says `name: 'plain'` and `migrate.ts` says `default: false`
      const { err } = await sigil('check', join(fixtures, 'discover', 'module-routing'));

      expect(err).not.toContain('src/commands/plain.ts');
      expect(err).not.toContain('src/commands/db/migrate.ts');
      expect(err).toContain('3 warnings');
    });

    it('should warn about a module a schema points at, unless the schema says it too', async () => {
      const { err } = await sigil('check', join(fixtures, 'discover', 'module-routing-inline'));
      const found = warnings(err);

      // `open` is declared on the schema with nothing but a `desc`
      expect(found.filter((line) => line.startsWith('src/commands/open.ts:'))).toHaveLength(3);
      expect(found.join('\n')).toContain('"name" declares "o", which does not route');
      expect(found.join('\n')).toContain("commands: { 'open, op': ");
      // `list` repeats its key and `show` repeats the alias its placeholder holds
      expect(err).not.toContain('src/commands/list.ts');
      expect(err).not.toContain('src/commands/show.ts');
    });
  });

  describe('a directory called index (SIG-1284)', () => {
    it('should fail on a routed directory named index, where it used to pass and register nothing under it', async () => {
      // the same reader as the runtime and the build, so one verdict
      const dir = linkedFixture(
        join(fixtures, 'discover', 'route-names'),
        'sigil-check-index-directory-'
      );
      mkdirSync(join(dir, 'src', 'commands', 'db', 'index'), { recursive: true });
      writeFileSync(
        join(dir, 'src', 'commands', 'db', 'index', 'create.js'),
        'export default { run() {} };\n'
      );

      const { err } = await sigil('check', dir);

      expect(err).toContain('[SIGIL_COMMAND_NAME_INVALID] Cannot route the directory');
      expect(err).toContain(join('db', 'index'));
      expect(err).not.toContain('no problems found');
      expect(process.exitCode).toBe(1);
    });
  });

  describe('where a refusal from the route walk is reported (SIG-1350)', () => {
    /** The route-names fixture with `files` added under `src/commands`. */
    function appWith(prefix: string, files: Record<string, string>): string {
      const dir = linkedFixture(join(fixtures, 'discover', 'route-names'), prefix);
      for (const [name, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, 'src', 'commands', name)), { recursive: true });
        writeFileSync(join(dir, 'src', 'commands', name), text);
      }
      return dir;
    }

    const mod = 'export default { run() {} };\n';

    it('should locate a directory called index at that directory, not at the commands directory', async () => {
      const dir = appWith('sigil-check-index-where-', { 'db/index/create.js': mod });

      const { err } = await sigil('check', dir);

      // the message carried the path all along; the position is what was one level up
      expect(err).toContain(
        `${displayPath(join('src', 'commands', 'db', 'index'))}: error: [SIGIL_COMMAND_NAME_INVALID]`
      );
      expect(process.exitCode).toBe(1);
    });

    it('should refuse a package whose manifest is called index, and locate it at the package', async () => {
      const dir = appWith('sigil-check-index-package-', {
        'db/tools/index.js': mod,
        'db/tools/package.json': JSON.stringify({ main: 'index.js', name: '@acme/index' }),
      });

      const { err } = await sigil('check', dir);

      expect(err).toContain(
        `${displayPath(join('src', 'commands', 'db', 'tools'))}: error: [SIGIL_COMMAND_NAME_INVALID] Cannot route the package`
      );
      expect(err).not.toContain('no problems found');
      expect(process.exitCode).toBe(1);
    });
  });

  describe('a commands.json', () => {
    // SIG-324. A routed directory's commands.json describes and aliases its
    // commands without loading them; what the runtime ignores in it, `check`
    // says out loud, because a stale alias is a spelling that does not route
    const manifest = join(fixtures, 'discover', 'routes-manifest');

    it('should warn about an entry naming no route, and the alias it carries', async () => {
      const { err } = await sigil('check', manifest);

      expect(err).toContain(
        'src/commands/commands.json: warning: "gone" names no command in this directory, so its entry is ignored and "g" does not route'
      );
      expect(process.exitCode).toBeFalsy();
    });

    it('should warn about a property an entry does not take', async () => {
      const { err } = await sigil('check', manifest);

      expect(err).toContain('warning: "aliases" on "close" is not something an entry takes');
      expect(err).toContain('3 warnings');
    });

    it('should say nothing about a module repeating an alias its entry already routes', async () => {
      // `db/migrate.ts` says `alias: 'm'`, which `db/commands.json` routes
      const { err } = await sigil('check', manifest);

      expect(err).toContain('src/commands/db/commands.json: warning: "seed" names no command');
      expect(err).not.toContain('src/commands/db/migrate.ts');
    });

    it('should fail on an alias a route name could not be, naming the alias, the route and the file (SIG-679)', async () => {
      // the same reader as the runtime and the build, so one verdict
      const dir = linkedFixture(manifest, 'sigil-check-alias-');
      writeFileSync(
        join(dir, 'src', 'commands', 'commands.json'),
        JSON.stringify({ list: { alias: ['ls', 'a b'] } })
      );

      const { err } = await sigil('check', dir);

      expect(err).toMatch(
        /Invalid alias "a b" for "list" in .*commands\.json: it contains whitespace/
      );
      expect(err).not.toContain('no problems found');
      expect(process.exitCode).toBe(1);
    });

    it('should fail on a commands.json alias of index, naming the file (SIG-1361)', async () => {
      // beside an index module is the case the ticket names: `index` is the directory's own
      const dir = linkedFixture(manifest, 'sigil-check-alias-index-');
      writeFileSync(join(dir, 'src', 'commands', 'index.js'), 'export default { run() {} };\n');
      writeFileSync(
        join(dir, 'src', 'commands', 'commands.json'),
        JSON.stringify({ list: { alias: 'index' } })
      );

      const { err } = await sigil('check', dir);

      expect(err).toMatch(
        /Invalid alias "index" for "list" in .*commands\.json: it is "index", which is the name of a directory's own command/
      );
      expect(err).not.toContain('no problems found');
      expect(process.exitCode).toBe(1);
    });

    it('should fail on a hand-declared alias a route name could not be, with what to do instead (SIG-688)', async () => {
      // the runtime refuses it on every start, so a check that passed it would pass an app
      // that cannot run
      const { err } = await sigil('check', join(fixtures, 'discover', 'bad-aliases'));

      expect(err).toContain(
        'src/index.ts:8:24: error: Invalid alias "a b" in the "spaced" command: it contains whitespace'
      );
      expect(err).toContain('and list each spelling as an entry of its own');
      expect(process.exitCode).toBe(1);
    });

    it("should fail on an alias a placeholder's module declares that a route name could not be (SIG-703)", async () => {
      // the module is read when the command is run, where it throws; the build reads the
      // literal and says so at the line, as it does for a placeholder's own
      const { err } = await sigil('check', join(fixtures, 'discover', 'module-alias'));

      expect(err).toContain(
        'src/commands/spaced.ts:1:18: error: Invalid alias "a b" in the "spaced" command: it contains whitespace'
      );
      expect(err).toContain('and list each spelling as an entry of its own');
      expect(err).toContain(
        'src/commands/hidden.ts:1:18: error: Invalid alias "!ls" in the "hidden" command: it starts with "!"'
      );
      expect(process.exitCode).toBe(1);
    });

    it("should say nothing of the aliases a module declares that are valid, computed or a name string's (SIG-703)", async () => {
      const { err } = await sigil('check', join(fixtures, 'discover', 'module-alias'));

      // a valid one is warned about only for not routing, as it always was
      expect(err).not.toContain('Invalid alias "f"');
      expect(err).not.toContain('Invalid alias "a!b"');
      // a value the source does not hold is the warning a module's computed alias got
      expect(err).toMatch(
        /src\/commands\/computed\.ts:3:\d+: warning: "alias" is not a list of strings/
      );
      expect(err).not.toContain('Invalid alias "a b" in the "computed"');
      // a name string is outside the rules, and so is a module repeating its alias
      expect(err).not.toContain('b/c');
    });

    it('should fail on an alias a walked module declares that a route name could not be (SIG-703)', async () => {
      const { err } = await sigil('check', join(fixtures, 'discover', 'module-alias-walked'));

      expect(err).toContain(
        'src/commands/list.ts:1:18: error: Invalid alias "a,b" in the "list" command: it contains a ","'
      );
      expect(err).not.toContain('Invalid alias "ok"');
      expect(err).not.toContain('Invalid alias "f"');
      expect(process.exitCode).toBe(1);
    });

    it('should list what the file describes in the tree', async () => {
      const { out } = await sigil('check', manifest, '--tree');

      expect(out).toMatch(/list\s+src\/commands\/list\.ts\s+List the things/);
      expect(out).toMatch(/migrate\s+src\/commands\/db\/migrate\.ts\s+Run migrations/);
      expect(out).toContain('open (hidden)');
    });
  });

  describe("a routed module's own names, where the advice would make things worse", () => {
    const inline = join(fixtures, 'discover', 'module-routing-inline');

    it('should say nothing about a package the schema points at, which names itself', async () => {
      // imported when the schema is built, so from source its own `name` and
      // `alias` route and the key does not: following the advice would lose the
      // spellings that work
      const { err } = await sigil('check', inline);

      expect(err).not.toContain('src/pkg/index.js');
    });

    it("should still warn about a package reached by an object's path, which is not one", async () => {
      // `registerCommandPackage()` is reached through a key's string value and
      // never through a `path` property, so the module is loaded after the key
      // matched and its own names route nothing
      const { err } = await sigil('check', inline);

      expect(err).toContain('src/objpkg/index.js:4:18: warning: "name" declares "obj", "ob"');
    });

    it("should name the directory, not its index file, in a directory's advice", async () => {
      // pointing a key at `dd/index.ts` is one command with no `sub`
      const { err } = await sigil('check', inline);
      const [dd] = err.split('\n').filter((line) => line.startsWith('src/commands/dd/index.ts:'));

      expect(dd).toContain("commands: { 'dd, d2': './path/to/this-directory' }");
    });

    it('should treat undefined as not declared, and a repeated default as repeated', async () => {
      const { err } = await sigil('check', inline);

      expect(err).not.toContain('src/commands/und.ts');
      expect(err).not.toContain('src/commands/show.ts');
    });
  });

  describe('--tree', () => {
    it('should print every command, its module, and its description', async () => {
      const { out } = await sigil('check', join(fixtures, 'app'), '--tree');

      expect(out).toContain('Command');
      expect(out).toContain('build the app');
      expect(out).toContain('commands/build.ts');
    });

    it('should mark a namespace as having nothing to run', async () => {
      const { out } = await sigil('check', join(fixtures, 'app'), '--tree');

      expect(out).toMatch(/db\s+\(directory, nothing to run\)/);
    });

    it('should mark a hidden command', async () => {
      const { out } = await sigil('check', join(fixtures, 'app'), '--tree');
      expect(out).toContain('secret (hidden)');
    });

    it('should nest a subcommand under its parent', async () => {
      const { out } = await sigil('check', join(fixtures, 'app'), '--tree');
      expect(out).toMatch(/\n {4}up\s/);
    });

    it('should go to stdout, so it can be piped without losing the problems', async () => {
      // the tree is data somebody asked for; the diagnostics are not
      const { err, out } = await sigil('check', join(fixtures, 'app'), '--tree');

      expect(out).toContain('Command');
      expect(out).not.toContain('warning');
      expect(err).toContain('warning');
    });
  });

  describe('--bin, which means what it means to sigil build (SIG-1043)', () => {
    it('should refuse an executable of its own beside a filesystem command directory, as build does', async () => {
      const { err } = await sigil('check', join(fixtures, 'buildable'), '--bin', 'src/index.ts');

      expect(err).toContain('Cannot combine --bin with a filesystem command directory');
      expect(process.exitCode).toBe(1);
    }, 60_000);

    it('should leave an app that is fine without it alone', async () => {
      const { err } = await sigil('check', join(fixtures, 'buildable'));

      expect(err).not.toContain('Cannot combine');
      expect(process.exitCode).toBeFalsy();
    }, 60_000);
  });

  describe('--json and --format, over what run() returns (SIG-1267)', () => {
    /** The body `check --json` wrote, parsed. */
    function body(out: string): {
      diagnostics: {
        code: string | null;
        column: number | null;
        file: string;
        line: number | null;
        message: string;
        severity: string;
      }[];
      ok: boolean;
      types: { checked: boolean; skipped: string | null };
    } {
      return JSON.parse(out);
    }

    it('should write a clean app as ok with no diagnostics, and leave the exit code alone', async () => {
      const { err, out } = await sigil('check', join(fixtures, 'discover', 'single-app'), '--json');

      expect(body(out)).toMatchObject({ diagnostics: [], ok: true });
      // the body is the report, once: nothing is drawn beside it
      expect(err).toBe('');
      expect(process.exitCode).toBeFalsy();
    });

    it('should write warnings as diagnostics and still be ok, with the exit code left alone', async () => {
      const { err, out } = await sigil('check', join(fixtures, 'app'), '--json');
      const report = body(out);

      expect(report.ok).toBe(true);
      expect(report.diagnostics).toStrictEqual([
        {
          code: null,
          column: 24,
          file: displayPath(join('commands', 'computed.js')),
          line: 2,
          message: expect.stringContaining('"desc" is computed'),
          severity: 'warning',
        },
      ]);
      expect(err).toBe('');
      expect(process.exitCode).toBeFalsy();
    });

    it('should write errors as diagnostics with ok false, and exit 1 as the text form does', async () => {
      const { err, out } = await sigil('check', join(fixtures, 'typecheck', 'broken'), '--json');
      const report = body(out);

      expect(report.ok).toBe(false);
      expect(report.diagnostics.length).toBeGreaterThan(0);
      expect(report.diagnostics[0]).toMatchObject({
        code: 'TS2322',
        severity: 'error',
      });
      expect(typeof report.diagnostics[0]!.line).toBe('number');
      expect(typeof report.diagnostics[0]!.column).toBe('number');
      expect(report.types.checked).toBe(true);
      // the body takes the place of the failure line, so stderr is empty and the
      // body is on stdout where a pipe reads it
      expect(err).toBe('');
      expect(process.exitCode).toBe(1);
    }, 60_000);

    it('should write null, not nothing, for a position and a code it does not have', async () => {
      // a serializer refuses `undefined`, and a field that comes and goes is one a
      // consumer has to test for: every record has every field
      const { out } = await sigil('check', join(fixtures, 'discover', 'bad-tree'), '--json');
      // a tree that cannot exist is reported against its directory, with no line
      const first = body(out).diagnostics.find((d) => d.message.includes('"dupe"'));

      expect(Object.keys(first ?? {}).sort()).toStrictEqual([
        'code',
        'column',
        'file',
        'line',
        'message',
        'severity',
      ]);
      expect(first).toMatchObject({ column: null, line: null, severity: 'error' });
      expect(process.exitCode).toBe(1);
    });

    it('should say why the type check did not run, when that is news', async () => {
      const { out } = await sigil('check', join(fixtures, 'app'), '--json');

      expect(body(out).types.checked).toBe(false);
      expect(body(out).types.skipped).toContain('no tsconfig.json');
    });

    it('should write the same body for --format json as for --json', async () => {
      const json = await sigil('check', join(fixtures, 'app'), '--json');
      const format = await sigil('check', join(fixtures, 'app'), '--format', 'json');

      expect(format.out).toBe(json.out);
    });

    it('should name its own options, --json and --format among them', async () => {
      const { out } = await sigil('check', '--help');

      expect(out).toContain('--json');
      expect(out).toContain('--format');
    });

    it('should leave the text form exactly as it was when no format is asked for', async () => {
      const { err, out } = await sigil('check', join(fixtures, 'app'));

      // diagnostics and the verdict on stderr, nothing on stdout
      expect(out).toBe('');
      expect(err).toContain('warning: "desc" is computed');
      expect(err).toContain('1 warning');
    });

    it('should refuse --tree beside a format, which both write to stdout', async () => {
      const { err, out } = await sigil('check', join(fixtures, 'app'), '--json', '--tree');

      expect(out).toBe('');
      expect(err).toContain('--tree');
      expect(process.exitCode).toBe(1);
    });

    it('should still refuse what is not an app as an error, in the serialized form on stderr', async () => {
      // there is no app to report on, so there is no report: this is the
      // framework's "errors are data too", with the same exit code as the text form
      const { err, out } = await sigil('check', join(fixtures, 'discover', 'not-an-app'), '--json');

      expect(out).toBe('');
      expect(JSON.parse(err).error.message).toContain('does not depend on @ttylabs/sigil');
      expect(process.exitCode).toBe(1);
    });

    it('should refuse an executable of its own beside a command directory under a format, as the text form does', async () => {
      const { err, out } = await sigil(
        'check',
        join(fixtures, 'buildable'),
        '--json',
        '--bin',
        'src/index.ts'
      );

      expect(out).toBe('');
      expect(JSON.parse(err).error.message).toContain('Cannot combine --bin');
      expect(process.exitCode).toBe(1);
    }, 60_000);

    describe('checkReport()', () => {
      /** An inspection holding only what the report reads. */
      function inspection(diagnostics: Diagnostic[], types: Inspection['types']): Inspection {
        return {
          app: { root: join(fixtures, 'app') },
          diagnostics,
          types,
        } as unknown as Inspection;
      }

      it('should lift a SIGIL_ code and a TypeScript code out of the front of a message', () => {
        const report = checkReport(
          inspection(
            [
              {
                file: join(fixtures, 'app', 'a.ts'),
                message: '[SIGIL_TEMPLATE_SYNTAX] a template that does not parse',
                severity: 'error',
              },
              {
                file: join(fixtures, 'app', 'b.ts'),
                message: 'TS2322: Type string is not assignable',
                severity: 'error',
              },
              {
                file: join(fixtures, 'app', 'c.ts'),
                message: 'the "x" command is a package the app cannot load: [SIGIL_NOPE] y',
                severity: 'warning',
              },
            ],
            { checked: true, diagnostics: [] }
          )
        );

        expect(report.diagnostics.map((d) => d.code)).toStrictEqual([
          'SIGIL_TEMPLATE_SYNTAX',
          'TS2322',
          null,
        ]);
        // the message is what the text report prints, code and all
        expect(report.diagnostics[0]!.message).toBe(
          '[SIGIL_TEMPLATE_SYNTAX] a template that does not parse'
        );
      });

      it('should be ok when nothing is fatal and not when anything is', () => {
        const warning: Diagnostic = { file: 'x', message: 'm', severity: 'warning' };
        const error: Diagnostic = { file: 'x', message: 'm', severity: 'error' };
        const types = { checked: true, diagnostics: [] };

        expect(checkReport(inspection([warning], types)).ok).toBe(true);
        expect(checkReport(inspection([warning, error], types)).ok).toBe(false);
      });
    });
  });

  it('should default to the working directory', async () => {
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(join(fixtures, 'app'));
    try {
      const { err } = await sigil('check');
      expect(err).toContain('commands');
    } finally {
      cwd.mockRestore();
    }
  });
});
