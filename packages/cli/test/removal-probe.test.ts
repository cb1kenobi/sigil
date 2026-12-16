import { copyExecutable, releaseHolders } from '../../sigil/test/executable.ts';
import {
  LINUX as TARGET,
  VERSION,
  archive,
  origin,
  runtimeName,
  sha256,
} from './runtimes-fixture.js';
import { tempDir } from './temp.js';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

// TEMPORARY PROBE (SIG-1161): the Windows distrust() flow, with a running executable
const box = tempDir('sigil-probe-');

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { resolve } = await import('../src/build/runtimes.ts');

afterEach(async () => {
  await releaseHolders(join(box, 'pids.log'));
});

describe.runIf(process.platform === 'win32')('probe: distrust on a running executable', () => {
  it('asks twice and what each costs', async () => {
    const entry = join(box, 'cache', 'sigil/runtimes/node', VERSION);
    const exe = join(entry, runtimeName('node'));

    mkdirSync(entry, { recursive: true });
    copyExecutable(process.execPath, exe);

    const child = spawn(exe, ['-e', 'setTimeout(() => {}, 120000)'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });

    child.unref();
    appendFileSync(join(box, 'pids.log'), `${child.pid}\n`);
    // let it start, so that the image is mapped
    await new Promise((done) => setTimeout(done, 1500));

    const bytes = archive('node', 'REAL');

    origin({ bytes, digest: sha256(bytes) });

    const start = performance.now();
    let told = '';
    const outcome = await resolve('node', VERSION, TARGET, (_v, why, left) => {
      told = `onFetch at ${Math.round(performance.now() - start)} ms, why=${why}, left=${left}`;
    }).then(
      () => 'resolved',
      (error: Error) => `threw ${error.message.slice(0, 120)}`
    );

    console.info(`PROBE ${told}`);
    console.info(
      `PROBE resolve() total ${Math.round(performance.now() - start)} ms, ${outcome}, node ${process.versions.node}`
    );
    expect(existsSync(entry)).toBe(true);
  }, 120_000);
});
