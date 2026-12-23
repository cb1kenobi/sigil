/**
 * Values given as data rather than as argv, which is how a tool call reaches a
 * command (SIG-721): keyed by destination, judged as a typed value is, and never
 * turned back into tokens.
 */

import { main } from '../../src/index.js';
import { parse } from '../../src/parser/parse.js';
import type { Schema } from '../../src/types.js';
import { UsageError } from '../../src/util/usage-error.js';
import { describe, expect, it } from 'vitest';

const schema: Schema = {
  commands: {
    go: {
      args: [{ name: '[n]', type: 'int' }, { name: '[word]' }],
      options: {
        '--mode [mode]': { choices: ['fast', 'slow'] },
        '--no-color': {},
        '--port [port]': { default: 80, env: 'PORT', type: 'int' },
        '--tag [tag]': { multiple: true },
        '--token <token>': {},
      },
      run() {},
    },
  },
  name: 'mycli',
};

/** The argv `go` gets for these values. */
async function argvOf(input: Record<string, unknown>, env: Record<string, string> = {}) {
  return (await parse({ argv: ['go'], env, input: { token: 't', ...input }, schema })).argv;
}

/** What a parse with these values rejects with. */
async function refusal(input: Record<string, unknown>): Promise<UsageError> {
  try {
    await parse({ argv: ['go'], env: {}, input: { token: 't', ...input }, schema });
  } catch (err) {
    return err as UsageError;
  }
  throw new Error('expected a refusal');
}

describe('input given as data', () => {
  it('should put a positional that starts with a dash on its argument, which argv cannot', async () => {
    // `mycli go -5` reads `-5` as an option; there is no way to type it as the
    // argument, and that is the whole reason input is not rebuilt as argv
    const argv = await argvOf({ n: -5, word: '--not-an-option' });
    expect(argv.n).toBe(-5);
    expect(argv.word).toBe('--not-an-option');
  });

  it('should judge a value by checkValue(), so a string still coerces', async () => {
    expect((await argvOf({ port: 8080 })).port).toBe(8080);
    expect((await argvOf({ port: '8080' })).port).toBe(8080);

    const err = await refusal({ port: 1.5 });
    expect(err).toBeInstanceOf(UsageError);
    expect(err.code).toBe('invalid-value');
  });

  it("should hold a value to the declaration's choices", async () => {
    expect((await argvOf({ mode: 'fast' })).mode).toBe('fast');
    expect((await refusal({ mode: 'warp' })).code).toBe('invalid-value');
  });

  it('should satisfy a required option, and refuse a key nothing declares', async () => {
    // `token` is required and is given by every call here
    expect((await argvOf({})).token).toBe('t');
    const err = await refusal({ nope: 1 });
    expect(err.code).toBe('unknown-option');
    expect(err.message).toBe('Unknown option "nope"');
  });

  it('should outrank the environment and a default, as a typed value does', async () => {
    expect((await argvOf({}, { PORT: '9000' })).port).toBe(9000);
    expect((await argvOf({ port: 1234 }, { PORT: '9000' })).port).toBe(1234);
    expect((await argvOf({})).port).toBe(80);
  });

  it('should collect a repeatable option as a list, a single value included', async () => {
    expect((await argvOf({ tag: ['a', 'b'] })).tag).toEqual(['a', 'b']);
    expect((await argvOf({ tag: 'a' })).tag).toEqual(['a']);
  });

  it('should write a negated flag through the destination it shares', async () => {
    expect((await argvOf({})).color).toBe(true);
    expect((await argvOf({ color: false })).color).toBe(false);
    expect((await refusal({ color: 'nope' })).code).toBe('invalid-value');
  });

  it('should reach the command through main(), with its run() seeing the values', async () => {
    let seen: Record<string, unknown> | undefined;
    await main({
      argv: ['go'],
      input: { n: -1, token: 'x' },
      schema: {
        ...schema,
        commands: {
          go: {
            ...(schema.commands as Record<string, object>).go,
            run({ argv }: { argv: Record<string, unknown> }) {
              seen = argv;
            },
          },
        },
      },
      settings: { errorHandler: false },
    });
    expect(seen).toMatchObject({ n: -1, token: 'x' });
  });
});

/** What one parse came to: the values and what each transform was handed, or the error. */
async function outcome(
  declare: (seen: unknown[]) => Schema,
  from: { argv?: string[]; input?: Record<string, unknown> }
): Promise<unknown> {
  const seen: unknown[] = [];
  try {
    const { argv } = await parse({
      argv: from.argv ?? [],
      env: {},
      input: from.input,
      schema: declare(seen),
    });
    return { argv, seen };
  } catch (err) {
    const { code, message, name } = err as { code?: string; message: string; name: string };
    return { code, message, name, seen };
  }
}

/** A schema with one option, whose transform records what it is handed. */
function option(
  format: string,
  declaration: Record<string, unknown>,
  change: (value: any) => unknown = () => undefined
): (seen: unknown[]) => Schema {
  return (seen) => ({
    name: 'mycli',
    options: {
      [format]: {
        ...declaration,
        transform: (value: any) => {
          seen.push(value);
          return change(value);
        },
      },
    },
  });
}

/** A schema with one argument, whose transform records what it is handed. */
function argument(
  name: string,
  declaration: Record<string, unknown>,
  change: (value: any) => unknown = () => undefined
): (seen: unknown[]) => Schema {
  return (seen) => ({
    args: [
      {
        ...declaration,
        name,
        transform: (value: any) => {
          seen.push(value);
          return change(value);
        },
      },
    ],
    name: 'mycli',
  });
}

/** A check an app writes in a `transform`. */
function noParent(value: string): void {
  if (value.includes('..')) {
    throw new UsageError('The path may not contain ..', 'invalid-value');
  }
}

describe('input runs a transform as argv does', () => {
  const table: [
    string,
    (seen: unknown[]) => Schema,
    string[],
    Record<string, unknown>,
    // whether both refuse, so that a row cannot pass by failing the same way by accident
    boolean?,
  ][] = [
    [
      'a check that refuses',
      option('--path <p>', {}, noParent),
      ['--path', '../x'],
      { path: '../x' },
      true,
    ],
    [
      'a check that throws a plain Error',
      option('--path <p>', {}, () => {
        throw new Error('no');
      }),
      ['--path', 'x'],
      { path: 'x' },
      true,
    ],
    [
      'a check that lets a value by',
      option('--path <p>', {}, noParent),
      ['--path', 'x'],
      { path: 'x' },
    ],
    [
      'a rewrite',
      option('--tags <t>', {}, (v: string) => v.split(',')),
      ['--tags', 'a,b'],
      { tags: 'a,b' },
    ],
    [
      'a number for an int, handed as text',
      option('--port <n>', { type: 'int' }, (v: string) => v.trim()),
      ['--port', '8080'],
      { port: 8080 },
    ],
    [
      'text the transform makes into an int',
      option('--port <n>', { type: 'int' }, (v: string) => v.replace(',', '')),
      ['--port', '8,080'],
      { port: '8,080' },
    ],
    [
      'a returned string the type rejects',
      option('--port <n>', { type: 'int' }, () => 'nope'),
      ['--port', '1'],
      { port: 1 },
      true,
    ],
    [
      'choices judged on what was returned',
      option('--mode <m>', { choices: ['FAST'] }, (v: string) => v.toUpperCase()),
      ['--mode', 'fast'],
      { mode: 'fast' },
    ],
    [
      'choices refusing what was returned',
      option('--mode <m>', { choices: ['fast'] }, (v: string) => v.toUpperCase()),
      ['--mode', 'fast'],
      { mode: 'fast' },
      true,
    ],
    [
      'once per member',
      option('--tag <t>', { multiple: true }, (v: string) => `#${v}`),
      ['--tag', 'a', '--tag', 'b'],
      { tag: ['a', 'b'] },
    ],
    [
      'a flag',
      option('--force', {}, (v: boolean) => (v ? 'yes' : undefined)),
      ['--force'],
      { force: true },
    ],
    ['a negated flag', option('--no-color', {}), ['--no-color'], { color: false }],
    ['a counter', option('--verbose', { type: 'count' }), ['--verbose=3'], { verbose: 3 }],
    [
      'a counter given something that is no number',
      option('--verbose', { type: 'count' }, () => true),
      ['--verbose=3'],
      { verbose: 3 },
    ],
    [
      'a bool that takes a value',
      option('--on <v>', { type: 'bool' }),
      ['--on', 'true'],
      { on: true },
    ],
    ['a yesno', option('--ok <v>', { type: 'yesno' }), ['--ok', 'no'], { ok: false }],
    [
      'a json object',
      option('--data <j>', { type: 'json' }, (v: string) => v.replace('1', '2')),
      ['--data', '{"a":1}'],
      { data: { a: 1 } },
    ],
    [
      'a Date',
      option('--at <d>', { type: 'date' }),
      ['--at', '2024-06-15T12:00:00.000Z'],
      { at: new Date('2024-06-15T12:00:00Z') },
    ],
    ['an argument', argument('[path]', {}, noParent), ['../x'], { path: '../x' }, true],
    [
      'an argument that is not a list, returning one',
      argument('[path]', {}, (v: string) => v.split('/')),
      ['a/b'],
      { path: 'a/b' },
    ],
    [
      'a variadic argument, whole',
      argument('<n...>', { type: 'int' }, (v: string[]) => v.filter((it) => it !== '0')),
      ['1', '0', '2'],
      { n: [1, 0, 2] },
    ],
    [
      'a variadic argument, returning one string',
      argument('<n...>', {}, (v: string[]) => v.join('+')),
      ['a', 'b'],
      { n: ['a', 'b'] },
    ],
  ];

  it.each(table)('should treat %s the same both ways', async (_, declare, argv, input, refused) => {
    const typed = await outcome(declare, { argv });
    expect(await outcome(declare, { input })).toEqual(typed);
    expect((typed as { seen: unknown[] }).seen.length).toBeGreaterThan(0);
    expect('message' in (typed as object)).toBe(refused === true);
  });

  it('should run the negated flag for false beside a valued twin, as argv does', async () => {
    const declare = (seen: unknown[]): Schema => ({
      name: 'mycli',
      options: {
        '--cheese <type>': { choices: ['brie'] },
        '--no-cheese': { transform: (v: boolean) => void seen.push(v) },
      },
    });
    const typed = await outcome(declare, { argv: ['--no-cheese'] });
    expect(typed).toEqual({ argv: { cheese: false }, seen: [false] });
    expect(await outcome(declare, { input: { cheese: false } })).toEqual(typed);
  });

  it('should refuse a typed value of the wrong type before the transform sees it', async () => {
    const result = await outcome(option('--port <n>', { type: 'int' }), { input: { port: 1.5 } });
    expect(result).toMatchObject({ code: 'invalid-value', name: 'UsageError', seen: [] });
  });

  it.each(['5', '{"a":1}', '"q"', 'hello'])(
    'should read the string %s for a json option as JSON text, whatever its transform',
    async (data) => {
      // a string is JSON text with no transform too, so a transform that returns text must not
      // turn it into a string value
      const plain = await outcome(
        () => ({ name: 'mycli', options: { '--data <j>': { type: 'json' } } }),
        { input: { data } }
      );
      const typed = await outcome(option('--data <j>', { type: 'json' }), {
        argv: ['--data', data],
      });
      expect(typed).toEqual({ ...(plain as object), seen: [data] });
      for (const change of [() => undefined, (v: string) => v.trim()]) {
        const declare = option('--data <j>', { type: 'json' }, change);
        expect(await outcome(declare, { input: { data } })).toEqual(typed);
      }
      expect('message' in (typed as object)).toBe(data === 'hello');
    }
  );

  it('should refuse a value with no JSON text rather than crash', async () => {
    const data: Record<string, unknown> = {};
    data.self = data;
    const result = await outcome(option('--data <j>', { type: 'json' }), { input: { data } });
    expect(result).toMatchObject({ code: 'invalid-value', name: 'UsageError', seen: [] });
  });

  it('should not run a transform over a variadic argument given no members', async () => {
    // argv never does: with no positional there is nothing to hand it
    const result = await outcome(argument('[n...]', {}, noParent), { input: { n: [] } });
    expect(result).toEqual({ argv: { n: [] }, seen: [] });
  });
});

describe('an empty list where a value is required (SIG-1428)', () => {
  const app = (command: Record<string, unknown>): Schema =>
    ({ commands: { go: { run() {}, ...command } }, name: 'mycli' }) as Schema;
  const got = async (
    command: Record<string, unknown>,
    from: { argv?: string[]; env?: Record<string, string>; input: Record<string, unknown> }
  ): Promise<unknown> => {
    const { argv = [], env = {}, input } = from;
    try {
      return (await parse({ argv: ['go', ...argv], env, input, schema: app(command) })).argv;
    } catch (err) {
      return (err as UsageError).code;
    }
  };

  const option = (extra: object = {}) => ({
    options: { '--tag <tag>': { multiple: true, ...extra } },
  });
  const argument = (extra: object = {}) => ({ args: [{ name: '<tag...>', ...extra }] });

  it.each([
    ['option', option, 'missing-option'],
    ['variadic argument', argument, 'missing-argument'],
  ])('should not count as a required %s given', async (_kind, declare, code) => {
    expect(await got(declare(), { input: { tag: [] } })).toBe(code);
    expect(await got(declare(), { input: { tag: ['a'] } })).toEqual({ tag: ['a'] });
  });

  it.each([
    ['option', option],
    ['variadic argument', argument],
  ])(
    'should leave a required %s to argv, the environment and a default',
    async (_kind, declare) => {
      const command = declare({ default: 'd', env: 'TAG' });
      expect(await got(command, { input: { tag: [] } })).toEqual({ tag: ['d'] });
      expect(await got(command, { env: { TAG: 'e' }, input: { tag: [] } })).toEqual({ tag: ['e'] });
      const argv = declare === option ? ['--tag', 'v'] : ['v'];
      expect(await got(command, { argv, input: { tag: [] } })).toEqual({ tag: ['v'] });
    }
  );

  it('should not count where another declaration of the destination requires it', async () => {
    const twin = { options: { '--no-tag': {}, '--tag <tag>': { multiple: true } } };
    expect(await got(twin, { input: { tag: [] } })).toBe('missing-option');
    expect(await got(twin, { input: { tag: false } })).toEqual({ tag: false });

    const both = {
      args: [{ name: '[tag...]' }],
      options: { '--tag <tag>': { multiple: true } },
    };
    expect(await got(both, { input: { tag: [] } })).toBe('missing-option');

    // the root requires it, and the nearer declaration, which takes the value, does not
    const nested: Schema = {
      commands: {
        go: { options: { '--tag [tag]': { default: 'd', multiple: true } }, run() {} },
      },
      name: 'mycli',
      options: { '--tag <tag>': { multiple: true } },
    };
    const { argv } = await parse({ argv: ['go'], env: {}, input: { tag: [] }, schema: nested });
    expect(argv.tag).toEqual(['d']);
  });

  it('should keep the empty list of an optional one, over its default', async () => {
    const tags = { options: { '--tag [tag]': { default: 'd', multiple: true } } };
    expect(await got(tags, { input: { tag: [] } })).toEqual({ tag: [] });
    expect(await got({ args: [{ name: '[tag...]' }] }, { input: { tag: [] } })).toEqual({
      tag: [],
    });
  });
});
