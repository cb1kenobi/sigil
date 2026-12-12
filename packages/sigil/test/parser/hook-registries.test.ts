import { main } from '../../src/index.js';
import { ArgumentList } from '../../src/parser/argument/argument-list.js';
import { initArg } from '../../src/parser/argument/init-arg.js';
import { CommandRegistry } from '../../src/parser/command/command-registry.js';
import { initCommand } from '../../src/parser/command/init-command.js';
import { OptionRegistry } from '../../src/parser/option/option-registry.js';
import { parse } from '../../src/parser/parse.js';
import { Internal, type Command, type Schema } from '../../src/types.js';
import { describe, expect, it } from 'vitest';

/**
 * What a hook may hand the registries it is given: a declaration, as
 * `options.add()` always took, for an argument and a subcommand too. See "A hook
 * adds an argument or a subcommand with a declaration" in `src/parser/AGENTS.md`.
 */

type Init = NonNullable<NonNullable<Command['hooks']>['init']>;

/** A schema whose one command, `t`, has the hook, which is the hook's own name for it. */
function withInit(init: Init, extra: Partial<Command> = {}): Schema {
  return { name: 'x', commands: { t: { ...extra, hooks: { init } } } } as Schema;
}

/** Runs `main()` with the error handler off, so what it throws is what a test sees. */
function run(schema: Schema, argv: string[]): Promise<unknown> {
  return main({ argv, schema, settings: { errorHandler: false } });
}

describe('a hook adding a subcommand with a declaration', () => {
  it('should run a subcommand that commands.add() was given as a declaration', async () => {
    const ran: string[] = [];

    await run(
      withInit(async ({ commands }) => {
        await commands.add({
          name: 'go',
          run() {
            ran.push('go');
          },
        });
      }),
      ['t', 'go']
    );

    expect(ran).toEqual(['go']);
  });

  it('should reach the added command by its alias and give it its own arguments and options', async () => {
    const seen: unknown[] = [];

    await run(
      withInit(async ({ commands }) => {
        await commands.add({
          alias: 'g',
          args: ['<where>'],
          name: 'go',
          options: { '--fast': { desc: 'Quickly' } },
          run({ argv }) {
            seen.push(argv);
          },
        });
      }),
      ['t', 'g', 'home', '--fast']
    );

    expect(seen).toEqual([{ fast: true, where: 'home' }]);
  });

  it('should put the added command in the registry that help reads', async () => {
    const state = await parse({
      argv: [],
      schema: withInit(async ({ commands }) => {
        await commands.add({ name: 'go', run() {} });
      }),
    });

    const t = state.contexts[0]![Internal].commands.get('t')!;
    expect([...t[Internal].commands.keys()]).toEqual(['go']);
  });

  it('should still take an initialized command, synchronously, as every caller inside did', async () => {
    const registry = new CommandRegistry();
    const built = await initCommand({ name: 'go', run() {} });

    // no promise: a caller that does not await must still see the command registered
    expect(registry.add(built)).toBeUndefined();
    expect(registry.find('go')).toBe(built);
  });

  it('should refuse a name another command already answers to, as a declared one is', async () => {
    const registry = new CommandRegistry();
    await registry.add({ name: 'ship', run() {} });

    await expect(registry.add({ alias: 'ship', name: 'other', run() {} })).rejects.toThrow(
      /SIGIL_COMMAND_NAME_TAKEN/u
    );
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'go'],
    ['a number', 5],
    ['an array', [{ name: 'go' }]],
  ])('should refuse %s with a coded error, not an internal TypeError', (_, value) => {
    const registry = new CommandRegistry();

    expect(() => registry.add(value as never)).toThrow(/SIGIL_REGISTRY_ENTRY_INVALID/u);
  });

  it('should refuse null on the option registry the same way', async () => {
    await expect(new OptionRegistry().add(null as never)).rejects.toThrow(
      /SIGIL_REGISTRY_ENTRY_INVALID/u
    );
  });

  it('should surface a bad declaration through the hook as what it is', async () => {
    await expect(
      run(
        withInit(({ commands }) => commands.add({ name: '', run() {} })),
        ['t']
      )
    ).rejects.toThrow(/SIGIL_COMMAND_NAME_INVALID/u);
  });
});

describe('a hook adding an argument with a declaration', () => {
  it('should read an argument pushed as a name string', async () => {
    const seen: unknown[] = [];

    await run(
      withInit(
        ({ args }) => {
          args.push('[entry]');
        },
        {
          run({ argv }) {
            seen.push(argv);
          },
        }
      ),
      ['t', 'in.js']
    );

    expect(seen).toEqual([{ entry: 'in.js' }]);
  });

  it('should read an argument pushed as an object, and coerce its type', async () => {
    const seen: unknown[] = [];

    await run(
      withInit(
        ({ args }) => {
          args.push({ name: '<count>', type: 'int' });
        },
        {
          run({ argv }) {
            seen.push(argv);
          },
        }
      ),
      ['t', '3']
    );

    expect(seen).toEqual([{ count: 3 }]);
  });

  it('should still take an argument that initArg() built', async () => {
    const seen: unknown[] = [];

    await run(
      withInit(
        ({ args }) => {
          args.push(initArg('<entry>'));
        },
        {
          run({ argv }) {
            seen.push(argv);
          },
        }
      ),
      ['t', 'a']
    );

    expect(seen).toEqual([{ entry: 'a' }]);
  });

  it('should apply the list rules to what was pushed: nothing follows a variadic', async () => {
    await expect(
      run(
        withInit(
          ({ args }) => {
            args.push('[extra]');
          },
          { args: ['<files...>'], run() {} }
        ),
        ['t', 'a']
      )
    ).rejects.toThrow(/SIGIL_ARGUMENT_INVALID[\s\S]*Only the last argument can be variadic/u);
  });

  it('should leave the list as it was when the pushed argument is refused', async () => {
    let after: string[] = [];

    await run(
      withInit(
        ({ args }) => {
          try {
            args.push('[extra]');
          } catch {
            // refused, which is what is asserted below
          }
          after = args.map((arg) => arg.name);
        },
        { args: ['<files...>'], run() {} }
      ),
      ['t', 'a']
    );

    expect(after).toEqual(['files']);
  });

  it('should promote an optional argument that a required one now follows', async () => {
    const seen: unknown[] = [];
    let promoted: boolean | undefined;

    await run(
      withInit(
        ({ args }) => {
          args.push('<second>');
          promoted = args[0]!.required;
        },
        {
          args: ['[first]'],
          run({ argv }) {
            seen.push(argv);
          },
        }
      ),
      ['t', 'a', 'b']
    );

    expect(seen).toEqual([{ first: 'a', second: 'b' }]);
    expect(promoted).toBe(true);
  });

  it('should refuse an argument another copy of sigil built, as a registry does', () => {
    const foreign = { name: '<x>', [Symbol('sigil.internal')]: {} };
    const list = new ArgumentList('the "x" command');

    expect(() => list.push(foreign as never)).toThrow(/SIGIL_FOREIGN_INTERNAL/u);
    expect(list).toHaveLength(0);
  });

  it.each([
    ['null', null],
    ['a number', 5],
  ])('should refuse %s with a coded error', async (_, value) => {
    await expect(
      run(
        withInit(
          ({ args }) => {
            args.push(value as never);
          },
          { run() {} }
        ),
        ['t']
      )
    ).rejects.toThrow(/SIGIL_ARGUMENT_INVALID/u);
  });

  it('should leave array methods answering with a plain array', async () => {
    let kind: unknown;

    await run(
      withInit(
        ({ args }) => {
          kind = args.map((arg) => arg.name).constructor;
        },
        { args: ['<a>'], run() {} }
      ),
      ['t', 'a']
    );

    expect(kind).toBe(Array);
  });
});
