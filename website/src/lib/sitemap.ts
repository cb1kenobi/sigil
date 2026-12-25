import { COMPONENTS, COMPONENTS_HREF, componentHref } from './components.ts';
import { demos } from './demo-data.ts';
import { demoHref, demoRepoPath } from './demos.ts';
import { FEATURES_HREF } from './features.ts';
import { GALLERY_HREF } from './gallery.ts';
import { markdownPages } from './guides.ts';
import { lastModified } from './last-modified.ts';
import { MODULES, MODULES_HREF, moduleHref } from './modules.ts';
import { guideHref } from './nav.ts';
import { referenceDocs, referenceFile, referenceHref } from './reference.ts';
import { absoluteUrl } from './site.ts';
import type { MetadataRoute } from 'next';

/**
 * Every page the site wants crawled.
 *
 * Ported from titaniumsdk.com's `lib/sitemap.ts`. A sitemap is wrong in ways
 * that never throw -- a duplicate, a relative URL, a page that is not there --
 * so the rules are here, where `test/sitemap.test.ts` can hold them, rather than
 * in the `sitemap.ts` route, which is only the file convention.
 *
 * ## Sections
 *
 * Each part of the site is a function returning its own entries, and
 * `SECTIONS` lists them. A new part of the site is one more function that reads
 * the same source as its `generateStaticParams` (so the sitemap cannot name a URL
 * that is a 404) and one more line in the list. Nothing else changes.
 *
 * ## Dates
 *
 * `lastModified` is the commit date of the page's own file, which is the only
 * date that cannot drift from the content. A page with no file of its own has no
 * date, which is honest: claiming today would be a lie a crawler learns to
 * ignore. See `lastModified()` for where git has no answer.
 */

type Entry = MetadataRoute.Sitemap[number];

/** The home page. It has no content file of its own, so no date. */
function home(): Entry[] {
  return [{ url: absoluteUrl('/') }];
}

/**
 * The command reference: the index and one page per command.
 *
 * `referenceDocs()` is the set the route builds its pages from, and
 * `referenceHref()` the function the nav links through, so an entry here is a
 * page that exists at the address the site links to.
 */
function reference(): Entry[] {
  return referenceDocs().map((doc) => {
    const modified = lastModified(referenceFile(doc.slug));

    return {
      url: absoluteUrl(referenceHref(doc.slug)),
      ...(modified ? { lastModified: modified } : {}),
    };
  });
}

/**
 * The guides and About: one page each, dated by its own markdown file.
 *
 * A guide's file is `packages/sigil/docs/<slug>.md` and About's is
 * `docs/about.md`, both outside `website/`, so the date is of the page itself
 * and moves when the page does -- which is also why `turbo.json` lists them as
 * inputs. `guides()` is what `generateStaticParams` builds the guides' routes
 * from, and About is a route of its own.
 */
function docs(): Entry[] {
  return markdownPages().map((page) => {
    const modified = lastModified(page.file);

    return {
      url: absoluteUrl(guideHref(page.slug)),
      ...(modified ? { lastModified: modified } : {}),
    };
  });
}

/**
 * The components index and one page per component.
 *
 * The index is dated by `src/lib/components.ts`, which decides what it lists,
 * and a component's page by its capture, which is written whenever what the page
 * shows of it -- its output, options or keys -- changes. `COMPONENTS` is the list
 * the route's `generateStaticParams` reads, so no entry here is a 404.
 */
function components(): Entry[] {
  const dated = (url: string, file: string): Entry => {
    const modified = lastModified(file);
    return { url: absoluteUrl(url), ...(modified ? { lastModified: modified } : {}) };
  };

  return [
    dated(COMPONENTS_HREF, 'src/lib/components.ts'),
    ...COMPONENTS.map((entry) =>
      dated(componentHref(entry.slug), `src/transcripts/components/${entry.slug}.json`)
    ),
  ];
}

/**
 * The modules' index and one page per module (SIG-494).
 *
 * A module's page is made of the package's README and its built declarations, so
 * the README's commit date is the one it can honestly claim: it moves when any
 * module's prose does, which is a date too recent for some pages and never too
 * old for any. The index is dated by the list that decides what it holds.
 * `MODULES` is the list the route's `generateStaticParams` reads.
 */
function modules(): Entry[] {
  const dated = (url: string, file: string): Entry => {
    const modified = lastModified(file);
    return { url: absoluteUrl(url), ...(modified ? { lastModified: modified } : {}) };
  };

  return [
    dated(MODULES_HREF, 'src/lib/modules.ts'),
    ...MODULES.map((entry) => dated(moduleHref(entry.slug), '../packages/sigil/README.md')),
  ];
}

/**
 * The examples gallery and a page for each of the demos below the apps (SIG-272).
 *
 * The gallery is dated by the list that decides what it shows. A recording is a
 * file of its own and changes without the page's source doing so, but a date is
 * the commit date of one file (`lastModified()`), and the list is the file whose
 * edit is a change to what the page says. A demo's page is dated by the demo,
 * which is what it is made of; `demos()` is the list the route's
 * `generateStaticParams` reads, so no entry here is a 404.
 */
function gallery(): Entry[] {
  const dated = (url: string, file: string): Entry => {
    const modified = lastModified(file);
    return { url: absoluteUrl(url), ...(modified ? { lastModified: modified } : {}) };
  };

  return [
    dated(GALLERY_HREF, 'src/lib/gallery.ts'),
    ...demos().map((demo) =>
      dated(demoHref(demo.folder, demo.name), `../${demoRepoPath(demo.folder, demo.name)}`)
    ),
  ];
}

/** The Features page, dated by the list it is made of. */
function features(): Entry[] {
  const modified = lastModified('src/lib/features.ts');
  return [{ url: absoluteUrl(FEATURES_HREF), ...(modified ? { lastModified: modified } : {}) }];
}

/** Every section, in the order its entries are listed. */
const SECTIONS: readonly (() => Entry[])[] = [
  home,
  features,
  docs,
  components,
  modules,
  gallery,
  reference,
];

/** @returns The entries, absolute and without duplicates. */
export function sitemapEntries(): Entry[] {
  const seen = new Set<string>();

  return SECTIONS.flatMap((section) => section()).filter(({ url }) => {
    if (seen.has(url)) {
      return false;
    }
    seen.add(url);
    return true;
  });
}
