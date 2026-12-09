import { completionSpec, type CompletionSpec } from '../../src/completion/spec.js';
import { parse } from '../../src/parser/parse.js';
import type { Schema } from '../../src/types.js';
import { recorded, sigilPackage, tree } from './fixtures.js';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

let counter = 0;

/** A key nothing else in this process records under. */
function key(): string {
  counter += 1;
  return `sigilExtensionCompletionTest${counter}`;
}

/** The spec for a host that declares one command of its own and mounts what it is given. */
async function spec(extensions: Schema['extensions']): Promise<CompletionSpec> {
  const state = await parse({
    argv: [],
    env: {},
    schema: {
      commands: { build: { desc: 'The host’s own', run() {} } },
      extensions,
      name: 'host',
    },
  });
  return await completionSpec(state);
}

/** What the root of a spec offers as subcommands, by name. */
function offered(found: CompletionSpec): string[] {
  return found.commands.find((cmd) => cmd.path.length === 0)!.subcommands.map((sub) => sub.name);
}

describe('the completion script and mounted extensions', () => {
  it('should list a sigil extension by name and description without importing it', async () => {
    const imports = key();
    const dir = sigilPackage('lists', {
      description: 'Deploy things',
      module: `(globalThis.${imports} ??= []).push('imported'); export default { commands: { up: { run() {} } } };`,
    });

    const found = await spec({ deploy: dir });

    expect(offered(found)).toContain('deploy');
    expect(
      found.commands
        .find((cmd) => cmd.path.length === 0)!
        .subcommands.find((s) => s.name === 'deploy')?.desc
    ).toBe('Deploy things');
    expect(recorded(imports)).toStrictEqual([]);
  });

  it('should not read what a sigil extension declares, so nothing under it is offered', async () => {
    const dir = sigilPackage('shallow', {
      module: 'export default { commands: { up: { run() {} } } };',
    });

    const found = await spec({ deploy: dir });

    expect(found.commands.map((cmd) => cmd.path.join(' '))).not.toContain('deploy up');
    expect(found.commands.map((cmd) => cmd.path.join(' '))).toContain('deploy');
  });

  it('should stay a leaf when an earlier parse in the process had loaded the extension', async () => {
    const dir = sigilPackage('loaded', {
      module:
        "export default { options: { '--target [t]': 'where' }, commands: { up: { run() {} }, down: { run() {} } } };",
    });

    const state = await parse({
      argv: ['deploy', 'up'],
      env: {},
      schema: { extensions: { deploy: dir }, name: 'host' },
    });
    const found = await completionSpec(state);

    expect(found.commands.map((cmd) => cmd.path.join(' '))).not.toContain('deploy up');
    expect(
      found.commands.find((cmd) => cmd.path.join(' ') === 'deploy')?.options
    ).not.toContainEqual(
      expect.objectContaining({ spellings: expect.arrayContaining(['--target']) })
    );
  });

  it('should build the script when a sigil extension is broken, rather than throw', async () => {
    const imports = key();
    const dir = sigilPackage('broken', {
      module: `(globalThis.${imports} ??= []).push('imported'); throw new Error('boom');`,
    });

    const found = await spec({ deploy: dir });

    expect(offered(found)).toContain('deploy');
    expect(offered(found)).toContain('build');
    expect(recorded(imports)).toStrictEqual([]);
  });

  it('should leave out a sigil extension whose declaration hides it', async () => {
    const dir = sigilPackage('hidden');

    const found = await spec({ deploy: { hidden: true, path: dir } });

    expect(offered(found)).not.toContain('deploy');
  });

  it('should list a node extension, which has no module to import', async () => {
    const dir = tree('node', { 'tool.mjs': 'process.exit(0);\n' });

    const found = await spec({ tool: { desc: 'A tool', path: join(dir, 'tool.mjs') } });

    expect(offered(found)).toContain('tool');
  });
});
