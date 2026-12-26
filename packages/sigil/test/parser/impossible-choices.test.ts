/**
 * `choices` that the declared type can never produce were accepted, and the
 * option then refused every value, the ones it listed included (SIG-1498).
 */
import { initArg } from '../../src/parser/argument/init-arg.js';
import { initOption } from '../../src/parser/option/init-option.js';
import { parse } from '../../src/parser/parse.js';
import type { Schema } from '../../src/types.js';
import { describe, expect, it } from 'vitest';

const CODE = 'SIGIL_CONTRADICTORY_DECLARATION';
const DAY = new Date('2024-06-15T00:00:00.000Z');

const option = (decl: Record<string, unknown>) =>
  initOption({ format: '--n [v]', ...decl } as Parameters<typeof initOption>[0]);
const argument = (decl: Record<string, unknown>) =>
  initArg({ name: '[n]', ...decl } as Parameters<typeof initArg>[0]);

/** A choice each type cannot produce, and one it can. */
const TYPES: [type: string, possible: unknown, impossible: unknown, shown: string][] = [
  ['bool', true, 'true', '"true"'],
  ['yesno', false, 'no', '"no"'],
  ['int', 1, '1', '"1"'],
  ['int', 2, 1.5, '1.5'],
  ['int', 2, 2 ** 60, '1152921504606847000'],
  ['number', 1.5, '1.5', '"1.5"'],
  ['number', Infinity, NaN, 'NaN'],
  ['string', 'a', 1, '1'],
  ['date', DAY, '2024-06-15', '"2024-06-15"'],
  ['date', DAY, new Date(NaN), 'Invalid Date'],
];

describe('a choice the type cannot produce (SIG-1498)', () => {
  it.each(TYPES)('should refuse it for %s', async (type, possible, impossible, shown) => {
    const choices = [possible, impossible];
    await expect(option({ choices, type })).rejects.toMatchObject({
      code: CODE,
      message: expect.stringContaining(
        `The choice ${shown} of option --n is not a value its type "${type}" can produce`
      ),
    });
    expect(() => argument({ choices, type })).toThrow(
      `The choice ${shown} of argument <n> is not a value its type "${type}" can produce`
    );
    await expect(option({ choices: [possible], type })).resolves.toBeDefined();
    expect(() => argument({ choices: [possible], type })).not.toThrow();
  });

  it('should judge an option that names no type as a string', async () => {
    await expect(option({ choices: [1] })).rejects.toThrow('The choice 1 of option --n');
    expect(() => argument({ choices: [1] })).toThrow('The choice 1 of argument <n>');
  });

  it('should refuse it where the schema is built', async () => {
    const schema: Schema = {
      name: 'app',
      options: { '--n [v]': { choices: ['1', '2'], type: 'int' } },
    };
    await expect(parse({ argv: [], schema })).rejects.toThrow('The choice "1" of option --n');
  });

  it('should leave json alone, since input hands it any value', async () => {
    const schema: Schema = {
      name: 'app',
      options: { '--n [v]': { choices: [DAY, NaN], type: 'json' } },
    };
    const { argv } = await parse({ input: { n: DAY }, schema });
    expect(argv.n).toBe(DAY);
  });

  it('should pass over false, which a negated twin writes', async () => {
    const schema: Schema = {
      name: 'app',
      options: { '--cheese [type]': { choices: ['brie', false] }, '--no-cheese': {} },
    };
    expect((await parse({ argv: ['--no-cheese'], schema })).argv.cheese).toBe(false);
  });

  it('should refuse a spoofed Date as a choice, not crash on it', async () => {
    const spoof = { [Symbol.toStringTag]: 'Date' };
    await expect(option({ choices: [spoof], type: 'date' })).rejects.toMatchObject({ code: CODE });
  });

  it('should leave auto and a transform alone', async () => {
    await expect(option({ choices: ['1', DAY], type: 'auto' })).resolves.toBeDefined();
    await expect(
      option({ choices: ['1'], transform: () => undefined, type: 'int' })
    ).resolves.toBeDefined();
    expect(() =>
      argument({ choices: ['1'], transform: () => undefined, type: 'int' })
    ).not.toThrow();
  });

  it('should keep a choice that a default, never coerced, can reach', async () => {
    const schema: Schema = {
      args: [{ choices: [1, 'none'], default: ['none'], multiple: true, name: '[m]', type: 'int' }],
      name: 'app',
      options: { '--n [v]': { choices: ['a', null], default: null } },
    };
    const { argv } = await parse({ argv: [], schema });
    expect(argv).toMatchObject({ m: ['none'], n: null });
  });

  it('should not count a string default, which is coerced', async () => {
    await expect(option({ choices: ['1'], default: '1', type: 'int' })).rejects.toThrow(
      'The choice "1"'
    );
  });

  it('should pass over an undefined entry', async () => {
    await expect(option({ choices: ['a', undefined] })).resolves.toBeDefined();
  });
});
