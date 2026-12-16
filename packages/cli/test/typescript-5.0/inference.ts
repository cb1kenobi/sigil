import { command } from '@ttylabs/sigil';
import type { AnyCommand, Command, Schema } from '@ttylabs/sigil';

// Type probes for the lowest TypeScript `@ttylabs/cli` accepts, which is `>=5.0.0`
// (SIG-1169). `typescript-5.0.test.ts` compiles this file with that compiler and
// fails on any diagnostic, and the repository's own `tsc` compiles it too, so it
// has to be the same answer on both. It is inference only: what the types make of
// a declaration, and, since SIG-1154, the type of an option's `transform` parameter.
// It imports the built package by name, as an app does, and there is no test framework
// in it, because the compiler is the assertion.

/**
 * Fails to compile unless the two types are the same, as in `infer.test.ts`.
 * Invariant in both directions, so `unknown` and `any` do not satisfy it.
 */
type Exact<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : { expected: B; got: A };

function expectType<B>(): <A>(check: Exact<A, B>) => void {
  return () => {};
}

// SIG-1155: `args` is the tuple the declaration wrote. 5.0 inferred `string[]` here
// and `argv.entry` was `unknown`.
const args = command({
  args: ['<entry>', '[rest...]'],
  run: ({ argv }) => {
    expectType<string>()<typeof argv.entry>(true);
    expectType<string[] | undefined>()<typeof argv.rest>(true);
  },
});
expectType<Command<{}, readonly ['<entry>', '[rest...]']>>()<typeof args>(true);

// the same, with options beside it, which is two inferences in one call
const _both = command({
  args: ['<entry>'],
  options: { '--port [n]': { type: 'int' }, '-v, --verbose': null },
  run: ({ argv }) => {
    expectType<string>()<typeof argv.entry>(true);
    expectType<number | undefined>()<typeof argv.port>(true);
    expectType<boolean>()<typeof argv.verbose>(true);
  },
});

// an argument written as an object, with the data type it names
const _objects = command({
  args: [{ name: '<count>', type: 'int' }, '[name]'],
  run: ({ argv }) => {
    expectType<number>()<typeof argv.count>(true);
    expectType<string | undefined>()<typeof argv.name>(true);
  },
});

// SIG-1168: `choices` is the literal union and the map is `readonly`. 5.0 through
// 5.2 inferred `string`.
const choices = command({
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
>()<typeof choices>(true);

// the data types, a flag, a counter and a negated twin
const _types = command({
  options: {
    '--blob [j]': { type: 'json' },
    '--no-color': 'Turn color off',
    '--out [file]': null,
    '--port [n]': { type: 'int' },
    '--when [d]': { type: 'date' },
    '-q, --quiet': null,
    '-v': { type: 'count' },
  },
  run: ({ argv }) => {
    expectType<unknown>()<typeof argv.blob>(true);
    expectType<boolean>()<typeof argv.color>(true);
    expectType<string | undefined>()<typeof argv.out>(true);
    expectType<number | undefined>()<typeof argv.port>(true);
    expectType<Date | undefined>()<typeof argv.when>(true);
    expectType<boolean>()<typeof argv.quiet>(true);
    expectType<number>()<typeof argv.v>(true);
  },
});

// an unannotated `transform` has a contextual type, so none of these is TS7006
const _transforms = command({
  args: [{ name: '<n>', transform: (v) => v }],
  options: {
    '--a <v>': { transform: (v) => v },
    '--b <v>': {
      transform(v) {
        return v;
      },
    },
  },
});

// SIG-1154: a transform on an option whose key carries a hint is handed the string argv
// wrote, whatever the declared data type, and 5.0 reads the key patterns as later versions do.
// An argument's transform is `any` on 5.0 (its names widen to `string` there), which
// compiles, and is typed on 5.4 and later.
const _inputs = command({
  options: {
    '--port <n>': { type: 'int', transform: (v) => expectType<string>()<typeof v>(true) },
    '--mode [m]': {
      choices: ['a', 'b'],
      transform(v) {
        expectType<string>()<typeof v>(true);
        return v;
      },
    },
  },
});

// a command under `Schema.commands`, and one assigned to `AnyCommand`, where
// `argv` is still inferred and not widened (SIG-1151)
const _schema = {
  commands: {
    build: command({
      args: ['<entry>'],
      run: ({ argv }) => {
        expectType<string>()<typeof argv.entry>(true);
      },
    }),
    deploy: command({
      args: ['<target>'],
      options: { '--env <e>': { choices: ['dev', 'prod'] } },
      run: ({ argv }) => {
        expectType<string>()<typeof argv.target>(true);
        expectType<'dev' | 'prod'>()<typeof argv.env>(true);
      },
    }),
  },
} satisfies Schema;
const _assigned: AnyCommand = command({ args: ['<entry>'] });

// a list of commands infers per element
const _list = [
  command({ args: ['<a>'], run: ({ argv }) => expectType<string>()<typeof argv.a>(true) }),
  command({ options: { '--n <n>': { type: 'int' } } }),
];
