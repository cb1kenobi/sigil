import { DocsPage } from '@/components/docs-page';
import { README_REPO_PATH, modulePage } from '@/lib/module-data';
import { MODULES, MODULES_HREF, moduleHref } from '@/lib/modules';
import { guideHref } from '@/lib/nav';
import { pageMetadata } from '@/lib/seo';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

/**
 * One page per module, from the list in `src/lib/modules.ts` (SIG-494).
 *
 * The page is generated: its prose is the README's section for the subpath and
 * its Exports table is read off the built declarations (`module-data.ts`), so
 * the content is the package's own and the website adds no sentence of it.
 * `dynamicParams` is off so that a name that is not a module is a 404, which the
 * 404 page then suggests the nearest one for.
 */
export const dynamicParams = false;

export function generateStaticParams() {
  return MODULES.map((entry) => ({ name: entry.slug }));
}

export async function generateMetadata({
  params,
}: PageProps<'/docs/modules/[name]'>): Promise<Metadata> {
  const it = modulePage((await params).name);

  return it
    ? pageMetadata({
        path: moduleHref(it.entry.slug),
        title: it.title,
        description: it.description,
      })
    : {};
}

export default async function Module({ params }: PageProps<'/docs/modules/[name]'>) {
  const it = modulePage((await params).name);

  if (!it) {
    notFound();
  }

  return (
    <DocsPage
      crumbs={[
        { label: 'Docs', href: guideHref('getting-started') },
        { label: 'Modules', href: MODULES_HREF },
        { label: it.entry.name },
      ]}
      headings={it.sections.filter((section) => section.id !== '')}
      link={it.link}
      mono
      pager={{}}
      repoPath={README_REPO_PATH}
      source={it.source}
      title={it.title}
    />
  );
}
