import { openCommandLine } from '../../src/completion/command-line.js';
import { getFeature, listFeatures, setFeature } from '../../src/index.js';
import { createRoot, useFeature } from '../../src/renderer/index.js';
import { Computed } from '../../src/signals/index.js';
import { runCommand } from '../../src/testing/command.js';
import type { AppOptions, Schema } from '../../src/types.js';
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
    const out = await ran(['deploy2'], 'new-deploy');

    expect(out.err).toContain('Unexpected argument "deploy2"');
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
    vi.stubEnv('DEMO_FEATURES', 'newDeploy');
    const named = await runCommand({
      argv: ['deploy2'],
      schema: gated({ settings: { featuresEnv: 'ACME_FLAGS' } }),
    });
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
