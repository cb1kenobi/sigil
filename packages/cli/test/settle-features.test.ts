import {
  checkSettled,
  discoverApp,
  readDeclaredFeatures,
  readSettled,
  settleTree,
  type ResolvedCommand,
} from '../src/build/index.ts';
import { run } from '../src/index.js';
import { linkedFixture } from './copy-fixture.ts';
import { tempDir } from './temp.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Settling features at build time (SIG-1367): `"features"` in `sigil.json` and `--features` over
 * it, what a build leaves out of the baked tree, and what the built runtime answers.
 * "A build settles a feature" under "Features" in `packages/sigil/src/parser/AGENTS.md` records
 * the decisions.
 */

const fixture = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'discover',
  'settled-feature'
);

/** Runs the toolchain with both streams captured, as `build-command.test.ts` does. */
async function sigil(...argv: string[]) {
  const chunks: Record<'err' | 'out', string[]> = { err: [], out: [] };
  const spies: { mockRestore: () => void }[] = (['stdout', 'stderr'] as const).map((stream) =>
    vi.spyOn(process[stream], 'write').mockImplementation(((chunk: string | Uint8Array) => {
      chunks[stream === 'stdout' ? 'out' : 'err'].push(chunk.toString());
      return true;
    }) as typeof process.stdout.write)
  );

  for (const level of ['error', 'warn'] as const) {
    spies.push(
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        chunks.err.push(args.map(String).join(' '));
      })
    );
  }

  try {
    await run(argv);
  } finally {
    for (const spy of spies) {
      spy.mockRestore();
    }
  }

  return { err: chunks.err.join(''), out: chunks.out.join('') };
}

/** Every file the build wrote that is code, joined: the bundle's chunks and its entry. */
function bundled(dir: string): string {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.mjs'))
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf-8'))
    .join('');
}

/** The name of every file a build wrote under `dir`, which a chunk's content hash is part of. */
function written(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);
}

/** Runs a built or an unbuilt app with the list variable the schema's `name` makes. */
function spawn(file: string, argv: string[], features?: string) {
  const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
    cwd: tmpdir(),
    encoding: 'utf-8',
    env: { ...process.env, SETTLEAPP_FEATURES: features ?? '' },
  });

  return { status, stderr, stdout };
}

describe('sigil build, settling features', () => {
  let exitCode: typeof process.exitCode;
  let out: string;
  let app: string;

  beforeEach(() => {
    exitCode = process.exitCode;
    out = tempDir('sigil-settle-out-');
    app = linkedFixture(fixture, 'sigil-settle-app-');
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.restoreAllMocks();
  });

  /** Builds the app, with a `sigil.json` holding `features` where there is one. */
  async function build(features?: unknown, ...flags: string[]) {
    if (features !== undefined) {
      writeFileSync(join(app, 'sigil.json'), JSON.stringify({ features }));
    }

    return sigil('build', app, '--out', out, '--no-sourcemap', ...flags);
  }

  it('should leave a command settled off out of the bundle, and refuse it whatever the environment says', async () => {
    const control = await build();
    const controlCode = bundled(out);

    expect(process.exitCode).toBeFalsy();
    expect(control.err).not.toContain('Settled');
    // the control: without settling, the module behind the gate is in the bundle
    expect(controlCode).toContain('SETTLED_OFF_MODULE_MARKER');
    expect(written(out).some((name) => name.startsWith('secret-'))).toBe(true);

    const { err } = await build({ zqBeta: false });

    expect(process.exitCode).toBeFalsy();
    expect(err).toContain('Settled zqBeta off, leaving out 1 command.');
    expect(bundled(out)).not.toContain('SETTLED_OFF_MODULE_MARKER');
    expect(written(out).some((name) => name.startsWith('secret-'))).toBe(false);
    // and the command's neighbour is still a chunk, so the check above is a check
    expect(written(out).some((name) => name.startsWith('open-'))).toBe(true);

    const built = join(out, 'settled-feature.mjs');

    // the list variable turns it on for the source app and not for the build
    expect(spawn(join(app, 'dev.ts'), ['secret'], 'zqBeta').stdout).toContain('secret ran');
    for (const features of ['', 'zqBeta']) {
      const ran = spawn(built, ['secret'], features);

      expect(ran.stderr, features).toContain('Unexpected argument "secret"');
      expect(ran.stdout).toBe('');
    }
    // help is what the unsettled build's is, less the command
    const help = spawn(built, ['--help'], 'zqBeta');

    expect(help.status).toBe(0);
    expect(help.stdout).toContain('open');
    expect(help.stdout).not.toMatch(/secret|zqBeta/u);
  }, 60_000);

  it('should drop the gate of a command settled on, though the environment says off', async () => {
    const { err } = await build({ zqBeta: true });

    expect(process.exitCode).toBeFalsy();
    expect(err).toContain('Settled zqBeta on.');

    const built = join(out, 'settled-feature.mjs');

    expect(bundled(out)).toContain('SETTLED_OFF_MODULE_MARKER');
    expect(spawn(built, ['secret'], '-zqBeta').stdout).toBe(
      'SETTLED_OFF_MODULE_MARKER secret ran\n'
    );
    // the source app, with the same list, has it off
    expect(spawn(join(app, 'dev.ts'), ['secret'], '-zqBeta').stderr).toContain(
      'Unexpected argument "secret"'
    );
  }, 60_000);

  it('should answer a settled feature to a read inside a module, and leave an unsettled one to the environment', async () => {
    await build({ zqBeta: false });

    const built = join(out, 'settled-feature.mjs');
    const settled = spawn(built, ['open'], 'zqBeta,zqTurbo');

    expect(settled.status, settled.stderr).toBe(0);
    // zqBeta is settled off against the list variable, and zqTurbo is nobody's but the environment's
    expect(settled.stdout).toBe('open ran turbo=false beta=false turboFeature=true\n');
    expect(spawn(built, ['open', '--turbo'], 'zqTurbo').stdout).toBe(
      'open ran turbo=true beta=false turboFeature=true\n'
    );
    // an option behind the feature that was left to the environment is refused while it is off
    expect(spawn(built, ['open', '--turbo'], '').stderr).toContain('Unknown option "--turbo"');
  }, 60_000);

  it('should merge --features over sigil.json name by name, the flag winning', async () => {
    const { err } = await build(
      { zqBeta: false, zqTurbo: true },
      '--features',
      'zqBeta',
      '--features',
      '-zqTurbo'
    );

    expect(process.exitCode).toBeFalsy();
    expect(err).toContain('Settled zqBeta on, zqTurbo off.');

    const built = join(out, 'settled-feature.mjs');

    expect(spawn(built, ['secret'], '-zqBeta').stdout).toContain('secret ran');
    expect(spawn(built, ['open', '--turbo'], 'zqTurbo').stderr).toContain(
      'Unknown option "--turbo"'
    );
  }, 60_000);

  it('should settle from the flag alone, with no sigil.json', async () => {
    await build(undefined, '--features', 'zqBeta,-zqTurbo');

    expect(process.exitCode).toBeFalsy();
    expect(spawn(join(out, 'settled-feature.mjs'), ['secret']).stdout).toContain('secret ran');
    // `-zqTurbo` is settled off, so the module reads it off though the environment says on
    expect(spawn(join(out, 'settled-feature.mjs'), ['open'], 'zqTurbo').stdout).toContain(
      'turboFeature=false'
    );
  }, 60_000);

  it('should refuse a gate only the module declares when it is settled off, and say where to put it', async () => {
    const gated = linkedFixture(
      join(dirname(fixture), 'placeholder-feature'),
      'sigil-settle-module-gate-'
    );
    writeFileSync(join(gated, 'sigil.json'), JSON.stringify({ features: { beta: false } }));

    const { err } = await sigil('build', gated, '--out', out, '--no-sourcemap');

    // SIG-1368: the build deletes a declaration a feature settled off, and a module cannot be deleted
    // from inside itself, so the gate a module alone declares is refused rather than left in
    expect(process.exitCode).toBe(1);
    // a diagnostic names the file as the app spells it, with `/` on every platform
    expect(err).toContain('src/commands/late.js:1:16: error');
    expect(err).toContain('"beta", which is settled off');
    expect(err).toContain('declare the gate on the placeholder or in the `commands.json` entry');
    expect(existsSync(join(out, 'placeholder-feature.mjs'))).toBe(false);
  }, 60_000);

  it('should leave a gate only the module declares to the settled value when it is settled on', async () => {
    const gated = linkedFixture(
      join(dirname(fixture), 'placeholder-feature'),
      'sigil-settle-module-gate-on-'
    );
    writeFileSync(join(gated, 'sigil.json'), JSON.stringify({ features: { beta: true } }));

    const { err } = await sigil('build', gated, '--out', out, '--no-sourcemap');
    const built = join(out, 'placeholder-feature.mjs');
    const env = { ...process.env, FEATAPP_FEATURES: '-beta' };
    const ask = (argv: string[]) =>
      spawnSync(process.execPath, [built, ...argv], { cwd: tmpdir(), encoding: 'utf-8', env });

    expect(process.exitCode).toBeFalsy();
    // the build says what it cannot settle: the gate is where the module is read, after argv matched
    expect(err).toContain('"feature" gates this command only once its module is loaded');
    // settled on, so the environment's `-beta` is not asked, and the module's gate is the answer
    expect(ask(['ship']).stdout).toBe('ship ran\n');
    expect(ask(['late']).stdout).toBe('late ran\n');
    expect(ask(['plain']).stdout).toBe('plain ran\n');
  }, 60_000);

  it('should fail on a settled name the schema does not declare, and write nothing', async () => {
    const { err } = await build({ zqBetaa: false });

    expect(process.exitCode).toBe(1);
    expect(err).toContain('"features" in sigil.json settles "zqBetaa"');
    expect(err).toContain('the schema declares "zqBeta", "zqTurbo"');
    expect(existsSync(join(out, 'settled-feature.mjs'))).toBe(false);
  }, 60_000);

  it('should fail on a flag naming nothing declared, and on a flag that is not a name', async () => {
    const named = await build(undefined, '--features', '-nothing');

    expect(process.exitCode).toBe(1);
    expect(named.err).toContain('--features settles "nothing"');

    process.exitCode = undefined;
    const spelled = await build(undefined, '--features', 'two words');

    expect(process.exitCode).toBe(1);
    expect(spelled.err).toContain('--features: "two words" is not a feature name');
  }, 60_000);

  it('should refuse a value that is not true or false, and a name that is not one', async () => {
    const value = await build({ zqBeta: 'no' });

    expect(process.exitCode).toBe(1);
    expect(value.err).toContain('sigil.json: "features.zqBeta" must be true or false');

    process.exitCode = undefined;
    const shape = await build(['zqBeta']);

    expect(process.exitCode).toBe(1);
    expect(shape.err).toContain('sigil.json: "features" must be an object');

    process.exitCode = undefined;
    const name = await build({ 'no-way': true });

    expect(process.exitCode).toBe(1);
    expect(name.err).toContain('"no-way", which is not a feature name');
  }, 60_000);

  it('should be reported by sigil check, which reads the file and not a flag', async () => {
    writeFileSync(join(app, 'sigil.json'), JSON.stringify({ features: { zqBetaa: false } }));
    const { err } = await sigil('check', app);

    expect(process.exitCode).toBe(1);
    expect(err).toContain('"features" in sigil.json settles "zqBetaa"');

    process.exitCode = undefined;
    writeFileSync(join(app, 'sigil.json'), JSON.stringify({ features: { zqBeta: false } }));
    const clean = await sigil('check', app);

    expect(clean.err).not.toContain('settles');
    expect(process.exitCode).toBeFalsy();
  }, 60_000);
});

describe('settleTree', () => {
  const command = (name: string, over: Partial<ResolvedCommand> = {}): ResolvedCommand => ({
    commands: [],
    kind: 'module',
    name,
    ...over,
  });

  it('should delete a command settled off with its subtree, and drop the gate of one settled on', () => {
    const tree = [
      command('off', {
        commands: [command('inner', { module: '/a/inner.js' })],
        feature: 'a',
        module: '/a/off.js',
      }),
      command('on', {
        commands: [command('child', { feature: 'b', module: '/a/child.js' })],
        feature: 'c',
        module: '/a/on.js',
      }),
      command('open', { feature: 'free' }),
    ];

    expect(
      settleTree(
        tree,
        new Map([
          ['a', false],
          ['b', false],
          ['c', true],
        ])
      )
    ).toEqual([command('on', { module: '/a/on.js' }), command('open', { feature: 'free' })]);
  });

  it('should hand back the tree itself when nothing is settled', () => {
    const tree = [command('a', { feature: 'x' })];

    expect(settleTree(tree, new Map())).toBe(tree);
  });
});

describe('readSettled', () => {
  it('should read several flags as one list, the last mention winning, over the file', () => {
    const { from, values } = readSettled({ a: true, b: false }, ['b, -a', 'c,-c,d']);

    expect([...values]).toEqual([
      ['a', false],
      ['b', true],
      ['c', false],
      ['d', true],
    ]);
    expect([...from]).toEqual([
      ['a', 'flag'],
      ['b', 'flag'],
      ['c', 'flag'],
      ['d', 'flag'],
    ]);
    expect(readSettled({ a: true }, undefined).from.get('a')).toBe('file');
  });

  it('should check nothing when nothing is settled, and ask for the schema only when something is', () => {
    const asked = vi.fn(() => ({ names: [] as string[] }));

    expect(
      checkSettled(readSettled(undefined, undefined), asked, { config: '', schema: '' })
    ).toEqual([]);
    expect(asked).not.toHaveBeenCalled();

    checkSettled(readSettled({ a: true }, undefined), asked, { config: '', schema: '' });

    expect(asked).toHaveBeenCalledTimes(1);
  });
});

describe('readDeclaredFeatures', () => {
  /** An app whose schema module is `source`, as far as the discovery is concerned. */
  function declared(source: string) {
    const root = tempDir('sigil-declared-features-');

    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({
        name: 'declared',
        type: 'module',
        main: 'index.js',
        dependencies: { '@ttylabs/sigil': '*' },
      })
    );
    writeFileSync(join(root, 'index.js'), source);

    return readDeclaredFeatures(discoverApp(root));
  }

  it('should read the names a literal declares', () => {
    expect(
      declared('export default { name: "a", features: { x: {}, y: { desc: "z" } } };')
    ).toEqual({ names: ['x', 'y'] });
  });

  it('should say there are none when no schema declares any', () => {
    expect(declared('export default { name: "a", commands: {} };')).toEqual({ names: [] });
  });

  it.each([
    [
      'a spread that may carry them',
      'import more from "./more.js"; export default { name: "a", commands: {}, ...more };',
      'may carry `features`',
    ],
    [
      'a block that is not a literal',
      'const f = make(); export default { name: "a", features: f };',
      'is not an object literal',
    ],
    [
      'a spread inside the block',
      'import more from "./more.js"; export default { name: "a", features: { ...more } };',
      'spread or a computed key',
    ],
    [
      'a computed name inside the block',
      'const k = "x"; export default { name: "a", features: { [k]: {} } };',
      'spread or a computed key',
    ],
    [
      'two schemas that declare them',
      'export const schema = { name: "a", features: { x: {} } }; export default { name: "b", features: { y: {} } };',
      'schemas in this module',
    ],
  ])('should refuse to guess from %s', (_label, source, message) => {
    const read = declared(source);

    expect(read).toMatchObject({ unreadable: true });
    expect('diagnostic' in read && read.diagnostic.message).toContain(message);
  });

  it('should not count a command a map holds as a second schema (SIG-1537)', () => {
    const read = declared(
      'const a = { features: { x: {} } }; export default wrap({ name: "b", features: { y: {} }, commands: { a } }, 1);'
    );

    expect(read).toEqual({ names: ['y'] });
  });
});
