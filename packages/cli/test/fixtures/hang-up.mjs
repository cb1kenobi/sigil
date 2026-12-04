/**
 * Runs a program with its stdout on a pty, hangs the pty up under it, and says how
 * it ended, as JSON on stdout:
 *
 *   bun hang-up.mjs COMMAND [ARG...]  ->  {"code":0,"stderr":"..."}
 *
 * For `hung-up-terminal.test.ts`. Run under Bun because Node has no pty:
 * `Bun.spawn()` with a `terminal` gives the child one for its stdout, and closing
 * that terminal while the child still runs is what a dropped ssh connection or a
 * closed window does -- the child's next write fails `EIO`, which is the whole of
 * what the test is about. POSIX only, like Bun's pty.
 *
 * A pty `terminal` is stdin, stdout and stderr of the child alike, and the test
 * needs stderr to survive the hang-up to say how the program ended. So the child
 * is `sh -c 'exec "$@" 2>FILE'`: the shell points stderr at a file and replaces
 * itself with the program, which is then the only process there is.
 *
 * Bun's terminal makes the child a session leader with the pty as its controlling
 * terminal, so closing it also sends the child SIGHUP, and a program that does not
 * ignore that dies with 129 before it can write. Measured: node with no handler
 * does, and a program that ignores SIGHUP gets `EIO` on every write after. Node
 * resets an inherited `SIG_IGN` on startup, so `trap '' HUP` in the shell does
 * nothing and the program has to ignore it itself, as `ticks` in
 * `main-output/app.mjs` does.
 *
 * The program says `ready` on stdout when it is running, and nothing is closed
 * before then.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

if (typeof Bun === 'undefined') {
  console.error('hang-up needs a pty, which Node does not have: run it with bun');
  process.exit(1);
}

const command = process.argv.slice(2);
if (command.length === 0) {
  console.error('usage: bun hang-up.mjs COMMAND [ARG...]');
  process.exit(2);
}

const dir = mkdtempSync(join(tmpdir(), 'sigil-hang-up-'));
const errFile = join(dir, 'stderr');
try {
  let seen = '';
  let ready;
  const heard = new Promise((settle) => {
    ready = settle;
  });

  const child = Bun.spawn(['sh', '-c', 'exec "$@" 2>"$0"', errFile, ...command], {
    terminal: {
      cols: 80,
      rows: 24,
      data(_terminal, data) {
        seen += Buffer.from(data).toString('utf8');
        if (seen.includes('ready')) {
          ready();
        }
      },
    },
  });
  // a program that ends before it says `ready` has nothing to hang up under
  const ended = child.exited.then(() => 'exited');
  await Promise.race([heard, ended]);

  child.terminal.close();
  const code = await child.exited;
  // a signal is reported the way a shell does, as 128 and its number
  const signalled = child.signalCode ? 128 + (constants.signals[child.signalCode] ?? 0) : code;
  process.stdout.write(
    JSON.stringify({ code: signalled, stderr: readFileSync(errFile, 'utf8') }) + '\n'
  );
} finally {
  rmSync(dir, { force: true, recursive: true });
}
