import { commandRepl, type CommandReplOptions } from '../../src/components/command-repl.js';
import { createHistory } from '../../src/components/repl-history.js';
import { initOption } from '../../src/parser/option/init-option.js';
import {
  createTestTerminal,
  ctrl,
  KEYS,
  tick,
  type TestTerminal,
} from '../../src/testing/index.js';
import { Internal, type ParseState, type Schema } from '../../src/types.js';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** What each command was run with, in order. */
let ran: string[] = [];
/** What `main()` wrote to stdout and stderr. */
let out: string[] = [];
let err: string[] = [];

beforeEach(() => {
  ran = [];
  out = [];
  err = [];
  vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
    out.push(String(chunk));
    return true;
  }) as never);
  vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
    err.push(String(chunk));
    return true;
  }) as never);
});

/** Every session a test started, so one that failed half way cannot hold the terminal. */
const open: Array<{ abort(): void; done: Promise<unknown> }> = [];

afterEach(async () => {
  for (const session of open.splice(0)) {
    session.abort();
    await session.done.catch(() => undefined);
  }
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

function app(): Schema {
  return {
    commands: {
      boom: {
        desc: 'Fails',
        run(): void {
          throw new Error('it broke');
        },
      },
      deploy: {
        args: [{ choices: ['dev', 'staging', 'prod'], desc: 'Where to', name: '<env>' }],
        desc: 'Ship a build',
        options: { '--dry-run': { desc: 'Do nothing' } },
        run(state: ParseState): void {
          ran.push(`deploy ${String(state.argv.env)}${state.argv.dryRun ? ' (dry run)' : ''}`);
        },
      },
      fail: {
        run(): void {
          process.exitCode = 3;
        },
      },
      say: {
        args: [{ name: '<words...>' }],
        run(state: ParseState): void {
          ran.push(JSON.stringify(state.argv.words));
        },
      },
    },
    completion: false,
    name: 'ops',
    schema: false,
    version: '1.2.3',
  };
}

interface Session {
  done: Promise<{ exitCode: number }>;
  term: TestTerminal;
}

async function start(
  opts: Partial<CommandReplOptions> = {},
  term: TestTerminal = createTestTerminal({ columns: 60, rows: 16 })
): Promise<Session> {
  const control = new AbortController();
  const done = commandRepl({
    frameMs: 0,
    schema: app(),
    signal: control.signal,
    terminal: term.terminal,
    ...opts,
  });
  open.push({ abort: () => control.abort(), done });
  done.catch(() => undefined);
  await until(() => expect(screen(term).at(-1)).toMatch(/^ops>/));
  return { done, term };
}

function screen(term: TestTerminal): string[] {
  const lines = term.lines.map((line) => line.trimEnd());
  while (lines.length > 0 && lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
}

async function until(check: () => void): Promise<void> {
  await vi.waitFor(check, { interval: 2, timeout: 2000 });
}

/** Types a line and waits for the prompt to come back under it. */
async function enter(term: TestTerminal, line: string): Promise<void> {
  const before = term.lines.length;
  await term.press(...line, KEYS.enter);
  await until(() => {
    expect(screen(term).at(-1)).toMatch(/^ops>/);
    expect(term.lines.length).toBeGreaterThan(before - 1);
  });
  await tick();
}

describe('commandRepl()', () => {
  it("should run a line through the app's parser", async () => {
    const { term } = await start();
    await enter(term, 'deploy prod --dry-run');
    await until(() => expect(ran).toEqual(['deploy prod (dry run)']));
  });

  it('should split a line the way a shell would', async () => {
    const { term } = await start();
    await enter(term, `say 'two words' "and $HOME" three\\ four`);
    await until(() => expect(ran).toEqual(['["two words","and $HOME","three four"]']));
  });

  it('should render an error and keep going', async () => {
    const { term } = await start();
    await enter(term, 'nope');
    await until(() => expect(err.join('')).toContain('Unexpected argument "nope"'));
    await enter(term, 'boom');
    await until(() => expect(err.join('')).toContain('it broke'));
    await enter(term, 'deploy dev');
    await until(() => expect(ran).toEqual(['deploy dev']));
  });

  it("should resolve with the last command's exit code and leave process.exitCode as it was", async () => {
    process.exitCode = 7;
    const { done, term } = await start();
    await enter(term, 'fail');
    await until(() => expect(process.exitCode).toBe(7));
    await enter(term, 'exit');
    expect(await done).toEqual({ exitCode: 0 });
    expect(process.exitCode).toBe(7);
  });

  it('should resolve with a failing last command', async () => {
    const { done, term } = await start();
    await enter(term, 'deploy dev');
    await enter(term, 'nope');
    await term.press(ctrl('d'));
    expect(await done).toEqual({ exitCode: 2 });
  });

  it('should end on exit and on quit', async () => {
    for (const word of ['exit', 'quit']) {
      const { done, term } = await start();
      await term.press(...word, KEYS.enter);
      expect(await done).toEqual({ exitCode: 0 });
    }
  });

  it('should list the history', async () => {
    const history = createHistory({});
    const { term } = await start({ history });
    await enter(term, 'deploy dev');
    await enter(term, 'history');
    await until(() => expect(out.join('')).toBe('1  deploy dev\n2  history\n'));
  });

  it('should print help and the version and come back to the prompt', async () => {
    const { term } = await start();
    await enter(term, 'deploy --help');
    await until(() => expect(out.join('')).toContain('Usage: ops deploy [options] <env>'));
    out = [];
    await enter(term, '--version');
    await until(() => expect(out.join('')).toBe('1.2.3\n'));
    await enter(term, 'help');
    await until(() => expect(out.join('')).toContain('exit, quit'));
  });

  it('should complete a command with Tab', async () => {
    const { term } = await start();
    await term.press('d', 'e', 'p', KEYS.tab);
    await until(() => expect(screen(term)).toContain('ops> deploy'));
    await term.press(KEYS.tab);
    // the popup lists the environments at the argument
    await until(() => expect(screen(term).join('\n')).toContain('staging'));
  });

  it("should list a command's own options first after a bare dash, and rank by name after more", async () => {
    const { term } = await start();
    await term.press(...'deploy -');
    // nearest first, as declared, where a ranking by length would put --help ahead
    await until(() => expect(screen(term)[1]?.trim()).toMatch(/^--dry-run/));
    await term.press('-', 'h');
    await until(() => expect(screen(term)[1]?.trim()).toMatch(/^--help/));
  });

  it('should show the usage of the command being typed, with the argument picked out', async () => {
    const { term } = await start();
    await term.press(...'deploy ');
    await until(() => expect(screen(term)).toContain('deploy [options] <env>'));
    expect(screen(term)).toContain('Ship a build');
    expect(screen(term)).toContain('<env> Where to');
  });

  it('should go on with a line whose quote is left open', async () => {
    const { term } = await start();
    await term.press(...`say 'one`, KEYS.enter, ...`two'`, KEYS.enter);
    await until(() => expect(ran).toEqual(['["one\\ntwo"]']));
  });

  it('should not carry what a hook did to one line into the next', async () => {
    // each line is a fresh `main()`, and `init*()` copies, so a registry a hook
    // edited is the run's own and the next line starts from the schema again
    const schema = app();
    const seen: boolean[] = [];
    let first = true;
    const deploy = (schema.commands as Record<string, Record<string, unknown>>).deploy!;
    deploy.hooks = {
      async parse({ options }: { options: { add(opt: unknown): Promise<void> } }): Promise<void> {
        if (first) {
          first = false;
          await options.add(await initOption({ format: '--extra' }));
        }
      },
    };
    const run = deploy.run as (state: ParseState) => void;
    deploy.run = (state: ParseState): void => {
      seen.push(state.contexts[0]![Internal].options.find('--extra') !== undefined);
      run(state);
    };
    const { term } = await start({ schema });
    await enter(term, 'deploy dev');
    await enter(term, 'deploy prod');
    await until(() => expect(seen).toEqual([true, false]));
  });

  it('should refuse a schema whose hooks main() refuses, when it opens', async () => {
    // `withReplCommands()` copied `hooks` with a spread, which turns `5` and `[]`
    // into `{}` and hid it from the check the root is built through (SIG-949)
    for (const hooks of [5, [], new Map()]) {
      const term = createTestTerminal({ columns: 60, rows: 16 });
      await expect(
        commandRepl({ schema: { ...app(), hooks } as never, terminal: term.terminal })
      ).rejects.toThrow('Expected command hooks to be a plain object');
    }
  });

  it('should run piped lines with no editing', async () => {
    const term = createTestTerminal({ columns: 60, rows: 16 });
    const stdin = new PassThrough();
    const done = commandRepl({ schema: app(), stdin: stdin as never, terminal: term.terminal });
    stdin.end('deploy dev\nnope\n');
    expect(await done).toEqual({ exitCode: 2 });
    expect(ran).toEqual(['deploy dev']);
  });

  it('should resolve with the code a rejected line left, under errorHandler: false', async () => {
    const schema = app();
    (schema.commands as Record<string, unknown>).halt = {
      run(): void {
        process.exitCode = 3;
        throw new Error('halted');
      },
    };
    const term = createTestTerminal({ columns: 60, rows: 16 });
    const stdin = new PassThrough();
    const errors: unknown[] = [];
    const done = commandRepl({
      onError: (error) => void errors.push(error),
      schema,
      settings: { errorHandler: false },
      stdin: stdin as never,
      terminal: term.terminal,
    });
    stdin.end('halt\n');
    expect(await done).toEqual({ exitCode: 3 });
    expect(errors).toHaveLength(1);
  });

  it("should reject with the signal's reason", async () => {
    const control = new AbortController();
    const term = createTestTerminal({ columns: 60, rows: 16 });
    const done = commandRepl({
      frameMs: 0,
      schema: app(),
      signal: control.signal,
      terminal: term.terminal,
    });
    await until(() => expect(screen(term).at(-1)).toMatch(/^ops>/));
    control.abort(new Error('gone'));
    await expect(done).rejects.toThrow('gone');
  });

  it('should refuse a missing schema', async () => {
    await expect(commandRepl({} as CommandReplOptions)).rejects.toThrow(
      'Expected commandRepl() to be given a schema'
    );
  });
});
