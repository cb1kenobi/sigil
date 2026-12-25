import { FAMILIES } from '../src/lib/components.ts';
import { docsPage } from '../src/lib/docs-pages.ts';
import { featureScreen } from '../src/lib/feature-screens.ts';
import { FEATURE_GROUPS, FEATURED_EXAMPLE } from '../src/lib/features.ts';
import { GALLERY } from '../src/lib/gallery.ts';
import { headingsOf, parseMarkdown } from '../src/lib/markdown-doc.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

describe('the Features page', () => {
  it('should link every feature to a page that exists, at a heading it has', () => {
    for (const { features } of FEATURE_GROUPS) {
      for (const { href, title } of features) {
        const [path = '', fragment] = href.split('#');
        const page = docsPage(path);
        assert.ok(page, `${title}: ${href}`);
        if (fragment !== undefined) {
          const ids = [
            ...headingsOf(parseMarkdown(page.markdown)).map((heading) => heading.id),
            // the components index's sections are the site's, and not headings of its Markdown
            ...FAMILIES.map((family) => family.id as string),
          ];
          assert.ok(ids.includes(fragment), `${title}: ${href}`);
        }
      }
    }
  });

  it('should say each feature once', () => {
    const titles = FEATURE_GROUPS.flatMap((group) => group.features.map((it) => it.title));
    assert.equal(new Set(titles).size, titles.length);
  });

  it('should have something to show for every group', () => {
    for (const { id } of FEATURE_GROUPS) {
      if (id === 'terminal-ui') {
        assert.ok(GALLERY.some((entry) => entry.slug === FEATURED_EXAMPLE));
      } else {
        assert.ok(featureScreen(id).rows.length > 0, id);
      }
    }
  });
});
