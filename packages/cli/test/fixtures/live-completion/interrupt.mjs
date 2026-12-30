/**
 * Types a tab into an interactive shell on a pty, presses Ctrl-C while the app is
 * still starting, and says what the prompt and the app did, as JSON on stdout:
 *
 *   bun interrupt.mjs SHELL SCRIPT  ->  {"appGone":true,"back":true,"backMs":120}
 *
 * For `completion-live-interrupt.test.ts` (SIG-864). Run under Bun because Node has
 * no pty, for the reason `hang-up.mjs` gives. `SHELL` is the path of a bash or
 * a zsh and `SCRIPT` is the completion script the shell sources.
 *
 * The program is a shell function that starts a `sleep` and waits for it, so it
 * never answers and the tab is held for as long as the script lets it. Its pid is
 * written to a file, which is both how the harness knows the app has started and
 * what it asks about afterwards. `backMs` is Ctrl-C until the shell runs the next
 * command typed, and `appGone` is whether that `sleep` has ended a second after
 * that.
 *
 * `LIVE_GAP` names a file that appears a moment after the Ctrl-C, for a script that
 * was edited to wait for it (SIG-1542).
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

if (typeof Bun === 'undefined') {
  console.error('interrupt needs a pty, which Node does not have: run it with bun');
  process.exit(1);
}

const [shell, script] = process.argv.slice(2);
const zsh = basename(shell).startsWith('zsh');
const dir = mkdtempSync(join(tmpdir(), 'sigil-live-interrupt-'));
const pidFile = join(dir, 'pid');
const gapFile = join(dir, 'gap');
let seen = '';

/** Waits for a condition, polling, and says whether it came true in time. */
async function until(check, ms) {
  const started = performance.now();
  while (performance.now() - started < ms) {
    if (check()) {
      return true;
    }
    await Bun.sleep(10);
  }
  return false;
}

/** Whether a process is still there. */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

let child;
try {
  child = Bun.spawn(zsh ? [shell, '-f', '-i'] : [shell, '--norc', '--noprofile', '-i'], {
    env: {
      ...process.env,
      HISTFILE: '/dev/null',
      LIVE_GAP: gapFile,
      LIVE_PID: pidFile,
      PROMPT: 'READY> ',
      PS1: 'READY> ',
      TERM: 'xterm',
    },
    terminal: {
      cols: 100,
      data(_terminal, data) {
        seen += Buffer.from(data).toString('utf8');
      },
      rows: 30,
    },
  });
  const type = (text) => child.terminal.write(text);

  await until(() => seen.includes('READY> '), 10_000);
  if (zsh) {
    type('autoload -Uz compinit && compinit -u -d /dev/null\n');
  }
  type('liveapp() { sleep 600 & echo $! > "$LIVE_PID"; wait; }\n');
  type(`source '${script}'\n`);
  // a command's own output is the proof the lines before it have run
  type('echo LOADED_$((1+1))\n');
  await until(() => /LOADED_2\r?\n/.test(seen), 20_000);

  type('liveapp get \t');
  await until(() => {
    try {
      return readFileSync(pidFile, 'utf8').trim() !== '';
    } catch {
      return false;
    }
  }, 20_000);
  const pid = Number(readFileSync(pidFile, 'utf8'));

  const mark = seen.length;
  const pressed = performance.now();
  type('\x03');
  setTimeout(() => writeFileSync(gapFile, ''), 200);
  // what is typed now is read once the tab has let go, which is the moment measured
  type('\x15echo BACK_$((1+1))\n');
  const back = await until(() => /BACK_2\r?\n/.test(seen.slice(mark)), 30_000);
  const backMs = Math.round(performance.now() - pressed);

  await Bun.sleep(1000);
  process.stdout.write(`${JSON.stringify({ appGone: !alive(pid), back, backMs })}\n`);
  if (alive(pid)) {
    process.kill(pid, 'SIGKILL');
  }
} finally {
  child?.kill('SIGKILL');
  rmSync(dir, { force: true, recursive: true });
}
// the terminal keeps this process alive, and what it had to say is already out
process.exit(0);
