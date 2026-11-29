import {
  deletionDate,
  listFreedesktop,
  mountTops,
  parseTrashInfo,
  readDeletionDate,
  restoreFreedesktop,
  trashFreedesktop,
} from '../src/trash/freedesktop.js';
import { listTrash, restoreFromTrash, trash } from '../src/trash/index.js';
import { binsFrom, parseRecord, readBins, restoreRecycled } from '../src/trash/recycle-bin.js';
import { tempDir } from './temp.js';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Taking an item back out of the trash (SIG-489), over trashes the tests make.
 *
 * Nothing here reads or changes the trash of the machine it runs on: every trash
 * is inside a `tempDir()`, the freedesktop one pointed at with `XDG_DATA_HOME` or
 * handed over directly, and the Recycle Bin's records are written by hand into a
 * directory laid out the way a drive's bin is. The real platforms' trashes are in
 * `trash.test.ts`, whose tests restore only what they trashed themselves.
 */

const WINDOWS = process.platform === 'win32';
// the freedesktop trash writes Unix ids and modes, and Windows has neither
const FREEDESKTOP = !WINDOWS;

/** A directory of its own, links resolved, since macOS's temp directory is behind `/var`. */
function made(prefix: string): string {
  return realpathSync(tempDir(prefix));
}

/** The `code` on the reason a restore was refused with. */
function codeOf(err: unknown): unknown {
  return ((err as Error).cause as NodeJS.ErrnoException | undefined)?.code;
}

describe.runIf(FREEDESKTOP)('the freedesktop trash, read back', () => {
  // a skipped describe still runs its body to collect what it skips, and Windows
  // has no `getuid`
  const uid = process.getuid?.() ?? 0;
  const none = async (): Promise<string[]> => [];

  it('should list what went into the home trash, newest first, with where it came from and when', async () => {
    const root = made('sigil-restore-list-');
    const dataHome = join(root, 'data');
    writeFileSync(join(root, 'old.txt'), 'old');
    writeFileSync(join(root, 'new.txt'), 'new');
    const older = new Date(2024, 0, 2, 3, 4, 5);
    const newer = new Date(2024, 5, 15, 9, 5, 7);
    const a = await trashFreedesktop(join(root, 'old.txt'), { dataHome, now: older });
    const b = await trashFreedesktop(join(root, 'new.txt'), { dataHome, now: newer });

    const items = await listFreedesktop({ dataHome, mounts: none, uid });

    expect(items).toEqual([
      { deleted: newer, original: join(root, 'new.txt'), path: b.path },
      { deleted: older, original: join(root, 'old.txt'), path: a.path },
    ]);
  });

  it('should list nothing, and make nothing, where there is no trash', async () => {
    const root = made('sigil-restore-empty-');
    const dataHome = join(root, 'data');

    expect(await listFreedesktop({ dataHome, mounts: none, uid })).toEqual([]);
    expect(existsSync(dataHome)).toBe(false);
  });

  it('should read back a name with a newline, a percent sign and more than ASCII', async () => {
    const root = made('sigil-restore-names-');
    const dataHome = join(root, 'data');
    const name = 'a\nb 100% ü.txt';
    writeFileSync(join(root, name), 'x');
    await trashFreedesktop(join(root, name), { dataHome });

    const [item] = await listFreedesktop({ dataHome, mounts: none, uid });

    expect(item?.original).toBe(join(root, name));
  });

  it('should restore an item and remove its .trashinfo', async () => {
    const root = made('sigil-restore-one-');
    const dataHome = join(root, 'data');
    const file = join(root, 'a.txt');
    writeFileSync(file, 'one');
    const { info, path } = await trashFreedesktop(file, { dataHome });

    await restoreFreedesktop(path, file);

    expect(readFileSync(file, 'utf8')).toBe('one');
    expect(existsSync(path)).toBe(false);
    expect(existsSync(info)).toBe(false);
    expect(await listFreedesktop({ dataHome, mounts: none, uid })).toEqual([]);
  });

  it('should restore a directory whole', async () => {
    const root = made('sigil-restore-dir-');
    const dataHome = join(root, 'data');
    const dir = join(root, 'dir');
    mkdirSync(join(dir, 'deep'), { recursive: true });
    writeFileSync(join(dir, 'deep', 'x'), 'x');
    const { path } = await trashFreedesktop(dir, { dataHome });

    await restoreFreedesktop(path, dir);

    expect(readFileSync(join(dir, 'deep', 'x'), 'utf8')).toBe('x');
  });

  it('should make the directory it goes back into when that has gone', async () => {
    const root = made('sigil-restore-parent-');
    const dataHome = join(root, 'data');
    const file = join(root, 'sub', 'deeper', 'a.txt');
    mkdirSync(join(root, 'sub', 'deeper'), { recursive: true });
    writeFileSync(file, 'a');
    const { path } = await trashFreedesktop(file, { dataHome });
    rmSync(join(root, 'sub'), { recursive: true });

    await restoreFreedesktop(path, file);

    expect(readFileSync(file, 'utf8')).toBe('a');
  });

  it('should refuse while something is at the original path, and leave the item and its record', async () => {
    const root = made('sigil-restore-taken-');
    const dataHome = join(root, 'data');
    const file = join(root, 'a.txt');
    writeFileSync(file, 'trashed');
    const { info, path } = await trashFreedesktop(file, { dataHome });
    writeFileSync(file, 'new');

    const err = await restoreFreedesktop(path, file).catch((e: unknown) => e);

    expect((err as NodeJS.ErrnoException).code).toBe('EEXIST');
    expect(readFileSync(file, 'utf8')).toBe('new');
    expect(readFileSync(path, 'utf8')).toBe('trashed');
    expect(existsSync(info)).toBe(true);
  });

  it('should refuse a dangling link at the original path too', async () => {
    const root = made('sigil-restore-dangling-');
    const dataHome = join(root, 'data');
    const file = join(root, 'a.txt');
    writeFileSync(file, 'trashed');
    const { path } = await trashFreedesktop(file, { dataHome });
    symlinkSync(join(root, 'nowhere'), file);

    await expect(restoreFreedesktop(path, file)).rejects.toMatchObject({ code: 'EEXIST' });
    expect(existsSync(path)).toBe(true);
  });

  it('should refuse a path that has no record in a trash, and move nothing', async () => {
    const root = made('sigil-restore-norecord-');
    const dataHome = join(root, 'data');
    writeFileSync(join(root, 'a.txt'), 'a');
    const { info, path } = await trashFreedesktop(join(root, 'a.txt'), { dataHome });
    rmSync(info);
    writeFileSync(join(root, 'loose.txt'), 'loose');

    await expect(restoreFreedesktop(path, join(root, 'a.txt'))).rejects.toThrow(
      'the trash has no record of it'
    );
    await expect(
      restoreFreedesktop(join(root, 'loose.txt'), join(root, 'moved.txt'))
    ).rejects.toThrow('the trash has no record of it');
    expect(existsSync(path)).toBe(true);
    expect(existsSync(join(root, 'loose.txt'))).toBe(true);
    expect(existsSync(join(root, 'moved.txt'))).toBe(false);
  });

  it('should leave out a record with no item, and one whose Path cannot be read', async () => {
    const root = made('sigil-restore-odd-');
    const dataHome = join(root, 'data');
    writeFileSync(join(root, 'kept.txt'), 'k');
    const kept = await trashFreedesktop(join(root, 'kept.txt'), { dataHome });
    const trashDir = join(dataHome, 'Trash');
    // a record whose item is gone: the spec says to ignore it
    writeFileSync(
      join(trashDir, 'info', 'orphan.trashinfo'),
      '[Trash Info]\nPath=/x/orphan\nDeletionDate=2024-01-01T00:00:00\n'
    );
    // an item whose record holds an escape that does not decode
    writeFileSync(join(trashDir, 'files', 'bad'), '');
    writeFileSync(join(trashDir, 'info', 'bad.trashinfo'), '[Trash Info]\nPath=/x/%zz\n');
    // a file in info/ that is not a record
    writeFileSync(join(trashDir, 'info', 'notes.txt'), '');

    const items = await listFreedesktop({ dataHome, mounts: none, uid });

    expect(items.map((item) => item.path)).toEqual([kept.path]);
  });

  it('should not read a home trash that is a link', async () => {
    const root = made('sigil-restore-link-');
    const elsewhere = join(root, 'elsewhere');
    writeFileSync(join(root, 'a.txt'), 'a');
    await trashFreedesktop(join(root, 'a.txt'), { dataHome: elsewhere });
    mkdirSync(join(root, 'data'));
    symlinkSync(join(elsewhere, 'Trash'), join(root, 'data', 'Trash'));

    expect(await listFreedesktop({ dataHome: join(root, 'data'), mounts: none, uid })).toEqual([]);
  });

  describe('at the top of a mount', () => {
    /** `mount` is another device, by the device function `trashFreedesktop()` is handed. */
    function fixture(prefix: string) {
      const root = made(prefix);
      const mount = join(root, 'mount');
      mkdirSync(join(mount, 'sub'), { recursive: true });
      const real = String(lstatSync(root).dev);
      const device = async (path: string): Promise<string> => {
        await lstat(path);
        return path === mount || path.startsWith(mount + sep) ? 'other' : real;
      };
      return { dataHome: join(root, 'data'), device, mount, root };
    }

    it('should list a mount trash, reading its relative path against the top, and restore from it', async () => {
      const { dataHome, device, mount } = fixture('sigil-restore-mount-');
      const file = join(mount, 'sub', 'a.txt');
      writeFileSync(file, 'a');
      const { info, path } = await trashFreedesktop(file, { dataHome, device, uid });

      const items = await listFreedesktop({ dataHome, mounts: async () => [mount], uid });

      expect(items.map(({ original, path }) => ({ original, path }))).toEqual([
        { original: file, path },
      ]);
      await restoreFreedesktop(path, file);
      expect(readFileSync(file, 'utf8')).toBe('a');
      expect(existsSync(info)).toBe(false);
    });

    it("should list .Trash/$uid in an administrator's sticky .Trash", async () => {
      const { dataHome, device, mount } = fixture('sigil-restore-shared-');
      mkdirSync(join(mount, '.Trash'));
      chmodSync(join(mount, '.Trash'), 0o1777);
      const file = join(mount, 'sub', 'a.txt');
      writeFileSync(file, 'a');
      const { path } = await trashFreedesktop(file, { dataHome, device, uid });
      expect(path).toBe(join(mount, '.Trash', String(uid), 'files', 'a.txt'));

      const items = await listFreedesktop({ dataHome, mounts: async () => [mount], uid });

      expect(items.map((item) => item.original)).toEqual([file]);
    });

    it("should not read a .Trash-$uid that is not the user's, and make none", async () => {
      const { dataHome, mount } = fixture('sigil-restore-other-');
      const other = uid + 1;
      // made by this user, so owned by them and not by `other`
      mkdirSync(join(mount, `.Trash-${other}`, 'files'), { recursive: true });
      mkdirSync(join(mount, `.Trash-${other}`, 'info'));
      writeFileSync(join(mount, `.Trash-${other}`, 'files', 'a'), '');
      writeFileSync(
        join(mount, `.Trash-${other}`, 'info', 'a.trashinfo'),
        '[Trash Info]\nPath=a\n'
      );

      expect(await listFreedesktop({ dataHome, mounts: async () => [mount], uid: other })).toEqual(
        []
      );
      // and a listing as this user makes no trash of their own there
      expect(await listFreedesktop({ dataHome, mounts: async () => [mount], uid })).toEqual([]);
      expect(existsSync(join(mount, `.Trash-${uid}`))).toBe(false);
    });

    it('should read one trash reached twice only once', async () => {
      const { dataHome, device, mount } = fixture('sigil-restore-twice-');
      writeFileSync(join(mount, 'sub', 'a.txt'), 'a');
      await trashFreedesktop(join(mount, 'sub', 'a.txt'), { dataHome, device, uid });

      const items = await listFreedesktop({ dataHome, mounts: async () => [mount, mount], uid });

      expect(items).toHaveLength(1);
    });
  });
});

describe('the mounts a listing looks for a trash at', () => {
  it('should read every mount point once, unescaped, less the kernel own and the network ones', () => {
    const mounts = [
      '/dev/sda2 / ext4 rw,relatime 0 0',
      'proc /proc proc rw,nosuid 0 0',
      'sysfs /sys sysfs rw 0 0',
      'systemd-1 /mnt/auto autofs rw 0 0',
      '/dev/sdb1 /media/me/USB\\040Stick vfat rw 0 0',
      'server:/export /mnt/nfs nfs4 rw,hard 0 0',
      'old:/export /mnt/nfs3 nfs rw 0 0',
      '//nas/share /mnt/smb cifs rw 0 0',
      'me@host:/ /mnt/ssh fuse.sshfs rw 0 0',
      'remote: /mnt/cloud fuse.rclone rw 0 0',
      '/dev/sda2 / ext4 rw 0 0',
      '',
    ].join('\n');

    // a hard-mounted share whose server has gone would hang the lstat() of its
    // top, so a listing never asks; a USB stick is read, with its space put back
    expect(mountTops(mounts)).toEqual(['/', '/media/me/USB Stick']);
  });
});

describe('a .trashinfo, read', () => {
  it('should read the path and the date in the [Trash Info] group, URL-decoded', () => {
    expect(
      parseTrashInfo(
        '[Trash Info]\r\nPath=/home/me/a%20b%0Ac%25.txt\r\nDeletionDate=2004-08-31T22:32:08\r\n'
      )
    ).toEqual({ deleted: new Date(2004, 7, 31, 22, 32, 8), path: '/home/me/a b\nc%.txt' });
  });

  it('should read only the [Trash Info] group, and the first of each key in it', () => {
    expect(parseTrashInfo('[Other]\nPath=/no\n[Trash Info]\nPath=/yes\nPath=/again\n')).toEqual({
      path: '/yes',
    });
  });

  it('should be nothing without a path, or with one that does not decode', () => {
    expect(parseTrashInfo('[Trash Info]\nDeletionDate=2004-08-31T22:32:08\n')).toBeUndefined();
    expect(parseTrashInfo('[Trash Info]\nPath=\n')).toBeUndefined();
    expect(parseTrashInfo('[Trash Info]\nPath=/a%E0%A4%A\n')).toBeUndefined();
  });

  it('should keep the path and drop a date that is not one', () => {
    expect(parseTrashInfo('[Trash Info]\nPath=a\nDeletionDate=2024-02-30T00:00:00\n')).toEqual({
      path: 'a',
    });
    expect(parseTrashInfo('[Trash Info]\nPath=a\nDeletionDate=yesterday\n')).toEqual({
      path: 'a',
    });
  });

  it('should read back every date it writes, and nothing the calendar or the clock does not have', () => {
    for (const date of [
      new Date(2004, 7, 31, 22, 32, 8),
      new Date(2024, 1, 29, 0, 0, 0),
      new Date(2024, 11, 31, 23, 59, 59),
    ]) {
      expect(readDeletionDate(deletionDate(date))).toEqual(date);
    }
    // a year under 100 is that year, not one in the 1900s
    expect(readDeletionDate('0099-03-04T05:06:07')?.getFullYear()).toBe(99);
    expect(readDeletionDate('2023-02-29T00:00:00')).toBeUndefined();
    expect(readDeletionDate('2024-13-01T00:00:00')).toBeUndefined();
    expect(readDeletionDate('2024-01-01T24:00:00')).toBeUndefined();
    expect(readDeletionDate('2024-01-01T00:60:00')).toBeUndefined();
    // a fraction or a zone some other program added is not read
    expect(readDeletionDate('2024-01-01T01:02:03.5+02:00')).toEqual(new Date(2024, 0, 1, 1, 2, 3));
  });
});

/**
 * A `$I` record as the shell writes one: version 2 from Windows 10 on, version 1
 * before. Written here to the layout, so that reading it is tested on every
 * platform; the Windows jobs in `trash.test.ts` read real ones.
 */
function record(original: string, when: Date, version: 1 | 2 = 2): Buffer {
  const head = Buffer.alloc(24);
  head.writeBigUInt64LE(BigInt(version), 0);
  head.writeBigUInt64LE(1234n, 8);
  head.writeBigUInt64LE(BigInt(when.getTime() + 11_644_473_600_000) * 10_000n, 16);
  const text = Buffer.from(`${original}\u0000`, 'utf16le');
  if (version === 1) {
    const field = Buffer.alloc(520);
    text.copy(field);
    return Buffer.concat([head, field]);
  }
  const count = Buffer.alloc(4);
  count.writeUInt32LE(text.length / 2, 0);
  return Buffer.concat([head, count, text]);
}

describe('the Recycle Bin, read back', () => {
  const when = new Date(Date.UTC(2024, 5, 15, 9, 5, 7));

  it('should read both layouts of a $I record', () => {
    for (const version of [1, 2] as const) {
      expect(parseRecord(record('C:\\Users\\me\\a ü 日本.txt', when, version))).toEqual({
        deleted: when,
        original: 'C:\\Users\\me\\a ü 日本.txt',
      });
    }
  });

  it('should be nothing for a record in neither layout, or cut short', () => {
    expect(parseRecord(Buffer.alloc(10))).toBeUndefined();
    const three = record('C:\\a', when);
    three.writeBigUInt64LE(3n, 0);
    expect(parseRecord(three)).toBeUndefined();
    expect(parseRecord(record('C:\\a', when).subarray(0, 30))).toBeUndefined();
    expect(parseRecord(record('C:\\a', when, 1).subarray(0, 100))).toBeUndefined();
    expect(parseRecord(record('', when))).toBeUndefined();
  });

  it("should find the user's bin on every drive whoami and the drive list name", () => {
    const out = '"desktop\\me","S-1-5-21-1004336348-1177238915-682003330-512"\r\nC:\\\r\nE:\\\r\n';

    expect(binsFrom(out)).toEqual([
      'C:\\$Recycle.Bin\\S-1-5-21-1004336348-1177238915-682003330-512',
      'E:\\$Recycle.Bin\\S-1-5-21-1004336348-1177238915-682003330-512',
    ]);
    expect(() => binsFrom('C:\\\r\n')).toThrow('Windows did not say who the user is');
  });

  /** A drive's bin for one user, made in a temp directory, with one item in it. */
  function bin(prefix: string) {
    const root = made(prefix);
    const dir = join(root, '$Recycle.Bin', 'S-1-5-21-1');
    mkdirSync(dir, { recursive: true });
    const original = join(root, 'a.txt');
    writeFileSync(join(dir, '$RABC123.txt'), 'trashed');
    writeFileSync(join(dir, '$IABC123.txt'), record(original, when));
    return { dir, original, path: join(dir, '$RABC123.txt'), record: join(dir, '$IABC123.txt') };
  }

  it('should list every record that has its item beside it, and skip a bin that is not there', async () => {
    const { dir, original, path } = bin('sigil-restore-bin-');
    // a record whose item has gone, and what else a bin holds
    writeFileSync(join(dir, '$IGONE.txt'), record(join(dir, 'gone.txt'), when));
    writeFileSync(join(dir, 'desktop.ini'), '');

    expect(await readBins([join(dir, '..', 'S-1-5-21-2'), dir])).toEqual([
      { deleted: when, original, path },
    ]);
  });

  it('should restore an item and remove its $I record', async () => {
    const { original, path, record } = bin('sigil-restore-bin-one-');

    await restoreRecycled(path, original);

    expect(readFileSync(original, 'utf8')).toBe('trashed');
    expect(existsSync(path)).toBe(false);
    expect(existsSync(record)).toBe(false);
  });

  it('should refuse while something is at the original path, and leave the item and its record', async () => {
    const { original, path, record } = bin('sigil-restore-bin-taken-');
    writeFileSync(original, 'new');

    await expect(restoreRecycled(path, original)).rejects.toMatchObject({ code: 'EEXIST' });
    expect(readFileSync(original, 'utf8')).toBe('new');
    expect(existsSync(path)).toBe(true);
    expect(existsSync(record)).toBe(true);
  });

  it('should refuse what is not a $R item with its record beside it', async () => {
    const { dir, original, path, record } = bin('sigil-restore-bin-none-');
    writeFileSync(join(dir, 'plain.txt'), '');

    await expect(restoreRecycled(join(dir, 'plain.txt'), original)).rejects.toThrow(
      'the Recycle Bin has no record of it'
    );
    rmSync(record);
    await expect(restoreRecycled(path, original)).rejects.toThrow(
      'the Recycle Bin has no record of it'
    );
    expect(existsSync(path)).toBe(true);
    expect(existsSync(original)).toBe(false);
  });
});

describe('listTrash() and restoreFromTrash()', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;

  afterEach(() => {
    Object.defineProperty(process, 'platform', platform);
    vi.unstubAllEnvs();
  });

  function as(value: NodeJS.Platform): void {
    Object.defineProperty(process, 'platform', { ...platform, value });
  }

  it('should refuse an item without both of its paths', async () => {
    await expect(restoreFromTrash({ original: '', path: 'a' })).rejects.toThrow(TypeError);
    await expect(restoreFromTrash({ original: 'a', path: '' })).rejects.toThrow(TypeError);
    await expect(restoreFromTrash(undefined as never)).rejects.toThrow(TypeError);
  });

  it('should not list the macOS Trash, and say why rather than answer that it is empty', async () => {
    as('darwin');

    const err = await listTrash().catch((e: unknown) => e);

    expect((err as Error).message).toMatch(/^Could not list the trash: .*Full Disk Access/);
    expect(codeOf(err)).toBe('ENOTSUP');
  });

  it('should restore from a .Trash on macOS, and refuse a path that is not in one', async () => {
    as('darwin');
    const root = made('sigil-restore-macos-');
    mkdirSync(join(root, '.Trash'));
    writeFileSync(join(root, '.Trash', 'a.txt'), 'a');
    writeFileSync(join(root, 'loose.txt'), 'loose');

    const err = await restoreFromTrash({
      original: join(root, 'moved.txt'),
      path: join(root, 'loose.txt'),
    }).catch((e: Error) => e);

    expect((err as Error).message).toContain(
      `Could not restore ${join(root, 'moved.txt')} from the trash: it is not in a trash`
    );
    expect(existsSync(join(root, 'loose.txt'))).toBe(true);
    expect(
      await restoreFromTrash({ original: join(root, 'a.txt'), path: join(root, '.Trash', 'a.txt') })
    ).toBe(join(root, 'a.txt'));
    expect(readFileSync(join(root, 'a.txt'), 'utf8')).toBe('a');
  });

  it.runIf(FREEDESKTOP)(
    'should list what trash() moved on Linux and restore it, and refuse over what is there now',
    async () => {
      as('linux');
      const root = made('sigil-restore-linux-');
      vi.stubEnv('XDG_DATA_HOME', join(root, 'data'));
      const file = join(root, 'a.txt');
      writeFileSync(file, 'a');
      const path = await trash(file);

      // only this test's own trash: a Linux runner's mounts are read too, and
      // whatever is in them is somebody else's
      const items = (await listTrash()).filter((item) => item.path.startsWith(root + sep));
      expect(items.map(({ original, path }) => ({ original, path }))).toEqual([
        { original: file, path },
      ]);

      writeFileSync(file, 'new');
      const err = await restoreFromTrash(items[0]!).catch((e: unknown) => e);
      expect((err as Error).message).toContain(
        `Could not restore ${file} from the trash: something is already there`
      );
      expect(codeOf(err)).toBe('EEXIST');
      expect(readFileSync(path, 'utf8')).toBe('a');

      rmSync(file);
      expect(await restoreFromTrash(items[0]!)).toBe(file);
      expect(readFileSync(file, 'utf8')).toBe('a');
    }
  );
});
