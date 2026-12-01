import { whichSync } from '@ttylabs/sigil/which';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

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
const ENV = {
  ...process.env,
  LIVE_CLI: cli,
  LIVE_FOREIGN: resolve(here, 'fixtures/live-completion/foreign.mjs'),
  LIVE_NODE: process.execPath,
};

describe.skipIf(!bash)('in bash', () => {
  const MARK = '@@end@@';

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
    const out = execFileSync(bash!, ['-u', file], {
      encoding: 'utf8',
      env: ENV,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return out
      .split(`${MARK}\n`)
      .slice(0, cases.length)
      .map((piece) => piece.split('\n').filter((line) => line !== ''));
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
        'compadd() { shift; local v; for v in "$@"; do print -r -- "live:$v"; done; return 0 }',
        '_describe() {',
        '  local name=${@[-1]}',
        '  local -a vals',
        '  eval "vals=(\\"\\${${name}[@]}\\")"',
        '  local v',
        '  for v in "${vals[@]}"; do print -r -- "cand:$v"; done',
        '  return 0',
        '}',
        "_files() { print -r -- 'call:files'; return 0 }",
        `source '${script('zsh').replaceAll("'", "'\\''")}'`,
        `typeset -g -a words=(${words.map((word) => `'${word.replaceAll("'", "'\\''")}'`).join(' ')})`,
        'typeset -g -i CURRENT=${#words[@]}',
        '_liveapp || true',
      ].join('\n')
    );
    return execFileSync(zsh!, ['-f', file], { encoding: 'utf8', env: ENV })
      .split('\n')
      .filter((line) => line !== '');
  }

  it('should offer what the app says at a sourced argument', () => {
    expect(tab(['liveapp', 'get', ''])).toEqual([
      'live:alpha',
      'live:beta',
      'live:gamma',
      'live:two words',
    ]);
  });

  it("should offer an option's source after it, and after its = with the prefix taken off", () => {
    expect(tab(['liveapp', 'get', '--zone', ''])).toEqual(['live:east', 'live:west']);
    expect(tab(['liveapp', 'get', '--zone=w'])).toEqual([
      'call:compset -p 7',
      'live:east',
      'live:west',
    ]);
  });

  it('should ask the app which positional the cursor is at, and offer the baked-in list where it has no source', () => {
    expect(tab(['liveapp', 'pair', 'one', ''])).toEqual(['live:s1', 'live:s2']);
    expect(tab(['liveapp', 'pair', ''])).toEqual(['cand:one', 'cand:two']);
  });

  it('should offer a source narrowed to its choices, and the choices where it fails', () => {
    expect(tab(['liveapp', 'narrow', ''])).toEqual(['live:c', 'live:a']);
    expect(tab(['liveapp', 'fallback', ''])).toEqual(['live:q', 'live:r']);
  });

  it('should offer nothing from a source that throws, or that never answers, and carry on', () => {
    expect(tab(['liveapp', 'boom', ''])).toEqual(['call:files']);
    expect(tab(['liveapp', 'hang', ''])).toEqual(['call:files']);
  });

  it('should ignore what a source printed, and take only the answer', () => {
    expect(tab(['liveapp', 'noisy', ''])).toEqual(['live:real']);
  });

  it('should start the answer at the last marker, whatever a source printed', () => {
    expect(tab(['liveapp', 'marked', ''])).toEqual(['live:x', 'live:after']);
  });

  it('should take a long answer whole', () => {
    const offered = tab(['liveapp', 'huge', '']);
    expect(offered).toHaveLength(20_000);
    expect(offered.at(-1)).toBe('live:value-number-19999');
  });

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
});
