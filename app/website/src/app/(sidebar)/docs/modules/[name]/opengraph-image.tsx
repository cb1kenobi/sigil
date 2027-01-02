import { importPath } from '@/lib/module-data';
import { moduleEntry } from '@/lib/modules';
import { OG_CONTENT_TYPE, OG_SIZE, sectionCard } from '@/lib/og';
export { generateStaticParams } from './page';
// as the page: a card does not inherit this, and draws for any name without it
export const dynamicParams = false;

export const alt = 'sigil module documentation';
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

/** A card per module, from its import path and its one sentence. */
export default async function Image({ params }: { params: Promise<{ name: string }> }) {
  const entry = moduleEntry((await params).name);

  return sectionCard(entry ? importPath(entry.slug) : 'Modules', entry?.description);
}
