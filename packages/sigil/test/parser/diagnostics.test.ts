import { json } from '../../src/config/stores/file.js';
import { createSections } from '../../src/help/sections.js';
import { loadCatalog } from '../../src/i18n/index.js';
import { main } from '../../src/index.js';
import { parse } from '../../src/parser/parse.js';
import { CLIError } from '../../src/util/cli-error.js';
import { transformValue } from '../../src/util/transform.js';
import { UsageError } from '../../src/util/usage-error.js';
import { sentence } from '../sentence.js';
import { tempDir } from '../temp.js';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Which of the parser's errors carry a code, and which do not. See "Coded
 * diagnostics for the schema" in `src/parser/AGENTS.md`. That every code is
 * raised from a real site is `test/diagnostics.test.ts`'s, through
 * `diagnostic-sites.ts`; what is held here is the line between a developer error
 * and the rest.
 */

/** The error a parse rejects with. */
async function rejection(opts: Parameters<typeof parse>[0]): Promise<unknown> {
  try {
    await parse(opts);
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}

afterEach(async () => {
  await loadCatalog(undefined, {});
});

describe('the parser and its codes', () => {
  it('should give an invalid declaration a code, whether or not argv reached it', async () => {
    const err = await rejection({ argv: [], schema: { options: { '-ws': 'x' } } });

    expect((err as { code?: string }).code).toBe('SIGIL_OPTION_FORMAT_INVALID');
    expect((err as Error).message).toMatch(
      /^\[SIGIL_OPTION_FORMAT_INVALID\] Invalid option format/
    );
    expect((err as Error).message).toMatch(/errors\.md#sigil_option_format_invalid$/);
  });

  it('should leave what argv got wrong a UsageError with its own lower-case code', async () => {
    const err = await rejection({
      argv: ['--nope'],
      schema: { settings: { allowUnknownOptions: false } },
    });

    expect(err).toBeInstanceOf(UsageError);
    expect((err as UsageError).code).toBe('unknown-option');
    expect((err as Error).message).not.toContain('SIGIL_');
  });

  it('should leave a value argv supplied a UsageError, though its type is the one a default is refused by', async () => {
    const err = await rejection({
      argv: ['--n', 'eight'],
      schema: { options: { '--n <n>': { type: 'int' } } },
    });

    expect(err).toBeInstanceOf(UsageError);
    expect((err as UsageError).code).toBe('invalid-value');
  });

  it('should code a default its type refuses, and keep what transformValue() said as the cause', async () => {
    const err = await rejection({
      argv: [],
      schema: { options: { '--n <n>': { default: 'eight', type: 'int' } } },
    });

    expect((err as { code?: string }).code).toBe('SIGIL_DEFAULT_INVALID');
    expect(err).not.toBeInstanceOf(UsageError);
    expect((err as Error).message).toContain('Invalid integer: eight');
    expect(((err as Error).cause as Error).message).toBe('Invalid integer: eight');
    expect(((err as Error).cause as { code?: string }).code).toBeUndefined();
  });

  it('should leave transformValue() itself without a code, since the prompts and config files share it', () => {
    let caught: unknown;
    try {
      transformValue('eight', 'int');
    } catch (error) {
      caught = error;
    }

    expect((caught as { code?: string }).code).toBeUndefined();
  });

  it('should leave what parse() asks of its own arguments without a code', async () => {
    for (const opts of [{ argv: '' }, { env: '' }, { schema: '' }, ''] as never[]) {
      const err = await rejection(opts);

      expect(err, JSON.stringify(opts)).toBeInstanceOf(TypeError);
      expect((err as { code?: string }).code).toBeUndefined();
      expect((err as Error).message).not.toContain('SIGIL_');
    }
  });

  it('should never put a code on a CLIError', async () => {
    const err = await rejection({ argv: [], schema: { options: { '-ws': 'x' } } });

    expect(err).not.toBeInstanceOf(CLIError);
  });
});

describe('a declaration the parser used to accept without saying', () => {
  it('should refuse `hooks: 5` on a command, which no hook name was left to read from', async () => {
    const err = await rejection({
      argv: [],
      schema: { commands: { x: { hooks: 5 as never, run() {} } } },
    });

    expect(err).toBeInstanceOf(TypeError);
    expect((err as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
    expect((err as Error).message).toContain('Expected command hooks to be a plain object');
  });

  it('should refuse `hooks: []` on a command, which is an object with no hook in it', async () => {
    for (const hooks of [[], [() => {}]]) {
      const err = await rejection({
        argv: [],
        schema: { commands: { x: { hooks: hooks as never, run() {} } } },
      });

      expect(err).toBeInstanceOf(TypeError);
      expect((err as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
      expect((err as Error).message).toContain('Expected command hooks to be a plain object');
    }
  });

  it('should refuse `hooks: []` on the schema as it does on a command', async () => {
    const err = await rejection({ argv: [], schema: { hooks: [] as never } });

    expect(err).toBeInstanceOf(TypeError);
    expect((err as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
    expect((err as Error).message).toContain('Expected hooks to be a plain object');
  });

  it('should refuse a `subcommandLoaded` that is not a function on a command, where it is declared', async () => {
    const err = await rejection({
      argv: [],
      schema: { commands: { x: { hooks: { subcommandLoaded: 'nope' as never }, run() {} } } },
    });

    expect(err).toBeInstanceOf(TypeError);
    expect((err as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
    expect((err as Error).message).toContain(
      'Expected command subcommandLoaded hook to be a function'
    );
  });

  it('should still refuse a `subcommandLoaded` that is not a function on the schema, which was never open', async () => {
    const err = await rejection({
      argv: [],
      schema: { hooks: { subcommandLoaded: [() => {}] as never } },
    });

    expect(err).toBeInstanceOf(TypeError);
    expect((err as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
    expect((err as Error).message).toContain('Expected "subcommandLoaded" hook to be a function');
  });

  it('should refuse `hooks: []` on a command, which is an object with no hook in it', async () => {
    for (const hooks of [[], [() => {}]]) {
      const err = await rejection({
        argv: [],
        schema: { commands: { x: { hooks: hooks as never, run() {} } } },
      });

      expect(err).toBeInstanceOf(TypeError);
      expect((err as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
      expect((err as Error).message).toContain('Expected command hooks to be a plain object');
    }
  });

  it('should refuse `hooks: []` on the schema as it does on a command', async () => {
    const err = await rejection({ argv: [], schema: { hooks: [] as never } });

    expect(err).toBeInstanceOf(TypeError);
    expect((err as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
    expect((err as Error).message).toContain('Expected hooks to be a plain object');
  });

  it('should refuse a `subcommandLoaded` that is not a function on a command, where it is declared', async () => {
    const err = await rejection({
      argv: [],
      schema: { commands: { x: { hooks: { subcommandLoaded: 'nope' as never }, run() {} } } },
    });

    expect(err).toBeInstanceOf(TypeError);
    expect((err as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
    expect((err as Error).message).toContain(
      'Expected command subcommandLoaded hook to be a function'
    );
  });

  it('should still refuse a `subcommandLoaded` that is not a function on the schema, which was never open', async () => {
    const err = await rejection({
      argv: [],
      schema: { hooks: { subcommandLoaded: [() => {}] as never } },
    });

    expect(err).toBeInstanceOf(TypeError);
    expect((err as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
    expect((err as Error).message).toContain('Expected "subcommandLoaded" hook to be a function');
  });

  it('should still take a command with no hooks, or a null one', async () => {
    for (const hooks of [undefined, null, false, {}]) {
      await expect(
        parse({ argv: [], schema: { commands: { x: { hooks: hooks as never, run() {} } } } })
      ).resolves.toBeDefined();
    }
  });

  it('should refuse a hook declared on the prototype of `hooks`, which the copy would drop (SIG-950)', async () => {
    class Hooks {
      afterRun(): void {}
    }
    for (const hooks of [new Hooks(), Object.create({ afterRun() {} }), new Map()]) {
      const onCommand = await rejection({
        argv: [],
        schema: { commands: { x: { hooks: hooks as never, run() {} } } },
      });
      expect(onCommand).toBeInstanceOf(TypeError);
      expect((onCommand as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
      expect((onCommand as Error).message).toContain('Expected command hooks to be a plain object');

      const onSchema = await rejection({ argv: [], schema: { hooks: hooks as never } });
      expect((onSchema as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
      expect((onSchema as Error).message).toContain('Expected hooks to be a plain object');
    }
  });

  it('should take a `hooks` that is null, empty, frozen or has no prototype, and run what it holds', async () => {
    const calls: string[] = [];
    const bare = (name: string): Record<string, unknown> =>
      Object.assign(Object.create(null), { [name]: () => void calls.push(name) });
    for (const hooks of [null, undefined, {}, Object.freeze({})]) {
      await expect(
        parse({
          argv: [],
          schema: { hooks: hooks as never, commands: { x: { hooks: hooks as never, run() {} } } },
        })
      ).resolves.toBeDefined();
    }

    // a hook with no prototype is read and kept, on the schema and on a command, and
    // frozen or not. `afterParse` is the schema's and `afterRun` is not fired by a
    // parse, so the command's is `init`, which fires as the command is built
    await parse({ argv: [], schema: { hooks: bare('afterParse') } });
    await parse({ argv: [], schema: { hooks: Object.freeze(bare('afterParse')) } });
    await parse({ argv: [], schema: { commands: { x: { hooks: bare('init'), run() {} } } } });
    await parse({
      argv: [],
      schema: { commands: { x: { hooks: Object.freeze(bare('init')), run() {} } } },
    });
    expect(calls).toEqual(['afterParse', 'afterParse', 'init', 'init']);
  });

  it('should refuse `choices: "a"` on an argument, as an option already does', async () => {
    const err = await rejection({
      argv: ['b'],
      schema: { args: [{ name: '<x>', choices: 'a' as never }] },
    });

    expect(err).toBeInstanceOf(TypeError);
    expect((err as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
    expect((err as Error).message).toContain('Expected argument choices to be an array');
  });

  it('should still check an argument against a list of choices', async () => {
    const err = await rejection({
      argv: ['b'],
      schema: { args: [{ name: '<x>', choices: ['a'] }] },
    });

    expect(err).toBeInstanceOf(UsageError);
  });

  // not a defect, pinned so that the ticket that asked for it refused is not
  // reopened by the next reader: a string alias is a list, as in `'-f, --force'`
  it('should read an option alias of "zz zz" as one alias written twice, not as a spelling with a space', async () => {
    const result = await parse({
      argv: ['--zz'],
      schema: { options: { '--foo': { alias: 'zz zz' } } },
    });

    expect(result.argv.foo).toBe(true);
  });
});

/** What `main()` rejects with, when it is told to rethrow rather than print. */
async function ran(schema: object, argv: string[]): Promise<unknown> {
  try {
    await main({ argv, schema: schema as never, settings: { errorHandler: false } });
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}

describe('what a run does wrong, and what a help section is', () => {
  it('should name the option whose default its type refuses', async () => {
    const err = await rejection({
      argv: [],
      schema: { options: { '--n <n>': { default: 'eight', type: 'int' } } },
    });

    expect((err as { code?: string }).code).toBe('SIGIL_DEFAULT_INVALID');
    expect((err as Error).message).toContain('The default for option --n: Invalid integer: eight');
  });

  it('should name the argument whose default its type refuses', async () => {
    const err = await rejection({
      argv: [],
      schema: { args: [{ default: 'eight', name: '[count]', type: 'int' }] },
    });

    expect((err as { code?: string }).code).toBe('SIGIL_DEFAULT_INVALID');
    expect((err as Error).message).toContain('The default for argument <count>: Invalid integer');
  });

  it('should code a serializer that answered with something that is not text', async () => {
    const schema = {
      commands: { list: { format: ['bad'], run: () => ({ a: 1 }) } },
      formats: { bad: () => Promise.resolve('x') },
    };
    const err = await ran(schema, ['list', '--format', 'bad']);

    expect(err).toBeInstanceOf(TypeError);
    expect((err as { code?: string }).code).toBe('SIGIL_OUTPUT_FORMAT_INVALID');
    expect((err as Error).message).toContain('got a promise');
  });

  it('should code a command that declared a format and returned nothing', async () => {
    const err = await ran({ commands: { list: { format: true, run() {} } } }, ['list', '--json']);

    expect((err as { code?: string }).code).toBe('SIGIL_OUTPUT_NO_DATA');
    expect(err).not.toBeInstanceOf(CLIError);
  });

  it('should code a value JSON would lose, and escape the key it names', async () => {
    const err = await ran(
      { commands: { list: { format: true, run: () => ({ 'a\u009bb': 10n }) } } },
      ['list', '--json']
    );

    expect(err).toBeInstanceOf(TypeError);
    expect((err as { code?: string }).code).toBe('SIGIL_OUTPUT_LOSSY');
    expect((err as Error).message).toContain('JSON has no bigint');
    expect(sentence((err as Error).message)).not.toMatch(/\p{Cc}/u);
  });

  it('should code a help section that is not an object, and one whose arguments are not a list', async () => {
    for (const [section, text] of [
      [null, 'Expected a help section object'],
      [{ args: 'x', title: 'Extra' }, 'arguments to be an array'],
    ] as const) {
      const err = await createSections()
        .add(section as never)
        .catch((error: unknown) => error);

      expect(err).toBeInstanceOf(TypeError);
      expect((err as { code?: string }).code).toBe('SIGIL_DECLARATION_TYPE');
      expect((err as Error).message).toContain(text);
    }
  });

  it('should write a default its type refuses in English whatever catalog is active', async () => {
    await loadCatalog(
      { de: async () => ({ 'Invalid integer: {0}': 'Keine ganze Zahl: {0}' }) },
      {},
      'de'
    );
    const err = await rejection({
      argv: [],
      schema: { options: { '--n <n>': { default: 'eight', type: 'int' } } },
    });

    expect((err as { code?: string }).code).toBe('SIGIL_DEFAULT_INVALID');
    expect((err as Error).message).toContain('Invalid integer: eight');
    expect(((err as Error).cause as Error).message).toBe('Invalid integer: eight');
  });

  it("should code a commands.json that is not JSON, as the app author's mistake with the syntax error as the cause", async () => {
    const dir = tempDir('sigil-manifest-syntax-');
    writeFileSync(join(dir, 'build.js'), 'export default { run() {} };\n');
    writeFileSync(join(dir, 'commands.json'), '{ "build": ');
    const err = await rejection({ argv: [], schema: { commands: dir } });

    expect((err as { code?: string }).code).toBe('SIGIL_COMMANDS_MANIFEST_INVALID');
    expect(err).not.toBeInstanceOf(CLIError);
    expect((err as Error).message).toMatch(/Failed to parse .*commands\.json/);
    expect((err as Error).cause).toBeInstanceOf(CLIError);
  });

  it("should write a commands.json syntax error in English whatever catalog is active, while a config store's stays translated", async () => {
    const dir = tempDir('sigil-manifest-english-');
    writeFileSync(join(dir, 'build.js'), 'export default { run() {} };\n');
    const manifest = join(dir, 'commands.json');
    await loadCatalog(
      {
        de: async () => ({
          'Failed to parse {0}: {1}': 'Fehler beim Lesen von {0}: {1}',
          'Unterminated string in {0} on line {1}': 'Offene Zeichenkette in {0}, Zeile {1}',
        }),
      },
      {},
      'de'
    );

    // one failure from `JSON.parse` and one from the scan before it, because
    // each is a sentence `parseJsonc()` builds with `__`
    for (const [source, english, german] of [
      ['{ "build": ', /^\[SIGIL_COMMANDS_MANIFEST_INVALID\] Failed to parse /, /Fehler beim Lesen/],
      ['{ "build": "x', /^\[SIGIL_COMMANDS_MANIFEST_INVALID\] Unterminated string in /, /Offene/],
    ] as const) {
      writeFileSync(manifest, source);
      const err = await rejection({ argv: [], schema: { commands: dir } });

      expect((err as { code?: string }).code).toBe('SIGIL_COMMANDS_MANIFEST_INVALID');
      expect((err as Error).message).toMatch(english);
      expect((err as Error).message).not.toMatch(german);
      expect(((err as Error).cause as Error).message).not.toMatch(german);

      // the same file read as somebody's own config is still translated
      const config = json(manifest);
      expect(() => config.readSync()).toThrow(german);
    }
  });
});
