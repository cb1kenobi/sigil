import type { Crumb } from '@/components/breadcrumb';
import { DocsMarkdown } from '@/components/docs-markdown';
import { DocsPageLinks } from '@/components/docs-page-links';
import { DocsRail } from '@/components/docs-rail';
import { PageHead } from '@/components/page-head';
import { outline, type Heading } from '@/lib/markdown-doc';
import type { PagerLink } from '@/lib/nav';
import { REPO_NEW_ISSUE_URL, repoFileUrl } from '@/lib/site';
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';

/**
 * A card at the foot of a page: the page before or after it, in its section.
 *
 * `surface` on a `line-panel` border, the direction in 13px `muted`
 * above the title in 16px at weight 600. The arrow is decoration: the word
 * above it already says which way it goes.
 */
function PagerCard({
  className = '',
  direction,
  link,
}: {
  className?: string;
  direction: 'Previous' | 'Next';
  link: PagerLink;
}) {
  const next = direction === 'Next';

  return (
    <Link
      href={link.href}
      rel={next ? 'next' : 'prev'}
      className={`flex flex-col gap-1 border border-line-panel bg-surface px-[18px] py-4 transition-colors hover:border-brand ${
        next ? 'items-end text-right' : ''
      } ${className}`}
    >
      <span className="text-[13px] text-muted">{direction}</span>
      <span className="text-base font-semibold text-fg">
        {next ? null : (
          <span aria-hidden="true" className="mr-1.5">
            ←
          </span>
        )}
        {link.title}
        {next ? (
          <span aria-hidden="true" className="ml-1.5">
            →
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/**
 * A docs page: the head across the window with the breadcrumb, the title and the
 * lede, then the markdown, the Previous and Next cards, and "On this page".
 *
 * The sidebar is not here. It is the layout's, so that it is one element that
 * survives from page to page; what a page renders is the three parts
 * that change, as siblings, which the layout's grid places around it (`docs-grid`).
 *
 * @param props.title - The page's `h1`. Not read from the markdown: a reference
 *   page's title is its front matter's, and a guide's is the same text.
 * @param props.mono - Set the title in the mono face, for a command.
 * @param props.intro - What goes before the markdown, for a page that says more
 *   than its source does: the command reference's index.
 * @param props.lede - What the head says under the title. Defaults to the
 *   markdown's own lede, which is then not drawn again under it.
 * @param props.source - The markdown. Its own `h1` is not drawn twice.
 * @param props.link - Where a relative link in the markdown goes on this site.
 * @param props.plugins - What `DocsMarkdown` adds for this kind of page.
 * @param props.repoPath - The page's source file, from the repository's root.
 * @param props.wide - The About page's type, which the design sets larger than a guide's: the
 *   title at `page-wide` and the `h2`s at `about-h2`.
 */
export function DocsPage({
  crumbs,
  headings,
  intro,
  lede,
  link,
  mono = false,
  pager,
  plugins,
  repoPath,
  source,
  title,
  wide = false,
}: {
  crumbs: readonly Crumb[];
  headings: readonly Heading[];
  intro?: ReactNode;
  lede?: ReactNode;
  link: (href: string | undefined) => string | undefined;
  mono?: boolean;
  pager: { previous?: PagerLink; next?: PagerLink };
  plugins?: ComponentProps<typeof DocsMarkdown>['plugins'];
  repoPath: string;
  source: string;
  title: string;
  wide?: boolean;
}) {
  const editHref = repoFileUrl(repoPath);
  // the paragraph after the title is the head's, unless the page brought its own
  const own = lede === undefined && outline(source).lede !== undefined;

  return (
    <>
      <PageHead className="docs-head" crumbs={crumbs} width="layout-docs">
        <h1
          className={`text-fg-strong ${
            mono
              ? 'font-mono text-[30px] sm:text-[40px]'
              : wide
                ? 'text-[40px] leading-[1.05] sm:text-page-wide'
                : 'text-[38px] sm:text-page'
          }`}
        >
          {title}
        </h1>

        <div className="max-w-[44em]">
          {own ? <DocsMarkdown link={link} part="lede" source={source} /> : lede}
        </div>
      </PageHead>

      <div className="docs-body gutter pt-6 pb-24 md:px-0 md:pt-10">
        {intro}

        <DocsMarkdown
          link={link}
          part={own ? 'rest' : undefined}
          plugins={plugins}
          source={source}
          wide={wide}
        />

        {pager.previous || pager.next ? (
          <nav
            aria-label="Previous and next pages"
            className="mt-10 grid gap-4 border-t border-line pt-7 sm:grid-cols-2"
          >
            {pager.previous ? <PagerCard direction="Previous" link={pager.previous} /> : null}
            {pager.next ? (
              <PagerCard
                className={pager.previous ? '' : 'sm:col-start-2'}
                direction="Next"
                link={pager.next}
              />
            ) : null}
          </nav>
        ) : null}

        {/* the rail's own two links, for the widths with no rail */}
        <div className="mt-10 flex flex-wrap gap-x-6 gap-y-2 text-[13px] min-[1100px]:hidden">
          <DocsPageLinks editHref={editHref} reportHref={REPO_NEW_ISSUE_URL} />
        </div>
      </div>

      <DocsRail editHref={editHref} headings={headings} reportHref={REPO_NEW_ISSUE_URL} />
    </>
  );
}
