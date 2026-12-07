// A terminal over streams the command keeps, for the commands that drive an error path
// from a stdin listener: stdin is a `PassThrough` an event listener writes to, which is
// all a listener on a real stdin is. Not in `commands/`, where it would be a route.
import { createTerminal } from '@ttylabs/sigil/terminal';
import { PassThrough } from 'node:stream';

/**
 * @param {{ onWrite?: (chunk: string) => void }} [opts] - Called before each write, and may throw.
 * @returns The terminal and the stdin to write to.
 */
export function fakeTerminal(opts = {}) {
  const stdout = {
    columns: 40,
    isTTY: true,
    on: () => stdout,
    removeListener: () => stdout,
    rows: 6,
    write(chunk) {
      opts.onWrite?.(String(chunk));
      return true;
    },
  };
  const stdin = Object.assign(new PassThrough(), {
    isTTY: true,
    setRawMode() {
      return stdin;
    },
  });
  const terminal = createTerminal({
    env: {},
    isTTY: true,
    proc: { listenerCount: () => 0, on() {}, removeListener() {} },
    stderr: stdout,
    stdin,
    stdout,
  });
  return { stdin, terminal };
}
