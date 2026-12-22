/**
 * `sigil mcp`: the server, its signal handling, and the promise that every
 * program it started ends with it (SIG-1268).
 *
 * The protocol is `@ttylabs/mcp/protocol`'s, which `mcpCommand()` serves an
 * app's own commands over too; what is here is only which tools to hand it.
 */

import { describeLimits, type Limits } from './limits.ts';
import { Sessions } from './sessions.ts';
import { driveTools } from './tools.ts';
import { serveTools } from '@ttylabs/mcp/protocol';
import { constants } from 'node:os';

/**
 * What the agent is told when it connects, which is the whole of how to use the tools.
 *
 * @param limits - What the server refuses to start, which the agent is told because
 *   it is the one thing it cannot find out before a call fails.
 * @returns The text.
 */
export function instructions(limits: Limits): string {
  return `Drives a full-screen terminal program the way a person at a keyboard would. app_start runs a program under a pseudo-terminal and returns a session id. app_wait returns its screen as text once it has drawn. app_keys presses keys (down enter ctrl+c) and app_type types text; both return the screen when the output has gone quiet. app_screen reads the screen again, and with format "png" returns a picture of it; app_resize changes its size, and app_stop ends the program and returns how it ended. app_list lists the sessions, running and ended, for when a session id is lost. api_lookup is separate from all of those: it looks an export of the installed @ttylabs/sigil up, or lists a subpath's exports, and starts nothing. A program runs until it is stopped or this server exits, and then it is killed. ${describeLimits(limits)}`;
}

/**
 * The signals that end the server, and the exit status each is conventionally
 * reported as: 128 and the signal's number.
 */
const ENDING = ['SIGHUP', 'SIGINT', 'SIGTERM'] as const;

/**
 * Serves the tools over stdin and stdout until stdin closes.
 *
 * Every session is ended when stdin closes, when a signal ends the server, and
 * -- synchronously, killing what is left -- when the process exits any other
 * way. A server that is itself killed outright cannot do any of it; the ptys
 * close with it and the kernel hangs up each session, which is the one thing
 * left standing between that and a program nobody is looking at.
 *
 * @param version - What `initialize` reports.
 * @param limits - What `app_start` may run. Anything, by default.
 */
export async function serveDriver(version: string, limits: Limits = {}): Promise<void> {
  const sessions = new Sessions(limits);

  const onExit = (): void => sessions.killNow();
  process.on('exit', onExit);

  // `on` and not `once`: a second signal while the first is still waiting out the
  // grace -- an impatient supervisor, a double Ctrl-C -- would take Node's default
  // and end the server with nothing killed, since no `exit` event follows a death
  // by signal. It kills at once instead
  let ending = false;
  const handlers = ENDING.map((signal) => {
    const handler = (): void => {
      const status = 128 + (constants.signals[signal] ?? 0);
      if (ending) {
        sessions.killNow();
        process.exit(status);
      }
      ending = true;
      void sessions.closeAll().finally(() => process.exit(status));
    };
    process.on(signal, handler);
    return [signal, handler] as const;
  });

  try {
    await serveTools({
      instructions: instructions(limits),
      name: 'sigil',
      tools: driveTools(sessions),
      version,
    });
  } finally {
    await sessions.closeAll();
    for (const [signal, handler] of handlers) {
      process.off(signal, handler);
    }
    process.off('exit', onExit);
  }
}
