import { writeAtomic, writeAtomicSync } from '../../src/config/atomic.js';
import { tempDir } from '../temp.js';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The directory of a config written as root is swapped for a link part way
 * through the write (SIG-1435). It runs on a real file system and without root:
 * `getuid` says `0`, and the group of the user's directory stands in for its
 * owner, being the half an ordinary user can change.
 */

const swap = vi.hoisted(() => ({
  before: undefined as ((call: string, path?: unknown) => void) | undefined,
}));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return {
    ...real,
    fchownSync: (...args: Parameters<typeof real.fchownSync>) => {
      swap.before?.('chown');
      real.fchownSync(...args);
    },
    lstatSync: (path: string) => {
      const stats = real.lstatSync(path);
      swap.before?.('lstat', path);
      return stats;
    },
    fstatSync: (...args: Parameters<typeof real.fstatSync>) => {
      swap.before?.('fstat');
      return real.fstatSync(...args);
    },
    openSync: (...args: Parameters<typeof real.openSync>) => {
      swap.before?.('open', args[0]);
      return real.openSync(...args);
    },
    renameSync: (...args: Parameters<typeof real.renameSync>) => {
      swap.before?.('rename');
      real.renameSync(...args);
    },
  };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...real,
    open: async (...args: Parameters<typeof real.open>) => {
      swap.before?.('open', args[0]);
      const handle = await real.open(...args);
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
    rename: (...args: Parameters<typeof real.rename>) => {
      swap.before?.('rename');
      return real.rename(...args);
    },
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

describe.skipIf(process.platform === 'win32' || other === undefined)(
  'a config written as root with its directory swapped (SIG-1435)',
  () => {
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
    });

    afterEach(() => {
      swap.before = undefined;
      process.getuid = getuid;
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

    for (const [how, write] of Object.entries(writers)) {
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

          await expect(write(join(dir, 'config.json'), 'new')).rejects.toMatchObject({
            code: 'ESTALE',
          });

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
            toVictim();
          } else if (temp !== '' && call === 'fstat') {
            swap.before = undefined;
            fs.linkSync(join(victim, temp), join(root, 'aside', temp));
            back();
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
    }
  }
);
