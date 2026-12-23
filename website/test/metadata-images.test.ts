/**
 * A dynamic route's card says what its page says about unknown addresses (SIG-1413).
 *
 * A metadata image is a route of its own, and it does not take `dynamicParams`
 * from the page beside it. Five pages were closed and their cards were not, so
 * any made-up name drew a new image and stored it under `.next/server`.
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'oxc-parser';

/** Every file name Next serves as an image for a segment, drawn or committed. */
const METADATA_IMAGE =
  /^(?:opengraph-image|twitter-image|icon|apple-icon)\d?\.(?:js|jsx|ts|tsx|jpg|jpeg|png|gif|svg|ico)$/;
const SOURCE = /\.(?:js|jsx|ts|tsx)$/;

interface SegmentConfig {
  /** `export const dynamicParams = false`, written out. */
  closed: boolean;
  generatesParams: boolean;
}

function segmentConfig(file: string): SegmentConfig {
  const config = { closed: false, generatesParams: false };
  // a committed image exports nothing, so it can say nothing
  if (!SOURCE.test(file)) {
    return config;
  }

  const { program, errors } = parseSync(file, readFileSync(file, 'utf8'));
  // a file that did not parse would read as one that says nothing
  assert.deepEqual(errors, [], file);

  for (const node of program.body) {
    if (node.type !== 'ExportNamedDeclaration') {
      continue;
    }

    for (const { exported } of node.specifiers) {
      if (exported.type === 'Identifier') {
        // read as "says nothing", a page closed this way would pass an open card
        assert.notEqual(exported.name, 'dynamicParams', `${file}: write dynamicParams out`);
        config.generatesParams ||= exported.name === 'generateStaticParams';
      }
    }

    const { declaration } = node;
    if (declaration?.type === 'FunctionDeclaration') {
      config.generatesParams ||= declaration.id?.name === 'generateStaticParams';
    } else if (declaration?.type === 'VariableDeclaration') {
      for (const { id, init } of declaration.declarations) {
        if (id.type === 'Identifier' && id.name === 'dynamicParams') {
          assert.ok(
            init?.type === 'Literal' && typeof init.value === 'boolean',
            `${file}: write dynamicParams as true or false`
          );
          config.closed = !init.value;
        }
      }
    }
  }

  return config;
}

/** Every metadata image under a dynamic segment, and those that disagree with their page. */
function audit(app: string): { cards: string[]; problems: string[] } {
  const cards: string[] = [];
  const problems: string[] = [];

  const walk = (dir: string, dynamic: boolean, closedAbove: boolean) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    const named = (stem: string) =>
      files.find((name) => SOURCE.test(name) && name.replace(SOURCE, '') === stem);

    // a layout's setting covers the pages under it, and no image route
    const layout = named('layout');
    const closedHere = closedAbove || (!!layout && segmentConfig(join(dir, layout)).closed);

    for (const name of files) {
      if (!dynamic || !METADATA_IMAGE.test(name)) {
        continue;
      }

      const card = join(dir, name);
      const label = relative(app, card);
      cards.push(label);

      const page = named('page');
      if (!page) {
        problems.push(`${label}: there is no page beside it to agree with`);
        continue;
      }

      const closed = closedHere || segmentConfig(join(dir, page)).closed;
      const says = segmentConfig(card);
      if (says.closed !== closed) {
        problems.push(`${label}: the page says dynamicParams = ${!closed}, and this does not`);
      } else if (closed && !says.generatesParams) {
        problems.push(`${label}: closed with no generateStaticParams, so every card is a 404`);
      }
    }

    for (const entry of entries) {
      if (entry.isDirectory()) {
        walk(join(dir, entry.name), dynamic || entry.name.includes('['), closedHere);
      }
    }
  };

  walk(app, false, false);
  return { cards, problems };
}

describe('metadata images of dynamic routes', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'sigil-metadata-images-'));
  after(() => rmSync(scratch, { recursive: true, force: true }));

  let trees = 0;
  function tree(files: Record<string, string>, segment = '[name]'): string {
    const app = join(scratch, String(trees++));
    const route = join(app, segment);
    mkdirSync(route, { recursive: true });
    for (const [name, source] of Object.entries(files)) {
      writeFileSync(join(route, name), source);
    }
    return app;
  }

  const closed = 'export const dynamicParams = false;\n';
  const params = "export { generateStaticParams } from './page';\n";

  it('should say what the page says, for every one the site has', () => {
    const app = fileURLToPath(new URL('../src/app', import.meta.url));
    const { cards, problems } = audit(app);

    // the five there were when this was written, so a walk that finds none fails
    assert.ok(cards.length >= 5, `found only ${cards.length}`);
    assert.deepEqual(problems, []);
  });

  it('should report a card that is open beside a closed page', () => {
    const app = tree({ 'page.tsx': closed, 'opengraph-image.tsx': params });

    assert.equal(audit(app).problems.length, 1);
  });

  it('should not take a comment or `true` for the setting', () => {
    const app = tree({
      'page.tsx': closed,
      'twitter-image.tsx': `// ${closed}${params}`,
      'icon1.tsx': `export const dynamicParams = true;\n${params}`,
    });

    assert.equal(audit(app).problems.length, 2);
  });

  it('should report a committed image, which cannot say anything', () => {
    const app = tree({ 'page.tsx': closed, 'opengraph-image.png': '' });

    assert.equal(audit(app).problems.length, 1);
  });

  it('should report a closed card that generates no params', () => {
    const app = tree({ 'page.tsx': closed, 'opengraph-image.tsx': closed });

    assert.equal(audit(app).problems.length, 1);
  });

  it('should hold a card to a setting its page takes from a layout', () => {
    const app = tree({ 'layout.tsx': closed, 'page.tsx': '', 'opengraph-image.tsx': params });

    assert.equal(audit(app).problems.length, 1);
  });

  it('should refuse a setting it cannot read, rather than read it as open', () => {
    for (const page of [
      "export { dynamicParams } from './config';\n",
      'export const dynamicParams = false as const;\n',
    ]) {
      const app = tree({ 'page.tsx': page, 'opengraph-image.tsx': params });

      assert.throws(() => audit(app), /dynamicParams/);
    }
  });

  it('should see an intercepted dynamic segment', () => {
    const app = tree({ 'page.tsx': closed, 'opengraph-image.tsx': params }, '(.)[name]');

    assert.equal(audit(app).problems.length, 1);
  });

  it('should accept a card that agrees, closed or open', () => {
    const shut = tree({ 'page.tsx': closed, 'opengraph-image.tsx': closed + params });
    const open = tree({ 'page.tsx': '', 'opengraph-image.tsx': '' });

    assert.deepEqual(audit(shut).problems, []);
    assert.deepEqual(audit(open).problems, []);
  });
});
