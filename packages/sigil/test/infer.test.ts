import type { CommandDeclaration } from '../src/command-declaration.js';
import { command, type ArgumentUntyped, type ArgumentsOf } from '../src/command.js';
import { options } from '../src/options.js';
import type { CommandRegistry } from '../src/parser/command/command-registry.js';
import { initCommand } from '../src/parser/command/init-command.js';
import { parse } from '../src/parser/parse.js';
import type { AnyCommand, Argument, Command, OptionDeclarations, Schema } from '../src/types.js';
import { describe, expect, it } from 'vitest';

/**
 * Fails to compile unless the two types are the same. Invariant in both
 * directions, so a wider or a narrower type is a failure rather than a pass --
 * which is what makes these assertions worth anything, since `unknown` and `any`
 * would otherwise satisfy everything.
 *
 * Checked by `pnpm type-check`, which covers the test tree. The runtime
 * expectations alongside them are what makes the file show up as tests.
 */
type Exact<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : { expected: B; got: A };

function expectType<B>(): <A>(check: Exact<A, B>) => void {
  return () => {};
}

const global = options({
  '-v, --verbose': 'Say more',
  '--port [n]': { default: 8080, type: 'int' },
});

describe('options', () => {
  it('should infer a flag as a boolean that is always there', () => {
    command({
      options: { '-v, --verbose': null, '--no-color': 'Turn color off' },
      run: ({ argv }) => {
        expectType<boolean>()<typeof argv.verbose>(true);
        // a negated flag shares its twin's destination, so the key is `color`
        expectType<boolean>()<typeof argv.color>(true);
      },
    });
    expect(true).toBe(true);
  });

  it('should infer the data type of a valued option', () => {
    command({
      options: {
        '--out [file]': null,
        '--port [n]': { type: 'int' },
        '--when [d]': { type: 'date' },
        '--flagish [b]': { type: 'bool' },
        '--blob [j]': { type: 'json' },
      },
      run: ({ argv }) => {
        expectType<string | undefined>()<typeof argv.out>(true);
        expectType<number | undefined>()<typeof argv.port>(true);
        expectType<Date | undefined>()<typeof argv.when>(true);
        expectType<boolean | undefined>()<typeof argv.flagish>(true);
        expectType<unknown>()<typeof argv.blob>(true);
      },
    });
    expect(true).toBe(true);
  });

  it('should infer choices as a literal union', () => {
    command({
      options: { '--log-level <l>': { choices: ['trace', 'info', 'warn'] } },
      run: ({ argv }) => {
        // and camelCase, and `<l>` making it required so the key is always there
        expectType<'trace' | 'info' | 'warn'>()<typeof argv.logLevel>(true);
      },
    });
    expect(true).toBe(true);
  });

  // `<value>` makes the option itself required, which is why the key is not
  // optional; `[value]` leaves it absent until something sets it
  it('should infer optionality from the hint and the default', () => {
    command({
      options: {
        '--required <v>': null,
        '--optional [v]': null,
        '--defaulted [v]': { default: 'x' },
      },
      run: ({ argv }) => {
        expectType<string>()<typeof argv.required>(true);
        expectType<string | undefined>()<typeof argv.optional>(true);
        expectType<string>()<typeof argv.defaulted>(true);
      },
    });
    expect(true).toBe(true);
  });

  it('should infer multiple as an array', () => {
    command({
      options: {
        '--tag [t]': { multiple: true },
        '--num [n]': { multiple: true, type: 'int' },
        '--mode [m]': { choices: ['a', 'b'], multiple: true },
      },
      run: ({ argv }) => {
        expectType<string[] | undefined>()<typeof argv.tag>(true);
        expectType<number[] | undefined>()<typeof argv.num>(true);
        expectType<('a' | 'b')[] | undefined>()<typeof argv.mode>(true);
      },
    });
    expect(true).toBe(true);
  });

  it('should infer a count flag as a number', () => {
    command({
      options: { '-v': { type: 'count' } },
      run: ({ argv }) => expectType<number>()<typeof argv.v>(true),
    });
    expect(true).toBe(true);
  });

  it('should read a bare word as the name it declares', () => {
    command({
      options: { verbose: 'Say more' },
      run: ({ argv }) => expectType<boolean>()<typeof argv.verbose>(true),
    });
    expect(true).toBe(true);
  });
});

describe('arguments', () => {
  it('should infer names, optionality, and variadics', () => {
    command({
      args: ['<platform>', '[outfile]', '[extras]...'],
      run: ({ argv }) => {
        expectType<string>()<typeof argv.platform>(true);
        expectType<string | undefined>()<typeof argv.outfile>(true);
        expectType<string[] | undefined>()<typeof argv.extras>(true);
      },
    });
    expect(true).toBe(true);
  });

  it('should read every spelling of variadic', () => {
    command({
      args: ['<files...>'],
      run: ({ argv }) => expectType<string[]>()<typeof argv.files>(true),
    });
    command({
      args: ['[files...]'],
      run: ({ argv }) => expectType<string[] | undefined>()<typeof argv.files>(true),
    });
    expect(true).toBe(true);
  });

  it('should infer an object declaration and camelCase its name', () => {
    command({
      args: [{ name: '<entry-file>' }, { choices: ['dev', 'prod'], name: '[mode]' }],
      run: ({ argv }) => {
        expectType<string>()<typeof argv.entryFile>(true);
        expectType<'dev' | 'prod' | undefined>()<typeof argv.mode>(true);
      },
    });
    expect(true).toBe(true);
  });
});

describe('options declared above the command', () => {
  // they resolve -- options resolve across the whole context chain -- and they are
  // not inferred, because a command is typed at its own `command()` call and
  // nothing there knows where in the tree it will be mounted
  it('should be unknown rather than an error', () => {
    command({
      options: { '-w, --watch': null },
      run: ({ argv }) => {
        expectType<boolean>()<typeof argv.watch>(true);
        expectType<unknown>()<typeof argv.verbose>(true);
      },
    });
    expect(true).toBe(true);
  });

  // the way to have them typed, at the cost of declaring them here too
  it('should be typed when the group is spread into the command own options', () => {
    command({
      options: { ...global, '-w, --watch': null },
      run: ({ argv }) => {
        expectType<boolean>()<typeof argv.watch>(true);
        expectType<boolean>()<typeof argv.verbose>(true);
        expectType<number>()<typeof argv.port>(true);
      },
    });
    expect(true).toBe(true);
  });
});

// `unknown` and `any` satisfy any assertion, so the negative cases are what say
// this is real inference rather than a type hole
describe('it is real inference', () => {
  it('should know the type of what was declared, and no more', () => {
    command({
      options: { '--watch': null, '--port [n]': { type: 'int' } },
      run: ({ argv }) => {
        // @ts-expect-error -- a flag is a boolean, not a string
        expectType<string>()<typeof argv.watch>(true);
        // @ts-expect-error -- `type: 'int'` is a number, not a string
        expectType<string | undefined>()<typeof argv.port>(true);
        // a key nothing declared is `unknown`: the command may well be mounted
        // under something that declares it
        expectType<unknown>()<typeof argv.nope>(true);
      },
    });
    expect(true).toBe(true);
  });
});

// a command written as a bare object, or loaded from a module, has nothing to read
describe('what is left wide', () => {
  it('should leave a bare declaration with the argv it always had', () => {
    const schema: Schema = {
      name: 'mycli',
      commands: {
        build: {
          options: { '--watch': null },
          run: ({ argv }) => {
            // nothing narrowed, so every key is `unknown` -- including the one
            // this declaration wrote, which is what says the wrapper is what
            // does the narrowing
            expectType<unknown>()<typeof argv.watch>(true);
            // still readable, which is what every existing schema relies on
            return argv.anythingAtAll;
          },
        },
      },
    };
    expect(schema).toBeTruthy();
  });
});

// every one of these is a rule where the type system and the runtime could drift,
// so each asserts the type and then parses argv to confirm the two agree
describe('rules that are easy to get wrong', () => {
  /** What the parser actually produces for one command's declaration. */
  async function argvOf(decl: Record<string, unknown>, argv: string[]) {
    const state = await parse({
      argv: ['build', ...argv],
      schema: { help: false, name: 'mycli', commands: { build: decl } },
    });
    return state.argv;
  }

  // `initOption()` gives an option with choices an implied hint, so it is valued
  // rather than a flag -- which is the rule most easily missed, because
  // `'--mode': { choices: [...] }` looks like a flag
  it('should read choices through a valued option, whose format says it takes one', async () => {
    command({
      options: { '--mode [m]': { choices: ['a', 'b'] } },
      run: ({ argv }) => expectType<'a' | 'b' | undefined>()<typeof argv.mode>(true),
    });
    expect(await argvOf({ options: { '--mode [m]': { choices: ['a', 'b'] } } }, [])).toEqual({});
    expect(
      await argvOf({ options: { '--mode [m]': { choices: ['a', 'b'] } } }, ['--mode', 'a'])
    ).toEqual({ mode: 'a' });
  });

  // a source suggests a value, so it belongs on an option whose format says it has one (SIG-753,
  // SIG-1154)
  it('should read a complete source through a valued option', async () => {
    const complete = (): string[] => ['a', 'b'];
    command({
      options: { '--name [n]': { complete } },
      run: ({ argv }) => expectType<string | undefined>()<typeof argv.name>(true),
    });
    expect(await argvOf({ options: { '--name [n]': { complete } } }, [])).toEqual({});
    expect(await argvOf({ options: { '--name [n]': { complete } } }, ['--name', 'zzz'])).toEqual({
      name: 'zzz',
    });
  });

  // an option that can hold no value, which is what the parser makes of it too:
  // every value is checked against the list and the list has nothing in it
  it('should read an empty choices list as never', async () => {
    command({
      options: { '--mode [m]': { choices: [] } },
      run: ({ argv }) => expectType<never | undefined>()<typeof argv.mode>(true),
    });
    await expect(
      argvOf({ options: { '--mode [m]': { choices: [] } } }, ['--mode', 'x'])
    ).rejects.toThrow('Invalid value "x" for option --mode');
  });

  it('should read required written out, either way', async () => {
    command({
      options: { '--out [file]': { required: true }, '--in <file>': { required: false } },
      run: ({ argv }) => {
        expectType<string>()<typeof argv.out>(true);
        expectType<string | undefined>()<typeof argv.in>(true);
      },
    });
    // required, so a parse without it throws rather than returning without it
    await expect(argvOf({ options: { '--out [file]': { required: true } } }, [])).rejects.toThrow(
      /Missing required options/
    );
    expect(await argvOf({ options: { '--in <file>': { required: false } } }, [])).toEqual({});
  });

  // only a flag is negated, and only when `negate` was not turned off
  it('should read negate: false and a valued no- option as their own destination', async () => {
    command({
      options: { '--no-color': { negate: false }, '--no-cheese [type]': null },
      run: ({ argv }) => {
        expectType<boolean>()<typeof argv.noColor>(true);
        expectType<string | undefined>()<typeof argv.noCheese>(true);
      },
    });
    expect(await argvOf({ options: { '--no-color': { negate: false } } }, [])).toEqual({
      noColor: false,
    });
    expect(await argvOf({ options: { '--no-cheese [type]': null } }, ['--no-cheese', 'x'])).toEqual(
      {
        noCheese: 'x',
      }
    );
  });

  // the first part that is a long name or a bare word names the option, so
  // position decides it
  it('should name an option the way the format order does', async () => {
    command({
      options: { 'verbose, --all': null, '--a, --b': null, '-x': null },
      run: ({ argv }) => {
        expectType<boolean>()<typeof argv.verbose>(true);
        expectType<boolean>()<typeof argv.a>(true);
        expectType<boolean>()<typeof argv.x>(true);
      },
    });
    expect(await argvOf({ options: { 'verbose, --all': null } }, [])).toEqual({ verbose: false });
    expect(await argvOf({ options: { '--a, --b': null } }, [])).toEqual({ a: false });
    expect(await argvOf({ options: { '-x': null } }, [])).toEqual({ x: false });
    // and `--all` still answers to the name it was aliased under
    expect(await argvOf({ options: { 'verbose, --all': null } }, ['--all'])).toEqual({
      verbose: true,
    });
  });

  // they share a destination by design, and the pair is undefined until something
  // sets it: the negated flag's implied default gives way to its valued twin
  it('should read a dual option as one destination holding either value', async () => {
    command({
      options: { '--cheese [type]': null, '--no-cheese': null },
      run: ({ argv }) => expectType<string | boolean | undefined>()<typeof argv.cheese>(true),
    });
    const decl = { options: { '--cheese [type]': null, '--no-cheese': null } };
    expect(await argvOf(decl, [])).toEqual({});
    expect(await argvOf(decl, ['--cheese', 'brie'])).toEqual({ cheese: 'brie' });
    expect(await argvOf(decl, ['--no-cheese'])).toEqual({ cheese: false });
  });

  // two flags on one destination: the positive one's default still applies
  it('should read a pair of flags as always set', async () => {
    command({
      options: { '--color': null, '--no-color': null },
      run: ({ argv }) => expectType<boolean>()<typeof argv.color>(true),
    });
    expect(await argvOf({ options: { '--color': null, '--no-color': null } }, [])).toEqual({
      color: false,
    });
  });

  // there is no way to skip it, so the parser promotes it
  it('should promote an optional argument before a required one', async () => {
    command({
      args: ['[a]', '<b>'],
      run: ({ argv }) => {
        expectType<string>()<typeof argv.a>(true);
        expectType<string>()<typeof argv.b>(true);
      },
    });
    await expect(argvOf({ args: ['[a]', '<b>'] }, [])).rejects.toThrow(
      'Missing required arguments: <a> <b>'
    );
    expect(await argvOf({ args: ['[a]', '<b>'] }, ['one', 'two'])).toEqual({ a: 'one', b: 'two' });
  });

  it('should read multiple and required written out on an argument', async () => {
    command({
      args: [{ multiple: true, name: '[rest]' }],
      run: ({ argv }) => expectType<string[] | undefined>()<typeof argv.rest>(true),
    });
    command({
      args: [{ name: '[x]', required: true }],
      run: ({ argv }) => expectType<string>()<typeof argv.x>(true),
    });
    expect(await argvOf({ args: [{ multiple: true, name: '[rest]' }] }, ['a', 'b'])).toEqual({
      rest: ['a', 'b'],
    });
    await expect(argvOf({ args: [{ name: '[x]', required: true }] }, [])).rejects.toThrow(
      /Missing required arguments/
    );
  });

  // `initOption()` reads all three, and a declared one wins over the key
  it('should read a declared format, name, and hint', async () => {
    command({
      options: {
        '--port [p]': { hint: 'n' },
        '--verbose': { name: 'loud' },
        ignored: { format: '--actual [n]', type: 'int' },
      },
      run: ({ argv }) => {
        expectType<string | undefined>()<typeof argv.port>(true);
        expectType<boolean>()<typeof argv.loud>(true);
        expectType<number | undefined>()<typeof argv.actual>(true);
      },
    });
    expect(await argvOf({ options: { '--port [p]': { hint: 'n' } } }, ['--port', '80'])).toEqual({
      port: '80',
    });
    expect(await argvOf({ options: { '--verbose': { name: 'loud' } } }, [])).toEqual({
      loud: false,
    });
    expect(
      await argvOf({ options: { ignored: { format: '--actual [n]', type: 'int' } } }, [
        '--actual',
        '7',
      ])
    ).toEqual({ actual: 7 });
  });

  // `camelCase()` splits on `-`, `_`, and a space, in runs
  it('should camelCase every separator the parser does', async () => {
    command({
      options: { '--dry_run': null, '--a--b': null },
      args: ['<out_file>'],
      run: ({ argv }) => {
        expectType<boolean>()<typeof argv.dryRun>(true);
        expectType<boolean>()<typeof argv.aB>(true);
        expectType<string>()<typeof argv.outFile>(true);
      },
    });
    expect(await argvOf({ options: { '--dry_run': null } }, [])).toEqual({ dryRun: false });
    expect(await argvOf({ args: ['<out_file>'] }, ['x'])).toEqual({ outFile: 'x' });
  });

  // a default fills the destination whatever else was said, and `undefined` is
  // not a default at all
  it('should read a default as filling the key, and undefined as none', async () => {
    command({
      options: {
        '--out <file>': { default: 'x', required: false },
        '--mode [m]': { default: undefined },
      },
      run: ({ argv }) => {
        expectType<string>()<typeof argv.out>(true);
        expectType<string | undefined>()<typeof argv.mode>(true);
      },
    });
    expect(
      await argvOf({ options: { '--out <file>': { default: 'x', required: false } } }, [])
    ).toEqual({ out: 'x' });
    expect(await argvOf({ options: { '--mode [m]': { default: undefined } } }, [])).toEqual({});
  });

  it('should read an argument default as filling its key', async () => {
    command({
      args: [{ default: 'dist.js', name: '[out]' }],
      run: ({ argv }) => expectType<string>()<typeof argv.out>(true),
    });
    expect(await argvOf({ args: [{ default: 'dist.js', name: '[out]' }] }, [])).toEqual({
      out: 'dist.js',
    });
  });

  // two sources can land on one destination, and intersecting them would make a
  // key nothing can be assigned to
  it('should merge a destination an option and an argument share', async () => {
    command({
      options: { '--foo': null },
      args: ['[foo]'],
      run: ({ argv }) => expectType<boolean | string>()<typeof argv.foo>(true),
    });
    expect(await argvOf({ args: ['[foo]'], options: { '--foo': null } }, [])).toEqual({
      foo: false,
    });
    expect(await argvOf({ args: ['[foo]'], options: { '--foo': null } }, ['bar'])).toEqual({
      foo: 'bar',
    });
  });

  // `processArgs()` takes the counting path before it looks at `multiple`
  it('should read a counter as a number however it was declared', async () => {
    command({
      options: { '-v': { multiple: true, type: 'count' } },
      run: ({ argv }) => expectType<number>()<typeof argv.v>(true),
    });
    expect(await argvOf({ options: { '-v': { type: 'count' } } }, ['-v', '-v'])).toEqual({ v: 2 });
  });

  it('should read an argument data type', async () => {
    command({
      args: [
        { name: '[n]', type: 'int' },
        { name: '[ns...]', type: 'int' },
      ],
      run: ({ argv }) => {
        expectType<number | undefined>()<typeof argv.n>(true);
        expectType<number[] | undefined>()<typeof argv.ns>(true);
      },
    });
    expect(await argvOf({ args: [{ name: '[n]', type: 'int' }] }, ['7'])).toEqual({ n: 7 });
  });
});

describe('the values match the types', () => {
  // the inference is a second implementation of `initOption()`, so the thing
  // worth testing is that the two agree
  it('should produce the argv the types describe', async () => {
    const state = await parse({
      argv: ['build', '--log-level', 'warn', '--tag', 'a', '--tag', 'b', 'src/index.ts'],
      schema: {
        help: false,
        name: 'mycli',
        options: global,
        commands: {
          build: command({
            args: ['<entry>', '[extras]...'],
            options: {
              '--log-level <l>': { choices: ['trace', 'info', 'warn'] },
              '--tag [t]': { multiple: true },
              '--no-color': null,
            },
          }),
        },
      },
    });

    expect(state.argv).toEqual({
      color: true,
      entry: 'src/index.ts',
      logLevel: 'warn',
      port: 8080,
      tag: ['a', 'b'],
      verbose: false,
    });
  });
});

// SIG-1151. A `command()` written as a value of `Schema.commands` is called with the
// schema's `AnyCommand` as its contextual return type, and TypeScript reads a return
// type's context as an inference site: `A` -- which nothing in a command with no
// `args` constrains -- took `any` from it, and one `any` part makes the whole `argv`
// wide. So `argv.port` was `unknown` there and `number` in a free-standing call, and
// adding `args: []` fixed it by giving `A` a candidate of its own. Each of these is
// the shape that failed, with the answers the free-standing form gives; `pnpm
// type-check` is what fails when one is wrong, and `unknown` satisfies nothing here.
describe('a command declared under Schema.commands', () => {
  it('should infer its options with no `args` declared', () => {
    const schema: Schema = {
      commands: {
        a: command({
          options: {
            '--port <n>': { type: 'int' },
            '--mode [m]': { choices: ['dev', 'prod'] },
            '--tag [t]': { multiple: true },
            '--no-color': null,
            '-v': { type: 'count' },
            '--out [file]': null,
          },
          run({ argv }) {
            expectType<number>()<typeof argv.port>(true);
            expectType<'dev' | 'prod' | undefined>()<typeof argv.mode>(true);
            expectType<string[] | undefined>()<typeof argv.tag>(true);
            expectType<boolean>()<typeof argv.color>(true);
            expectType<number>()<typeof argv.v>(true);
            expectType<string | undefined>()<typeof argv.out>(true);
            // what it did not declare stays what it is in a free-standing call
            expectType<unknown>()<typeof argv.verbose>(true);
          },
        }),
      },
    };
    expect(Object.keys(schema.commands as object)).toEqual(['a']);
  });

  it('should infer a spread group and an `as const` declaration', () => {
    const declared = { '--level <n>': { type: 'int' } } as const;
    const schema: Schema = {
      commands: {
        spread: command({
          options: { ...global, '-w, --watch': null },
          run({ argv }) {
            expectType<boolean>()<typeof argv.watch>(true);
            expectType<boolean>()<typeof argv.verbose>(true);
            expectType<number>()<typeof argv.port>(true);
          },
        }),
        constant: command({
          options: declared,
          run({ argv }) {
            expectType<number>()<typeof argv.level>(true);
          },
        }),
      },
    };
    expect(Object.keys(schema.commands as object)).toEqual(['spread', 'constant']);
  });

  it('should infer arguments, with and without options beside them', () => {
    const schema: Schema = {
      commands: {
        both: command({
          options: { '--target [name]': { choices: ['node', 'browser'] } },
          args: ['<entry>', '[extras...]'],
          run({ argv }) {
            expectType<string>()<typeof argv.entry>(true);
            expectType<string[] | undefined>()<typeof argv.extras>(true);
            expectType<'node' | 'browser' | undefined>()<typeof argv.target>(true);
          },
        }),
        only: command({
          args: [{ name: '<count>', type: 'int' }],
          run({ argv }) {
            expectType<number>()<typeof argv.count>(true);
          },
        }),
      },
    };
    expect(Object.keys(schema.commands as object)).toEqual(['both', 'only']);
  });

  it('should leave a command that declares nothing with the wide argv', () => {
    const schema: Schema = {
      commands: {
        bare: command({
          run({ argv }) {
            expectType<unknown>()<typeof argv.anything>(true);
          },
        }),
      },
    };
    expect(Object.keys(schema.commands as object)).toEqual(['bare']);
  });
});

// SIG-1151 left a `command()` that declares neither options nor args as `Command<{}, []>`,
// which `Command` refuses: it is invariant in `A`, so neither instantiation assigns to
// the other. That call declares nothing, so a key read off `argv` is `unknown` and
// `argv` itself is the wide record. The result is `Command & Command<{}, []>` (SIG-1171):
// assignable to `Command`, to `Command<{}, []>` and to any `Command<{}, A>`. A call that
// declared something stays `Command<O, A>`. Inside a generic wrapper the result is the
// deferred conditional, which is assignable to the `Command<O, A>` the wrapper names; it
// is not that type. `AnyCommand` holds a command whatever it declared.
describe('a command() handed to the places that hold any command', () => {
  it('should be accepted by the registry, by initCommand() and by AnyCommand', () => {
    async function hand(registry: CommandRegistry): Promise<void> {
      await registry.add(command({ name: 'x', run() {} }));
      await initCommand(command({ name: 'y', desc: 'nothing declared' }));
      const held: AnyCommand = command({ run() {} });
      void held;
    }
    expect(hand).toBeTypeOf('function');
  });

  it('should be assignable to Command and to Command<{}, []> when it declares nothing', () => {
    const bare = command({ run() {} });
    const held: Command = bare;
    const narrow: Command<{}, []> = bare;
    expectType<Command & Command<{}, []>>()<typeof bare>(true);
    expectType<Command>()<typeof held>(true);
    expectType<Command<{}, []>>()<typeof narrow>(true);
    const explicit = command({ options: {}, args: [] });
    const explicitWide: Command = explicit;
    const explicitNarrow: Command<{}, []> = explicit;
    const annotated: Command = command({
      run({ argv }) {
        expectType<unknown>()<typeof argv.anything>(true);
      },
    });
    expect(bare).toBe(held);
    expect(narrow).toBe(bare);
    expect(explicit).toBe(explicitWide);
    expect(explicit).toBe(explicitNarrow);
    expect(annotated.run).toBeTypeOf('function');
  });

  it('should be the Command<O, A> a generic wrapper names as its return type', () => {
    function optionsOnly<const O extends OptionDeclarations>(options: O): Command<O, []> {
      return command({ options });
    }
    function argsOnly<const A extends readonly (string | Argument)[]>(args: A): Command<{}, A> {
      return command({ args });
    }
    const port = optionsOnly({ '--port <n>': { type: 'int' } });
    const directPort = command({ options: { '--port <n>': { type: 'int' } } });
    const entry = argsOnly(['<entry>']);
    const directEntry = command({ args: ['<entry>'] });
    expectType<typeof directPort>()<typeof port>(true);
    expectType<typeof directEntry>()<typeof entry>(true);
    expect(port).toEqual(directPort);
    expect(entry.args).toEqual(directEntry.args);
  });

  it('should stay the narrow command when it declares an option or an argument', () => {
    type Different<A, B> = Exact<A, B> extends true ? false : true;
    const withOption = command({
      options: { '--port <n>': { type: 'int' } },
      run({ argv }) {
        expectType<number>()<typeof argv.port>(true);
      },
    });
    const withArg = command({
      args: ['<entry>'],
      run({ argv }) {
        expectType<string>()<typeof argv.entry>(true);
      },
    });
    expectType<true>()<Different<typeof withOption, Command>>(true);
    expectType<true>()<Different<typeof withArg, Command>>(true);
    // annotating the result Command must not widen argv, and the assignment stays an error
    // @ts-expect-error -- a command that declared an option is not the wide Command
    const annotated: Command = command({
      options: { '--port <n>': { type: 'int' } },
      run({ argv }) {
        expectType<number>()<typeof argv.port>(true);
      },
    });
    expect(withOption).toBeTypeOf('object');
    expect(withArg.args).toEqual(['<entry>']);
    expect(annotated).toBeTypeOf('object');
  });

  // The intersection is related property by property, so the bare result assigns to a
  // slot whose args list it never declared. Neither `Command` nor `Command<{}, []>`
  // does, and a slot whose options require a key does not either (SIG-1171).
  it('should be assignable to any Command<{}, A> when it declares nothing', () => {
    const bare = command({ run() {} });
    const one: Command<{}, readonly ['<a>']> = bare;
    const two: Command<{}, readonly ['<a>', '[b...]']> = bare;
    const strings: Command<{}, string[]> = bare;
    function runIt(c: Command<{}, readonly ['<a>']>): Command<{}, readonly ['<a>']> {
      return c;
    }
    const passed = runIt(bare);
    function refusesWide(wide: Command): void {
      // @ts-expect-error -- Command is invariant in A, so the wide command is not a declared list
      const declared: Command<{}, readonly ['<a>']> = wide;
      expect(declared).toBe(wide);
    }
    function refusesEmpty(empty: Command<{}, []>): void {
      // @ts-expect-error -- Command<{}, []> alone is not a declared args list
      const declared: Command<{}, readonly ['<a>']> = empty;
      expect(declared).toBe(empty);
    }
    function refusesRequiredOptions(): void {
      // @ts-expect-error -- {} does not extend an options object with a required key
      const ported: Command<{ '--port <n>': { type: 'int' } }, []> = bare;
      expect(ported).toBe(bare);
    }
    expect(one).toBe(bare);
    expect(two).toBe(bare);
    expect(strings).toBe(bare);
    expect(passed).toBe(bare);
    expect(refusesWide).toBeTypeOf('function');
    expect(refusesEmpty).toBeTypeOf('function');
    expect(refusesRequiredOptions).toBeTypeOf('function');
  });

  // Subtype reduction drops the bare member, which is assignable to the declared one,
  // so the array is that element's type and its `argv` names the argument (SIG-1171).
  it('should reduce a mixed array literal to the command that declared an argument', () => {
    const mixed = [command({ run() {} }), command({ args: ['<a>'] })];
    expectType<Command<{}, readonly ['<a>']>[]>()<typeof mixed>(true);
    type Elem = (typeof mixed)[number];
    type ElemArgv = Parameters<NonNullable<Elem['run']>>[0]['argv'];
    expectType<string>()<ElemArgv['a']>(true);
    expect(mixed[0]).toBeTypeOf('object');
    expect(mixed[1]?.args).toEqual(['<a>']);
  });
});

// `command()`'s parameter, copied so the pin is not `Parameters<typeof command>`.
// While `O` is a type parameter, indexing `options` prints as this intersection and
// still fails an identity check against a second copy, so the pin is the whole
// parameter. A resolved `O` reduces `options` (SIG-1168).
type CommandParameter<
  O extends OptionDeclarations,
  A extends readonly (string | Argument)[] = [],
> = (
  | CommandDeclaration<O, A, A | readonly (string | ArgumentUntyped)[], O>
  | (CommandDeclaration<O, A, ArgumentsOf<readonly unknown[], readonly unknown[]>> & {
      options?: OptionDeclarations;
    })
) &
  (0 extends 1 & O ? { options?: OptionDeclarations } : unknown);

// SIG-1155. TypeScript 5.0 reads a `const` type parameter through a union and not through a
// conditional type, and `Command.args` is a conditional (the `any` check of SIG-1136), so a
// `command()` whose parameter was `Command<O, A>` inferred `string[]` there, where 5.1 and
// later infer the tuple. The parameter is `CommandDeclaration`, with `args` as the plain
// union. This suite compiles under one TypeScript, so it cannot see the 5.0 inference itself;
// what it pins is the declared parameter, which is the thing that differs, and the tuple
// every version agrees on. The measured versions are in `src/parser/AGENTS.md`.
describe('the args list command() infers', () => {
  it('should be declared as a union beside the wide list, which TypeScript 5.0 reads through', () => {
    function parameter<const A extends readonly (string | Argument)[]>(
      decl: Parameters<typeof command<{}, A>>[0]
    ): void {
      expectType<
        | A
        | readonly (string | ArgumentUntyped)[]
        | ArgumentsOf<readonly unknown[], readonly unknown[]>
        | undefined
      >()<(typeof decl)['args']>(true);
    }
    expect(parameter).toBeTypeOf('function');
  });

  it('should be the tuple the declaration wrote', () => {
    const held = command({
      args: ['<entry>', '[rest...]'],
      run: ({ argv }) => {
        expectType<string>()<typeof argv.entry>(true);
        expectType<string[] | undefined>()<typeof argv.rest>(true);
      },
    });
    expectType<Command<{}, readonly ['<entry>', '[rest...]']>>()<typeof held>(true);
    expect(held.args).toEqual(['<entry>', '[rest...]']);
  });

  // SIG-1168. TypeScript 5.0 through 5.2 lose a `const` type parameter to an
  // intersection on the constituent `O` is read from, so `choices` inferred `string`
  // and the map was not `readonly`. That constituent spells `options` as `O`. The
  // other is intersected with the wide map, which is what an explicit `command<O>`
  // is checked against: the wide map alone accepts any declaration. When `O` is
  // `any` the first constituent absorbs the union, so the whole parameter is
  // intersected with the wide map in that case only. Indexing `options` while
  // `O` is a parameter does not pass an identity check, so the pin is the whole
  // parameter; a resolved `O` reduces `options`. This suite compiles under one
  // TypeScript, so it pins that parameter and those errors; the versions are in
  // `src/parser/AGENTS.md`.
  it('should declare options as O, which TypeScript 5.0 through 5.2 read as const', () => {
    function parameter<const O extends OptionDeclarations>(
      decl: Parameters<typeof command<O>>[0]
    ): void {
      expectType<CommandParameter<O>>()<typeof decl>(true);
    }
    type Port = { readonly '--port <n>': { readonly type: 'int' } };
    expectType<Port | (Port & OptionDeclarations) | undefined>()<
      Parameters<typeof command<Port>>[0]['options']
    >(true);
    const held = command({
      options: { '--log-level <l>': { choices: ['trace', 'info', 'warn'] } },
      run: ({ argv }) => {
        expectType<'trace' | 'info' | 'warn'>()<typeof argv.logLevel>(true);
      },
    });
    expectType<
      Command<
        { readonly '--log-level <l>': { readonly choices: readonly ['trace', 'info', 'warn'] } },
        []
      >
    >()<typeof held>(true);
    expect(parameter).toBeTypeOf('function');
    expect(held.options?.['--log-level <l>']).toEqual({ choices: ['trace', 'info', 'warn'] });
  });

  it('should reject options an explicit command<O> does not describe', () => {
    const wrongKey = command<{ '--a <v>': { type: 'int' } }>({
      // @ts-expect-error -- the declaration is not the options O names
      options: { '--b': {} },
      run({ argv }) {
        expectType<number>()<typeof argv.a>(true);
      },
    });
    const missingKey = command<{ '--a <v>': { type: 'int' }; '--c <v>': {} }>({
      // @ts-expect-error -- a key O names is missing
      options: { '--a <v>': { type: 'int' } },
    });
    const wrongType = command<{ '--a <v>': { type: 'int' } }>({
      options: {
        // @ts-expect-error -- O says int and the declaration says string
        '--a <v>': { type: 'string' },
      },
    });
    function forwardsWide<const O extends OptionDeclarations>(wide: OptionDeclarations) {
      // @ts-expect-error -- a wide map is not the O the caller named
      return command<O>({ options: wide });
    }
    function forwardsSame<const O extends OptionDeclarations>(declared: O) {
      return command<O>({ options: declared });
    }
    const matched = command<{ '--a <v>': { type: 'int' } }>({
      options: { '--a <v>': { type: 'int' } },
      run({ argv }) {
        expectType<number>()<typeof argv.a>(true);
      },
    });
    expect(wrongKey.options).toEqual({ '--b': {} });
    expect(missingKey.options).toEqual({ '--a <v>': { type: 'int' } });
    expect(wrongType.options?.['--a <v>']).toEqual({ type: 'string' });
    expect(forwardsWide({ '--b': {} }).options).toEqual({ '--b': {} });
    expect(forwardsSame({ '--a <v>': { type: 'int' } }).options).toEqual({
      '--a <v>': { type: 'int' },
    });
    expect(matched.options).toEqual({ '--a <v>': { type: 'int' } });
  });

  // `any` absorbs the inferring constituent, so without the outer intersection each
  // of these compiled. The error is on the argument (SIG-1168).
  it('should reject an options value an explicit command<any> does not describe', () => {
    // @ts-expect-error -- a number is not an options map
    const number = command<any>({ options: 42 });
    // @ts-expect-error -- a string is not an options map
    const text = command<any>({ options: 'nope' });
    // @ts-expect-error -- choices is a list
    const badChoices = command<any>({ options: { '--p <n>': { choices: 'abc' } } });
    // @ts-expect-error -- multiple is a boolean
    const badMultiple = command<any>({ options: { '--p <n>': { multiple: 'yes' } } });
    // @ts-expect-error -- an option declaration is an object
    const badEntry = command<any, any>({ options: { '--p <n>': 42 } });
    // @ts-expect-error -- desc is a string
    const badDesc = command<any>({ desc: 42 });
    const held = command<any>({ options: { '--p <n>': { type: 'int' } } });
    const loose: any = { '--p <n>': { choices: 'abc' } };
    const inferred = command({ options: loose });
    expect(number).toEqual({ options: 42 });
    expect(text).toEqual({ options: 'nope' });
    expect(badChoices.options).toEqual({ '--p <n>': { choices: 'abc' } });
    expect(badMultiple.options).toEqual({ '--p <n>': { multiple: 'yes' } });
    expect(badEntry.options).toEqual({ '--p <n>': 42 });
    expect(badDesc).toEqual({ desc: 42 });
    expect(held.options).toEqual({ '--p <n>': { type: 'int' } });
    expect(inferred.options).toBe(loose);
  });

  // An overload is not instantiated per call, so passing `command` itself widened this
  // to the constraint. One signature infers the tuple the element wrote (SIG-1170).
  it('should infer the tuple when command is passed as a callback', () => {
    const mapped = [{ args: ['<a>'] as const }].map(command);
    expectType<Command<{}, readonly ['<a>']>[]>()<typeof mapped>(true);
    expect(mapped[0]?.args).toEqual(['<a>']);
  });
});
