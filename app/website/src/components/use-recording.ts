'use client';

import type { Player } from 'asciinema-player';
import { useEffect, useRef, useState, type RefObject } from 'react';

/** `npt:M:SS.mmm`, the form the player reads a poster time in, to the millisecond a marker is written to. */
export function posterAt(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const rest = ((ms % 60_000) / 1000).toFixed(3).padStart(6, '0');
  return `npt:${Math.floor(ms / 60_000)}:${rest}`;
}

/** A recording: where it is and the shape of its terminal. */
export interface RecordingSource {
  /** The terminal's width. */
  readonly columns: number;
  /** The second whose screen the player shows until it is played: the recording's own `poster` marker. */
  readonly poster: number;
  /** The terminal's height. */
  readonly rows: number;
  /** Where the `.cast` file is. */
  readonly src: string;
}

export interface UseRecordingOptions extends RecordingSource {
  /** Play as soon as it is loaded, over and over, with no control bar. */
  readonly ambient?: boolean;
  /** The terminal's line height, in ems. */
  readonly lineHeight: number;
}

/**
 * Puts `asciinema-player` in an element when the element is about to be seen.
 *
 * The library is the largest thing on any page that has one, so the import is
 * dynamic and waits for the element to come within reach of the window: a reader
 * who never scrolls to a recording never fetches it.
 *
 * @param options - The recording and how to draw it.
 * @returns The element's ref, the player once there is one, whether it is playing, and
 *   whether loading failed.
 */
export function useRecording({
  ambient = false,
  columns,
  lineHeight,
  poster,
  rows,
  src,
}: UseRecordingOptions): {
  failed: boolean;
  host: RefObject<HTMLDivElement | null>;
  player: Player | null;
  playing: boolean;
} {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  // named for the recording it was made for, so that a new one in the same component
  // is not taken to be loaded because the last one was
  const identity = `${src}#${poster}`;
  const [loaded, setLoaded] = useState<{ identity: string; player: Player } | null>(null);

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
        // the player does not read the setting, so it is read here
        const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const player = create(src, element, {
          ...(ambient
            ? { autoPlay: !still, controls: false, loop: true }
            : { controls: 'auto', idleTimeLimit: 3 }),
          // the size the box was reserved for: until the recording has been fetched the player
          // draws at 80 by 24, so a box that is dropped at once would jump to that shape and back
          cols: columns,
          fit: 'width',
          poster: posterAt(poster),
          preload: true,
          rows,
          // the site's own mono face, with the box drawing and the block elements
          // its own family carries, which is what a terminal block draws with
          terminalFontFamily: 'var(--font-mono)',
          // the rows meet, as they do in a terminal block: a border drawn at the
          // default 1.33 has a gap between its rows
          terminalLineHeight: lineHeight,
          theme: 'sigil',
        });
        dispose = () => player.dispose();
        // here and not in an effect of the caller's: one that plays at once has said so
        // before an effect that waits for the player could listen
        setPlaying(false);
        player.addEventListener('playing', () => setPlaying(true));
        player.addEventListener('pause', () => setPlaying(false));
        player.addEventListener('ended', () => setPlaying(false));
        setFailed(false);
        setLoaded({ identity, player });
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
  }, [ambient, columns, identity, lineHeight, poster, rows, src]);

  return { failed, host, player: loaded?.identity === identity ? loaded.player : null, playing };
}
