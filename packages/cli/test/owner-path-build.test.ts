import { linkedFixture } from './copy-fixture.ts';
import { run as spawnNode } from './spawned.ts';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../src/sigil.ts');
const fixture = resolve(here, 'fixtures', 'owner-path');

/**
 * What the owner path of a coded diagnostic says in a built app (SIG-940).
 *
 * The line is `in <For> > <Row> > effect`, and each name in it is
 * `Function.prototype.name`, which a minifier renames. `@ttylabs/sigil` ships
 * with the framework's components reserved, and `sigil build` bundles that
 * package into the app and minifies the lot again, so the reservation has to be
 * made in the toolchain's bundle as well. Nothing in the source changes when it
 * is lost, which is why this reads what the build produced.
 */
describe('the owner path in a built app', () => {
  const app = linkedFixture(fixture, 'sigil-owner-path-');
  const out = join(app, 'dist');
  const built = join(out, 'owner-path.mjs');
  const source = join(app, 'dev.mjs');

  beforeAll(async () => {
    const ran = await spawnNode(cli, app, ['build', '--out', out]);

    expect(ran.code, ran.stderr).toBe(0);
    expect(existsSync(built)).toBe(true);
  }, 60_000);

  it('should name the framework component, as the source does', async () => {
    const ran = await spawnNode(source, app, ['path']);

    expect(ran.stdout).toBe('in <For> > <Row> > effect\n');
  });

  it('should name the framework component in what was built, not what the minifier called it', async () => {
    const ran = await spawnNode(built, app, ['path']);

    // the app's own `Row` is the app's: it is minified, and a path says so (SIG-941,
    // recorded in `packages/cli/AGENTS.md`). `[^>]+` is what lets that be a decision
    // somebody reverses on purpose and not a thing this test trips over
    const line = ran.stdout.trimEnd();
    expect(line).toMatch(/^in <For> > <[^>]+> > effect$/);
    expect(line).not.toContain('<Row>');
    expect(ran.code).toBe(0);
  });

  it('should keep every framework component name, which is the list and not one of it', async () => {
    const ran = await spawnNode(built, app, ['names']);

    // an empty list is every name right; a name the app cannot reach would be listed
    expect(ran.stdout).toBe('[]\n');
    expect(ran.code).toBe(0);
  });
});
