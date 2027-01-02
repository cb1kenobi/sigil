'use client';

import 'asciinema-player/dist/bundle/asciinema-player.css';
import './recording-player.css';
import { useRecording, type RecordingSource } from '@/components/use-recording';
import { CONTROL_BAR_PX, LINE_HEIGHT, recordingBox } from '@/lib/recording-box';

export interface RecordingPlayerProps extends RecordingSource {
  /** What a screen reader calls the recording: what it is of. */
  readonly label: string;
}

/** What is said where a player should be, when it could not be loaded: a link to what it would have played. */
export function PlayerFailed({ src }: { src: string }) {
  return (
    <p className="mt-6 font-mono text-small text-muted">
      The player could not be loaded.{' '}
      <a className="text-link underline" href={src}>
        The recording
      </a>{' '}
      is a plain text file.
    </p>
  );
}

/**
 * A recording of a terminal session, played in the page.
 *
 * `useRecording()` loads the player when it is about to be seen and not before:
 * the gallery holds twelve of them, and a reader who never scrolls to the ninth
 * should not fetch its recording.
 *
 * It never plays by itself. A recording that starts on its own is motion nobody
 * asked for; the poster is a frame worth stopping on, and the controls are the
 * way in. The home page's hero is the one that does, for the reasons
 * `hero-player.tsx` gives.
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
  const { failed, host, player } = useRecording({
    columns,
    lineHeight: LINE_HEIGHT,
    poster,
    rows,
    src,
  });
  const box = recordingBox(columns, rows);

  return (
    <>
      <div
        aria-label={label}
        className="recording window"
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
            player
              ? undefined
              : {
                  aspectRatio: box.aspectRatio,
                  boxSizing: 'content-box',
                  paddingBottom: `${CONTROL_BAR_PX}px`,
                }
          }
        />
      </div>
      {failed ? <PlayerFailed src={src} /> : null}
    </>
  );
}
