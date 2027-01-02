import { DocsPage } from '@/components/docs-page';
import { headingsOf, parseMarkdown } from '@/lib/markdown-doc';
import { modulesIndexSource } from '@/lib/module-data';
import { MODULES_HREF, MODULES_LEDE } from '@/lib/modules';
import { guideHref } from '@/lib/nav';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata({
  path: MODULES_HREF,
  title: 'Modules',
  description: MODULES_LEDE,
});

/**
 * `/docs/modules`: every published subpath that is not a component, by subject
 * (SIG-494).
 *
 * In the `(sidebar)` group, unlike the components' index: it is a list of
 * links with the sidebar beside it, the same shape as any other docs page, and
 * it is generated from `src/lib/modules.ts` as a markdown page so that its
 * `.md` copy, its search record and its place in `llms.txt` are the one
 * source. Its links are the site's own routes.
 */
export default function ModulesIndex() {
  const source = modulesIndexSource();
  const headings = headingsOf(parseMarkdown(source)).filter(
    (heading) => heading.depth === 2 && heading.id !== ''
  );

  return (
    <DocsPage
      crumbs={[{ label: 'Docs', href: guideHref('getting-started') }, { label: 'Modules' }]}
      headings={headings}
      link={(href) => href}
      pager={{}}
      repoPath="website/src/lib/modules.ts"
      source={source}
      title="Modules"
    />
  );
}
