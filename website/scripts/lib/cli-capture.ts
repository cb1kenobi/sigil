import { environment, prepare, run } from '../../../packages/cli/test/guides.ts';
import type { CliCapture, CliRun } from '../../src/lib/cli-captures.ts';
import { inParallel } from './capture.ts';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

/**
 * What the examples on the command pages print, from running them.
 *
 * A command declares its examples (`packages/cli/src/commands/`), `sigil reference` puts them in
 * the generated page, and `src/lib/reference.ts` shows each one with the output kept here. Each
 * is run with the built toolchain in a directory made for it: an empty one, a pnpm workspace, or
 * the app `sigil new` writes, as the guides' replay prepares it. `test/cli-captures.test.ts` runs
 * them again and fails when the committed output is not what comes back.
 *
 * Two things are not the program's own words. The directory's address becomes one under
 * `/home/you`, and output longer than a page needs is cut, with a line saying how much is gone.
 */

/** The built toolchain. */
const SIGIL = join(import.meta.dirname, '../../../packages/cli/dist/sigil.mjs');

/** Where an example is run, and what the page's title bar calls it. */
const PLACES = { app: '~/my-cli', empty: '~', monorepo: '~/acme' } as const;

/** One example to run. */
export interface CliExample {
  /** What is typed, which is the example's text in the command's declaration. */
  readonly command: string;
  readonly place: keyof typeof PLACES;
  /** What has to have been run in the same directory first. */
  readonly before?: readonly string[];
  /** How many lines to keep from the top, and from the end, when there are more. */
  readonly keep?: { readonly head: number; readonly tail?: number };
  /**
   * What makes the output differ between two runs that are both right: `sizes` for a table of
   * file sizes and hashed names, which every change to the runtime moves, and `machine` for a
   * binary, whose platform and size are the machine's and which may have to be downloaded.
   * A `machine` example is not run again by the test.
   */
  readonly varies?: 'machine' | 'sizes';
}

/** The examples that are run, by the command whose page they are on. */
export const CLI_EXAMPLES: Readonly<Record<string, readonly CliExample[]>> = {
  add: [
    { command: 'sigil add', keep: { head: 14 }, place: 'app' },
    { command: 'sigil add spinner --yes', place: 'app' },
    { command: 'sigil add select-key badge --dir src/ui --yes', place: 'app' },
    {
      before: ['sigil add spinner --yes'],
      command: 'sigil add spinner --force --yes',
      place: 'app',
    },
  ],
  api: [
    { command: 'sigil api createResource', keep: { head: 28 }, place: 'app' },
    { command: 'sigil api ./signals', keep: { head: 14 }, place: 'app' },
    { command: 'sigil api WhichOptions --comments', keep: { head: 27 }, place: 'app' },
    { command: 'sigil api which --json', keep: { head: 18 }, place: 'app' },
  ],
  build: [{ command: 'sigil build', keep: { head: 8, tail: 2 }, place: 'app', varies: 'sizes' }],
  check: [
    { command: 'sigil check', place: 'app' },
    { command: 'sigil check --tree', place: 'app' },
    { command: 'sigil check --json', place: 'app' },
  ],
  new: [
    { command: 'sigil new my-cli --yes', place: 'empty' },
    { command: 'sigil new @acme/cli --dir apps/cli --bin acme --yes', place: 'monorepo' },
    { command: 'sigil new my-cli --tui-command dashboard --yes', place: 'empty' },
    { command: 'sigil new my-cli --layout single --lang js --yes', place: 'empty' },
    { command: 'sigil new my-cli --no-workspace --yes', place: 'monorepo' },
  ],
  package: [
    { command: 'sigil package --runtime bun', place: 'app', varies: 'machine' },
    { command: 'sigil package --runtime node', place: 'app', varies: 'machine' },
  ],
  reference: [
    { command: 'sigil reference', keep: { head: 28 }, place: 'app' },
    { command: 'sigil reference --out docs/reference', place: 'app' },
    {
      before: ['sigil reference --json --out command-surface.json'],
      command: 'sigil reference --json --out command-surface.json --check',
      place: 'app',
    },
    { command: 'sigil reference --json-schema', place: 'app' },
    { command: 'sigil reference --skill', place: 'app' },
  ],
};

/**
 * A `pnpm` that installs nothing, first on `PATH`.
 *
 * `sigil new` runs the package manager it finds, whose output is that manager's and changes with
 * the registry, and which one it finds is the machine's. So there is always this one, which
 * succeeds and says nothing: what is captured is what sigil prints.
 */
function quietPnpm(dir: string): string {
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\n[ "$1" = --version ] && echo 10.0.0\nexit 0\n');
  chmodSync(join(bin, 'pnpm'), 0o755);
  return bin;
}

/** Makes the directory an example is run in. */
function furnish(dir: string, place: CliExample['place']): void {
  mkdirSync(dir);
  if (place === 'app') {
    prepare(dir, { file: 'getting-started.md', scaffold: 'my-cli' });
  }
  if (place === 'monorepo') {
    writeFileSync(join(dir, 'package.json'), '{\n  "name": "acme",\n  "private": true\n}\n');
    writeFileSync(join(dir, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n  - packages/*\n');
  }
}

/** The lines to show, with one in place of what was cut. */
function cut(output: string, keep: CliExample['keep']): string {
  const lines = output.split('\n');
  const tail = keep?.tail ?? 0;
  if (!keep || lines.length <= keep.head + tail + 1) {
    return output;
  }
  const gone = lines.length - keep.head - tail;
  return [
    ...lines.slice(0, keep.head),
    `\u001b[2m# ${gone} more lines\u001b[22m`,
    ...(tail > 0 ? lines.slice(-tail) : []),
  ].join('\n');
}

/**
 * Runs one example.
 *
 * @param example - The example.
 * @returns What it printed, as the page shows it.
 */
export async function captureExample(example: CliExample): Promise<CliRun> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'sigil-cli-capture-')));
  const cwd = PLACES[example.place];
  const dir = join(root, 'work');

  try {
    const bin = quietPnpm(root);
    furnish(dir, example.place);
    const env = {
      ...environment([], {}),
      CI: undefined,
      FORCE_COLOR: '1',
      PATH: `${bin}${delimiter}${process.env.PATH}`,
    };

    let output = '';
    for (const line of [...(example.before ?? []), example.command]) {
      const ran = await run(dir, [SIGIL, ...line.split(' ').slice(1)], env);
      if (ran.code !== 0) {
        throw new Error(`\`${line}\` exited ${ran.code}:\n${ran.output}`);
      }
      output = ran.output;
    }

    const shown = output.replace(/^\n+/u, '').replaceAll(dir, cwd.replace('~', '/home/you'));
    return { command: example.command, cwd, output: cut(shown, example.keep) };
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}

/**
 * Runs a command's examples.
 *
 * @param slug - The command.
 * @returns The capture file's contents.
 */
export async function captureCommand(slug: string): Promise<CliCapture> {
  return { columns: 80, runs: await inParallel(CLI_EXAMPLES[slug] ?? [], captureExample) };
}
