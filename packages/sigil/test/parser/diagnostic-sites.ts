import { FeatureStore } from '../../src/features/store.js';
import { resolveHelp } from '../../src/help/index.js';
import { main } from '../../src/index.js';
import { CommandRegistry } from '../../src/parser/command/command-registry.js';
import { initOption } from '../../src/parser/option/init-option.js';
import { OptionRegistry } from '../../src/parser/option/option-registry.js';
import { parse } from '../../src/parser/parse.js';
import type { Schema } from '../../src/types.js';
import { tempDir } from '../temp.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * One way to provoke each code the parser raises, through the public door
 * wherever there is one: a schema handed to `parse()`.
 *
 * `test/diagnostics.test.ts` reads this to check that every code in the table is
 * raised from a real site, as the class that site always threw. It is a module
 * of its own so that adding a code is an entry here and nothing in that file but
 * the one call -- see "Coded diagnostics for the schema" in `src/parser/AGENTS.md`.
 */

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

/**
 * The class each site threw before it had a code, where it was not `Error`: a code
 * does not change it.
 */
export const PARSER_CLASSES: Record<string, ErrorConstructor> = {
  SIGIL_COMMANDS_MANIFEST_INVALID: TypeError,
  SIGIL_DECLARATION_TYPE: TypeError,
  SIGIL_FEATURE_INVALID: TypeError,
  SIGIL_FOREIGN_INTERNAL: TypeError,
  SIGIL_OPTION_FORMAT_INVALID: TypeError,
  SIGIL_OUTPUT_FORMAT_INVALID: TypeError,
  SIGIL_OUTPUT_LOSSY: TypeError,
  SIGIL_REGISTRY_ENTRY_INVALID: TypeError,
  SIGIL_SETTINGS_INVALID: TypeError,
};

/** What a call threw, or what its promise rejected with. */
async function thrown(fn: () => unknown): Promise<{ code?: string; error: Error }> {
  try {
    await fn();
  } catch (error) {
    return { code: (error as { code?: string }).code, error: error as Error };
  }
  throw new Error('nothing was thrown');
}

/**
 * Runs a command that opted into `--json` through `main()`, which rethrows what
 * it would have printed.
 */
function ran(run: () => unknown): Promise<unknown> {
  return main({
    argv: ['list', '--json'],
    schema: { commands: { list: { format: true, run } }, name: 'sites' } as Schema,
    settings: { errorHandler: false },
  });
}

/** Parses a schema with no argv, which builds it and walks nothing. */
function built(schema: Schema, argv: string[] = []): () => Promise<unknown> {
  return () => parse({ argv, schema });
}

/**
 * Every code the parser raises, each from one site that raises it.
 *
 * @returns The error each code was provoked into, by code.
 */
export async function parserSites(): Promise<Record<string, { code?: string; error: Error }>> {
  const raised: Record<string, { code?: string; error: Error }> = {};
  const noop = (): void => {};

  raised.SIGIL_ARGUMENT_INVALID = await thrown(built({ args: ['<files...>', '<out>'] }));
  raised.SIGIL_COMMAND_MODULE_UNUSABLE = await thrown(
    built({ commands: { x: { path: join(fixtures, 'does-not-exist.js') } } }, ['x'])
  );
  raised.SIGIL_COMMAND_NAME_INVALID = await thrown(
    built({ commands: { x: { alias: 'a b', run: noop } } })
  );
  raised.SIGIL_COMMAND_NAME_TAKEN = await thrown(
    built({ commands: { other: { alias: 'ship', run: noop }, ship: { run: noop } } })
  );

  const dir = tempDir('sigil-diagnostic-sites-');
  mkdirSync(join(dir, 'build'));
  writeFileSync(join(dir, 'build', 'index.js'), 'export default {};\n');
  writeFileSync(join(dir, 'commands.json'), '[]');
  raised.SIGIL_COMMANDS_MANIFEST_INVALID = await thrown(built({ commands: dir }));

  raised.SIGIL_CONTRADICTORY_DECLARATION = await thrown(
    built({ commands: { x: { path: join(fixtures, 'path-and-run.js'), run: noop } } })
  );
  raised.SIGIL_DATA_TYPE_UNSUPPORTED = await thrown(
    built({ options: { '--port <n>': { type: 'integer' as never } } })
  );

  const option = await initOption({ format: '--a' });
  raised.SIGIL_DECLARATION_LOCKED = await thrown(() => {
    (option as { name: string }).name = 'b';
  });
  raised.SIGIL_DECLARATION_TYPE = await thrown(
    built({ hooks: { afterRun: [] as never }, run: noop })
  );
  raised.SIGIL_DEFAULT_COMMAND_CONFLICT = await thrown(
    built({ commands: { a: { default: true, run: noop }, b: { default: true, run: noop } } })
  );
  raised.SIGIL_DEFAULT_COMMAND_CYCLE = await thrown(
    built({ commands: { root: { default: true, path: join(fixtures, 'default-cycle', 'a.js') } } })
  );
  raised.SIGIL_DEFAULT_INVALID = await thrown(
    built({ options: { '--n <n>': { default: 'eight', type: 'int' } } })
  );
  // what another copy's `initOption()` hands back: parser state under *its* `Internal`,
  // which is a different symbol with the same description
  raised.SIGIL_FOREIGN_INTERNAL = await thrown(() =>
    new OptionRegistry().add({ name: 'region', [Symbol('sigil.internal')]: {} } as never)
  );
  raised.SIGIL_FEATURE_INVALID = await thrown(
    built({ commands: { go: { feature: 'no spaces' as never, run() {} } }, features: { beta: {} } })
  );
  // the identifier `sigil build` defines, which a test puts where the built runtime finds it
  (globalThis as { __SIGIL_FEATURES__?: string }).__SIGIL_FEATURES__ = '{"beta":false}';
  try {
    raised.SIGIL_FEATURE_SETTLED = await thrown(() =>
      new FeatureStore(new Map([['beta', { default: true }]])).override('beta', true)
    );
  } finally {
    delete (globalThis as { __SIGIL_FEATURES__?: string }).__SIGIL_FEATURES__;
  }
  raised.SIGIL_FEATURE_UNKNOWN = await thrown(
    built({ commands: { go: { feature: 'gamma', run() {} } }, features: { beta: {} } })
  );
  raised.SIGIL_HELP_HOOK_RECURSION = await thrown(async () => {
    const state = await parse({
      argv: ['build', '--help'],
      schema: {
        commands: {
          build: { hooks: { help: ({ state }) => resolveHelp(state) as unknown as void } },
        },
      },
    });
    await resolveHelp(state);
  });
  raised.SIGIL_OPTION_FORMAT_INVALID = await thrown(built({ options: { '-ws': 'x' } }));
  raised.SIGIL_OPTION_SPELLING_TAKEN = await thrown(
    built({ options: { '-v, --verbose': 'a', '-v, --volume': 'b' } })
  );
  raised.SIGIL_OUTPUT_FORMAT_INVALID = await thrown(built({ formats: 'nope' as never }));
  raised.SIGIL_OUTPUT_LOSSY = await thrown(() => ran(() => ({ a: 10n })));
  raised.SIGIL_OUTPUT_NO_DATA = await thrown(() => ran(() => undefined));
  // what a hook gets from a lookup that found nothing
  raised.SIGIL_REGISTRY_ENTRY_INVALID = await thrown(() =>
    new CommandRegistry().add(null as never)
  );
  raised.SIGIL_SETTINGS_INVALID = await thrown(
    built({ settings: { crashes: 'messages' as never } })
  );

  return raised;
}
