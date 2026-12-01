import { GALLERY_LEDE } from '@/lib/gallery';
import { OG_CONTENT_TYPE, OG_SIZE, sectionCard } from '@/lib/og';

export const alt = 'sigil examples: recordings of the full-screen apps.';
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return sectionCard('Examples', GALLERY_LEDE);
}
