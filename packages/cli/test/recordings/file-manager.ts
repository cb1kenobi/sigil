import { load } from './examples.ts';
import { MemoryFs } from './memory-fs.ts';
import { type Script } from './recorder.ts';
import { provideContext } from '@ttylabs/sigil/renderer';
import { KEYS } from '@ttylabs/sigil/testing';
import { posix } from 'node:path';

/** What the manager does to the file system. */
interface Entry {
  kind: 'directory' | 'file' | 'other';
  link: boolean;
  name: string;
  path: string;
  size: number;
}

/** The directory the manager opens in. It is not on any disk. */
const START = '/home/dev/projects';

/** Where the trash is, which is not the machine's. */
const TRASH = '/home/dev/.Trash';

/**
 * A picture for the preview: a sunset over water, 64 by 32, as the bytes of the
 * PNG itself.
 *
 * Written out and not encoded here, because the preview says how big the file is
 * (`255 B`) and a zlib that compresses the same pixels to a different length
 * would make the recording out of date with nothing in the example changed
 * (SIG-845). The pixels were drawn from arithmetic and encoded once by
 * `encodePng()`; what the recording holds is what is below.
 */
const SUNSET =
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAMAAACVQ462AAAAY1BMVEUoKG4yLW88MXBGNnFQOnJaP3NkQ3RuSHV4THaCUXeMVXj/1niWWnmgXnqqY3u0Z3y+bH3IcH7SdX/ceYDmfoEUMloXNV0ZOV8cPGIeP2QhQ2cjRmkmSWwoTW4rUHEtU3MwV3YIlQIVAAAAV0lEQVR4nO3QwQ4AEAgG4DIb3v9lueCGDn/a3KxOrHwVosdgfgSiAw7cgJUbChBg6njFBPvgCbrUUCPzH6C6r4HUxA2VKRNkqvsIQ12hKDkTYAkHHPgEmIUFBrZTSOYVAAAAAElFTkSuQmCC';

/** The picture, as the file system holds it. */
function picture(): Uint8Array {
  return Buffer.from(SUNSET, 'base64');
}

const GUIDE = `# Guide

How the projects fit together.

## Layout

- **src/** holds the code
- **docs/** holds what you are reading
- **assets/** holds the pictures

> Start with the README.
`;

const MAIN = `import { greet } from './greet.ts';

const names = ['Ada', 'Grace', 'Edsger'];

for (const name of names) {
  console.log(greet(name));
}
`;

const GREET = `/** Says hello, politely. */
export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
`;

/** The made-up home directory the recording opens in. */
function home(): MemoryFs {
  return new MemoryFs({
    '/home/dev/Downloads/report.pdf': 480_000,
    '/home/dev/notes.txt': 'remember the milk\n',
    [`${START}/README.md`]: '# Projects\n\nWhat is in here, and where.\n',
    [`${START}/notes.txt`]: 'call the printer\nbook the room\n',
    [`${START}/package.json`]: '{\n  "name": "projects",\n  "private": true\n}\n',
    [`${START}/.gitignore`]: 'node_modules\ndist\n',
    [`${START}/docs/guide.md`]: GUIDE,
    [`${START}/docs/api.md`]: '# API\n\nTwo functions, both small.\n',
    [`${START}/src/main.ts`]: MAIN,
    [`${START}/src/greet.ts`]: GREET,
    [`${START}/assets/sunset.png`]: picture(),
  });
}

/** The manager's calls, over memory. */
function memoryFiles(fs: MemoryFs) {
  let kept: { original: string; path: string } | undefined;
  const entry = (dir: string, name: string): Entry => {
    const path = posix.join(dir, name);
    const node = fs.get(path);
    return {
      kind: node?.kind === 'directory' ? 'directory' : 'file',
      link: false,
      name,
      path,
      size: node?.kind === 'file' ? node.size : 0,
    };
  };
  return {
    copy: async (from: string, to: string) => fs.copy(from, to),
    list: async (dir: string): Promise<Entry[]> => fs.names(dir).map((name) => entry(dir, name)),
    move: async (from: string, to: string) => fs.move(from, to),
    read: async (path: string, limit: number, signal?: AbortSignal) => {
      signal?.throwIfAborted();
      return fs.read(path, limit);
    },
    real: async (path: string) => path,
    remove: async (path: string) => fs.remove(path),
    restore: async (item: { original: string; path: string }) => {
      const back = fs.restore(item);
      kept = undefined;
      return back;
    },
    same: async (a: string, b: string) => a === b,
    start: START,
    taken: async (path: string) => fs.taken(path),
    trash: async (path: string) => {
      kept = { original: path, path: fs.trash(path, TRASH) };
      return kept.path;
    },
  };
}

export const fileManager: Script = {
  name: 'file-manager',
  title: 'file-manager: Miller columns with a preview',
  columns: 120,
  rows: 24,
  async run(rec) {
    const { App, stylesheet } = await load('file-manager', 'root.tsx');
    const { FilesContext } = await load<{ FilesContext: Parameters<typeof provideContext>[0] }>(
      'file-manager',
      'files.ts'
    );
    const files = memoryFiles(home());

    await rec.start(() => provideContext(FilesContext, files, App), { sheets: [stylesheet] });
    await rec.hold(1500);
    // the preview follows the cursor: a directory's listing, then code, then Markdown
    await rec.press(KEYS.down, KEYS.down);
    await rec.hold(900);
    await rec.press(KEYS.down);
    await rec.hold(1200);
    await rec.press(KEYS.down, KEYS.down);
    rec.expect('Projects');
    await rec.hold(1500);
    // into a directory of pictures
    await rec.press('g', KEYS.right);
    await rec.hold(600);
    await rec.press(KEYS.right);
    await rec.hold(2200);
    rec.poster();
    await rec.press(KEYS.left, KEYS.left);
    // dot files are hidden until asked for
    await rec.press('.');
    rec.expect('.gitignore');
    await rec.hold(1200);
    await rec.press('.');
    // a copy, which never writes over anything
    await rec.press('G', 'y', 'p');
    await rec.hold(1200);
    await rec.press(KEYS.enter);
    await rec.hold(1500);
    // and the trash, which can be taken back
    await rec.press('t');
    await rec.hold(1200);
    await rec.press(KEYS.enter);
    await rec.hold(1200);
    await rec.press('u');
    await rec.hold(1800);
  },
};
