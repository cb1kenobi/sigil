import { commandLine } from '../../src/components/command-repl.js';
import { Repl } from '../../src/components/repl.js';
import { box, renderToLines } from '../../src/element/index.js';
import { renderHelp } from '../../src/help/index.js';
import { CLIError, errorHandler, main } from '../../src/index.js';
import { createInput } from '../../src/input/index.js';
import { flush } from '../../src/signals/index.js';
import { createTestTerminal, KEYS } from '../../src/testing/index.js';
import { themedCascade } from '../../src/theme/index.js';
import type { ParseState, Schema } from '../../src/types.js';
import { removeTempDirs, tempDir } from '../temp.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

afterAll(removeTempDirs);

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

/** What each command ran with. */
let ran: string[] = [];

function app(): Schema {
  ran = [];
  return {
    commands: {
      boom: {
        run(): void {
          throw new Error('it broke');
        },
      },
      deploy: {
        args: [{ choices: ['dev', 'staging', 'prod'], desc: 'Where to', name: '<env>' }],
        desc: 'Ship a build',
        options: { '--region [r]': { choices: ['us', 'eu'], desc: 'Which region' } },
        run(state: ParseState): void {
          ran.push(`deploy ${String(state.argv.env)}`);
        },
      },
      fail: {
        run(): void {
          process.exitCode = 3;
        },
      },
      // returns data, and opts in to a serializer
      list: {
        format: true,
        run(): { name: string }[] {
          return [{ name: 'a' }, { name: 'b' }];
        },
      },
      // returns nothing at all
      nothing: {
        run(): void {},
      },
      slow: {
        async run(): Promise<void> {
          await new Promise<void>((resolve) => {
            finishSlow = resolve;
          });
        },
      },
      // fails once it is let go, which is after a host has had its say
      slowfail: {
        async run(): Promise<void> {
          await new Promise<void>((resolve) => {
            finishSlow = resolve;
          });
          throw new Error('quota exceeded');
        },
      },
    },
    completion: false,
    name: 'ops',
    schema: false,
  };
}

/** Lets the `slow` command that is running finish. */
let finishSlow: () => void = () => undefined;

/** A sink that keeps what it was given. */
function sink(): { text(): string; write(text: string): boolean } {
  const chunks: string[] = [];
  return {
    text: () => chunks.join(''),
    write(text: string): boolean {
      chunks.push(text);
      return true;
    },
  };
}

/** Lets a key act, and the effect that draws its consequence run. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
  flush();
}

describe('commandLine()', () => {
  it('should leave a hooks main() refuses for it to refuse when a line runs, and not copy it into {}', async () => {
    // opened over a schema that is fine, then changed: the tree is built once and
    // each line is a fresh `main()`, so this is where the value capture sees it.
    // A spread turns `5` and `[]` into `{}`, and the line ran (SIG-949)
    for (const hooks of [5, [], new Map()]) {
      const schema = app();
      const line = await commandLine({ schema });
      (schema as { hooks?: unknown }).hooks = hooks;
      const stderr: string[] = [];

      await line.run('deploy dev', { stderr: { write: (text: string) => void stderr.push(text) } });

      expect(ran).toEqual([]);
      expect(stderr.join('')).toContain('Expected hooks to be a plain object');
      line.dispose();
      process.exitCode = undefined;
    }
  });

  it("should complete for a Repl() placed in a layout of the app's own", async () => {
    const line = await commandLine({ schema: app() });
    const term = createTestTerminal({ columns: 40, rows: 10 });
    const element = Repl({ completer: line.completer, onSubmit: () => undefined });
    const root = box({ 'flex-direction': 'column', height: 10, width: 40 }, element);
    const input = createInput({ root, terminal: term.terminal });
    input.focus.focus(element);
    const picture = (): string[] =>
      renderToLines(root, { cascade: themedCascade(), colorLevel: 0, width: 40 })
        .map((row) => row.trimEnd())
        .filter((row) => row !== '');

    await term.press('d', 'e', 'p', KEYS.tab);
    await settle();
    expect(picture()[0]).toBe('> deploy');
    // the popup lists the environments at the argument, under the word
    expect(picture().map((row) => row.trim())).toContain('staging');
    input.stop();
    line.dispose();
  });

  it('should say where the cursor is: the chain, the argument, and the usage', async () => {
    const line = await commandLine({ schema: app() });
    const at = line.at('deploy pr', 9);
    expect(at.contexts.map((cmd) => cmd.name)).toEqual(['deploy', 'ops']);
    expect(at.argument?.name).toBe('env');
    expect(at.option).toBeUndefined();
    expect(at.value).toBe(false);
    expect(at.usage?.parts.find((part) => part.current)?.text).toBe('<env>');
    line.dispose();
  });

  it('should say which option the cursor is giving a value to', async () => {
    const line = await commandLine({ schema: app() });
    const at = line.at('deploy --region ', 16);
    expect(at.option?.name).toBe('region');
    expect(at.option?.choices).toEqual(['us', 'eu']);
    expect(at.value).toBe(true);
    line.dispose();
  });

  it('should hand a help pane the chain helpView() describes', async () => {
    const line = await commandLine({ schema: app() });
    const at = line.at('deploy ', 7);
    const help = renderHelp({ contexts: [...at.contexts] }, { name: 'ops', width: 60 });
    expect(help).toContain('Usage: ops deploy [options] <env>');
    expect(help).toContain('Which region');
    // an empty line is the program's own help
    expect(line.at('', 0).contexts.map((cmd) => cmd.name)).toEqual(['ops']);
    line.dispose();
  });

  it('should be asked again in an effect when a module it waited on lands', async () => {
    const dir = tempDir('sigil-command-line-');
    mkdirSync(join(dir, 'commands'));
    writeFileSync(
      join(dir, 'commands', 'deploy.mjs'),
      "export default { desc: 'Ship a build', options: { '--force': {} }, run() {} };\n"
    );
    // the module is held here: it is asked for 80 ms after the word names it, which a
    // loaded machine can take to draw the first picture (SIG-1443)
    let land: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      land = resolve;
    });
    const line = await commandLine({
      importModule: async (url) => {
        await held;
        return import(url);
      },
      schema: {
        baseDir: dir,
        commands: './commands',
        completion: false,
        help: false,
        schema: false,
      },
    });
    const term = createTestTerminal({ columns: 40, rows: 10 });
    const element = Repl({
      footer: (text, cursor) =>
        line
          .at(text, cursor)
          .usage?.parts.map((part) => part.text)
          .join(' '),
      onSubmit: () => undefined,
    });
    const root = box({ 'flex-direction': 'column', height: 10, width: 40 }, element);
    const input = createInput({ root, terminal: term.terminal });
    input.focus.focus(element);
    const picture = (): string[] =>
      renderToLines(root, { cascade: themedCascade(), colorLevel: 0, width: 40 })
        .map((row) => row.trimEnd())
        .filter((row) => row !== '');

    await term.press(...'deploy ');
    await settle();
    // nothing to say until the module is read
    expect(picture()).toEqual(['> deploy']);

    land();
    await vi.waitFor(
      async () => {
        await settle();
        expect(picture()).toContain('deploy [options]');
      },
      { interval: 10, timeout: 2000 }
    );
    input.stop();
    line.dispose();
  });

  it('should run a line, capture what it printed, and answer with its exit code', async () => {
    const line = await commandLine({ schema: app() });
    const out = sink();
    const err = sink();
    process.exitCode = 9;

    expect((await line.run('deploy dev', { stderr: err, stdout: out })).exitCode).toBe(0);
    expect(ran).toEqual(['deploy dev']);
    expect((await line.run('--help', { stderr: err, stdout: out })).exitCode).toBe(0);
    expect(out.text()).toContain('Usage: ops');
    expect((await line.run('boom', { stderr: err, stdout: out })).exitCode).toBe(1);
    expect(err.text()).toContain('it broke');
    expect((await line.run('fail', { stderr: err, stdout: out })).exitCode).toBe(3);
    // and the process's is put back each time
    expect(process.exitCode).toBe(9);
  });

  it('should hand back what the command returned beside its exit code', async () => {
    const line = await commandLine({ schema: app() });

    const listed = await line.run('list', { stdout: sink() });
    expect(listed).toEqual({
      exitCode: 0,
      format: undefined,
      value: [{ name: 'a' }, { name: 'b' }],
    });
  });

  it('should say which format wrote the value already, and still hand the value back', async () => {
    const line = await commandLine({ schema: app() });
    const out = sink();

    const listed = await line.run('list --json', { stdout: out });
    expect(listed.format).toBe('json');
    expect(listed.value).toEqual([{ name: 'a' }, { name: 'b' }]);
    expect(JSON.parse(out.text())).toEqual([{ name: 'a' }, { name: 'b' }]);

    // and a line after it has no format to carry over
    expect((await line.run('list', { stdout: sink() })).format).toBeUndefined();
  });

  it('should hand back no value where no command returned one', async () => {
    const line = await commandLine({ schema: app() });
    const quiet = { stderr: sink(), stdout: sink() };

    // a value of the previous line is not the next line's
    await line.run('list', { stdout: sink() });
    for (const text of ['nothing', '--help', 'boom', 'deploy', 'fail', 'nope']) {
      const result = await line.run(text, quiet);
      expect(result.value, text).toBeUndefined();
      expect(result.format, text).toBeUndefined();
    }
    expect((await line.run('boom', quiet)).exitCode).toBe(1);
  });

  it('should not keep the value of a nested run over the same schema when the command then fails', async () => {
    const schema = app();
    (schema.commands as Record<string, unknown>).relist = {
      async run(state: ParseState): Promise<void> {
        await main({ argv: ['list'], schema: state.schema, stdout: sink() });
        throw new Error('then it failed');
      },
    };
    const line = await commandLine({ schema });

    const result = await line.run('relist', { stderr: sink() });

    expect(result.exitCode).toBe(1);
    expect(result.value).toBeUndefined();
  });

  it('should fire an afterRun hook declared on a command and the schema once, as main() does', async () => {
    const schema = app();
    let fired = 0;
    const hook = (): void => void fired++;
    schema.hooks = { afterRun: hook };
    (schema.commands as Record<string, { hooks?: unknown }>).list.hooks = { afterRun: hook };
    const line = await commandLine({ schema });

    const result = await line.run('list', { stdout: sink() });

    expect(fired).toBe(1);
    expect(result.value).toEqual([{ name: 'a' }, { name: 'b' }]);
  });

  it('should hand back the value for a schema whose hooks is null', async () => {
    const schema = { ...app(), hooks: null } as unknown as Schema;
    const line = await commandLine({ schema });

    expect((await line.run('list', { stdout: sink() })).value).toEqual([
      { name: 'a' },
      { name: 'b' },
    ]);
  });

  it('should keep the value and format of each line when two run at once', async () => {
    const line = await commandLine({ schema: app() });

    const running = line.run('slow');
    await settle();
    const listed = await line.run('list --json', { stdout: sink() });
    finishSlow();
    const slow = await running;

    expect(listed.format).toBe('json');
    expect(listed.value).toEqual([{ name: 'a' }, { name: 'b' }]);
    // the slow line returned nothing, and is not told what the line that ran during it did
    expect(slow.value).toBeUndefined();
    expect(slow.format).toBeUndefined();
  });

  it("should call the app's own afterRun hook as well as record the value", async () => {
    const schema = app();
    const seen: unknown[] = [];
    const own = ({ result }: { result: { ok: boolean; value?: unknown } }): void =>
      void seen.push(result.ok ? result.value : 'failed');
    schema.hooks = { afterRun: own };
    const line = await commandLine({ schema });

    expect((await line.run('list', { stdout: sink() })).value).toEqual([
      { name: 'a' },
      { name: 'b' },
    ]);
    expect(seen).toEqual([[{ name: 'a' }, { name: 'b' }]]);
    // the caller's schema is not written to
    expect(schema.hooks?.afterRun).toBe(own);
  });

  it("should leave the host's exit code when a line fails after the host ended the session", async () => {
    const line = await commandLine({ schema: app() });
    process.exitCode = 9;
    const running = line.run('slowfail', { stderr: sink() });
    await settle();
    // the host ends the app while the command goes on, and says what the process exits with
    line.end(130);
    finishSlow();

    // the line's own failure is what it resolves with, and `main()` wrote it to the process
    // before the host's code was the later write
    expect((await running).exitCode).toBe(1);
    expect(process.exitCode).toBe(130);
  });

  it("should leave the host's exit code when a line finishes after the host ended the session", async () => {
    const line = await commandLine({ schema: app() });
    process.exitCode = 9;
    const running = line.run('slow');
    await settle();
    line.end(130);
    finishSlow();

    expect((await running).exitCode).toBe(0);
    expect(process.exitCode).toBe(130);
  });

  it('should put the old exit code back when a line ends after a dispose rather than an end', async () => {
    const line = await commandLine({ schema: app() });
    process.exitCode = 9;
    const running = line.run('slowfail', { stderr: sink() });
    await settle();
    line.dispose();
    finishSlow();

    expect((await running).exitCode).toBe(1);
    expect(process.exitCode).toBe(9);
  });

  it('should still put the old exit code back over a failing line while the session goes on', async () => {
    const line = await commandLine({ schema: app() });
    process.exitCode = 9;
    expect((await line.run('fail')).exitCode).toBe(3);
    expect(process.exitCode).toBe(9);

    // an end before the line started is not one while it ran
    line.end(130);
    expect((await line.run('fail')).exitCode).toBe(3);
    expect(process.exitCode).toBe(9);
  });

  describe('two lines running at once (SIG-768)', () => {
    /** A schema whose `hold <name>` command waits until `release(name)`, and sets a code of its own on request. */
    function gated(): { release(name: string): void; schema: Schema } {
      const gates = new Map<string, () => void>();
      return {
        release: (name) => gates.get(name)?.(),
        schema: {
          commands: {
            // fails, and does not wait
            fail: {
              run(): void {
                process.exitCode = 7;
              },
            },
            // waits, then fails the way an app reports one: an error with a code of its own
            die: {
              args: ['<name>', '<code>'],
              async run(state: ParseState): Promise<void> {
                await new Promise<void>((resolve) => gates.set(String(state.argv.name), resolve));
                throw new CLIError(`${String(state.argv.name)} failed`, {
                  exitCode: Number(state.argv.code),
                });
              },
            },
            // waits, then writes the process's code and goes on running until released again
            keep: {
              args: ['<name>', '<code>'],
              async run(state: ParseState): Promise<void> {
                await new Promise<void>((resolve) => gates.set(String(state.argv.name), resolve));
                process.exitCode = Number(state.argv.code);
                await new Promise<void>((resolve) =>
                  gates.set(`${String(state.argv.name)}!`, resolve)
                );
              },
            },
            // starts work that outlives the line, and fails a nested main() when released
            orphan: {
              args: ['<name>'],
              run(state: ParseState): void {
                void new Promise<void>((resolve) =>
                  gates.set(String(state.argv.name), resolve)
                ).then(() =>
                  main({
                    argv: ['inner'],
                    schema: {
                      commands: {
                        inner: {
                          run(): void {
                            throw new CLIError('late failure');
                          },
                        },
                      },
                      completion: false,
                      name: 'inner',
                      schema: false,
                    },
                    stderr: sink(),
                  })
                );
              },
            },
            // waits, then writes the process's code itself and returns
            setcode: {
              args: ['<name>', '<code>'],
              async run(state: ParseState): Promise<void> {
                await new Promise<void>((resolve) => gates.set(String(state.argv.name), resolve));
                process.exitCode = Number(state.argv.code);
              },
            },
            // runs a nested main() that fails, handles it, then sets a code of its own
            nested: {
              args: ['<code>'],
              async run(state: ParseState): Promise<void> {
                await main({
                  argv: ['inner'],
                  schema: {
                    commands: {
                      inner: {
                        run(): void {
                          throw new CLIError('inner failed');
                        },
                      },
                    },
                    completion: false,
                    name: 'inner',
                    schema: false,
                  },
                  stderr: sink(),
                });
                process.exitCode = Number(state.argv.code);
              },
            },
            hold: {
              args: ['<name>'],
              async run(state: ParseState): Promise<void> {
                await new Promise<void>((resolve) => gates.set(String(state.argv.name), resolve));
              },
            },
          },
          completion: false,
          name: 'ops',
          schema: false,
        },
      };
    }

    for (const order of [
      ['a', 'b'],
      ['b', 'a'],
    ]) {
      it(`should leave the app's exit code when two lines overlap and ${order[0]} finishes first`, async () => {
        const { release, schema } = gated();
        const line = await commandLine({ schema });
        process.exitCode = 3;
        const a = line.run('hold a');
        await settle();
        const b = line.run('hold b');
        await settle();
        // each line cleared the code, so nothing of the app's is in the process while they run
        expect(process.exitCode).toBeUndefined();

        release(order[0]);
        await (order[0] === 'a' ? a : b);
        // the first to finish leaves it for the one still running
        expect(process.exitCode).toBeUndefined();
        release(order[1]);
        await Promise.all([a, b]);

        expect(process.exitCode).toBe(3);
      });
    }

    it("should not read a line's failure as the result of one that is still running", async () => {
      const { release, schema } = gated();
      const line = await commandLine({ schema });
      const slow = line.run('hold a');
      await settle();
      expect((await line.run('fail')).exitCode).toBe(7);
      release('a');

      // the failure finished during the line and was not its own
      expect((await slow).exitCode).toBe(0);
      expect(line.lastExitCode).toBe(0);
      expect(process.exitCode).toBeUndefined();
    });

    describe("a line's own code (SIG-772)", () => {
      for (const order of [
        ['a', 'b'],
        ['b', 'a'],
      ]) {
        it(`should resolve each of two failing lines with its own code when ${order[0]} is released first`, async () => {
          const { release, schema } = gated();
          const line = await commandLine({ schema });
          const a = line.run('die a 4', { stderr: sink() });
          const b = line.run('die b 5', { stderr: sink() });
          await settle();

          // both in one tick, so the two error handlers write the shared code one after the other
          // and a line's continuation reads it after the other line has written its own
          release(order[0]);
          release(order[1]);
          const [first, second] = await Promise.all([a, b]);

          expect(first.exitCode).toBe(4);
          expect(second.exitCode).toBe(5);
        });
      }

      it('should keep the code of a line that failed when another finishes just after it', async () => {
        const { release, schema } = gated();
        const line = await commandLine({ schema });
        const failing = line.run('die a 4', { stderr: sink() });
        const ok = line.run('hold b');
        await settle();

        release('a');
        release('b');
        const [bad, good] = await Promise.all([failing, ok]);

        expect(bad.exitCode).toBe(4);
        // and the line that did not fail is not given the one that did
        expect(good.exitCode).toBe(0);
      });

      it('should read a code a command wrote after a nested main() failed, for a line running alone', async () => {
        const { schema } = gated();
        const line = await commandLine({ schema });

        expect((await line.run('nested 9')).exitCode).toBe(9);
        // and one that recovered to success
        expect((await line.run('nested 0')).exitCode).toBe(0);
      });

      it("should not read a failure that finished during a line as the line's own success", async () => {
        const { release, schema } = gated();
        const line = await commandLine({ schema });
        const slow = line.run('setcode a 1');
        await settle();
        const failing = line.run('die b 1', { stderr: sink() });
        await settle();
        release('b');
        expect((await failing).exitCode).toBe(1);
        // the failure is over and cleared the shared code, so a 1 now is the slow line's own
        release('a');

        expect((await slow).exitCode).toBe(1);
      });

      it("should keep a line's rendered error when another line writes the process's code while it is handled", async () => {
        const { release, schema } = gated();
        let handled: () => void = () => undefined;
        const line = await commandLine({
          schema,
          settings: {
            // the built-in handler reports and writes, then the handler goes on awaiting
            errorHandler: async (error, context) => {
              errorHandler(error, { state: context.state });
              await new Promise<void>((resolve) => (handled = resolve));
            },
          },
        });
        const failing = line.run('die a 4', { stderr: sink() });
        const writer = line.run('keep b 5');
        await settle();
        release('a');
        await settle();
        // the writer writes while the failing line's handler still awaits
        release('b');
        await settle();
        handled();

        expect((await failing).exitCode).toBe(4);
        release('b!');
        await writer;
      });

      it('should not give a line the code work left behind by a finished line reports', async () => {
        const { release, schema } = gated();
        const line = await commandLine({ schema });
        await line.run('orphan x');
        const running = line.run('hold b');
        await settle();
        release('x');
        await settle();
        await settle();
        release('b');

        expect((await running).exitCode).toBe(0);
      });

      it('should still read a code a command wrote to the process itself, with no other line failing', async () => {
        const { release, schema } = gated();
        const line = await commandLine({ schema });
        const slow = line.run('hold a');
        await settle();

        expect((await line.run('fail')).exitCode).toBe(7);
        release('a');
        expect((await slow).exitCode).toBe(0);
      });

      it('should report what a line rejected with under errorHandler: false as it always did', async () => {
        const line = await commandLine({
          schema: {
            commands: {
              bad: {
                run(): void {
                  process.exitCode = 3;
                  throw new Error('x');
                },
              },
            },
            completion: false,
            name: 'ops',
            schema: false,
          },
          settings: { errorHandler: false },
        });

        await expect(line.run('bad')).rejects.toThrow('x');
        expect(line.lastExitCode).toBe(3);
      });
    });

    it("should write the host's code for a line that starts after end() inside an overlap", async () => {
      const { release, schema } = gated();
      const line = await commandLine({ schema });
      process.exitCode = 3;
      const a = line.run('hold a');
      await settle();
      line.end(130);
      const b = line.run('hold b');
      await settle();
      release('a');
      release('b');
      await Promise.all([a, b]);

      expect(process.exitCode).toBe(130);
    });

    it("should write the host's code once the last of two overlapping lines finishes after end()", async () => {
      const { release, schema } = gated();
      const line = await commandLine({ schema });
      process.exitCode = 3;
      const a = line.run('hold a');
      await settle();
      const b = line.run('hold b');
      await settle();
      line.end(130);
      release('a');
      await a;
      release('b');
      await b;

      expect(process.exitCode).toBe(130);
    });

    it('should restore as ever for lines that start after end(), overlapping or not', async () => {
      const { release, schema } = gated();
      const line = await commandLine({ schema });
      process.exitCode = 3;
      line.end(130);
      const a = line.run('hold a');
      await settle();
      const b = line.run('hold b');
      await settle();
      release('b');
      release('a');
      await Promise.all([a, b]);

      expect(process.exitCode).toBe(3);
    });

    it('should save the code afresh for a run that starts once the overlap has ended', async () => {
      const { release, schema } = gated();
      const line = await commandLine({ schema });
      process.exitCode = 3;
      const a = line.run('hold a');
      await settle();
      release('a');
      await a;
      expect(process.exitCode).toBe(3);

      process.exitCode = 5;
      const b = line.run('hold b');
      await settle();
      release('b');
      await b;
      expect(process.exitCode).toBe(5);
    });
  });

  it('should refuse an end that is not an integer exit code', async () => {
    const line = await commandLine({ schema: app() });

    expect(() => line.end(1.5)).toThrow('Expected an exit code that is an integer');
    expect(() => line.end('130' as unknown as number)).toThrow(TypeError);
  });

  it('should keep the exit code a line left when it rejected', async () => {
    const schema = app();
    (schema.commands as Record<string, unknown>).halt = {
      run(): void {
        process.exitCode = 3;
        throw new Error('halted');
      },
    };
    const line = await commandLine({ schema, settings: { errorHandler: false } });
    expect(line.lastExitCode).toBe(0);
    await expect(line.run('halt')).rejects.toThrow('halted');
    expect(line.lastExitCode).toBe(3);
    expect((await line.run('deploy dev')).exitCode).toBe(0);
    expect(line.lastExitCode).toBe(0);
  });

  it('should add exit and history only for a session, and act on it', async () => {
    const bare = await commandLine({ schema: app() });
    expect(bare.at('ex', 2).contexts.map((cmd) => cmd.name)).toEqual(['ops']);
    expect((await bare.run('exit', { stderr: sink(), stdout: sink() })).exitCode).toBe(2);

    const exit = vi.fn();
    const withSession = await commandLine({
      schema: app(),
      session: { exit, history: () => ['deploy dev'] },
    });
    const out = sink();
    expect((await withSession.run('quit', { stdout: out })).exitCode).toBe(0);
    expect(exit).toHaveBeenCalledTimes(1);
    await withSession.run('history', { stdout: out });
    expect(out.text()).toBe('1  deploy dev\n');
  });

  it('should read a line left inside a quote as one to go on with', async () => {
    const line = await commandLine({ schema: app() });
    expect(line.isContinued("deploy 'pr")).toBe(true);
    expect(line.isContinued('deploy prod')).toBe(false);
  });

  it('should refuse completion --live as a usage error, and neither write nor end the host (SIG-784)', async () => {
    const schema: Schema = {
      commands: {
        deploy: {
          args: [{ complete: () => ['dev', 'prod'], name: '<env>' }],
          run(): void {},
        },
      },
      name: 'ops',
    };
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(((
      _text: unknown,
      callback?: () => void
    ) => {
      callback?.();
      return true;
    }) as never);
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);

    const line = await commandLine({ schema });
    const out = sink();
    const err = sink();
    // the unfixed query awaits a promise that never settles once it has written, so
    // a run that does not come back is the defect rather than a slow test. Five seconds, which a
    // run that comes back does in milliseconds: a bound of one second reported a loaded runner
    // as the defect (SIG-1172)
    const timedOut = Symbol('timed out');
    const result = await Promise.race([
      line.run('completion --live="deploy "', { stderr: err, stdout: out }),
      new Promise<symbol>((resolve) => setTimeout(resolve, 5000, timedOut).unref()),
    ]);

    expect(result).not.toBe(timedOut);
    expect(result).toMatchObject({ exitCode: 2 });
    expect(exit).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(out.text()).toBe('');
    expect(err.text()).toContain('--live');
  });

  it('should refuse a missing schema', async () => {
    await expect(commandLine({} as never)).rejects.toThrow('Expected a schema');
  });
});
