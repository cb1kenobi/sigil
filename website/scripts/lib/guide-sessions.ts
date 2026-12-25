import type { Session } from './demo-session.ts';
import { KEYS } from '@ttylabs/sigil/testing';

/** A session of a guide's demo, and the guide whose page plays it. */
export interface GuideSession extends Session {
  readonly guide: string;
}

/**
 * The guides whose demo is a command that asks something on a terminal.
 *
 * Apart from `SESSIONS`, which is exactly the demos that cannot run without a terminal: these run
 * piped as well, and the Examples page shows what they print there. Their guide is about both.
 */
export const GUIDE_SESSIONS: readonly GuideSession[] = [
  {
    argv: ['install'],
    demo: 'demos/guides/04-prompt-progress.js',
    guide: 'prompt-and-progress',
    rows: 6,
    starts: 'Which set?',
    steps: [
      { hold: 700, keys: [KEYS.down], poster: true },
      { hold: 700, keys: [KEYS.up] },
      { film: true, hold: 2500, keys: [KEYS.enter], shows: 'all: @ttylabs/sigil' },
    ],
  },
  {
    argv: ['clean', '--json'],
    demo: 'demos/guides/06-confirm.js',
    guide: 'confirm-destructive',
    rows: 10,
    starts: 'Delete 3 files?',
    steps: [
      { hold: 1200, keys: [], poster: true },
      { hold: 2500, keys: ['y'], shows: 'dist/c.mjs' },
    ],
  },
];
