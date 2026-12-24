import { whichSync } from '../../src/which.js';
import { bunPty } from '../bun-pty.js';
import { tempDir } from '../temp.js';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * A stop with `SIGTSTP` and a `fg`, on a real pty under a shell with job control.
 *
 * The shell is not decoration. A process that leads its own session, which is what a
 * pty's direct child is, has an orphaned process group, and the kernel discards a
 * `SIGTSTP` sent to one. Under `bash` with job control the program has a group of its
 * own and stops the way it does at a prompt.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = (name: string): string =>
  JSON.stringify(pathToFileURL(join(root, 'dist', `${name}.mjs`)));

const { bun, skip } = bunPty(whichSync('bun'));

let dir: string;

/** What the program under test does, which it is told in `argv`. */
const APP = `
import { renameSync, writeFileSync } from 'node:fs';
import { createProgress, createSpinner, textPrompt } from ${dist('components')};
import { runApp } from ${dist('app')};
import { text } from ${dist('element')};

const [kind, pid] = process.argv.slice(2);
setInterval(() => {}, 1000);
if (kind === 'spinner') createSpinner().start('working');
if (kind === 'progress') createProgress({ total: 4 }).tick();
if (kind === 'runApp') runApp(() => text('HELLO APP'));
// after the drawing, so that a driver which has read it knows the screen is up
// moved into place, so that it is never read half written
writeFileSync(pid + '.new', String(process.pid));
renameSync(pid + '.new', pid);
if (kind === 'prompt') {
  const name = await textPrompt({ message: 'name?' });
  process.stdout.write('GOT ' + name + ' ');
  process.exit(0);
}
`;

/**
 * Runs under `bun`, which can open a pty: stops the program twice and continues it, and
 * writes out what the terminal was sent in each stretch.
 */
const DRIVER = `
import { existsSync, readFileSync } from 'node:fs';

const [runtime, app, kind, pidFile] = process.argv.slice(2);
let out = '';
const decoder = new TextDecoder();
const shell = Bun.spawn(
  ['bash', '--norc', '--noprofile', '-i', '-c',
    '"$0" "$1" "$2" "$3"; echo "<stopped>"; read x; fg >/dev/null; echo "<stopped>"; read x; fg >/dev/null',
    runtime, app, kind, pidFile],
  { terminal: { cols: 60, rows: 10, data(_, d) { out += decoder.decode(d, { stream: true }); } } }
);

let pid = 0;
const until = async (what, test) => {
  const end = Date.now() + 20000;
  while (!test()) {
    if (Date.now() > end) throw new Error('never ' + what + ': ' + JSON.stringify(out));
    await Bun.sleep(10);
  }
};
const state = () =>
  Bun.spawnSync(['ps', '-o', 'stat=', '-p', String(pid)]).stdout.toString().trim();
const count = (needle) => out.split(needle).length - 1;
const drawn = {
  spinner: 'working',
  progress: '25%',
  prompt: 'name?',
  runApp: 'HELLO APP',
}[kind];

const stretches = [];
let mark = 0;
const take = () => {
  stretches.push(out.slice(mark));
  mark = out.length;
};

try {
  await until('started', () => existsSync(pidFile) && out.includes(drawn));
  const read = Number(readFileSync(pidFile, 'utf8'));
  // 0 and -1 are not a process: a signal sent to either goes to the test runner as well
  if (!(read > 1)) throw new Error('no pid: ' + read);
  pid = read;

  for (let round = 1; round <= 2; round++) {
    take();
    // the key itself where the terminal is cooked, which is what sends the signal
    if (round === 2 && (kind === 'spinner' || kind === 'progress')) {
      shell.terminal.write('\\x1a');
    } else {
      process.kill(pid, 'SIGTSTP');
    }
    await until('stopped', () => count('<stopped>') === round && state().startsWith('T'));
    take();
    if (round === 1) {
      // while the shell has the terminal, so no SIGWINCH reaches the program
      shell.terminal.resize(70, 10);
    }
    const before = count(drawn);
    const from = out.length;
    shell.terminal.write('\\n');
    // the whole of the frame before the stretch ends: a row of the app's is as wide as the
    // window, and comes after its text in a write that a read can split
    await until('drawn again', () => count(drawn) > before && !state().startsWith('T')
      && (kind !== 'runApp' || out.slice(from).includes(' '.repeat(70))));
  }
  take();
  if (kind === 'prompt') {
    // a key with no line end after it is drawn only by a program reading in raw mode. A
    // cooked terminal echoes it, which is not a redraw: that starts with a carriage return
    shell.terminal.write('b');
    await until('raw again', () => out.slice(mark).includes('\\r'));
    shell.terminal.write('ob\\r');
    await until('answered', () => out.includes('GOT bob'));
  }
  process.stdout.write(JSON.stringify(stretches));
} finally {
  // SIGKILL ends a stopped process too, so a failure leaves none behind
  if (pid) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {}
  }
  shell.kill('SIGKILL');
}
process.exit(0);
`;

beforeAll(() => {
  if (skip) {
    return;
  }
  if (!existsSync(join(root, 'dist', 'terminal.mjs'))) {
    const built = spawnSync('pnpm', ['build'], { cwd: root, encoding: 'utf-8' });
    if (built.error || built.status !== 0) {
      throw new Error(`build failed:\n${built.error?.message ?? built.stderr}`);
    }
  }
  dir = tempDir('sigil-suspend-');
  writeFileSync(join(dir, 'app.mjs'), APP);
  writeFileSync(join(dir, 'driver.mjs'), DRIVER);
}, 120_000);

/** What the terminal was sent: before the first stop, at it, between, at the second, after. */
function drive(runtime: string, kind: string, name: string): Promise<string[]> {
  return new Promise((done, fail) => {
    const child = spawn(
      bun as string,
      [join(dir, 'driver.mjs'), runtime, join(dir, 'app.mjs'), kind, join(dir, `${name}.pid`)],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', fail);
    child.on('close', (code) => {
      if (code === 0) {
        done(JSON.parse(stdout) as string[]);
      } else {
        fail(new Error(`the driver exited ${code}: ${stderr}`));
      }
    });
  });
}

const HIDE = '\u001b[?25l';
const SHOW = '\u001b[?25h';
const ALT_ON = '\u001b[?1049h';
const ALT_OFF = '\u001b[?1049l';
const PASTE_ON = '\u001b[?2004h';
const PASTE_OFF = '\u001b[?2004l';

/** What each kind has on, which the shell must not be left with. */
const HELD: Record<string, [string, string][]> = {
  spinner: [[SHOW, HIDE]],
  progress: [[SHOW, HIDE]],
  prompt: [
    [SHOW, HIDE],
    [PASTE_OFF, PASTE_ON],
  ],
  runApp: [
    [SHOW, HIDE],
    [PASTE_OFF, PASTE_ON],
    [ALT_OFF, ALT_ON],
  ],
};

describe.skipIf(skip)('Ctrl-Z leaving the cursor hidden (SIG-1448)', () => {
  it('should have a bun to open a pty with', () => {
    expect(bun).not.toBe(undefined);
  });

  describe.each(['node', 'bun'])('under %s', (runtime) => {
    it.each(['spinner', 'progress', 'prompt', 'runApp'])(
      'should give the shell its terminal back and draw a %s again after fg, twice',
      async (kind) => {
        const command = runtime === 'node' ? process.execPath : (bun as string);
        const [, stop1, resumed, stop2, again] = await drive(command, kind, `${kind}-${runtime}`);

        for (const stopped of [stop1, stop2]) {
          for (const [off, on] of HELD[kind]) {
            expect(stopped).toContain(off);
            expect(stopped.lastIndexOf(off)).toBeGreaterThan(stopped.lastIndexOf(on));
          }
        }
        for (const running of [resumed, again]) {
          for (const [off, on] of HELD[kind]) {
            expect(running).toContain(on);
            expect(running.lastIndexOf(on)).toBeGreaterThan(running.lastIndexOf(off));
          }
        }

        // the window was made wider while the program was stopped, and it looked again
        if (kind === 'runApp') {
          // a row of the frame is as wide as the window is now, and not the 60 it was
          expect(resumed).toContain(' '.repeat(70));
        }
      },
      60_000
    );
  });
});
