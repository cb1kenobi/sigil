'use client';

import { GithubLink } from '@/components/github-link';
import { MobileNav } from '@/components/mobile-nav';
import { SearchTrigger } from '@/components/search-trigger';
import { SiteLockup } from '@/components/site-lockup';
import { NAV_ITEMS, activeSection, isDocsPath } from '@/lib/nav';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

/** How far the page scrolls before the header has a ground of its own, in pixels. */
const CLEAR_FOR = 20;

/**
 * The header every page shares: sticky, 64px and a line.
 *
 * On the home page it is clear until the page scrolls, so that the hero's halftone
 * runs up behind it; everywhere else, and from then on, it is `bg`. The change is
 * at once, with no fade: halfway through one, the words under it show through.
 *
 * A client component for the two things it has to know: how far the page
 * has scrolled, and the pathname, for which section is current, and whether the page is a docs page, whose layout is
 * 1440px wide and which the header lines up with. A phone gets the lockup and a
 * menu button; the nav, search and GitHub link move into the menu below `md`.
 */
export function SiteHeader() {
  const pathname = usePathname();
  const active = activeSection(pathname);
  const width = isDocsPath(pathname) ? 'layout-docs' : 'layout-page';
  const [scrolled, setScrolled] = useState(false);
  const clear = pathname === '/' && !scrolled;

  useEffect(() => {
    const read = () => setScrolled(window.scrollY > CLEAR_FOR);
    read();
    window.addEventListener('scroll', read, { passive: true });
    return () => window.removeEventListener('scroll', read);
  }, []);

  return (
    <header
      className={`sticky top-0 z-40 border-b ${clear ? 'border-transparent' : 'border-line bg-bg'}`}
    >
      <div className={`${width} flex items-center gap-4 py-2.5 md:py-3 lg:gap-7`}>
        <SiteLockup variant="header" />

        <nav aria-label="Main" className="hidden md:block">
          <ul className="flex items-center gap-4 lg:gap-6">
            {NAV_ITEMS.map((item) => {
              const current = item.section === active;

              return (
                <li key={item.section}>
                  <Link
                    href={item.href}
                    aria-current={current ? 'page' : undefined}
                    className={`font-mono text-[14px] transition-colors ${
                      current ? 'text-brand' : 'text-fg-body hover:text-brand'
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="hidden grow md:block" />
        <div className="hidden items-center gap-3 md:flex">
          <SearchTrigger className="w-36 lg:w-60" />
          <GithubLink location="header" />
        </div>

        <MobileNav active={active} />
      </div>
    </header>
  );
}
