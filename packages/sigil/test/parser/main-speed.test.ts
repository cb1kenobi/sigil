import { initCommand } from '../../src/parser/command/init-command.js';
import { isUnlocked } from '../../src/parser/command/lock-command.js';
import { parse } from '../../src/parser/parse.js';
import { unexpectedArgument } from '../../src/parser/suggest.js';
import { Internal, type InternalCommand } from '../../src/types.js';
import { describe, expect, it } from 'vitest';

/**
 * SIG-1379: what was taken off the path of one `main()` call, held to what it did before.
 */

/** A command as the registry holds it, without asking the registry to lock it. */
function held(parent: InternalCommand, name: string): InternalCommand {
  return Map.prototype.get.call(parent[Internal].commands, name) as InternalCommand;
}

/** The message assigning `commands` throws, or `''` where the assignment is taken. */
function refusal(cmd: InternalCommand): string {
  try {
    (cmd as unknown as Record<string, unknown>).commands = {};
    return '';
  } catch (e) {
    return (e as Error).message;
  }
}

const builtIn = ['help', 'completion', 'schema'];

describe('the commands the parser adds', () => {
  it('should not be locked by a run that does not ask for them', async () => {
    const state = await parse({ argv: ['go'], schema: { name: 'app', commands: { go: {} } } });
    const root = state.contexts.at(-1)!;

    expect(builtIn.map((name) => isUnlocked(held(root, name)))).toEqual([true, true, true]);
  });

  it('should be locked when the registry hands one out', async () => {
    const state = await parse({ argv: [], schema: { name: 'app' } });
    const root = state.contexts.at(-1)!;

    for (const name of builtIn) {
      expect(refusal(root[Internal].commands.get(name)!)).toContain(
        `Cannot set "commands" on the initialized "${name}" command: the parser reads cmd[Internal].commands, so change that instead`
      );
    }
  });

  it('should still be recognized when argv names help', async () => {
    const state = await parse({
      argv: ['help', 'go'],
      schema: { name: 'app', commands: { go: {} } },
    });

    expect(state.help?.via).toBe('command');
    expect(state.help?.contexts[0]!.name).toBe('go');
  });
});

describe('a suggestion', () => {
  it('should read the names of a level without locking it', async () => {
    const root = await initCommand({
      name: 'app',
      commands: { build: {}, '!burn': {}, deploy: { alias: 'ship' } },
    });

    expect(unexpectedArgument('buidl', root)).toBe(
      'Unexpected argument "buidl". Did you mean "build"?'
    );
    expect(unexpectedArgument('shpi', root)).toBe(
      'Unexpected argument "shpi". Did you mean "ship"?'
    );
    expect(isUnlocked(held(root, 'build'))).toBe(true);
    expect(isUnlocked(held(root, 'deploy'))).toBe(true);
  });
});

describe('a choices list', () => {
  it('should be judged when a hook gives one to an option that declared none', async () => {
    await expect(
      parse({
        argv: ['--mode', 'slow'],
        schema: {
          name: 'app',
          options: { '--mode <mode>': 'Mode' },
          hooks: {
            afterParse(state) {
              state.contexts[0]![Internal].options.get('--mode')!.choices = ['fast'];
            },
          },
        },
      })
    ).rejects.toThrow('Invalid value "slow" for option --mode');
  });

  it('should be judged when a hook gives one to an argument that declared none', async () => {
    await expect(
      parse({
        argv: ['slow'],
        schema: {
          name: 'app',
          args: ['<mode>'],
          hooks: {
            afterParse(state) {
              state.contexts[0]![Internal].args[0]!.choices = ['fast'];
            },
          },
        },
      })
    ).rejects.toThrow('Invalid value "slow" for argument <mode>');
  });
});

describe('an option format that repeats a part', () => {
  it('should build the option a format without the repeat builds', async () => {
    const state = await parse({
      argv: ['-m', 'a'],
      schema: { name: 'app', options: { '-m, -m, --mode <m>, --mode <m>': 'Mode' } },
    });
    const option = state.contexts[0]![Internal].options.get('--mode')!;

    expect(state.argv).toEqual({ mode: 'a' });
    expect([...option[Internal].long]).toEqual(['--mode']);
    expect([...option[Internal].short]).toEqual(['-m']);
    expect(option.required).toBe(true);
  });
});
