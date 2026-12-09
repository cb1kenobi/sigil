import { mountExtension } from '../../src/extensions/extension.js';
import { installedExtensions } from '../../src/extensions/index.js';
import { readExtension } from '../../src/extensions/manifest.js';
import { runProgram } from '../../src/extensions/spawn.js';
import { runCommand } from '../../src/testing/command.js';
import type { Schema } from '../../src/types.js';
import { UsageError } from '../../src/util/usage-error.js';
import { sigilPackage, tree } from './fixtures.js';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * An extension that is declared, is not there, and is named by argv.
 *
 * The mount leaves what it cannot read out of the tree and records why, so the parser
 * has never heard of the name -- and `host missing hi` was `Unexpected argument
 * "missing"`, exit 2: a usage error about a word the person could read in their own
 * configuration, with the reason nowhere. Asked at the one place that error is thrown.
 */

/** A host with an app command and an argument-less root, so a stray word has nowhere to go. */
function host(extensions: Schema['extensions'], extra: Partial<Schema> = {}): Schema {
  return {
    commands: { build: { desc: 'The host’s own', run() {} } },
    extensions,
    name: 'host',
    ...extra,
  };
}

describe('naming an extension that is not there', () => {
  it('should name a declared path that does not exist, and say why', async () => {
    const dir = tree('missing-declared', {});

    const ran = await runCommand({
      argv: ['missing', 'hi'],
      schema: host({ missing: join(dir, 'missing') }),
    });

    expect(ran.err).toMatch(/^Error: The "missing" extension cannot be used: .*was not found at /u);
    expect(ran.err).not.toMatch(/Unexpected argument/u);
    expect(ran.code).toBe(1);
  });

  it('should name an installed record whose files were deleted', async () => {
    const dir = tree('missing-installed', {
      'deploy/extension.json': { format: 1, path: '1.0.0' },
      'deploy/1.0.0/package.json': { name: 'deploy', version: '1.0.0' },
    });
    rmSync(join(dir, 'deploy', '1.0.0'), { recursive: true });

    const ran = await runCommand({
      argv: ['deploy', 'hi'],
      schema: host(installedExtensions(dir)),
    });

    expect(ran.err).toMatch(/The "deploy" extension cannot be used: .*was not found at /u);
    expect(ran.code).toBe(1);
  });

  it('should be an ExtensionError, which is a report and not a UsageError', async () => {
    const dir = tree('missing-class', {});

    const { code, error } = await runCommand({
      argv: ['missing'],
      schema: host({ missing: join(dir, 'missing') }),
    });

    expect(error).toMatchObject({
      code: 'extension-unusable',
      exitCode: 1,
      name: 'ExtensionError',
    });
    expect(error).not.toBeInstanceOf(UsageError);
    expect(code).toBe(1);
  });

  it('should say the reason the mount recorded, for a manifest that does not parse', async () => {
    const dir = tree('missing-reason', { 'broken/package.json': '{' });

    const ran = await runCommand({
      argv: ['broken'],
      schema: host({ broken: join(dir, 'broken') }),
    });

    expect(ran.err).toMatch(/The "broken" extension cannot be used: /u);
    expect(ran.err).not.toMatch(/Unexpected argument/u);
  });

  it('should leave a word that is not an extension the usage error it was, with its suggestion', async () => {
    const dir = tree('missing-other', {});

    const { code, error } = await runCommand({
      argv: ['buidl'],
      schema: host({ missing: join(dir, 'missing') }),
    });

    expect(error).toBeInstanceOf(UsageError);
    expect((error as Error).message).toBe('Unexpected argument "buidl". Did you mean "build"?');
    expect(code).toBe(2);
  });

  it('should leave a positional argument its value, since nothing is unexpected then', async () => {
    const dir = tree('missing-arg', {});
    const seen: unknown[] = [];

    const ran = await runCommand({
      argv: ['missing'],
      schema: {
        args: [{ name: '[who]' }],
        extensions: { missing: join(dir, 'missing') },
        name: 'host',
        run({ argv }) {
          seen.push(argv.who);
        },
      },
    });

    expect(seen).toStrictEqual(['missing']);
    expect(ran.code).toBe(0);
  });

  it('should leave it to allowUnexpectedArguments, which asked for no such error', async () => {
    const dir = tree('missing-allowed', {});

    const ran = await runCommand({
      argv: ['missing'],
      schema: host(
        { missing: join(dir, 'missing') },
        { settings: { allowUnexpectedArguments: true } }
      ),
    });

    expect(ran.code).toBe(0);
  });

  it('should be asked of the innermost command, where commands resolve', async () => {
    const dir = tree('missing-nested', {});
    const schema: Schema = host(
      {},
      {
        commands: {
          sub: {
            commands: { ok: { run() {} } },
            extensions: { missing: join(dir, 'missing') },
            run() {},
          },
        },
      }
    );

    const inside = await runCommand({ argv: ['sub', 'missing'], schema });
    const outside = await runCommand({ argv: ['missing'], schema });

    expect(inside.err).toMatch(/The "missing" extension cannot be used: /u);
    expect(inside.code).toBe(1);
    // declared by `sub`, so the root has never heard of it, and says what it always did
    expect(outside.err).toMatch(/Unexpected argument "missing"/u);
    expect(outside.code).toBe(2);
  });

  it('should echo the recorded reason inert, with no control character in it', async () => {
    const dir = tree('missing-escaped', {});

    const { error } = await runCommand({
      argv: ['missing'],
      schema: host({ missing: join(dir, 'gone\u001b]0;PWNED\u0007') }),
    });

    expect((error as Error).message).toMatch(/was not found at .*gone\\x1B\]0;PWNED\\x07/u);
    expect((error as Error).message).not.toMatch(/\p{Cc}/u);
  });
});

describe('an extension that goes away between the mount and the run', () => {
  it('should be an ExtensionError naming it, when the executable was removed before it was spawned', async () => {
    const dir = tree('vanished-executable', { tool: '#!/bin/sh\n' });
    const info = readExtension('tool', { path: join(dir, 'tool') });
    rmSync(join(dir, 'tool'));

    const thrown = await runProgram(info, []).catch((err: unknown) => err);

    expect(thrown).toMatchObject({ code: 'extension-unusable', name: 'ExtensionError' });
    expect((thrown as Error).message).toMatch(
      /The "tool" extension could not be started: .*ENOENT/u
    );
  });

  it('should be an ExtensionError naming it, when the module was removed before it was loaded', async () => {
    const dir = sigilPackage('vanished-module');
    const { command } = mountExtension('deploy', { path: dir });
    rmSync(join(dir, 'extension.mjs'));

    const thrown = await command.load!().catch((err: unknown) => err);

    expect(thrown).toMatchObject({ code: 'extension-unusable', name: 'ExtensionError' });
    expect((thrown as Error).message).toMatch(
      /The "deploy" extension could not be loaded from .*extension\.mjs: /u
    );
  });
});
