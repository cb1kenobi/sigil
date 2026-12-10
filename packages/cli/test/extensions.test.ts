import { run } from './spawned.ts';
import { inspectExtension } from '@ttylabs/sigil/extensions';
import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * What an app that mounts extensions does as a **process**, which the suite in
 * `packages/sigil` cannot see from inside one: the exit code a mounted program ends the
 * host with, the signal it dies of, and the bytes it writes -- all of it through
 * `demos/extensions/01-host.js`, which mounts one extension of each kind, and `fixtures/native-host.mjs`
 * for the signal tests.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const host = resolve(root, 'demos/extensions/01-host.js');
const nativeHost = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'native-host.mjs');

/**
 * The host's two switches, both taken away unless a test asks for one: `run()` lays its
 * environment over this process's, so a shell that exports either would otherwise reach every
 * test that means to leave it off.
 */
const off = { SIGIL_TEST_FORCE_WIN32: undefined, SIGIL_TEST_SELF_SIGNAL: undefined };

/** Makes the host signal itself while the program runs, and say so once `main()` returns. */
const selfSignal = { ...off, SIGIL_TEST_SELF_SIGNAL: '1' };

/** A program that stays alive for five seconds: well inside the test timeout, so a signal that never arrives fails an assertion rather than the clock. */
const lingers = ['native', '-e', 'setTimeout(() => {}, 5000)'];

describe('an app that mounts extensions', () => {
  it('should tour a sigil app, a Node program and an executable, each answering through the host', async () => {
    const { code, stderr, stdout } = await run(host, root);

    expect(stderr).toBe('');
    expect(code).toBe(0);
    // in order, which is the child's output not overtaking the host's own lines
    const at = ['greeter  ', 'HELLO, WORLD!', 'HELLO, EXTENSION!', '\n2\n'].map((text) =>
      stdout.indexOf(text)
    );
    expect(at.every((index) => index >= 0)).toBe(true);
    expect(at).toStrictEqual([...at].sort((a, b) => a - b));
  });

  it('should list all three in its help, from their manifests', async () => {
    const { stdout } = await run(host, root, ['--help']);

    expect(stdout).toMatch(/^ {2}greeter +A sigil app a host mounts as one of its own commands$/mu);
    expect(stdout).toMatch(/^ {2}hello +A Node program, spawned$/mu);
    expect(stdout).toMatch(/^ {2}node +A native executable, spawned$/mu);
  });

  it('should answer --help for a spawned program with the program’s own, not the host’s', async () => {
    const { stdout } = await run(host, root, ['hello', 'greet', 'there', '--help']);

    expect(stdout).toMatch(/^Usage: hello greet \[options\] <who>$/mu);
    expect(stdout).not.toContain('Usage: host');
  });

  it('should answer a sigil extension’s help as a part of its own tree', async () => {
    const { stdout } = await run(host, root, ['greeter', 'hello', '--help']);

    expect(stdout).toMatch(/^Usage: host greeter hello \[options\] \[who\]$/mu);
  });

  it('should exit with the code of a spawned program', async () => {
    for (const exit of [0, 1, 7]) {
      const { code } = await run(host, root, ['node', '-e', `process.exit(${exit})`]);
      expect(code).toBe(exit);
    }
  });

  it.skipIf(process.platform === 'win32')(
    'should die of the signal that killed the program, which is what a shell reads as its own',
    async () => {
      const { code, signal } = await run(host, root, [
        'node',
        '-e',
        "process.kill(process.pid, 'SIGTERM')",
      ]);

      expect(signal).toBe('SIGTERM');
      expect(code).toBeNull();
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should re-raise the signal a forwarded one killed the program with',
    async () => {
      const { code, signal, stdout } = await run(nativeHost, root, lingers, selfSignal);

      expect(signal).toBe('SIGTERM');
      expect(code).toBeNull();
      // killed by the re-raise, which is before main() could say anything
      expect(stdout).toBe('');
    }
  );

  // on Windows this is the real thing, and the only place it can be: a signal there is
  // `TerminateProcess()`, so a test cannot send one and the host signals itself. Elsewhere
  // the fixture says `win32` to `process.platform`, which `runProgram()` reads, and so reaches the same branch
  it('should end with 128 + n and not re-raise the signal, on Windows, where that would skip the rest of main()', async () => {
    const { code, signal, stdout } = await run(
      nativeHost,
      root,
      lingers,
      process.platform === 'win32' ? selfSignal : { ...selfSignal, SIGIL_TEST_FORCE_WIN32: '1' }
    );

    // a re-raise is `TerminateProcess()` there, which is an exit code of 1 and no line after main()
    expect(stdout).toBe('main finished\n');
    expect(signal).toBeNull();
    expect(code).toBe(128 + constants.signals.SIGTERM);
  });

  it('should pass bytes through untouched, which a child with the terminal can write and a pipe cannot', async () => {
    const bytes = await new Promise<Buffer>((settle, fail) => {
      const chunks: Buffer[] = [];
      const child = spawn(
        process.execPath,
        [host, 'node', '-e', 'process.stdout.write(Buffer.from([0xff, 0xfe, 0x00, 0x80, 0x0a]))'],
        { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] }
      );
      child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.on('error', fail);
      child.on('close', () => settle(Buffer.concat(chunks)));
    });

    expect([...bytes]).toStrictEqual([0xff, 0xfe, 0x00, 0x80, 0x0a]);
  });

  it('should hand an executable its arguments with no shell reading them again', async () => {
    const { stdout } = await run(host, root, [
      'node',
      '-p',
      'process.argv.slice(1).join("|")',
      '$HOME',
      '*',
      'a b',
      '--help',
    ]);

    expect(stdout).toBe('$HOME|*|a b|--help\n');
  });
});

describe('a native binary', () => {
  /**
   * A program that says what it was handed, as JSON, and exits as asked. The `--` ends
   * node's own options, which would otherwise read `--help` and `--version` itself.
   */
  const echo = (code: number): string[] => [
    '-e',
    `process.stdout.write(JSON.stringify(process.argv.slice(1))); process.exit(${code})`,
    '--',
  ];

  it('should be mounted as the executable kind, which is decided from what is on disk', () => {
    expect(inspectExtension(process.execPath)).toMatchObject({
      kind: 'executable',
      program: process.execPath,
    });
  });

  it('should be handed every argument as it was typed, and have its stdout and exit code be the host’s', async () => {
    // what a host's own flags, a shell and a quote would each change if they got a look
    const typed = [
      '--help',
      '-h',
      '--version',
      '--format=json',
      '$HOME',
      '*',
      'a b',
      '',
      '--',
      '-x',
    ];

    const { code, stderr, stdout } = await run(
      nativeHost,
      root,
      ['native', ...echo(7), ...typed],
      off
    );

    expect(JSON.parse(stdout)).toStrictEqual(typed);
    expect(stderr).toBe('');
    expect(code).toBe(7);
  });

  it('should leave the host’s exit code at zero when it succeeds', async () => {
    const { code, stdout } = await run(nativeHost, root, ['native', ...echo(0), 'ok'], off);

    expect(JSON.parse(stdout)).toStrictEqual(['ok']);
    expect(code).toBe(0);
  });
});
