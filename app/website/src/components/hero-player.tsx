'use client';

import 'asciinema-player/dist/bundle/asciinema-player.css';
import './recording-player.css';
import { PlayerFailed } from '@/components/recording-player';
import { useRecording, type RecordingSource } from '@/components/use-recording';
import { useEffect, useRef } from 'react';

/** The terminal's line height, in ems: a little over the rest of the site's, for a screen of charts. */
const LINE_HEIGHT = 1.12;

/**
 * The home page's app, running.
 *
 * The one recording on the site that plays by itself (SIG-1396). It is there to
 * be looked at rather than followed, and a dashboard standing still says less of
 * what sigil makes than one whose charts move. What that owes a reader who did not
 * ask for motion is here: under `prefers-reduced-motion` it stays on its poster
 * until it is started, there is a button to pause it, and it stops while it is
 * scrolled out of view.
 *
 * The button is what the player says it is doing and not what was last pressed,
 * so it is right when the player is paused some other way.
 */
export function HeroPlayer({ label, ...recording }: RecordingSource & { label: string }) {
  const { failed, host, player, playing } = useRecording({
    ...recording,
    ambient: true,
    lineHeight: LINE_HEIGHT,
  });
  // whether leaving the window is what stopped it, and so coming back starts it
  const left = useRef(false);

  useEffect(() => {
    const element = host.current;
    if (!player || !element) {
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry) {
        return;
      }
      if (!entry.isIntersecting && playing) {
        left.current = true;
        void player.pause();
      } else if (entry.isIntersecting && left.current) {
        left.current = false;
        void player.play();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [host, player, playing]);

  return (
    <div className="relative pb-8">
      <div className="recording recording-fill window">
        <div
          aria-label={label}
          className="overflow-hidden"
          ref={host}
          role="img"
          style={{ aspectRatio: `${recording.columns * 0.6} / ${recording.rows * LINE_HEIGHT}` }}
        />
      </div>
      {failed ? <PlayerFailed src={recording.src} /> : null}
      {player ? (
        <button
          aria-label={playing ? 'Pause the recording' : 'Play the recording'}
          className="absolute right-0 -bottom-5 grid size-11 cursor-pointer place-items-center text-muted hover:text-brand"
          onClick={() => void (playing ? player.pause() : player.play())}
          type="button"
        >
          <svg aria-hidden="true" className="size-3.5" fill="currentColor" viewBox="0 0 14 14">
            <path d={playing ? 'M2 1h3v12H2zM9 1h3v12H9z' : 'M2 1l11 6-11 6z'} />
          </svg>
        </button>
      ) : null}
    </div>
  );
}
