import { run } from './spawned.ts';
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * What an app that mounts extensions does as a **process**, which the suite in
 * `packages/sigil` cannot see from inside one: the exit code a mounted program ends the
 * host with, the signal it dies of, and the bytes it writes -- all of it through
 * `demos/extensions/01-host.js`, which mounts one extension of each kind.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const host = resolve(root, 'demos/extensions/01-host.js');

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
