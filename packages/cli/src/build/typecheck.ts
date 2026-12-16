/**
 * Type-checking the app, with the app's own compiler.
 *
 * SIG-73 left this open -- "does `build` type-check, or is that the app's own
 * `tsc`? Delegating is simpler and faster" -- and the answer is that it type-
 * checks. An app that builds and then fails its own `tsc` has been told it is
 * fine by the tool whose job is to say so, and "simpler and faster" is not
 * worth that. It is a gate rather than a pass that produces anything: nothing
 * here emits, because Node strips types on its own and the bundler handles the
 * rest.
 *
 * ## The app's compiler, not the toolchain's
 *
 * `typescript` is an **optional peer dependency** and is resolved from the app
 * directory. The alternative -- bundling a TypeScript with `@ttylabs/cli` --
 * type-checks the app with a compiler the app never chose, so the build
 * disagrees with the editor and with CI about a program neither of them
 * changed. A version skew in a type checker is not a small disagreement: it is
 * new errors on code that was fine, or silence on code that is not.
 *
 * ## The CLI, not the programmatic API, and that is a version decision
 *
 * TypeScript 7 is the native port and its root export is a version string:
 * `createProgram` is gone, and its replacement lives under `typescript/unstable/`
 * and says so in the specifier. TypeScript 5 and 6 have the old API and not the
 * new one. Supporting an app on any of the three through the programmatic API
 * means two adapters, one of them written against a surface that has announced
 * it will move.
 *
 * `tsc --noEmit` is the one interface all three have, it has not changed in a
 * decade, and it is the same command the app's own `type-check` script runs --
 * so the build agrees with CI by construction rather than by coincidence.
 *
 * Spawning is the *build's* to do, and the one-process rule is about the
 * *output*: nothing `sigil build` emits may spawn anything. A compiler invoking
 * a compiler is ordinary, and this one is invoked once.
 *
 * The binary is run as `node <path-to-bin/tsc>` rather than executed directly,
 * because `bin/tsc` is a plain Node script with a shebang -- and a shebang is
 * not how anything starts on Windows.
 */

import { word } from '../shell.ts';
import { displayPath, type Diagnostic, type Severity } from './diagnostic.ts';
import { CLIError } from '@ttylabs/sigil';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

/** The config file an app is checked against, when it does not name one. */
const TSCONFIG = 'tsconfig.json';

/** How to type-check. */
export interface TypeCheckOptions {
  /** The app's root, which is where its compiler and config are looked for. */
  readonly cwd: string;
  /**
   * The config file, when it is not `tsconfig.json` in the app's root.
   *
   * Relative paths resolve against `cwd`.
   */
  readonly project?: string;
  /**
   * The `tsc` entry to run, when it should not be the app's own.
   *
   * For a test, and for an app whose compiler is somewhere this cannot find.
   * Not a thing to reach for otherwise -- the whole point is that the build
   * checks with what the app checks with.
   */
  readonly tsc?: string;
  /**
   * The most output, in bytes, the build reads from each of the compiler's
   * streams.
   *
   * For a test, which has to reach the limit without printing 128 MiB to do
   * it. Defaults to `TSC_MAX_OUTPUT`.
   */
  readonly maxOutput?: number;
}

/** What type-checking found, or why it did not happen. */
export interface TypeCheckResult {
  /** Whether a check actually ran. */
  readonly checked: boolean;
  /** What it found, empty when it passed or did not run. */
  readonly diagnostics: readonly Diagnostic[];
  /**
   * Why no check ran, when none did **and that is news**.
   *
   * Absent for a JavaScript app with no `tsconfig.json`, which has nothing to type-check
   * and nothing to be told about it (SIG-1113): `checked` is `false` there too.
   */
  readonly skipped?: string;
}

/**
 * `file(line,col): error TS2322: message`, which is what `--pretty false`
 * writes.
 *
 * The code is kept in the message rather than given a field of its own: it is
 * part of what the compiler tells the author, and it is what they will search
 * for.
 */
const DIAGNOSTIC_RE = /^(.+?)\((\d+),(\d+)\): (error|warning) (TS\d+: .*)$/;

/** A diagnostic with no file in front of it, such as a bad config option. */
const GLOBAL_RE = /^(error|warning) (TS\d+: .*)$/;

/**
 * How much the compiler may print before the build stops reading, in bytes,
 * **per stream**: it is `spawnSync()`'s `maxBuffer`, which counts stdout and
 * stderr separately, so the two together can reach twice this.
 *
 * `spawnSync()` defaults to 1 MiB and fails past it with `ENOBUFS`, which is
 * about 12,000 diagnostics -- a number a large app mid-migration reaches, and
 * the moment the build most needs to print them is the moment it would have
 * printed a buffer error instead. 128 MiB is about a million and a half, far
 * past any program anybody reads the errors of, and it is finite on purpose:
 * `Infinity` is accepted and does turn the limit off -- checked, a 3 MiB write
 * comes back whole -- but then what bounds the read is V8's longest string,
 * 536,870,888 code units, and decoding past that fails as
 * `ERR_STRING_TOO_LONG` rather than as anything this can name. Stopping well
 * short of it keeps the failure ours and plainly worded.
 */
const TSC_MAX_OUTPUT = 128 * 1024 * 1024;

/** The extensions that make a file TypeScript, a declaration file included. */
const TYPESCRIPT_FILE = /\.[cm]?tsx?$/;

/**
 * Whether the app holds any TypeScript, under its own root.
 *
 * `node_modules`, `dist` and every directory starting with a `.` are not the app's source, and a link is
 * not followed, so a workspace's other packages are never walked into. It stops at the
 * first file that answers, which for an app that has any is almost always the first
 * directory read.
 *
 * @param root - The app's root.
 * @returns `true` when a `.ts`, `.tsx`, `.mts` or `.cts` file is there.
 */
function hasTypeScript(root: string): boolean {
  const pending = [root];

  for (let dir = pending.pop(); dir !== undefined; dir = pending.pop()) {
    let entries;

    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      // a directory that cannot be read is one with nothing this can say about it
      continue;
    }

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'dist' && !entry.name.startsWith('.')) {
          pending.push(join(dir, entry.name));
        }
      } else if (entry.isFile() && TYPESCRIPT_FILE.test(entry.name)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Type-checks an app.
 *
 * @param options - Where the app is, and what to check it with.
 * @returns What it found, or why nothing ran.
 */
export function typeCheck(options: TypeCheckOptions): TypeCheckResult {
  const { cwd } = options;

  const project = options.project
    ? isAbsolute(options.project)
      ? options.project
      : resolve(cwd, options.project)
    : join(cwd, TSCONFIG);

  // looked for in the app's root and nowhere above it. `tsc` itself walks up,
  // and walking up here would find a monorepo's own config -- whose `include`
  // describes a different program entirely, so the build would report errors
  // about files the app does not contain and miss the ones it does
  if (!existsSync(project)) {
    // said for the config an app **named** and for an app that has TypeScript and no
    // config, which is news. A JavaScript app with no `tsconfig.json` is correct as it
    // stands -- `sigil new --lang js` writes exactly that -- and a note on every run
    // of it reads as something to fix (SIG-1113)
    if (options.project === undefined && !hasTypeScript(cwd)) {
      return { checked: false, diagnostics: [] };
    }

    return {
      checked: false,
      diagnostics: [],
      // escaped by the producer: this is a note rather than a diagnostic, so no
      // sink escapes it, and it is printed on every run of an app without a
      // tsconfig -- a failed bundle's included (SIG-447)
      skipped: `no ${escapeControls(options.project ?? TSCONFIG)} in ${escapeControls(cwd)}, so the app is not type-checked`,
    };
  }

  // an override that is not there is the caller's mistake, and it is worth
  // naming: left to the spawn it comes back as a non-zero exit with "Cannot
  // find module" on stderr, which reads as the app failing to type-check
  if (options.tsc !== undefined && !existsSync(options.tsc)) {
    throw new CLIError(`Failed to run the type checker at ${shownPath(options.tsc)}: no such file`);
  }

  const tsc = options.tsc ?? findTsc(cwd);
  if (!tsc) {
    return {
      checked: false,
      diagnostics: [],
      skipped: `${escapeControls(project)} exists but typescript could not be resolved from ${escapeControls(cwd)}; add it as a devDependency to have the build type-check`,
    };
  }

  const limit = options.maxOutput ?? TSC_MAX_OUTPUT;

  // `node <bin>` rather than the bin itself: it is a Node script behind a
  // shebang, and a shebang is not how anything starts on Windows
  const run = spawnSync(process.execPath, [tsc, '--noEmit', '--pretty', 'false', '-p', project], {
    cwd,
    encoding: 'utf-8',
    maxBuffer: limit,
  });

  // more output than the build will read is a thing to say in words: the raw
  // `spawnSync ... ENOBUFS` names neither the limit nor what to do about it,
  // and the compiler has been killed by then, so what was read is a prefix of
  // the diagnostics rather than all of them and is not reported as though it
  // were. The command it suggests names the config relative to the app's root,
  // which is where `tsc` ran, and through `word()`, because an absolute path
  // with a space in it -- a Windows profile directory, often -- is two
  // arguments to the shell it is pasted into
  if ((run.error as NodeJS.ErrnoException | undefined)?.code === 'ENOBUFS') {
    throw new CLIError(
      `The type checker at ${shownPath(tsc)} printed more than ${formatBytes(limit)} on one stream, which is more than the build reads, and was stopped; run \`tsc --noEmit -p ${rerun(cwd, project)}\` in ${shownPath(cwd)} to see what it found`
    );
  }

  // Node's own sentence, which names the file it failed to start as it stands
  if (run.error) {
    throw new CLIError(
      `Failed to run the type checker at ${shownPath(tsc)}: ${escapeControls(run.error.message)}`
    );
  }

  // one line ending from here on. A compiler that writes CRLF left a `\r` on
  // every line, which `DIAGNOSTIC_RE`'s `.*$` will not match -- so every
  // diagnostic fell through to the unlocated dump below, `\r`s and all, and a
  // carriage return in a message is a cursor movement to the terminal printing it
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`.replace(/\r\n?/g, '\n');
  const diagnostics = parseDiagnostics(output, cwd);

  // a compiler stopped by a signal did not finish, whatever it printed first:
  // the diagnostics before the signal are real and are kept, but they are a
  // prefix rather than the whole -- the reasoning the `ENOBUFS` branch above
  // follows -- and with nothing saying so the report reads as complete. And
  // with nothing printed, "exited without a status" named no cause at all
  if (run.signal) {
    return {
      checked: true,
      diagnostics: [
        ...diagnostics,
        {
          file: project,
          message: diagnostics.length
            ? `the type checker was stopped by ${run.signal} before it finished, so the diagnostics it reported may not be all of them`
            : `the type checker was stopped by ${run.signal} before it finished:\n${output.trim() || '(no output)'}`,
          severity: 'error',
        },
      ],
    };
  }

  // a non-zero exit with nothing parseable behind it is the compiler refusing
  // to run rather than the app failing to check -- a `composite` project that
  // cannot be told `--noEmit`, an option this build passed that it does not
  // know. Swallowing that would report a clean type-check for a check that
  // never happened, so the raw output becomes the diagnostic
  if (run.status !== 0 && !diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
    return {
      checked: true,
      diagnostics: [
        ...diagnostics,
        {
          file: project,
          message: `the type checker exited ${run.status ?? 'without a status'} without reporting a diagnostic:\n${output.trim() || '(no output)'}`,
          severity: 'error',
        },
      ],
    };
  }

  return { checked: true, diagnostics };
}

/**
 * The app's own `tsc`, or `undefined` when it has none.
 *
 * Resolved from the app rather than from here, which is the whole point: a
 * build that checked with its own TypeScript would disagree with the app's
 * editor about a program neither of them changed.
 *
 * @param cwd - The app's root.
 * @returns The path to its `tsc` entry.
 */
function findTsc(cwd: string): string | undefined {
  // resolution is relative to a *file*, and the app root may hold no module
  // this can name -- so a path that need not exist stands in for one
  const require = createRequire(join(cwd, 'noop.js'));

  let manifestPath;
  try {
    manifestPath = require.resolve('typescript/package.json');
  } catch {
    // the app has no typescript, which for a JavaScript app is correct
    return undefined;
  }

  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as {
      bin?: string | Record<string, string>;
    };
    const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.tsc;

    if (!bin) {
      return undefined;
    }

    const entry = resolve(dirname(manifestPath), bin);
    return existsSync(entry) ? entry : undefined;
  } catch {
    // a manifest that will not parse is not a compiler
    return undefined;
  }
}

/**
 * Reads what `--pretty false` wrote.
 *
 * @param output - Everything the compiler printed.
 * @param cwd - What its relative paths are relative to.
 * @returns One diagnostic per line it recognised.
 */
function parseDiagnostics(output: string, cwd: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  for (const line of output.split('\n')) {
    const located = DIAGNOSTIC_RE.exec(line);
    if (located) {
      const [, file, row, column, severity, message] = located;
      diagnostics.push({
        column: Number(column),
        // the compiler is run with the app as its cwd, so its paths are
        // relative to that; absolute is what a diagnostic from any other pass
        // carries, and one report holding both spellings is one nobody can sort
        file: resolve(cwd, file!),
        line: Number(row),
        message: message!,
        severity: severity as Severity,
      });
      continue;
    }

    const global = GLOBAL_RE.exec(line);
    if (global) {
      const [, severity, message] = global;
      diagnostics.push({ file: cwd, message: message!, severity: severity as Severity });
    }
  }

  return diagnostics;
}

/**
 * A byte count the way the limit was chosen, in whole MiB where it is one.
 *
 * @param bytes - The count.
 * @returns The text.
 */
function formatBytes(bytes: number): string {
  const mib = bytes / (1024 * 1024);
  return Number.isInteger(mib) ? `${mib} MiB` : `${bytes} bytes`;
}

/**
 * The config as the `-p` of a command run from the app's root.
 *
 * Relative, because that is where `tsc` ran and it is usually just
 * `tsconfig.json`; forward-slashed, which `tsc` takes on Windows too; and
 * quoted where a shell would split it.
 *
 * @param cwd - The app's root.
 * @param project - The config's absolute path.
 * @returns The argument.
 */
function rerun(cwd: string, project: string): string {
  // escaped after quoting, for `shownPath()`'s reason: a config whose name holds
  // a control character is one this command cannot spell for a shell anyway, and
  // printing it as it stands is the retitle (SIG-456)
  return escapeControls(word(displayPath(relative(cwd, project))));
}

/**
 * A path a thrown error quotes: the app's root, or a compiler under it.
 *
 * Escaped where the sentence is built, because `main()` prints an error as it
 * stands, and both paths are whatever the file system holds -- an app under
 * `h<ESC>]0;PWN<BEL>d` printed a retitle from a piped `sigil build` through
 * either throw below (SIG-456). The `no tsconfig.json in <root>` note was
 * escaped the same way by SIG-447; these were the two sentences it left.
 * `escapeControls()` rather than `escapeMessage()`, since a newline in a path is
 * a line it would forge rather than one of the message's own.
 *
 * @param path - The path.
 * @returns It, forward-slashed and escaped by `escapeControls()`.
 */
function shownPath(path: string): string {
  return escapeControls(displayPath(path));
}
