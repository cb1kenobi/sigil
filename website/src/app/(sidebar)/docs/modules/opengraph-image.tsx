import { MODULES_LEDE } from '@/lib/modules';
import { OG_CONTENT_TYPE, OG_SIZE, sectionCard } from '@/lib/og';

export const alt = 'sigil modules';
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

/** The modules index's card. */
export default function Image() {
  return sectionCard('Modules', MODULES_LEDE);
}
