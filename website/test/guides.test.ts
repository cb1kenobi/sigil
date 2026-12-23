import { COMPONENTS, COMPONENTS_HREF, componentHref } from '../src/lib/components.ts';
import { guideLink } from '../src/lib/guide-links.ts';
import { GUIDES_DIR, guide, guides } from '../src/lib/guides.ts';
import { includesOf } from '../src/lib/includes.ts';
import { headingsOf, parseMarkdown } from '../src/lib/markdown-doc.ts';
import { GUIDE_SLUGS, guideHref } from '../src/lib/nav.ts';
import { REPO_URL } from '../src/lib/site.ts';
import assert from 'node:assert/strict';
import fs, { readFileSync, readdirSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, join } from 'node:path';
import { describe, it } from 'node:test';

/**
 * The guides are `packages/sigil/docs/*.md`, rendered in place, and
 * `markdown-links.test.ts` in that package is what says their links are true on
 * GitHub. What this holds is that they are true here as well: a link that test
 * accepts has to land on a route and on a heading this site renders.
 */

/** Every link and definition in a markdown file, outside code. */
function linksOf(source: string): string[] {
  const found: string[] = [];
  const visit = (node: { type: string; url?: string; children?: unknown[] }) => {
    if (node.type === 'link' || node.type === 'definition') {
      found.push(node.url ?? '');
    }
    for (const child of node.children ?? []) {
      visit(child as Parameters<typeof visit>[0]);
    }
  };
  visit(parseMarkdown(source));
  return found;
}

describe('the guides', () => {
  it('should be every markdown file in packages/sigil/docs, so a new one is placed on purpose', () => {
    // or a file a guide includes, which is a block on that guide's page and no
    // page of its own: the agent instructions
    const included = GUIDE_SLUGS.flatMap((slug) =>
      includesOf(readFileSync(join(GUIDES_DIR, `${slug}.md`), 'utf-8'))
    );
    const files = readdirSync(GUIDES_DIR)
      .filter((name) => name.endsWith('.md') && !included.includes(name))
      .map((name) => name.slice(0, -'.md'.length))
      .toSorted();

    assert.deepEqual(included, ['agents.md']);
    assert.deepEqual(files, [...GUIDE_SLUGS].toSorted());
  });

  it('should parse a guide once, and again when it or a file it includes changes (SIG-1427)', (t) => {
    const slug = 'getting-started';
    const before = guide(slug)!;

    // the same object, so whoever asks for every guide for each link pays for one parse
    assert.equal(guide(slug), before);
    assert.equal(
      guides().find((it) => it.slug === slug),
      before
    );

    const read = fs.readFileSync;
    let edited = '';
    t.mock.method(fs, 'readFileSync', (...args: Parameters<typeof read>) => {
      const text = read(...args);
      return typeof text === 'string' && basename(String(args[0])) === edited
        ? `${text}\nAn edit.\n`
        : text;
    });
    syncBuiltinESMExports();
    t.after(() => {
      t.mock.restoreAll();
      syncBuiltinESMExports();
    });

    for (edited of [`${slug}.md`, 'agents.md']) {
      const after = guide(slug)!;
      assert.notEqual(after, before);
      assert.match(after.source, /An edit\./u);
    }
    edited = '';
    assert.deepEqual(guide(slug), before);
  });

  it('should each have a title, a description and sections', () => {
    for (const it of guides()) {
      assert.notEqual(it.title, it.slug, it.slug);
      assert.ok(it.description.length > 20 && it.description.length <= 200, it.slug);
      assert.ok(it.sections.length > 1, it.slug);
      assert.ok(
        it.sections.every((section) => section.id !== '' && section.depth === 2),
        it.slug
      );
    }
  });

  it('should have the parser reference as one page of its 18 sections', () => {
    assert.equal(guide('parser')?.sections.length, 18);
  });

  it('should anchor each error code at the code in lower case, which is what an error message links to', () => {
    // `packages/sigil/src/util/diagnostic.ts` writes `#` and the lower-cased code
    // into every coded error, and `_` is kept by this site's slug as it is by GitHub's
    const sections = guide('errors')?.sections ?? [];

    assert.ok(sections.length > 1);
    for (const section of sections) {
      assert.match(section.text, /^SIGIL_[A-Z]+(?:_[A-Z]+)*$/u);
      assert.equal(section.id, section.text.toLowerCase());
    }
  });

  it('should have a description that is the first sentence and not a cut-off one', () => {
    assert.match(guide('getting-started')?.description ?? '', /^This guide builds a small CLI/);
    assert.match(guide('parser')?.description ?? '', /^The parser is a multi-pass/);
    for (const it of guides()) {
      assert.match(it.description, /[.!?]$/, it.slug);
    }
  });

  it('should end Getting started with the agent instructions, at the address the home page links to', () => {
    const it = guide('getting-started')!;
    const at = it.sections.findIndex((section) => section.id === 'agents');

    assert.equal(it.sections[at]?.text, 'Use sigil with an agent');
    assert.equal(it.sections[at + 1]?.id, 'where-next');
    // the block itself, filled in, and nothing of the directive left over
    assert.match(
      it.source,
      /^```md title="AGENTS\.md · sigil v\d+\.\d+\.\d+[^"]*" event=agent_instructions_copied$/m
    );
    assert.doesNotMatch(it.source, /<!--\s*\/?include|\{\{/);
  });

  it('should open Getting started with the install box, for the command the guide shows', () => {
    assert.match(
      guide('getting-started')!.source,
      /^```sh install=cli location=getting-started\nnpm create @ttylabs\/sigil@latest my-cli\n```$/m
    );
  });

  it('should say nothing for a slug that is not a guide', () => {
    assert.equal(guide('nope'), undefined);
    assert.equal(guide('../README'), undefined);
  });
});

describe('a link in a guide', () => {
  const headings = new Map(
    guides().map((it) => [it.slug, new Set(headingsOf(parseMarkdown(it.source)).map((h) => h.id))])
  );

  it('should have been found, so that this is testing something', () => {
    const all = guides().flatMap((it) => linksOf(it.source));

    assert.ok(all.length > 20);
    assert.ok(all.some((href) => href.startsWith('#')));
    assert.ok(all.some((href) => href.startsWith('../README.md#')));
    assert.ok(all.some((href) => href.startsWith('parser.md')));
  });

  it('should land on a route of this site or a file on GitHub, never on a relative path', () => {
    for (const it of guides()) {
      for (const href of linksOf(it.source)) {
        const to = guideLink(href);

        assert.ok(
          to !== undefined &&
            (to.startsWith('#') ||
              to.startsWith('/docs/') ||
              to.startsWith(`${REPO_URL}/blob/main/`) ||
              /^https?:/.test(to)),
          `${it.slug}: ${href} -> ${to}`
        );
      }
    }
  });

  it('should land on a heading the site renders, for every fragment the guides use', () => {
    let checked = 0;

    for (const it of guides()) {
      for (const href of linksOf(it.source)) {
        const to = guideLink(href) ?? '';
        const fragment = to.includes('#') ? to.slice(to.indexOf('#') + 1) : undefined;
        const page = to.startsWith('#') ? it.slug : /^\/docs\/([^#/]+)/.exec(to)?.[1];

        if (fragment === undefined || page === undefined) {
          continue;
        }

        checked++;
        assert.ok(
          headings.get(page)?.has(decodeURIComponent(fragment)),
          `${it.slug}: ${href} -> ${to} is no heading on /docs/${page}`
        );
      }
    }

    assert.ok(checked > 5, 'a reader that found nothing would pass every case above');
  });

  it('should turn a link to a sibling guide into its page, keeping the fragment', () => {
    assert.equal(guideLink('parser.md'), guideHref('parser'));
    assert.equal(guideLink('./parser.md#data-types'), '/docs/parser#data-types');
    assert.equal(guideLink('getting-started.md#build-it'), '/docs/getting-started#build-it');
  });

  it('should turn a link to anything else in the repository into that file on GitHub', () => {
    assert.equal(
      guideLink('../README.md#typed-argv'),
      `${REPO_URL}/blob/main/packages/sigil/README.md#typed-argv`
    );
    assert.equal(guideLink('../../cli/README.md'), `${REPO_URL}/blob/main/packages/cli/README.md`);
    assert.equal(guideLink('../src/'), `${REPO_URL}/blob/main/packages/sigil/src`);
  });

  it("should turn a link to a component's own source file into its page", () => {
    assert.equal(guideLink('../src/components/list-view.ts'), '/docs/components/list-view');
    assert.equal(guideLink('../src/components/treemap.ts'), '/docs/components/treemap');
    // a file that is not named after a component, and a fragment, mean the source
    assert.equal(
      guideLink('../src/components/prompt.ts'),
      `${REPO_URL}/blob/main/packages/sigil/src/components/prompt.ts`
    );
    assert.equal(
      guideLink('../src/components/treemap.ts#L10'),
      `${REPO_URL}/blob/main/packages/sigil/src/components/treemap.ts#L10`
    );
  });

  it('should link full-screen-apps to the component pages it introduces, each by its own name', () => {
    // each link with its text, so that a link that lands on the wrong page -- a
    // typo that still names a real file, two hrefs swapped -- fails here
    const found: { text: string; to: string | undefined }[] = [];
    const visit = (node: { type: string; url?: string; value?: string; children?: unknown[] }) => {
      if (node.type === 'link') {
        const text = (node.children ?? [])
          .map((child) => (child as { value?: string }).value ?? '')
          .join('');
        found.push({ text, to: guideLink(node.url) });
      }
      for (const child of node.children ?? []) {
        visit(child as Parameters<typeof visit>[0]);
      }
    };
    visit(parseMarkdown(guide('full-screen-apps')!.source));

    const pages = found.filter(({ to }) => to?.startsWith(`${COMPONENTS_HREF}/`));
    for (const { text, to } of pages) {
      const entry = COMPONENTS.find(({ slug }) => componentHref(slug) === to);
      assert.ok(entry?.exports.includes(text.replace(/\(\)$/u, '')), `${text} -> ${to}`);
    }
    assert.deepEqual(
      [...new Set(pages.map(({ to }) => to))].toSorted(),
      [
        'data-table',
        'diff-view',
        'key-help',
        'list-view',
        'markdown-viewer',
        'modal',
        'panel',
        'toast',
        'tree-list-view',
        'treemap',
      ]
        .map(componentHref)
        .toSorted()
    );
  });

  it('should leave a fragment, an absolute URL and an absolute path as they were written', () => {
    assert.equal(guideLink('#build-it'), '#build-it');
    assert.equal(guideLink('https://example.com/a#b'), 'https://example.com/a#b');
    assert.equal(guideLink('mailto:a@example.com'), 'mailto:a@example.com');
    assert.equal(guideLink('/docs/parser'), '/docs/parser');
    assert.equal(guideLink(undefined), undefined);
  });

  it('should not turn a markdown file that is not a guide into a route', () => {
    assert.equal(guideLink('nope.md'), `${REPO_URL}/blob/main/packages/sigil/docs/nope.md`);
  });
});

describe('a link to the repository on GitHub, as a shipped guide spells one that leaves its package', () => {
  const blob = `${REPO_URL}/blob/main`;
  const tree = `${REPO_URL}/tree/main`;

  it('should go where the relative spelling of it goes', () => {
    // SIG-1111: the tarball's copy of a guide cannot say `../src/components/panel.ts`
    // and names the file's address on `main` instead; the site reads it back
    assert.equal(
      guideLink(`${blob}/packages/sigil/src/components/list-view.ts`),
      guideLink('../src/components/list-view.ts')
    );
    assert.equal(
      guideLink(`${blob}/packages/sigil/src/components/list-view.ts`),
      '/docs/components/list-view'
    );
    assert.equal(guideLink(`${tree}/packages/sigil/src/components`), COMPONENTS_HREF);
    assert.equal(guideLink(`${tree}/packages/sigil/src/components/`), COMPONENTS_HREF);
    assert.equal(
      guideLink(`${blob}/packages/sigil/docs/parser.md#commands`),
      '/docs/parser#commands'
    );
  });

  it('should leave what it does not map as it was written', () => {
    assert.equal(guideLink(`${tree}/examples/hello`), `${tree}/examples/hello`);
    assert.equal(
      guideLink(`${blob}/packages/cli/README.md#the-command-reference`),
      `${blob}/packages/cli/README.md#the-command-reference`
    );
    assert.equal(
      guideLink(`${blob}/packages/sigil/src/components/treemap.ts#L10`),
      `${blob}/packages/sigil/src/components/treemap.ts#L10`
    );
    // another branch, or another repository, is another site's link
    assert.equal(
      guideLink(`${REPO_URL}/blob/next/packages/sigil/src/components/treemap.ts`),
      `${REPO_URL}/blob/next/packages/sigil/src/components/treemap.ts`
    );
  });
});

describe('a link to the components index', () => {
  it('should turn the directory of the components into the components index', () => {
    // the one spelling of the index that GitHub can follow as well: it lists
    // the directory there, and an absolute `/docs/components` fails the link check
    assert.equal(guideLink('../src/components/'), COMPONENTS_HREF);
    assert.equal(guideLink('../src/components'), COMPONENTS_HREF);
    assert.equal(guideLink('./../src/components/'), COMPONENTS_HREF);
    // About is in the root `docs/`, so the same directory is spelled from there
    assert.equal(guideLink('../packages/sigil/src/components/', 'docs'), COMPONENTS_HREF);
  });

  it('should leave a fragment on it, and any other directory, on GitHub', () => {
    assert.equal(
      guideLink('../src/components/#prompts'),
      `${REPO_URL}/blob/main/packages/sigil/src/components#prompts`
    );
    assert.equal(guideLink('../src/'), `${REPO_URL}/blob/main/packages/sigil/src`);
    assert.equal(
      guideLink('../../cli/src/components/'),
      `${REPO_URL}/blob/main/packages/cli/src/components`
    );
  });

  it('should be linked from full-screen-apps, so the rule has a reader', () => {
    const to = linksOf(guide('full-screen-apps')!.source).map((href) => guideLink(href));

    assert.ok(to.includes(COMPONENTS_HREF), to.join('\n'));
  });
});
