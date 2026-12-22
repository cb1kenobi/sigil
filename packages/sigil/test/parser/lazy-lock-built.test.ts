import { main } from '../../src/index.js';
import { isArgUnlocked } from '../../src/parser/argument/init-arg.js';
import { initCommand } from '../../src/parser/command/init-command.js';
import { isUnlocked } from '../../src/parser/command/lock-command.js';
import { Internal, type InternalCommand, type Schema } from '../../src/types.js';
import { lockDerived } from '../../src/util/lock-derived.js';
import { sigilPackage, tree } from '../extensions/fixtures.js';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * SIG-1356: the three things SIG-1345 left built eagerly -- a command made from a path or a
 * route walk, a mounted extension, and an argument's two locked properties -- are locked by
 * the registry that holds them when something first asks, as a declared child is. Only when
 * moved: what is refused, and what a caller is handed, is what `lazy-lock.test.ts` holds.
 */

vi.mock('../../src/util/lock-derived.js', async (original) => {
  const real = await original<typeof import('../../src/util/lock-derived.js')>();
  return { ...real, lockDerived: vi.fn(real.lockDerived) };
});

const noop = (): void => {};
const quiet = { stderr: { write: noop }, stdout: { write: noop } };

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

/** The targets `lockDerived()` was called on since the last reset, by name. */
function locked(): string[] {
  return vi.mocked(lockDerived).mock.calls.map(([target]) => (target as { name: string }).name);
}

/** A directory of `count` command modules, `cmd0` onwards, and the schema that routes it. */
function routed(count: number): { dir: string; files: Record<string, string> } {
  const files: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    files[`cmd${i}.mjs`] = `export default { desc: 'd${i}', run() { return ${i}; } };\n`;
  }
  return { dir: tree('lock-routed', files), files };
}

describe('a command built from a path', () => {
  it('should leave a routed command unlocked until it is asked for, and lock it then', async () => {
    const { dir } = routed(3);
    const root = await initCommand({ name: 'app', commands: dir });

    expect(isUnlocked(held(root, 'cmd0'))).toBe(true);
    expect(isUnlocked(held(root, 'cmd1'))).toBe(true);

    const got = root[Internal].commands.get('cmd1')!;

    expect(isUnlocked(got)).toBe(false);
    expect(lockedProps(got, ['args', 'commands', 'options'])).toEqual([true, true, true]);
    expect(isUnlocked(held(root, 'cmd0'))).toBe(true);
  });

  it('should lock only the command argv names, out of a routed directory', async () => {
    const { dir } = routed(8);
    vi.mocked(lockDerived).mockClear();

    const result = await main({
      argv: ['cmd3'],
      schema: { name: 'app', completion: false, schema: false, commands: dir },
      ...quiet,
    });

    expect(result.ok && result.value).toBe(3);
    expect(locked().filter((name) => /^cmd\d+$/u.test(name))).toEqual(['cmd3', 'cmd3']);
  });

  it('should leave a path declared under a name, and a directory command, unlocked as well', async () => {
    const { dir } = routed(2);
    const root = await initCommand({
      name: 'app',
      commands: { one: join(dir, 'cmd0.mjs'), group: dir },
    });

    expect(isUnlocked(held(root, 'one'))).toBe(true);
    expect(isUnlocked(held(root, 'group'))).toBe(true);
    expect(lockedProps(root[Internal].commands.get('group')!, ['commands'])).toEqual([true]);
  });

  it('should lock a level a walk reads when something asks for it', async () => {
    const dir = tree('lock-walk', { 'grp/a.mjs': 'export default { run() {} };\n' });
    const result = await main({
      argv: ['grp', 'a'],
      schema: { name: 'app', completion: false, schema: false, commands: dir },
      ...quiet,
    });

    expect(result.ok).toBe(true);

    const root = await initCommand({ name: 'app', commands: dir });
    const grp = root[Internal].commands.get('grp')!;
    const { loadCommand } = await import('../../src/parser/command/load-command.js');
    await loadCommand(grp, root);

    expect(isUnlocked(held(grp, 'a'))).toBe(true);
    expect(lockedProps(grp[Internal].commands.get('a')!, ['options'])).toEqual([true]);
  });

  it('should hand every routed command out locked from every way of reading a registry', async () => {
    const { dir } = routed(3);
    const root = await initCommand({ name: 'app', commands: dir });

    const all = [...root[Internal].commands.values()];

    expect(all).toHaveLength(3);
    for (const cmd of all) {
      expect(lockedProps(cmd, ['args', 'commands', 'options']), cmd.name).toEqual([
        true,
        true,
        true,
      ]);
    }
  });

  it('should still refuse a route name nobody asked for', async () => {
    const dir = tree('lock-bad', { 'good.mjs': 'export default { run() {} };\n', ' bad.mjs': '' });

    await expect(
      main({
        argv: ['good'],
        schema: { name: 'app', commands: dir },
        settings: { errorHandler: false },
      })
    ).rejects.toThrow(/whitespace|route name/iu);
  });
});

describe('a mounted extension', () => {
  it('should be built without being locked, and locked when it is asked for', async () => {
    const root = await initCommand({
      name: 'host',
      commands: { build: { run: noop } },
      extensions: { deploy: sigilPackage('lock-ext') },
    });

    const mounted = held(root, 'deploy');
    expect(isUnlocked(mounted)).toBe(true);

    const got = root[Internal].commands.get('deploy')!;

    expect(got).toBe(mounted);
    expect(isUnlocked(got)).toBe(false);
    expect(lockedProps(got, ['args', 'commands', 'options'])).toEqual([true, true, true]);
  });

  it('should run the extension as it did', async () => {
    const dir = sigilPackage('lock-ext-run', {
      module: "export default { name: 'x', commands: { hello: { run() { return 'hi'; } } } };\n",
    });

    const result = await main({
      argv: ['deploy', 'hello'],
      schema: { name: 'host', completion: false, schema: false, extensions: { deploy: dir } },
      ...quiet,
    });

    expect(result.ok && result.value).toBe('hi');
  });
});

describe('an argument', () => {
  const wide = (count: number): Schema => ({
    name: 'app',
    completion: false,
    schema: false,
    commands: Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`cmd${i}`, { args: ['<a>', '[b]'], run: noop }])
    ),
  });

  it('should be locked with the command that holds it, and not before', async () => {
    const root = await initCommand({ ...wide(3) });
    const second = held(root, 'cmd1');
    const [first] = second[Internal].args;

    expect(isArgUnlocked(first!)).toBe(true);
    expect(Object.getOwnPropertyDescriptor(first!, 'name')?.set).toBeUndefined();

    const got = root[Internal].commands.get('cmd1')!;

    expect(got).toBe(second);
    expect(isArgUnlocked(first!)).toBe(false);
    for (const arg of got[Internal].args) {
      expect(lockedProps(arg, ['env', 'name']), arg.name).toEqual([true, true]);
    }
    expect(isArgUnlocked(held(root, 'cmd2')[Internal].args[0]!)).toBe(true);
  });

  it('should lock the arguments of only the command argv names', async () => {
    vi.mocked(lockDerived).mockClear();

    await main({ argv: ['cmd4', 'x'], schema: wide(10), ...quiet });

    // the two arguments of `cmd4`, which the parser's own commands do not have
    expect(locked().filter((name) => name === 'a' || name === 'b')).toHaveLength(2);
  });

  it('should name an argument as it was named when the lock was made', async () => {
    const root = await initCommand({ ...wide(1) });
    const arg = root[Internal].commands.get('cmd0')![Internal].args[0]!;

    expect(() => {
      (arg as unknown as Record<string, unknown>).name = 'z';
    }).toThrow(/on the initialized "a" argument/u);
  });

  it('should lock an argument a hook pushes at once, and one of a command with an init hook', async () => {
    const seen: boolean[][] = [];
    const root = await initCommand({
      name: 'app',
      commands: {
        child: {
          args: ['<a>'],
          hooks: {
            init: ({ args }) => {
              args.push('[late]');
              seen.push(...[...args].map((arg) => lockedProps(arg, ['name'])));
            },
          },
        },
      },
    });

    expect(seen).toEqual([[true], [true]]);
    expect(isArgUnlocked(held(root, 'child')[Internal].args[0]!)).toBe(false);
  });

  it('should still refuse a bad argument in a command nobody named', async () => {
    const schema: Schema = {
      name: 'app',
      commands: { good: { run: noop }, broken: { args: ['<a>', { name: 'b', type: 'nope' }] } },
    };

    await expect(
      main({ argv: ['good'], schema, settings: { errorHandler: false } })
    ).rejects.toThrow(/data type/iu);
  });
});
