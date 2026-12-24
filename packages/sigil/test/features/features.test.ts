import { openCommandLine } from '../../src/completion/command-line.js';
import { commandLine } from '../../src/components/command-repl.js';
import { currentFeatures, installFeatures, withFeatures } from '../../src/features/slot.js';
import { FeatureStore } from '../../src/features/store.js';
import { getFeature, listFeatures, main, setFeature } from '../../src/index.js';
import { commandSurface } from '../../src/reference/surface.js';
import { createRoot, useFeature } from '../../src/renderer/index.js';
import { Computed } from '../../src/signals/index.js';
import { runCommand } from '../../src/testing/command.js';
import type { AppOptions, Schema } from '../../src/types.js';
import { sigilPackage } from '../extensions/fixtures.js';
import { tempDir } from '../temp.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * A feature: a boolean the schema declares and a command, an option or an argument is gated
 * by. A feature that is off is absent, which is a different promise from `hidden`. See
 * "Features" in `src/parser/AGENTS.md`.
 */

afterEach(() => {
  vi.unstubAllEnvs();
  process.exitCode = undefined;
});

/** A schema with one feature, gating one command, one option and one argument. */
function gated(over: Record<string, unknown> = {}): Schema {
  return {
    commands: {
      deploy: {
        args: [{ feature: 'newDeploy', name: '[stage]' }],
        options: { '--dry-run': { desc: 'Do nothing', feature: 'newDeploy' } },
        run: ({ argv }) => ({ ...argv }),
      },
      deploy2: { desc: 'The v2 deploy', feature: 'newDeploy', run: () => 'v2' },
    },
    features: { newDeploy: { default: false, desc: 'The v2 deploy pipeline' } },
    name: 'demo',
    ...over,
  } as Schema;
}

/** Runs a schema with the list variable set. */
async function ran(argv: string[], list?: string, opts: Partial<AppOptions> = {}) {
  vi.stubEnv('DEMO_FEATURES', list ?? '');
  return runCommand({ argv, schema: gated(), ...opts });
}

describe('a command behind a feature', () => {
  it('should be an unexpected argument while the feature is off', async () => {
    const out = await ran(['deploy2']);

    expect(out.code).toBe(2);
    expect(out.err).toContain('Unexpected argument "deploy2"');
  });

  it('should run once the list variable turns the feature on', async () => {
    const out = await ran(['deploy2'], 'newDeploy');

    expect(out.code).toBe(0);
    expect(out.result).toEqual({ ok: true, value: 'v2' });
  });

  it('should be left out of help, and name nothing about a feature', async () => {
    const off = await ran(['--help']);
    const on = await ran(['--help'], 'newDeploy');

    expect(off.out).not.toContain('deploy2');
    expect(off.out).not.toMatch(/newDeploy|feature/iu);
    // an enabled declaration is shown as it would be without a gate: nothing marks it
    expect(on.out).toContain('deploy2');
    expect(on.out).toContain('The v2 deploy');
    expect(on.out).not.toMatch(/newDeploy|feature/iu);
  });

  it('should not be offered by "did you mean" while it is off', async () => {
    const schema = {
      commands: { secret: { feature: 'f', run: () => 'secret' } },
      features: { f: {} },
      name: 'demo',
    } as Schema;
    vi.stubEnv('DEMO_FEATURES', '');
    const off = await runCommand({ argv: ['secrt'], schema });
    vi.stubEnv('DEMO_FEATURES', 'f');
    const on = await runCommand({ argv: ['secrt'], schema });

    expect(off.err).toContain('Unexpected argument "secrt"');
    expect(off.err).not.toMatch(/Did you mean|secret/u);
    expect(on.err).toContain('Did you mean "secret"?');
  });

  it('should gate its whole subtree', async () => {
    const out = await runCommand({
      argv: ['parent', 'child'],
      schema: {
        commands: {
          parent: { commands: { child: { run: () => 'child' } }, feature: 'f', run: () => 'p' },
        },
        features: { f: {} },
        name: 'demo',
      } as Schema,
    });

    expect(out.err).toContain('Unexpected argument "parent"');
  });

  it('should fall back to the root when a gated default command is off', async () => {
    const out = await runCommand({
      argv: [],
      schema: {
        commands: { go: { default: true, feature: 'f', run: () => 'default' } },
        features: { f: {} },
        name: 'demo',
        run: () => 'root',
      } as Schema,
    });

    expect(out.result).toEqual({ ok: true, value: 'root' });
  });

  it('should leave a name to the sibling that is on, so a v2 can stand in front of a v1', async () => {
    const schema = {
      commands: [
        { feature: 'v2', name: 'ls', run: () => 'v2' },
        { name: 'ls', run: () => 'v1' },
      ],
      features: { v2: {} },
      name: 'demo',
    } as Schema;
    vi.stubEnv('DEMO_FEATURES', '');
    const off = await runCommand({ argv: ['ls'], schema });
    vi.stubEnv('DEMO_FEATURES', 'v2');
    const on = await runCommand({ argv: ['ls'], schema });

    expect(off.result).toEqual({ ok: true, value: 'v1' });
    // both exist now, and a name is the latest registration's, as it is without a gate
    expect(on.result).toEqual({ ok: true, value: 'v1' });
  });
});

describe('an option behind a feature', () => {
  it('should be refused, not passed through as an undeclared option', async () => {
    const out = await ran(['deploy', '--dry-run']);

    expect(out.code).toBe(2);
    expect(out.err).toContain('Unknown option "--dry-run"');
    expect(out.err).not.toMatch(/newDeploy|feature/iu);
  });

  it('should be refused with a value attached, too', async () => {
    const out = await ran(['deploy', '--dry-run=yes']);

    expect(out.err).toContain('Unknown option "--dry-run"');
  });

  it('should be read once the feature is on', async () => {
    const out = await ran(['deploy', '--dry-run'], 'newDeploy');

    expect(out.result).toMatchObject({ ok: true, value: { dryRun: true } });
  });

  it('should still let an undeclared option through', async () => {
    const out = await ran(['deploy', '--other']);

    expect(out.result).toMatchObject({ ok: true, value: { other: true } });
  });

  it('should be absent from help and from the suggestions', async () => {
    const help = await ran(['deploy', '--help']);
    const typo = await runCommand({
      argv: ['deploy', '--dry-ru'],
      schema: gated({ settings: { allowUnknownOptions: false } }),
    });

    expect(help.out).not.toContain('--dry-run');
    expect(typo.err).not.toContain('dry-run');
  });
});

describe('an option a build closed', () => {
  // what `sigil build` leaves of an option whose feature it settled off (SIG-1368): the spelling,
  // closed, with no name to look up
  const closed = (): Schema =>
    ({
      commands: {
        deploy: {
          options: { '--dry-run': { feature: false }, '--keep': { desc: 'Keep' } },
          run: ({ argv }: { argv: Record<string, unknown> }) => ({ ...argv }),
        },
      },
      name: 'demo',
    }) as unknown as Schema;

  it('should refuse its spelling, whatever the list variable says, and name no feature', async () => {
    vi.stubEnv('DEMO_FEATURES', 'anything');
    const out = await runCommand({ argv: ['deploy', '--dry-run'], schema: closed() });

    expect(out.code).toBe(2);
    expect(out.err).toContain('Unknown option "--dry-run"');
    expect(out.err).not.toMatch(/feature/iu);
  });

  it('should leave the options beside it alone', async () => {
    const out = await runCommand({ argv: ['deploy', '--keep'], schema: closed() });

    expect(out.result).toMatchObject({ ok: true, value: { keep: true } });
  });

  it('should be refused with a value attached, and left out of help', async () => {
    const attached = await runCommand({ argv: ['deploy', '--dry-run=yes'], schema: closed() });
    const help = await runCommand({ argv: ['deploy', '--help'], schema: closed() });

    expect(attached.err).toContain('Unknown option "--dry-run"');
    expect(help.out).not.toContain('--dry-run');
  });
});

describe('a gate in a built app that names a feature the build settled off', () => {
  // the build deleted the feature's entry, and a module it did not rewrite still names it (SIG-1368):
  // a gate that is closed is what the build would have made it, and not a schema that forgot a name
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should be closed rather than an error, in an app built with something settled', async () => {
    // the mark the build writes beside what it settled, which names nothing
    vi.stubGlobal('__SIGIL_FEATURES__', '{"":false}');
    const out = await runCommand({
      argv: ['deploy2'],
      schema: gated({ features: { other: { default: true } } }),
    });

    expect(out.err).toContain('Unexpected argument "deploy2"');
    expect(out.err).not.toContain('SIGIL_FEATURE_UNKNOWN');
  });

  it('should still be an error where the build settled names on and took nothing out', async () => {
    vi.stubGlobal('__SIGIL_FEATURES__', '{"other":true}');
    const out = await runCommand({
      argv: ['deploy2'],
      schema: gated({ features: { other: { default: true } } }),
    });

    expect(out.err).toContain('which the schema does not declare');
  });

  it('should still be an error in an app that was not built with any', async () => {
    const out = await runCommand({
      argv: ['deploy2'],
      schema: gated({ features: { other: { default: true } } }),
    });

    expect(out.err).toContain('which the schema does not declare');
  });
});

describe('an argument behind a feature', () => {
  it('should be undeclared while the feature is off', async () => {
    const off = await ran(['deploy', 'prod']);
    const on = await ran(['deploy', 'prod'], 'newDeploy');

    expect(off.err).toContain('Unexpected argument "prod"');
    expect(on.result).toMatchObject({ ok: true, value: { stage: 'prod' } });
  });
});

describe('the sources of a feature', () => {
  const read = (opts: Partial<AppOptions> = {}, list?: string): Promise<boolean[]> => {
    vi.stubEnv('DEMO_FEATURES', list ?? '');
    const seen: boolean[] = [];
    return runCommand({
      argv: ['probe'],
      schema: {
        commands: {
          probe: {
            run() {
              seen.push(getFeature('a'));
            },
          },
        },
        features: { a: { default: false } },
        name: 'demo',
      } as Schema,
      ...opts,
    }).then(() => seen);
  };

  it('should be the declared default when nothing says otherwise', async () => {
    await expect(read()).resolves.toEqual([false]);
  });

  it('should turn a default-on feature off with a minus sign', async () => {
    vi.stubEnv('DEMO_FEATURES', '-b');
    const seen: boolean[] = [];
    await runCommand({
      argv: ['probe'],
      schema: {
        commands: { probe: { run: () => void seen.push(getFeature('b')) } },
        features: { b: { default: true } },
        name: 'demo',
      } as Schema,
    });

    expect(seen).toEqual([false]);
  });

  it('should rank the variable over config, config over the function, the function over the default', async () => {
    const config = { get: (path: string) => ({ 'features.a': true })[path] };
    await expect(read({ config })).resolves.toEqual([true]);
    await expect(read({ config }, '-a')).resolves.toEqual([false]);
    await expect(read({ decideFeatures: () => ({ a: true }) })).resolves.toEqual([true]);
    await expect(
      read({ config: { get: () => false }, decideFeatures: () => ({ a: true }) })
    ).resolves.toEqual([false]);
  });

  it('should await a function that is async, before argv is walked', async () => {
    const out = await runCommand({
      argv: ['deploy2'],
      decideFeatures: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return { newDeploy: true };
      },
      schema: gated(),
    });

    expect(out.result).toEqual({ ok: true, value: 'v2' });
  });

  it('should hand the function the declared features and call it once', async () => {
    const decide = vi.fn(() => ({}));
    await ran(['deploy2'], undefined, { decideFeatures: decide });

    expect(decide).toHaveBeenCalledTimes(1);
    expect(decide).toHaveBeenCalledWith({
      newDeploy: { default: false, desc: 'The v2 deploy pipeline' },
    });
  });

  it('should not call the function when the variable settled every feature', async () => {
    const decide = vi.fn(() => ({}));
    await ran(['deploy2'], 'newDeploy', { decideFeatures: decide });

    expect(decide).not.toHaveBeenCalled();
  });

  it('should send a throw from the function through the error handler', async () => {
    const out = await runCommand({
      argv: ['deploy2'],
      decideFeatures: () => {
        throw new Error('flag service is down');
      },
      schema: gated(),
    });

    expect(out.err).toContain('flag service is down');
    expect(out.code).toBe(1);
  });

  it('should ignore a name in the variable that the schema does not declare', async () => {
    const out = await ran(['deploy2'], 'oldFeature, newDeploy ,');

    expect(out.result).toEqual({ ok: true, value: 'v2' });
  });

  it('should match a name exactly', async () => {
    for (const list of ['new-deploy', 'newdeploy', 'NEWDEPLOY']) {
      const out = await ran(['deploy2'], list);

      expect(out.err, list).toContain('Unexpected argument "deploy2"');
    }
  });

  it('should read SIGIL_FEATURES for a schema with no name', async () => {
    vi.stubEnv('SIGIL_FEATURES', 'f');
    const out = await runCommand({
      argv: ['x'],
      schema: { commands: { x: { feature: 'f', run: () => 'x' } }, features: { f: {} } } as Schema,
    });

    expect(out.result).toEqual({ ok: true, value: 'x' });
  });

  it('should read the variable settings.featuresEnv names, and none for false', async () => {
    vi.stubEnv('ACME_FLAGS', 'newDeploy');
    // the schema's own variable says it too, so that a `featuresEnv` ignored would still pass
    // the second half and not this one
    vi.stubEnv('DEMO_FEATURES', '');
    const named = await runCommand({
      argv: ['deploy2'],
      schema: gated({ settings: { featuresEnv: 'ACME_FLAGS' } }),
    });
    vi.stubEnv('DEMO_FEATURES', 'newDeploy');
    const none = await runCommand({
      argv: ['deploy2'],
      schema: gated({ settings: { featuresEnv: false } }),
    });

    expect(named.result).toEqual({ ok: true, value: 'v2' });
    expect(none.err).toContain('Unexpected argument "deploy2"');
  });

  it('should refuse a featuresEnv that is not a variable name', async () => {
    const out = await runCommand({
      argv: [],
      schema: gated({ settings: { featuresEnv: 'NOT A NAME' } }),
      settings: { errorHandler: false },
    }).catch((error: unknown) => ({ error }));

    expect(String((out as { error: Error }).error)).toContain('SIGIL_SETTINGS_INVALID');
  });
});

describe('what a read of a feature answers', () => {
  it('should be false for a name nothing declares, without reading the environment', async () => {
    vi.stubEnv('DEMO_FEATURES', 'ghost');
    const seen: boolean[] = [];
    await runCommand({
      argv: ['probe'],
      config: { get: () => true },
      schema: {
        commands: { probe: { run: () => void seen.push(getFeature('ghost')) } },
        features: { real: {} },
        name: 'demo',
      } as Schema,
    });

    expect(seen).toEqual([false]);
  });

  it('should be false outside any run', () => {
    expect(getFeature('anything')).toBe(false);
    expect(listFeatures()).toEqual([]);
  });

  it('should list what is declared, with where each answer came from', async () => {
    vi.stubEnv('DEMO_FEATURES', 'on');
    let listed: unknown;
    await runCommand({
      argv: ['probe'],
      schema: {
        commands: { probe: { run: () => void (listed = listFeatures()) } },
        features: { off: { desc: 'Off' }, on: { default: false } },
        name: 'demo',
      } as Schema,
    });

    expect(listed).toEqual([
      { default: false, desc: 'Off', name: 'off', source: 'default', value: false },
      { default: false, name: 'on', source: 'environment', value: true },
    ]);
  });

  it('should be moved by setFeature, over every source, and refuse a name nothing declares', async () => {
    vi.stubEnv('DEMO_FEATURES', '-a');
    const seen: unknown[] = [];
    await runCommand({
      argv: ['probe'],
      schema: {
        commands: {
          probe: {
            run() {
              setFeature('a', true);
              seen.push(getFeature('a'));
              try {
                setFeature('nope', true);
              } catch (error) {
                seen.push((error as { code?: string }).code);
              }
            },
          },
        },
        features: { a: { default: true } },
        name: 'demo',
      } as Schema,
    });

    expect(seen).toEqual([true, 'SIGIL_FEATURE_UNKNOWN']);
  });
});

describe('a declaration that names no feature', () => {
  it('should be a coded error', async () => {
    const out = await runCommand({
      argv: [],
      schema: {
        commands: { x: { feature: 'newDeplyo', run() {} } },
        features: { newDeploy: {} },
        name: 'demo',
      } as Schema,
      settings: { errorHandler: false },
    }).catch((error: unknown) => ({ error }));

    expect((out as { error: { code: string } }).error.code).toBe('SIGIL_FEATURE_UNKNOWN');
  });

  it('should be a coded error for a default that is not a boolean', async () => {
    const out = await runCommand({
      argv: [],
      schema: { features: { f: { default: 'yes' } }, name: 'demo' } as unknown as Schema,
      settings: { errorHandler: false },
    }).catch((error: unknown) => ({ error }));

    expect((out as { error: { code: string } }).error.code).toBe('SIGIL_FEATURE_INVALID');
  });
});

describe('everything an end user reads', () => {
  it('should leave a command that is off out of every completion script, and name no feature', async () => {
    for (const shell of ['bash', 'zsh']) {
      const off = await ran(['completion', shell]);
      const on = await ran(['completion', shell], 'newDeploy');

      expect(off.err, shell).toBe('');
      expect(off.out, shell).not.toMatch(/deploy2|dry-run|newDeploy/u);
      expect(on.out, shell).toContain('deploy2');
    }
  });

  it('should leave it out of the schema command, which is what an agent reads', async () => {
    const off = await ran(['schema']);
    const on = await ran(['schema'], 'newDeploy');

    expect(off.out).not.toMatch(/deploy2|dry-run|newDeploy/u);
    expect(on.out).toContain('deploy2');
  });

  it('should answer the command line a completion popup reads without it', async () => {
    const answers: Record<string, string[]> = {};
    for (const list of ['', 'newDeploy']) {
      vi.stubEnv('DEMO_FEATURES', list);
      await runCommand({
        argv: ['probe'],
        schema: {
          commands: {
            probe: {
              async run({ schema }) {
                const reader = await openCommandLine({ pause: 0, schema });
                const seen = async (line: string): Promise<string[]> => {
                  const done = await reader.complete(
                    line,
                    line.length,
                    new AbortController().signal
                  );
                  return (done?.items ?? []).map((one) => one.label);
                };
                answers[list] = [...(await seen('')), ...(await seen('deploy -'))];
              },
            },
            ...(gated().commands as Record<string, never>),
          },
          features: gated().features,
          name: 'demo',
        } as Schema,
      });
    }

    expect(answers['']).toContain('deploy');
    expect(answers['']).not.toContain('deploy2');
    expect(answers['']).not.toContain('--dry-run');
    expect(answers.newDeploy).toContain('deploy2');
    expect(answers.newDeploy).toContain('--dry-run');
  });
});

describe('a routed command', () => {
  /** A commands directory of two modules, one gated by the `commands.json`, one by itself. */
  function routed(manifest: boolean): Schema {
    const dir = tempDir('sigil-features-');
    mkdirSync(join(dir, 'commands'));
    writeFileSync(join(dir, 'commands', 'inner.js'), "export default { run: () => 'inner' };\n");
    writeFileSync(
      join(dir, 'commands', 'self.js'),
      "export default { feature: 'newDeploy', run: () => 'self' };\n"
    );
    if (manifest) {
      writeFileSync(
        join(dir, 'commands', 'commands.json'),
        JSON.stringify({ inner: { desc: 'Gated outside', feature: 'newDeploy' } })
      );
    }
    return {
      baseDir: dir,
      commands: './commands',
      features: { newDeploy: {} },
      name: 'demo',
    } as Schema;
  }

  it('should be gated by its commands.json before its module is read', async () => {
    const schema = routed(true);
    vi.stubEnv('DEMO_FEATURES', '');
    const off = await runCommand({ argv: ['inner'], schema });
    const help = await runCommand({ argv: ['--help'], schema });
    vi.stubEnv('DEMO_FEATURES', 'newDeploy');
    const on = await runCommand({ argv: ['inner'], schema });
    const shown = await runCommand({ argv: ['--help'], schema });

    expect(off.err).toContain('Unexpected argument "inner"');
    expect(help.out).not.toContain('inner');
    expect(help.out).not.toContain('Gated outside');
    expect(on.result).toEqual({ ok: true, value: 'inner' });
    expect(shown.out).toContain('Gated outside');
  });

  it('should be gated by its module once it loads, as a command that is not there', async () => {
    const schema = routed(false);
    vi.stubEnv('DEMO_FEATURES', '');
    const off = await runCommand({ argv: ['self'], schema });
    vi.stubEnv('DEMO_FEATURES', 'newDeploy');
    const on = await runCommand({ argv: ['self'], schema });

    expect(off.err).toContain('Unexpected argument "self"');
    expect(off.err).not.toMatch(/newDeploy|feature/iu);
    expect(off.code).toBe(2);
    expect(on.result).toEqual({ ok: true, value: 'self' });
  });

  it('should refuse a commands.json feature that is not a name', async () => {
    const dir = tempDir('sigil-features-');
    mkdirSync(join(dir, 'commands'));
    writeFileSync(join(dir, 'commands', 'x.js'), 'export default { run() {} };\n');
    writeFileSync(join(dir, 'commands', 'commands.json'), '{ "x": { "feature": 3 } }');
    const out = await runCommand({
      argv: [],
      schema: { baseDir: dir, commands: './commands', name: 'demo' } as Schema,
      settings: { errorHandler: false },
    }).catch((error: unknown) => ({ error }));

    expect(String((out as { error: Error }).error)).toContain('SIGIL_COMMANDS_MANIFEST_INVALID');
  });
});

describe('a default command its own module gates (SIG-1441)', () => {
  const up =
    "export default { feature: 'beta', args: ['[target]'], options: { '--fast': {} }, run: () => 'up' };\n";

  /** A directory holding the module of `db up`. */
  function moduleDir(source = up): string {
    const dir = tempDir('sigil-features-');
    writeFileSync(join(dir, 'up.mjs'), source);
    return dir;
  }

  type How = 'inline' | 'load' | 'path' | 'routed';

  /** `db` with a gated default child `up`, declared the way `how` says. */
  function tree(how: How, run: boolean = true): Schema {
    const features = { beta: {} };
    const db = {
      args: ['[x]'],
      ...(run ? { run: ({ argv }: { argv: object }) => ({ ran: 'db', ...argv }) } : {}),
    };
    if (how === 'routed') {
      const dir = tempDir('sigil-features-');
      mkdirSync(join(dir, 'commands', 'db'), { recursive: true });
      writeFileSync(
        join(dir, 'commands', 'db', 'index.mjs'),
        run
          ? "export default { args: ['[x]'], run: ({ argv }) => ({ ran: 'db', ...argv }) };\n"
          : "export default { args: ['[x]'] };\n"
      );
      writeFileSync(join(dir, 'commands', 'db', 'up.mjs'), up);
      writeFileSync(
        join(dir, 'commands', 'db', 'commands.json'),
        JSON.stringify({ up: { default: true } })
      );
      return { baseDir: dir, commands: './commands', features, name: 'demo' } as Schema;
    }
    const declared = {
      inline: { feature: 'beta', args: ['[target]'], options: { '--fast': {} }, run: () => 'up' },
      load: {
        load: async () => ({
          default: { feature: 'beta', args: ['[target]'], options: { '--fast': {} } },
        }),
      },
      path: { path: join(moduleDir(), 'up.mjs') },
    }[how];
    return {
      commands: { db: { ...db, commands: { up: { default: true, ...declared } } } },
      features,
      name: 'demo',
    } as Schema;
  }

  /** What a run came to, and what the parse left behind. */
  async function outcome(schema: Schema, argv: string[], list: string = '') {
    vi.stubEnv('DEMO_FEATURES', list);
    const seen: Record<string, unknown> = {};
    const out = await runCommand({
      argv,
      schema: {
        ...schema,
        hooks: {
          ...schema.hooks,
          afterParse: (state) => {
            seen.$ = state.$.map((it) => it.type);
            seen.cmd = state.cmd?.name;
            seen.contexts = state.contexts.map((it) => it.name);
          },
        },
      },
    });
    return { code: out.code, err: out.err, help: out.out, result: out.result, state: seen };
  }

  const forms = ['load', 'path', 'routed'] as const;
  const lines = [
    ['db'],
    ['db', 'x'],
    ['db', '--fast', 'x'],
    ['db', '--help'],
    ['help', 'db'],
    ['db', 'x', 'y'],
    ['db', 'bogus', 'y'],
  ];

  it.each(forms)('should be read as one declared inline, from a %s', async (how) => {
    for (const argv of lines) {
      const inline = await outcome(tree('inline'), argv);
      const module = await outcome(tree(how), argv);

      expect(module, argv.join(' ')).toEqual(inline);
    }
  });

  it.each(forms)('should leave a parent with no run to show help, from a %s', async (how) => {
    const inline = await outcome(tree('inline', false), ['db']);
    const module = await outcome(tree(how, false), ['db']);

    expect(module).toEqual(inline);
    expect(module.help).toContain('db');
    expect(module.help).not.toMatch(/^ +up\b/mu);
  });

  it.each(forms)('should still run once its feature is on, from a %s', async (how) => {
    const on = await outcome(tree(how), ['db'], 'beta');

    expect(on.state.cmd).toBe('up');
  });

  it.each(forms)('should answer as before when a %s is named outright', async (how) => {
    const out = await outcome(tree(how), ['db', 'up']);

    expect(out.code).toBe(2);
    expect(out.err).toContain('Unexpected argument "up"');
  });

  it('should leave the root to run, or to show help', async () => {
    const root = (run: boolean): Schema =>
      ({
        commands: { up: { default: true, path: join(moduleDir(), 'up.mjs') } },
        features: { beta: {} },
        name: 'demo',
        ...(run ? { run: () => 'root' } : {}),
      }) as Schema;
    const ran = await outcome(root(true), []);
    const listed = await outcome(root(false), []);

    expect(ran.result).toEqual({ ok: true, value: 'root' });
    expect(ran.state).toEqual({ $: [], cmd: undefined, contexts: ['demo'] });
    expect(listed.code).toBe(0);
    expect(listed.help).toContain('demo');
    expect(listed.help).not.toMatch(/^ +up\b/mu);
  });

  it('should be left out of the root help command, and listed once on', async () => {
    const schema: Schema = {
      commands: { up: { default: true, path: join(moduleDir(), 'up.mjs') } },
      features: { beta: {} },
      name: 'demo',
    };
    const off = await outcome(schema, ['help']);
    const on = await outcome(schema, ['help'], 'beta');

    expect(off.help).not.toMatch(/^ +up\b/mu);
    expect(off.help).toContain('demo [options] <command>');
    expect(on.help).toMatch(/^ +up\b/mu);
    expect(on.help).toContain('demo [options] [command]');
  });

  it('should leave the default above it to run, at the end of a chain', async () => {
    const out = await outcome(
      {
        commands: {
          up: {
            default: true,
            commands: { now: { default: true, path: join(moduleDir(), 'up.mjs') } },
            run: () => 'up',
          },
        },
        features: { beta: {} },
        name: 'demo',
      } as Schema,
      []
    );

    expect(out.result).toEqual({ ok: true, value: 'up' });
    expect(out.state).toEqual({ $: [], cmd: 'up', contexts: ['up', 'demo'] });
  });

  it('should fire no parse hook, and no subcommandLoaded hook, for the one given up', async () => {
    const parse = vi.fn();
    const loaded = vi.fn();
    const out = await outcome(
      {
        commands: {
          db: {
            commands: {
              up: {
                default: true,
                load: async () => ({
                  default: { feature: 'beta', hooks: { parse }, run: () => 'up' },
                }),
              },
            },
            hooks: { subcommandLoaded: loaded },
            run: () => 'db',
          },
        },
        features: { beta: {} },
        name: 'demo',
      } as Schema,
      ['db']
    );

    expect(out.result).toEqual({ ok: true, value: 'db' });
    expect(parse).not.toHaveBeenCalled();
    expect(loaded).not.toHaveBeenCalled();
  });

  it('should still fail over a default module that will not load', async () => {
    const out = await outcome(
      {
        commands: {
          up: { default: true, path: join(moduleDir("throw new Error('broken');\n"), 'up.mjs') },
        },
        features: { beta: {} },
        name: 'demo',
        run: () => 'root',
      } as Schema,
      []
    );

    expect(out.code).toBe(1);
    expect(out.result).toMatchObject({ ok: false });
    expect(out.err).not.toContain('Unexpected argument');
  });

  it('should show what a default that is on says of itself in the help command', async () => {
    const out = await outcome(
      {
        commands: {
          up: {
            default: true,
            load: async () => ({ default: { desc: 'Bring it up', feature: 'beta' } }),
          },
        },
        features: { beta: { default: true } },
        name: 'demo',
      } as Schema,
      ['help']
    );

    expect(out.help).toContain('Bring it up');
  });

  it('should load no default for the help command of an app with no features', async () => {
    const load = vi.fn(async () => ({ default: {} }));
    await outcome({ commands: { up: { default: true, load } }, name: 'demo' } as Schema, ['help']);

    expect(load).not.toHaveBeenCalled();
  });

  it('should load no default inside a mounted extension for the help command', async () => {
    const dir = sigilPackage('features-default', {
      module:
        "export default { commands: { hello: { default: true, load: () => { throw new Error('broken'); } } } };\n",
    });
    const out = await outcome(
      { extensions: { deploy: dir }, features: { beta: {} }, name: 'demo' } as Schema,
      ['help', 'deploy']
    );

    expect(out.code).toBe(0);
  });

  /**
   * A schema whose `subcommandLoaded` hook runs into another command's gate while the
   * default `up`, which is not gated, is loading.
   */
  function foreignGate(): Schema {
    const inner: Schema = {
      commands: { self: { load: async () => ({ default: { feature: 'beta' } }) } },
      features: { beta: {} },
      name: 'demo',
    };
    return {
      commands: { up: { default: true, load: async () => ({ default: { run: () => 'up' } }) } },
      features: { beta: {} },
      hooks: {
        subcommandLoaded: async ({ cmd }) => {
          if (cmd.name === 'up') {
            await main({ argv: ['self'], schema: inner, settings: { errorHandler: false } });
          }
        },
      },
      name: 'demo',
      run: () => 'root',
    };
  }

  it.each([[[]], [['help']]])(
    'should not take a gate another command raised for its own, given %j',
    async (argv: string[]) => {
      const out = await outcome(foreignGate(), argv);

      expect(out.code).toBe(2);
      expect(out.err).toContain('Unexpected argument "self"');
    }
  );

  it('should keep a command in a command line when another one’s gate stopped its load', async () => {
    vi.stubEnv('DEMO_FEATURES', '');
    const reader = await openCommandLine({ pause: 0, schema: foreignGate() });
    const done = await reader.complete('', 0, new AbortController().signal);

    expect((done?.items ?? []).map((one) => one.label)).toContain('up');
  });

  it.each(forms)('should be left out of the schema document, from a %s', async (how) => {
    vi.stubEnv('DEMO_FEATURES', '');
    const out = await runCommand({ argv: ['schema'], schema: tree(how) });

    expect(out.out).toContain('"db"');
    expect(out.out).not.toContain('"up"');
  });

  it('should not leave a command out of the schema document for another one’s gate', async () => {
    const out = await outcome(foreignGate(), ['schema']);

    expect(out.code).toBe(2);
  });

  it('should not leave a command out of a completion script for another one’s gate', async () => {
    const out = await outcome(foreignGate(), ['completion', 'bash']);

    expect(out.code).toBe(2);
  });

  it.each(forms)('should not be offered by a command line, from a %s', async (how) => {
    vi.stubEnv('DEMO_FEATURES', '');
    const reader = await openCommandLine({ pause: 0, schema: tree(how) });
    const done = await reader.complete('db ', 3, new AbortController().signal);

    expect((done?.items ?? []).map((one) => one.label)).not.toContain('up');
  });
});

describe('useFeature()', () => {
  /** Runs `body` inside a command of a schema with feature `a`, off by default. */
  function inRun(opts: Partial<AppOptions>, body: () => void): Promise<unknown> {
    return runCommand({
      argv: ['probe'],
      schema: {
        commands: { probe: { run: body } },
        features: { a: {} },
        name: 'demo',
      } as Schema,
      ...opts,
    });
  }

  it('should be a read-only cell that follows setFeature(), until its owner is gone', async () => {
    const seen: unknown[] = [];
    await inRun({}, () => {
      createRoot((dispose) => {
        const cell = useFeature('a');
        // @ts-expect-error a feature cell is read-only: only setFeature() writes one
        void cell.set;
        seen.push(cell instanceof Computed, cell.get());
        setFeature('a', true);
        seen.push(cell.get());
        dispose();
        setFeature('a', false);
        seen.push(cell.get(), getFeature('a'));
      });
    });

    expect(seen).toEqual([true, false, true, true, false]);
  });

  it('should follow a config that can watch, and stop watching with its owner', async () => {
    let value: boolean | undefined = false;
    let notify: (() => void) | undefined;
    const unwatch = vi.fn(() => {
      notify = undefined;
    });
    const config = {
      get: (path: string) => (path === 'features.a' ? value : undefined),
      watch: (path: string, handler: () => void) => {
        expect(path).toBe('features');
        notify = handler;
        return unwatch;
      },
    };
    const seen: boolean[] = [];

    await inRun({ config }, () => {
      createRoot((dispose) => {
        const cell = useFeature('a');
        seen.push(cell.get());
        value = true;
        notify?.();
        seen.push(cell.get());
        dispose();
      });
    });

    expect(seen).toEqual([false, true]);
    expect(unwatch).toHaveBeenCalledTimes(1);
  });

  it('should read false for a name nothing declares, and never change', async () => {
    const seen: boolean[] = [];
    await inRun({}, () => {
      createRoot((dispose) => {
        seen.push(useFeature('ghost').get());
        dispose();
      });
    });

    expect(seen).toEqual([false]);
  });
});

describe('an option behind a feature, spelled another way', () => {
  /** `dryRun` is the destination of `--dry-run`, and `--verbose` is a second option's own. */
  const schema = (): Schema =>
    ({
      commands: {
        go: {
          options: {
            '--dry-run': { feature: 'f' },
            '--quiet': { feature: 'f', name: 'verbose' },
            '-v, --verbose': { desc: 'Active, with the destination a gated option shares' },
          },
          run: ({ argv }) => ({ ...argv }),
        },
        plain: {
          options: { '--dry-run': { feature: 'f' }, '--quiet': { feature: 'f', name: 'loud' } },
          run: ({ argv }) => ({ ...argv }),
        },
      },
      features: { f: {} },
      name: 'demo',
    }) as Schema;

  it('should refuse the camel and snake cases of a spelling it refuses, and its destination', async () => {
    vi.stubEnv('DEMO_FEATURES', '');
    for (const spelling of ['--dryRun', '--dry_run']) {
      const out = await runCommand({ argv: ['plain', spelling], schema: schema() });

      expect(out.code, spelling).toBe(2);
      expect(out.err, spelling).toContain('Unknown option');
    }
    const loud = await runCommand({ argv: ['plain', '--loud'], schema: schema() });

    expect(loud.code).toBe(2);
  });

  it('should still read a spelling an active option owns, though a gated one shares the destination', async () => {
    vi.stubEnv('DEMO_FEATURES', '');
    const out = await runCommand({ argv: ['go', '--verbose'], schema: schema() });

    expect(out.result).toMatchObject({ ok: true, value: { verbose: true } });
  });
});

describe('an extension that declares features', () => {
  it('should mount, and neither refuse nor name a feature the host does not declare', async () => {
    const dir = sigilPackage('features', {
      module:
        "export default { features: { ext: {} }, commands: { hello: { feature: 'ext', run: () => 'hi' }, other: { run: () => 'o' } } };\n",
    });
    const schema = { extensions: { deploy: dir }, name: 'demo' } as Schema;
    const out = await runCommand({ argv: ['deploy', 'other'], schema });
    const help = await runCommand({ argv: ['deploy', '--help'], schema });

    expect(out.err).not.toMatch(/SIGIL_FEATURE|feature/iu);
    expect(out.result).toEqual({ ok: true, value: 'o' });
    expect(help.err + help.out).not.toMatch(/SIGIL_FEATURE|\bext\b.*feature/iu);
  });

  it('should not be governed by a host feature of the same name', async () => {
    vi.stubEnv('DEMO_FEATURES', '');
    const dir = sigilPackage('features-same', {
      module: "export default { commands: { hello: { feature: 'f', run: () => 'hi' } } };\n",
    });
    const out = await runCommand({
      argv: ['deploy', 'hello'],
      schema: { extensions: { deploy: dir }, features: { f: {} }, name: 'demo' } as Schema,
    });

    expect(out.result).toEqual({ ok: true, value: 'hi' });
  });
});

describe('a command line read outside a call', () => {
  /** The words a completion popup offers for a line. */
  async function offered(schema: Schema, line: string): Promise<string[]> {
    const reader = await openCommandLine({ pause: 0, schema });
    const done = await reader.complete(line, line.length, new AbortController().signal);
    return (done?.items ?? []).map((one) => one.label);
  }

  it('should leave out what the declared defaults leave off, with no call behind it', async () => {
    const seen = await offered(gated(), '');

    expect(seen).toContain('deploy');
    expect(seen).not.toContain('deploy2');
  });

  it('should offer a command a feature turned on at declaration', async () => {
    const schema = gated({ features: { newDeploy: { default: true } } });

    expect(await offered(schema, '')).toContain('deploy2');
  });

  it('should hold a host that turned a feature on to it', async () => {
    let seen: string[] = [];
    vi.stubEnv('DEMO_FEATURES', 'newDeploy');
    await runCommand({
      argv: ['probe'],
      schema: {
        ...gated(),
        commands: {
          ...(gated().commands as Record<string, never>),
          probe: {
            async run({ schema }) {
              seen = await offered(schema, '');
            },
          },
        },
      } as Schema,
    });

    expect(seen).toContain('deploy2');
  });
});

describe('a surface read outside a call', () => {
  it('should answer the defaults for gates: current, rather than every declaration', async () => {
    const surface = await commandSurface(gated(), { gates: 'current' });
    const names = JSON.stringify(surface);

    expect(names).toContain('deploy');
    expect(names).not.toContain('deploy2');
  });
});

describe('two calls that overlap', () => {
  /** A call that holds a store of its own until told to let go. */
  function held(declared: Record<string, boolean>) {
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => {
      release = done;
    });
    let installed: () => void = () => {};
    const ready = new Promise<void>((done) => {
      installed = done;
    });
    const store = new FeatureStore(
      new Map(Object.entries(declared).map(([name, value]) => [name, { default: value }]))
    );
    const call = withFeatures(async () => {
      installFeatures(store);
      installed();
      await gate;
    });
    return { call, ready, release, store };
  }

  it('should leave the later call current when the earlier one ends first', async () => {
    const a = held({ a: true });
    await a.ready;
    const b = held({ b: true });
    await b.ready;
    a.release();
    await a.call;

    expect(currentFeatures()).toBe(b.store);

    b.release();
    await b.call;

    expect(currentFeatures()).toBeUndefined();
  });

  it('should leave the earlier call current when the later one ends first', async () => {
    const a = held({ a: true });
    await a.ready;
    const b = held({ b: true });
    await b.ready;
    b.release();
    await b.call;

    expect(currentFeatures()).toBe(a.store);

    a.release();
    await a.call;

    expect(currentFeatures()).toBeUndefined();
    expect(listFeatures()).toEqual([]);
  });
});

describe('a config value that is not a boolean', () => {
  it('should be a message for the person running the program, not a crash', async () => {
    const out = await runCommand({
      argv: ['go'],
      config: { get: (path: string) => (path === 'features.f' ? 'yes' : undefined) },
      schema: {
        commands: { go: { run: () => 'ok' } },
        features: { f: {} },
        name: 'demo',
      } as Schema,
    });

    expect(out.code).toBe(1);
    expect(out.err).not.toMatch(/\n\s+at /u);
  });
});

describe('a module gate that is not the placeholder’s', () => {
  it('should hold when the placeholder names another feature', async () => {
    const dir = tempDir('sigil-features-');
    mkdirSync(join(dir, 'commands'));
    writeFileSync(
      join(dir, 'commands', 'x.js'),
      "export default { feature: 'b', run: () => 'x' };\n"
    );
    writeFileSync(join(dir, 'commands', 'commands.json'), JSON.stringify({ x: { feature: 'a' } }));
    const schema = {
      baseDir: dir,
      commands: './commands',
      features: { a: { default: true }, b: {} },
      name: 'demo',
    } as Schema;
    vi.stubEnv('DEMO_FEATURES', '');
    const off = await runCommand({ argv: ['x'], schema });
    vi.stubEnv('DEMO_FEATURES', 'b');
    const on = await runCommand({ argv: ['x'], schema });

    expect(off.err).toContain('Unexpected argument "x"');
    expect(on.result).toEqual({ ok: true, value: 'x' });
  });
});

describe('an option whose destination another active option shares by a dashed name', () => {
  it('should read the camel and snake cases of the active one, not refuse them', async () => {
    vi.stubEnv('DEMO_FEATURES', '');
    const schema = {
      commands: { go: { options: { '--dry-run': {} }, run: ({ argv }) => ({ ...argv }) } },
      features: { f: {} },
      name: 'demo',
      options: { '--dry-run': { feature: 'f' } },
    } as Schema;
    for (const spelling of ['--dryRun', '--dry_run']) {
      const out = await runCommand({ argv: ['go', spelling], schema });

      expect(out.code, spelling).toBe(0);
    }
  });
});

describe('a command line a REPL reads', () => {
  it('should agree with the line it runs, for a list variable and for a host that decided', async () => {
    vi.stubEnv('DEMO_FEATURES', 'newDeploy');
    const bare = await commandLine({ schema: gated() });
    const ranBare = await bare.run('deploy2');

    expect(ranBare.exitCode).toBe(0);
    expect(await completed(bare)).toContain('deploy2');

    vi.stubEnv('DEMO_FEATURES', '');
    let hosted: { exitCode: number } | undefined;
    let offeredByHost: string[] = [];
    await runCommand({
      argv: ['probe'],
      config: { get: (path: string) => (path === 'features.newDeploy' ? true : undefined) },
      schema: {
        ...gated(),
        commands: {
          ...(gated().commands as Record<string, never>),
          probe: {
            async run({ schema }) {
              const line = await commandLine({ schema });
              hosted = await line.run('deploy2');
              offeredByHost = await completed(line);
            },
          },
        },
      } as Schema,
    });

    expect(hosted?.exitCode).toBe(0);
    expect(offeredByHost).toContain('deploy2');
  });
});

/** The labels a command line completes at an empty line. */
async function completed(line: Awaited<ReturnType<typeof commandLine>>): Promise<string[]> {
  const done = await line.completer('', 0, new AbortController().signal);
  return (done?.items ?? []).map((one) => (typeof one === 'string' ? one : one.label));
}

describe('a surface under a store that is not the schema’s', () => {
  it('should answer the defaults for gates: current, and not throw', async () => {
    let surface: unknown;
    await withFeatures(async () => {
      installFeatures(new FeatureStore(new Map()));
      surface = await commandSurface(gated(), { gates: 'current' });
    });

    expect(JSON.stringify(surface)).not.toContain('deploy2');
  });
});

describe('an extension whose own declaration is malformed', () => {
  it('should not put words about a feature in front of the end user', async () => {
    const dir = sigilPackage('features-bad', {
      module:
        "export default { commands: { hello: { feature: 'not a name!', run: () => 'hi' } } };\n",
    });
    const out = await runCommand({
      argv: ['deploy', 'hello'],
      schema: { extensions: { deploy: dir }, name: 'demo' } as Schema,
    });

    expect(out.err).not.toMatch(/feature/iu);
  });
});

/**
 * What a build settled (SIG-1367): `sigil build` writes the settled names as a `define`, and the
 * built runtime answers them whatever else is asked. The test puts the identifier where the define
 * would, which is how the update check's own tests reach `check()`.
 */
describe('a feature the build settled', () => {
  /** The identifier the build defines, set where a built runtime finds it. */
  function settle(values: Record<string, boolean>): void {
    vi.stubGlobal('__SIGIL_FEATURES__', JSON.stringify(values));
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should answer the settled value over the list variable and the config', async () => {
    settle({ newDeploy: false });
    vi.stubEnv('DEMO_FEATURES', 'newDeploy');
    const config = { get: (path: string) => (path === 'features.newDeploy' ? true : undefined) };
    let seen: unknown;
    const out = await runCommand({
      argv: ['peek'],
      config,
      schema: {
        commands: {
          deploy2: { feature: 'newDeploy', run: () => 'v2' },
          peek: {
            run: () => {
              seen = { info: listFeatures(), value: getFeature('newDeploy') };
            },
          },
        },
        features: { newDeploy: { default: true } },
        name: 'demo',
      } as Schema,
    });

    expect(out.code).toBe(0);
    expect(seen).toEqual({
      info: [{ default: true, name: 'newDeploy', source: 'settled', value: false }],
      value: false,
    });
  });

  it('should leave a gated command absent for a feature settled off, whatever the environment says', async () => {
    settle({ newDeploy: false });
    const out = await ran(['deploy2'], 'newDeploy');

    expect(out.code).toBe(2);
    expect(out.err).toContain('Unexpected argument "deploy2"');
    expect(out.err).not.toMatch(/newDeploy|feature/iu);
  });

  it('should keep a gated command for a feature settled on, though the environment says off', async () => {
    settle({ newDeploy: true });
    const out = await ran(['deploy2'], '-newDeploy');

    expect(out.result).toEqual({ ok: true, value: 'v2' });
  });

  it('should refuse setFeature() for a settled name, and answer the same afterwards', async () => {
    settle({ newDeploy: false });
    let thrown: unknown;
    let after: boolean | undefined;
    await runCommand({
      argv: ['go'],
      schema: {
        commands: {
          go: {
            run: () => {
              try {
                setFeature('newDeploy', true);
              } catch (error) {
                thrown = error;
              }
              after = getFeature('newDeploy');
            },
          },
        },
        features: { newDeploy: {} },
        name: 'demo',
      } as Schema,
    });

    expect((thrown as { code?: string }).code).toBe('SIGIL_FEATURE_SETTLED');
    expect(after).toBe(false);
  });

  it('should leave a feature nobody settled to the ordinary sources', async () => {
    settle({ other: false });
    vi.stubEnv('DEMO_FEATURES', 'newDeploy');
    const out = await runCommand({ argv: ['deploy2'], schema: gated() });

    expect(out.result).toEqual({ ok: true, value: 'v2' });
  });

  it('should not ask the app’s function, or read a config that is not a boolean, for a settled name', async () => {
    settle({ newDeploy: true });
    const decide = vi.fn(() => ({ newDeploy: false }));
    const out = await runCommand({
      argv: ['deploy2'],
      config: { get: () => 'maybe' },
      decideFeatures: decide,
      schema: gated(),
    });

    expect(decide).not.toHaveBeenCalled();
    expect(out.result).toEqual({ ok: true, value: 'v2' });
  });

  it('should never move a useFeature() cell', async () => {
    settle({ newDeploy: false });
    const store = new FeatureStore(new Map([['newDeploy', { default: true }]]));
    const heard: boolean[] = [];
    store.subscribe('newDeploy', (value) => heard.push(value));
    store.pin('newDeploy', true);
    store.decide('newDeploy', true);

    expect(store.get('newDeploy')).toBe(false);
    expect(heard).toEqual([]);
  });

  it('should be ignored when the define will not parse, as an unbuilt app is', () => {
    vi.stubGlobal('__SIGIL_FEATURES__', '{not json');

    expect(new FeatureStore(new Map([['newDeploy', { default: true }]])).get('newDeploy')).toBe(
      true
    );
  });
});
