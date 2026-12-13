import { resolveHelp } from '../src/help/index.js';
import { parse } from '../src/parser/parse.js';
import type { Command, CommandHooks, HelpHookData, Schema } from '../src/types.js';
import { describe, expect, it } from 'vitest';

/**
 * Fails to compile unless the two types are the same, as in `transform-types.test.ts`.
 * Checked by `pnpm type-check`, which covers the test tree: the `@ts-expect-error`
 * lines below are assertions, and one that stops erroring fails the build as surely
 * as one that starts.
 */
type Exact<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : { expected: B; got: A };

function expectType<B>(): <A>(check: Exact<A, B>) => void {
  return () => {};
}

describe('the hooks a schema declares', () => {
  // the root command fires `init` as the schema is built and `help` when its screen
  // renders, and `Schema.hooks` named neither, so a TypeScript app writing one had
  // a type error for something the runtime does (SIG-1118)
  it('should type an init hook on the schema as a command init hook', async () => {
    const seen: string[] = [];
    const schema: Schema = {
      name: 'mycli',
      hooks: {
        init({ cmd, args, options }) {
          expectType<Command>()<typeof cmd>(true);
          seen.push(`${cmd.name}:${args.length}:${options.has('verbose')}`);
        },
      },
      options: { '--verbose': 'Say more' },
    };
    await parse({ argv: [], schema });
    expect(seen).toEqual(['mycli:0:true']);
  });

  it('should type a help hook on the schema as a command help hook', async () => {
    const titles: string[] = [];
    const schema: Schema = {
      name: 'mycli',
      hooks: {
        async help({ cmd, sections }) {
          expectType<HelpHookData['cmd']>()<typeof cmd>(true);
          titles.push(cmd.name);
          await sections.add({ title: 'Extra', options: { '--more': 'More' } });
        },
      },
    };
    const state = await parse({ argv: [], schema });
    expect(await resolveHelp(state, { width: 72 })).toContain('Extra options:');
    expect(titles).toEqual(['mycli']);
  });

  it('should share the one definition of the hooks the root and a command both fire', () => {
    type SchemaHooks = NonNullable<Schema['hooks']>;
    expectType<CommandHooks['init']>()<SchemaHooks['init']>(true);
    expectType<CommandHooks['parse']>()<SchemaHooks['parse']>(true);
    expectType<CommandHooks['help']>()<SchemaHooks['help']>(true);
    expectType<CommandHooks['afterRun']>()<SchemaHooks['afterRun']>(true);
    expectType<CommandHooks['beforeError']>()<SchemaHooks['beforeError']>(true);
    expectType<CommandHooks['subcommandLoaded']>()<SchemaHooks['subcommandLoaded']>(true);
    expect(true).toBe(true);
  });

  // a run's own root is never matched, but a schema a host mounts as an extension is the command
  // argv matched, and its `parse` fires (`extensions/extension.ts` keeps every command hook)
  it('should type a parse hook on the schema as a command parse hook', () => {
    const schema: Schema = {
      hooks: {
        parse({ cmd }) {
          expectType<Command>()<typeof cmd>(true);
        },
      },
    };
    expect(schema.hooks?.parse).toBeTypeOf('function');
  });
});
