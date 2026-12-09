import { scaffold } from '../src/scaffold/index.ts';
import { installSigil } from './installed-sigil.ts';
import { OWN_SUITE } from './own-suite.ts';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Replaying a guide in `packages/sigil/docs/` as the program it claims to be.
 *
 * Two readers, which is why this is a module rather than the body of
 * `guides.test.ts`: that test replays every guide and compares what each `$`
 * line printed with what the page shows, and `website/scripts/capture-transcripts.ts`
 * replays the same steps with colour forced, to give the website the real SGR
 * output to draw. Two copies of "what a step is" would come to disagree about
 * which lines are runnable, and the website's drift test would then be checking
 * a transcript the guide test never ran. So both import these.
 *
 * Nothing here imports vitest, for the same reason: the capture script is run
 * by hand with `node`, outside any test runner.
 */

/** The repository root. */
export const root: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** Where the guides are. */
export const docs: string = resolve(root, 'packages/sigil/docs');

const require = createRequire(import.meta.url);

/**
 * vitest's package directory, as this package resolves it -- the version the
 * scaffold names, since `prepare()` hands the scaffold this package's own
 * `devDependencies` to write.
 */
const vitest = dirname(require.resolve('vitest/package.json'));

/**
 * What a `$ npm test` step adds to `environment()`: no colour.
 *
 * vitest colours its summary whenever tinyrainbow says so, which is on unless
 * `TERM` is `dumb` and is never asked of the stream -- so a pipe on CI is
 * coloured, and only an agent's environment had made it plain locally, since
 * vitest turns colour off for one. `NO_COLOR` outranks every input it reads.
 * The app's own tests are unaffected: `runOnTerminal()` clears `NO_COLOR` in its
 * child, and a test terminal reads no environment at all.
 */
export const TEST_ENV: Readonly<Record<string, string>> = { NO_COLOR: '1' };

export interface Guide {
  /** The markdown file, under `packages/sigil/docs/`. */
  readonly file: string;
  /**
   * The app `sigil new` would have written before the guide's first block. The
   * name is the bin the transcripts call.
   */
  readonly scaffold: string;
}

export const GUIDES: readonly Guide[] = [
  { file: 'getting-started.md', scaffold: 'my-cli' },
  { file: 'testing.md', scaffold: 'my-cli' },
  { file: 'telemetry.md', scaffold: 'my-cli' },
  { file: 'extensions.md', scaffold: 'my-cli' },
];

export interface Block {
  readonly body: string;
  readonly info: string;
  /** What follows the language on the fence line: `title="src/x/package.json"`. */
  readonly meta: string;
  /** The line of the markdown file the opening fence is on, counting from 1. */
  readonly line: number;
}

/** Every fenced block in a markdown file, in order. */
export function blocks(markdown: string): Block[] {
  const found: Block[] = [];
  for (const match of markdown.matchAll(/^```(\S*)([^\n]*)\n([\s\S]*?)^```$/gm)) {
    const line = markdown.slice(0, match.index).split('\n').length;
    found.push({ body: match[3]!, info: match[1]!, line, meta: match[2]!.trim() });
  }
  return found;
}

export type Step =
  | { readonly kind: 'write'; readonly body: string; readonly path: string }
  | {
      readonly argv: readonly string[];
      /** The lines the transcript shows, in order, with every `...` taken out. */
      readonly expected: readonly string[];
      readonly kind: 'build';
      readonly typed: string;
    }
  | {
      readonly argv: readonly string[];
      readonly env: Readonly<Record<string, string>>;
      readonly expected: string;
      readonly kind: 'run';
      readonly typed: string;
    }
  | {
      readonly argv: readonly string[];
      /** The lines the transcript shows, in order, with every `...` taken out. */
      readonly expected: readonly string[];
      readonly kind: 'test';
      readonly typed: string;
    };

/**
 * A path comment, as one line: `// src/commands/deploy.ts`. It names a file only
 * on a block's first line, and `misplaced()` looks for it on the others.
 */
const PATH = /^\/\/ ([\w./-]+\.(?:[cm]?[jt]s))$/;

/** A fence's `title="<path>"`, only where the title is nothing but a path. */
const TITLE = /(?:^|\s)title="([\w./-]+\.json)"/;

/** Whether a fence's language is one whose blocks can be files. */
function isFile(info: string): boolean {
  return info === 'js' || info === 'ts';
}

/**
 * The `// <path>` comments in a guide that are not on their block's first line.
 *
 * `steps()` writes a block only when its first line is the comment, so one that
 * has moved down is a file nothing runs -- and nothing says so, because the
 * block is then just another fragment. oxfmt sorts the imports in a markdown
 * code block and a comment travels with the import under it, which is how a
 * heading ends up on line 2.
 *
 * @param guide - The guide.
 * @param markdown - Its text.
 * @returns One description per misplaced comment, naming the markdown line it is on.
 */
export function misplaced(guide: Guide, markdown: string): string[] {
  const found: string[] = [];
  for (const { body, info, line } of blocks(markdown)) {
    if (!isFile(info)) {
      continue;
    }
    body.split('\n').forEach((text, row) => {
      if (row > 0 && PATH.test(text)) {
        found.push(
          `${guide.file}:${line + row + 1}: "${text}" is on line ${row + 1} of its block, not line 1`
        );
      }
    });
  }
  return found;
}

/**
 * The argv that builds a scaffolded app, from the app's directory: what its
 * `build` script runs, `sigil build`, with node directly and the toolchain
 * from source, as `pnpm --filter @ttylabs/cli dev` runs it. The app has no
 * `@ttylabs/cli` installed in it, and does not need one: the build reads the
 * app off disk and bundles `@ttylabs/sigil` from the copy `prepare()` put under
 * its `node_modules`.
 */
const BUILD: readonly string[] = [join(root, 'packages/cli/src/sigil.ts'), 'build'];

/** A leading `NAME=value` on a transcript line. */
const ASSIGN = /^([A-Z_][A-Z0-9_]*)=(\S*)$/;

/**
 * A guide as the steps that replay it.
 *
 * - a `js` or `ts` block whose first line is `// <path>` is written to that
 *   path, replacing whatever an earlier block wrote there;
 * - a `console` block is a transcript, and every `$` line in it that calls the
 *   app's bin is a run, with the lines under it as the output it must print;
 * - a `$ npm run build` line is the app's build, run over every file written so
 *   far, with the toolchain from source -- what the app's `build` script runs,
 *   `sigil build`. Its output opens with a table of every file written and its
 *   size, which changes with every edit to the runtime, so the transcript elides
 *   it with `...` and what it does show has to appear in the output, in order:
 *   the summary line, which is what says how many commands were built and which
 *   files were written. A step of its own rather than a run, for the reason a
 *   test run is: the output is not fixed, so there is nothing to capture;
 * - a `$ npm test` line is the app's test suite, run over every file written
 *   so far. A vitest summary carries a start time and a duration, so the
 *   transcript elides with `...` and what it does show has to appear in the
 *   output, in that order. A step of its own rather than a run, because a run's
 *   output is compared whole and is what the website captures.
 *
 * @param guide - The guide.
 * @param markdown - Its text.
 * @returns The writes, the runs, the builds and the test runs, in document order, and the
 *   `$` lines that were not runnable here.
 */
export function steps(guide: Guide, markdown: string): { skipped: string[]; steps: Step[] } {
  const out: Step[] = [];
  const skipped: string[] = [];

  for (const { body, info, meta } of blocks(markdown)) {
    if (isFile(info)) {
      const path = PATH.exec(body.split('\n', 1)[0]!)?.[1];
      if (path !== undefined) {
        out.push({ body: body.slice(body.indexOf('\n') + 1), kind: 'write', path });
      }
      continue;
    }
    // JSON has no comment to carry a path, so a file is named on the fence line, the way
    // the site names one (`title="..."`). A title that is not a bare path -- `package.json,
    // the relevant part` -- is an excerpt and is not written, so a page can show the one
    // key of a manifest it is about without replacing the manifest
    const title = info === 'json' ? TITLE.exec(meta)?.[1] : undefined;
    if (title !== undefined) {
      out.push({ body, kind: 'write', path: title });
      continue;
    }
    if (info !== 'console') {
      continue;
    }

    // a `$` line and the output lines under it, up to the next `$`
    for (const chunk of body.split(/^(?=\$ )/m)) {
      if (!chunk.startsWith('$ ')) {
        continue;
      }
      const [first = '', ...rest] = chunk.replace(/\n$/, '').split('\n');
      const typed = first.slice(2);
      if (/["'`\\]/.test(typed)) {
        throw new Error(`${guide.file}: quoting is not supported in "${typed}"`);
      }

      const words = typed.split(/\s+/).filter(Boolean);
      const env: Record<string, string> = {};
      while (words.length > 0 && ASSIGN.test(words[0]!)) {
        const [, name, value] = ASSIGN.exec(words.shift()!)!;
        env[name!] = value!;
      }

      if (Object.keys(env).length === 0 && words.join(' ') === 'npm test') {
        out.push({
          argv: OWN_SUITE,
          expected: rest.filter((line) => line !== '...'),
          kind: 'test',
          typed,
        });
        continue;
      }
      if (Object.keys(env).length === 0 && words.join(' ') === 'npm run build') {
        out.push({
          argv: BUILD,
          expected: rest.filter((line) => line !== '...'),
          kind: 'build',
          typed,
        });
        continue;
      }
      if (words[0] !== guide.scaffold) {
        skipped.push(typed);
        continue;
      }
      out.push({
        argv: ['dev.ts', ...words.slice(1)],
        env,
        expected: rest.join('\n'),
        kind: 'run',
        typed,
      });
    }
  }
  return { skipped, steps: out };
}

/**
 * The environment a transcript is run in.
 *
 * Fixed rather than inherited for everything that changes what an app prints:
 * the width help wraps at, colour, sigil's own debug log, where a module is
 * resolved from, and every variable a
 * transcript in the guide sets -- so a `DEPLOY_RETRIES` left in somebody's shell
 * cannot change the answer to a line that does not set it. A caller that wants
 * colour adds `FORCE_COLOR` after this, which is what the capture script does.
 *
 * And every variable vitest sets in a worker, because the guide test runs in
 * one and a `$ npm test` step starts a vitest of its own: that one is the app's
 * suite, run the way its author would run it, and it should not inherit the
 * worker's idea of which pool and which worker it is.
 */
export function environment(
  all: readonly Step[],
  own: Readonly<Record<string, string>>
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // NODE_PATH is the one that decides what `sigil build` can resolve from a temporary app:
  // pnpm's shims set it to its private hoist directory, so whether the build finds
  // `typescript` -- and then fails on the scaffold's `@types/node` -- would be the
  // machine's answer rather than the guide's
  const fixed = new Set(['DEBUG', 'FORCE_COLOR', 'NODE_PATH', 'NO_COLOR', 'SIGIL_LOCALE']);
  for (const name of Object.keys(env)) {
    // by upper-cased name, because the copy above is a plain object and Windows keeps a
    // variable's spelling as whoever set it wrote it: `Node_Path` is `NODE_PATH` there
    if (fixed.has(name.toUpperCase()) || name.toUpperCase().startsWith('VITEST')) {
      delete env[name];
    }
  }
  for (const step of all) {
    if (step.kind === 'run') {
      for (const name of Object.keys(step.env)) {
        delete env[name];
      }
    }
  }
  return { ...env, COLUMNS: '80', ...own };
}

export interface Ran {
  readonly code: number | null;
  readonly output: string;
}

/** Runs node in `cwd`, reading stdout and then stderr. */
export function run(cwd: string, argv: readonly string[], env: NodeJS.ProcessEnv): Promise<Ran> {
  return new Promise((settle, fail) => {
    const child = spawn(process.execPath, [...argv], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    let stdout = '';
    child.stderr.on('data', (chunk: Buffer) => void (stderr += chunk.toString()));
    child.stdout.on('data', (chunk: Buffer) => void (stdout += chunk.toString()));
    child.on('error', fail);
    child.on('close', (code) => {
      // `\r?` because a pipe on Windows is still whatever wrote to it
      settle({ code, output: (stdout + stderr).replace(/\r\n/g, '\n').replace(/\n+$/, '') });
    });
  });
}

/**
 * A guide as LF, whatever the checkout gave it. `.gitattributes` leaves `.md` to
 * `text=auto`, so Windows checks the guides out CRLF -- and every expected line
 * then ends in a `\r` the program's own output never had.
 */
export function readGuide(file: string): string {
  return readFileSync(join(docs, file), 'utf-8').replace(/\r\n/g, '\n');
}

/**
 * Writes the app `sigil new` would have scaffolded for a guide into `dir`, with
 * `@ttylabs/sigil` installed as a copy, as a publish ships it (`installSigil()`).
 *
 * @param dir - An empty directory.
 * @param guide - The guide.
 */
export function prepare(dir: string, guide: Guide): void {
  for (const file of scaffold({
    language: 'ts',
    layout: 'multi',
    linter: 'oxlint',
    manager: 'npm',
    name: guide.scaffold,
    version: '0.0.0',
    // what `sigil new` itself writes, which is the toolchain's own
    versions: (
      JSON.parse(readFileSync(join(root, 'packages/cli/package.json'), 'utf-8')) as {
        devDependencies: Record<string, string>;
      }
    ).devDependencies,
  })) {
    mkdirSync(dirname(join(dir, file.path)), { recursive: true });
    writeFileSync(join(dir, file.path), file.contents);
  }
  installSigil(join(dir, 'node_modules'));
  // and the test runner the scaffold names, for a `$ npm test` step: a junction,
  // which Windows makes without the privilege a symlink needs and every other
  // platform reads as an ordinary directory link
  symlinkSync(vitest, join(dir, 'node_modules', 'vitest'), 'junction');
}

/**
 * Writes one `write` step into the app.
 *
 * @param dir - The app.
 * @param step - The step.
 */
export function write(dir: string, step: Step & { kind: 'write' }): void {
  mkdirSync(dirname(join(dir, step.path)), { recursive: true });
  writeFileSync(join(dir, step.path), step.body);
}
