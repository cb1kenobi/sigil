'use client';

import 'asciinema-player/dist/bundle/asciinema-player.css';
import './recording-player.css';
import { CONTROL_BAR_PX, LINE_HEIGHT, recordingBox } from '@/lib/recording-box';
import { useEffect, useRef, useState } from 'react';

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
 * Until it loads, and if it cannot, the box is the size the player will be -- the
 * terminal and the control bar the player adds under it -- with a link to the file:
 * a failed import is a link to what it would have played, and not an empty box.
 * Once the player is in, the box is whatever height the player is, so that it can
 * never draw past it, whatever the reservation guessed (SIG-1259).
 *
 * @param props - The recording and what it is of.
 * @returns The player's box.
 */
export function RecordingPlayer({ columns, label, poster, rows, src }: RecordingPlayerProps) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  // a player that is in sets its own height, so the reservation is dropped; it is
  // dropped for the recording the player was made for, so that a new one in the same
  // component is reserved for again
  const identity = `${src}#${poster}`;
  const [loaded, setLoaded] = useState<string | null>(null);
  const box = recordingBox(columns, rows);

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
          // the size the box was reserved for: until the recording has been fetched the player
          // draws at 80 by 24, so a box that is dropped at once would jump to that shape and back
          cols: columns,
          controls: 'auto',
          fit: 'width',
          idleTimeLimit: 3,
          poster: posterAt(poster),
          preload: true,
          rows,
          // the site's own mono face, with the box drawing and the block elements
          // its own family carries, which is what a terminal block draws with
          terminalFontFamily: 'var(--font-mono)',
          // the rows meet, as they do in a terminal block: a border drawn at the
          // default 1.33 has a gap between its rows
          terminalLineHeight: LINE_HEIGHT,
          theme: 'sigil',
        });
        dispose = () => player.dispose();
        setLoaded(identity);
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
  }, [columns, identity, poster, rows, src]);

  return (
    <>
      <div
        aria-label={label}
        className="recording rounded-panel border border-line-term bg-terminal"
        role="group"
        style={{ maxWidth: `${box.maxWidth}px` }}
      >
        {/*
          a terminal cell is 0.6 wide and a line-height tall in the player's own face, and the
          player pads the terminal and adds its control bar under it, so until the player is in
          the host is held at that shape and the page does not move; `content-box` so that the
          control bar is added to the ratio's height and not taken out of it
        */}
        <div
          ref={host}
          style={
            loaded === identity
              ? undefined
              : {
                  aspectRatio: box.aspectRatio,
                  boxSizing: 'content-box',
                  paddingBottom: `${CONTROL_BAR_PX}px`,
                }
          }
        />
      </div>
      {failed ? (
        <p className="font-mono text-small text-muted">
          The player could not be loaded. <a href={src}>The recording</a> is a plain text file.
        </p>
      ) : null}
    </>
  );
}
