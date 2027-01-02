import { DocsSidebar } from '@/components/docs-sidebar';
import { componentFamilies, docsSidebar, moduleGroups } from '@/lib/docs-sidebar';

/**
 * The docs layout: the sidebar, and beside it whatever the page draws.
 *
 * A route group, so it adds nothing to an address and reaches the pages that
 * have a sidebar and none that do: `/docs/[slug]` and `/reference` are in it,
 * and the components index (SIG-263), which is a page with no sidebar of its
 * own, is not. The sidebar is here and not in each page so that it is one
 * element that survives from page to page, with its scroll and its disclosure
 * where the reader left them.
 *
 * A grid (`docs-grid` in `globals.css`): the sidebar here, and the head, the
 * content and the rail from the page, as siblings of it. The head is the width of
 * the window and the three under it line up with the 1440px container. The rail is
 * gone below 1100px, and below 768px the sidebar is a menu between the head and
 * the content.
 *
 * A component's page (SIG-264) has the same sidebar scoped to its family, which
 * the sidebar works out from the path: `componentSidebar()` in `nav.ts`. A
 * module's page (SIG-494) has it scoped to its group, by `moduleSidebar()`.
 */
export default function SidebarLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="docs-grid flex-1">
      <DocsSidebar
        families={componentFamilies()}
        groups={moduleGroups()}
        sections={docsSidebar()}
      />
      {children}
    </div>
  );
}
