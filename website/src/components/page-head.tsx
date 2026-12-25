import { Breadcrumb, type Crumb } from '@/components/breadcrumb';
import { Halftone } from '@/components/halftone';
import type { ReactNode } from 'react';

/**
 * The band every page but the home page opens with: the breadcrumb, the title
 * and what the page is for, over the halftone, the width of the window.
 *
 * A `div` and not a `<header>`: the page has one banner, which is the site's.
 *
 * @param props.children - The `h1`, and whatever goes under it.
 * @param props.className - Where a layout's grid puts it.
 * @param props.width - The container the header lines up with on this page.
 */
export function PageHead({
  children,
  className = '',
  crumbs,
  width = 'layout-page',
}: {
  children: ReactNode;
  className?: string;
  crumbs: readonly Crumb[];
  width?: 'layout-docs' | 'layout-page';
}) {
  return (
    <div className={`relative overflow-hidden border-b border-line ${className}`}>
      <Halftone variant="sweep" />
      <div className={`${width} relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12`}>
        <Breadcrumb crumbs={crumbs} />
        {children}
      </div>
    </div>
  );
}
