import { runCommand } from '../../src/testing/command.js';
import type { Schema } from '../../src/types.js';
import { sigilPackage } from './fixtures.js';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * An extension whose schema the host cannot build, as a person running the host sees it.
 *
 * `mount.test.ts` calls `loadCommand()` and `main()` with the error handler turned off, so
 * what it holds is the error. What reaches a terminal is the handler's rendering of it --
 * one line, no stack, exit 1 -- and nothing ran that whole path with the default handler.
 */

/** A host that mounts one extension and declares a command of its own. */
function host(extensions: Schema['extensions']): Schema {
  return {
    commands: { build: { desc: 'The host’s own', run() {} } },
    extensions,
    name: 'host',
  };
}

/** What a person would see for `host deploy`, through the default error handler. */
async function seen(module: string, argv: string[] = ['deploy']) {
  const dir = sigilPackage('schema-errors', { module });
  return await runCommand({ argv, schema: host({ deploy: dir }) });
}

/** The lines of what was written, without the break that ends the last. */
function lines(text: string): string[] {
  return text.replace(/\n$/u, '').split('\n');
}

describe('an extension whose schema the host cannot build, through main()', () => {
  it('should print one line, with no stack, and exit 1', async () => {
    const { code, err, error } = await seen('export default { extensions: 7 };');

    expect(lines(err)).toHaveLength(1);
    expect(err).toMatch(/^Error: The "deploy" extension has a schema the host cannot build: /u);
    expect(err).not.toMatch(/^\s+at /mu);
    expect(code).toBe(1);
    expect(error).toMatchObject({ name: 'ExtensionError' });
  });

  it('should print a coded diagnostic as one line, with its code and its guide', async () => {
    const { code, err } = await seen('export default { extensions: [] };');

    expect(lines(err)).toHaveLength(1);
    expect(err).toMatch(
      /^Error: The "deploy" extension has a schema the host cannot build: \[SIGIL_DECLARATION_TYPE\] Expected extensions to be an object[^\n]* \(see [^\n]*errors\.md#sigil_declaration_type\)\n$/u
    );
    expect(err).not.toMatch(/\\x0A/u);
    expect(code).toBe(1);
  });

  it('should print a hook’s message that holds a newline as one line, with the break escaped', async () => {
    const { code, err } = await seen(
      `export default { hooks: { init() { throw new Error('bad\\nError: forged'); } } };`
    );

    expect(lines(err)).toStrictEqual([
      'Error: The "deploy" extension has a schema the host cannot build: bad\\x0AError: forged',
    ]);
    expect(code).toBe(1);
  });

  it('should print a crashing init hook as that line and not as a stack (SIG-1017)', async () => {
    const { code, err, error } = await seen(
      "export default { hooks: { init() { throw new TypeError('init sentinel'); } } };"
    );

    // the hook ran, and what it threw is what was wrapped
    expect(error).toMatchObject({
      cause: { message: 'init sentinel', name: 'TypeError' },
      name: 'ExtensionError',
    });
    expect(lines(err)).toHaveLength(1);
    expect(err).toMatch(/^Error: The "deploy" extension has a schema the host cannot build: /u);
    expect(err).not.toMatch(/^\s+at /mu);
    expect(code).toBe(1);
  });

  it('should leave a CLIError from the extension’s own hook as it is, exit code and all', async () => {
    const { code, err } = await seen(
      `export default { hooks: { init() {
        throw Object.assign(new Error('Not logged in'), { exitCode: 3 }, { [Symbol.for('@ttylabs/sigil.CLIError')]: true });
      } } };`
    );

    expect(lines(err)).toStrictEqual(['Error: Not logged in']);
    expect(code).toBe(3);
  });

  it('should leave a Node system error from a hook as one, with no mention of the extension (SIG-1017)', async () => {
    const { code, err, error } = await seen(
      `export default { hooks: { init() {
        throw Object.assign(new Error("EACCES: permission denied, open '/etc/secret'"), { code: 'EACCES', exitCode: 23, syscall: 'open' });
      } } };`
    );

    // the thrown object itself, with what a caller keys on, and the exit code it carried
    expect(error).toMatchObject({ code: 'EACCES', exitCode: 23, syscall: 'open' });
    expect(error).not.toMatchObject({ name: 'ExtensionError' });
    expect(lines(err)).toStrictEqual(["Error: EACCES: permission denied, open '/etc/secret'"]);
    expect(code).toBe(23);
  });

  // a link that points at nothing is not a directory, so it is read as a file: the one way to
  // make a `commands.json` unreadable that holds as root too. `EACCES` is not provoked by a test
  // that may run as root, and a directory of that name is skipped rather than read
  it.skipIf(process.platform === 'win32')(
    'should leave an unreadable commands.json in the extension’s routed directory the system error it is (SIG-1017)',
    async () => {
      const dir = sigilPackage('schema-errors-routes', {
        extra: { 'commands/hello.mjs': 'export default { run() {} };' },
        module: "export default { commands: './commands' };",
      });
      symlinkSync(join(dir, 'nowhere'), join(dir, 'commands', 'commands.json'));

      const { code, err, error } = await runCommand({
        argv: ['deploy', 'hello'],
        schema: host({ deploy: dir }),
      });

      expect(error).toMatchObject({ code: 'ENOENT', syscall: 'open' });
      expect((error as { path?: string }).path).toBe(join(dir, 'commands', 'commands.json'));
      expect(lines(err)).toHaveLength(1);
      expect(err).toMatch(/^Error: ENOENT: no such file or directory, open /u);
      expect(code).toBe(1);
    }
  );
});
