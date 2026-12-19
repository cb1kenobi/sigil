import { binaryName, hostTarget } from '../src/build/compile.ts';
import { TTY_PRELOAD, typeKeys } from './tty-child.ts';
import { whichSync } from '@ttylabs/sigil/which';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * `sigil package` with no runtime named: does it ask on a terminal, and refuse
 * where there is nobody to ask?
 *
 * The no-terminal half is covered in `package-command.test.ts`, and covered
 * there *by accident of the harness* rather than on purpose: a vitest worker's
 * streams are pipes, so every in-process run takes the branch that cannot
 * prompt. Which is exactly why the prompt itself cannot be tested there -- the
 * one case that cannot fail is the only case that file can reach.
 *
 * So this spawns, with the faked-terminal preload `completion-install-tty.test.ts`
 * established and for its reason: `run()` in `prompt.ts` refuses unless **both**
 * the terminal and stdin claim to be one, so faking a single stream would test
 * the fallback while believing it tested the prompt. The keys are written one
 * per tick, because a terminal delivers a keystroke as its own read.
 *
 * It spawns `src/sigil.ts` rather than `dist/`, which is the one place this
 * parts from that file: the prompt is the subject, nothing here needs the
 * published bin, and running from source means an edit is asserted rather than
 * the last build. `bun` has to be installed, since answering the prompt builds
 * a real binary -- the point is that the answer is *used*, not merely collected.
 *
 * Nothing here touches the developer's runtime cache, and nothing is downloaded (SIG-1298).
 * `test/setup.ts` gives every file a cache of its own, which `run()` passes on by spreading
 * `process.env`; and the prompt's list is the registries' newest releases plus what is local, so
 * with an empty temporary cache it offered Bun's newest and fetched it -- 138 MB, over the network,
 * on every run. `seedListings()` writes the one thing that makes the list local: a fresh, empty
 * listing, which is how `latest()` already says "nothing newer is known".
 */

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../src/sigil.ts');
const fixture = resolve(here, 'fixtures/buildable');

/**
 * What the fixture's binary is called here.
 *
 * Asked of `binaryName()` rather than spelled, which is this repository's rule
 * about platform-dependent fixtures: on Windows it is `buildable.exe`, and the
 * literal failed every Windows job.
 */
const BINARY = binaryName('buildable', hostTarget());

/** Whether Bun is installed, which decides whether the answer can be acted on. */
const hasBun = Boolean(whichSync('bun'));

interface Ran {
  code: number | null;
  stderr: string;
  stdout: string;
}

/**
 * Runs `sigil package` against the fixture, optionally on a faked terminal.
 *
 * @param args - What follows `package <fixture> --out <dir>`.
 * @param opts - Whether to fake a terminal, and what to type.
 * @returns What the child did.
 */
function run(
  out: string,
  args: readonly string[],
  opts: { keys?: readonly string[]; tty?: boolean } = {}
): Promise<Ran> {
  const tty = opts.tty ?? true;
  const node = tty ? ['--import', TTY_PRELOAD, cli] : [cli];

  return new Promise((settle, fail) => {
    const child = spawn(process.execPath, [...node, 'package', fixture, '--out', out, ...args], {
      env: { ...process.env, COLUMNS: '80', NO_COLOR: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stderr = '';
    let stdout = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      fail(new Error(`package ${args.join(' ')} did not finish within 180s`));
    }, 180_000);

    child.stderr.on('data', (c: Buffer) => void (stderr += c.toString()));
    child.stdout.on('data', (c: Buffer) => void (stdout += c.toString()));
    child.on('error', (error) => {
      clearTimeout(timer);
      fail(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      settle({ code, stderr, stdout });
    });

    typeKeys(child, opts.keys ?? []);
  });
}

/**
 * Writes a fresh, empty release listing for each runtime into this test's cache, so the picker
 * offers what is installed and asks no registry.
 *
 * The file is the product's own cache of what a registry said -- `remember()` in `runtimes.ts` is
 * what writes it -- and a fresh one is reused rather than fetched again, so this is a seam the code
 * already has, not one added for the test. An empty list is the honest one: the first row is then
 * the newest Bun that is already on the machine, and the answer is built with it.
 */
function seedListings(): void {
  const dir = join(process.env.XDG_CACHE_HOME ?? '', 'sigil', 'runtimes');

  mkdirSync(dir, { recursive: true });

  for (const runtime of ['bun', 'node']) {
    writeFileSync(
      join(dir, `${runtime}-versions.json`),
      `${JSON.stringify({ releases: [], ts: Date.now() })}\n`,
      'utf-8'
    );
  }
}

describe('sigil package with no runtime named', () => {
  let out: string;

  beforeEach(() => {
    out = mkdtempSync(join(tmpdir(), 'sigil-pkg-tty-'));
  });

  afterEach(() => {
    rmSync(out, { force: true, recursive: true });
  });

  it('should refuse where there is nobody to ask, naming both runtimes', async () => {
    // the same claim `package-command.test.ts` makes, asserted here against a
    // spawned process whose streams really are pipes rather than against a
    // harness that happens to make them so
    const ran = await run(out, [], { tty: false });

    expect(ran.code).not.toBe(0);
    expect(ran.stderr).toContain('--runtime is required');
    expect(ran.stderr).toContain('--runtime bun');
    expect(ran.stderr).toContain('--runtime node');
    expect(ran.stderr).toContain('sigil.json');
  }, 200_000);

  it.each([
    ['on a terminal', true],
    ['where there is nobody to ask', false],
  ])(
    'should refuse with --json and no runtime, as an error on stderr, %s',
    async (_where, tty) => {
      // SIG-1294: a format is a request for one document on stdout, so a picker drawn over
      // it is the wrong answer even where somebody could answer it. `--json` refuses
      // exactly as it does with no terminal at all. `Enter` is typed anyway, so a prompt
      // that fired would be answered and the run would build -- the assertions below fail
      // on that, where a run that merely hung would fail on the watchdog.
      const ran = await run(out, ['--json'], { keys: ['\r'], tty });

      expect(ran.code).toBe(1);
      expect(ran.stdout).toBe('');
      expect(ran.stdout + ran.stderr).not.toContain('Which runtime');

      const { error } = JSON.parse(ran.stderr) as { error: { message: string; name: string } };

      expect(error.name).toBe('CLIError');
      expect(error.message).toContain('--runtime is required');
      // and it says how to get the question back, which is to leave the format off
      expect(error.message).toContain('without --json or --format');
      expect(readdirSync(out)).toEqual([]);
    },
    200_000
  );

  it.skipIf(!hasBun)(
    'should ask on a terminal, and build what was answered',
    async () => {
      // Enter takes the preselected first choice, which is `bun`. Asserting the
      // *binary* rather than only the question is the point: a prompt whose
      // answer is collected and dropped would satisfy any assertion about what
      // appeared on screen.
      seedListings();

      const ran = await run(out, [], { keys: ['\r'] });

      expect(ran.stdout + ran.stderr).toContain('Which runtime');
      // both options offered, since the choice is the whole of the question
      expect(ran.stdout + ran.stderr).toMatch(/bun/);
      expect(ran.stdout + ran.stderr).toMatch(/node/);

      expect(ran.code, ran.stderr).toBe(0);
      expect(existsSync(join(out, BINARY))).toBe(true);

      // and the output holds the binary alone -- no bundle, no chunks, which is
      // what `release/` being separate from `dist/` is for
      expect(readdirSync(out)).toEqual([BINARY]);

      // SIG-1298: built with the Bun that is installed, so nothing was fetched into the cache
      // this run was given. A listing that named a newer Bun would have put it there
      const runtimes = join(process.env.XDG_CACHE_HOME ?? '', 'sigil', 'runtimes');

      expect(existsSync(join(runtimes, 'bun'))).toBe(false);

      // and no registry was asked, which would have rewritten the listing: a fetch that found
      // the installed Bun already the newest release would fetch nothing into `bun/` either
      expect(
        (JSON.parse(readFileSync(join(runtimes, 'bun-versions.json'), 'utf-8')) as { releases: [] })
          .releases
      ).toEqual([]);
    },
    200_000
  );

  it('should not ask when the flag already said, on a terminal', async () => {
    // the prompt is for the question nobody answered. Asked anyway, it would
    // hang every scripted run that happens to have a terminal attached --
    // which is most of them, interactively.
    //
    // `node@24.22.1` rather than a foreign target, which is what this had and
    // what made it host-dependent: `--target linux-x64` is foreign on a Mac and
    // the **host** on a Linux runner, so the refusal it asserted never happened
    // on ubuntu. A Node below the `--build-sea` floor is refused on every
    // platform, which is what a cross-platform assertion needs.
    const ran = await run(out, ['--runtime', 'node@24.22.1']);

    expect(ran.stdout + ran.stderr).not.toContain('Which runtime');
    // and it got as far as refusing that version, which is proof the runtime
    // was taken from the flag rather than waited for
    expect(ran.stderr).toMatch(/cannot package itself/);
  }, 200_000);
});
