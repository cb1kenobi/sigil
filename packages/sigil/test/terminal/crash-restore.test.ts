import { whichSync } from '../../src/which.js';
import { bunPty } from '../bun-pty.js';
import { tempDir } from '../temp.js';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * A death that runs no JavaScript, on a real pty: what the terminal is sent after it.
 *
 * Under a shell with job control rather than straight on the pty, because the end of a
 * session's leader hangs the terminal up and nothing can write to it then.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = (name: string): string =>
  JSON.stringify(pathToFileURL(join(root, 'dist', `${name}.mjs`)));

const { bun, skip } = bunPty(whichSync('bun'));

let dir: string;

/** The program under test: what it takes is in `argv`, and `SIGUSR2` is its cue to end. */
const APP = `
import { renameSync, writeFileSync } from 'node:fs';
import { runApp } from ${dist('app')};
import { text } from ${dist('element')};
import { createTerminal } from ${dist('terminal')};

const [kind, pid] = process.argv.slice(2);
let app;
if (kind === 'cursor') {
  createTerminal().hideCursor();
} else {
  app = runApp(() => text('HELLO APP'), {
    detect: false,
    mouse: { motion: true },
    terminal: createTerminal({ crashRestore: kind !== 'off' }),
  });
}
const timer = setInterval(() => {}, 1000);
process.on('SIGUSR2', () => {
  if (kind === 'exit') process.exit(0);
  if (kind === 'quit') {
    clearInterval(timer);
    app.exit(0);
  }
  if (kind === 'abort') process.abort();
});
setTimeout(() => {
  writeFileSync(pid + '.new', String(process.pid));
  renameSync(pid + '.new', pid);
}, 100);
`;

/** Runs under `bun`, which can open a pty: ends the program, and says what was written. */
const DRIVER = `
import { existsSync, readFileSync } from 'node:fs';

const [runtime, app, kind, pidFile] = process.argv.slice(2);
let out = '';
const decoder = new TextDecoder();
// no core dump, where Linux is asked for one: the kernel writes it before it closes what
// the process had open, and Bun's is large. Nor what Node says as it aborts
const shell = Bun.spawn(
  ['bash', '--norc', '--noprofile', '-i', '-c',
    '{ echo 0 > /proc/self/coredump_filter; } 2>/dev/null; "$0" "$1" "$2" "$3" 2>/dev/null; echo "<back>"; read x',
    runtime, app, kind, pidFile],
  { terminal: { cols: 60, rows: 10, data(_, d) { out += decoder.decode(d, { stream: true }); } } }
);
const until = async (what, test) => {
  const end = Date.now() + 20000;
  while (!(await test())) {
    if (Date.now() > end) {
      const state = pid && (await ps('-o', 'stat=,wchan=,command=', '-p', String(pid)));
      throw new Error('never ' + what + ': ' + state + ' ' + JSON.stringify(out));
    }
    await Bun.sleep(10);
  }
};
// waited for and not spawnSync(), which would leave what the pty has to say unread
const ps = async (...args) => (await new Response(Bun.spawn(['ps', ...args]).stdout).text()).trim();
// a zombie is a process that has ended, whoever has still to read its status
const alive = async (p) => !/^(Z.*)?$/.test(await ps('-o', 'stat=', '-p', p));

let pid = 0;
try {
  await until('started', () => existsSync(pidFile));
  const read = Number(readFileSync(pidFile, 'utf8'));
  // 0 and -1 are not a process: a signal sent to either goes to the test runner as well
  if (!(read > 1)) throw new Error('no pid: ' + read);
  pid = read;
  const waiting = (await ps('-axo', 'pid=,ppid=,command=')).split('\\n')
    .map((line) => line.trim().split(/\\s+/))
    .filter(([, parent, command]) => Number(parent) === pid && command.endsWith('sh'))
    .map(([child]) => child);
  const before = out.length;
  if (kind === 'stopped') {
    process.kill(pid, 'SIGTSTP');
    await until('stopped', async () => (await ps('-o', 'stat=', '-p', String(pid))).startsWith('T'));
    await until('back', () => out.includes('<back>'));
  }
  process.kill(pid, ['abort', 'exit', 'quit'].includes(kind) ? 'SIGUSR2' : 'SIGKILL');
  await until('ended', async () => out.includes('<back>') && !(await alive(String(pid))));
  // whatever it writes is written before it ends
  await until('left alone', async () => !(await Promise.all(waiting.map(alive))).includes(true));
  // and read from the pty after
  await Bun.sleep(100);
  process.stdout.write(JSON.stringify({ after: out.slice(before), waiting: waiting.length }));
} finally {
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
  dir = tempDir('sigil-crash-restore-');
  writeFileSync(join(dir, 'app.mjs'), APP);
  writeFileSync(join(dir, 'driver.mjs'), DRIVER);
}, 120_000);

/** What the terminal was sent from the end on, and how many processes were waiting for it. */
function drive(runtime: string, kind: string): Promise<{ after: string; waiting: number }> {
  return new Promise((done, fail) => {
    const command = runtime === 'node' ? process.execPath : (bun as string);
    const child = spawn(
      bun as string,
      [
        join(dir, 'driver.mjs'),
        command,
        join(dir, 'app.mjs'),
        kind,
        join(dir, `${kind}-${runtime}.pid`),
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', fail);
    child.on('close', (code) => {
      if (code === 0) {
        done(JSON.parse(stdout) as { after: string; waiting: number });
      } else {
        fail(new Error(`the driver exited ${code}: ${stderr}`));
      }
    });
  });
}

/** What undoes a full-screen app with the mouse on: the mouse, the paste markers, the screen, the cursor. */
const UNDO = ['\u001b[?1003l', '\u001b[?1006l', '\u001b[?2004l', '\u001b[?1049l', '\u001b[?25h'];

/** How many times each of them was written. */
const counts = (out: string): number[] => UNDO.map((seq) => out.split(seq).length - 1);

describe.skipIf(skip)('a crash that left the mouse reporting into the shell', () => {
  it('should have a bun to open a pty with', () => {
    expect(bun).not.toBe(undefined);
  });

  describe.each(['node', 'bun'])('under %s', (runtime) => {
    it.concurrent.each(['abort', 'kill'])(
      // all but the screen a second time, in case the shell's own words split the first
      'should put the terminal back after the process is ended by %s',
      async (kind) => {
        const { after, waiting } = await drive(runtime, kind);
        expect(waiting).toBe(1);
        expect(counts(after)).toStrictEqual([2, 2, 2, 1, 2]);
        // the process may have died inside a frame, which hides everything after it
        expect(after).toContain(`\u001b[?2026l${UNDO[0]}`);
      },
      60_000
    );

    it.concurrent.each(['quit', 'exit', 'stopped'])(
      // leaving the alternate screen twice would move the cursor over the shell's own output
      'should write nothing more after the terminal was given back by %s',
      async (kind) => {
        const { after, waiting } = await drive(runtime, kind);
        expect(waiting).toBe(1);
        expect(counts(after)).toStrictEqual([1, 1, 1, 1, 1]);
      },
      60_000
    );

    it.concurrent.each(['off', 'cursor'])(
      'should start no process with %s',
      async (kind) => {
        const { after, waiting } = await drive(runtime, kind);
        expect(waiting).toBe(0);
        expect(counts(after)).toStrictEqual([0, 0, 0, 0, 0]);
      },
      60_000
    );
  });
});
