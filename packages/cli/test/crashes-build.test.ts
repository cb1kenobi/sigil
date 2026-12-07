import { linkedFixture } from './copy-fixture.ts';
import { run as spawnNode, STACK } from './spawned.ts';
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

  // SIG-819: a system error out of a `run()` is the file system answering what the
  // person asked, and the built app printed only the generic line over it
  it.each([
    ['source', source],
    ['built', built],
  ])('should print what the file system refused by its message alone, %s', async (_kind, file) => {
    const ran = await spawnNode(file, app, ['missing']);

    // Windows quotes the path resolved against the working directory, so the end of
    // the line is what is asserted and not the whole of it
    expect(ran.stderr).toMatch(
      /^Error: ENOENT: no such file or directory, open '.*no-such-file\.json'\n$/
    );
    expect(ran.stderr).not.toMatch(STACK);
    expect(ran.stdout).toBe('');
    expect(ran.code).toBe(1);
  });

  it('should escape the path a system error quotes, built', async () => {
    const ran = await spawnNode(built, app, ['missing'], {
      MISSING_PATH: 'a\u001B]0;owned\u0007.json',
    });

    expect(ran.stderr).toContain('\\x1B]0;owned\\x07.json');
    expect(ran.stderr).not.toContain('\u001B');
    expect(ran.stderr).not.toContain('\u0007');
    expect(ran.code).toBe(1);
  });

  // SIG-905: the default effect error handler did not follow `crashes`, so an effect
  // outside `runApp()` showed a built app's user the message of the author's error
  it('should print one generic line built for an effect that threw, and nothing it said', async () => {
    const ran = await spawnNode(built, app, ['effect']);

    expect(ran.stderr).toBe(GENERIC);
    expect(ran.stderr).not.toContain('SIGIL_SECRET');
    expect(ran.code).toBe(1);
  });

  it('should print the whole message of an effect that threw, from source', async () => {
    const ran = await spawnNode(source, app, ['effect']);

    expect(ran.stderr).toBe('Error in effect: [SIGIL_SECRET] an effect of the app author broke\n');
    expect(ran.code).toBe(1);
  });

  it("should let the schema's own settings.crashes beat the build for an effect too", async () => {
    const ran = await spawnNode(built, app, ['effect'], { CRASHES: 'stack' });

    expect(ran.stderr).toBe('Error in effect: [SIGIL_SECRET] an effect of the app author broke\n');
  });

  it('should print a CLIError an effect threw by its message alone, built', async () => {
    const ran = await spawnNode(built, app, ['effect-refuse']);

    expect(ran.stderr).toBe('Error in effect: No project called "demo"\n');
    expect(ran.code).toBe(1);
  });

  // SIG-906: a listener runs in its emitter's async context, which is not the call's, so
  // the effect has to carry the call's slot from where it was made
  it('should print one generic line built for an effect an event listener flushed', async () => {
    const ran = await spawnNode(built, app, ['effect-listener'], { LISTENER: '1' });

    expect(ran.stderr).toBe(GENERIC);
    expect(ran.stderr).not.toContain('SIGIL_SECRET');
    expect(ran.code).toBe(1);
  });

  it('should print the whole message of an effect a listener flushed, from source', async () => {
    const ran = await spawnNode(source, app, ['effect-listener'], { LISTENER: '1' });

    expect(ran.stderr).toBe('Error in effect: [SIGIL_SECRET] an effect of the app author broke\n');
  });

  // SIG-918: a handler that wraps the one `setErrorHandler()` returned calls the default
  // report, which has to know the call the error's effect was made in
  it('should print one generic line built for a wrapped handler an event listener flushed', async () => {
    const ran = await spawnNode(built, app, ['effect-wrapped'], { LISTENER: '1' });

    expect(ran.stdout).toBe('heard\n');
    expect(ran.stderr).toBe(GENERIC);
    expect(ran.code).toBe(1);
  });

  it('should print the whole message of a wrapped handler an event listener flushed, from source', async () => {
    const ran = await spawnNode(source, app, ['effect-wrapped'], { LISTENER: '1' });

    expect(ran.stderr).toBe('Error in effect: [SIGIL_SECRET] an effect of the app author broke\n');
  });

  // SIG-931: the same wrapper, calling the previous handler from a timer once the delivery is over
  it('should print one generic line built for a handler that calls the previous one later', async () => {
    const ran = await spawnNode(built, app, ['effect-deferred'], { LISTENER: '1' });

    expect(ran.stdout).toBe('heard\n');
    expect(ran.stderr).toBe(GENERIC);
    expect(ran.code).toBe(1);
  });

  it('should print the whole message of a handler that calls the previous one later, from source', async () => {
    const ran = await spawnNode(source, app, ['effect-deferred'], { LISTENER: '1' });

    expect(ran.stderr).toBe('Error in effect: [SIGIL_SECRET] an effect of the app author broke\n');
  });

  it('should print one generic line built for a flush that never settled', async () => {
    const ran = await spawnNode(built, app, ['effect-unsettled'], { LISTENER: '1' });

    expect(ran.stderr).toBe(GENERIC);
    expect(ran.code).toBe(1);
  });

  it('should print the coded message of a flush that never settled, from source', async () => {
    const ran = await spawnNode(source, app, ['effect-unsettled'], { LISTENER: '1' });

    expect(ran.stderr).toContain('[SIGIL_EFFECTS_UNSETTLED]');
  });

  // SIG-935: the other paths SIG-918 gave a slot. Each one's report is written from a
  // listener or a timer, so each is made in the command and driven from the emitter
  // `index.ts` made, which is what a stdin listener is
  describe.each([
    [
      'the decrypt fallback',
      'effect-decrypt',
      'Error in decrypt: [SIGIL_SECRET] a pipe of the app author broke\n',
    ],
    [
      'the input router',
      'effect-input',
      'Error in input: [SIGIL_SECRET] a key binding of the app author broke\n',
    ],
    [
      'the renderer frame fallback',
      'effect-frame',
      'Error in frame: [SIGIL_SECRET] a frame handler of the app author broke\n',
    ],
    [
      'the prompt, in raw mode',
      'effect-prompt-raw',
      'Error in prompt: [SIGIL_SECRET] a pipe of the app author broke\n',
    ],
    [
      'the line prompt',
      'effect-prompt',
      'Error in prompt: [SIGIL_SECRET] a pipe of the app author broke\n',
    ],
  ])('%s', (_path, command, message) => {
    it('should print one generic line built, and nothing the error said', async () => {
      const ran = await spawnNode(built, app, [command], { LISTENER: '1' });

      expect(ran.stderr).toBe(GENERIC);
      expect(ran.stderr).not.toContain('SIGIL_SECRET');
      expect(ran.code).toBe(1);
    });

    it('should print the whole message from source', async () => {
      const ran = await spawnNode(source, app, [command], { LISTENER: '1' });

      expect(ran.stderr).toBe(message);
      expect(ran.code).toBe(1);
    });
  });

  // SIG-934: a decrypt takes its call at each `start()`, and these are the two shapes that printed a
  // crash's whole message built before it did
  describe.each([
    [
      'a decrypt made in the call and started again from a listener',
      'effect-decrypt-restart',
      { LISTENER: '1' },
    ],
    [
      'a decrypt made before any call and started inside one',
      'effect-decrypt-outside',
      { OUTSIDE_DECRYPT: '1' },
    ],
  ])('%s', (_shape, command, env) => {
    it('should print one generic line built, and nothing the error said', async () => {
      const ran = await spawnNode(built, app, [command], env);

      expect(ran.stderr).toBe(GENERIC);
      expect(ran.stderr).not.toContain('SIGIL_SECRET');
      expect(ran.code).toBe(1);
    });

    it('should print the whole message from source', async () => {
      const ran = await spawnNode(source, app, [command], env);

      expect(ran.stderr).toBe('Error in decrypt: [SIGIL_SECRET] a pipe of the app author broke\n');
      expect(ran.code).toBe(1);
    });
  });

  // SIG-955: `LISTENER` polls for the command's listener and holds the process open while it does,
  // so a command that died before attaching one used to leave the app running until the spawn
  // helper's 30 s kill, and the test failed on the timeout with nothing of what the command said
  it.each([
    ['source', source],
    ['built', built],
  ])(
    'should fail with its own message when a command dies before its listener, %s',
    async (_kind, file) => {
      // a wait longer than the test's own timeout, so that only the exit code can end it in time
      const ran = await spawnNode(file, app, ['effect-early'], {
        LISTENER: '1',
        LISTENER_WAIT: '25000',
      });

      expect(ran.stderr).toBe('Error: No project called "demo"\n');
      expect(ran.code).toBe(3);
    }
  );

  it.each([
    ['source', source],
    ['built', built],
  ])('should stop waiting for a listener a command never attached, %s', async (_kind, file) => {
    // the deadline, for a command that finished and did not fail
    const ran = await spawnNode(file, app, ['effect-silent'], {
      LISTENER: '1',
      LISTENER_WAIT: '300',
    });

    expect(ran.stderr).toBe('');
    expect(ran.code).toBe(0);
  });

  it('should print one generic line built for a chain of flushes that never ended', async () => {
    const ran = await spawnNode(built, app, ['effect-chain'], { LISTENER: '1' });

    expect(ran.stderr).toBe(GENERIC);
    expect(ran.code).toBe(1);
  });

  it('should print the coded message of a chain of flushes that never ended, from source', async () => {
    const ran = await spawnNode(source, app, ['effect-chain'], { LISTENER: '1' });

    expect(ran.stderr).toMatch(
      /^Error in effect: \[SIGIL_EFFECTS_UNSETTLED\] [^\n]*chained flushes/
    );
    expect(ran.code).toBe(1);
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

describe('what the toolchain reports', () => {
  it('should say why `sigil reference` could not read an app whose declaration is invalid', async () => {
    const app = linkedFixture(fixture, 'sigil-crashes-reference-');
    writeFileSync(join(app, 'commands', 'bad.js'), "export default { run: 'nope' };\n");

    const ran = await spawnNode(cli, app, ['reference']);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toMatch(/^Error: .*run/);
    expect(ran.stderr).not.toMatch(STACK);
  }, 60_000);
});
