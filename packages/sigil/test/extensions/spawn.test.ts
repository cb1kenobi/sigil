import { readExtension } from '../../src/extensions/manifest.js';
import { runProgram } from '../../src/extensions/spawn.js';
import { main } from '../../src/index.js';
import { isCLIError } from '../../src/util/cli-error.js';
import { twoTurns } from '../turns.js';
import { until } from '../until.js';
import { tree } from './fixtures.js';
import { chmodSync, existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  // what a spawned child set is the process's, and the next test starts clean
  process.exitCode = undefined;
  vi.restoreAllMocks();
});

/** A Node program that records its own arguments, where the first one says, and exits as asked. */
const RECORD = `
import { writeFileSync } from 'node:fs';
const [out, code, ...rest] = process.argv.slice(2);
writeFileSync(out, JSON.stringify({ rest, argv0: process.argv0 }));
process.exit(Number(code));
`;

/** Mounts one program in a host and runs argv through it. */
async function run(program: string, argv: string[], extra: object = {}): Promise<void> {
  await main({
    argv,
    schema: { extensions: { tool: { path: program, ...extra } }, name: 'host' },
    settings: { errorHandler: false },
  });
}

describe('a Node program', () => {
  it('should be handed the rest of argv as it was typed, flags the host knows included', async () => {
    const dir = tree('node-argv', { 'tool.mjs': RECORD });
    const out = join(dir, 'out.json');
    const typed = ['--help', '-h', '--version', '-q', '--foo=bar', '--', '-x', 'a b', ''];

    await run(join(dir, 'tool.mjs'), ['tool', out, '0', ...typed]);

    expect(JSON.parse(readFileSync(out, 'utf8')).rest).toStrictEqual(typed);
    expect(process.exitCode).toBeUndefined();
  });

  it('should run under the interpreter this is running under', async () => {
    const dir = tree('node-interpreter', { 'tool.mjs': RECORD });
    const out = join(dir, 'out.json');

    await run(join(dir, 'tool.mjs'), ['tool', out, '0']);

    expect(JSON.parse(readFileSync(out, 'utf8')).argv0).toBe(process.execPath);
  });

  it('should become the child’s exit code', async () => {
    const dir = tree('node-exit', { 'tool.mjs': RECORD });

    await run(join(dir, 'tool.mjs'), ['tool', join(dir, 'out.json'), '3']);

    expect(process.exitCode).toBe(3);
  });

  it('should run a package bin the same way', async () => {
    const dir = tree('node-bin', {
      'bin/cli.mjs': RECORD,
      'package.json': { bin: { cli: './bin/cli.mjs' }, name: 'cli' },
    });
    const out = join(dir, 'out.json');

    await main({
      argv: ['cli', out, '0', '--help'],
      schema: { extensions: { cli: dir }, name: 'host' },
      settings: { errorHandler: false },
    });

    expect(JSON.parse(readFileSync(out, 'utf8')).rest).toStrictEqual(['--help']);
  });

  it.skipIf(process.platform === 'win32')(
    'should run under the node on PATH when this process is a packaged binary, which has no runtime of its own',
    async () => {
      vi.resetModules();
      vi.doMock('../../src/updates/host.js', () => ({ compiledHost: async () => true }));
      const { runProgram: packaged } = await import('../../src/extensions/spawn.js');

      const dir = tree('node-packaged', { 'tool.mjs': RECORD });
      const bin = tree('node-packaged-bin', {});
      symlinkSync(process.execPath, join(bin, 'node'));
      const out = join(dir, 'out.json');
      const path = process.env.PATH;
      process.env.PATH = bin;

      try {
        await packaged(readExtension('tool', { path: join(dir, 'tool.mjs') }), [out, '0']);
      } finally {
        process.env.PATH = path;
        vi.doUnmock('../../src/updates/host.js');
      }

      // `argv0` is what the child was started as: the one on PATH, and not `execPath`
      expect(JSON.parse(readFileSync(out, 'utf8')).argv0).toBe(join(bin, 'node'));
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should say so when it is packaged and there is no node to run it with',
    async () => {
      vi.resetModules();
      vi.doMock('../../src/updates/host.js', () => ({ compiledHost: async () => true }));
      const { runProgram: packaged } = await import('../../src/extensions/spawn.js');
      const dir = tree('node-no-node', { 'tool.mjs': RECORD });
      const path = process.env.PATH;
      process.env.PATH = tree('node-no-node-path', {});

      try {
        await expect(
          packaged(readExtension('tool', { path: join(dir, 'tool.mjs') }), [])
        ).rejects.toThrow(/no Node of its own to run it with, but there is no "node" on PATH/u);
      } finally {
        process.env.PATH = path;
        vi.doUnmock('../../src/updates/host.js');
      }
    }
  );
});

describe('an executable', () => {
  /** A script for the interpreter to run, which does what `RECORD` does. */
  function script(out: string, code: number, ...rest: string[]): string[] {
    return [
      '-e',
      `require('node:fs').writeFileSync(process.argv[1], JSON.stringify(process.argv.slice(2))); process.exit(${code})`,
      out,
      ...rest,
    ];
  }

  it('should be handed the rest of argv as it was typed, and become its exit code', async () => {
    const out = join(tree('exec-argv', {}), 'out.json');
    const typed = ['--help', '-x', '--foo=bar'];

    await run(process.execPath, ['tool', ...script(out, 5, ...typed)]);

    expect(JSON.parse(readFileSync(out, 'utf8'))).toStrictEqual(typed);
    expect(process.exitCode).toBe(5);
  });

  it('should leave the exit code alone when the child succeeds', async () => {
    const out = join(tree('exec-zero', {}), 'out.json');

    await run(process.execPath, ['tool', ...script(out, 0)]);

    expect(existsSync(out)).toBe(true);
    expect(process.exitCode).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')(
    'should say what could not be started, as a CLIError naming the extension',
    async () => {
      const dir = tree('exec-eacces', { tool: '#!/bin/sh\n' });
      chmodSync(join(dir, 'tool'), 0o644);

      const thrown = await run(join(dir, 'tool'), ['tool']).catch((err: unknown) => err);

      expect(isCLIError(thrown)).toBe(true);
      expect((thrown as Error).name).toBe('ExtensionError');
      expect((thrown as Error).message).toMatch(
        /The "tool" extension could not be started: .*EACCES/u
      );
    }
  );
});

describe('the signals around a child', () => {
  // whatever an earlier run left for a late signal is gone before a test counts listeners
  beforeEach(twoTurns);

  /**
   * Waits for a file, which is how a test hears from a child without a stream. It was 400 looks 25 ms
   * apart, a count that load stretches past, and it went on to the assertions when the count ran out
   * and not with the file's name (SIG-1241).
   */
  async function exists(file: string): Promise<void> {
    await until(() => expect(existsSync(file), `${file} was never written`).toBe(true));
  }

  const PARKED = `
    import { existsSync, writeFileSync } from 'node:fs';
    const [dir] = process.argv.slice(2);
    process.on('SIGTERM', () => { writeFileSync(dir + '/term', 'x'); process.exit(0); });
    writeFileSync(dir + '/ready', 'x');
    const timer = setInterval(() => existsSync(dir + '/go') && process.exit(0), 10);
    // a test that failed before it said go leaves no child behind to keep the runner alive
    setTimeout(() => process.exit(0), 30000);
  `;

  it('should ignore SIGINT, and forward SIGTERM and SIGHUP, only while the child runs', async () => {
    const dir = tree('signals', { 'tool.mjs': PARKED });
    const before = {
      SIGHUP: process.listenerCount('SIGHUP'),
      SIGINT: process.listenerCount('SIGINT'),
      SIGTERM: process.listenerCount('SIGTERM'),
    };

    const running = runProgram(readExtension('tool', { path: join(dir, 'tool.mjs') }), [dir]);
    await exists(join(dir, 'ready'));

    expect(process.listenerCount('SIGINT')).toBe(before.SIGINT + 1);
    expect(process.listenerCount('SIGTERM')).toBe(before.SIGTERM + 1);
    expect(process.listenerCount('SIGHUP')).toBe(before.SIGHUP + 1);

    writeFileSync(join(dir, 'go'), 'x');
    await running;
    await twoTurns();

    expect(process.listenerCount('SIGINT')).toBe(before.SIGINT);
    expect(process.listenerCount('SIGTERM')).toBe(before.SIGTERM);
    expect(process.listenerCount('SIGHUP')).toBe(before.SIGHUP);
  });

  // Windows has no SIGTERM to hand on: `kill()` ends the child without asking it
  it.skipIf(process.platform === 'win32')(
    'should hand the child a SIGTERM the parent was sent',
    async () => {
      const dir = tree('signals-forward', { 'tool.mjs': PARKED });
      const known = new Set(process.listeners('SIGTERM'));

      const running = runProgram(readExtension('tool', { path: join(dir, 'tool.mjs') }), [dir]);
      await exists(join(dir, 'ready'));

      // the listener this run added, called as the signal would: emitting it on the
      // process would call every listener the test runner has too
      const mine = process.listeners('SIGTERM').find((listener) => !known.has(listener))!;
      (mine as (signal: string, number: number) => void)('SIGTERM', 15);
      await running;

      expect(existsSync(join(dir, 'term'))).toBe(true);
      expect(process.exitCode).toBeUndefined();
    }
  );

  it('should say so as a CLIError when spawn() refuses the arguments before there is a child', async () => {
    const dir = tree('refused', { 'tool.mjs': 'process.exit(0);' });
    const before = process.listenerCount('SIGTERM');

    // a NUL in an argument is refused by `spawn()` itself, with a throw rather than an event
    const refused = runProgram(readExtension('tool', { path: join(dir, 'tool.mjs') }), ['a\0b']);

    await expect(refused).rejects.toMatchObject({ name: 'ExtensionError' });
    await expect(refused).rejects.toThrow(/could not be started/u);
    expect(process.listenerCount('SIGTERM')).toBe(before);
  });

  it('should take the listeners off when the child could not be started', async () => {
    const before = process.listenerCount('SIGINT');
    const dir = tree('signals-failed', { tool: '' });

    await expect(
      runProgram(readExtension('tool', { path: join(dir, 'tool') }), [])
    ).rejects.toThrow(/could not be started/u);

    expect(process.listenerCount('SIGINT')).toBe(before);
  });
});
