import { bashScript } from '../../src/completion/bash.js';
import { openCommandLine } from '../../src/completion/command-line.js';
import type { answerLive } from '../../src/completion/live.js';
import { completionSpec, type CompletionSpec } from '../../src/completion/spec.js';
import { zshScript } from '../../src/completion/zsh.js';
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

/** What the app answers at the end of a line, the way a script's query asks it. */
async function asked(
  extensions: Schema['extensions'],
  line: string
): Promise<Awaited<ReturnType<typeof answerLive>>> {
  const reader = await openCommandLine({
    pause: 0,
    schema: {
      commands: { build: { desc: 'The host’s own', run() {} } },
      extensions,
      name: 'host',
    },
  });
  return await reader.values(line, line.length, new AbortController().signal);
}

/** The values of an answer, without their descriptions. */
function values(answer: Awaited<ReturnType<typeof answerLive>>): string[] | undefined {
  return answer?.map((entry) => entry.value);
}

const deployModule = `export default {
  options: { '--target [t]': { choices: ['alpha', 'beta'], desc: 'Where to' } },
  commands: {
    up: {
      desc: 'Bring it up',
      args: [{ name: '<env>', choices: ['prod', 'stage'] }],
      options: { '--force': { desc: 'Do it anyway' } },
      run() {},
    },
    down: { args: [{ name: '<n>', complete: () => ['n1', 'n2'] }], run() {} },
    hidden: { desc: 'Not listed', hidden: true, run() {} },
  },
};`;

describe('the completion script asks the app inside a mounted sigil extension (SIG-1026)', () => {
  it('should mark a sigil extension, and no other command, for the script to ask about', async () => {
    const dir = sigilPackage('marked', { module: deployModule });
    const tool = tree('marked-node', { 'tool.mjs': 'process.exit(0);\n' });

    const found = await spec({ deploy: dir, tool: join(tool, 'tool.mjs') });

    expect(
      found.commands.filter((cmd) => cmd.extension === true).map((cmd) => cmd.path.join(' '))
    ).toStrictEqual(['deploy']);
  });

  it('should print the question into both scripts only when an extension is mounted', async () => {
    const dir = sigilPackage('script', { module: deployModule });

    const mounted = await spec({ deploy: dir });
    const bare = await spec(undefined);

    for (const script of [bashScript(mounted), zshScript(mounted)]) {
      expect(script).toContain('_extension() {');
      expect(script).toMatch(/'deploy'\)\)? return 0 ;;/);
      expect(script).toContain('inside a mounted extension');
    }
    for (const script of [bashScript(bare), zshScript(bare)]) {
      expect(script).not.toContain('_extension');
      expect(script).toContain('Nothing in here runs');
    }
  });

  it('should answer the commands of an extension, with what they are for', async () => {
    const dir = sigilPackage('commands', { module: deployModule });

    expect(await asked({ deploy: dir }, 'deploy ')).toStrictEqual([
      { value: 'down' },
      { description: 'Bring it up', value: 'up' },
    ]);
  });

  it('should answer every level, with the options and values declared there', async () => {
    const dir = sigilPackage('levels', { module: deployModule });
    const ext = { deploy: dir };

    expect(values(await asked(ext, 'deploy up --'))).toStrictEqual(
      expect.arrayContaining(['--force', '--target', '--help'])
    );
    expect(values(await asked(ext, 'deploy up '))).toStrictEqual(['prod', 'stage']);
    expect(values(await asked(ext, 'deploy --target '))).toStrictEqual(['alpha', 'beta']);
    expect(values(await asked(ext, 'deploy up --target='))).toStrictEqual(['alpha', 'beta']);
    // a `complete` source of the extension's own is asked here, in the app's process
    expect(values(await asked(ext, 'deploy down '))).toStrictEqual(['n1', 'n2']);
  });

  it('should leave out what an extension hides', async () => {
    const dir = sigilPackage('hides', { module: deployModule });

    expect(values(await asked({ deploy: dir }, 'deploy '))).not.toContain('hidden');
  });

  it('should offer nothing after a flag and its =, where there is no value to complete', async () => {
    const dir = sigilPackage('flag-equals', { module: deployModule });

    expect(await asked({ deploy: dir }, 'deploy up --force=')).toStrictEqual([]);
    expect(await asked({ deploy: dir }, 'deploy up --nope=')).toStrictEqual([]);
  });

  it('should print no question into a script whose app has a source and no extension', async () => {
    const state = await parse({
      argv: [],
      env: {},
      schema: {
        commands: { get: { args: [{ complete: () => ['a'], name: '<n>' }], run() {} } },
        name: 'host',
      },
    });
    const found = await completionSpec(state);

    for (const script of [bashScript(found), zshScript(found)]) {
      expect(script).toContain('_arglive()');
      expect(script).not.toContain('_extension');
    }
  });

  it('should offer nothing under a hidden command or for a hidden option, and run no source there', async () => {
    const ran = key();
    const dir = sigilPackage('hidden-deep', {
      module: `const ran = (globalThis.${ran} ??= []);
      export default {
        commands: {
          secret: {
            hidden: true,
            args: [{ name: '[v]', complete: () => (ran.push('secret'), ['inner']) }],
            options: { '--internal': 'no' },
            run() {},
          },
          up: {
            options: { '--token [t]': { hidden: true, complete: () => (ran.push('token'), ['leaked']) } },
            run() {},
          },
        },
      };`,
    });

    expect(await asked({ deploy: dir }, 'deploy secret ')).toStrictEqual([]);
    expect(await asked({ deploy: dir }, 'deploy secret --')).toStrictEqual([]);
    expect(await asked({ deploy: dir }, 'deploy up --token ')).toStrictEqual([]);
    expect(await asked({ deploy: dir }, 'deploy up --token=')).toStrictEqual([]);
    expect(await asked({ deploy: dir }, 'deploy secret ')).toStrictEqual([]);
    expect(recorded(ran)).toStrictEqual([]);
  });

  it('should answer inside an extension whose host declares itself hidden', async () => {
    const dir = sigilPackage('hidden-root', { module: deployModule });
    const reader = await openCommandLine({
      pause: 0,
      schema: { extensions: { deploy: dir }, hidden: true, name: 'host' } as Schema,
    });

    expect(
      (await reader.values('deploy ', 7, new AbortController().signal))?.map((e) => e.value)
    ).toStrictEqual(['down', 'up']);
  });

  it('should offer nothing after the terminator', async () => {
    const dir = sigilPackage('terminator', { module: deployModule });

    expect(await asked({ deploy: dir }, 'deploy up -- ')).toStrictEqual([]);
  });

  it('should have no answer where the extension cannot be loaded, so the script offers files', async () => {
    const dir = sigilPackage('breaks', { module: "throw new Error('boom');" });

    expect(await asked({ deploy: dir }, 'deploy ')).toBeUndefined();
    expect(await asked({ deploy: dir }, 'deploy up ')).toBeUndefined();
  });

  it('should have no answer for a node extension, which has no schema to read', async () => {
    const tool = tree('node-ext', { 'tool.mjs': 'process.exit(0);\n' });

    expect(await asked({ tool: join(tool, 'tool.mjs') }, 'tool ')).toBeUndefined();
  });

  it("should still answer only a source's slot outside an extension", async () => {
    const dir = sigilPackage('outside', { module: deployModule });

    expect(await asked({ deploy: dir }, 'build ')).toBeUndefined();
    expect(await asked({ deploy: dir }, '')).toBeUndefined();
  });
});
