import { ScreenPreview } from '@/components/component-card';
import { InlineCode } from '@/components/inline-code';
import { demoPreviewRows, type Demo } from '@/lib/demo-data';
import { demoHref, demoTitle } from '@/lib/demos';
import Link from 'next/link';

/**
 * A card linking to a demo's page: a few lines of what it printed, its name, and
 * what it is, in the header comment's own words.
 *
 * The component cards' card at the index's size, from the same preview: the
 * demo is run and its screen is what is drawn, so a card is never a picture
 * of something the demo does not print. A demo that needs a terminal draws the
 * first frame of its recording instead of the line it prints to say so.
 *
 * @param props.demo - Which demo.
 */
export function DemoCard({ demo }: { demo: Demo }) {
  return (
    <Link
      className="flex w-full min-w-0 flex-col overflow-hidden rounded-panel border border-line-panel bg-surface hover:border-line-strong"
      href={demoHref(demo.folder, demo.name)}
    >
      <ScreenPreview rows={demoPreviewRows(demo)} size="index" />
      <span className="flex flex-col gap-1.5 px-4 pt-3.5 pb-4">
        <span className="font-mono text-sm font-bold text-fg-strong">{demoTitle(demo.name)}</span>
        <span className="line-clamp-3 text-[13.5px] leading-[1.5] text-muted">
          <InlineCode text={demo.sentence} />
        </span>
      </span>
    </Link>
  );
}
