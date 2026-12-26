import {
  type Completion,
  historyLines,
  openCommandLine,
  withReplCommands,
} from '../src/completion/command-line.js';
import { resolveHelp } from '../src/help/index.js';
import { main } from '../src/index.js';
import { parse } from '../src/parser/parse.js';
import { Internal, type Schema } from '../src/types.js';
import { removeTempDirs, tempDir } from './temp.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

afterAll(removeTempDirs);

/** A small multi-level schema, inline. */
function inline(): Schema {
  return {
    commands: {
      boom: {
        desc: 'Fails',
        run(): void {
          throw new Error('it broke');
        },
      },
      db: {
        commands: {
          migrate: {
            args: [{ desc: 'How many to run', name: '[steps]', type: 'int' }],
            desc: 'Run the migrations',
            options: { '--to <name>': { desc: 'Stop at this one' } },
            run: () => undefined,
          },
          seed: { desc: 'Fill it', run: () => undefined },
        },
        desc: 'The database',
      },
      deploy: {
        args: [{ choices: ['dev', 'staging', 'prod'], desc: 'Where to', name: '<env>' }],
        desc: 'Ship a build',
        options: {
          '--dry-run': { desc: 'Do nothing' },
          '--region <r>': { choices: ['us', 'eu'], desc: 'Which region' },
        },
        run: () => undefined,
      },
      'remove, rm': { alias: 'del', desc: 'Remove a thing', run: () => undefined },
      secret: { hidden: true, run: () => undefined },
    },
    completion: false,
    schema: false,
    name: 'ops',
    options: { '--verbose': { desc: 'Say more' } },
  };
}

const session = { exit: (): void => undefined, history: (): readonly string[] => [] };

/** The completion at the end of a line, with its labels. */
async function complete(schema: Schema, line: string): Promise<Completion | undefined> {
  const reader = await openCommandLine({ schema, session });
  return reader.complete(line, line.length, new AbortController().signal);
}

async function labels(schema: Schema, line: string): Promise<string[]> {
  return ((await complete(schema, line))?.items ?? []).map((item) => item.label);
}

describe('openCommandLine() completing', () => {
  it('should offer the root commands, with the REPL its own, and nothing hidden', async () => {
    expect(await labels(inline(), '')).toEqual([
      'boom',
      'db',
      'deploy',
      'exit',
      'help',
      'history',
      'remove',
    ]);
  });

  it('should offer a published alias the word begins, and never a property alias', async () => {
    expect(await labels(inline(), 'r')).toContain('remove');
    expect(await labels(inline(), 'rm')).toContain('rm');
    expect(await labels(inline(), 'de')).not.toContain('del');
    expect(await labels(inline(), 'del')).not.toContain('del');
  });

  it('should offer the subcommands of the innermost command named', async () => {
    expect(await labels(inline(), 'db ')).toEqual(['migrate', 'seed']);
  });

  it('should offer options across the whole chain, nearest first, once a dash is typed', async () => {
    const offered = await labels(inline(), 'deploy -');
    expect(offered.slice(0, 2)).toEqual(['--dry-run', '--region']);
    expect(offered).toContain('--verbose');
    expect(offered).toContain('--help');
    // and not before one is
    expect(await labels(inline(), 'deploy ')).not.toContain('--dry-run');
  });

  it("should offer an argument's choices at its position", async () => {
    expect(await labels(inline(), 'deploy ')).toEqual(['dev', 'staging', 'prod']);
    // the one argument is taken, so there is nothing at the next position
    expect(await labels(inline(), 'deploy dev ')).toEqual([]);
  });

  it("should offer an option's choices after it, and after its =", async () => {
    expect(await labels(inline(), 'deploy --region ')).toEqual(['us', 'eu']);
    const attached = await complete(inline(), 'deploy --region=e');
    expect(attached?.items.map((item) => item.value)).toContain('--region=eu ');
  });

  it('should read a value as a value even where it spells a command', async () => {
    // `--to db` is the option's value, so `db` does not become the command
    expect(await labels(inline(), 'db migrate --to db ')).toEqual([]);
  });

  it('should offer nothing after --', async () => {
    expect(await complete(inline(), 'deploy -- ')).toBeUndefined();
  });

  it('should replace from the word to the cursor, and insert the word finished', async () => {
    const answer = await complete(inline(), 'deploy st');
    expect(answer).toMatchObject({ from: 7, to: 9, typed: 'st' });
    expect(answer?.items.find((item) => item.label === 'staging')?.value).toBe('staging ');
  });

  it('should keep the quote the user opened, and close it', async () => {
    const schema: Schema = {
      commands: { say: { args: [{ choices: ['two words', 'one'], name: '<what>' }], run() {} } },
      completion: false,
      schema: false,
      help: false,
    };
    const answer = await complete(schema, "say 'tw");
    // the range starts after the quote, and the value closes it
    expect(answer?.from).toBe(5);
    expect(answer?.items.find((item) => item.label === 'two words')?.value).toBe("two words' ");
    // unquoted, the value is quoted for the line
    const bare = await complete(schema, 'say ');
    expect(bare?.items.find((item) => item.label === 'two words')?.value).toBe("'two words' ");
  });

  it("should offer a default command's arguments at its parent", async () => {
    const schema: Schema = {
      commands: {
        serve: { args: [{ choices: ['pub', 'www'], name: '[dir]' }], default: true, run() {} },
        stop: { run() {} },
      },
      completion: false,
      schema: false,
      help: false,
    };
    expect(await labels(schema, '')).toEqual(['exit', 'history', 'serve', 'stop', 'pub', 'www']);
  });
});

describe('openCommandLine() and the usage', () => {
  it('should say nothing for an empty line, or at the root of an app that is all subcommands', async () => {
    const reader = await openCommandLine({ schema: inline(), session });
    expect(reader.place('', 0).usage).toBeUndefined();
    expect(reader.place('zz', 2).usage).toBeUndefined();
  });

  it('should follow the command being typed, before the space after it', async () => {
    const reader = await openCommandLine({ schema: inline(), session });
    const { usage } = reader.place('deploy', 6);
    expect(usage?.parts.map((part) => part.text)).toEqual(['deploy', '[options]', '<env>']);
    expect(usage?.desc).toBe('Ship a build');
    expect(usage?.parts.some((part) => part.current)).toBe(false);
  });

  it('should pick out the argument the cursor is on, and say what it is for', async () => {
    const reader = await openCommandLine({ schema: inline(), session });
    const { usage } = reader.place('deploy pr', 9);
    expect(usage?.parts.find((part) => part.current)?.text).toBe('<env>');
    expect(usage?.detail).toEqual({ desc: 'Where to', label: '<env>' });
  });

  it('should pick out [options] on an option, and describe the option', async () => {
    const reader = await openCommandLine({ schema: inline(), session });
    const { usage } = reader.place('deploy --region ', 16);
    expect(usage?.parts.find((part) => part.current)?.text).toBe('[options]');
    expect(usage?.detail).toEqual({ desc: 'Which region', label: '--region' });
  });

  it('should name the whole path, and the subcommands a namespace holds', async () => {
    const reader = await openCommandLine({ schema: inline(), session });
    expect(reader.place('db ', 3).usage?.parts.map((part) => part.text)).toEqual([
      'db',
      '[options]',
      '<command>',
    ]);
    expect(reader.place('db migrate 3', 12).usage?.parts.map((part) => part.text)).toEqual([
      'db migrate',
      '[options]',
      '[steps]',
    ]);
  });
});

describe('openCommandLine() usage line, a passthrough command (SIG-1464)', () => {
  const schema = (): Schema => ({
    commands: {
      exec: { passthrough: true, run: () => undefined },
    },
    completion: false,
    name: 'ops',
    options: { '--verbose': { desc: 'Say more' } },
    schema: false,
  });

  it('should promise no [options], as --help does not', async () => {
    const reader = await openCommandLine({ schema: schema(), session });
    // at the name and past it
    for (const line of ['exec', 'exec ', 'exec ls -l']) {
      const parts = reader.place(line, line.length).usage?.parts.map((part) => part.text);
      expect(parts, line).toEqual(['exec']);
    }

    // `--help` before the name, since after it the words are the command's own
    const state = await parse({ argv: ['--help', 'exec'], schema: schema() });
    const screen = await resolveHelp(state, { width: 72 });
    expect(screen.split('\n')[0]).toBe('Usage: ops exec');
  });
});

describe('openCommandLine() usage line, a command with a run of its own', () => {
  it('should write [command] where the command runs without one (SIG-1108)', async () => {
    const schema: Schema = {
      commands: { db: { run: () => undefined, commands: { migrate: { run: () => undefined } } } },
    };
    const reader = await openCommandLine({ schema, session });
    expect(reader.place('db ', 3).usage?.parts.map((part) => part.text)).toEqual([
      'db',
      '[options]',
      '[command]',
    ]);
  });
});

describe('openCommandLine() over a routed tree', () => {
  /**
   * A routed `commands/` whose every module records that it was imported.
   *
   * @returns The schema, and the imports so far.
   */
  function routed(): { imported: string[]; schema: Schema } {
    const dir = tempDir('sigil-command-line-');
    const commands = join(dir, 'commands');
    mkdirSync(join(commands, 'db'), { recursive: true });
    const key = `__replImports_${Math.random().toString(36).slice(2)}`;
    const imported: string[] = [];
    (globalThis as Record<string, unknown>)[key] = imported;
    const module = (name: string, body: string): string =>
      `globalThis[${JSON.stringify(key)}].push(${JSON.stringify(name)});\nexport default ${body};\n`;
    writeFileSync(
      join(commands, 'commands.json'),
      JSON.stringify({ db: { desc: 'The database' }, deploy: { desc: 'Ship a build' } })
    );
    writeFileSync(
      join(commands, 'deploy.mjs'),
      module('deploy', "{ desc: 'Ship a build', options: { '--force': {} }, run() {} }")
    );
    writeFileSync(join(commands, 'status.mjs'), module('status', '{ run() {} }'));
    writeFileSync(
      join(commands, 'db', 'migrate.mjs'),
      module('db/migrate', "{ options: { '--to <name>': {} }, run() {} }")
    );
    writeFileSync(join(commands, 'db', 'seed.mjs'), module('db/seed', '{ run() {} }'));
    return {
      imported,
      schema: {
        baseDir: dir,
        commands: './commands',
        completion: false,
        help: false,
        schema: false,
      },
    };
  }

  it('should list a level without importing anything in it', async () => {
    const { imported, schema } = routed();
    expect(await labels(schema, '')).toEqual(['db', 'deploy', 'exit', 'history', 'status']);
    expect(imported).toEqual([]);
  });

  it('should import the commands a line names and nothing beside them', async () => {
    const { imported, schema } = routed();
    const reader = await openCommandLine({ pause: 0, schema, session });
    const answer = await reader.complete('db migrate -', 12, new AbortController().signal);
    expect(answer?.items.map((item) => item.label)).toContain('--to');
    // `db` is a directory, read without an import; `seed` beside it never is
    expect(imported).toEqual(['db/migrate']);
  });

  it('should not import a command the user only passed through', async () => {
    const { imported, schema } = routed();
    const reader = await openCommandLine({ pause: 50, schema, session });
    const control = new AbortController();
    const asked = reader.complete('deploy ', 7, control.signal);
    // the next key lands before the pause is over
    control.abort();
    await asked;
    expect(imported).toEqual([]);
  });

  it('should ask for a module once however many lines wait on it', async () => {
    const { imported, schema } = routed();
    const reader = await openCommandLine({ pause: 0, schema, session });
    const signal = new AbortController().signal;
    await Promise.all([
      reader.complete('deploy -', 8, signal),
      reader.complete('deploy --', 9, signal),
      reader.complete('deploy --f', 10, signal),
    ]);
    expect(imported).toEqual(['deploy']);
  });

  it('should hand the footer what it waits on, and say more once it has it', async () => {
    const { imported, schema } = routed();
    const reader = await openCommandLine({ pause: 0, schema, session });
    const first = reader.place('deploy ', 7);
    expect(first.pending?.child.name).toBe('deploy');
    await reader.wait(first.pending!, new AbortController().signal);
    expect(imported).toEqual(['deploy']);
    const second = reader.place('deploy ', 7);
    expect(second.pending).toBeUndefined();
    expect(second.chain.map((cmd) => cmd.name)).toEqual(['deploy', 'global']);
    expect({ usage: second.usage }).toEqual({
      usage: {
        desc: 'Ship a build',
        detail: undefined,
        parts: [
          { current: false, text: 'deploy' },
          { current: false, text: '[options]' },
        ],
      },
    });
  });

  it('should offer nothing past a command whose module will not load, and not ask again', async () => {
    const { schema } = routed();
    writeFileSync(
      join(schema.baseDir as string, 'commands', 'broken.mjs'),
      "throw new Error('no');\n"
    );
    const reader = await openCommandLine({ pause: 0, schema, session });
    expect(await reader.complete('broken -', 8, new AbortController().signal)).toBeUndefined();
    expect(reader.read('broken -', 8).pending).toBeUndefined();
  });
});

describe('withReplCommands()', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should leave the app's own exit, quit or history alone", async () => {
    const schema: Schema = {
      commands: { history: { desc: 'Mine', run() {} }, quit: { run() {} } },
      completion: false,
      schema: false,
      help: false,
    };
    const reader = await openCommandLine({ schema: withReplCommands(schema, session), session });
    const commands = reader.root[Internal].commands;
    expect(commands.find('history')?.desc).toBe('Mine');
    // `exit` is added alone, without the `quit` the app has
    expect(commands.find('exit')?.name).toBe('exit');
    expect(commands.find('quit')?.name).toBe('quit');
    expect(commands.find('quit')).not.toBe(commands.find('exit'));
  });

  it('should add them to a run through the schema copy, and leave the schema alone', async () => {
    const exit = vi.fn();
    const schema = inline();
    const copy = withReplCommands(schema, { exit, history: () => [] });
    expect(schema.hooks).toBeUndefined();
    await main({ argv: ['quit'], schema: copy });
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('should leave a hooks that main() refuses for parse() to refuse, and not copy it into {}', async () => {
    // a spread turns `5` and `[]` into `{}`, which hid the declaration from the
    // check `main()` runs (SIG-949)
    for (const hooks of [5, [], new Map()]) {
      const schema = { ...inline(), hooks } as unknown as Schema;
      const copy = withReplCommands(schema, session);
      expect(copy).toBe(schema);

      const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
      await main({ argv: ['history'], schema: copy });
      expect(String(err.mock.calls.flat().join(''))).toContain('SIGIL_DECLARATION_TYPE');
      err.mockRestore();
      process.exitCode = undefined;
    }
  });

  it("should run the app's own beforeParse first", async () => {
    const order: string[] = [];
    const schema: Schema = {
      ...inline(),
      hooks: {
        beforeParse(state): void {
          order.push(state.contexts[0]!.name);
        },
      },
    };
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    await main({ argv: ['history'], schema: withReplCommands(schema, session) });
    expect(order).toEqual(['ops']);
  });
});

describe('historyLines()', () => {
  it('should number from the oldest, and list the newest count', () => {
    expect(historyLines(['a', 'b', 'c'])).toBe('1  a\n2  b\n3  c\n');
    expect(historyLines(['a', 'b', 'c'], 2)).toBe('2  b\n3  c\n');
    expect(historyLines([])).toBe('');
  });

  it('should put a multiline entry under its first line, and escape what it holds', () => {
    const lines = Array.from({ length: 10 }, (_, i) => `l${i}`);
    expect(historyLines([...lines, 'x\ny\u001b'], 1)).toBe('11  x\n    y\\x1B\n');
  });
});
