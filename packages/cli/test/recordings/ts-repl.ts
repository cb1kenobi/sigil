import { load } from './examples.ts';
import { type Script } from './recorder.ts';
import { KEYS } from '@ttylabs/sigil/testing';

/** What `src/repl.ts` exports, typed here rather than through the example's own tsconfig. */
interface ReplModule {
  startRepl(options: Record<string, unknown>): Promise<void>;
}

/** What `src/session.ts` exports, as far as the script uses it. */
interface SessionModule {
  createSession(): {
    complete(
      line: string,
      cursor: number
    ): { from: number; items: readonly { hint: string; label: string }[]; to: number } | undefined;
  };
}

export const tsRepl: Script = {
  name: 'ts-repl',
  title: 'ts-repl: the Node REPL, but TypeScript, drawn inline',
  columns: 80,
  rows: 18,
  inline: true,
  async run(rec) {
    const { startRepl } = await load<ReplModule>('ts-repl', 'repl.ts');
    const { createSession } = await load<SessionModule>('ts-repl', 'session.ts');
    const session = createSession();

    await rec.startInline((terminal) => {
      const control = new AbortController();
      const write = (text: string): void => void terminal.write(`${text}\n`);
      const done = startRepl({
        // the real banner names the Node version, which is the machine's
        banner: false,
        // a property after a `.` is the program's, while a bare name is offered from
        // the context's globals as well -- which are the runtime's, and Node 26 has
        // names Node 24 does not, so the same keys would be a different recording
        completer: (line: string, cursor: number) => {
          const found = session.complete(line, cursor);
          return found === undefined || line[found.from - 1] !== '.'
            ? undefined
            : {
                from: found.from,
                items: found.items.map(({ hint, label }) => ({ hint, label })),
                to: found.to,
              };
        },
        // the real history is a file under the state directory
        historyFile: undefined,
        session,
        signal: control.signal,
        terminal,
        writeErr: write,
        writeOut: write,
      });
      done.catch(() => undefined);
      return async () => {
        control.abort();
        await done.catch(() => undefined);
      };
    });
    await rec.hold(800);
    // a type is stripped, not checked, and the line is highlighted as it is typed
    await rec.type('interface Point { x: number; y: number }');
    await rec.press(KEYS.enter);
    await rec.type('const p: Point = { x: 3, y: 4 }');
    await rec.press(KEYS.enter);
    await rec.hold(600);
    // a `.` completes the properties of what is before it, from the running program
    await rec.type('Math.hy');
    await rec.hold(700);
    rec.expect('hypot');
    await rec.press(KEYS.tab);
    await rec.type('(p.');
    await rec.hold(700);
    rec.poster();
    await rec.type('x, p.y)');
    await rec.hold(400);
    await rec.press(KEYS.enter);
    await rec.hold(800);
    rec.expect(/^5$/m);
    // a line is held while a bracket is open
    await rec.type('const norm = (q: Point): number => {');
    await rec.press(KEYS.enter);
    await rec.type('  return Math.hypot(q.x, q.y)');
    await rec.press(KEYS.enter);
    await rec.type('}');
    await rec.press(KEYS.enter);
    await rec.hold(500);
    // the footer says what the name under the caret is
    await rec.type('norm({ x: 6, y: 8 })');
    await rec.press(KEYS.home);
    await rec.hold(1400);
    await rec.press(KEYS.enter);
    await rec.hold(800);
    rec.expect(/^10$/m);
    await rec.type('p.z.toFixed(2)');
    await rec.press(KEYS.enter);
    await rec.hold(800);
    rec.expect('Uncaught TypeError');
    await rec.hold(1800);
  },
};
