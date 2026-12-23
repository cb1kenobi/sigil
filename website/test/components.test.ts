import {
  componentCapture,
  componentSubpath,
  describeComponent,
  takesSignal,
} from '../src/lib/component-data.ts';
import { COMPONENTS, FAMILIES, HELPERS, componentsOf } from '../src/lib/components.ts';
import * as barrel from '@ttylabs/sigil/components';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

/**
 * The components list against the code it lists.
 *
 * `src/lib/components.ts` says what counts: a component is an export somebody
 * calls to ask or draw something, and its other forms go on its page; anything
 * else is a helper, under the reason it is not a component. These hold the list
 * to `@ttylabs/sigil/components` as it is built, so that a component cannot be
 * exported without a page and a helper cannot be exported without somebody
 * deciding it is one.
 */

const EXAMPLES = join(import.meta.dirname, '../src/content/components');

/** The published manifest, for the subpaths. */
const sigil = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../packages/sigil/package.json'), 'utf-8')
) as { exports: Record<string, unknown> };

/** Every value the barrel exports, as an app sees it at run time. */
const exported = Object.keys(barrel).sort();

/** Every `components/*` subpath, without its `./`. */
const componentSubpaths = Object.keys(sigil.exports)
  .filter((key) => key.startsWith('./components/'))
  .map((key) => key.slice(2));

/** Where each name is listed: an entry's slug, or a helper reason. */
function listings(): Map<string, string[]> {
  const where = new Map<string, string[]>();
  const add = (name: string, place: string) => where.set(name, [...(where.get(name) ?? []), place]);

  for (const entry of COMPONENTS) {
    for (const name of entry.exports) {
      add(name, entry.slug);
    }
  }
  for (const [reason, names] of Object.entries(HELPERS)) {
    for (const name of names) {
      add(name, reason);
    }
  }
  return where;
}

describe('the components list', () => {
  it('should list every export of @ttylabs/sigil/components as a component or a helper', () => {
    const where = listings();
    const missing = exported.filter((name) => !where.has(name));

    assert.deepEqual(
      missing,
      [],
      'an export with no entry: give it one in COMPONENTS if it is a component, or put it in HELPERS under why it is not'
    );
  });

  it('should list every export of a component subpath, the plumbing the barrel leaves off too', async () => {
    // SIG-1394: `isAbort()` is on no components subpath but `keys`, and not on the barrel
    const where = listings();
    const missing: string[] = [];
    for (const subpath of componentSubpaths) {
      const entry = (await import(`@ttylabs/sigil/${subpath}`)) as Record<string, unknown>;
      missing.push(...Object.keys(entry).filter((name) => !where.has(name)));
    }

    assert.ok(componentSubpaths.length > 50, 'the subpaths this reads');
    assert.deepEqual(missing, []);
  });

  it('should name every sigil add entry on a page', () => {
    // SIG-1394: `spinner-frames` was on none. An entry is a page's `registry`, or a
    // `sigil add` command in its lede.
    const { entries } = JSON.parse(
      readFileSync(
        join(import.meta.dirname, '../../packages/sigil/registry/registry.json'),
        'utf-8'
      )
    ) as { entries: Record<string, unknown> };
    const unnamed = Object.keys(entries).filter(
      (name) =>
        !COMPONENTS.some(
          (entry) => entry.registry === name || entry.lede?.includes(`\`sigil add ${name}\``)
        )
    );

    assert.ok(Object.keys(entries).length > 50, 'the entries this reads');
    assert.deepEqual(unnamed, []);
  });

  it('should list each export once', () => {
    const twice = [...listings()].filter(([, places]) => places.length > 1);

    assert.deepEqual(twice, []);
  });

  it('should list nothing that no component subpath exports', async () => {
    // the barrel keeps to what an app calls (SIG-1266), so a page's `describe*()` and a helper
    // that is plumbing are listed here and are exported by the subpath that owns them
    const reachable = new Set(exported);
    for (const subpath of componentSubpaths) {
      const entry = (await import(`@ttylabs/sigil/${subpath}`)) as Record<string, unknown>;
      for (const name of Object.keys(entry)) {
        reachable.add(name);
      }
    }
    const gone = [...listings().keys()].filter((name) => !reachable.has(name));

    assert.ok(componentSubpaths.length > 50, 'the subpaths this reads');
    assert.deepEqual(gone, []);
  });

  it('should give every component a unique slug, a family and an example to run', () => {
    const slugs = COMPONENTS.map((entry) => entry.slug);

    assert.equal(new Set(slugs).size, slugs.length);
    for (const entry of COMPONENTS) {
      assert.ok(
        FAMILIES.some((family) => family.id === entry.family),
        entry.slug
      );
      assert.ok(existsSync(join(EXAMPLES, `${entry.slug}.mjs`)), `${entry.slug}.mjs`);
      assert.match(entry.slug, /^[a-z][a-z-]*$/);
    }
  });

  it('should have a component in every family', () => {
    for (const family of FAMILIES) {
      assert.notEqual(componentsOf(family.id).length, 0, family.id);
    }
  });

  it('should take the description of a component that is a whole sigil add entry from that entry', () => {
    const shared = new Map<string, number>();
    for (const entry of COMPONENTS) {
      if (entry.registry) {
        shared.set(entry.registry, (shared.get(entry.registry) ?? 0) + 1);
      }
    }

    for (const entry of COMPONENTS) {
      const whole = entry.registry !== undefined && shared.get(entry.registry) === 1;
      // one that shares its file with others, or has none, says what it is itself
      assert.equal(entry.description === undefined, whole, entry.slug);
      // a sentence, or the registry's own form for a file of functions: `group() to run ...`
      assert.match(describeComponent(entry), /^(?:[A-Z`]|[a-z]\w*\(\) ).*[.!?]$/, entry.slug);
    }
  });

  it('should be true that every prompt takes an AbortSignal, as the index says', () => {
    const without = componentsOf('prompts')
      .filter((entry) => !takesSignal(entry.slug))
      .map((entry) => entry.slug);

    // group() asks other prompts, and each of those takes the signal itself
    assert.deepEqual(without, ['group']);
  });

  it('should have a capture for every component', () => {
    for (const entry of COMPONENTS) {
      assert.ok(componentCapture(entry.slug).views.rendered.output.length > 0, entry.slug);
    }
  });

  it('should only give accessible steps to a component that has a line form to take them', () => {
    for (const entry of COMPONENTS.filter((it) => it.example?.accessibleSteps)) {
      assert.ok(componentCapture(entry.slug).views.accessible, entry.slug);
    }
  });

  it('should name a subpath for every page that exports what the page lists', async () => {
    // the page says "from `@ttylabs/sigil/components/<module>`", read off the
    // module that declares the component, so it is asked of the built subpath
    for (const entry of COMPONENTS) {
      const subpath = componentSubpath(entry.slug);
      const exports = (await import(subpath)) as Record<string, unknown>;
      for (const name of entry.exports) {
        assert.ok(name in exports, `${name} is not exported by ${subpath}`);
      }
    }
  });

  it('should import every example from a subpath, as the README recommends, and none from the barrel', () => {
    // SIG-330: an example is what somebody copies, so it teaches the import
    const barrel = /from '@ttylabs\/sigil\/components'/;
    const files = readdirSync(EXAMPLES).filter((file) => file.endsWith('.mjs'));
    const offenders = files.filter((file) =>
      barrel.test(readFileSync(join(EXAMPLES, file), 'utf-8'))
    );

    assert.ok(
      files.some((file) =>
        /from '@ttylabs\/sigil\/components\/[a-z-]+'/.test(
          readFileSync(join(EXAMPLES, file), 'utf-8')
        )
      )
    );
    assert.deepEqual(offenders, []);
  });

  it('should have a file for every recipe and a page for every related component', () => {
    for (const entry of COMPONENTS) {
      for (const recipe of entry.recipes ?? []) {
        assert.ok(existsSync(join(EXAMPLES, `${recipe.file}.mjs`)), recipe.file);
      }
      for (const slug of entry.related ?? []) {
        assert.ok(
          COMPONENTS.some((it) => it.slug === slug && it.slug !== entry.slug),
          slug
        );
      }
    }
  });
});

describe('the select() page', () => {
  const captured = componentCapture('select');

  it("should show the real options, not the mockup's guess", () => {
    const names = captured.api.options.map((option) => option.name);

    for (const name of ['message', 'choices', 'initial', 'loop', 'value', 'signal', 'accessible']) {
      assert.ok(names.includes(name), name);
    }
    assert.equal(captured.api.options.find((it) => it.name === 'initial')?.default, '0');
    assert.equal(captured.api.options.find((it) => it.name === 'choices')?.optional, false);
  });

  it('should have all three views, and keys found by pressing them', () => {
    assert.deepEqual(Object.keys(captured.views).toSorted(), ['accessible', 'narrow', 'rendered']);
    assert.deepEqual(captured.keys, [
      { effect: 'change', keys: ['up', 'down', 'home', 'end'] },
      { effect: 'answer', keys: ['enter'] },
      { effect: 'cancel', keys: ['ctrlC', 'ctrlD'] },
    ]);
  });

  it('should show a timeout falling back to a default in its recipe', () => {
    const output = captured.recipes?.timeout?.output ?? '';

    assert.match(output, /No answer, using us-east-1/);
    assert.match(output, /Deploying to us-east-1/);
  });
});

describe('the keys the probe presses', () => {
  it("should list Ctrl-D on a REPL's page, since a REPL ends on it", () => {
    for (const slug of ['repl', 'command-repl']) {
      assert.deepEqual(
        componentCapture(slug).keys?.filter((row) => row.keys.includes('ctrlD')),
        [{ effect: 'answer', keys: ['ctrlD'] }],
        slug
      );
    }
  });

  it('should keep which examples were still running when the probe gave up, and name only modal', () => {
    const left = COMPONENTS.filter((entry) => componentCapture(entry.slug).leftUp !== undefined);

    // a component that stops answering Ctrl-C joins this list, in a diff somebody reads;
    // `modal` is there for its own reason: the example's `await` outlives the app
    assert.deepEqual(
      left.map((entry) => entry.slug),
      ['modal']
    );
  });
});
