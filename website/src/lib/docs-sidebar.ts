import { COMPONENTS, FAMILIES, componentHref } from './components.ts';
import { guides } from './guides.ts';
import { MODULES, MODULE_GROUPS, moduleHref } from './modules.ts';
import { guideHref, sidebarSections, type SidebarLink, type SidebarSection } from './nav.ts';
import { referenceDocs, referenceHref } from './reference.ts';

/**
 * What the sidebar is built from, read off disk.
 *
 * The half of `sidebarSections()` that is not in `nav.ts`, because it reads
 * files and `nav.ts` is imported by the header, which is a client component.
 */

/** The guides' links, in reading order. */
export function guideLinks(): SidebarLink[] {
  return guides().map((guide) => ({ label: guide.title, href: guideHref(guide.slug) }));
}

/** The commands' links, in the order of the commands they document. */
export function commandLinks(): SidebarLink[] {
  return referenceDocs().map((doc) => ({ label: doc.title, href: referenceHref(doc.slug) }));
}

/**
 * The parser reference's sections, as links to them.
 *
 * Every `h2` of `parser.md`, so the sidebar and the rail say the same sixteen
 * things, and a heading renamed in the guide is renamed here with it.
 */
export function parserLinks(): SidebarLink[] {
  const parser = guides().find((guide) => guide.slug === 'parser');

  return (parser?.sections ?? [])
    .filter((section) => section.id !== '')
    .map((section) => ({ label: section.text, href: `${guideHref('parser')}#${section.id}` }));
}

/**
 * Each group's modules, as sidebar sections, for `moduleSidebar()`.
 *
 * Built here for the reason `componentFamilies()` is: the list stays out of the
 * header's client bundle.
 */
export function moduleGroups(): SidebarSection[] {
  return MODULE_GROUPS.map((group) => ({
    id: group.id,
    label: group.title,
    links: MODULES.filter((entry) => entry.group === group.id).map((entry) => ({
      label: entry.name,
      href: moduleHref(entry.slug),
      mono: true,
    })),
  }));
}

/** The whole sidebar. */
export function docsSidebar(): SidebarSection[] {
  return sidebarSections({
    commands: commandLinks(),
    guides: guideLinks(),
    parser: parserLinks(),
  });
}

/**
 * Each family's components, as sidebar sections, for `componentSidebar()`.
 *
 * Built here rather than in `nav.ts` so that the component list stays out of
 * the header's client bundle: the layout hands these to the sidebar, which
 * picks the one the page is in.
 */
export function componentFamilies(): SidebarSection[] {
  return FAMILIES.map((family) => ({
    id: family.id,
    label: family.title,
    links: COMPONENTS.filter((entry) => entry.family === family.id).map((entry) => ({
      label: entry.name,
      href: componentHref(entry.slug),
      mono: true,
    })),
  }));
}
