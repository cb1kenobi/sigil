import { cliRuns } from './cli-captures.ts';
import type { FeatureGroupId } from './features.ts';
import { agentRows } from './home.ts';
import { consoleRows, type Row } from './terminal-rows.ts';
import { captures } from './transcripts.ts';
import { strip } from '@ttylabs/sigil/ansi';

/** A captured screen on the Features page. */
export interface FeatureScreen {
  readonly cwd: string;
  readonly label: string;
  readonly rows: readonly Row[];
}

/** A command and what it printed, in the color it was captured in. */
function ranRows(run: { command: string; output: string }): Row[] {
  return consoleRows(`$ ${run.command}\n${strip(run.output)}`, () => run.output);
}

/** What the app services screen gets wrong. */
const MISTAKES = ['my-cli deplyo api', 'my-cli deploy', 'my-cli deploy api --retries lots'];

/** One run of a guide's transcript. */
function guideRun(guide: string, command: string): { command: string; output: string } {
  const run = captures()
    .find((capture) => capture.guide.endsWith(`/${guide}.md`))
    ?.runs.find((it) => it.command === command);
  if (run === undefined) {
    throw new Error(`${guide}.md has no captured \`${command}\``);
  }
  return run;
}

/** One example of a command's page. */
function cliRun(slug: string, command: string): { command: string; output: string } {
  const run = cliRuns(slug).find((it) => it.command === command);
  if (run === undefined) {
    throw new Error(`the ${slug} page has no captured \`${command}\``);
  }
  return run;
}

/**
 * What a group's features look like when they run. Each is a capture another page already has, so
 * there is no output here to go stale.
 *
 * @param id - The group. `terminal-ui` has a recording instead.
 * @returns The screen.
 */
export function featureScreen(id: Exclude<FeatureGroupId, 'terminal-ui'>): FeatureScreen {
  switch (id) {
    case 'commands':
      return {
        cwd: '~/my-cli',
        label: 'The generated help for one command',
        rows: ranRows(guideRun('getting-started', 'my-cli deploy --help')),
      };
    case 'app-services':
      return {
        cwd: '~/my-cli',
        label: 'Three mistakes on the command line, and what each one says',
        rows: MISTAKES.flatMap((command, at) => [
          ...(at === 0 ? [] : [{ spans: [] }]),
          ...ranRows(guideRun('getting-started', command)),
        ]),
      };
    case 'ship':
      return {
        cwd: '~/my-cli',
        label: 'Checking an app, then packaging it as one file',
        rows: [
          ...ranRows(cliRun('check', 'sigil check')),
          { spans: [] },
          ...ranRows(cliRun('package', 'sigil package --runtime bun')),
        ],
      };
    case 'agents':
      return {
        cwd: 'agent',
        label: 'A command run by an agent: it names the missing option, then returns JSON',
        rows: agentRows(),
      };
  }
}
