// A program that holds a child of its own and says both pids, so a test can ask
// whether either is alive once the server that started it is gone.
//
//   hold.mjs              ends on a hangup, as a program does by default
//   hold.mjs ignore       ignores the hangup and the termination signal, so only a kill ends it
//   hold.mjs mixed        ends on a hangup itself, and holds a child that ignores it
//   hold.mjs detached     ends on a hangup, and holds a child it detached from its own group and console
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ignore = process.argv[2] === 'ignore';
if (ignore) {
  process.on('SIGHUP', () => {});
  process.on('SIGTERM', () => {});
}

const child = spawn(
  process.execPath,
  [
    join(dirname(fileURLToPath(import.meta.url)), 'held.mjs'),
    ...(process.argv[2] === 'mixed' ? ['ignore'] : process.argv.slice(2, 3)),
  ],
  {
    // detached is a session of its own on POSIX and no console at all on Windows
    detached: process.argv[2] === 'detached',
    stdio: ['ignore', 'pipe', 'ignore'],
  }
);
// said once the child has installed its handlers: a signal that arrives before them is the default's
child.stdout.once('data', () => process.stdout.write(`pids ${process.pid} ${child.pid}\r\n`));
// ends by itself after two minutes, so a test that fails to kill it leaves nothing for ever
setTimeout(() => process.exit(0), 120_000);
