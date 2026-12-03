import { schema } from '../src/index.ts';
import { linkedFixture } from './copy-fixture.ts';
import { run as spawnNode, STACK } from './spawned.ts';
import { CLIError } from '@ttylabs/sigil/error-handler';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../src/sigil.ts');
const fixture = resolve(here, 'fixtures', 'crash-app');

const GENERIC =
  'Error: Something went wrong. Run it again with DEBUG=sigil:error set to see what happened.\n';

/**
 * What a crash prints, in an app run from source and in the same app built
 * (SIG-602).
 *
 * Nothing at run time can tell a bundle from the source it came from, so the
 * build says so: it bakes `'message'` into the schema's `settings`, and
 * `sigil.json` and the schema's own `settings.crashes` say otherwise, in that
 * order of strength. A failure the app reports on purpose is a `CLIError` and is
 * the message alone in every one of them.
 */
describe('a crash, from source and built', () => {
  const app = linkedFixture(fixture, 'sigil-crashes-');
  const out = join(app, 'dist');
  const built = join(out, 'crash-app.mjs');
  const source = join(app, 'dev.mjs');

  beforeAll(async () => {
    const ran = await spawnNode(cli, app, ['build', '--out', out]);

    expect(ran.code, ran.stderr).toBe(0);
    expect(existsSync(built)).toBe(true);
  }, 60_000);

  it('should print the stack from source, styled for nobody when piped', async () => {
    const ran = await spawnNode(source, app, ['crash']);

    expect(ran.stderr).toMatch(/^TypeError: Cannot read properties of undefined \(reading 'x'\)\n/);
    expect(ran.stderr).toMatch(STACK);
    expect(ran.stderr).not.toContain('\u001B');
    expect(ran.code).toBe(1);
  });

  it('should print one generic line built, and nothing the error said', async () => {
    const ran = await spawnNode(built, app, ['crash']);

    expect(ran.stderr).toBe(GENERIC);
    expect(ran.stdout).toBe('');
    expect(ran.code).toBe(1);
  });

  it.each([
    ['source', source],
    ['built', built],
  ])('should print a CLIError by its message alone, %s', async (_kind, file) => {
    const ran = await spawnNode(file, app, ['refuse']);

    expect(ran.stderr).toBe('Error: No project called "demo"\n');
    expect(ran.code).toBe(3);
  });

  it('should leave a command that works alone, built', async () => {
    const ran = await spawnNode(built, app, ['fine']);

    expect(ran.stdout).toBe('fine\n');
    expect(ran.stderr).toBe('');
    expect(ran.code).toBe(0);
  });

  it("should let the schema's own settings.crashes beat the build", async () => {
    const ran = await spawnNode(built, app, ['crash'], { CRASHES: 'stack' });

    expect(ran.stderr).toMatch(/^TypeError: Cannot read properties of undefined/);
    expect(ran.stderr).toMatch(STACK);
  });

  it('should let the schema ask for the generic line from source too', async () => {
    const ran = await spawnNode(source, app, ['crash'], { CRASHES: 'message' });

    expect(ran.stderr).toBe(GENERIC);
  });

  // SIG-821: the answer the build gave was baked into `schema.settings`, which is
  // the one thing a `settings` that is not an object takes away -- so the crash
  // that refusing it is printed a stack, to the people a built app spares one
  it('should print one generic line built when settings could not be read at all', async () => {
    const ran = await spawnNode(built, app, ['crash'], { BAD_SETTINGS: '1' });

    expect(ran.stderr).toBe(GENERIC);
    expect(ran.stderr).not.toMatch(STACK);
    expect(ran.code).toBe(1);
  });

  it('should print one generic line built when settings.crashes is a value neither answer', async () => {
    // the merge refuses it, and what was salvaged from the schema was the typo itself
    const ran = await spawnNode(built, app, ['crash'], { CRASHES: 'messages' });

    expect(ran.stderr).toBe(GENERIC);
    expect(ran.code).toBe(1);
  });

  it('should still print the stack from source when settings could not be read at all', async () => {
    const ran = await spawnNode(source, app, ['crash'], { BAD_SETTINGS: '1' });

    expect(ran.stderr).toMatch(/^TypeError: .*settings/);
    expect(ran.stderr).toMatch(STACK);
    expect(ran.code).toBe(1);
  });
});

describe('"crashes" in sigil.json', () => {
  it('should bake the stack into a built app when the file says so', async () => {
    const app = linkedFixture(fixture, 'sigil-crashes-stack-');
    writeFileSync(join(app, 'sigil.json'), JSON.stringify({ crashes: 'stack' }));
    const out = join(app, 'dist');

    const built = await spawnNode(cli, app, ['build', '--out', out]);
    expect(built.code, built.stderr).toBe(0);
    const ran = await spawnNode(join(out, 'crash-app.mjs'), app, ['crash']);

    expect(ran.stderr).toMatch(/^TypeError: Cannot read properties of undefined/);
    expect(ran.stderr).toMatch(STACK);
    expect(ran.code).toBe(1);
  }, 60_000);

  it('should bake what the file says for an app whose settings cannot be read, too', async () => {
    const app = linkedFixture(fixture, 'sigil-crashes-stack-bad-');
    writeFileSync(join(app, 'sigil.json'), JSON.stringify({ crashes: 'stack' }));
    const out = join(app, 'dist');

    const built = await spawnNode(cli, app, ['build', '--out', out]);
    expect(built.code, built.stderr).toBe(0);
    const ran = await spawnNode(join(out, 'crash-app.mjs'), app, ['crash'], { BAD_SETTINGS: '1' });

    expect(ran.stderr).toMatch(/^TypeError: .*settings/);
    expect(ran.stderr).toMatch(STACK);
  }, 60_000);

  it('should still let the schema win over the file', async () => {
    const app = linkedFixture(fixture, 'sigil-crashes-schema-');
    writeFileSync(join(app, 'sigil.json'), JSON.stringify({ crashes: 'stack' }));
    const out = join(app, 'dist');

    await spawnNode(cli, app, ['build', '--out', out]);
    const ran = await spawnNode(join(out, 'crash-app.mjs'), app, ['crash'], { CRASHES: 'message' });

    expect(ran.stderr).toBe(GENERIC);
  }, 60_000);

  it('should refuse a value that is neither', async () => {
    const app = linkedFixture(fixture, 'sigil-crashes-bad-');
    writeFileSync(join(app, 'sigil.json'), JSON.stringify({ crashes: 'loud' }));

    const ran = await spawnNode(cli, app, ['build', '--out', join(app, 'dist')]);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('crashes');
    expect(ran.stderr).toContain('sigil.json');
    expect(ran.stderr).not.toMatch(STACK);
  }, 60_000);
});

describe('what the toolchain reports and what it crashes on', () => {
  const beforeError = schema().hooks!.beforeError as (err: unknown) => unknown;

  it('should report what the file system refused, keeping it as the cause', () => {
    const system = Object.assign(new Error("EACCES: permission denied, mkdir '/root/x'"), {
      code: 'EACCES',
      syscall: 'mkdir',
    });

    const reported = beforeError(system);

    expect(reported).toBeInstanceOf(CLIError);
    expect((reported as CLIError).message).toBe("EACCES: permission denied, mkdir '/root/x'");
    expect((reported as CLIError).code).toBe('EACCES');
    expect((reported as CLIError).cause).toBe(system);
  });

  it('should escape the path a system error quotes', () => {
    const system = Object.assign(new Error("ENOENT: no such file, open '/a\u001B]0;owned\u0007'"), {
      code: 'ENOENT',
      syscall: 'open',
    });

    expect((beforeError(system) as CLIError).message).toBe(
      "ENOENT: no such file, open '/a\\x1B]0;owned\\x07'"
    );
  });

  it('should leave a bug in the toolchain a crash', () => {
    expect(beforeError(new TypeError('x is not a function'))).toBeUndefined();
    // a `code` alone is not a system error: rolldown and npm set one too
    expect(beforeError(Object.assign(new Error('x'), { code: 'PARSE_ERROR' }))).toBeUndefined();
    expect(beforeError(new CLIError('already one'))).toBeUndefined();
  });

  it('should say why `sigil reference` could not read an app whose declaration is invalid', async () => {
    const app = linkedFixture(fixture, 'sigil-crashes-reference-');
    writeFileSync(join(app, 'commands', 'bad.js'), "export default { run: 'nope' };\n");

    const ran = await spawnNode(cli, app, ['reference']);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toMatch(/^Error: .*run/);
    expect(ran.stderr).not.toMatch(STACK);
  }, 60_000);
});
