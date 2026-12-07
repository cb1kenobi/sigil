import { bundleApp } from '../src/build/bundle.ts';
import { discoverApp } from '../src/build/discover.ts';
import { resolveCommandTree } from '../src/build/tree.ts';
import { linkedFixture } from './copy-fixture.ts';
import { run as spawnNode } from './spawned.ts';
import { COMPONENT_NAMES } from '@ttylabs/sigil/renderer';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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

/**
 * The same path where the app has a binding of its own for every framework name
 * (SIG-957).
 *
 * A bundle is one scope per chunk, and a bundler tells two top-level bindings of
 * one name apart before it minifies: the first keeps the name and the second is
 * written `Show$1`. The reservation is by name, so `Show$1` was minified, and the
 * path read `in <For> > <Vv> > <Show> > effect` -- the framework's component under
 * what the minifier called it and the app's under the framework's name. A build
 * that is one chunk by construction is where the clash is certain, which is
 * `sigil package --runtime node`'s `cjs` form, so that is what is built.
 *
 * Every name is declared and not one, because which of the two a bundler renames
 * is its own business and the claim is that none of the thirty-one is lost.
 * The module is written from `COMPONENT_NAMES` for the reason `names.js` reads it:
 * a component added tomorrow is covered without anybody editing a fixture.
 */
describe("the owner path in a built app that declares the framework's own names", () => {
  const app = linkedFixture(fixture, 'sigil-owner-path-clash-');
  const out = join(app, 'dist');
  const built = join(out, 'owner-path.cjs');

  beforeAll(async () => {
    // every name, declared at the top level and read, so that neither is dropped
    // before the bundler has to choose: an array only counted is one it may not keep
    const declared = COMPONENT_NAMES.map((name) => `function ${name}() {}`).join('\n');
    const read = `JSON.stringify([${COMPONENT_NAMES.join(', ')}].map((f) => f.name))`;
    writeFileSync(
      join(app, 'commands', 'clash.js'),
      `${declared}\nexport default { run() { console.log(${read}); } };\n`
    );

    await bundleApp({
      app: discoverApp(app),
      binName: 'owner-path',
      form: 'cjs',
      out,
      sourcemap: false,
      tree: resolveCommandTree(join(app, 'commands')),
    });
    expect(existsSync(built)).toBe(true);
  }, 60_000);

  it("should name the framework's component, whatever the app called its own", async () => {
    const ran = await spawnNode(built, app, ['collide']);

    // the app's `Show` is the app's and is last; the framework's is the middle
    // one, which is the one the bundler renamed
    expect(ran.stdout).toBe('in <For> > <Show> > <Show> > effect\n');
    expect(ran.code).toBe(0);
  });

  it('should keep every framework component name when the app declares each of them', async () => {
    const ran = await spawnNode(built, app, ['names']);

    expect(ran.stdout).toBe('[]\n');
    expect(ran.code).toBe(0);
  });

  it('should have had a clash to answer, which is what the two above are about', async () => {
    const ran = await spawnNode(built, app, ['clash']);

    // the app's own are as written, and used, so none was dropped before the
    // bundler had to choose between it and the framework's
    expect(JSON.parse(ran.stdout)).toEqual([...COMPONENT_NAMES]);
    // and the bundler did choose: a name written back is a name it had taken
    expect(readFileSync(built, 'utf8')).toMatch(/"name",\{value:[`"']Show[`"']\}/);
  });
});
