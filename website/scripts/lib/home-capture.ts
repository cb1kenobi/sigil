import { run } from '../../../packages/cli/test/guides.ts';
import { captureEnv as env, runJson, screenOf } from './capture.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What the home page draws, run for real.
 *
 * Every terminal on the home page is something a program printed, with its
 * colour: the toolchain's own `--help`, the prompts a person gets from the agents
 * section's command, and the accessible-mode pair. This is where each one is
 * produced, and
 * `capture-transcripts.ts` writes the result to
 * `src/transcripts/home/screens.json` -- the same mechanism, and the same
 * reasons, as the guides' captures beside it. `test/home-captures.test.ts`
 * runs this again and fails when the committed file is not what comes back, so
 * a change to a component or a command cannot leave the page showing output nobody produces any more. The component cards are the
 * components index's, captured from each component's own example by
 * `component-capture.ts` through the same `capture.ts`.
 *
 * Two sources, and neither is typed by hand:
 *
 * - the **scenes** in `home-scenes.mjs`, which are prompts driven through
 *   `createTestTerminal()`, run as a child so that colour can be forced on the
 *   process;
 * - **`sigil --help`**, from the built toolchain.
 */

/** The website's directory. */
const SITE = join(import.meta.dirname, '../..');

/** The built toolchain, which is the only form that has its descriptions. */
const SIGIL = join(SITE, '../packages/cli/dist/sigil.mjs');

/** The width a captured command is run at. */
const COLUMNS = 80;

/**
 * The width `sigil --help` is run at: what fits the hero-sized terminal beside
 * it on the home page without a sideways scroll, at 14px. Help wraps its own
 * descriptions to the width it is given, so this is a real narrower screen and
 * not the same one cut off.
 */
const CLI_COLUMNS = 68;

/** One screen: the commands that were run on it, or the prompt that was drawn. */
export interface HomeScreen {
  readonly runs: readonly {
    readonly command?: string;
    readonly note?: string;
    readonly output: string;
  }[];
  /** The columns it was drawn at, for the title bar. */
  readonly columns: number;
}

export interface HomeCapture {
  readonly screens: Readonly<Record<string, HomeScreen>>;
}

/** What `home-scenes.mjs` prints. */
type Scenes = Record<string, { columns: number; output: string }>;

/** Runs the scenes as a child, with colour forced on the process. */
function scenes(): Promise<Scenes> {
  return runJson<Scenes>(join(import.meta.dirname, 'home-scenes.mjs'), [], {
    cwd: SITE,
    env: env(COLUMNS),
  });
}

/**
 * Captures everything the home page draws.
 *
 * @returns The screens, by the name the page asks for.
 */
export async function captureHome(): Promise<HomeCapture> {
  if (!existsSync(SIGIL)) {
    throw new Error(
      'The home page captures `sigil --help` from the built toolchain, which is not built. ' +
        'Run `pnpm build` first.'
    );
  }

  const out: Record<string, HomeScreen> = {};
  const { human, humanNext, ...prompts } = await scenes();

  for (const [id, scene] of Object.entries(prompts)) {
    out[id] = { columns: scene.columns, runs: [{ output: screenOf(scene.output, scene.columns) }] };
  }

  // one session, a moment apart: the first prompt open, and then the second
  out.human = {
    columns: human!.columns,
    runs: [
      { command: 'my-cli deploy', output: screenOf(human!.output, human!.columns) },
      { note: 'then, with eu chosen', output: screenOf(humanNext!.output, humanNext!.columns) },
    ],
  };

  out.cli = {
    columns: CLI_COLUMNS,
    runs: [
      {
        command: 'sigil --help',
        output: (await run(SITE, [SIGIL, '--help'], env(CLI_COLUMNS))).output,
      },
    ],
  };

  return { screens: out };
}
