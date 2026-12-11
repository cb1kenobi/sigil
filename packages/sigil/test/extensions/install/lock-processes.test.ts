import { lockPath, withMountLock } from '../../../src/extensions/install/lock.js';
import { dist } from '../../static-graph.js';
import { tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { readRecords, sigilPkg } from './helpers.js';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * The lock across **processes**, which is what it is for.
 *
 * Every other test of it runs in one process, where `Promise.all` can only
 * interleave at an `await`. Here each install is a real `node` of its own,
 * running the built `@ttylabs/sigil/extensions/install`, so the exclusive
 * create is the only thing between them -- and none of them is waited for by a
 * sleep: a child says it is ready by writing a file, and the parent opens a gate
 * by writing another once every child has.
 */

/** A script's, however long a loaded machine takes to start `node`. */
const START = 30_000;

/** What a test is given: the longest it may wait for a child, and then some. */
const TIMEOUT = START + 15_000;

let box: string;
let dir: string;
const children: ChildProcess[] = [];

beforeEach(() => {
  box = tempDir('sigil-ext-lock-proc-');
  dir = join(box, 'extensions');
  mkdirSync(dir, { recursive: true });
});

/** Polls for a condition, with no fixed wait to be wrong about. */
async function until(what: string, ready: () => boolean): Promise<void> {
  const deadline = Date.now() + START;

  while (!ready()) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}`);
    }

    await new Promise((done) => setTimeout(done, 5));
  }
}

/** What a started child ended with. */
interface Ended {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stderr: string;
}

/** Starts `node` on a script, and a promise of how it ended. */
function start(
  script: string,
  args: readonly string[]
): { child: ChildProcess; ended: Promise<Ended> } {
  const file = join(box, `${children.length}-${script.length}.mjs`);

  writeFileSync(file, script);

  const child = spawn(process.execPath, [file, ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';

  children.push(child);
  child.stderr!.setEncoding('utf8');
  child.stderr!.on('data', (chunk: string) => {
    stderr += chunk;
  });

  const ended = new Promise<Ended>((done, fail) => {
    child.once('error', fail);
    child.once('close', (code, signal) => done({ code, signal, stderr }));
  });

  return { child, ended };
}

/** Installs one tarball once the gate is open. */
const INSTALL = `
import { existsSync, writeFileSync } from 'node:fs';
const [module, dir, tarball, ready, gate] = process.argv.slice(2);
const { installExtension } = await import(module);

writeFileSync(ready, '');
while (!existsSync(gate)) {
  await new Promise((done) => setTimeout(done, 2));
}
await installExtension(tarball, { dir });
`;

/** Takes the lock the way the installer does (a pid and a token), tells the parent, and never lets go. */
const HOLD = `
import { closeSync, openSync, writeFileSync, writeSync } from 'node:fs';
const [lock, ready] = process.argv.slice(2);
const fd = openSync(lock, 'wx');

writeSync(fd, process.pid + ':held-until-killed');
closeSync(fd);
writeFileSync(ready, '');
setInterval(() => {}, 1_000_000);
`;

/** A child still running when a test ends is killed, so a failure does not leave one. */
afterEach(() => {
  for (const child of children.splice(0)) {
    child.kill('SIGKILL');
  }
});

describe('installs of one mount from separate processes', () => {
  it(
    'should leave the record naming a directory that is there, whichever process wins',
    async () => {
      const versions = ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '2.0.0'];
      const gate = join(box, 'gate');
      const module = pathToFileURL(join(dist, 'extensions', 'install.mjs')).href;
      const runs = versions.map((version) => {
        const tarball = join(box, `deploy-${version}.tgz`);
        const ready = join(box, `ready-${version}`);

        writeFileSync(tarball, tgz(sigilPkg('deploy', version)));

        return { ready, ...start(INSTALL, [module, dir, tarball, ready, gate]) };
      });

      await until('every install to be ready', () => runs.every((run) => existsSync(run.ready)));
      // every child is in its loop: they leave it together
      writeFileSync(gate, '');

      for (const { code, stderr } of await Promise.all(runs.map((run) => run.ended))) {
        expect(stderr).toBe('');
        expect(code).toBe(0);
      }

      const record = readRecords(dir).deploy!;
      const mount = join(dir, 'deploy');

      expect(versions).toContain(record.version);
      expect(existsSync(join(mount, record.path as string, 'package.json'))).toBe(true);
      expect(readdirSync(mount).sort()).toEqual(['extension.json', record.path as string].sort());
      // no lock is left behind, and no `.partial-*` either
      expect(readdirSync(dir)).toEqual(['deploy']);
    },
    TIMEOUT
  );
});

describe('a holder that was killed', () => {
  it(
    'should be taken over at once, and not when its lock is 30 seconds old',
    async () => {
      const file = lockPath(dir, 'deploy');
      const ready = join(box, 'held');
      const { child, ended } = start(HOLD, [file, ready]);

      await until('the holder to take the lock', () => existsSync(ready));
      expect(existsSync(file)).toBe(true);
      child.kill('SIGKILL');
      await ended;
      // the lock is a second old: only the process being gone says it is abandoned
      // (a wait of a few seconds is a fraction of the 30 the age rule would take)
      await expect(withMountLock(dir, 'deploy', () => 'ran', { wait: 5000 })).resolves.toBe('ran');
      expect(existsSync(file)).toBe(false);
    },
    TIMEOUT
  );

  it(
    'should still be waited for while the holder is alive',
    async () => {
      const file = lockPath(dir, 'deploy');
      const ready = join(box, 'held');
      const { child, ended } = start(HOLD, [file, ready]);

      await until('the holder to take the lock', () => existsSync(ready));

      const error = await withMountLock(dir, 'deploy', () => 'never', { wait: 300 }).catch(
        (e: unknown) => e
      );

      expect((error as Error).message).toContain('did not finish');
      expect(existsSync(file)).toBe(true);
      child.kill('SIGKILL');
      await ended;
    },
    TIMEOUT
  );
});
