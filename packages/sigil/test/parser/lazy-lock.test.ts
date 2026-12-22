import { main } from '../../src/index.js';
import { CommandRegistry } from '../../src/parser/command/command-registry.js';
import { initCommand } from '../../src/parser/command/init-command.js';
import { isUnlocked } from '../../src/parser/command/lock-command.js';
import { parse } from '../../src/parser/parse.js';
import {
  type CommandHookData,
  type Command,
  Internal,
  type InternalCommand,
  type InternalOption,
  type Schema,
} from '../../src/types.js';
import { lockDerived } from '../../src/util/lock-derived.js';
import { describe, expect, it, vi } from 'vitest';

/**
 * SIG-1345: a command declared as a child is built without `lockDerived()`, and locked by
 * the registry that holds it the first time something asks for it. What is held here is
 * that this moved when, and not whether: a bad declaration anywhere still throws, and
 * everything a registry hands out is locked.
 */

vi.mock('../../src/util/lock-derived.js', async (original) => {
  const real = await original<typeof import('../../src/util/lock-derived.js')>();
  return { ...real, lockDerived: vi.fn(real.lockDerived) };
});

const noop = (): void => {};

/** `count` sibling commands of three options each, named `cmd0` onwards. */
function wide(count: number): Schema {
  return {
    name: 'app',
    completion: false,
    schema: false,
    commands: Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `cmd${i}`,
        { options: { '--a': 'A', '--b [b]': 'B', '--c': 'C' }, run: noop },
      ])
    ),
  };
}

/** The targets `lockDerived()` was called on since the last reset, by name. */
function locked(): string[] {
  return vi.mocked(lockDerived).mock.calls.map(([target]) => (target as { name: string }).name);
}

/** A command as the registry holds it, without asking the registry to lock it. */
function held(parent: InternalCommand, name: string): InternalCommand {
  return Map.prototype.get.call(parent[Internal].commands, name) as InternalCommand;
}

/** Whether assigning each derived property throws the message a locked one does. */
function lockedProps(target: object, props: string[]): boolean[] {
  return props.map((prop) => {
    try {
      (target as Record<string, unknown>)[prop] = 'x';
      return false;
    } catch (e) {
      return /Cannot set "/u.test((e as Error).message);
    }
  });
}

describe('locking a declared child when it is asked for', () => {
  it('should lock only the command argv names, and its options', async () => {
    vi.mocked(lockDerived).mockClear();

    await main({
      argv: ['cmd7', '--a'],
      schema: wide(10),
      stderr: { write: noop },
      stdout: { write: noop },
    });

    // every command was built, and one was locked, with its three options. The root and the
    // parser's own commands are built the ordinary way and are locked as ever
    const commands = locked().filter((name) => /^cmd\d+$/u.test(name));
    expect(commands).toEqual(['cmd7']);
    expect(locked().filter((name) => ['a', 'b', 'c'].includes(name))).toHaveLength(3);
  });

  it('should leave a command it was not asked for unlocked, and lock it on the first ask', async () => {
    const root = await initCommand({ ...wide(3) });
    const second = held(root, 'cmd1');

    expect(isUnlocked(second)).toBe(true);
    expect(Object.getOwnPropertyDescriptor(second, 'options')?.set).toBeUndefined();

    const got = root[Internal].commands.get('cmd1');

    expect(got).toBe(second);
    expect(isUnlocked(second)).toBe(false);
    expect(lockedProps(second, ['args', 'commands', 'options'])).toEqual([true, true, true]);
    // the neighbour was not asked for
    expect(isUnlocked(held(root, 'cmd2'))).toBe(true);
  });

  it('should lock every command before it hands them all out', async () => {
    for (const read of [
      (c: InternalCommand) => [...c[Internal].commands.values()],
      (c: InternalCommand) => [...c[Internal].commands.entries()].map(([, cmd]) => cmd),
      (c: InternalCommand) => [...c[Internal].commands].map(([, cmd]) => cmd),
      (c: InternalCommand) => {
        const all: InternalCommand[] = [];
        c[Internal].commands.forEach((cmd) => all.push(cmd));
        return all;
      },
    ]) {
      const root = await initCommand({ ...wide(4) });
      const all = read(root);

      expect(all).toHaveLength(4);
      for (const cmd of all) {
        expect(lockedProps(cmd, ['args', 'commands', 'options']), cmd.name).toEqual([
          true,
          true,
          true,
        ]);
        for (const opt of cmd[Internal].options.values() as Iterable<InternalOption>) {
          expect(lockedProps(opt, ['alias', 'env', 'format', 'name', 'negate']), opt.name).toEqual([
            true,
            true,
            true,
            true,
            true,
          ]);
        }
      }
    }
  });

  it('should lock a command the registry finds and the default it names', async () => {
    const root = await initCommand({
      name: 'app',
      commands: { a: { default: true, options: { '--x': 'X' } }, b: { options: { '--y': 'Y' } } },
    });

    const found = root[Internal].commands.find('b')!;
    expect(lockedProps(found, ['options'])).toEqual([true]);

    const chosen = root[Internal].commands.default!;
    expect(chosen.name).toBe('a');
    expect(lockedProps(chosen, ['options'])).toEqual([true]);
  });

  it('should lock a command a hook is handed through its registries', async () => {
    const seen: boolean[][] = [];
    const schema: Schema = {
      ...wide(3),
      hooks: {
        init: ({ commands }) => {
          for (const cmd of commands.values()) {
            seen.push(lockedProps(cmd, ['options']));
          }
        },
      },
    };

    await initCommand({ ...schema });

    expect(seen).toEqual([[true], [true], [true]]);
  });

  it('should hand a hook the whole tree and let it change it', async () => {
    const schema: Schema = {
      ...wide(3),
      hooks: {
        init: async ({ commands }) => {
          await commands.add({ name: 'added', run: noop });
          // and a child the schema declared, which was built without being locked
          await commands.get('cmd0')![Internal].options.add({ format: '--late [v]' });
        },
      },
    };

    const root = await initCommand({ ...schema });

    expect([...root[Internal].commands.keys()]).toEqual(['cmd0', 'cmd1', 'cmd2', 'added']);
    expect(root[Internal].commands.get('added')?.name).toBe('added');
    expect(root[Internal].commands.get('cmd0')![Internal].options.get('late')?.name).toBe('late');
  });

  it('should hand an init hook a locked command', async () => {
    const seen: boolean[][] = [];
    const root = await initCommand({
      name: 'app',
      commands: {
        child: {
          options: { '--x': 'X' },
          hooks: {
            init: ({ cmd }: CommandHookData) => void seen.push(lockedProps(cmd, ['options'])),
          },
        },
      },
    });

    expect(seen).toEqual([[true]]);
    expect(isUnlocked(held(root, 'child'))).toBe(false);
  });
});

describe('what a deferred command shows', () => {
  it('should hand a parse hook the keys an eager command hands it', async () => {
    const data: string[][] = [];
    const schema: Schema = {
      name: 'app',
      completion: false,
      schema: false,
      commands: {
        lazy: { run: noop, hooks: { parse: (d) => void data.push(Object.keys(d)) } },
        eager: {
          run: noop,
          hooks: { init: noop, parse: (d) => void data.push(Object.keys(d)) },
        },
      },
    };

    await main({ argv: ['lazy'], schema, stderr: { write: noop }, stdout: { write: noop } });
    await main({ argv: ['eager'], schema, stderr: { write: noop }, stdout: { write: noop } });

    expect(data).toHaveLength(2);
    expect(data[0]).toEqual(data[1]);
  });

  it('should name a command as it was named when the lock was made, whatever it is called later', async () => {
    const root = await initCommand({ ...wide(2) });
    const cmd = root[Internal].commands.get('cmd1')!;

    cmd.name = 'renamed';

    expect(() => {
      (cmd as unknown as Record<string, unknown>).options = {};
    }).toThrow(/on the initialized "cmd1" command/u);
  });

  it('should name an option as it was labelled when the lock was made', async () => {
    const root = await initCommand({ ...wide(1) });
    const opt = root[Internal].commands.get('cmd0')![Internal].options.get('b')!;

    opt[Internal].label = 'EVIL';

    expect(() => {
      (opt as unknown as Record<string, unknown>).name = 'x';
    }).toThrow(/on the initialized "--b" option/u);
  });

  it('should lock what getOrInsert and getOrInsertComputed hand out', async () => {
    const root = await initCommand({ ...wide(2) });
    const registry = root[Internal].commands;

    const first = registry.getOrInsert('cmd0', held(root, 'cmd1'));
    const second = registry.getOrInsertComputed('cmd1', () => first);

    expect(first.name).toBe('cmd0');
    expect(lockedProps(first, ['options'])).toEqual([true]);
    expect(lockedProps(second, ['options'])).toEqual([true]);
  });

  it('should say what it does about every member Map.prototype has', () => {
    // a registry locks what it hands out, so a `Map` method that returns a stored value is a way
    // round the lock, and a runtime adds one now and then: `getOrInsert()` and
    // `getOrInsertComputed()` came with node 26 and handed back an unlocked command until
    // SIG-1345's review found them by hand. A member this list has not heard of fails here,
    // naming it, on the runtime that has it (SIG-1355). An override is also an `@internal`
    // one, since `MapIterator` is TypeScript 5.6's: `typescript-5.4.test.ts` is the other half
    const overridden = [
      'entries',
      'forEach',
      'get',
      'getOrInsert',
      'getOrInsertComputed',
      'set',
      'values',
      Symbol.iterator,
    ];
    const leftAlone: Record<string | symbol, string> = Object.assign(Object.create(null), {
      clear: 'removes, and hands out nothing',
      constructor: 'is the class',
      delete: 'answers whether it removed one',
      has: 'answers whether a key is there',
      keys: 'hands out names, which are not commands',
      size: 'is a number',
      [Symbol.toStringTag]: 'is a string',
    });

    const unclassified = Reflect.ownKeys(Map.prototype).filter(
      (key) => !overridden.includes(key) && !Object.hasOwn(leftAlone, key)
    );
    expect(
      unclassified.map(String),
      'Map.prototype has a member CommandRegistry has not decided about: if it hands out a stored command, override it to lock what it returns, and list it here either way'
    ).toEqual([]);

    // an override that has gone is a way round the lock whatever the runtime has
    const missing = overridden.filter((key) => !Object.hasOwn(CommandRegistry.prototype, key));
    expect(missing.map(String)).toEqual([]);
    // and a member left alone is one the registry does not write, or its reason is stale
    const written = Reflect.ownKeys(leftAlone).filter(
      (key) => key !== 'constructor' && Object.hasOwn(CommandRegistry.prototype, key)
    );
    expect(written).toEqual([]);
  });

  it('should lock a command whose init hook arrived while its own children were being built', async () => {
    const seen: boolean[] = [];
    // the list form builds from this very object, so a hook written onto it by a grandchild's
    // own hook is there when the child reaches its turn
    const child: Command = {
      name: 'child',
      options: { '--x': 'X' },
      commands: {
        grand: {
          hooks: {
            init: () => {
              child.hooks = {
                init: ({ cmd }: CommandHookData) =>
                  void seen.push(lockedProps(cmd, ['options'])[0]!),
              };
            },
          },
        },
      },
    };

    await initCommand({ name: 'app', commands: [child] });

    expect(seen).toEqual([true]);
  });
});

describe('a bad declaration in a command nobody named', () => {
  it('should still throw for one nested under a command nobody named', async () => {
    const schema: Schema = {
      name: 'app',
      commands: {
        good: { run: noop },
        outer: { commands: { inner: { options: { '---nope': 'x' } } } },
      },
    };

    await expect(
      main({ argv: ['good'], schema, settings: { errorHandler: false } })
    ).rejects.toThrow(/option format/iu);
  });

  const bad: [string, Record<string, unknown>, RegExp][] = [
    ['an option format', { options: { '---nope': 'x' } }, /option format/iu],
    ['a spelling two options share', { options: { '-a, --one': 'x', '-a, --two': 'y' } }, /-a/u],
    ['a path beside a run', { path: './x.js', run: noop }, /Cannot combine "path" with "run"/u],
    ['a hidden that is not a boolean', { hidden: 'yes' }, /hidden/iu],
    ['an alias that is a sibling', { alias: 'good' }, /sibling/u],
    ['a non-function init hook', { hooks: { init: 'nope' } }, /init hook to be a function/u],
  ];

  it.each(bad)(
    'should still throw for %s, on a run that names another command',
    async (_, decl, message) => {
      const schema: Schema = {
        name: 'app',
        commands: { good: { run: noop }, broken: { ...decl } as never },
      };

      await expect(
        main({ argv: ['good'], schema, settings: { errorHandler: false } })
      ).rejects.toThrow(message);
      await expect(parse({ argv: ['good'], schema })).rejects.toThrow(message);
    }
  );
});
