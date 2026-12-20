import { readdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Running a demo the way `demos.test.ts` does, as a module two readers share.
 *
 * `demos.test.ts` spawns every demo and pins what the drawing ones printed, and
 * `website/scripts/capture-transcripts.ts` spawns the same files to give the
 * website's Examples pages the real output to draw. Two copies of "what a demo is
 * run in" would come to disagree about the one thing the pinned drawings depend
 * on -- which variables reach the child -- so the environment, the list of demos
 * and the normalization of what they print are written once, here, and both import
 * them. Nothing here imports vitest, for the reason `guides.ts` does not: the
 * capture script is run by hand with `node`, outside a test runner.
 */

/** The repository root. */
export const root: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** Where the demos are. */
export const demos: string = resolve(root, 'demos');

/**
 * Every `.js` under `demos/`, including the command modules in subdirectories.
 *
 * @param dir - The directory to read.
 * @returns The files, sorted.
 */
export function scripts(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    // `demos/` is a workspace member -- that is how it gets to import
    // `@ttylabs/sigil` by name without the *root* manifest declaring the
    // dependency, which is what used to put every file of both packages in
    // turbo's global hash. So pnpm writes a `node_modules` here, and a demo is
    // something somebody wrote rather than something a package manager linked.
    // Nothing under it is a `.js` today -- `@ttylabs/sigil` arrives as a
    // symlink, which `isDirectory()` is false for -- so this is a guard against
    // a layout change rather than a fix, and a cheap one
    if (entry.name === 'node_modules') {
      continue;
    }
    if (entry.isDirectory()) {
      found.push(...scripts(path));
    } else if (entry.name.endsWith('.js')) {
      found.push(path);
    }
  }
  return found.sort();
}

/**
 * The variables a demo keeps: the few a child needs to be found, as a recording does.
 * What it draws is not the machine's -- not its colour scheme, its terminal, its locale or
 * whether CI said `FORCE_COLOR` -- and what is left over is `TERM`, which is the one a terminal
 * that draws Unicode has, and which is also what makes Windows answer yes to
 * `unicodeSupported()` where a bare environment would draw every border in ASCII.
 */
const KEPT = new Set([
  'COMSPEC',
  'PATH',
  'PATHEXT',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'TMPDIR',
  'WINDIR',
]);

/**
 * The environment a demo is run in, as a set of overrides on the process's own:
 * everything is taken away but what `KEPT` names, and the rest is fixed.
 *
 * @param color - What `FORCE_COLOR` is. The pinned drawings are plain, which is `'0'` and a `NO_COLOR`
 *   to outrank anything else; the website draws the basic sixteen colours, `'1'`, which is what its
 *   terminal blocks have tokens for.
 * @returns Variables to set on top of the process's, `undefined` taking one away.
 */
export function pinnedEnvironment(color: '0' | '1' = '0'): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const name of Object.keys(process.env)) {
    if (!KEPT.has(name.toUpperCase())) {
      env[name] = undefined;
    }
  }
  return {
    ...env,
    COLUMNS: '80',
    FORCE_COLOR: color,
    ...(color === '0' ? { NO_COLOR: '1' } : {}),
    TERM: 'xterm-256color',
    // a calendar drawn from a local date is another day's in another zone
    TZ: 'UTC',
    // a demo that makes a directory in the temporary one and prints it wraps its lines on the length
    // of the address, and macOS's is sixty characters where Linux's is five
    ...(process.platform === 'win32' ? {} : { TMPDIR: '/tmp' }),
  };
}

/**
 * What a demo wrote with the machine taken out of it: the checkout's own address, as a path
 * and as a `file:` link, is `to`, and a line ending is `\n`, which a pipe on Windows is not
 * guaranteed to hand over.
 *
 * `03-links.js` links its own file, and the same demo is at another address on every
 * machine. The temporary directories some demos make are the machine's too, and their
 * names are random: the directory is `/tmp` and the six characters `mkdtemp()` appends
 * are `XXXXXX`.
 *
 * @param text - What the demo wrote.
 * @param to - What the checkout's address becomes.
 * @param tmp - This machine's temporary directory. A child is handed `TMPDIR=/tmp`, so this only
 *   matters where that is not honored (Windows), and is a no-op elsewhere.
 * @returns The text.
 */
export function relocated(text: string, to: string, tmp: string): string {
  const here = root.split(sep).join('/');
  const tmpHere = tmp.split(sep).join('/');

  // on Windows what follows the temporary directory is still backslashed, so the mask below
  // would not see it: the rest of that path is written with `/`, as the directory now is
  const slashed = (_: string, rest: string): string => `/tmp${rest.replaceAll('\\', '/')}`;

  return text
    .replaceAll(pathToFileURL(root).href, `file://${to}`)
    .replaceAll(root, to)
    .replaceAll(here, to)
    .replaceAll(tmp, '/tmp')
    .replaceAll(tmpHere, '/tmp')
    .replaceAll(/\/tmp((?:\\[^\\\s'"`]+)+)/g, slashed)
    .replaceAll('\r\n', '\n')
    .replaceAll(/(\/tmp\/sigil-[\w-]*-demo)-[A-Za-z0-9]{6}(?!\w)/g, '$1-XXXXXX');
}

/**
 * The steps of a demo that its own output says something about: each line that holds
 * `phrase`, with the nearest line above it that is not blank and not indented, which is
 * the step's title (what a step prints while it waits is indented, and a handler's line
 * can come between the title and the verdict). A test that passed with these is one that
 * tested less than it says, and the durations file keeps them as notes so CI can count
 * them.
 */
export function excused(stdout: string, phrase: string): string[] {
  const lines = stdout.split(/\r?\n/);
  const found: string[] = [];
  for (const [at, line] of lines.entries()) {
    if (line.includes(phrase)) {
      const title = lines
        .slice(0, at)
        .reverse()
        .find((before) => before.trim() !== '' && !/^\s/.test(before));
      found.push(`${title?.trim() ?? '(no step)'} -- ${line.trim()}`);
    }
  }
  return found;
}
