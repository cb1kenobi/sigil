'use client';

import 'asciinema-player/dist/bundle/asciinema-player.css';
import './recording-player.css';
import { useEffect, useRef, useState } from 'react';

/** The terminal's line height, in ems. */
const LINE_HEIGHT = 1.1;

/** About how wide a column is in the page, in pixels: what stops a small terminal being blown up to the page's width. */
const COLUMN_PX = 10.5;

/** `npt:M:SS.mmm`, the form the player reads a poster time in, to the millisecond a marker is written to. */
export function posterAt(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const rest = ((ms % 60_000) / 1000).toFixed(3).padStart(6, '0');
  return `npt:${Math.floor(ms / 60_000)}:${rest}`;
}

export interface RecordingPlayerProps {
  /** The terminal's width, which with `rows` reserves the player's height before it loads. */
  readonly columns: number;
  /** What a screen reader calls the recording: what it is of. */
  readonly label: string;
  /** The second whose screen the player shows until it is played: the recording's own `poster` marker. */
  readonly poster: number;
  /** The terminal's height. */
  readonly rows: number;
  /** Where the `.cast` file is. */
  readonly src: string;
}

/**
 * A recording of a terminal session, played in the page.
 *
 * `asciinema-player` is loaded when the player is about to be seen and not
 * before: the gallery holds twelve of them, the library is the largest thing on the
 * page, and a reader who never scrolls to the ninth should not fetch its
 * recording. The import is dynamic, which is also what keeps the player out of
 * every other page's bundle.
 *
 * It never plays by itself. A recording that starts on its own is motion nobody
 * asked for, and `prefers-reduced-motion` is a request the player does not read;
 * the poster is a frame worth stopping on, and the controls are the way in.
 *
 * Until it loads, and if it cannot, the box is the size the terminal will be,
 * with a link to the file: a failed import is a link to what it would have
 * played, and not an empty box.
 *
 * @param props - The recording and what it is of.
 * @returns The player's box.
 */
export function RecordingPlayer({ columns, label, poster, rows, src }: RecordingPlayerProps) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (element === null) {
      return;
    }
    let cancelled = false;
    let dispose: (() => void) | undefined;

    const load = async (): Promise<void> => {
      try {
        const { create } = await import('asciinema-player');
        if (cancelled) {
          return;
        }
        const player = create(src, element, {
          controls: 'auto',
          fit: 'width',
          idleTimeLimit: 3,
          poster: posterAt(poster),
          preload: true,
          // the site's own mono face, with the box drawing and the block elements
          // its own family carries, which is what a terminal block draws with
          terminalFontFamily: 'var(--font-mono)',
          // the rows meet, as they do in a terminal block: a border drawn at the
          // default 1.33 has a gap between its rows
          terminalLineHeight: LINE_HEIGHT,
          theme: 'sigil',
        });
        dispose = () => player.dispose();
      } catch {
        setFailed(true);
      }
    };

    // `IntersectionObserver` is in every browser this site supports, and where
    // it is not, the player is created at once
    if (typeof IntersectionObserver === 'undefined') {
      void load();
      return () => {
        cancelled = true;
        dispose?.();
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void load();
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(element);

    return () => {
      cancelled = true;
      observer.disconnect();
      dispose?.();
    };
  }, [poster, src]);

  return (
    <>
      <div
        aria-label={label}
        className="recording rounded-panel border border-line-term bg-terminal"
        role="group"
        // a terminal cell is about 0.6 wide and a line-height tall in the player's own face, so
        // the box is held at the shape the terminal will be and the page does not move
        style={{
          aspectRatio: `${columns * 0.6} / ${rows * LINE_HEIGHT}`,
          maxWidth: `${Math.round(columns * COLUMN_PX)}px`,
        }}
      >
        <div className="h-full w-full" ref={host} />
      </div>
      {failed ? (
        <p className="font-mono text-small text-muted">
          The player could not be loaded. <a href={src}>The recording</a> is a plain text file.
        </p>
      ) : null}
    </>
  );
}
