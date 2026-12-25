'use client';

import 'asciinema-player/dist/bundle/asciinema-player.css';
import './recording-player.css';
import { PlayerFailed } from '@/components/recording-player';
import { useRecording, type RecordingSource } from '@/components/use-recording';
import { nextTabIndex } from '@/lib/install-command';
import { LINE_HEIGHT } from '@/lib/recording-box';
import Link from 'next/link';
import { useId, useRef, useState, type KeyboardEvent } from 'react';

export interface ExampleRecording extends RecordingSource {
  readonly blurb: string;
  readonly slug: string;
  readonly title: string;
}

/**
 * The home page's examples: one window, with an example per tab in its title bar
 * and the recording filling the rest of it.
 *
 * The tabs are the site's other tabs -- one in the tab order, and the arrow keys,
 * Home and End from `nextTabIndex()`. The selected one is the color of what is under
 * it, so it reads as part of the window's body, and needs no line to say so.
 *
 * @param props.examples - The recordings, the first one selected.
 * @param props.moreHref - Where the rest of them are.
 */
export function ExamplesPlayer({
  examples,
  moreHref,
}: {
  examples: readonly ExampleRecording[];
  moreHref: string;
}) {
  const id = useId();
  const [slug, setSlug] = useState(examples[0]!.slug);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = examples.find((example) => example.slug === slug) ?? examples[0]!;

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const target = nextTabIndex(index, event.key, examples.length);
    if (target === undefined) {
      return;
    }
    event.preventDefault();
    setSlug(examples[target]!.slug);
    tabs.current[target]?.focus();
  }

  return (
    <div>
      <div className="window">
        <div className="window-bar gap-0">
          <span className="window-label leading-[44px] max-sm:hidden">examples</span>
          <div
            aria-label="Recorded examples"
            className="flex min-w-0 overflow-x-auto [scrollbar-width:none]"
            role="tablist"
          >
            {examples.map((example, index) => {
              const selected = example.slug === current.slug;
              return (
                <button
                  aria-controls={`${id}-panel`}
                  aria-selected={selected}
                  className={`h-11 shrink-0 cursor-pointer px-3 text-[14px] focus-visible:-outline-offset-2 sm:px-5 ${
                    selected
                      ? 'bg-terminal font-bold text-fg-strong'
                      : 'text-muted hover:text-brand'
                  }`}
                  id={`${id}-tab-${example.slug}`}
                  key={example.slug}
                  onClick={() => setSlug(example.slug)}
                  onKeyDown={(event) => onKeyDown(event, index)}
                  ref={(element) => {
                    tabs.current[index] = element;
                  }}
                  role="tab"
                  tabIndex={selected ? 0 : -1}
                  type="button"
                >
                  {example.title}
                </button>
              );
            })}
          </div>
        </div>
        <div aria-labelledby={`${id}-tab-${current.slug}`} id={`${id}-panel`} role="tabpanel">
          {/* keyed, so that each recording has a player and an element of its own */}
          <Stage key={current.slug} {...current} />
        </div>
      </div>
      <p className="mt-9 max-w-[60em] text-[15.5px] leading-[1.6] text-muted">
        {current.blurb}{' '}
        <Link className="whitespace-nowrap text-link hover:text-brand" href={moreHref}>
          All examples
        </Link>
      </p>
    </div>
  );
}

/**
 * The recording, at the shape of its terminal: the control bar is over the last
 * row, where it comes and goes, rather than under it, where it would leave a strip
 * of nothing.
 */
function Stage({ columns, poster, rows, src }: RecordingSource) {
  const { failed, host } = useRecording({ columns, lineHeight: LINE_HEIGHT, poster, rows, src });

  return (
    <>
      <div className="recording recording-fill">
        <div
          className="overflow-hidden"
          ref={host}
          style={{ aspectRatio: `${columns * 0.6 + 1.5} / ${rows * LINE_HEIGHT + 1.5}` }}
        />
      </div>
      {failed ? <PlayerFailed src={src} /> : null}
    </>
  );
}
