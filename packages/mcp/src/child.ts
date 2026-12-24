/**
 * The child side of a tool call: take one call over IPC, run the command it
 * names, send back what it came to.
 *
 * The arguments reach the command as `input`, which puts each value on its
 * destination as data. Rebuilt as argv they would lose what argv cannot say: a
 * positional starting with a dash is read as an option, and with unknown options
 * allowed -- the default -- it would be accepted as one and the command would run
 * with the wrong input and nothing said.
 *
 * The same channel says when the server has gone (SIG-1438): it holds its end for
 * as long as this process runs, so a disconnect before the answer is the server
 * dying, `SIGKILL` included, and nothing else is left to end this process.
 */

import { type Answer, type FromChild, KILL_GRACE_MS, type ToChild } from './server.js';
import { listFeatures, main, type ParseState } from '@ttylabs/sigil';
import type { RemoteAnswer, RemoteQuestion } from '@ttylabs/sigil/components/prompt';
import { observeProgress } from '@ttylabs/sigil/output';

/** The call itself, out of what the server sends. */
type Call = Extract<ToChild, { type: 'call' }>;

/**
 * Whether a question can be put to the client as an elicitation (SIG-722): a
 * list of several is `2025-11-25`'s, and a choice is offered by its label, so two
 * choices that share one cannot be told apart.
 *
 * @param question - The question.
 * @param version - The revision the server and the client settled on.
 * @returns Whether to ask it.
 */
function canElicit(question: RemoteQuestion, version: string): boolean {
  if (question.kind === 'multiselect' && version < '2025-11-25') {
    return false;
  }
  const labels = question.choices?.map((choice) => choice.label) ?? [];
  return new Set(labels).size === labels.length;
}

/**
 * An error as the server reports it: its message, its name, and a usage error's
 * `code`.
 *
 * @param err - What was thrown.
 * @returns The description.
 */
function described(err: unknown): Extract<Answer, { ok: false }>['error'] {
  const code = (err as { code?: unknown } | null)?.code;
  const name = (err as { name?: unknown } | null)?.name;
  return {
    ...(typeof code === 'string' ? { code } : {}),
    message: err instanceof Error ? err.message : String(err),
    ...(typeof name === 'string' ? { name } : {}),
  };
}

/**
 * Ends this process as the server ends the child of a cancelled call: asked first,
 * and killed if it is still here after the grace. The timer holds nothing open, so
 * a command that ends itself is not kept waiting for it.
 */
function orphaned(): void {
  process.kill(process.pid, 'SIGTERM');
  setTimeout(() => process.kill(process.pid, 'SIGKILL'), KILL_GRACE_MS).unref();
}

/**
 * Answers the one call the server hands this process.
 *
 * The command runs through a nested `main()` with the app's own schema, so it is
 * matched, parsed and dispatched exactly as from a terminal, and the error is
 * rethrown rather than rendered so that it can be sent. Its return value is what
 * `main()` resolved with, which is the command's own and `undefined` for a command
 * that returned nothing.
 *
 * @param state - The parse state of `mcp --mcp-call`.
 * @throws Where there is no IPC channel, which is a person running it by hand.
 */
export async function answerCall(state: ParseState): Promise<void> {
  const send = process.send?.bind(process);
  if (!send) {
    throw new Error(
      '--mcp-call is how the MCP server runs one tool call, and needs the server to have started it'
    );
  }

  // gone already, while the app was loading, or gone later
  if (process.connected) {
    process.once('disconnect', orphaned);
  } else {
    orphaned();
  }
  // a message sent while the command runs. With no callback, one sent after the
  // server has gone is an `error` event on `process`, which would end a command
  // in the middle of its own cleanup
  const post = (message: FromChild): void => {
    send(message, () => {});
  };

  // the call first, and after it the answers to whatever the command asked
  const waiting = new Map<number, (answer: RemoteAnswer) => void>();
  const call = await new Promise<Call>((resolve) => {
    process.on('message', (raw) => {
      const message = raw as ToChild;
      if (message.type === 'call') {
        resolve(message);
      } else if (message.type === 'elicited') {
        waiting.get(message.id)?.(message.answer);
        waiting.delete(message.id);
      }
    });
  });

  // progress and prompts, where the client can hear and answer them. The prompt
  // module is loaded only then, because most calls never ask anything
  const stops: (() => void)[] = [];
  if (call.progress) {
    stops.push(observeProgress((update) => post({ type: 'progress', ...update })));
  }
  if (call.elicit !== false) {
    const version = call.elicit;
    const { askRemotely } = await import('@ttylabs/sigil/components/prompt');
    let asked = 0;
    stops.push(
      askRemotely((question) => {
        if (!canElicit(question, version)) {
          return undefined;
        }
        const id = ++asked;
        post({ id, question, type: 'elicit' });
        return new Promise((resolve) => waiting.set(id, resolve));
      })
    );
  }

  // the server lists no command with a `default` subcommand, but it reads a tree
  // nothing has parsed: a `parse` hook can add one, which the argv that stops at the
  // command asked for would then run. So the parse is checked before anything runs
  const { hooks } = state.schema;
  const schema: ParseState['schema'] = {
    ...state.schema,
    hooks: {
      ...hooks,
      async afterParse(parsed) {
        await hooks?.afterParse?.(parsed);
        if (parsed.contexts.length !== call.path.length + 1) {
          throw new Error(
            "Not run: the parse did not stop at this tool's command, so another one, such as a default subcommand, would have run"
          );
        }
      },
    },
  };

  let answer: Answer;
  // read here, in this process's own run, and not by the nested one when it asks
  const decided = Object.fromEntries(listFeatures().map((it) => [it.name, it.value]));
  try {
    const ran = await main({
      argv: [...call.path],
      // what this process resolved, so the call is matched against the tools the server
      // listed: the nested run reads the same environment, but the config and the function
      // the app handed the run that started this process are not its to be handed
      decideFeatures: () => decided,
      input: call.arguments,
      schema,
      settings: { errorHandler: false },
    });
    // `errorHandler: false` rethrows, so a failed run is the `catch` below and `ran` is
    // only ever one that returned -- read anyway, because the type says it may not be
    answer = ran.ok ? { ok: true, value: ran.value } : { error: described(ran.error), ok: false };
  } catch (err) {
    answer = { error: described(err), ok: false };
  }

  for (const stop of stops) {
    stop();
  }
  // the command is done: what is left is sending the answer and flushing what it
  // printed, which a closing channel must not cut short
  process.off('disconnect', orphaned);

  await new Promise<void>((resolve) => {
    try {
      send({ type: 'answer', ...answer } satisfies FromChild, () => resolve());
    } catch (err) {
      // a value IPC cannot carry -- a `BigInt`, a cycle -- is the command's
      // answer failing to arrive, which is a failure to report rather than a
      // call that never ends
      send({ error: described(err), ok: false, type: 'answer' } satisfies FromChild, () =>
        resolve()
      );
    }
  });

  // and then end, rather than waiting for the event loop to drain: a command
  // that returns with a pool, a timer or a socket still open would otherwise
  // hold this process, and the call, open for ever. What it printed is flushed
  // first, since the server answers a command that returned nothing with that
  await Promise.all(
    [process.stdout, process.stderr].map(
      (stream) => new Promise<void>((resolve) => stream.write('', () => resolve()))
    )
  );
  process.exit();
}
