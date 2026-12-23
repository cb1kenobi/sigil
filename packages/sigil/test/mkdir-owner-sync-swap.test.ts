import { mkdirOwnerSync } from '../src/util/mkdir-owner-sync.js';
import { tempDir } from './temp.js';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A directory made as root is swapped for a symlink part way through
 * `mkdirOwnerSync()`. It runs on a real file system and without root: `getuid`
 * says `0`, and the owner asked for is the user running the test with another
 * group they belong to, which is the change of owner an ordinary user may make.
 */

const swap = vi.hoisted(() => ({
  before: undefined as ((call: string, path: unknown) => void) | undefined,
}));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  const hooked = <F extends (...args: never[]) => unknown>(name: string, fn: F): F =>
    ((...args: Parameters<F>) => {
      swap.before?.(name, args[0]);
      return fn(...args);
    }) as F;

  return {
    ...real,
    fchownSync: hooked('fchown', real.fchownSync),
    lchownSync: hooked('lchown', real.lchownSync),
    mkdirSync: hooked('mkdir', real.mkdirSync),
    openSync: hooked('open', real.openSync),
  };
});

const own = process.getgid?.();
// nor the group a new directory inherits from the one it is in, which would read
// as given away when nothing was
const inherited = fs.statSync(tmpdir()).gid;
const other = process.getgroups?.().find((gid) => gid !== own && gid !== inherited);

describe.skipIf(process.platform === 'win32' || other === undefined)(
  'mkdirOwnerSync() with a directory swapped for a link',
  () => {
    let getuid: typeof process.getuid;
    let base: string;
    let victim: string;
    let opts: { gid: number; uid: number };

    beforeEach(() => {
      const root = tempDir('sigil-mkdir-swap-');
      base = join(root, 'base');
      victim = join(root, 'victim');
      fs.mkdirSync(base);
      fs.mkdirSync(victim);
      opts = { gid: other!, uid: process.getuid!() };
      getuid = process.getuid;
      process.getuid = () => 0;
    });

    afterEach(() => {
      swap.before = undefined;
      process.getuid = getuid;
    });

    /**
     * Replaces `base/a` with a link to `victim`, once, just before the first
     * call that `when` picks out.
     */
    function swapBefore(when: (call: string, path: unknown) => boolean): () => boolean {
      let swapped = false;
      swap.before = (call, path) => {
        if (!swapped && when(call, path)) {
          swapped = true;
          fs.renameSync(join(base, 'a'), join(base, 'aside'));
          fs.symlinkSync(victim, join(base, 'a'));
        }
      };
      return () => swapped;
    }

    it('should not change the owner of what a swapped link names', () => {
      fs.mkdirSync(join(victim, 'b'));
      const { gid } = fs.statSync(join(victim, 'b'));
      const swapped = swapBefore((call) => call === 'lchown' || call === 'fchown');

      mkdirOwnerSync(join(base, 'a', 'b'), opts);

      expect(swapped()).to.equal(true);
      expect(fs.statSync(join(victim, 'b')).gid).to.equal(gid);
      // and what the call did make has its owner all the same
      expect(fs.statSync(join(base, 'aside')).gid).to.equal(other);
      expect(fs.statSync(join(base, 'aside', 'b')).gid).to.equal(other);
    });

    it('should not open its way through a link swapped in after the mkdir', () => {
      fs.mkdirSync(join(victim, 'b'));
      const { gid } = fs.statSync(join(victim, 'b'));
      const swapped = swapBefore((call, path) => call === 'open' && path === join(base, 'a', 'b'));

      mkdirOwnerSync(join(base, 'a', 'b'), opts);

      expect(swapped()).to.equal(true);
      expect(fs.statSync(join(victim, 'b')).gid).to.equal(gid);
    });

    // nothing above this one has moved, so only the open itself can refuse it
    it('should not open a link swapped in where it made a directory', () => {
      const { gid } = fs.statSync(victim);
      const swapped = swapBefore((call, path) => call === 'open' && path === join(base, 'a'));

      mkdirOwnerSync(join(base, 'a'), opts);

      expect(swapped()).to.equal(true);
      expect(fs.statSync(victim).gid).to.equal(gid);
    });

    // the directory swapped is the one that was already there, so nothing the
    // call made is between it and what it opens
    it('should not open its way through the directory it started from', () => {
      fs.mkdirSync(join(base, 'a'));
      fs.mkdirSync(join(victim, 'b'));
      const { gid } = fs.statSync(join(victim, 'b'));
      const swapped = swapBefore((call, path) => call === 'open' && path === join(base, 'a', 'b'));

      mkdirOwnerSync(join(base, 'a', 'b'), opts);

      expect(swapped()).to.equal(true);
      expect(fs.statSync(join(victim, 'b')).gid).to.equal(gid);
    });

    it('should not give away a directory made through a link swapped in before it', () => {
      const { gid } = fs.statSync(victim);
      const swapped = swapBefore((call, path) => call === 'mkdir' && path === join(base, 'a', 'b'));

      mkdirOwnerSync(join(base, 'a', 'b'), opts);

      expect(swapped()).to.equal(true);
      expect(fs.statSync(join(victim, 'b')).gid).to.equal(gid);
    });
  }
);

describe.skipIf(process.platform === 'win32' || other === undefined)(
  'mkdirOwnerSync() making one level at a time as root',
  () => {
    let getuid: typeof process.getuid;
    let base: string;

    beforeEach(() => {
      base = tempDir('sigil-mkdir-levels-');
      getuid = process.getuid;
      process.getuid = () => 0;
    });

    afterEach(() => {
      swap.before = undefined;
      process.getuid = getuid;
    });

    const make = (...path: string[]) =>
      mkdirOwnerSync(join(base, ...path), { gid: other!, uid: getuid!() });
    const gidOf = (...path: string[]) => fs.lstatSync(join(base, ...path)).gid;

    // a dotfiles repository linked into the home directory, under `sudo`
    it('should make directories through a link that was already there', () => {
      fs.mkdirSync(join(base, 'dotfiles'));
      fs.symlinkSync(join(base, 'dotfiles'), join(base, 'config'));
      const link = gidOf('config');

      make('config', 'app', 'cache');

      expect(gidOf('dotfiles', 'app')).to.equal(other);
      expect(gidOf('dotfiles', 'app', 'cache')).to.equal(other);
      expect(gidOf('config')).to.equal(link);
    });

    it('should fail as it did where a file is in the way', () => {
      fs.writeFileSync(join(base, 'file'), '');

      expect(() => make('file'))
        .to.throw()
        .with.property('code', 'EEXIST');
      expect(() => make('file', 'a'))
        .to.throw()
        .with.property('code', 'ENOTDIR');
    });

    // made by somebody else between the owner walk and the `mkdir()` here
    it('should leave a directory that appeared under it as it is', () => {
      let gid: number | undefined;
      swap.before = (call, path) => {
        if (call === 'mkdir' && path === join(base, 'a') && gid === undefined) {
          gid = gidOf('.');
          fs.mkdirSync(join(base, 'a'));
        }
      };

      make('a', 'b');

      expect(gidOf('a')).to.equal(gid);
      expect(gidOf('a', 'b')).to.equal(other);
    });
  }
);

// the group stands in for the owner, being the half an ordinary user can change
describe.skipIf(process.platform === 'win32' || other === undefined)(
  'mkdirOwnerSync() as root through a link inherits from where the link leads (SIG-1437)',
  () => {
    let getuid: typeof process.getuid;
    let home: string;
    let elsewhere: string;

    beforeEach(() => {
      const root = tempDir('sigil-mkdir-linked-');
      home = join(root, 'home');
      elsewhere = join(root, 'elsewhere');
      fs.mkdirSync(home);
      fs.mkdirSync(elsewhere);
      getuid = process.getuid;
      process.getuid = () => 0;
    });

    afterEach(() => {
      swap.before = undefined;
      process.getuid = getuid;
    });

    const chgrp = (path: string, gid: number) => fs.chownSync(path, getuid!(), gid);
    const gidOf = (...path: string[]) => fs.lstatSync(join(...path)).gid;

    // a `~/.config` linked to a folder of the same user's
    it('should give what it makes to the owner of the folder a link points at', () => {
      chgrp(elsewhere, other!);
      fs.symlinkSync(elsewhere, join(home, 'config'));
      const link = gidOf(home, 'config');

      mkdirOwnerSync(join(home, 'config', 'app', 'cache'));

      expect(gidOf(elsewhere, 'app')).to.equal(other);
      expect(gidOf(elsewhere, 'app', 'cache')).to.equal(other);
      expect(gidOf(home, 'config')).to.equal(link);
    });

    it('should not give what a planted link leads to the owner of the link', () => {
      chgrp(home, other!);
      const { gid } = fs.statSync(elsewhere);
      fs.symlinkSync(elsewhere, join(home, 'config'));

      mkdirOwnerSync(join(home, 'config', 'app', 'cache'));

      // macOS gives a new directory its parent's group and Linux the maker's
      const made = process.platform === 'darwin' ? gid : own;
      expect(gidOf(elsewhere, 'app')).to.equal(made);
      expect(gidOf(elsewhere, 'app', 'cache')).to.equal(made);
    });

    // the same for a link that was planted after the walk up to an owner
    it('should inherit from where a link leads that appeared under it', () => {
      chgrp(home, other!);
      const { gid } = fs.statSync(elsewhere);
      let planted = false;
      swap.before = (call, path) => {
        if (call === 'mkdir' && path === join(home, 'config') && !planted) {
          planted = true;
          fs.symlinkSync(elsewhere, join(home, 'config'));
        }
      };

      mkdirOwnerSync(join(home, 'config', 'app'));

      expect(planted).to.equal(true);
      expect(gidOf(elsewhere, 'app')).to.equal(process.platform === 'darwin' ? gid : own);
    });

    // the link is as it was and what it leads to is not
    it('should not give away what was made where a link leads once that has moved', () => {
      const config = join(home, 'config');
      chgrp(elsewhere, other!);
      fs.symlinkSync(elsewhere, config);
      fs.mkdirSync(join(home, 'victim'));
      fs.mkdirSync(join(home, 'victim', 'app'));
      const { gid } = fs.statSync(join(home, 'victim', 'app'));
      let swapped = false;
      swap.before = (call, path) => {
        if (call === 'open' && path === join(config, 'app') && !swapped) {
          swapped = true;
          fs.renameSync(elsewhere, join(home, 'aside'));
          fs.renameSync(join(home, 'victim'), elsewhere);
        }
      };

      mkdirOwnerSync(join(config, 'app'));

      expect(swapped).to.equal(true);
      expect(gidOf(elsewhere, 'app')).to.equal(gid);
    });

    it('should give a linked folder the owner the caller named', () => {
      fs.symlinkSync(elsewhere, join(home, 'config'));

      mkdirOwnerSync(join(home, 'config', 'app'), { gid: other!, uid: getuid!() });

      expect(gidOf(elsewhere, 'app')).to.equal(other);
    });
  }
);
