import { displayPath, formatDiagnostic, isFatal } from '../../src/build/diagnostic.js';
import { typeCheck } from '../../src/build/typecheck.js';
import { tempDir } from '../temp.js';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(__dirname, '../fixtures/typecheck');

/**
 * `sigil build` type-checks, and it does so with the app's own compiler and the
 * app's own config.
 *
 * The fixtures under `test/fixtures/typecheck/` are excluded from this
 * package's own tsconfig, which is the same thing the JSX template fixture
 * needs and for the same reason: `broken/` holds a deliberate type error, and a
 * suite that fails on its own fixture is a suite nobody can run.
 */
describe('type-checking an app', () => {
  it('should pass a clean app', () => {
    const result = typeCheck({ cwd: join(fixtures, 'clean') });

    expect(result.checked).to.equal(true);
    expect(result.diagnostics).to.deep.equal([]);
    expect(isFatal(result.diagnostics)).to.equal(false);
  });

  it('should report a type error, with the file and the position', () => {
    const result = typeCheck({ cwd: join(fixtures, 'broken') });

    expect(result.checked).to.equal(true);
    expect(result.diagnostics).to.have.lengthOf(1);

    const [diagnostic] = result.diagnostics;
    expect(diagnostic!.severity).to.equal('error');
    expect(diagnostic!.file).to.equal(join(fixtures, 'broken', 'commands', 'ship.ts'));
    expect(diagnostic!.line).to.equal(2);
    expect(diagnostic!.column).to.be.a('number');
    expect(diagnostic!.message).to.contain('TS2322');
  });

  it('should make a type error fatal', () => {
    // "build type-checks" has to mean the build stops, or it is a warning
    // nobody reads and the app ships anyway
    expect(isFatal(typeCheck({ cwd: join(fixtures, 'broken') }).diagnostics)).to.equal(true);
  });

  it('should report an absolute path, so one report can hold every pass', () => {
    // the compiler is run with the app as its cwd and writes relative paths;
    // every other pass carries an absolute one, and a report holding both
    // spellings is one nobody can sort
    const [diagnostic] = typeCheck({ cwd: join(fixtures, 'broken') }).diagnostics;
    expect(diagnostic!.file.startsWith(fixtures)).to.equal(true);
  });

  describe('when there is nothing to check', () => {
    it('should skip a JavaScript app without a word, rather than failing it or telling it', () => {
      // an app with no tsconfig has nothing to type-check, which is not a
      // thing to be wrong about -- and `sigil new --lang js` writes exactly this app,
      // so a note on every run of it reads as a problem with a correct app (SIG-1113)
      const result = typeCheck({ cwd: join(fixtures, 'js-only') });

      expect(result.checked).to.equal(false);
      expect(result.diagnostics).to.deep.equal([]);
      expect(result.skipped).to.equal(undefined);
    });

    it('should say so when an app has TypeScript and no tsconfig, which is news', () => {
      const away = tempDir('sigil-typecheck-');
      mkdirSync(join(away, 'src'), { recursive: true });
      writeFileSync(join(away, 'src', 'index.ts'), 'export const x: number = 1;\n', 'utf-8');

      const result = typeCheck({ cwd: away });

      expect(result.checked).to.equal(false);
      expect(result.skipped).to.contain('so the app is not type-checked');
    });

    it("should not count TypeScript that is not the app's own", () => {
      // a dependency's declarations, and a dot directory's, are not the app's source
      const away = tempDir('sigil-typecheck-');
      mkdirSync(join(away, 'node_modules', 'dep'), { recursive: true });
      mkdirSync(join(away, '.cache'), { recursive: true });
      writeFileSync(join(away, 'node_modules', 'dep', 'index.d.ts'), 'export {};\n', 'utf-8');
      writeFileSync(join(away, '.cache', 'x.ts'), 'export {};\n', 'utf-8');
      writeFileSync(join(away, 'index.js'), 'export {};\n', 'utf-8');
      mkdirSync(join(away, 'dist'), { recursive: true });
      writeFileSync(join(away, 'dist', 'index.d.ts'), 'export {};\n', 'utf-8');

      expect(typeCheck({ cwd: away }).skipped).to.equal(undefined);
    });

    it('should say so when a config names a file that is not there', () => {
      const result = typeCheck({
        cwd: join(fixtures, 'clean'),
        project: 'tsconfig.nope.json',
      });

      expect(result.checked).to.equal(false);
      expect(result.skipped).to.contain('tsconfig.nope.json');
    });

    it('should say so for a named config that is not there, whatever the app holds', () => {
      // the caller asked for that file, so it is not a JavaScript app being left alone
      const result = typeCheck({ cwd: join(fixtures, 'js-only'), project: 'tsconfig.nope.json' });

      expect(result.skipped).to.contain('tsconfig.nope.json');
    });

    it('should skip, and say why, when the app has no typescript to check with', () => {
      // outside the workspace entirely, so there is no `node_modules` chain to
      // resolve a compiler through
      const away = tempDir('sigil-typecheck-');
      writeFileSync(join(away, 'tsconfig.json'), '{}', 'utf-8');

      const result = typeCheck({ cwd: away });

      expect(result.checked).to.equal(false);
      expect(result.skipped).to.contain('typescript could not be resolved');
      expect(result.skipped).to.contain('devDependency');
    });
  });

  it('should take a config the caller names', () => {
    const result = typeCheck({ cwd: join(fixtures, 'clean'), project: 'tsconfig.json' });
    expect(result.checked).to.equal(true);
  });

  it('should surface a compiler that refuses to run rather than calling it clean', () => {
    // a non-zero exit with nothing parseable behind it is the compiler saying
    // it could not do the job -- a `composite` project that cannot be told
    // `--noEmit`, an option it does not know. Swallowing that reports a clean
    // type-check for a check that never happened
    const away = tempDir('sigil-typecheck-');
    writeFileSync(join(away, 'tsconfig.json'), '{}', 'utf-8');
    const refuses = join(away, 'refuses.js');
    writeFileSync(refuses, 'console.error("I will not"); process.exit(3);', 'utf-8');

    const result = typeCheck({ cwd: away, tsc: refuses });

    expect(result.checked).to.equal(true);
    expect(isFatal(result.diagnostics)).to.equal(true);
    expect(result.diagnostics[0]!.message).to.contain('exited 3');
    expect(result.diagnostics[0]!.message).to.contain('I will not');
  });

  describe("the compiler's output", () => {
    /**
     * An app with a config and a stand-in `tsc` that prints `count` copies of
     * one diagnostic, each ending in `eol`, then exits 2 as `tsc` does on an
     * error. A `.mjs` the code under test runs with node, so it starts the same
     * way on Windows -- no shebang is asked to do anything.
     */
    function printing(count: number, eol: string): { cwd: string; tsc: string } {
      const cwd = tempDir('sigil-typecheck-');
      writeFileSync(join(cwd, 'tsconfig.json'), '{}', 'utf-8');
      const tsc = join(cwd, 'tsc.mjs');
      const line = `index.ts(3,5): error TS2322: Type 'string' is not assignable to type 'number'.${eol}`;
      writeFileSync(
        tsc,
        `process.stdout.write(${JSON.stringify(line)}.repeat(${count}), () => process.exit(2));`,
        'utf-8'
      );
      return { cwd, tsc };
    }

    it('should locate a diagnostic written with CRLF line endings', () => {
      // the regression: `DIAGNOSTIC_RE` ends `.*$` and `.` does not match `\r`,
      // so every CRLF line failed to match and the lot collapsed into one
      // unlocated "exited 2 without reporting a diagnostic" naming tsconfig.json
      const { cwd, tsc } = printing(2, '\r\n');

      const { diagnostics } = typeCheck({ cwd, tsc });

      expect(diagnostics).to.have.lengthOf(2);
      for (const diagnostic of diagnostics) {
        expect(diagnostic.file).to.equal(join(cwd, 'index.ts'));
        expect(diagnostic.line).to.equal(3);
        expect(diagnostic.column).to.equal(5);
        expect(diagnostic.message).to.equal(
          "TS2322: Type 'string' is not assignable to type 'number'."
        );
      }
    });

    it('should never put a carriage return in a message', () => {
      // the unlocated dump is the other place a `\r` could land, and to a
      // terminal it is a cursor movement rather than a character
      const cwd = tempDir('sigil-typecheck-');
      writeFileSync(join(cwd, 'tsconfig.json'), '{}', 'utf-8');
      const tsc = join(cwd, 'tsc.mjs');
      writeFileSync(tsc, 'process.stdout.write("first\\r\\nsecond\\r\\n", () => process.exit(3));');

      const [diagnostic] = typeCheck({ cwd, tsc }).diagnostics;

      expect(diagnostic!.message).to.contain('first\nsecond');
      expect(diagnostic!.message).not.to.contain('\r');
    });

    it('should print more than 1 MiB of diagnostics', () => {
      // the regression: `spawnSync()`'s default `maxBuffer` is 1 MiB, so past
      // about 12,000 diagnostics the build threw `spawnSync ... ENOBUFS` where
      // the diagnostics should have been. 15,000 lines is about 1.2 MiB
      const { cwd, tsc } = printing(15_000, '\n');

      const { diagnostics } = typeCheck({ cwd, tsc });

      expect(diagnostics).to.have.lengthOf(15_000);
      expect(diagnostics.every((diagnostic) => diagnostic.line === 3)).to.equal(true);
    });

    it('should say in words when the compiler prints more than the build reads', () => {
      // a limit low enough to reach without printing 128 MiB to reach it
      const { cwd, tsc } = printing(1_000, '\n');

      expect(() => typeCheck({ cwd, maxOutput: 1024, tsc })).to.throw(
        /printed more than 1024 bytes on one stream, which is more than the build reads/
      );
      expect(() => typeCheck({ cwd, maxOutput: 1024, tsc })).not.to.throw(/ENOBUFS/);
    });

    it('should suggest a command a shell reads as one argument, from an app in a spaced directory', () => {
      // the regression: the suggestion printed `-p` as the config's absolute
      // path, unquoted, so an app under `app dir` -- a Windows profile
      // directory, often -- printed a command a shell splits in two
      const { tsc } = printing(1_000, '\n');
      const cwd = join(tempDir('sigil-typecheck-'), 'app dir');
      mkdirSync(cwd);
      writeFileSync(join(cwd, 'tsconfig.json'), '{}', 'utf-8');
      writeFileSync(join(cwd, 'my tsconfig.json'), '{}', 'utf-8');

      const suggested = (project?: string) => {
        try {
          typeCheck({ cwd, maxOutput: 1024, project, tsc });
        } catch (err) {
          return /`(tsc [^`]*)`/.exec((err as Error).message)?.[1];
        }
        return undefined;
      };

      // relative to the app's root, which is where `tsc` ran
      expect(suggested()).to.equal('tsc --noEmit -p tsconfig.json');
      // and quoted where a shell would split it
      expect(suggested('my tsconfig.json')).to.equal("tsc --noEmit -p 'my tsconfig.json'");
    });

    // a process cannot report a signal it sent itself on Windows, where a kill
    // is `TerminateProcess` and the parent sees an exit code instead
    it.skipIf(process.platform === 'win32')(
      'should say a compiler stopped by a signal may not have reported everything',
      () => {
        // the regression: a diagnostic then a SIGKILL came back as that one
        // diagnostic with nothing saying the checker had died, and a silent
        // SIGKILL as "exited without a status", which names no cause
        const cwd = tempDir('sigil-typecheck-');
        writeFileSync(join(cwd, 'tsconfig.json'), '{}', 'utf-8');
        const partial = join(cwd, 'partial.mjs');
        writeFileSync(
          partial,
          `process.stdout.write("index.ts(3,5): error TS2322: no.\\n", () => process.kill(process.pid, 'SIGKILL'));`,
          'utf-8'
        );
        const silent = join(cwd, 'silent.mjs');
        writeFileSync(silent, `process.kill(process.pid, 'SIGKILL');`, 'utf-8');

        const some = typeCheck({ cwd, tsc: partial }).diagnostics;
        expect(some).to.have.lengthOf(2);
        expect(some[0]!.line).to.equal(3);
        expect(some[1]!.message).to.contain('stopped by SIGKILL');
        expect(some[1]!.message).to.contain('may not be all of them');

        const none = typeCheck({ cwd, tsc: silent }).diagnostics;
        expect(none).to.have.lengthOf(1);
        expect(none[0]!.message).to.contain('stopped by SIGKILL before it finished');
        expect(isFatal(none)).to.equal(true);
      }
    );
  });

  it('should throw when the compiler cannot be started at all', () => {
    expect(() =>
      typeCheck({ cwd: join(fixtures, 'clean'), tsc: join(fixtures, 'no-such-file.js') })
    ).to.throw(/Failed to run the type checker/);
  });

  // a directory name holding a control character cannot be made on Windows
  describe.skipIf(process.platform === 'win32')(
    'an app whose root holds a control character',
    () => {
      // SIG-456: `main()` prints a thrown error as it stands, and both of these
      // quoted the app's root and the compiler under it raw -- so an app at
      // `h<ESC>]0;PWN<BEL>d` retitled the reader's window from a piped build.
      // Written with escapes, never raw bytes, for the reason `sources.test.ts` exists
      const TITLE = 'h\u001b]0;PWN\u0007d';

      /**
       * What `typeCheck()` threw.
       *
       * @param options - What to check.
       * @returns The message.
       */
      function thrown(options: Parameters<typeof typeCheck>[0]): string {
        try {
          typeCheck(options);
        } catch (err) {
          return (err as Error).message;
        }
        throw new Error('typeCheck() did not throw');
      }

      it('should not print one when the compiler prints more than the build reads', () => {
        const cwd = tempDir(`sigil-${TITLE}-`);
        writeFileSync(join(cwd, `p${TITLE}.json`), '{}', 'utf-8');
        const tsc = join(cwd, 'tsc.mjs');
        writeFileSync(tsc, `process.stdout.write('x'.repeat(4096), () => process.exit(2));`);

        const message = thrown({ cwd, maxOutput: 1024, project: `p${TITLE}.json`, tsc });

        expect(message).to.contain('printed more than 1024 bytes');
        // the compiler's path, the config in the command it suggests, and the root
        // the command is to be run in: three quotes of the one name
        expect(message.split(escapeControls(TITLE))).to.have.lengthOf(4);
        expect(message).not.to.match(/\p{Cc}/u);
      });

      it('should not print one when the compiler is not there', () => {
        const cwd = tempDir(`sigil-${TITLE}-`);
        writeFileSync(join(cwd, 'tsconfig.json'), '{}', 'utf-8');

        const message = thrown({ cwd, tsc: join(cwd, 'tsc.mjs') });

        expect(message).to.match(/^Failed to run the type checker at .*: no such file$/);
        expect(message).to.contain(escapeControls(TITLE));
        expect(message).not.to.match(/\p{Cc}/u);
      });

      it('should not print one when the compiler cannot be started', () => {
        // a spawn into a working directory that is not there is Node's own error,
        // which is the branch that quotes `run.error`; the config is named
        // absolutely, so it exists while the root does not
        const dir = tempDir(`sigil-${TITLE}-`);
        writeFileSync(join(dir, 'tsconfig.json'), '{}', 'utf-8');
        const tsc = join(dir, 'tsc.mjs');
        writeFileSync(tsc, 'process.exit(0);');

        const message = thrown({
          cwd: join(dir, 'gone'),
          project: join(dir, 'tsconfig.json'),
          tsc,
        });

        expect(message).to.match(/^Failed to run the type checker at /);
        expect(message).to.contain(escapeControls(TITLE));
        expect(message).not.to.match(/\p{Cc}/u);
      });
    }
  );
});

describe('a diagnostic', () => {
  it('should format as the line every compiler writes', () => {
    expect(
      formatDiagnostic({
        column: 7,
        file: '/app/commands/ship.ts',
        line: 2,
        message: "TS2322: Type 'string' is not assignable to type 'number'.",
        severity: 'error',
      })
    ).to.equal(
      "/app/commands/ship.ts:2:7: error: TS2322: Type 'string' is not assignable to type 'number'."
    );
  });

  it('should spell a Windows path the way the report does', () => {
    // the regression this is here for: `relative()` answers with the
    // platform's separator, so the same app was described as
    // `commands\\build.ts` on Windows and `commands/build.ts` everywhere
    // else -- and the tests, which only ever ran green on a POSIX machine
    // before CI saw them, asserted the second. Fed a backslash path on
    // purpose so this runs on every platform rather than only on the one
    // that has the problem.
    expect(
      formatDiagnostic({
        column: 24,
        file: 'commands\\computed.js',
        line: 2,
        message: '"desc" is computed rather than a string literal',
        severity: 'warning',
      })
    ).to.equal(
      'commands/computed.js:2:24: warning: "desc" is computed rather than a string literal'
    );
  });

  it('should leave a path that is already posix alone', () => {
    expect(displayPath('commands/db/migrate.js')).to.equal('commands/db/migrate.js');
  });

  it('should spell a drive-absolute path with forward slashes too', () => {
    // `D:/app/commands/build.ts` is a path node, a terminal and an editor all
    // still open, which is what makes one spelling affordable
    expect(displayPath('D:\\app\\commands\\build.ts')).to.equal('D:/app/commands/build.ts');
  });

  it('should format one with no position', () => {
    expect(
      formatDiagnostic({
        file: '/app/commands/a.js',
        message: 'no default export',
        severity: 'error',
      })
    ).to.equal('/app/commands/a.js: error: no default export');
  });

  it('should call a warning on its own survivable', () => {
    expect(isFatal([{ file: 'a.js', message: 'computed desc', severity: 'warning' }])).to.equal(
      false
    );
  });
});
