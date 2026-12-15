import { BASH_BOUND, bashError, spawnBashSync } from '../../sigil/test/bash.ts';
import { whichSync } from '@ttylabs/sigil/which';
import { execFileSync } from 'node:child_process';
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
import { afterAll, afterEach, describe, expect, it } from 'vitest';

/**
 * A `complete` source, asked by a generated shell script (SIG-753).
 *
 * A script is static, and a source is a function of an app's data, so a tab on a
 * slot that has one runs the app: `app completion --live=<line typed>`, which
 * answers a marker line and then one value per line. Only a spawned app can show that, and it has to be
 * the built package -- the fixture imports `@ttylabs/sigil` by name -- which is
 * why this is here and the REPL's half of the same feature is in
 * `packages/sigil/test/completion-live.test.ts`. It needs a build first, like
 * everything in this package, and a stale one is silent.
 *
 * The scripts are driven the way `packages/sigil/test/completion.test.ts` drives
 * them -- bash by setting `COMP_WORDS` and calling the function, zsh with the
 * completion builtins stubbed to print what they were handed -- except that the
 * program is a function that runs the fixture, so the script's own call to
 * `liveapp` reaches it. A real process either way.
 */

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, 'fixtures/live-completion/cli.mjs');
const dir = mkdtempSync(join(tmpdir(), 'sigil-live-completion-'));

afterAll(() => {
  rmSync(dir, { force: true, recursive: true });
});

/**
 * Three mounted extensions (SIG-1026): a sigil app, one that cannot be loaded, and a node
 * program, as the JSON the fixture reads from `LIVE_EXTENSIONS`. Every spawn here has it, the app's
 * own and the shell scripts' calls to it, so a script printed here knows the extensions are there.
 */
function mountExtensions(): string {
  const deploy = join(dir, 'ext-deploy');
  const broken = join(dir, 'ext-broken');
  mkdirSync(deploy);
  mkdirSync(broken);
  writeFileSync(
    join(deploy, 'package.json'),
    JSON.stringify({
      description: 'Deploy things',
      name: '@acme/deploy',
      sigil: { extension: 'extension.mjs' },
      version: '1.0.0',
    })
  );
  writeFileSync(
    join(deploy, 'extension.mjs'),
    `export default {
  options: { '--target [t]': { choices: ['alpha', 'beta'], desc: 'Where to' } },
  commands: {
    up: {
      desc: 'Bring it up',
      args: [{ name: '<env>', choices: ['prod', 'stage'] }],
      options: { '--force': { desc: 'Do it anyway' } },
      run() {},
    },
    down: { args: [{ name: '<n>', complete: () => ['n1', 'n2'] }], run() {} },
  },
};
`
  );
  writeFileSync(
    join(broken, 'package.json'),
    JSON.stringify({
      name: '@acme/broken',
      sigil: { extension: 'extension.mjs' },
      version: '1.0.0',
    })
  );
  writeFileSync(join(broken, 'extension.mjs'), "throw new Error('boom');\n");
  writeFileSync(join(dir, 'tool.mjs'), 'process.exit(0);\n');
  return JSON.stringify({
    broken,
    deploy,
    tool: { desc: 'A node program', path: join(dir, 'tool.mjs') },
  });
}

const EXTENSIONS = mountExtensions();

const bash = whichSync('bash');
const zsh = whichSync('zsh');

/** What the fixture app printed and how it ended. */
interface Ran {
  code: number;
  stderr: string;
  stdout: string;
}

/** Runs the fixture app with these arguments, to the end. */
function app(...args: string[]): Ran {
  try {
    const stdout = execFileSync(process.execPath, [cli, ...args], {
      encoding: 'utf8',
      env: ENV,
      stdio: ['ignore', 'pipe', 'pipe'],
      // a process that will not exit is a failure here and not a hung worker
      timeout: 30_000,
    });
    return { code: 0, stderr: '', stdout };
  } catch (error) {
    const failed = error as { status: number; stderr: string; stdout: string };
    return { code: failed.status, stderr: String(failed.stderr), stdout: String(failed.stdout) };
  }
}

/** What a successful answer starts with, which is what tells a script it is one. */
const M = '\nsigil-live-answer\n';

/** What a script asks the app, as one line. */
function live(line: string): Ran {
  return app('completion', `--live=${line}`);
}

describe('what a script asks the app', () => {
  it('should answer a sourced argument with its values, one to a line', () => {
    expect(live('get ')).toEqual({
      code: 0,
      stderr: '',
      stdout: `${M}alpha\nbeta\ngamma\ntwo words\n`,
    });
  });

  it("should answer a sourced option's value, after it and after its =", () => {
    expect(live('get --zone ').stdout).toBe(`${M}east\nwest\n`);
    expect(live('get --zone w').stdout).toBe(`${M}east\nwest\n`);
    expect(live('get --zone=w').stdout).toBe(`${M}east\nwest\n`);
  });

  it('should answer the positional the cursor is at', () => {
    expect(live('pair one ').stdout).toBe(`${M}s1\ns2\n`);
    expect(live('pair ')).toMatchObject({ code: 1, stdout: '' });
  });

  it('should say there is nothing to ask where the slot has no source', () => {
    expect(live('plain ')).toMatchObject({ code: 1, stdout: '' });
    expect(live('get --plain ')).toMatchObject({ code: 1, stdout: '' });
    expect(live('')).toMatchObject({ code: 1, stdout: '' });
  });

  it('should narrow a source to its choices, and answer with the choices when it fails', () => {
    expect(live('narrow ').stdout).toBe(`${M}c\na\n`);
    expect(live('fallback ').stdout).toBe(`${M}q\nr\n`);
  });

  it('should offer nothing from a source that throws, and print nothing to the prompt', () => {
    expect(live('boom ')).toEqual({ code: 1, stderr: '', stdout: '' });
  });

  it('should give up on a source that never answers, and not hang', () => {
    const started = performance.now();
    expect(live('hang ')).toEqual({ code: 1, stderr: '', stdout: '' });
    // an upper bound only: the source never answers, so the timeout is all that ends it
    expect(performance.now() - started).toBeLessThan(20_000);
  });

  it('should exit once it has answered, though the source left a handle open', () => {
    // `execFileSync()` returns only when the process has exited, so a process
    // kept alive by the interval would hang this call rather than fail it
    expect(live('held ')).toEqual({ code: 0, stderr: '', stdout: `${M}kept\n` });
  });

  it('should write an answer longer than a pipe takes at once, whole', () => {
    // 20,000 values is about 340 KB, past the 64 KiB a pipe holds: a process that
    // exited before the pipe was drained cut it mid-value and still exited 0
    const ran = live('huge ');
    const lines = ran.stdout.split('\n');
    expect(ran.code).toBe(0);
    expect(lines).toHaveLength(20_000 + 3);
    expect(lines.at(-2)).toBe('value-number-19999');
    expect(lines.at(-1)).toBe('');
  });

  it('should put what a source printed before the marker, where a script ignores it', () => {
    expect(live('noisy ').stdout).toBe(`NOISE\npartial${M}real\n`);
  });

  it('should leave out a value that is the marker, and a marker a source printed is not the start', () => {
    const ran = live('marked ');
    expect(ran.stdout.endsWith(`${M}x\nafter\n`)).toBe(true);
    expect(ran.stdout.startsWith('sigil-live-answer\nfake\n')).toBe(true);
  });

  it('should write a description after a tab, collapsed to one line', () => {
    // the value is whole before the tab and the description is everything after it:
    // a colon and a backslash in either are the shell's to deal with, not the protocol's
    expect(live('described ').stdout).toBe(
      `${M}bare\nweb-1\tus-east1-b RUNNING\na:b\\c\thas: colons and \\ a backslash\nmulti\ttwo lines here\nblank\n`
    );
  });

  it('should answer a source that succeeds with nothing as an answer with nothing in it', () => {
    // status 0 and a marker, which is not the status 1 of "this slot has no source"
    expect(live('empty ')).toEqual({ code: 0, stderr: '', stdout: M });
  });

  it('should not offer the query in a menu, or list it in help', () => {
    expect(app('completion', '--help').stdout).not.toContain('--live');
  });
});

describe('a source and a value that is not in it', () => {
  it('should accept a value the source never suggested, where there are no choices', () => {
    expect(app('get', 'something-else')).toMatchObject({ code: 0, stderr: '' });
  });

  it('should still refuse a value outside choices, whatever the source suggests', () => {
    const ran = app('narrow', 'z');
    expect(ran.code).toBe(2);
    expect(ran.stderr).toContain('Invalid value "z" for argument <v>');
  });
});

const scripts = new Map<string, string>();

/** Writes the script for a shell once, and hands back its path. */
function script(shell: 'bash' | 'zsh'): string {
  let path = scripts.get(shell);
  if (path === undefined) {
    path = join(dir, `liveapp.${shell}`);
    writeFileSync(path, app('completion', shell).stdout);
    scripts.set(shell, path);
  }
  return path;
}

/** `liveapp` as a function that runs the fixture, so the script's call to it reaches the app. */
const PROGRAM = 'liveapp() { "$LIVE_NODE" "$LIVE_CLI" "$@"; }';
const GRANDCHILD = join(dir, 'grandchild.pid');
const ENV = {
  ...process.env,
  LIVE_GRANDCHILD: GRANDCHILD,
  LIVE_CLI: cli,
  LIVE_EXTENSIONS: EXTENSIONS,
  LIVE_FOREIGN: resolve(here, 'fixtures/live-completion/foreign.mjs'),
  LIVE_NODE: process.execPath,
};

/**
 * A program that is a shell function running a wrapper that does not `exec`: the
 * app's grandchild is the `sleep`, and it is what holds the output for forty seconds.
 * Its pid is written down so that the test can end it, which the script's kill does
 * not reach.
 */
const WRAPPED =
  'liveapp() { sh -c \'sleep 40 & echo $! > "$LIVE_GRANDCHILD"; wait; echo hi\'; echo tail; }';

/**
 * `PROGRAM` with a temporary directory of its own, so that a test can say what a
 * tab left in it: the query writes the answer to a file there (SIG-864).
 */
function withTemp(name: string): { program: string; temp: string } {
  const temp = join(dir, name);
  mkdirSync(temp);
  return { program: `export TMPDIR='${temp}'; ${PROGRAM}`, temp };
}

/** Ends the grandchild a test left running, and the pid file with it. */
afterEach(() => {
  if (existsSync(GRANDCHILD)) {
    try {
      process.kill(Number(readFileSync(GRANDCHILD, 'utf8')), 'SIGKILL');
    } catch {
      // already gone, which is the other way this ends
    }
    rmSync(GRANDCHILD, { force: true });
  }
});

/**
 * What a case of the bash block is given, which is what `tab()` itself waits (SIG-1208). A `tab()`
 * starts a Git Bash on Windows and a node for each line it asks about, and `spawnSync()` holds
 * the thread for all of it: vitest cannot end a case early, it can only mark it failed once the
 * spawn returns. So a limit under what `tab()` waits says that the runner stalled and nothing about
 * the case, and 10 s was that.
 *
 * Read from the logs of the 1,734 Windows jobs that ran this file between 2026-12-09 and
 * 2026-12-14 (UTC): 569 on node 22, 578 on node 24, 587 on node 26. A case without a limit of its
 * own is at its median 0.3 to 2.3 s and at its p99 0.6 to 3.9 s (the first, 3.7 s; a long answer,
 * 3.9 s). The cases that wait on a timer, and the list of 20,000, read up to 8.5 s (they had 40 s of
 * their own until SIG-1212, below), and the list's own bound is 15 s. A stall is a few slow spawns in a block that is
 * otherwise at its usual, and the two blocks before it, which spawn no shell, never read over 1.3 s
 * in any of the slow jobs. 15 jobs had a case at 5 s or more (3 on node 22, 6 on node 24, 6 on
 * node 26, so it is not a node 22 matter), and five failed, three ways (a sixth was cancelled in
 * the third):
 *
 * - at vitest's 10 s, in three jobs, one on each node, the case ending at 10.2 s to 23.2 s; a
 *   fourth, on node 22, passed one at 9.8 s;
 * - `spawnSync ... bash.EXE ETIMEDOUT`, once: `tab()`'s own 60 s, on a runner that was slow
 *   throughout (the file took 135 s where its median is 32 s);
 * - `bash.exe: *** fatal error - add_item ("\\??\\C:\\Program Files\\Git", "/", ...) failed`,
 *   from Git Bash itself after 15 s, for six cases in a row in one job and, by the same times,
 *   seven in a cancelled one. That is a shell that did not start, not a case that was slow,
 *   and no number here is for it: it is started again (SIG-1212, below).
 *
 * The slowest case of the first kind is 23.2 s, so three times it is 70 s. The bound is one
 * constant for the describe and for what `tab()` waits, so a limit above the spawn would never
 * be the one to fire. It was 60 s, 2.6 times that stall: a stall that ends is a pass, and a hang
 * fails with the spawn's own error (a runner slow throughout read 99.7 s for the 60 s bound, so
 * the bound is not exact there either). A hang now takes 152 s a case to fail, where it took
 * 60 s. SIG-1234 raised it to `BASH_BOUND`, 152 s. Two cases call `tab()` twice and so
 * can wait longer; they read 4.3 s and 2.1 s at the slowest. The two POSIX-only cases that set a
 * limit of their own keep it, and the one hook is left at 10 s: the one time it timed out was
 * after `tab()`'s bound on the runner that was slow throughout.
 *
 * A shell that did not start is started again (SIG-1212), by `spawnBashSync()`: for that line on
 * stderr with a non-zero exit and for nothing else, and the bound is the whole call, the retries
 * in it, so what is left of it is all a retry is given. A crashed attempt is 15.1 s to 15.9 s in
 * the logs (the 15.1 s rows above are mostly this kind), call it 16 s. SIG-1212 allowed two more
 * starts, about 48 s. That ends inside the outage run 49436891170 recorded (SIG-1234, PR #1134,
 * node 26). Each failed case logged three crashes, 15.1 s to 15.3 s. The next case in this file
 * took 15,981 ms and passed, which is one crash and an answer; a pass records no attempts, so
 * that crash is not in the log. Five starts cover that window with no margin. The three jobs
 * SIG-1212 recorded made a file 75 s to 107 s longer than its median, and a 75 s outage needs
 * six. A call rides out L seconds with `ceil(L / 15.1) + 1` starts. 107 s is 9, and 152 s holds
 * eight crashes plus the slowest stalled answer (8 * 16 s + 23.2 s is 151.2 s). The budget:
 *
 * - one retry: 16 s and the answer -- 17 s at the median, and 39.2 s with the 23.2 s stall.
 * - two retries: 32 s and the answer -- 55.2 s with that stall, and 40.5 s with the slowest of
 *   the cases that wait on a timer (8.5 s). Over the 40 s those four cases had, which is why
 *   they take the describe's bound and not a number of their own.
 * - eight crashes and then an answer: 128 s and the answer -- 151.2 s, 0.8 s under the case's
 *   limit; past it the pass is a vitest timeout. Nine crashes fail the case with every attempt's
 *   stderr, at about 144 s, inside the bound. Each case after that in the file is given one start,
 *   about 16 s, until a start runs (`outage` in `bash.ts`).
 * - a case that calls `tab()` twice, and both calls ride out eight crashes, is over 152 s. That
 *   is a run the retry does not ride out.
 *
 * The `< 30_000`, `< 20_000` and `< 15_000` below are asserted on the attempt that answered
 * (`answered`) and not on the call, because the time before it is a crash and says nothing about a
 * source that never returns or a list that is quadratic. An outage longer than 107 s still fails
 * a case that begins at the start of it.
 */

describe.skipIf(!bash)('in bash', { timeout: BASH_BOUND }, () => {
  const MARK = '@@end@@';

  /** How long the attempt that answered the last `tab()` took, which is not the crashes before it. */
  let answered = 0;

  /** What `COMPREPLY` holds after a tab at the end of each word list. */
  function tab(cases: readonly (readonly string[])[], program = PROGRAM): string[][] {
    const file = join(dir, `drive.${Math.random().toString(36).slice(2)}.bash`);
    writeFileSync(
      file,
      [
        program,
        `source '${script('bash').replaceAll("'", "'\\''")}'`,
        ...cases.flatMap((words) => [
          `COMP_WORDS=(${words.map((word) => `'${word.replaceAll("'", "'\\''")}'`).join(' ')})`,
          `COMP_CWORD=${words.length - 1}`,
          'COMPREPLY=()',
          '_liveapp',
          'if [ ${#COMPREPLY[@]} -gt 0 ]; then printf \'%s\\n\' "${COMPREPLY[@]}"; fi',
          `echo ${MARK}`,
        ]),
      ].join('\n')
    );
    const args = ['-u', file];
    const ran = spawnBashSync(bash!, args, {
      env: ENV,
      stdio: ['ignore', 'pipe', 'pipe'],
      // a script with no bound of its own would wait on a hung app for as long as it
      // runs, which here is a failure rather than a worker that never comes back. It is the
      // bound of the whole call, a Git Bash that did not start (SIG-1212, SIG-1234) included
      timeout: BASH_BOUND,
    });
    if (ran.error !== undefined || ran.status !== 0) {
      throw bashError(bash!, args, ran);
    }
    answered = ran.attempts.at(-1)!.ms;
    const out = ran.stdout;
    return (
      out
        .split(`${MARK}\n`)
        .slice(0, cases.length)
        // the last piece of a split is what follows the final newline, and an empty candidate
        // is a line of its own: a placeholder that kept files away must not read as nothing
        .map((piece) => piece.split('\n').slice(0, -1))
    );
  }

  it('should offer what the app says at a sourced argument, quoted to be typed', () => {
    expect(tab([['liveapp', 'get', '']])).toEqual([['alpha', 'beta', 'gamma', 'two\\ words']]);
  });

  it('should narrow what the app says by what is typed', () => {
    expect(tab([['liveapp', 'get', 'b']])).toEqual([['beta']]);
  });

  it("should offer an option's source after it, and after its =", () => {
    expect(
      tab([
        ['liveapp', 'get', '--zone', ''],
        ['liveapp', 'get', '--zone=w'],
      ])
    ).toEqual([['east', 'west'], ['west']]);
  });

  it('should ask the app which positional the cursor is at, and offer the baked-in list where it has no source', () => {
    expect(
      tab([
        ['liveapp', 'pair', 'one', ''],
        ['liveapp', 'pair', ''],
      ])
    ).toEqual([
      ['s1', 's2'],
      ['one', 'two'],
    ]);
  });

  it('should offer a source narrowed to its choices, and the choices where it fails', () => {
    expect(
      tab([
        ['liveapp', 'narrow', ''],
        ['liveapp', 'fallback', ''],
      ])
    ).toEqual([
      ['c', 'a'],
      ['q', 'r'],
    ]);
  });

  it('should offer nothing from a source that throws, or that never answers, and carry on', () => {
    expect(
      tab([
        ['liveapp', 'boom', ''],
        ['liveapp', 'hang', ''],
        ['liveapp', 'plain', ''],
      ])
    ).toEqual([[], [], ['x', 'y']]);
  });

  it('should offer nothing where the app cannot be run', () => {
    // the one thing left out is the function that stands in for the program
    expect(tab([['liveapp', 'get', '']], ':')).toEqual([[]]);
  });

  it('should add nothing for an answer with nothing in it, or nothing that matches, which -o default makes files', () => {
    // an empty COMPREPLY is how bash 3.2 says "offer files": the script registers `-o default`,
    // and a script that added a placeholder to keep files away would insert it. The same
    // answer a baked-in list that matches nothing gives
    expect(
      tab([
        ['liveapp', 'empty', ''],
        ['liveapp', 'get', 'zzz'],
        ['liveapp', 'narrow', 'zzz'],
      ])
    ).toEqual([[], [], []]);
    expect(readFileSync(script('bash'), 'utf8')).toContain('complete -o default -F');
  });

  it('should take a description off a value, and offer the value alone', () => {
    expect(tab([['liveapp', 'described', '']])).toEqual([
      ['bare', 'web-1', 'a:b\\\\c', 'multi', 'blank'],
    ]);
    expect(tab([['liveapp', 'described', 'w']])).toEqual([['web-1']]);
  });

  it('should give up on a source that blocks the thread, which only the script can bound', () => {
    expect(
      tab([
        ['liveapp', 'block', ''],
        ['liveapp', 'plain', ''],
      ])
    ).toEqual([[], ['x', 'y']]);
    // an upper bound: the source never returns, so only the kill ends it
    expect(answered).toBeLessThan(30_000);
  });

  it('should give up on an app that is slow to start, and carry on', () => {
    // the program is a function that does not answer, and the child it starts is the
    // thing that has to be ended with it
    expect(tab([['liveapp', 'get', '']], 'liveapp() { sleep 120; }')).toEqual([[]]);
    expect(answered).toBeLessThan(30_000);
  });

  it.skipIf(process.platform === 'win32')(
    'should not wait for a descendant that holds the output past the kill (SIG-864)',
    () => {
      // the tab used to last as long as the `sleep` did, because it held the pipe
      // `$(...)` was reading: forty seconds here
      expect(tab([['liveapp', 'get', '']], WRAPPED)).toEqual([[]]);
      expect(answered).toBeLessThan(20_000);
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should ask the app under noclobber and over aliases of cat, rm and mktemp',
    () => {
      // the file exists before the app writes to it, which noclobber refuses to redirect onto,
      // and an alias is expanded where the function is defined, which is when the script is sourced
      const program =
        "shopt -s expand_aliases; set -o noclobber; alias cat='cat -n' rm='rm -i' mktemp='mktemp -q'; " +
        PROGRAM;
      expect(tab([['liveapp', 'get', '']], program)).toEqual([
        ['alpha', 'beta', 'gamma', 'two\\ words'],
      ]);
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should leave no file behind, for an answer or for a kill',
    () => {
      const { program, temp } = withTemp('bash-temp');
      expect(tab([['liveapp', 'get', '']], program)[0]).toHaveLength(4);
      expect(tab([['liveapp', 'hang', '']], program)).toEqual([[]]);
      expect(readdirSync(temp)).toEqual([]);
    },
    60_000
  );

  it('should end an app that ignores TERM, which is why the kill is not a TERM', () => {
    expect(tab([['liveapp', 'get', '']], "liveapp() { trap '' TERM; sleep 120; }")).toEqual([[]]);
    expect(answered).toBeLessThan(30_000);
  });

  it('should take a list of 20,000 in linear time', () => {
    // each value is one call to the function that quotes it, and bash 3.2 copied the
    // caller's whole argument list for every one of them: this took 40 seconds
    const [offered] = tab([['liveapp', 'huge', '']]);
    expect(offered).toHaveLength(20_000);
    expect(offered!.at(-1)).toBe('value-number-19999');
    // a bound with its headroom written down (SIG-1144): the whole tab, shell start
    // included, took 1.3 to 2.3 s at a load average of 41 to 49 on a Mac running bash
    // 3.2, which is where the quadratic read 40 s. So this is 6.5 times what a loaded
    // machine reads and the quadratic is 2.7 times over it; a ratio would need a second
    // spawn per sample, and a wider bound would have the quadratic nearer to it
    expect(answered).toBeLessThan(15_000);
  });

  it('should ignore what a source printed, and take only the answer', () => {
    expect(tab([['liveapp', 'noisy', '']])).toEqual([['real']]);
  });

  it('should start the answer at the last marker, whatever a source printed', () => {
    expect(tab([['liveapp', 'marked', '']])).toEqual([['x', 'after']]);
  });

  it('should take a long answer whole', () => {
    const [offered] = tab([['liveapp', 'huge', 'value-number-1999']]);
    expect(offered).toEqual([
      'value-number-1999',
      ...Array.from({ length: 10 }, (_, i) => `value-number-1999${i}`),
    ]);
  });

  it('should take no answer from an app whose own completion command printed something', () => {
    const foreign = 'liveapp() { "$LIVE_NODE" "$LIVE_FOREIGN" "$@"; }';
    expect(tab([['liveapp', 'get', '']], foreign)).toEqual([[]]);
  });

  it('should offer the baked-in choices where the app cannot be run', () => {
    expect(tab([['liveapp', 'narrow', '']], ':')).toEqual([['a', 'b', 'c']]);
  });

  it('should offer what was baked in at a slot with no source', () => {
    expect(tab([['liveapp', 'get', '--plain', '']])).toEqual([['x', 'y']]);
  });

  it('should list a mounted extension at the root from the script alone (SIG-1026)', () => {
    // the program is not run: an extension's name is baked in, as it was before
    expect(tab([['liveapp', 'dep']], ':')).toEqual([['deploy']]);
  });

  it('should ask the app for every level under a mounted sigil extension (SIG-1026)', () => {
    expect(
      tab([
        ['liveapp', 'deploy', ''],
        ['liveapp', 'deploy', 'u'],
        ['liveapp', 'deploy', 'up', ''],
        ['liveapp', 'deploy', 'up', '--f'],
        ['liveapp', 'deploy', 'down', ''],
      ])
    ).toEqual([['down', 'up'], ['up'], ['prod', 'stage'], ['--force'], ['n1', 'n2']]);
  });

  it("should ask the app for an extension's option values, after the option and after its =", () => {
    expect(
      tab([
        ['liveapp', 'deploy', '--target', ''],
        ['liveapp', 'deploy', 'up', '--target', 'b'],
        ['liveapp', 'deploy', '--target=b'],
        ['liveapp', 'deploy', 'up', '--target='],
      ])
    ).toEqual([['alpha', 'beta'], ['beta'], ['beta'], ['alpha', 'beta']]);
  });

  it('should offer nothing from the script inside an extension the app cannot answer for (SIG-1026)', () => {
    // the app cannot be run, so nothing of the extension is known: what is left is
    // an empty COMPREPLY, which -o default makes files, and not the host's own
    expect(
      tab(
        [
          ['liveapp', 'deploy', ''],
          ['liveapp', 'deploy', '--'],
          ['liveapp', 'deploy', 'up', ''],
        ],
        ':'
      )
    ).toEqual([[], [], []]);
  });

  it('should complete nothing inside an extension that cannot be loaded, and a node program has nothing below its name', () => {
    expect(
      tab([
        ['liveapp', 'broken', ''],
        ['liveapp', 'broken', '--'],
        ['liveapp', 'tool', ''],
      ])
    ).toEqual([[], [], []]);
  });

  it("should leave the app's own commands to the script, with an extension mounted beside them", () => {
    expect(tab([['liveapp', 'plain', '']], ':')).toEqual([['x', 'y']]);
  });

  it('should not end a shell that has errexit set when the app cannot answer', () => {
    // an unguarded non-zero status from the query ended an interactive bash under `set -e`
    expect(
      tab(
        [
          ['liveapp', 'broken', ''],
          ['liveapp', 'deploy', 'up', ''],
        ],
        `set -e; ${PROGRAM}`
      )
    ).toEqual([[], ['prod', 'stage']]);
    expect(tab([['liveapp', 'deploy', '']], 'set -e; :')).toEqual([[]]);
  });
});

describe.skipIf(!zsh)('in zsh', () => {
  /** What the completion builtins were handed for one line. */
  function tab(words: readonly string[], program = PROGRAM): string[] {
    const file = join(dir, `drive.${Math.random().toString(36).slice(2)}.zsh`);
    writeFileSync(
      file,
      [
        program,
        'compdef() { return 0 }',
        'compset() { print -r -- "call:compset $*"; return 0 }',
        // `_describe` is how every candidate reaches the shell, baked in or live, so a
        // stub that filters by what is typed as zsh's matcher does is what makes "nothing
        // matches" reachable: it is a failure, and the caller goes on to files
        '_describe() {',
        '  local name=${@[-1]} tag=${@[-3]} label=cand',
        '  local -a vals',
        '  eval "vals=(\\"\\${${name}[@]}\\")"',
        '  local v prefix=${words[CURRENT]#*=} n=0',
        '  [[ ${words[CURRENT]} == -*=* ]] || prefix=${words[CURRENT]}',
        '  [[ $tag == values ]] || label="cand[$tag]"',
        '  for v in "${vals[@]}"; do',
        '    [[ $v == $prefix* ]] || continue',
        '    print -r -- "$label:$v"; n=$((n + 1))',
        '  done',
        '  (( n )) && return 0',
        '  return 1',
        '}',
        "_files() { print -r -- 'call:files'; return 0 }",
        `source '${script('zsh').replaceAll("'", "'\\''")}'`,
        `typeset -g -a words=(${words.map((word) => `'${word.replaceAll("'", "'\\''")}'`).join(' ')})`,
        'typeset -g -i CURRENT=${#words[@]}',
        '_liveapp || true',
      ].join('\n')
    );
    return execFileSync(zsh!, ['-f', file], { encoding: 'utf8', env: ENV, timeout: 60_000 })
      .split('\n')
      .filter((line) => line !== '');
  }

  it('should offer what the app says at a sourced argument', () => {
    expect(tab(['liveapp', 'get', ''])).toEqual([
      'cand:alpha',
      'cand:beta',
      'cand:gamma',
      'cand:two words',
    ]);
  });

  it("should offer an option's source after it, and after its = with the prefix taken off", () => {
    expect(tab(['liveapp', 'get', '--zone', ''])).toEqual(['cand:east', 'cand:west']);
    expect(tab(['liveapp', 'get', '--zone=w'])).toEqual(['call:compset -p 7', 'cand:west']);
  });

  it('should ask the app which positional the cursor is at, and offer the baked-in list where it has no source', () => {
    expect(tab(['liveapp', 'pair', 'one', ''])).toEqual(['cand:s1', 'cand:s2']);
    expect(tab(['liveapp', 'pair', ''])).toEqual(['cand:one', 'cand:two']);
  });

  it('should offer a source narrowed to its choices, and the choices where it fails', () => {
    expect(tab(['liveapp', 'narrow', ''])).toEqual(['cand:c', 'cand:a']);
    expect(tab(['liveapp', 'fallback', ''])).toEqual(['cand:q', 'cand:r']);
  });

  it('should offer nothing from a source that throws, or that never answers, and carry on', () => {
    expect(tab(['liveapp', 'boom', ''])).toEqual(['call:files']);
    expect(tab(['liveapp', 'hang', ''])).toEqual(['call:files']);
  });

  it('should ignore what a source printed, and take only the answer', () => {
    expect(tab(['liveapp', 'noisy', ''])).toEqual(['cand:real']);
  });

  it('should start the answer at the last marker, whatever a source printed', () => {
    expect(tab(['liveapp', 'marked', ''])).toEqual(['cand:x', 'cand:after']);
  });

  it('should take a long answer whole', () => {
    const offered = tab(['liveapp', 'huge', '']);
    expect(offered).toHaveLength(20_000);
    expect(offered.at(-1)).toBe('cand:value-number-19999');
  });

  it('should send a live value through _describe, so it follows the values tag like a baked-in one', () => {
    // the stub labels any other tag and defines no `compadd`, so a live value that went
    // through one would be a command not found
    expect(tab(['liveapp', 'get', ''])).not.toContainEqual(expect.stringContaining('cand['));
    const text = readFileSync(script('zsh'), 'utf8');
    // the tag defaults to `values`, and an extension's options ask for `options`
    expect(text).toContain('_describe -t ${2:-values} ${3:-value} pairs');
  });

  it('should offer a description beside its value, with the value escaped as _describe reads it', () => {
    // `a:b\c` is `a\:b\\c` to _describe, which splits at the first colon that is not
    // escaped; the description is everything after it, whatever it holds
    expect(tab(['liveapp', 'described', ''])).toEqual([
      'cand:bare',
      'cand:web-1:us-east1-b RUNNING',
      'cand:a\\:b\\\\c:has: colons and \\ a backslash',
      'cand:multi:two lines here',
      'cand:blank',
    ]);
  });

  it('should offer files for an answer with nothing in it, or nothing that matches what is typed', () => {
    // which is what a baked-in list that matches nothing does, and what bash does
    expect(tab(['liveapp', 'empty', ''])).toEqual(['call:files']);
    expect(tab(['liveapp', 'get', 'zzz'])).toEqual(['call:files']);
    expect(tab(['liveapp', 'get', '--zone', 'zzz'])).toEqual(['call:files']);
    expect(tab(['liveapp', 'get', '--zone=zzz'])).toEqual(['call:compset -p 7', 'call:files']);
    // and not the baked-in choices, which the app's answer replaced
    expect(tab(['liveapp', 'narrow', 'zzz'])).toEqual(['call:files']);
  });

  it('should give up on a source that blocks the thread, which only the script can bound', () => {
    const started = performance.now();
    expect(tab(['liveapp', 'block', ''])).toEqual(['call:files']);
    expect(performance.now() - started).toBeLessThan(30_000);
  }, 40_000);

  it.skipIf(process.platform === 'win32')(
    'should not wait for a descendant that holds the output past the kill (SIG-864)',
    () => {
      const started = performance.now();
      expect(tab(['liveapp', 'get', ''], WRAPPED)).toEqual(['call:files']);
      expect(performance.now() - started).toBeLessThan(20_000);
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should ask the app under noclobber and over aliases of cat, rm and mktemp',
    () => {
      const program =
        "setopt noclobber; alias cat='cat -n' rm='rm -i' mktemp='mktemp -q'; " + PROGRAM;
      expect(tab(['liveapp', 'get', ''], program)).toHaveLength(4);
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should leave no file behind, for an answer or for a kill',
    () => {
      const { program, temp } = withTemp('zsh-temp');
      expect(tab(['liveapp', 'get', ''], program)).toHaveLength(4);
      expect(tab(['liveapp', 'hang', ''], program)).toEqual(['call:files']);
      expect(readdirSync(temp)).toEqual([]);
    },
    60_000
  );

  it('should end an app that ignores TERM', () => {
    const started = performance.now();
    expect(tab(['liveapp', 'get', ''], "liveapp() { trap '' TERM; sleep 120; }")).toEqual([
      'call:files',
    ]);
    expect(performance.now() - started).toBeLessThan(30_000);
  }, 40_000);

  it('should give up on an app that is slow to start, and carry on', () => {
    const started = performance.now();
    expect(tab(['liveapp', 'get', ''], 'liveapp() { sleep 120; }')).toEqual(['call:files']);
    expect(performance.now() - started).toBeLessThan(30_000);
  }, 40_000);

  it('should take no answer from an app whose own completion command printed something', () => {
    const foreign = 'liveapp() { "$LIVE_NODE" "$LIVE_FOREIGN" "$@"; }';
    expect(tab(['liveapp', 'get', ''], foreign)).toEqual(['call:files']);
  });

  it('should offer the baked-in choices where the app cannot be run', () => {
    expect(tab(['liveapp', 'narrow', ''], ':')).toEqual(['cand:a', 'cand:b', 'cand:c']);
  });

  it('should offer files where the app cannot be run', () => {
    expect(tab(['liveapp', 'get', ''], ':')).toEqual(['call:files']);
  });

  it('should list a mounted extension at the root from the script alone (SIG-1026)', () => {
    expect(tab(['liveapp', 'dep'], ':')).toEqual(['cand[commands]:deploy:Deploy things']);
  });

  it('should ask the app for every level under a mounted sigil extension (SIG-1026)', () => {
    expect(tab(['liveapp', 'deploy', ''])).toEqual(['cand:down', 'cand:up:Bring it up']);
    expect(tab(['liveapp', 'deploy', 'u'])).toEqual(['cand:up:Bring it up']);
    expect(tab(['liveapp', 'deploy', 'up', ''])).toEqual(['cand:prod', 'cand:stage']);
    // an option is of the `options` tag, as a baked-in one is; the rest are `values`
    expect(tab(['liveapp', 'deploy', 'up', '--f'])).toEqual(['cand[options]:--force:Do it anyway']);
    expect(tab(['liveapp', 'deploy', 'down', ''])).toEqual(['cand:n1', 'cand:n2']);
  });

  it("should ask the app for an extension's option values, after the option and after its =", () => {
    expect(tab(['liveapp', 'deploy', '--target', ''])).toEqual(['cand:alpha', 'cand:beta']);
    expect(tab(['liveapp', 'deploy', 'up', '--target', 'b'])).toEqual(['cand:beta']);
    expect(tab(['liveapp', 'deploy', '--target=b'])).toEqual(['call:compset -p 9', 'cand:beta']);
  });

  it("should offer files, and none of the host's own, inside an extension the app cannot answer for (SIG-1026)", () => {
    expect(tab(['liveapp', 'deploy', ''], ':')).toEqual(['call:files']);
    expect(tab(['liveapp', 'deploy', '--'], ':')).toEqual(['call:files']);
    expect(tab(['liveapp', 'deploy', 'up', ''], ':')).toEqual(['call:files']);
  });

  it('should complete nothing inside an extension that cannot be loaded, and a node program has nothing below its name', () => {
    expect(tab(['liveapp', 'broken', ''])).toEqual(['call:files']);
    expect(tab(['liveapp', 'tool', ''])).toEqual(['call:files']);
  });

  it("should leave the app's own commands to the script, with an extension mounted beside them", () => {
    expect(tab(['liveapp', 'plain', ''], ':')).toEqual(['cand:x', 'cand:y']);
  });
});
