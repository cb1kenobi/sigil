import { linkedFixture } from './copy-fixture.ts';
import { run } from './spawned.ts';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = resolve(here, 'fixtures', 'extension-app');
const cli = resolve(here, '../src/sigil.ts');

/**
 * A relative path in `extensions`, in an app that is checked and built (SIG-1015).
 *
 * A relative path is resolved when the app runs, against `baseDir` or the working
 * directory, and a build copies nothing into `dist/`: the same schema that mounts an
 * extension from source is `was not found` once built, and nothing said so. The
 * claim a warning stands on is that it is **true**, so one of these builds the app
 * and runs what the warning is about.
 */

/** A copy of the fixture whose schema mounts `shout` as `value`, a source expression. */
function appWith(value: string): string {
  const app = linkedFixture(fixture, 'sigil-extension-relative-');
  mkdirSync(join(app, 'extensions'), { recursive: true });
  writeFileSync(join(app, 'extensions', 'shout.mjs'), 'console.log("shout");\n');
  writeFileSync(
    join(app, 'index.js'),
    `import { resolve } from 'node:path';
export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'An app another one mounts',
  extensions: {
    shout: ${value},
  },
  name: 'extapp',
};
`
  );
  return app;
}

describe('a relative path in extensions', () => {
  it('should be a warning from check, at the entry, that does not fail it', async () => {
    const ran = await run(cli, appWith("'./extensions/shout.mjs'"), ['check']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain('index.js:7:5: warning:');
    expect(ran.stderr).toContain(
      'the "shout" extension is the relative path "./extensions/shout.mjs"'
    );
    expect(ran.stderr).toContain('1 warning');
  });

  it('should be a warning from build, which still builds', async () => {
    const app = appWith("{ path: './extensions/shout.mjs', desc: 'Say it' }");
    const ran = await run(cli, app, ['build', '--quiet']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain('the "shout" extension is the relative path');
    expect(existsSync(join(app, 'dist', 'extension-app.mjs'))).toBe(true);
  }, 60_000);

  it('should be true: the built app cannot find what the warning is about', async () => {
    const app = appWith("'./extensions/shout.mjs'");
    const built = await run(cli, app, ['build', '--quiet']);
    expect(built.code, built.stderr).toBe(0);

    const ran = await run(join(app, 'dist', 'extension-app.mjs'), app, ['shout']);

    // `import.meta.dirname` is `dist/chunks/` in the built app
    expect(ran.code).not.toBe(0);
    expect(ran.stderr).toContain('The "shout" extension cannot be used');
  }, 60_000);

  it.each([
    ['an absolute path the app computes', "resolve('extensions/shout.mjs')"],
    ['an absolute path', "'/opt/extensions/shout.mjs'"],
    ['a bare word, which is a package name under the other rule', "'extensions/shout.mjs'"],
  ])('should not be raised for %s', async (_, value) => {
    const ran = await run(cli, appWith(value), ['check']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).not.toContain('relative path');
  });
});
