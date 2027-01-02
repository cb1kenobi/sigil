import { sessionHref } from './demo-data.ts';
import { readRecording, type Recording } from './gallery-data.ts';
import { recordingHref } from './gallery.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What each guide builds, playing, at the top of its page.
 *
 * The guides are Markdown that ships in the package, so the recording is the site's to place. It is
 * the guide's own demo or example, run for real. A guide with nothing to watch has none: its
 * commands and their output are already in its text.
 */

/** Where the recordings made only for a guide are served from, under `public/`. */
export const GUIDE_SESSIONS_DIR = '/guide-sessions';

/** A guide's recording, as its page plays it. */
export interface GuidePlaybackData extends Recording {
  readonly label: string;
  readonly src: string;
}

const demo = (name: string): string => sessionHref({ folder: 'guides', name });
const own = (guide: string): string => `${GUIDE_SESSIONS_DIR}/${guide}.cast`;

/** The recordings, by guide, and what a screen reader calls each. */
export const GUIDE_PLAYBACK: Readonly<Record<string, { label: string; src: string }>> = {
  'full-screen-apps': {
    label: 'The finished app: moving between three rows and raising a count',
    src: recordingHref('hello'),
  },
  'list-and-detail': {
    label: 'The finished screen: moving down the list while the detail pane follows',
    src: demo('01-list-detail'),
  },
  'form-that-saves': {
    label: 'The finished form: two mistakes corrected, then saved',
    src: demo('02-form-saves'),
  },
  'load-data': {
    label: 'The finished screen: loading, and the data arriving',
    src: demo('03-load-data'),
  },
  'prompt-and-progress': {
    label: 'The finished command: a question, a progress bar and a summary',
    src: own('prompt-and-progress'),
  },
  'confirm-destructive': {
    label: 'The finished command: it asks before it deletes, then reports what it deleted',
    src: own('confirm-destructive'),
  },
};

/**
 * A guide's recording.
 *
 * @param slug - The guide.
 * @returns What the player needs, or nothing for a guide with nothing to watch.
 */
export function guidePlayback(slug: string): GuidePlaybackData | undefined {
  const it = GUIDE_PLAYBACK[slug];
  return (
    it && {
      ...it,
      ...readRecording(readFileSync(join(process.cwd(), 'public', it.src), 'utf-8')),
    }
  );
}
