import { writeAtomic, writeAtomicSync } from '../../src/config/atomic.js';
import { whichSync } from '../../src/which.js';
import { tempDir } from '../temp.js';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The directory of a config written as root is swapped for a link part way
 * through the write (SIG-1435, SIG-1453). It runs on a real file system and
 * without root: `getuid` says `0`, and the group of the user's directory
 * stands in for its owner, being the half an ordinary user can change.
 *
 * Each case runs both ways a save is made: by path, and with the directory held
 * open, which the platform decides. Held, Linux uses its own `/proc`, and
 * elsewhere `fake` below answers for `/proc/self/fd`.
 */

const swap = vi.hoisted(() => ({
  before: undefined as ((call: string, path?: unknown) => void) | undefined,
  /** Run between the two lookups a rename makes of its two paths. */
  between: undefined as (() => void) | undefined,
  /** The test's directory, which every directory it makes is under. */
  root: '',
  /** Whether there is no `/proc` to ask, so that `fake` answers for it. */
  fake: false,
  /** What `/proc` answers where it is not what it seems. */
  proc: undefined as 'missing' | 'another' | undefined,
  /** Every path opened or renamed, as it was named. */
  seen: [] as string[],
  /** The descriptors open and not yet closed. */
  open: new Set<number>(),
}));

const PROC = /^\/proc\/self\/fd\/(\d+)(?=\/|$)/;

/**
 * Makes a call over a path under `/proc/self/fd/<n>` where there is no `/proc`,
 * by finding where the directory open as `n` is now, and puts the name it was
 * given back into an error, as Linux would have said it.
 */
const fake = vi.hoisted(() => ({
  call<T>(real: typeof import('node:fs'), paths: string[], run: (...found: string[]) => T): T {
    const found = paths.map((path) => this.find(real, path));
    const restore = (e: unknown): never => {
      const error = e as Record<string, string>;
      for (const [index, path] of paths.entries()) {
        for (const key of ['message', 'stack', 'path', 'dest']) {
          error[key] &&= error[key]!.replaceAll(found[index]!, path);
        }
      }
      throw error;
    };
    try {
      const result = run(...found);
      return result instanceof Promise ? (result.catch(restore) as T) : result;
    } catch (e: unknown) {
      return restore(e);
    }
  },

  find(real: typeof import('node:fs'), path: string): string {
    const match = PROC.exec(path);
    if (!swap.fake || match === null) {
      return path;
    }
    const held = real.fstatSync(Number(match[1]));
    return this.locate(real, held) + path.slice(match[0].length);
  },

  /** Where under the test's root a directory is now. */
  locate(real: typeof import('node:fs'), held: { dev: number; ino: number }): string {
    const walk = (at: string): string | undefined => {
      const stats = real.lstatSync(at);
      if (!stats.isDirectory()) {
        return undefined;
      }
      if (stats.dev === held.dev && stats.ino === held.ino) {
        return at;
      }
      for (const name of real.readdirSync(at)) {
        const found = walk(`${at}/${name}`);
        if (found !== undefined) {
          return found;
        }
      }
      return undefined;
    };
    return walk(swap.root)!;
  },

  /**
   * The rename as the kernel makes it where the directory is swapped part way:
   * the directory of the source is looked up, then the swap, and only then the
   * destination.
   */
  between(
    real: typeof import('node:fs'),
    source: string,
    to: string,
    run: () => void
  ): [string, string] {
    const parent = real.statSync(dirname(source));
    run();
    return [join(this.locate(real, parent), basename(source)), this.find(real, to)];
  },
}));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return {
    ...real,
    closeSync: (fd: number) => {
      swap.open.delete(fd);
      real.closeSync(fd);
    },
    fchownSync: (...args: Parameters<typeof real.fchownSync>) => {
      swap.before?.('chown');
      real.fchownSync(...args);
    },
    lstatSync: (path: string) => {
      const stats = fake.call(real, [path], (found) => real.lstatSync(found!));
      swap.before?.('lstat', path);
      return stats;
    },
    statSync: (path: string) => {
      if (swap.proc !== undefined && PROC.test(path)) {
        return real.statSync(swap.proc === 'another' ? tmpdir() : '/nowhere/at/all');
      }
      return fake.call(real, [path], (found) => real.statSync(found!));
    },
    fstatSync: (...args: Parameters<typeof real.fstatSync>) => {
      swap.before?.('fstat');
      return real.fstatSync(...args);
    },
    openSync: (path: string, ...rest: [fs.OpenMode, fs.Mode?]) => {
      swap.before?.('open', path);
      swap.seen.push(path);
      const fd = fake.call(real, [path], (found) => real.openSync(found!, ...rest));
      swap.open.add(fd);
      return fd;
    },
    renameSync: (from: string, to: string) => {
      swap.before?.('rename');
      swap.seen.push(from, to);
      fake.call(real, [from, to], (source, target) => {
        const between = swap.between;
        if (between !== undefined) {
          swap.between = undefined;
          // the source looked up, and only then the destination
          [source, target] = fake.between(real, source!, to, between);
        }
        real.renameSync(source!, target!);
      });
    },
    unlinkSync: (path: string) => fake.call(real, [path], (found) => real.unlinkSync(found!)),
  };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  const nodeFs = await vi.importActual<typeof import('node:fs')>('node:fs');
  return {
    ...real,
    open: async (path: string, flags: string, mode?: number) => {
      swap.before?.('open', path);
      swap.seen.push(path);
      const handle = await fake.call(nodeFs, [path], (found) => real.open(found!, flags, mode));
      const chown = handle.chown.bind(handle);
      const stat = handle.stat.bind(handle);
      handle.stat = ((...options: Parameters<typeof stat>) => {
        swap.before?.('fstat');
        return stat(...options);
      }) as typeof handle.stat;
      handle.chown = (uid, gid) => {
        swap.before?.('chown');
        return chown(uid, gid);
      };
      return handle;
    },
    rename: async (from: string, to: string) => {
      swap.before?.('rename');
      swap.seen.push(from, to);
      await fake.call(nodeFs, [from, to], async (source, target) => {
        const between = swap.between;
        if (between !== undefined) {
          swap.between = undefined;
          [source, target] = fake.between(nodeFs, source!, to, between);
        }
        await real.rename(source!, target!);
      });
    },
    unlink: (path: string) => fake.call(nodeFs, [path], (found) => real.unlink(found!)),
  };
});

const own = process.getgid?.();
// nor the group a new file inherits from its directory on macOS, which would
// read as given away when nothing was
const inherited = fs.statSync(tmpdir()).gid;
const other = process.getgroups?.().find((gid) => gid !== own && gid !== inherited);

const writers = {
  writeAtomic,
  writeAtomicSync: async (path: string, text: string) => writeAtomicSync(path, text),
};

// what this machine is, which the tests say otherwise about
const platform = process.platform;
const ways = { 'by path': 'freebsd', 'held open': 'linux' } as const;

describe.skipIf(platform === 'win32' || other === undefined).each(Object.keys(ways))(
  'a config written as root with its directory swapped (SIG-1435), %s',
  (way) => {
    const held = way === 'held open';
    let getuid: typeof process.getuid;
    let root: string;
    let dir: string;
    let victim: string;

    beforeEach(() => {
      root = tempDir('sigil-atomic-swap-');
      dir = join(root, 'app');
      victim = join(root, 'victim');
      fs.mkdirSync(dir);
      fs.mkdirSync(victim);
      fs.writeFileSync(join(victim, 'config.json'), 'VICTIM');
      getuid = process.getuid;
      const uid = getuid!();
      fs.chownSync(dir, uid, other!);
      process.getuid = () => 0;
      Object.defineProperty(process, 'platform', { value: ways[way as keyof typeof ways] });
      swap.root = root;
      swap.fake = platform !== 'linux';
      swap.seen.length = 0;
      swap.open.clear();
    });

    afterEach(() => {
      swap.before = swap.between = swap.proc = undefined;
      swap.fake = false;
      process.getuid = getuid;
      Object.defineProperty(process, 'platform', { value: platform });
      // every descriptor closed, however the save ended. A promise's handle is
      // closed by its own method, so only the synchronous ones are counted
      expect([...swap.open]).to.deep.equal([]);
    });

    function toVictim(): void {
      fs.renameSync(dir, join(root, 'aside'));
      fs.symlinkSync(victim, dir);
    }

    function back(): void {
      fs.unlinkSync(dir);
      fs.renameSync(join(root, 'aside'), dir);
    }

    /** What is in the victim directory with the user's group. */
    const given = () =>
      fs.readdirSync(victim).filter((name) => fs.lstatSync(join(victim, name)).gid === other);

    const isTemp = (path: unknown) => String(path).endsWith('.tmp');

    function existing(): void {
      fs.writeFileSync(join(dir, 'config.json'), 'old');
      fs.chownSync(join(dir, 'config.json'), getuid!(), other!);
    }

    /** The names under `/proc` that were opened or renamed. */
    const proc = () => swap.seen.filter((path) => path.startsWith('/proc/'));

    for (const [how, write] of Object.entries(writers)) {
      it(`should ${held ? '' : 'not '}name the temp file and the rename through the directory (${how})`, async () => {
        await write(join(dir, 'config.json'), 'new');

        // the temp file, then both sides of the rename
        expect(
          proc().map((path) => basename(path).replace(/\.[0-9a-f]{16}\.tmp$/, '.tmp'))
        ).to.deep.equal(held ? ['config.json.tmp', 'config.json.tmp', 'config.json'] : []);
      });

      it(`should name the config's own path in an error (${how})`, async () => {
        const target = join(dir, 'config.json');
        // a directory where the file should be, which the rename refuses
        fs.mkdirSync(target);
        const real = join(fs.realpathSync.native(dir), 'config.json');

        const error = await write(target, 'new').then(
          () => undefined,
          (e: NodeJS.ErrnoException & { dest?: string }) => e
        );

        expect(error?.dest).to.equal(real);
        expect(dirname(error!.path!)).to.equal(dirname(real));
        for (const text of [error!.message, error!.stack!]) {
          expect(text).to.contain(real);
          expect(text).not.to.contain('/proc/');
        }
        expect(fs.readdirSync(dir)).to.deep.equal(['config.json']);
      });

      for (const [what, seed] of [
        ['a new file', () => {}],
        ['a file that is there', existing],
      ] as const) {
        it(`should fail where it is swapped before the temp file is opened, ${what} (${how})`, async () => {
          seed();
          let swapped = false;
          swap.before = (call, path) => {
            if (call === 'open' && isTemp(path) && !swapped) {
              swapped = true;
              toVictim();
            }
          };

          await expect(write(join(dir, 'config.json'), 'new')).rejects.toMatchObject({
            code: 'ESTALE',
            syscall: 'open',
          });

          expect(swapped).to.equal(true);
          expect(given()).to.deep.equal([]);
          expect(fs.readFileSync(join(victim, 'config.json'), 'utf8')).to.equal('VICTIM');
          expect(fs.readdirSync(victim)).to.deep.equal(['config.json']);
        });

        // the directory is the one it was by the time it is asked about
        it(`should give nothing away where it is swapped and swapped back, ${what} (${how})`, async () => {
          seed();
          let step = 0;
          swap.before = (call, path) => {
            if (step === 0 && call === 'open' && isTemp(path)) {
              step = 1;
              toVictim();
            } else if (step === 1 && call === 'fstat') {
              step = 2;
              back();
            }
          };

          const saving = write(join(dir, 'config.json'), 'new');
          // held open, the temp file was never anywhere else, so there is
          // nothing wrong by the time it is asked about
          if (held) {
            await saving;
            expect(fs.readFileSync(join(dir, 'config.json'), 'utf8')).to.equal('new');
            expect(fs.statSync(join(dir, 'config.json')).gid).to.equal(other);
            expect(fs.readdirSync(victim)).to.deep.equal(['config.json']);
          } else {
            await expect(saving).rejects.toMatchObject({ code: 'ESTALE' });
          }

          expect(step).to.equal(2);
          expect(given()).to.deep.equal([]);
          expect(fs.readFileSync(join(victim, 'config.json'), 'utf8')).to.equal('VICTIM');
          // the temp file is left where it was made, with nothing written to it
          for (const name of fs.readdirSync(victim).filter(isTemp)) {
            expect(fs.readFileSync(join(victim, name), 'utf8')).to.equal('');
          }
        });
      }

      // a hard link put where the temp name is looked for
      it(`should give nothing away where the temp file has a second name (${how})`, async () => {
        let temp = '';
        swap.before = (call, path) => {
          if (temp === '' && call === 'open' && isTemp(path)) {
            temp = basename(String(path));
            if (!held) {
              toVictim();
            }
          } else if (temp !== '' && call === 'fstat') {
            swap.before = undefined;
            if (held) {
              fs.linkSync(join(dir, temp), join(root, 'second'));
            } else {
              fs.linkSync(join(victim, temp), join(root, 'aside', temp));
              back();
            }
          }
        };

        await expect(write(join(dir, 'config.json'), 'new')).rejects.toMatchObject({
          code: 'ESTALE',
        });
        expect(given()).to.deep.equal([]);
      });

      // swapped back once the temp name has been looked at
      it(`should give nothing away where it is swapped back between the checks (${how})`, async () => {
        let step = 0;
        swap.before = (call, path) => {
          if (step === 0 && call === 'open' && isTemp(path)) {
            step = 1;
            toVictim();
          } else if (step === 1 && call === 'lstat' && isTemp(path)) {
            step = 2;
            back();
          }
        };

        await expect(write(join(dir, 'config.json'), 'new')).rejects.toMatchObject({
          code: 'ESTALE',
        });
        expect(step).to.equal(2);
        expect(given()).to.deep.equal([]);
      });

      it(`should still save through a linked directory and a linked file (${how})`, async () => {
        const linked = join(root, 'linked');
        fs.symlinkSync(dir, linked);
        await write(join(linked, 'config.json'), 'one');
        fs.symlinkSync(join(linked, 'config.json'), join(root, 'config.link'));
        await write(join(root, 'config.link'), 'two');

        expect(fs.readFileSync(join(dir, 'config.json'), 'utf8')).to.equal('two');
        expect(fs.statSync(join(dir, 'config.json')).gid).to.equal(other);
        expect(fs.lstatSync(join(root, 'config.link')).isSymbolicLink()).to.equal(true);
      });

      // a directory moved between the owner being read and the temp file being made
      it(`should fail where the directory is another one by the same name (${how})`, async () => {
        swap.before = (call, path) => {
          if (call === 'open' && isTemp(path)) {
            swap.before = undefined;
            fs.renameSync(dir, join(root, 'aside'));
            fs.mkdirSync(dir);
          }
        };

        await expect(write(join(dir, 'config.json'), 'new')).rejects.toMatchObject({
          code: 'ESTALE',
        });
        expect(fs.readdirSync(dir)).to.deep.equal([]);
      });

      // the rename looks up its two paths one after the other, and no check
      // made before it holds for the second. By path that is still so
      it.runIf(held)(
        `should keep both sides of the rename in the directory held (${how})`,
        async () => {
          swap.between = toVictim;

          await write(join(dir, 'config.json'), 'new');

          expect(swap.between).to.equal(undefined);
          expect(given()).to.deep.equal([]);
          expect(fs.readdirSync(victim)).to.deep.equal(['config.json']);
          expect(fs.readFileSync(join(victim, 'config.json'), 'utf8')).to.equal('VICTIM');
          expect(fs.readdirSync(join(root, 'aside'))).to.deep.equal(['config.json']);
          expect(fs.readFileSync(join(root, 'aside', 'config.json'), 'utf8')).to.equal('new');
        }
      );

      // the directory held is the victim, and the path leads back to the user's
      // while the owner is read. Read by path, either half of it would be theirs
      it.runIf(held).each([
        ['the directory', () => {}, false],
        ['the target', existing, true],
      ] as const)(
        `should read %s through the directory held (${how})`,
        async (_what, seed, again) => {
          seed();
          fs.writeFileSync(join(victim, 'config.json'), 'VICTIM');
          // as the save names it: resolved where the file is there
          const named = again ? fs.realpathSync.native(dir) : dir;
          let step = 0;
          swap.before = (call, path) => {
            if (step === 0 && call === 'open' && path === named) {
              step = 1;
              toVictim();
            } else if (step === 1 && call === 'fstat') {
              step = 2;
              back();
            } else if (step === 2 && again && call === 'open' && isTemp(path)) {
              // away again, so that the path leads to what is held when asked
              step = 3;
              toVictim();
            }
          };

          const saving = write(join(dir, 'config.json'), 'new');
          if (again) {
            await saving;
          } else {
            await expect(saving).rejects.toMatchObject({ code: 'ESTALE' });
          }

          expect(step).to.equal(again ? 3 : 2);
          expect(given()).to.deep.equal([]);
        }
      );

      it.runIf(held)(`should remove the temp file from the directory held (${how})`, async () => {
        // refused by the rename, with the directory no longer at its path
        fs.mkdirSync(join(dir, 'config.json'));
        swap.between = toVictim;

        await expect(write(join(dir, 'config.json'), 'new')).rejects.toMatchObject({
          code: 'EISDIR',
        });

        expect(fs.readdirSync(join(root, 'aside'))).to.deep.equal(['config.json']);
      });

      it.runIf(held).each(['missing', 'another'] as const)(
        `should save by path where /proc is %s (${how})`,
        async (answer) => {
          swap.proc = answer;

          await write(join(dir, 'config.json'), 'new');

          expect(proc()).to.deep.equal([]);
          expect(fs.readFileSync(join(dir, 'config.json'), 'utf8')).to.equal('new');
          expect(fs.statSync(join(dir, 'config.json')).gid).to.equal(other);
        }
      );

      // somebody who can take the directory away for a moment would otherwise
      // choose which way the save is made
      it.runIf(held)(`should not save by path where the open is refused (${how})`, async () => {
        swap.before = (call, path) => {
          if (call === 'open' && path === dir) {
            swap.before = undefined;
            throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
          }
        };

        await expect(write(join(dir, 'config.json'), 'new')).rejects.toMatchObject({
          code: 'EACCES',
        });
        expect(fs.readdirSync(dir)).to.deep.equal([]);
      });

      it.runIf(held)(
        `should not hold a directory where the process is not root (${how})`,
        async () => {
          process.getuid = getuid;

          await write(join(dir, 'config.json'), 'new');

          expect(proc()).to.deep.equal([]);
          expect(swap.seen).not.to.contain(dir);
        }
      );
    }
  }
);

const bun = whichSync('bun', { excludeCwd: true });

// Bun's own `/proc` and `fs`, which the mocks above cannot reach. There is no
// `/proc` anywhere but Linux, and on CI a missing Bun is a failure
describe.skipIf(platform !== 'linux' || (bun === undefined && !process.env.CI))(
  'a directory held open under Bun (SIG-1453)',
  () => {
    it('should write into the directory that was opened, and save as root', () => {
      const root = tempDir('sigil-atomic-bun-');
      fs.mkdirSync(join(root, 'app'));
      const atomic = fileURLToPath(new URL('../../src/config/atomic.ts', import.meta.url));
      const script = join(root, 'held.mjs');
      fs.writeFileSync(
        script,
        `import { holdDirectory, writeAtomic, writeAtomicSync } from ${JSON.stringify(atomic)};
import * as fs from 'node:fs';
import { join } from 'node:path';

const root = ${JSON.stringify(root)};
const dir = join(root, 'app');
const held = holdDirectory(dir);
fs.renameSync(dir, join(root, 'aside'));
fs.mkdirSync(dir);
fs.writeFileSync(join(held.at, 'one.tmp'), 'held');
fs.renameSync(join(held.at, 'one.tmp'), join(held.at, 'one'));
fs.closeSync(held.fd);

process.getuid = () => 0;
await writeAtomic(join(dir, 'two'), 'async');
writeAtomicSync(join(dir, 'three'), 'sync');
fs.mkdirSync(join(dir, 'four'));
let error;
try {
  writeAtomicSync(join(dir, 'four'), 'no');
} catch (e) {
  error = { code: e.code, dest: e.dest, proc: e.message.includes('/proc/') };
}
process.stdout.write(JSON.stringify({
  aside: fs.readdirSync(join(root, 'aside')),
  dir: fs.readdirSync(dir).sort(),
  error,
}));
`
      );

      const out = JSON.parse(execFileSync(bun ?? 'bun', [script], { encoding: 'utf8' }));

      expect(out).to.deep.equal({
        aside: ['one'],
        dir: ['four', 'three', 'two'],
        error: {
          code: 'EISDIR',
          dest: join(fs.realpathSync.native(root), 'app', 'four'),
          proc: false,
        },
      });
    });
  }
);
