/**
 * A config setting's `choices` that its `type` can never produce were accepted,
 * and the setting then refused every value it was given (SIG-1511).
 */
import { createConfig, createConfigSync, object } from '../../src/config/index.js';
import type { ConfigSetting } from '../../src/config/types.js';
import { describe, expect, it } from 'vitest';

const CODE = 'SIGIL_CONTRADICTORY_DECLARATION';
const DAY = new Date('2024-06-15T00:00:00.000Z');

const create = (setting: ConfigSetting) =>
  createConfigSync({ layers: [{ name: 'mem', store: object() }], schema: { x: setting } });

/** A choice each type cannot produce, one it can, and what a layer may hold for it. */
const TYPES: [
  type: NonNullable<ConfigSetting['type']>,
  possible: unknown,
  impossible: unknown,
  held: unknown,
  shown: string,
][] = [
  ['bool', true, 'true', 'yes', '"true"'],
  ['date', DAY, '2024-06-15', DAY.getTime(), '"2024-06-15"'],
  ['int', 1, '1', '1', '"1"'],
  ['number', 1.5, '1.5', '1.5', '"1.5"'],
  ['string', '1', 1, '1', '1'],
  ['yesno', false, 'no', 'no', '"no"'],
];

describe('a config setting choice its type can never produce', () => {
  it.each(TYPES)('should be refused on a %s setting', (type, possible, impossible, held, shown) => {
    const message = `The choice ${shown} of setting "x" is not a value its type "${type}" can produce`;
    for (const multiple of [false, true]) {
      expect(() => create({ choices: [possible, impossible], multiple, type })).toThrow(message);

      // the choice the type does produce is one a value can reach
      const config = create({ choices: [possible], multiple, type });
      config.set('x', multiple ? [held] : held);
      expect(config.get('x')).toEqual(multiple ? [possible] : possible);
    }
  });

  it('should be refused by createConfig with the code options use', async () => {
    await expect(
      createConfig({ schema: { port: { choices: ['1', '2'], type: 'int' } } })
    ).rejects.toMatchObject({ code: CODE });
  });

  it('should judge a setting that names no type as a string', () => {
    expect(() => create({ choices: [1] })).toThrow(
      'The choice 1 of setting "x" is not a value its type "string" can produce'
    );
  });

  it('should leave auto and json alone', () => {
    for (const type of ['auto', 'json'] as const) {
      const config = create({ choices: [1, DAY], type });
      config.set('x', '1');
      expect(config.get('x')).toBe(1);
    }
  });

  it('should keep a choice a default that is not a string reaches', () => {
    expect(create({ choices: ['a', null], default: null }).get('x')).toBeUndefined();
    expect(
      create({ choices: ['1'], default: ['1'], multiple: true, type: 'int' }).get('x')
    ).toEqual(['1']);
  });

  it('should not be excused by a transform, which a setting does not have', () => {
    const setting = { choices: ['1'], transform: () => 1, type: 'int' } as ConfigSetting;
    expect(() => create(setting)).toThrow('The choice "1" of setting "x"');
  });
});
