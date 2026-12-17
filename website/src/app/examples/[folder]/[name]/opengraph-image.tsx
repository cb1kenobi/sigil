import { demoEntry } from '@/lib/demo-data';
import { demoTitle, plainSentence } from '@/lib/demos';
import { OG_CONTENT_TYPE, OG_SIZE, sectionCard } from '@/lib/og';
export { generateStaticParams } from './page';

export const alt = 'A sigil demo';
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

/** A card per demo, with its name and what it is. */
export default async function Image({
  params,
}: {
  params: Promise<{ folder: string; name: string }>;
}) {
  const { folder, name } = await params;
  const demo = demoEntry(folder, name);

  return sectionCard(
    demo ? demoTitle(demo.name) : 'Examples',
    demo && plainSentence(demo.sentence)
  );
}
