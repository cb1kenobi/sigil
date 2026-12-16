import { command } from '../src/command.js';
import type { ArgInput } from '../src/infer.js';
import { options } from '../src/options.js';
import { parse } from '../src/parser/parse.js';
import type * as Types from '../src/types.js';
import type {
  Argument,
  Option,
  OptionDeclarations,
  ParseState,
  Schema,
  Transformer,
} from '../src/types.js';
import { describe, expect, it } from 'vitest';

/**
 * Fails to compile unless the two types are the same, as in `infer.test.ts`.
 * Checked by `pnpm type-check`, which covers the test tree: the `@ts-expect-error`
 * lines below are the assertions, and one that stops erroring fails the build as
 * surely as one that starts.
 */
type Exact<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : { expected: B; got: A };

function expectType<B>(): <A>(check: Exact<A, B>) => void {
  return () => {};
}

describe('the transform type', () => {
  // the docs write a transform as `(value, state) => any`, and the parser awaits
  // what it returns, so each of these has to compile with nothing cast. The type
  // was `<T>(value: T, state) => Promise<T | unknown>`, which refused a plain
  // synchronous function and every parameter annotated narrower than `T`
  it('should accept a synchronous transform on an option', async () => {
    const decl: Option = { type: 'string', transform: (v) => String(v).toUpperCase() };
    const result = await parse({
      argv: ['--name', 'ada'],
      schema: { options: { '--name <n>': decl } },
    });
    expect(result.argv.name).toBe('ADA');
  });

  it('should accept an asynchronous transform with an annotated parameter', async () => {
    const decl: Option = { type: 'string', transform: async (v: string) => v.trim() };
    const result = await parse({
      argv: ['--name', ' ada '],
      schema: { options: { '--name <n>': decl } },
    });
    expect(result.argv.name).toBe('ada');
  });

  it('should accept a transform that reads the parse state', async () => {
    const decl: Option = {
      type: 'string',
      transform: (v: string, state: ParseState) => `${v}:${state.contexts.length}`,
    };
    const result = await parse({
      argv: ['--name', 'ada'],
      schema: { options: { '--name <n>': decl } },
    });
    expect(result.argv.name).toBe('ada:1');
  });

  it('should accept a method shorthand, as the docs write it', async () => {
    const result = await parse({
      argv: ['--port', '8080'],
      schema: {
        options: {
          '--port <n>': {
            type: 'int',
            transform(port) {
              return Number(port) + 1;
            },
          },
        },
      },
    });
    expect(result.argv.port).toBe(8081);
  });

  it('should accept sync and async transforms on an argument', async () => {
    const sync: Argument = { name: '<a>', transform: (v) => `${v}!` };
    const later: Argument = { name: '[b]', transform: async (v: string) => v.toUpperCase() };
    const result = await parse({ argv: ['x', 'y'], schema: { args: [sync, later] } });
    expect(result.argv).toMatchObject({ a: 'x!', b: 'Y' });
  });

  it('should run an option once per use and an argument once for all of a variadic', async () => {
    const result = await parse({
      argv: ['--tag', 'a', '--tag', 'b', 'x', 'y'],
      schema: {
        options: {
          '--tag <t>': { multiple: true, transform: (v: string) => v.toUpperCase() },
        },
        args: [{ name: '<rest...>', transform: (values: string[]) => values.reverse() }],
      },
    });
    expect(result.argv.tag).toEqual(['A', 'B']);
    expect(result.argv.rest).toEqual(['y', 'x']);
  });

  it('should be assignable from each of the shapes a transform is written in', () => {
    const sync: Transformer = (v) => v;
    const later: Transformer = async (v) => v;
    const withState: Transformer = (v, state) => [v, state.argv];
    const narrow: Transformer = (v: string) => v.length;
    const noState: Transformer = () => 1;
    expect([sync, later, withState, narrow, noState]).toHaveLength(5);

    // what it returns is not constrained: the destination's type is the declared `type`
    expectType<unknown>()<ReturnType<Transformer>>(true);
  });

  it('should still refuse what is not a function of a value and a state', () => {
    // @ts-expect-error -- a transform is a function, not a value
    const notAFunction: Transformer = 'upper';
    // @ts-expect-error -- the second parameter is the parse state, not a number
    const wrongState: Transformer = (_v: unknown, state: number) => state;
    expect([notAFunction, wrongState]).toHaveLength(2);
  });

  // `DataTransformer` was exported and read by nothing
  it('should no longer export DataTransformer', () => {
    // @ts-expect-error -- removed: it had no reader
    type Gone = Types.DataTransformer;
    expect(true).toBe(true);
    void (null as unknown as Gone);
  });
});

describe('the data type of an option and an argument', () => {
  // `OptionDataType | string` collapsed to `string`, which absorbs the literals:
  // nothing completed. `| (string & {})` keeps them, which is what these pin.
  // A name that is not a data type still type-checks, deliberately -- see the
  // entry in `parser/AGENTS.md` -- and `initOption()` refuses it when it runs
  it('should keep the data type names in the union, so an editor completes them', () => {
    expectType<'int'>()<Extract<Exclude<Option['type'], undefined>, 'int'>>(true);
    expectType<'count'>()<Extract<Exclude<Option['type'], undefined>, 'count'>>(true);
    expectType<'yesno'>()<Extract<Exclude<Argument['type'], undefined>, 'yesno'>>(true);
    // @ts-expect-error -- `count` is the one name an option has and an argument has not
    expectType<'count'>()<Extract<Exclude<Argument['type'], undefined>, 'count'>>(true);
    expect(true).toBe(true);
  });

  it('should still take a data type held in a variable that widened to string', async () => {
    // what `export default { options: { '--port <n>': { type: 'int' } } }` is once
    // another module imports it: the literal is a `string` there
    const widened = { options: { '--port <n>': { type: 'int' } } };
    const result = await parse({ argv: ['--port', '8080'], schema: widened });
    expect(result.argv.port).toBe(8080);
  });

  it('should refuse at run time a name that is not a data type', async () => {
    const option: Option = { type: 'integr' };
    await expect(
      parse({ argv: [], schema: { options: { '--port <n>': option } } })
    ).rejects.toThrow('unsupported data type "integr"');
  });
});

describe('inference through a transform', () => {
  // inference reads the declared `type`, and a `transform` changes the value at
  // run time only: the destination's type does not follow what the function
  // returns, which is the honest answer since the parser coerces it afterwards
  it('should keep the declared type of the destination whatever a transform returns', () => {
    command({
      options: {
        '--port <n>': { type: 'int', transform: (v) => String(v) },
        '--name [n]': { type: 'string', transform: async (v) => v.trim() },
        '--tag [t]': { multiple: true, transform: (v) => v },
      },
      args: [{ name: '<count>', type: 'int', transform: (v) => `${v}` }],
      run: ({ argv }) => {
        expectType<number>()<typeof argv.port>(true);
        expectType<string | undefined>()<typeof argv.name>(true);
        expectType<number>()<typeof argv.count>(true);
      },
    });
    expect(true).toBe(true);
  });

  it('should infer through `options()` with a transform', () => {
    const declared = options({
      '--level <n>': { type: 'int', transform: (v) => Number(v) },
    });
    command({
      options: declared,
      run: ({ argv }) => {
        expectType<number>()<typeof argv.level>(true);
      },
    });
    expect(true).toBe(true);
  });
});

// SIG-1136. An unannotated `transform` parameter was TS7006 under `noImplicitAny`, which
// `strict` implies and the app `sigil new` scaffolds turns on, in two kinds
// of place: the parameter of a `command()` call (arrow and method form), and of a
// command under `commands`, whether wrapped in `command()` or a bare literal. This file is compiled `strict` like every package (SIG-1121), so a
// parameter with no contextual type fails `pnpm type-check` here rather than in an app,
// and that failure -- not an assertion at run time -- is what these pin.
describe('an unannotated transform under strict', () => {
  it('should type the parameter of an arrow in a command() call', () => {
    command({
      options: {
        '--port <n>': {
          type: 'int',
          transform: (v) => {
            expectType<string>()<typeof v>(true);
            return Number(v) * 2;
          },
        },
      },
      run: ({ argv }) => {
        expectType<number>()<typeof argv.port>(true);
      },
    });
    expect(true).toBe(true);
  });

  it('should type the parameter of a method shorthand in a command() call', () => {
    command({
      options: {
        '--port <n>': {
          type: 'int',
          transform(v, state) {
            expectType<string>()<typeof v>(true);
            expectType<ParseState>()<typeof state>(true);
            return Number(v) * 2;
          },
        },
      },
    });
    expect(true).toBe(true);
  });

  it('should type the parameter in a command declared under Schema.commands', async () => {
    const schema: Schema = {
      commands: {
        wrapped: command({
          options: { '--port <n>': { type: 'int', transform: (v) => Number(v) * 2 } },
        }),
        bare: {
          options: { '--port <n>': { type: 'int', transform: (v) => Number(v) * 3 } },
        },
        nested: {
          commands: {
            deep: {
              options: {
                '--port <n>': {
                  type: 'int',
                  transform(v) {
                    return Number(v) * 4;
                  },
                },
              },
            },
          },
        },
      },
    };
    expect((await parse({ argv: ['wrapped', '--port', '2'], schema })).argv.port).toBe(4);
    expect((await parse({ argv: ['bare', '--port', '2'], schema })).argv.port).toBe(6);
    expect((await parse({ argv: ['nested', 'deep', '--port', '2'], schema })).argv.port).toBe(8);
  });

  it('should still infer what a command declared, with the transform unannotated', () => {
    command({
      options: {
        '--level <n>': { type: 'int', transform: (v) => Number(v) },
        '--mode [m]': { choices: ['a', 'b'], transform: (v) => v },
      },
      args: ['<entry>'],
      run: ({ argv }) => {
        expectType<number>()<typeof argv.level>(true);
        expectType<'a' | 'b' | undefined>()<typeof argv.mode>(true);
        expectType<string>()<typeof argv.entry>(true);
      },
    });
    expect(true).toBe(true);
  });
});

describe('an unannotated transform in a command that is a bare literal', () => {
  it('should type the parameter of an argument and of a command in the array form', async () => {
    const schema: Schema = {
      commands: [
        {
          name: 'listed',
          options: { '--port <n>': { type: 'int', transform: (v) => Number(v) * 2 } },
        },
        { name: 'withArg', args: [{ name: '<n>', transform: (v) => `${v}!` }] },
      ],
    };
    expect((await parse({ argv: ['listed', '--port', '2'], schema })).argv.port).toBe(4);
    expect((await parse({ argv: ['withArg', '5'], schema })).argv.n).toBe('5!');
  });
});

// SIG-1151. An `args` entry holding an unannotated `transform` is context-sensitive, so
// `A` has no candidate when the arrow's parameter is typed, and TypeScript reads the
// default, `[]`, whose element 0 is `undefined`: the entry was refused ("not assignable
// to type 'undefined'") and `v` was TS7006 under `strict`. `Command.args` also takes the
// wide list beside `A` now, which is the contextual type the entry needs, while `A` is
// still inferred from the entry once its arrow has one -- so `argv` names the argument.
describe('an unannotated transform in the args of a command() call', () => {
  it('should type the parameter and infer the argument, free-standing', () => {
    command({
      args: [
        {
          name: '<count>',
          type: 'int',
          transform: (v) => {
            expectType<string>()<typeof v>(true);
            return `${v}`;
          },
        },
        {
          name: '[rest...]',
          transform(v, state) {
            expectType<string[]>()<typeof v>(true);
            expectType<ParseState>()<typeof state>(true);
            return v;
          },
        },
      ],
      options: { '--port <n>': { type: 'int', transform: (v) => Number(v) } },
      run: ({ argv }) => {
        expectType<number>()<typeof argv.count>(true);
        expectType<number>()<typeof argv.port>(true);
      },
    });
    expect(true).toBe(true);
  });

  it('should type the parameter and infer the argument under Schema.commands', async () => {
    const schema: Schema = {
      commands: {
        wrapped: command({
          args: [{ name: '<n>', type: 'int', transform: (v) => Number(v) * 2 }],
          run({ argv }) {
            expectType<number>()<typeof argv.n>(true);
          },
        }),
        bare: { args: [{ name: '<n>', transform: (v) => `${v}!` }] },
      },
    };
    expect((await parse({ argv: ['wrapped', '5'], schema })).argv.n).toBe(10);
    expect((await parse({ argv: ['bare', '5'], schema })).argv.n).toBe('5!');
  });

  it('should still refuse an argument that is not a string or an argument declaration', () => {
    command({
      // @ts-expect-error -- a number is neither
      args: [1],
    });
    expect(true).toBe(true);
  });
});

// SIG-1170. `command()`'s parameter types `args` as `A | wide` so TypeScript 5.0 reads the
// tuple. `any | wide` is `any`, so an explicit `any` for `A` gave the arrow no contextual
// type and `v` was TS7006 under `strict`. The parameter is a union of two declarations,
// and the second spells `args` as the wide list, which `any` does not absorb. `any` is
// the contextual type `Transformer` has had since SIG-1105; this pins that the parameter
// has one. The `command<{}>` case was already typed -- `[] | wide` does not collapse --
// and is pinned so it stays so.
describe('an unannotated transform when A is any or left at its default', () => {
  it('should type the parameter of an explicit any, in either form', () => {
    command<OptionDeclarations, any>({
      args: [
        {
          name: '<n>',
          transform: (v) => {
            expectType<string | string[]>()<typeof v>(true);
            return v;
          },
        },
        {
          name: '[rest...]',
          transform(v, state) {
            expectType<string | string[]>()<typeof v>(true);
            expectType<ParseState>()<typeof state>(true);
            return v;
          },
        },
      ],
    });
    expect(true).toBe(true);
  });

  it('should type the parameter when only the options parameter is specified, so A stays []', () => {
    command<{}>({
      args: [
        {
          name: '<n>',
          type: 'int',
          transform: (v) => {
            expectType<string | string[]>()<typeof v>(true);
            return Number(v);
          },
        },
      ],
      options: { '--port <n>': { type: 'int', transform: (v) => Number(v) } },
    });
    expect(true).toBe(true);
  });
});

// SIG-1154. A transform runs before type coercion, so what it is handed is the raw input, and
// the type says so wherever the declaration lets a type read it: a string for an option whose
// format carries a hint, the dots or `multiple` of an argument for a string or an array of
// them. The runtime half comes first, because a type that is wrong at run time is the one
// thing worse than `any`.
describe('what a transform is handed at run time', () => {
  type Seen = [name: string, value: unknown][];

  function recorder(seen: Seen): (name: string) => (value: unknown) => undefined {
    return (name) => (value) => {
      seen.push([name, value]);
      return undefined;
    };
  }

  it('should hand a valued option a string, whatever its data type and however it was spelled', async () => {
    const seen: Seen = [];
    const t = recorder(seen);
    await parse({
      argv: ['--port', '8080', '--when=2024-06-15', '-n', '3', '--on', 'yes'],
      schema: {
        options: {
          '--port <n>': { type: 'int', transform: t('port') },
          '--when [d]': { type: 'date', transform: t('when') },
          '-n, --count <n>': { type: 'number', transform: t('count') },
          '--on <b>': { type: 'bool', transform: t('on') },
        },
      },
    });
    expect(seen).toEqual([
      ['port', '8080'],
      ['when', '2024-06-15'],
      ['count', '3'],
      ['on', 'yes'],
    ]);
  });

  it('should hand a repeated option one string per use, not an array', async () => {
    const seen: Seen = [];
    await parse({
      argv: ['--tag', 'a', '--tag=b'],
      schema: { options: { '--tag <t>': { multiple: true, transform: recorder(seen)('tag') } } },
    });
    expect(seen).toEqual([
      ['tag', 'a'],
      ['tag', 'b'],
    ]);
  });

  it('should hand a flag a boolean, and a counter a boolean or a number', async () => {
    const seen: Seen = [];
    const t = recorder(seen);
    await parse({
      argv: ['--verbose', '--no-color', '--force=false', '-q', '-q', '-n=5'],
      schema: {
        options: {
          '--verbose': { transform: t('verbose') },
          '--color': { transform: t('color') },
          '--no-color': { transform: t('no-color') },
          '--force': { transform: t('force') },
          '-q, --quiet': { type: 'count', transform: t('quiet') },
          '-n, --level': { type: 'count', transform: t('level') },
        },
      },
    });
    expect(seen).toEqual([
      ['verbose', true],
      ['no-color', false],
      ['force', false],
      ['quiet', true],
      ['quiet', true],
      ['level', 5],
    ]);
  });

  it('should not run a transform on an environment value or a default', async () => {
    const seen: Seen = [];
    const t = recorder(seen);
    const schema: Schema = {
      options: {
        '--home [d]': { env: 'SIG1154_HOME', default: 'fallback', transform: t('home') },
        '--name [n]': { default: 'ada', transform: t('name') },
      },
    };
    const result = await parse({ argv: [], env: { SIG1154_HOME: '/somewhere' }, schema });
    expect(result.argv).toMatchObject({ home: '/somewhere', name: 'ada' });
    expect(seen).toEqual([]);
  });

  it('should hand an argument a string, and a variadic one the whole array of strings', async () => {
    const seen: Seen = [];
    const t = recorder(seen);
    await parse({
      argv: ['7', 'a', 'b', 'c'],
      schema: {
        args: [
          { name: '<count>', type: 'int', choices: [7], transform: t('count') },
          { name: '[rest...]', transform: t('rest') },
        ],
      },
    });
    expect(seen).toEqual([
      ['count', '7'],
      ['rest', ['a', 'b', 'c']],
    ]);

    seen.length = 0;
    await parse({
      argv: ['a', 'b'],
      schema: { args: [{ name: 'files', multiple: true, transform: t('files') }] },
    });
    expect(seen).toEqual([['files', ['a', 'b']]]);
  });
});

describe('the value a transform is typed with', () => {
  // the key is what decides it: a hint in the key is an option that takes a value, and a
  // value is a string at that point whatever `type` or `choices` go on to make of it
  it('should be a string for a key that carries a hint, in every place options are declared', () => {
    command({
      options: {
        '--port <n>': {
          type: 'int',
          transform: (v) => {
            expectType<string>()<typeof v>(true);
            return Number(v);
          },
        },
        '--name [n]': {
          transform(v, state) {
            expectType<string>()<typeof v>(true);
            expectType<ParseState>()<typeof state>(true);
            return v;
          },
        },
        '-t, --tag <t>': {
          multiple: true,
          choices: ['a', 'b'],
          transform: (v) => {
            expectType<string>()<typeof v>(true);
            return v;
          },
        },
      },
    });

    options({
      '--port <n>': {
        type: 'int',
        transform: (v) => {
          expectType<string>()<typeof v>(true);
          return Number(v);
        },
      },
    });

    const schema: Schema = {
      options: {
        '--port <n>': {
          transform: (v) => {
            expectType<string>()<typeof v>(true);
            return v;
          },
        },
      },
      commands: {
        nested: {
          options: {
            '--out [dir]': {
              transform: (v) => {
                expectType<string>()<typeof v>(true);
                return v;
              },
            },
          },
        },
      },
    };
    expect(schema.options).toBeDefined();
  });

  it('should refuse a parameter annotated as something an option that takes a value is never handed', () => {
    command({
      options: {
        // @ts-expect-error -- the value argv wrote is a string, and `int` is applied after
        '--port <n>': { type: 'int', transform: (v: number) => v },
      },
    });
    const schema: Schema = {
      options: {
        // @ts-expect-error -- not a boolean either
        '--on <b>': { type: 'bool', transform: (v: boolean) => v },
        // @ts-expect-error -- and `multiple` is one string per use, not an array
        '--tag <t>': { multiple: true, transform: (v: string[]) => v },
      },
    };
    expect(schema.options).toBeDefined();
  });

  it('should still take every annotation that is true, or says nothing', () => {
    const schema: Schema = {
      options: {
        '--a <v>': { transform: (v: string) => v },
        '--b <v>': { transform: (v: any) => v },
        '--c <v>': { transform: (v: unknown) => v },
        '--d <v>': { transform: (v: string | number) => v },
        '--e <v>': { transform: async (v: string, state: ParseState) => `${v}${state.argv}` },
        '--f <v>': { transform: () => 1 },
      },
    };
    expect(Object.keys(schema.options ?? {})).toHaveLength(6);
  });

  it('should take a declaration written as an `Option`, wide or narrowed to a string', () => {
    const wide: Option = { type: 'string', transform: (v) => v };
    const narrow: Option<string> = { transform: (v) => v.trim() };
    const held: Record<string, Option> = { '--a <v>': wide, '--flag': wide };
    const schema: Schema = { options: { ...held, '--b <v>': narrow } };
    expectType<string>()<Parameters<NonNullable<Option<string>['transform']>>[0]>(true);
    expectType<any>()<Parameters<NonNullable<Option['transform']>>[0]>(true);
    expect(Object.keys(schema.options ?? {})).toHaveLength(3);
  });

  // a format with no hint is a flag, or a counter with `type: 'count'`: `initOption()` refuses
  // `choices`, `hint` and `complete` on one, so the declaration cannot make it valued (SIG-1154)
  it('should be a boolean for a flag, and for a key with no hint and no data type', () => {
    command({
      options: {
        '--verbose': {
          transform: (v) => {
            expectType<boolean>()<typeof v>(true);
            return v;
          },
        },
        '-q, --quiet': {
          type: 'bool',
          transform(v) {
            expectType<boolean>()<typeof v>(true);
            return v;
          },
        },
        '--color': {
          type: 'yesno',
          transform: (v) => expectType<boolean>()<typeof v>(true),
        },
      },
    });
    const schema: Schema = {
      options: {
        '--force': {
          transform: (v) => {
            expectType<boolean>()<typeof v>(true);
            return v;
          },
        },
      },
    };
    expect(schema.options).toBeDefined();
  });

  // an annotation on a key with no hint is accepted whatever it says, which is by design: the
  // declaration is assignable through `WideOption`, and a wide `Record<string, Option>` is why
  it('should take any annotation on a key with no hint, which only a hinted key refuses', () => {
    command({
      options: {
        '--a': { transform: (v: number) => v },
        '--b': { transform: (v: string) => v },
      },
    });
    expect(true).toBe(true);
  });

  // a literal `type: 'count'` is the one thing that says a key with no hint is a counter, and
  // TypeScript keeps the flag's signature whenever `type` is absent, so a counter's signature
  // would be a second one there and neither would type the arrow. It is annotated instead, and
  // an annotation is accepted as the counter's own
  it('should take an annotated counter transform, which is handed true or a number', () => {
    command({
      options: {
        '-c, --count': {
          type: 'count',
          transform: (v: true | number) => (v === true ? 1 : v),
        },
      },
    });
    command({
      options: {
        // @ts-expect-error -- an unannotated arrow is not typed, which is the cost of the flag's
        '-n, --num': { type: 'count', transform: (v) => v },
      },
    });
    expect(true).toBe(true);
  });

  it('should be a string for an argument, and an array of strings for a variadic one', () => {
    command({
      args: [
        {
          name: '<count>',
          type: 'int',
          transform: (v) => {
            expectType<string>()<typeof v>(true);
            return Number(v);
          },
        },
        '[middle]',
        {
          name: '[rest...]',
          transform(v, state) {
            expectType<string[]>()<typeof v>(true);
            expectType<ParseState>()<typeof state>(true);
            return v;
          },
        },
      ],
      run: ({ argv }) => {
        expectType<number>()<typeof argv.count>(true);
        expectType<string[] | undefined>()<typeof argv.rest>(true);
      },
    });
    expect(true).toBe(true);
  });

  it('should read `multiple` on an argument as the dots in its name', () => {
    command({
      args: [
        {
          name: 'files',
          multiple: true,
          transform: (v) => {
            expectType<string[]>()<typeof v>(true);
            return v;
          },
        },
      ],
    });
    command({
      args: [
        '<a>',
        {
          name: 'b',
          multiple: false,
          transform: (v) => {
            expectType<string>()<typeof v>(true);
            return v;
          },
        },
      ],
    });
    // the dots win over `multiple: false`, as they do in `initArg()`
    command({
      args: [
        {
          name: 'c...',
          multiple: false,
          transform: (v) => {
            expectType<string[]>()<typeof v>(true);
            return v;
          },
        },
      ],
    });
    expect(true).toBe(true);
  });

  it('should type an argument of a command() under Schema.commands, and not of a bare literal', () => {
    const schema: Schema = {
      commands: {
        wrapped: command({
          args: [
            {
              name: '<n>',
              transform: (v) => {
                expectType<string>()<typeof v>(true);
                return v;
              },
            },
          ],
        }),
        // nothing at a bare literal reads its arguments, so the transform is handed what it is
        // handed for an argument that might be either
        bare: {
          args: [
            {
              name: '<n>',
              transform: (v) => {
                expectType<string | string[]>()<typeof v>(true);
                return v;
              },
            },
          ],
        },
      },
    };
    expect(schema.commands).toBeDefined();
  });

  it('should type an argument as either when explicit type arguments stop the names being read', () => {
    command<{}, ['<n>']>({
      args: ['<n>'],
    });
    command<{}>({
      args: [
        {
          name: '<n>',
          transform: (v) => {
            expectType<string | string[]>()<typeof v>(true);
            return v;
          },
        },
      ],
    });
    expect(true).toBe(true);
  });
});

describe('what an argument is handed when a name cannot be read', () => {
  it('should be a string or an array of strings, which is what it is until a name says which', () => {
    // a name that widened to `string` has no dots to read, so it is either
    expectType<string | string[]>()<ArgInput<string>>(true);
    expectType<string | string[]>()<ArgInput<string, boolean>>(true);
    // a name that is a literal is read, and so is `multiple`
    expectType<string>()<ArgInput<'<n>'>>(true);
    expectType<string[]>()<ArgInput<'[rest...]'>>(true);
    expectType<string[]>()<ArgInput<'<n>', true>>(true);
    expectType<string>()<ArgInput<'<n>', false>>(true);
    expect(true).toBe(true);
  });

  it('should take a parameter annotated as either, and refuse one that is neither', () => {
    const schema: Schema = {
      commands: {
        a: {
          args: [{ name: '<n>', transform: (v: string) => v }],
        },
        b: {
          args: [{ name: '<n>', transform: (v: string[]) => v }],
        },
      },
    };
    const refused: Schema = {
      // @ts-expect-error -- neither a string nor an array of strings
      commands: { c: { args: [{ name: '<n>', transform: (v: number) => v }] } },
    };
    expect(schema.commands).toBeDefined();
    expect(refused.commands).toBeDefined();
  });
});

describe('a map whose keys are not literals', () => {
  // checked against both hint patterns, whatever its keys turn out to be (SIG-1154)
  it('should refuse a transform annotated as something other than a string, and take `any`', () => {
    const wide: Record<string, Option> = {};
    const ok: OptionDeclarations = wide;
    const flags: Record<string, Option<boolean>> = {};
    // @ts-expect-error -- a record of flags is checked against the patterns for a value too
    const refused: OptionDeclarations = flags;
    // a literal key with no hint is a flag, and the same annotation compiles there
    const literal: OptionDeclarations = { '--force': { transform: (v: boolean) => !v } };
    expect([ok, refused, literal]).toHaveLength(3);
  });

  it('should read a multiple that is only a boolean as a string or an array of them', () => {
    const maybe = Math.random() > 2;
    command({
      args: [
        {
          name: 'c',
          multiple: maybe,
          transform: (v) => {
            expectType<string | string[]>()<typeof v>(true);
            return v;
          },
        },
      ],
    });
    expect(true).toBe(true);
  });
});
