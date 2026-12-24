import { cacheFileName } from '../src/updates/registry.js';
import { cacheResponse, MAX_BODY_BYTES, MAX_CACHE_BYTES } from '../src/updates/worker.js';
import { tempDir } from './temp.js';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const posix = process.platform !== 'win32';
const source = new URL('../src/updates/index.ts', import.meta.url).href;

/** A cache directory and the cache's path in it. */
function setup(): { cacheFile: string; dir: string } {
  const dir = tempDir('sigil-upd-read-');
  return { cacheFile: join(dir, cacheFileName('pkg', 'latest')), dir };
}

/** A fresh cache saying `2.0.0` is out, padded to `bytes`. */
function cacheOf(bytes = 0): string {
  return JSON.stringify({ body: { latest: '2.0.0' }, ts: Date.now() }).padEnd(bytes, ' ');
}

/**
 * Runs `check()` in a process of its own, so that a read that blocks ends with
 * that process killed rather than a test worker hung.
 *
 * The runtime it would spawn a worker with is one that is not there, so nothing
 * is fetched.
 *
 * @param dir - The cache directory.
 * @param options - More `check()` options.
 * @param before - Run in the child before the check.
 * @returns How the child ended and the version it was told.
 */
function read(
  dir: string,
  options: Record<string, unknown> = {},
  before = ''
): { latest?: string; signal: NodeJS.Signals | null; status: number | null; stderr: string } {
  const script = `
    import fs from 'node:fs';
    import { registerHooks, syncBuiltinESMExports } from 'node:module';
    // the sources name each other \`.js\`
    registerHooks({
      resolve(specifier, context, next) {
        return next(
          context.parentURL?.endsWith('.ts') ? specifier.replace(/^(\\..*)\\.js$/, '$1.ts') : specifier,
          context
        );
      },
    });
    process.execPath = ${JSON.stringify(join(dir, 'no-such-runtime'))};
    ${before}
    const { check } = await import(${JSON.stringify(source)});
    const { latest } = await check(${JSON.stringify({
      cacheDir: dir,
      packageName: 'pkg',
      packageVersion: '1.0.0',
      ...options,
    })});
    process.stdout.write(JSON.stringify({ latest }));
  `;
  const { NODE_OPTIONS: _ignored, ...env } = process.env;
  const { signal, status, stderr, stdout } = spawnSync(process.execPath, ['--input-type=module'], {
    encoding: 'utf-8',
    env,
    input: script,
    timeout: 8000,
  });
  return { ...(stdout ? (JSON.parse(stdout) as { latest?: string }) : {}), signal, status, stderr };
}

const ended = { signal: null, status: 0 };

// SIG-1436: `readFileSync()` on whatever was at the cache's name blocked on a
// FIFO and read a link to `/dev/zero` until the process died
describe('an update cache that is not a cache file', () => {
  it.skipIf(!posix).each(['FIFO', 'link to a FIFO'])('should not block on a %s', (kind) => {
    const { cacheFile, dir } = setup();
    const fifo = kind === 'FIFO' ? cacheFile : join(dir, 'fifo');
    expect(spawnSync('mkfifo', [fifo]).status).toBe(0);
    if (fifo !== cacheFile) {
      symlinkSync(fifo, cacheFile);
    }

    expect(read(dir)).toMatchObject(ended);
  });

  // a runtime that exits 0 having written nothing leaves the FIFO where it was
  // for the read that follows a waited-on worker
  it.skipIf(!posix)('should not block on a FIFO there after a waited-on worker', () => {
    const { cacheFile, dir } = setup();
    expect(spawnSync('mkfifo', [cacheFile]).status).toBe(0);

    const result = read(dir, { wait: true }, `process.execPath = 'true';`);

    expect(result).toMatchObject(ended);
    expect(result.latest).toBeUndefined();
  });

  // reading a pipe somebody holds would take what was in it
  it.skipIf(!posix)('should leave what is in a FIFO unread', () => {
    const { cacheFile, dir } = setup();
    expect(spawnSync('mkfifo', [cacheFile]).status).toBe(0);

    const result = read(
      dir,
      {},
      `
        const held = fs.openSync(${JSON.stringify(cacheFile)}, fs.constants.O_RDWR | fs.constants.O_NONBLOCK);
        fs.writeSync(held, 'x');
        // \`EAGAIN\`, and so a failed exit, if the byte has gone
        process.on('exit', () => fs.readSync(held, Buffer.alloc(1)));
      `
    );

    expect(result).toMatchObject(ended);
  });

  it.skipIf(!posix)('should not read a link to an endless file', () => {
    const { cacheFile, dir } = setup();
    symlinkSync('/dev/zero', cacheFile);

    expect(read(dir)).toMatchObject(ended);
  });

  it('should carry on past a directory', () => {
    const { cacheFile, dir } = setup();
    mkdirSync(cacheFile);

    expect(read(dir)).toMatchObject(ended);
  });
});

describe('the size of an update cache', () => {
  // a test each, so that each process has the whole of a test's timeout
  it('should be read up to the bound', () => {
    const { cacheFile, dir } = setup();
    writeFileSync(cacheFile, cacheOf(MAX_CACHE_BYTES));

    expect(read(dir)).toMatchObject({ ...ended, latest: '2.0.0' });
  });

  it('should not be read past the bound', () => {
    const { cacheFile, dir } = setup();
    writeFileSync(cacheFile, cacheOf(MAX_CACHE_BYTES + 1));
    const over = read(dir);
    expect(over).toMatchObject(ended);
    expect(over.latest).toBeUndefined();
  });

  it('should be counted as it is read, not taken from fstat', () => {
    const { cacheFile, dir } = setup();
    writeFileSync(cacheFile, cacheOf(MAX_CACHE_BYTES + 1));

    const result = read(
      dir,
      {},
      `
        const fstat = fs.fstatSync;
        fs.fstatSync = (fd) => Object.assign(fstat(fd), { size: 0 });
        syncBuiltinESMExports();
      `
    );

    expect(result).toMatchObject(ended);
    expect(result.latest).toBeUndefined();
  });

  it('should take the largest body a fetch takes', () => {
    const { cacheFile, dir } = setup();
    const body = { latest: '2.0.0', pad: '' };
    body.pad = 'a'.repeat(MAX_BODY_BYTES - JSON.stringify(body).length);

    cacheResponse(cacheFile, body);

    expect(read(dir)).toMatchObject({ ...ended, latest: '2.0.0' });
  });

  // what is written past the bound is never read, so every run would fetch it
  it('should not be written past the bound', () => {
    const { cacheFile, dir } = setup();

    expect(() => cacheResponse(cacheFile, 'a'.repeat(MAX_CACHE_BYTES))).toThrow(
      `Update check cache exceeded ${MAX_CACHE_BYTES} bytes`
    );

    expect(existsSync(cacheFile)).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe('an ordinary update cache', () => {
  it.skipIf(!posix)('should be read through a link to it', () => {
    const { cacheFile, dir } = setup();
    const target = join(dir, 'target');
    writeFileSync(target, cacheOf());
    symlinkSync(target, cacheFile);

    expect(read(dir)).toMatchObject({ ...ended, latest: '2.0.0' });
  });

  it.skipIf(!posix)('should be read in a linked directory', () => {
    const { cacheFile, dir } = setup();
    writeFileSync(cacheFile, cacheOf());
    const linked = join(tempDir('sigil-upd-linked-'), 'cache');
    symlinkSync(dir, linked);

    expect(read(linked)).toMatchObject({ ...ended, latest: '2.0.0' });
  });
});
