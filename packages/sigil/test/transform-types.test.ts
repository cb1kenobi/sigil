import { command } from '../src/command.js';
import { options } from '../src/options.js';
import { parse } from '../src/parser/parse.js';
import type * as Types from '../src/types.js';
import type { Argument, Option, ParseState, Transformer } from '../src/types.js';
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
        // annotated because an unannotated `v` here is TS7006 under strict (SIG-1121), which is a gap in
        // what `command()` infers rather than something this test is about
        '--port <n>': { type: 'int', transform: (v: unknown) => String(v) },
        '--name [n]': { type: 'string', transform: async (v: string) => v.trim() },
        '--tag [t]': { multiple: true, transform: (v: string) => v },
      },
      // an argument's parameter is annotated: an unannotated one in an `args` entry
      // makes the whole entry context-sensitive and TypeScript falls back to the
      // default for the tuple, so no argument is inferred -- measured against the
      // old type as well, so it is not this change
      args: [{ name: '<count>', type: 'int', transform: (v: string) => `${v}` }],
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
