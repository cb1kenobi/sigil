import { docsPage, docsPages } from '../src/lib/docs-pages.ts';
import { docsSidebar, moduleGroups } from '../src/lib/docs-sidebar.ts';
import { describe as describeText, headingsOf, parseMarkdown } from '../src/lib/markdown-doc.ts';
import {
  exportsOf,
  firstSentence,
  moduleLink,
  modulePage,
  modulePages,
  modulesIndexSource,
  sectionOf,
  shiftHeadings,
} from '../src/lib/module-data.ts';
import {
  MODULES,
  MODULES_HREF,
  MODULE_GROUPS,
  NOT_MODULES,
  moduleGroupHref,
  moduleHref,
  modulesOf,
} from '../src/lib/modules.ts';
import { moduleSidebar } from '../src/lib/nav.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

/**
 * The module pages against the package they document (SIG-494).
 *
 * `src/lib/modules.ts` says which pages there are and which published subpaths
 * are not on one, and why. These hold it to `exports` in the package's manifest,
 * which is what decides what an app can import, so a subpath cannot be published
 * without a page and a page cannot outlive its subpath -- the guarantee the
 * component pages have for the components barrel.
 */

const MANIFEST = join(import.meta.dirname, '../../packages/sigil/package.json');

/** Every key of `exports`, as a subpath without its `./`; the root is `.`. */
const published = Object.keys(
  (JSON.parse(readFileSync(MANIFEST, 'utf-8')) as { exports: Record<string, unknown> }).exports
).map((key) => (key === '.' ? '.' : key.replace(/^\.\//u, '')));

/** The reason a subpath has no page, if the list says. */
function excused(subpath: string): string | undefined {
  const exact = NOT_MODULES[subpath];
  if (exact !== undefined) {
    return exact;
  }
  const prefix = Object.keys(NOT_MODULES).find(
    (key) => key.endsWith('/*') && subpath.startsWith(key.slice(0, -1))
  );
  return prefix === undefined ? undefined : NOT_MODULES[prefix];
}

/** Where each subpath is listed: a module's slug, or `not a module`. */
function listings(): Map<string, string[]> {
  const where = new Map<string, string[]>();
  const add = (subpath: string, place: string) =>
    where.set(subpath, [...(where.get(subpath) ?? []), place]);

  for (const entry of MODULES) {
    for (const subpath of entry.subpaths) {
      add(subpath, entry.slug);
    }
  }
  for (const subpath of published) {
    if (excused(subpath) !== undefined) {
      add(subpath, 'not a module');
    }
  }
  return where;
}

describe('the modules list', () => {
  it('should put every published subpath on a page, or say why it is on none', () => {
    const where = listings();
    const missing = published.filter((subpath) => !where.has(subpath));

    assert.deepEqual(
      missing,
      [],
      'a published subpath with no page: give it one in MODULES, or list it in NOT_MODULES under why it has none'
    );
  });

  it('should list each subpath once', () => {
    const twice = [...listings()].filter(([, places]) => places.length > 1);

    assert.deepEqual(twice, []);
  });

  it('should list no subpath the package does not publish', () => {
    const gone = MODULES.flatMap((entry) => entry.subpaths).filter((it) => !published.includes(it));
    const stale = Object.keys(NOT_MODULES).filter((key) =>
      key.endsWith('/*')
        ? !published.some((subpath) => subpath.startsWith(key.slice(0, -1)))
        : !published.includes(key)
    );

    assert.deepEqual(gone, []);
    assert.deepEqual(stale, []);
  });

  it('should address a page by its first subpath, in a group, with a sentence of its own', () => {
    const slugs = MODULES.map((entry) => entry.slug);

    assert.equal(new Set(slugs).size, slugs.length);
    for (const entry of MODULES) {
      assert.equal(entry.slug, entry.subpaths[0], entry.slug);
      assert.equal(entry.name, entry.slug, entry.slug);
      assert.match(entry.slug, /^[a-z][a-z0-9-]*$/u);
      assert.ok(
        MODULE_GROUPS.some((group) => group.id === entry.group),
        entry.slug
      );
      // a description is a sentence, and short enough that a search result does not cut it
      assert.match(entry.description, /^[A-Za-z_].*[.]$/u, entry.slug);
      assert.equal(describeText(entry.description), entry.description, entry.slug);
    }
  });

  it('should have a module in every group', () => {
    for (const group of MODULE_GROUPS) {
      assert.notEqual(modulesOf(group.id).length, 0, group.id);
    }
  });

  it('should draw every page from README sections, not leave one to its module comment', () => {
    // SIG-799: `renderer` had none, so its page was a module comment and a table
    const bare = MODULES.filter((entry) => entry.readme.length === 0).map((entry) => entry.slug);

    assert.deepEqual(bare, []);
  });

  it('should write up everything components/keys exports on the input page', async () => {
    // SIG-1394: the subpath has no page of its own, so a name added to it had nowhere to show
    const names = Object.keys(await import('@ttylabs/sigil/components/keys'));
    const { source } = modulePage('input')!;

    assert.ok(names.length > 0);
    assert.match(source, /@ttylabs\/sigil\/components\/keys/u);
    assert.deepEqual(
      names.filter((name) => !new RegExp(`\`${name}\\b`, 'u').test(source)),
      []
    );
  });

  it('should take each README heading for one page only', () => {
    const headings = MODULES.flatMap((entry) => entry.readme);

    assert.equal(new Set(headings).size, headings.length);
  });
});

describe('a module page', () => {
  const pages = modulePages();

  it('should be built for every module, from README headings that exist', () => {
    // `modulePage()` throws on a heading the README does not have
    assert.equal(pages.length, MODULES.length);
  });

  it('should open with its import path and its sentence, and end with its exports', () => {
    for (const page of pages) {
      const lines = page.source.split('\n');

      assert.equal(lines[0], `# @ttylabs/sigil/${page.entry.slug}`, page.entry.slug);
      assert.equal(lines[2], page.entry.description, page.entry.slug);
      assert.ok(page.source.includes('\n## Exports\n'), page.entry.slug);
    }
  });

  it('should list what compiled output calls under its own heading after the exports, and not in the table (SIG-1272)', () => {
    const entry = MODULES.find((it) => it.slug === 'template');
    const page = modulePage('template')!;
    const compiled = entry?.compiled ?? [];
    const [beforeExports, afterExports] = page.source.split('\n## Exports\n') as [string, string];
    const [table, closing] = afterExports.split('\n## Used by compiled output\n') as [
      string,
      string,
    ];

    assert.equal(compiled.length, 7);
    for (const name of compiled) {
      // an app author reads the API first: the seven are in neither the prose nor the table
      assert.ok(!table.includes(`| \`${name}\` |`), `${name} is in the exports table`);
      assert.ok(
        !beforeExports.includes('Used by compiled output\n'),
        'the heading is not before the exports'
      );
      assert.ok(closing.includes(`| \`${name}(`), `${name} is not under the heading`);
    }
    assert.ok(table.includes('| `ui` |'));
    assert.ok(closing.includes('an app never calls one'));
    assert.ok(closing.includes('(#what-semver-covers)'));
    // it is the last heading of the page
    assert.equal(
      page.source
        .split('\n')
        .filter((line) => /^#{2,6} /u.test(line))
        .at(-1),
      '## Used by compiled output'
    );
    // the other module pages keep their exports as the end of the page
    assert.ok(!modulePage('style')!.source.includes('Used by compiled output'));
  });

  it('should say more than its sentence and its exports', () => {
    for (const page of pages) {
      const body = page.source.slice(
        page.source.indexOf(page.entry.description) + page.entry.description.length,
        page.source.indexOf('\n## Exports\n')
      );

      assert.ok(body.trim().length > 200, `${page.entry.slug} has no prose`);
    }
  });

  it('should have h1 once and no section shallower than h2', () => {
    for (const page of pages) {
      const headings = page.source.split('\n').filter((line) => /^#{1,6} /u.test(line));
      const fenced = page.source.match(/^```[\s\S]*?^```/gmu)?.join('\n') ?? '';

      assert.equal(
        headings.filter((line) => line.startsWith('# ') && !fenced.includes(line)).length,
        1,
        page.entry.slug
      );
    }
  });

  it('should list every export the module has at run time', async () => {
    for (const entry of MODULES) {
      for (const subpath of entry.subpaths) {
        const loaded = (await import(`@ttylabs/sigil/${subpath}`)) as Record<string, unknown>;
        const listed = new Set(exportsOf(subpath).map((it) => it.name));
        const missing = Object.keys(loaded).filter((name) => !listed.has(name));

        assert.deepEqual(missing, [], `${subpath} exports a name its page does not list`);
      }
    }
  });

  it('should say what an export is from its own documentation', () => {
    const run = exportsOf('app').find((it) => it.name === 'runApp');

    assert.match(run?.description ?? '', /^Mounts a component as an app/u);
    // followed through the chunk the bundler moved it to, which names it `i`
    assert.ok(exportsOf('trash').every((it) => it.description !== ''));
  });

  it('should describe every export in its own documentation, so no row of a table is blank', () => {
    // SIG-798: 93 exports shipped with no comment, and a blank row tells a reader
    // nothing here and nothing in their editor's hover. Nothing is excused; a name
    // that genuinely cannot carry a comment would be listed here with the reason
    const undescribed = MODULES.flatMap((entry) =>
      entry.subpaths.flatMap((subpath) =>
        exportsOf(subpath)
          .filter((it) => it.description === '')
          .map((it) => `${subpath}: ${it.name}`)
      )
    );

    assert.deepEqual(
      undescribed,
      [],
      'an export with no JSDoc: put a one-sentence comment above its declaration'
    );
  });

  it('should open each description as a sentence, not a fragment cut off mid-phrase', () => {
    // found in review of PR #816: two comments had lost their opening clause and read
    // "which modifier makes a drag rectangular, ..." -- not blank, so the test above
    // passed them, and a table row that never says what it is about
    const headless = MODULES.flatMap((entry) =>
      entry.subpaths.flatMap((subpath) =>
        exportsOf(subpath)
          .filter((it) => /^\p{Ll}+[\s,]/u.test(it.description))
          .map((it) => `${subpath}: ${it.name}: ${it.description.slice(0, 40)}`)
      )
    );

    assert.deepEqual(headless, [], 'a description that starts in lower case: give it a subject');
  });

  it('should say what a declaration is and not the one the bundler renamed beside it', () => {
    // the chunk declares `HostProps$1` first, and its comment is not `HostProps`'s
    const host = exportsOf('jsx-runtime').find((it) => it.name === 'HostProps');

    assert.match(host?.description ?? '', /^What a host element accepts/u);
  });

  it('should nest its headings without skipping a level, under the one h1', () => {
    for (const page of pages) {
      const depths = headingsOf(parseMarkdown(page.source)).map((heading) => heading.depth);

      assert.equal(depths[0], 1, page.entry.slug);
      depths.slice(1).forEach((depth, at) => {
        assert.ok(depth >= 2 && depth <= depths[at]! + 1, `${page.entry.slug}: h${depth}`);
      });
    }
  });

  it("should leave the README's rule between sections, and its stub, out of a page", () => {
    for (const page of pages) {
      assert.ok(!/\n---\s*\n+## Exports\n/u.test(page.source), page.entry.slug);
    }
    assert.ok(!modulePage('testing')!.source.includes('the whole catalogue of subpaths'));
  });

  it('should be the markdown the route and the corpus both serve', () => {
    for (const entry of MODULES) {
      const page = docsPage(moduleHref(entry.slug));

      assert.equal(page?.kind, 'module', entry.slug);
      assert.equal(page?.markdown, modulePage(entry.slug)?.source, entry.slug);
    }
    assert.equal(docsPage('/docs/modules/nothing'), undefined);
    assert.equal(docsPage('/docs/modules/trash/more'), undefined);
  });

  it('should come after the components in the sidebar and in the corpus', () => {
    const ids = docsSidebar().map((section) => section.id);

    assert.ok(ids.indexOf('modules') === ids.indexOf('components') + 1);
    const hrefs = docsPages().map((page) => page.href);
    assert.ok(hrefs.includes(MODULES_HREF));
    for (const entry of MODULES) {
      assert.ok(hrefs.includes(moduleHref(entry.slug)), entry.slug);
    }
  });
});

describe('the modules index', () => {
  it('should have a heading for each group, which is the anchor the sidebar links to', () => {
    const ids = new Set(headingsOf(parseMarkdown(modulesIndexSource())).map((it) => it.id));

    for (const group of MODULE_GROUPS) {
      assert.ok(ids.has(moduleGroupHref(group.id).split('#')[1]!), group.id);
    }
  });

  it('should link every module, under its group', () => {
    const source = modulesIndexSource();

    for (const group of MODULE_GROUPS) {
      assert.ok(source.includes(`\n## ${group.title}\n`), group.id);
    }
    for (const entry of MODULES) {
      assert.ok(source.includes(`](${moduleHref(entry.slug)}): ${entry.description}`), entry.slug);
    }
  });
});

describe("a module page's sidebar", () => {
  const groups = moduleGroups();

  it('should be the way back to the index, then its group with the page marked', () => {
    const scoped = moduleSidebar(groups, moduleHref('trash'));

    assert.deepEqual(scoped?.[0]?.links, [{ label: '← All modules', href: MODULES_HREF }]);
    assert.equal(scoped?.[1]?.id, 'system');
    assert.ok(scoped?.[1]?.links.some((link) => link.href === moduleHref('trash')));
  });

  it('should leave every other page the whole sidebar', () => {
    for (const path of ['/docs/getting-started', MODULES_HREF, '/docs/components/select']) {
      assert.equal(moduleSidebar(groups, path), undefined, path);
    }
  });
});

describe('a section of the README', () => {
  const lines = [
    '# Top',
    '## One',
    'one',
    '```sh',
    '# a comment, not a heading',
    '## nor this',
    '```',
    '### Child',
    'child',
    '## Two',
    'two',
  ];

  it('should run to the next heading as shallow as its own', () => {
    assert.deepEqual(sectionOf(lines, 'One')?.body.slice(-2), ['### Child', 'child']);
    assert.equal(sectionOf(lines, 'One')?.depth, 2);
    assert.equal(sectionOf(lines, 'Two')?.body.join(), 'two');
  });

  it('should read a fence as code, whatever its lines start with', () => {
    assert.equal(sectionOf(lines, 'nor this'), undefined);
    assert.equal(sectionOf(lines, 'a comment, not a heading'), undefined);
    assert.equal(sectionOf(lines, 'Missing'), undefined);
  });

  it('should move a heading and leave a fenced line alone', () => {
    assert.deepEqual(shiftHeadings(['#### Deep', '```', '#### code', '```'], 2), [
      '## Deep',
      '```',
      '#### code',
      '```',
    ]);
    assert.deepEqual(shiftHeadings(['# Shallow', '###### Deepest'], -2, 3), [
      '### Shallow',
      '###### Deepest',
    ]);
  });
});

describe('the first sentence of a comment', () => {
  it('should be the first sentence of the first paragraph, on one line', () => {
    assert.equal(
      firstSentence('Moves a file\nto the trash. It keeps going.\n\nSecond paragraph.'),
      'Moves a file to the trash.'
    );
  });

  it('should not end at a dot inside a name', () => {
    assert.equal(firstSentence('Reads `a.b` and then c.\n'), 'Reads `a.b` and then c.');
  });

  it('should be nothing for a comment that is only tags', () => {
    assert.equal(firstSentence('@internal'), '');
    assert.equal(firstSentence(''), '');
  });

  it('should show a link as the words it points at', () => {
    assert.equal(firstSentence('See {@link Foo} and {@link Bar the bar}.'), 'See Foo and the bar.');
  });
});

describe("a link in a module's page", () => {
  const link = moduleLink(new Set(['exports']));

  it('should keep a place on the page', () => {
    assert.equal(link('#exports'), '#exports');
  });

  it("should send a module's own heading to its page, and another heading to a place on it", () => {
    assert.equal(link('#sigilwrap'), moduleHref('wrap'));
    assert.equal(link('#translating'), `${moduleHref('i18n')}#translating`);
  });

  it('should leave the rest of the README to GitHub', () => {
    assert.match(link('#prompts') ?? '', /^https:\/\/github\.com\/.+\/README\.md#prompts$/u);
  });

  it('should follow a relative link from the package, as the README is read', () => {
    assert.equal(link('docs/testing.md#running'), '/docs/testing#running');
    assert.match(link('../mcp') ?? '', /^https:\/\/github\.com\/.+\/packages\/mcp$/u);
    assert.equal(link(undefined), undefined);
    assert.equal(link('https://example.com/'), 'https://example.com/');
  });
});
