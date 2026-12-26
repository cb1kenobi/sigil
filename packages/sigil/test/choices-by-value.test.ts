import { valuesFor } from '../src/completion/typed.js';
import { checkSlotValue, commandPalette } from '../src/components/palette.js';
/**
 * `choices` holding a `Date` or a JSON object could never match, while the JSON
 * Schema `enum` listed them (SIG-1463).
 */
import { multiselect, select } from '../src/components/prompt.js';
import { createConfig } from '../src/config/index.js';
import { parse } from '../src/parser/parse.js';
import { commandSurface, inputSchema } from '../src/reference/index.js';
import type { Schema } from '../src/types.js';
import { screenSetup, tick } from './components/helpers.js';
import { describe, expect, it } from 'vitest';

const WHEN = '2024-06-15T12:00:00.000Z';
const OTHER = '2024-06-16T12:00:00.000Z';

const options: Schema['options'] = {
  '--when [at]': { choices: [new Date(WHEN)], type: 'date' },
  '--data [json]': { choices: [{ a: 1, b: [2] }, [3, 4]], type: 'json' },
  '--list [json]': { choices: [{ a: 1 }, [3, 4]], multiple: true, type: 'json' },
};

async function argv(args: string[], env: Record<string, string> = {}) {
  return (await parse({ argv: args, env, schema: { name: 'app', options } })).argv;
}

describe('a Date or JSON choice (SIG-1463)', () => {
  it('should accept a date choice however its instant is written', async () => {
    expect((await argv(['--when', WHEN])).when).toEqual(new Date(WHEN));
    expect((await argv(['--when', '2024-06-15T13:00:00+01:00'])).when).toEqual(new Date(WHEN));
    await expect(argv(['--when', OTHER])).rejects.toThrow(/Invalid value/);
  });

  it('should accept an object or array choice with the same contents', async () => {
    expect((await argv(['--data', '{"b":[2],"a":1}'])).data).toEqual({ a: 1, b: [2] });
    expect((await argv(['--data', '[3,4]'])).data).toEqual([3, 4]);
    await expect(argv(['--data', '{"a":1,"b":[5]}'])).rejects.toThrow(/Invalid value/);
    await expect(argv(['--data', '{"a":1,"b":[2],"c":0}'])).rejects.toThrow(/Invalid value/);
    await expect(argv(['--data', '[4,3]'])).rejects.toThrow(/Invalid value/);
  });

  it('should check each use of a multiple option as one value', async () => {
    const parsed = await argv(['--list', '{"a":1}', '--list', '[3,4]']);
    expect(parsed.list).toEqual([{ a: 1 }, [3, 4]]);
    await expect(argv(['--list', '{"a":2}'])).rejects.toThrow(/Invalid value/);
    // 3 and 4 are not choices, though the list they would make is one
    await expect(argv(['--list', '3', '--list', '4'])).rejects.toThrow(/Invalid value/);
  });

  it('should let no array of choices stand in for one of them', async () => {
    await expect(argv(['--data', '[[3,4]]'])).rejects.toThrow(/Invalid value/);
    await expect(argv(['--data', '[{"a":1,"b":[2]}]'])).rejects.toThrow(/Invalid value/);
  });

  it('should accept them from a default and the environment', async () => {
    const schema: Schema = {
      name: 'app',
      options: {
        '--when [at]': { choices: [new Date(WHEN)], default: WHEN, type: 'date' },
        '--data [json]': { choices: [{ a: 1 }], env: 'DATA', type: 'json' },
      },
    };
    const state = await parse({ argv: [], env: { DATA: '{"a":1}' }, schema });
    expect(state.argv).toMatchObject({ data: { a: 1 }, when: new Date(WHEN) });
  });

  it('should accept them in a config file', async () => {
    const read = () => ({ value: { data: { a: 1 }, when: WHEN } });
    const config = await createConfig({
      env: {},
      layers: [
        { name: 'o', store: { format: 'object', read: async () => read(), readSync: read } },
      ],
      schema: {
        data: { choices: [{ a: 1 }], type: 'json' },
        when: { choices: [new Date(WHEN)], type: 'date' },
      },
    });
    expect(config.get('when')).toEqual(new Date(WHEN));
    expect(config.get('data')).toEqual({ a: 1 });
  });

  it('should list in the schema enum what a caller sends, and accept it', async () => {
    const app = await commandSurface({
      name: 'app',
      options: {
        ...options,
        '--any [v]': { choices: [new Date(WHEN), '2024-06-15'], type: 'auto' },
        // a transform is how a choice no `date` produces still gets declared (SIG-1498)
        '--day [at]': {
          choices: ['2024-06-15', new Date(WHEN)],
          transform: () => undefined,
          type: 'date',
        },
      },
    });
    const schema = inputSchema(app, app.commands[0]);
    expect(schema.properties?.when.enum).toStrictEqual([WHEN]);
    expect(schema.properties?.day.enum).toStrictEqual([WHEN]);
    expect(schema.properties?.any.enum).toStrictEqual([WHEN]);
    expect(schema.properties?.data.enum).toStrictEqual([{ a: 1, b: [2] }, [3, 4]]);

    for (const value of schema.properties?.data.enum ?? []) {
      await parse({ input: { data: value }, schema: { name: 'app', options } });
    }
    await parse({ input: { when: WHEN }, schema: { name: 'app', options } });
  });

  it('should offer each as the text the parser reads back', () => {
    expect(valuesFor('date', [new Date(WHEN)])).toEqual([WHEN]);
    expect(valuesFor('json', [{ a: 1 }, 'x'])).toEqual(['{"a":1}', '"x"']);
    expect(valuesFor('auto', [new Date(WHEN), [1]])).toEqual([WHEN, '[1]']);
  });

  it('should be offered by the command palette', async () => {
    const ui = screenSetup({ columns: 60, rows: 12 });
    const schema: Schema = {
      commands: {
        build: {
          args: [{ choices: [new Date(WHEN)], name: '<when>', type: 'date' }],
          options: { '--data <v>': { choices: ['x'], type: 'json' } },
          run(): void {},
        },
      },
      completion: false,
      help: false,
      name: 'mycli',
      schema: false,
    };
    const state = await parse({ argv: [], schema });
    const answer = commandPalette(state, { ansi: ui.ansi, terminal: ui.terminal });
    for (let i = 0; i < 3; i++) {
      await tick();
      ui.stdin.write('\r');
    }
    await expect(answer).resolves.toMatchObject({
      argv: ['build', WHEN, '--data="x"'],
    });
  });

  it('should be accepted by the command palette', () => {
    const slot = { label: '[at]', multiple: false, required: false };
    expect(
      checkSlotValue({ ...slot, choices: [new Date(WHEN)], type: 'date' }, WHEN)
    ).toBeUndefined();
    expect(
      checkSlotValue({ ...slot, choices: [{ a: 1 }], type: 'json' }, '{"a":1}')
    ).toBeUndefined();
    expect(checkSlotValue({ ...slot, choices: [{ a: 1 }], type: 'json' }, '{"a":2}')).toMatch(
      /Invalid value/
    );
  });

  it('should answer a prompt with the choice it equals', async () => {
    const ui = screenSetup({ inputTTY: false, isTTY: false });
    const day = new Date(WHEN);
    const data = { a: 1 };
    const state = await parse({
      argv: ['--when', WHEN, '--data', '{"a":1}'],
      schema: {
        name: 'app',
        options: { '--when [at]': { type: 'date' }, '--data [json]': { type: 'json' } },
      },
    });

    const picked = await select({
      choices: [{ label: 'day', value: day }],
      message: 'When?',
      option: '--when',
      state,
      terminal: ui.terminal,
    });
    expect(picked).toBe(day);

    const many = await multiselect({
      choices: [{ label: 'data', value: data }],
      message: 'Data?',
      option: '--data',
      state,
      terminal: ui.terminal,
    });
    expect(many[0]).toBe(data);
  });

  it('should say what to pass as text the parser reads back', async () => {
    const ui = screenSetup({ inputTTY: false, isTTY: false });
    const state = await parse({
      argv: [],
      schema: {
        name: 'app',
        options: { '--when [at]': { choices: [new Date(WHEN)], type: 'date' } },
      },
    });
    await expect(
      select({
        choices: [{ label: 'day', value: new Date(WHEN) }],
        message: 'When?',
        option: '--when',
        state,
        terminal: ui.terminal,
      })
    ).rejects.toThrow(`--when <${WHEN}>`);
  });
});

describe('a refused value in the Invalid value error (SIG-1497)', () => {
  const schema: Schema = {
    args: [{ choices: [new Date(WHEN)], name: '[at]', type: 'date' }],
    name: 'app',
    options: {
      '--day [at]': { choices: [new Date(WHEN)], type: 'date' },
      '--data [json]': { choices: [{ a: 1 }, 1, 2], type: 'json' },
      '--list [json]': { choices: [{ a: 1 }], multiple: true, type: 'json' },
      '--sure [v]': { choices: [true], type: 'yesno' },
      '--n [v]': { choices: [1], type: 'int' },
    },
  };
  const refuse = (args: string[]) => parse({ argv: args, schema });
  // the local midnight the date type reads, which is what a choice is listed as
  const day = new Date('2024-02-02T00:00:00').toISOString();

  it('should print a date as choices are listed, not in local time', async () => {
    await expect(refuse(['--day', '2024-02-02'])).rejects.toThrow(
      `Invalid value "${day}" for option --day`
    );
    await expect(refuse(['2024-02-02'])).rejects.toThrow(
      `Invalid value "${day}" for argument <at>`
    );
  });

  it('should print a JSON object, not [object Object]', async () => {
    await expect(refuse(['--data', '{"b":2}'])).rejects.toThrow(
      'Invalid value "{"b":2}" for option --data'
    );
  });

  it('should print a JSON list whole', async () => {
    await expect(refuse(['--data', '[2,9]'])).rejects.toThrow(
      'Invalid value "[2,9]" for option --data'
    );
  });

  it('should print the one entry of a multiple option that is refused', async () => {
    await expect(refuse(['--list', '{"a":1}', '--list', '[2]'])).rejects.toThrow(
      'Invalid value "[2]" for option --list'
    );
  });

  it('should print a yesno as the word, and a number as it was', async () => {
    await expect(refuse(['--sure', 'no'])).rejects.toThrow('Invalid value "no" for option --sure');
    await expect(refuse(['--n', '7'])).rejects.toThrow('Invalid value "7" for option --n');
  });

  it('should keep the control characters JSON leaves raw escaped', async () => {
    await expect(refuse(['--data', '"a\u009bb"'])).rejects.toThrow(
      'Invalid value ""a\\x9Bb"" for option --data'
    );
  });

  it('should print a default and a config setting the same way', async () => {
    await expect(
      parse({
        argv: [],
        schema: {
          name: 'app',
          options: { '--data [json]': { choices: [{ a: 1 }], default: { b: 2 }, type: 'json' } },
        },
      })
    ).rejects.toThrow('The default "{"b":2}" for option --data is not one of its choices');
    const read = () => ({ value: { data: { b: 2 } } });
    await expect(
      createConfig({
        env: {},
        layers: [
          { name: 'o', store: { format: 'object', read: async () => read(), readSync: read } },
        ],
        schema: { data: { choices: [{ a: 1 }], type: 'json' } },
      })
    ).rejects.toThrow('Invalid value "{"b":2}" for setting "data"');
  });
});
