import { load } from './examples.ts';
import { MemoryFs } from './memory-fs.ts';
import { type Script } from './recorder.ts';
import { provideContext } from '@ttylabs/sigil/renderer';
import { KEYS } from '@ttylabs/sigil/testing';

/** What the scan needs to know about one name. */
interface Info {
  dev: string;
  ino: string;
  kind: 'directory' | 'file' | 'link' | 'other';
  nlink: number;
  size: number;
}

/** The directory the visualizer scans. It is not on any disk. */
const ROOT = '/home/dev';

/** Where the trash is, which is not the machine's. */
const TRASH = '/trash';

const MB = 1_000_000;

/**
 * A home directory with something to find in it: a few things that are very large,
 * a lot that are small, and every kind of file the map has a colour for.
 *
 * Sizes are written as arithmetic over a counter, so the tree is the same on every
 * run and nothing has to be on a disk.
 */
function home(): MemoryFs {
  const files: Record<string, number> = {
    [`${ROOT}/Downloads/ubuntu-24.04-desktop.iso`]: 5_800 * MB,
    [`${ROOT}/Downloads/holiday-2026.mkv`]: 2_100 * MB,
    [`${ROOT}/Downloads/backup-2026-10.tar.gz`]: 1_400 * MB,
    [`${ROOT}/Downloads/installer.dmg`]: 640 * MB,
    [`${ROOT}/Downloads/report.pdf`]: 4.8 * MB,
    [`${ROOT}/Downloads/notes.txt`]: 12_000,
    [`${ROOT}/Projects/website/.next/cache/webpack.pack`]: 410 * MB,
    [`${ROOT}/Projects/website/.next/server/app.js`]: 38 * MB,
    [`${ROOT}/Projects/website/src/index.tsx`]: 9_000,
    [`${ROOT}/Projects/sigil/dist/sigil.mjs`]: 6 * MB,
    [`${ROOT}/Projects/sigil/src/index.ts`]: 31_000,
    [`${ROOT}/Projects/sigil/.git/objects/pack/pack-1.pack`]: 190 * MB,
    [`${ROOT}/Music/Albums/first.flac`]: 410 * MB,
    [`${ROOT}/Music/Albums/second.flac`]: 360 * MB,
    [`${ROOT}/Documents/accounts.xlsx`]: 2.4 * MB,
    [`${ROOT}/Documents/thesis.docx`]: 11 * MB,
  };
  // photographs, about the size a phone makes them
  for (let n = 1; n <= 24; n++) {
    files[`${ROOT}/Pictures/Holiday/IMG_${String(1000 + n)}.jpg`] = (3.1 + ((n * 7) % 9) / 5) * MB;
  }
  // a dependency tree: many small files in many directories
  const packages = ['react', 'next', 'typescript', 'rolldown', 'shiki', 'zod', 'vite', 'oxc'];
  for (const [index, name] of packages.entries()) {
    for (let n = 1; n <= 6; n++) {
      files[`${ROOT}/Projects/website/node_modules/${name}/lib/part-${n}.js`] =
        (0.4 + ((index * 5 + n * 3) % 11) / 4) * MB * (index === 2 ? 6 : 1);
    }
    files[`${ROOT}/Projects/website/node_modules/${name}/package.json`] = 1_800;
  }
  return new MemoryFs(files);
}

/** The visualizer's calls, over memory. */
function memoryDisk(fs: MemoryFs) {
  const inodes = new Map<string, string>();
  let next = 1;
  const inode = (path: string): string => {
    let ino = inodes.get(path);
    if (ino === undefined) {
      ino = String(next++);
      inodes.set(path, ino);
    }
    return ino;
  };
  return {
    list: async (dir: string) => fs.names(dir),
    remove: async (path: string) => fs.remove(path),
    restore: async (item: { original: string; path: string }) => fs.restore(item),
    root: ROOT,
    stat: async (path: string): Promise<Info> => {
      const node = fs.get(path);
      if (node === undefined) {
        throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
      }
      return {
        dev: '1',
        ino: inode(path),
        kind: node.kind,
        nlink: 1,
        size: node.kind === 'file' ? node.size : 0,
      };
    },
    trash: async (path: string) => fs.trash(path, TRASH),
  };
}

export const diskUsage: Script = {
  name: 'disk-usage',
  title: 'disk-usage: a size-sorted tree beside a treemap',
  columns: 120,
  rows: 30,
  colorLevel: 1,
  async run(rec) {
    const { App, stylesheet } = await load('disk-usage', 'root.tsx');
    const { DiskContext } = await load<{ DiskContext: Parameters<typeof provideContext>[0] }>(
      'disk-usage',
      'disk.ts'
    );
    const disk = memoryDisk(home());

    await rec.start(() => provideContext(DiskContext, disk, App), { sheets: [stylesheet] });
    await rec.hold(2500);
    // the selection is one: the row outlines its rectangle on the map
    await rec.press(KEYS.down);
    await rec.hold(900);
    await rec.press(KEYS.right, KEYS.down);
    await rec.hold(1400);
    // map a directory on its own, and back out
    await rec.press(KEYS.enter);
    rec.expect('Map: ');
    await rec.hold(1800);
    rec.poster();
    await rec.press(KEYS.backspace);
    await rec.hold(1200);
    // the map has the focus: its arrows move to the next tile
    await rec.press(KEYS.tab, KEYS.right, KEYS.down);
    await rec.hold(1400);
    await rec.press(KEYS.tab);
    // the trash starts on Yes, and what it took can be taken back
    await rec.press('t');
    await rec.hold(1500);
    await rec.press(KEYS.enter);
    await rec.hold(1500);
    await rec.press('u');
    await rec.hold(2000);
  },
};
