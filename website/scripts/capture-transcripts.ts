import {
  environment,
  GUIDES,
  prepare,
  readGuide,
  run,
  steps,
  write,
} from '../../packages/cli/test/guides.ts';
import { COMPONENTS } from '../src/lib/components.ts';
import { GUIDE_SESSIONS_DIR } from '../src/lib/guide-playback.ts';
import {
  parseSelection,
  plan,
  type Selection,
  SelectionError,
  store,
} from './lib/capture-selection.ts';
import { captureCommand, CLI_EXAMPLES } from './lib/cli-capture.ts';
import { captureComponents } from './lib/component-capture.ts';
import { capturedJson, captureDemosAlone, demoFiles, recordSessions } from './lib/demo-capture.ts';
import { recordSession } from './lib/demo-session.ts';
import { said } from './lib/demo-session.ts';
import { SESSIONS } from './lib/demo-sessions.ts';
import { GUIDE_SESSIONS } from './lib/guide-sessions.ts';
import { captureHome } from './lib/home-capture.ts';
import { strip } from '@ttylabs/sigil/ansi';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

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
 * -- prompts driven for real, and `sigil --help` -- into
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
 * Every kind is captured by default, and the arguments narrow it (SIG-1386):
 *
 *   node scripts/capture-transcripts.ts [<kind>[:<name>]...]
 *
 * The command pages are the fifth, from `lib/cli-capture.ts`: the examples each command declares,
 * run with the built toolchain, into `src/transcripts/cli/<command>.json`.
 *
 * The sixth is `playback`: the recordings of the two guides whose demo is a command, into
 * `public/guide-sessions/`. The other guides play a recording the examples already have.
 *
 * A kind is `guides`, `home`, `components`, `demos`, `cli` or `playback`, and `kind:name` is one of it: a guide
 * file (`guides:getting-started.md`), a component's slug (`components:text-prompt`), or a demo as
 * `demos/` lists it (`demos:components/53-settled-answers`). `home` is one file and has no names.
 * Arguments add up, so `components:badge components:gauge demos:style/03-animation` is three
 * captures. A kind with no name is the whole kind, replaced as a full run replaces it, and **a
 * kind or a name that was not asked for is not read, moved or rewritten**: a recording that
 * depends on the clock (`08-scroll`, `03-load-data`) comes back different on any run that
 * records it, so a run that was only about one component has no business making it. An argument
 * that is not a kind, or a name its kind does not have, stops the run before anything is
 * captured and lists what it would have taken.
 *
 * It needs `@ttylabs/sigil` built, as the guide test does, and `@ttylabs/cli`
 * for the help screen.
 */

const OUT = join(import.meta.dirname, '../src/transcripts');

const names = {
  cli: Object.keys(CLI_EXAMPLES),
  playback: GUIDE_SESSIONS.map(({ guide }) => guide),
  components: COMPONENTS.map((entry) => entry.slug),
  demos: demoFiles(),
  guides: GUIDES.map((guide) => guide.file),
};
let selection: Selection;
try {
  selection = parseSelection(process.argv.slice(2), names);
} catch (error) {
  if (!(error instanceof SelectionError)) {
    throw error;
  }
  // written to the descriptor, since a piped stderr is written asynchronously and `exit()` can cut a
  // list of a hundred names short
  writeSync(2, `${error.message}\n`);
  process.exit(2);
}

mkdirSync(OUT, { recursive: true });

for (const guide of GUIDES) {
  const { names: chosen, run: wanted } = plan(selection, 'guides');
  if (!wanted || (chosen && !chosen.includes(guide.file))) {
    continue;
  }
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

if (plan(selection, 'home').run) {
  mkdirSync(join(OUT, 'home'), { recursive: true });
  const homeFile = join(OUT, 'home', 'screens.json');
  const home = await captureHome();
  writeFileSync(homeFile, `${JSON.stringify(home, null, 2)}\n`);
  console.log(
    `  wrote ${relative(process.cwd(), homeFile)}  ${Object.keys(home.screens).length} screens`
  );
}

const componentsPlan = plan(selection, 'components');
if (componentsPlan.run) {
  const componentsDir = join(OUT, 'components');
  const components = await captureComponents(componentsPlan.names);
  const files: Record<string, string> = {};
  for (const [slug, capture] of Object.entries(components)) {
    files[`${slug}.json`] = `${JSON.stringify(capture, null, 2)}\n`;
    // said here as well as kept in the file, for whoever is running this and will not read the diff
    if (capture.leftUp) {
      console.warn(
        `  warning: ${slug}: still running after the probe's Ctrl-C, so its keys were read from a run left up ` +
          `(${capture.leftUp.join(', ')})`
      );
    }
  }
  // the whole kind is written beside the directory and swapped in once every one is, so that a
  // component that has gone leaves no capture behind and a run that stops partway leaves what was
  // committed (SIG-1363); the ones named are written where they are, and nothing else is touched
  await store([{ dir: componentsDir, files }], componentsPlan.whole);
  console.log(
    `  wrote ${relative(process.cwd(), componentsDir)}/  ${Object.keys(components).length} components`
  );
}

const demosPlan = plan(selection, 'demos');
if (demosPlan.run) {
  const demosDir = join(OUT, 'demos');
  const sessionsDir = join(import.meta.dirname, '../public/demo-sessions');
  const chosen = demosPlan.names;
  const demos = await captureDemosAlone(chosen);
  const sessions = await recordSessions(chosen);
  // what is committed, read before it is replaced: a recording of a demo that measures itself is a
  // different file on every run (`03-animation` counts the frames it painted, and says a different
  // number each time), and a run that changed nothing should leave the files as they are. `said()`
  // is the comparison `test/demo-sessions.test.ts` already makes, so "the same" means what the test
  // means by it
  const kept = new Map<string, { cast: string; poster: string | undefined }>();
  // `said()` takes the escape sequences out of a session that has a `volatile` text, and collapses its
  // white space, so a recording whose colours changed would read as the same: the escape sequences
  // in order are compared as well, which a changing number does not move
  const codes = (cast: string): string =>
    (cast.match(/\\u001b\[[0-9;:?]*[A-Za-z]/gu) ?? []).join('');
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
  const cards: Record<string, string> = {};
  const sessionFiles: Record<string, string> = {};
  for (const [name, capture] of Object.entries(demos)) {
    const path = name.replace(/^demos\//u, '').replace(/\.js$/u, '');
    const session = sessions[name];
    // the screen its recording is posted on is what its card draws, in place of the line it prints to say it cannot run
    const same = kept.get(name);
    const card = session ? { ...capture, poster: same?.poster ?? session.poster } : capture;
    cards[`${path}.json`] = `${capturedJson(card)}\n`;
    if (session) {
      sessionFiles[`${path}.cast`] = same?.cast ?? session.cast;
    }
  }
  // the whole kind has both replaced, so that a demo that has gone leaves nothing behind -- written
  // beside each and swapped in only once both are complete, so that a run that throws or is killed
  // partway leaves what was committed rather than no page with a capture (SIG-1363). The demos named
  // are written where they are
  await store(
    [
      { dir: demosDir, files: cards },
      { dir: sessionsDir, files: sessionFiles },
    ],
    demosPlan.whole
  );
  console.log(
    `  wrote ${relative(process.cwd(), demosDir)}/  ${Object.keys(demos).length} demos, ${Object.keys(sessions).length} recordings`
  );
}

const guideSessionsPlan = plan(selection, 'playback');
if (guideSessionsPlan.run) {
  const dir = join(import.meta.dirname, '../public', GUIDE_SESSIONS_DIR);
  const chosen = GUIDE_SESSIONS.filter(
    ({ guide }) => guideSessionsPlan.names?.includes(guide) ?? true
  );
  const files: Record<string, string> = {};
  for (const { guide, ...session } of chosen) {
    files[`${guide}.cast`] = (await recordSession(session)).cast;
  }
  await store([{ dir, files }], guideSessionsPlan.whole);
  console.log(`  wrote ${relative(process.cwd(), dir)}/  ${chosen.length} recordings`);
}

const cliPlan = plan(selection, 'cli');
if (cliPlan.run) {
  const cliDir = join(OUT, 'cli');
  const files: Record<string, string> = {};
  for (const slug of cliPlan.names ?? names.cli) {
    files[`${slug}.json`] = `${JSON.stringify(await captureCommand(slug), null, 2)}\n`;
  }
  await store([{ dir: cliDir, files }], cliPlan.whole);
  console.log(`  wrote ${relative(process.cwd(), cliDir)}/  ${Object.keys(files).length} commands`);
}
