import {
  environment,
  GUIDES,
  prepare,
  readGuide,
  run,
  steps,
  write,
} from '../../packages/cli/test/guides.ts';
import { captureComponents } from './lib/component-capture.ts';
import { capturedJson, captureDemosAlone, recordSessions } from './lib/demo-capture.ts';
import { said } from './lib/demo-session.ts';
import { SESSIONS } from './lib/demo-sessions.ts';
import { captureHome } from './lib/home-capture.ts';
import { replacing } from './lib/swap.ts';
import { strip } from '@ttylabs/sigil/ansi';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

/**
 * Captures what the guides' commands really print, colour and all, for the
 * website's terminal blocks.
 *
 * A guide's ```` ```console ```` block is plain text, because a markdown file
 * cannot hold an escape sequence and a reader of the raw file should not have to
 * read one. What the program printed was coloured, though, and drawing it with
 * colour the site invented would be a page claiming output nobody produced. So
 * this replays each guide exactly as `packages/cli/test/guides.test.ts` does --
 * the same steps, over the same scaffold, from `packages/cli/test/guides.ts` --
 * with `FORCE_COLOR=1`, and writes what came back to `src/transcripts/`.
 *
 * `FORCE_COLOR=1` is the basic sixteen colours, which is what the site has
 * tokens for; a palette or truecolor capture would carry colours the design has
 * no name for.
 *
 * Committed rather than run by `next build`, which is the call `src/reference/`
 * makes: the website's build should not need to scaffold and run an app, and a
 * transcript in the tree is one a reviewer reads in the diff. The output is JSON,
 * whose `\u001b` escapes keep every raw control character out of the committed
 * file. `test/transcripts.test.ts` fails when a guide and its capture have come
 * apart, and says to run this again:
 *
 *   node scripts/capture-transcripts.ts
 *
 * The home page's terminals are captured the same way, from `lib/home-capture.ts`
 * -- prompts and components driven for real, the `todo` app the page shows the
 * source of, shell completion, and `sigil --help` -- into
 * `src/transcripts/home/screens.json`. A subdirectory, because `captures()` reads
 * every `.json` beside the guides' and those have a `guide` and a list of runs.
 *
 * The components pages are the third, from `lib/component-capture.ts`: every
 * component's example run on a faked terminal, and its options read off the
 * built declarations, into `src/transcripts/components/<slug>.json`.
 *
 * The Examples pages are the fourth, from `lib/demo-capture.ts`: every file under
 * `demos/` run as `packages/cli/test/demos.test.ts` runs it, with colour, into
 * `src/transcripts/demos/<folder>/<name>.json`, and a recording of each that needs a
 * terminal into `public/demo-sessions/` (SIG-272).
 *
 * It needs `@ttylabs/sigil` built, as the guide test does, and `@ttylabs/cli`
 * for the help screen.
 */

const OUT = join(import.meta.dirname, '../src/transcripts');

mkdirSync(OUT, { recursive: true });

for (const guide of GUIDES) {
  const all = steps(guide, readGuide(guide.file)).steps;
  const dir = mkdtempSync(join(tmpdir(), 'sigil-transcripts-'));
  const runs: { command: string; output: string }[] = [];

  try {
    prepare(dir, guide);

    for (const step of all) {
      if (step.kind === 'write') {
        write(dir, step);
        continue;
      }
      // a `$ npm test` step is the guide test's to run: its summary carries a
      // start time and a duration, so there is no fixed output to capture. A
      // `$ npm run build` step is too, for a table of file sizes
      if (step.kind !== 'run') {
        continue;
      }

      const ran = await run(dir, step.argv, {
        ...environment(all, step.env),
        FORCE_COLOR: '1',
      });

      // the guide test asserts this without colour; asserting it again here
      // means a capture is never written over a guide that is already wrong
      if (strip(ran.output) !== step.expected) {
        throw new Error(
          `${guide.file}: \`$ ${step.typed}\` no longer prints what the guide shows. ` +
            'Fix the guide first: `pnpm test packages/cli/test/guides.test.ts`.'
        );
      }

      runs.push({ command: step.typed, output: ran.output });
    }
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }

  const file = join(OUT, guide.file.replace(/\.md$/, '.json'));
  const capture = {
    guide: `packages/sigil/docs/${guide.file}`,
    columns: 80,
    runs,
  };
  writeFileSync(file, `${JSON.stringify(capture, null, 2)}\n`);
  console.log(`  wrote ${relative(process.cwd(), file)}  ${runs.length} runs`);
}

mkdirSync(join(OUT, 'home'), { recursive: true });
const homeFile = join(OUT, 'home', 'screens.json');
const home = await captureHome();
writeFileSync(homeFile, `${JSON.stringify(home, null, 2)}\n`);
console.log(
  `  wrote ${relative(process.cwd(), homeFile)}  ${Object.keys(home.screens).length} screens`
);

const componentsDir = join(OUT, 'components');
const components = await captureComponents();
// written beside the directory and swapped in once every one is, so that a component that has gone
// leaves no capture behind and a run that stops partway leaves what was committed (SIG-1363)
await replacing([componentsDir], ([staged]) => {
  for (const [slug, capture] of Object.entries(components)) {
    writeFileSync(join(staged, `${slug}.json`), `${JSON.stringify(capture, null, 2)}\n`);
    // said here as well as kept in the file, for whoever is running this and will not read the diff
    if (capture.leftUp) {
      console.warn(
        `  warning: ${slug}: still running after the probe's Ctrl-C, so its keys were read from a run left up ` +
          `(${capture.leftUp.join(', ')})`
      );
    }
  }
});
console.log(
  `  wrote ${relative(process.cwd(), componentsDir)}/  ${Object.keys(components).length} components`
);

const demosDir = join(OUT, 'demos');
const sessionsDir = join(import.meta.dirname, '../public/demo-sessions');
const demos = await captureDemosAlone();
const sessions = await recordSessions();
// what is committed, read before it is replaced: a recording of a demo that measures itself is a
// different file on every run (`03-animation` counts the frames it painted, and says a different
// number each time), and a run that changed nothing should leave the files as they are. `said()`
// is the comparison `test/demo-sessions.test.ts` already makes, so "the same" means what the test
// means by it
const kept = new Map<string, { cast: string; poster: string | undefined }>();
// `said()` takes the escape sequences out of a session that has a `volatile` text, and collapses its
// white space, so a recording whose colours changed would read as the same: the escape sequences
// in order are compared as well, which a changing number does not move
const codes = (cast: string): string => (cast.match(/\\u001b\[[0-9;:?]*[A-Za-z]/gu) ?? []).join('');
for (const session of SESSIONS) {
  const path = session.demo.replace(/^demos\//u, '').replace(/\.js$/u, '');
  const cast = join(sessionsDir, `${path}.cast`);
  const json = join(demosDir, `${path}.json`);
  const now = sessions[session.demo];
  if (!now || !existsSync(cast) || !existsSync(json)) {
    continue;
  }
  const was = readFileSync(cast, 'utf-8');
  if (said(was, session) === said(now.cast, session) && codes(was) === codes(now.cast)) {
    const committed = JSON.parse(readFileSync(json, 'utf-8')) as { poster?: string };
    kept.set(session.demo, { cast: was, poster: committed.poster });
  }
}
// both replaced, so that a demo that has gone leaves nothing behind -- written beside each and swapped
// in only once both are complete, so that a run that throws or is killed partway leaves what was
// committed rather than no page with a capture (SIG-1363)
await replacing([demosDir, sessionsDir], ([stagedDemos, stagedSessions]) => {
  for (const [name, capture] of Object.entries(demos)) {
    const path = name.replace(/^demos\//u, '').replace(/\.js$/u, '');
    const file = join(stagedDemos, `${path}.json`);
    mkdirSync(dirname(file), { recursive: true });
    const session = sessions[name];
    // the screen its recording is posted on is what its card draws, in place of the line it prints to say it cannot run
    const same = kept.get(name);
    const card = session ? { ...capture, poster: same?.poster ?? session.poster } : capture;
    writeFileSync(file, `${capturedJson(card)}\n`);
    if (session) {
      mkdirSync(join(stagedSessions, dirname(path)), { recursive: true });
      writeFileSync(join(stagedSessions, `${path}.cast`), same?.cast ?? session.cast);
    }
  }
});
console.log(
  `  wrote ${relative(process.cwd(), demosDir)}/  ${Object.keys(demos).length} demos, ${Object.keys(sessions).length} recordings`
);
