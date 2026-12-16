import { errorExitCode, errorHandler, renderError } from '../src/error-handler.js';
import type { ErrorContext, ParseState } from '../src/types.js';
import { CLIError } from '../src/util/cli-error.js';
import { errorMessage } from '../src/util/error-message.js';
import { createWriteStream, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Collects everything written to it so a test can assert on the rendered text
 * without touching the real stderr.
 */
function sink() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(chunk.toString());
      cb();
    },
  }) as unknown as NodeJS.WritableStream;
  return {
    stream,
    get text() {
      return chunks.join('');
    },
  };
}

describe('errorHandler', () => {
  let exitCode: typeof process.exitCode;

  beforeEach(() => {
    exitCode = process.exitCode;
  });

  afterEach(() => {
    // a leaked exit code would fail the entire test run
    process.exitCode = exitCode;
  });

  it('should render an error message without a stack trace', () => {
    const out = sink();
    errorHandler(new CLIError('Missing required options: --foo'), { stderr: out.stream });

    expect(out.text).toBe('Error: Missing required options: --foo\n');
    expect(out.text).not.toContain('at ');
    expect(process.exitCode).toBe(1);
  });

  it('should render a CLIError subclass by its message, whatever its name', () => {
    class Refused extends CLIError {}
    const out = sink();
    errorHandler(new Refused('Expected schema to be an object'), { stderr: out.stream });

    expect(out.text).toBe('Error: Expected schema to be an object\n');
  });

  it('should render an error with no message by its name', () => {
    const out = sink();
    errorHandler(new CLIError(''), { stderr: out.stream });

    expect(out.text).toBe('Error: CLIError\n');
  });

  it('should render values that are not errors', () => {
    expect(renderError('boom')).toBe('Error: boom');
    expect(renderError({ message: 'plain object' })).toBe('Error: plain object');
    expect(renderError(123)).toBe('Error: 123');
    expect(renderError(null)).toBe('Error: Unknown error');
    expect(renderError(undefined)).toBe('Error: Unknown error');
    expect(renderError('')).toBe('Error: Unknown error');
    expect(renderError({})).toBe('Error: [object Object]');
    expect(renderError([])).toBe('Error: Unknown error');
    expect(renderError(Symbol('nope'))).toBe('Error: Symbol(nope)');
  });

  it('should render a null prototype object that cannot be stringified', () => {
    expect(renderError(Object.create(null))).toBe('Error: Unknown error');
  });

  it('should survive a message getter that throws', () => {
    const err = new CLIError('never read');
    Object.defineProperty(err, 'message', {
      get() {
        throw new Error('getter exploded');
      },
    });

    // `name` is the next best thing it has to say for itself
    expect(renderError(err)).toBe('Error: CLIError');
  });

  it('should survive message and name getters that both throw', () => {
    const err = new CLIError('never read');
    for (const key of ['message', 'name']) {
      Object.defineProperty(err, key, {
        get() {
          throw new Error('getter exploded');
        },
      });
    }

    expect(renderError(err)).toBe('Error: Unknown error');
  });

  it('should survive a toString that throws', () => {
    expect(
      renderError({
        toString() {
          throw new Error('toString exploded');
        },
      })
    ).toBe('Error: Unknown error');
  });

  it('should not be stopped by a value that cannot be inspected', () => {
    const out = sink();
    const err = {
      message: 'the real error',
      exitCode: 6,
      [Symbol.for('nodejs.util.inspect.custom')]() {
        throw new Error('inspect exploded');
      },
    };

    expect(() => errorHandler(err, { stderr: out.stream })).not.toThrow();
    expect(out.text).toBe('Error: the real error\n');
    expect(process.exitCode).toBe(6);
  });

  it('should write exactly one trailing newline', () => {
    const out = sink();
    errorHandler(new CLIError('trailing'), {
      render: () => 'already newlined\n\n',
      stderr: out.stream,
    });

    expect(out.text).toBe('already newlined\n');
  });

  // SIG-342: an error message echoes argv, so one argument holding a long run of
  // newlines reached an unanchored `/[\r\n]+$/` that is quadratic in it -- measured
  // for SIG-342 at 8,306ms for 80,000. 200,000 is tens of seconds that way and a
  // millisecond now
  it('should not stall on an argument made of newlines', () => {
    const out = sink();
    const run = '\n'.repeat(200_000);
    errorHandler(new CLIError(`Unexpected argument "${run}"`), { stderr: out.stream });

    expect(out.text).toBe(`Error: Unexpected argument "${run}"\n`);
  });

  it('should honor an exit code on the error', () => {
    const out = sink();
    errorHandler(Object.assign(new Error('nope'), { exitCode: 7 }), { stderr: out.stream });

    expect(process.exitCode).toBe(7);
  });

  it('should honor an explicit exit code of zero', () => {
    const out = sink();
    errorHandler(Object.assign(new Error('help'), { exitCode: 0 }), { stderr: out.stream });

    expect(process.exitCode).toBe(0);
  });

  // SIG-663: the process's own stderr is written through `writeTo()`, so a write
  // that fails is a thrown error here and the exit code is what is left to say so.
  // A stream the caller supplied is `write()`, and its failure is the caller's
  describe('a stderr that refuses the message', () => {
    let write: ReturnType<typeof vi.spyOn>;
    afterEach(() => write?.mockRestore());

    /** The process's own stderr refusing: the only one whose failure is a cut-off. */
    const ownRefusing = (code: string, extra: object = {}) => {
      write = vi.spyOn(process.stderr, 'write').mockImplementation(() => {
        throw Object.assign(new Error(code), { code, ...extra });
      });
    };

    const refusing = (code: string): NodeJS.WritableStream =>
      ({
        write() {
          throw Object.assign(new Error(code), { code });
        },
      }) as unknown as NodeJS.WritableStream;

    it('should not throw out of the error path, and keep the error’s own code', () => {
      expect(() =>
        errorHandler(Object.assign(new Error('nope'), { exitCode: 2 }), {
          stderr: refusing('EFBIG'),
        })
      ).not.toThrow();
      expect(process.exitCode).toBe(2);
    });

    it('should keep the error’s own code when the process’s stderr refused the message', () => {
      ownRefusing('EFBIG');
      errorHandler(Object.assign(new Error('nope'), { exitCode: 2 }));

      expect(process.exitCode).toBe(2);
    });

    it('should not report success over an error that asked for zero and was not written', () => {
      ownRefusing('ENOSPC');
      errorHandler(Object.assign(new Error('help'), { exitCode: 0 }));

      expect(process.exitCode).toBe(1);
    });

    it('should leave a zero alone when the reader went away, since nothing was cut off', () => {
      ownRefusing('EPIPE');
      errorHandler(Object.assign(new Error('help'), { exitCode: 0 }));

      expect(process.exitCode).toBe(0);
    });

    it('should not throw out of the error path over a write error that cannot be read', () => {
      write = vi.spyOn(process.stderr, 'write').mockImplementation(() => {
        throw Object.defineProperty(new Error('hostile'), 'code', {
          get() {
            throw new Error('getter');
          },
        });
      });

      expect(() => errorHandler(Object.assign(new Error('help'), { exitCode: 0 }))).not.toThrow();
      // an error that cannot be read is not known to be the reader leaving, so it is
      // not given the benefit of the doubt
      expect(process.exitCode).toBe(1);
    });

    it('should write a supplied fs.WriteStream through its own queue, in order', async () => {
      // a stream with a descriptor of its own: `writeTo()` would take the
      // descriptor and put the message ahead of what the stream still holds
      const dir = mkdtempSync(join(tmpdir(), 'sigil-error-handler-'));
      const file = join(dir, 'log.txt');
      const stream = createWriteStream(file);
      try {
        // the descriptor is assigned on `open`, which is when it can be taken
        await new Promise((settle) => stream.once('open', settle));
        stream.write('line 1\n');
        stream.write('line 2\n');
        errorHandler(new CLIError('boom'), { stderr: stream });
        stream.write('line 3\n');
        await new Promise((settle) => stream.end(settle));

        expect(readFileSync(file, 'utf-8')).toBe('line 1\nline 2\nError: boom\nline 3\n');
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    });

    it('should leave a stream the caller supplied to write(), and its failure to the caller', () => {
      errorHandler(Object.assign(new Error('help'), { exitCode: 0 }), {
        stderr: refusing('ENOSPC'),
      });

      expect(process.exitCode).toBe(0);
    });
  });

  it('should honor an exit code on a value that is not an error', () => {
    const out = sink();
    errorHandler({ message: 'nope', exitCode: 3 }, { stderr: out.stream });

    expect(out.text).toBe('Error: nope\n');
    expect(process.exitCode).toBe(3);
  });

  it('should ignore an exit code that a process cannot carry', () => {
    expect(errorExitCode(Object.assign(new Error('a'), { exitCode: '2' }))).toBe(1);
    expect(errorExitCode(Object.assign(new Error('b'), { exitCode: 1.5 }))).toBe(1);
    expect(errorExitCode(Object.assign(new Error('c'), { exitCode: -1 }))).toBe(1);
    expect(errorExitCode(Object.assign(new Error('d'), { exitCode: 256 }))).toBe(1);
    expect(errorExitCode(Object.assign(new Error('e'), { exitCode: NaN }))).toBe(1);
    expect(errorExitCode(new Error('f'))).toBe(1);
    expect(errorExitCode(null)).toBe(1);
    expect(errorExitCode(undefined)).toBe(1);
    expect(errorExitCode('boom')).toBe(1);
  });

  it('should survive an exit code getter that throws', () => {
    const err = new Error('nope');
    Object.defineProperty(err, 'exitCode', {
      get() {
        throw new Error('getter exploded');
      },
    });

    expect(errorExitCode(err)).toBe(1);
  });

  it('should use a custom renderer and hand it the parse state', () => {
    const out = sink();
    const state = { cmd: { name: 'build' } } as unknown as ParseState;
    let seen: ErrorContext | undefined;

    errorHandler(new CLIError('nope'), {
      render: (err, ctx) => {
        seen = ctx;
        return `usage: ${(err as Error).message}`;
      },
      state,
      stderr: out.stream,
    });

    expect(out.text).toBe('usage: nope\n');
    expect(seen?.state).toBe(state);
  });

  it('should fall back to the default renderer when a custom one throws', () => {
    const out = sink();
    errorHandler(new CLIError('the real error'), {
      render: () => {
        throw new Error('renderer exploded');
      },
      stderr: out.stream,
    });

    expect(out.text).toBe('Error: the real error\n');
    expect(process.exitCode).toBe(1);
  });

  it('should still set the exit code when the stream cannot be written to', () => {
    // a closed pipe, a destroyed socket: rendering an error must not raise
    // a second, worse one
    const stream = {
      write() {
        throw Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
      },
    } as unknown as NodeJS.WritableStream;

    expect(() =>
      errorHandler(Object.assign(new Error('the real error'), { exitCode: 5 }), { stderr: stream })
    ).not.toThrow();
    expect(process.exitCode).toBe(5);
  });

  it('should coerce a renderer that does not return a string', () => {
    const out = sink();
    errorHandler(new CLIError('nope'), {
      render: () => 42 as unknown as string,
      stderr: out.stream,
    });

    expect(out.text).toBe('42\n');
  });
});

describe('errorMessage', () => {
  it('should be the message renderError() prints, without the prefix', () => {
    // one definition: the components, the signals graph, the command loader and
    // the toolchain all ask this, and so does the error handler
    for (const err of [
      new CLIError('boom'),
      'a string',
      null,
      Object.create(null),
      { name: 'X' },
    ]) {
      expect(renderError(err)).toBe(`Error: ${errorMessage(err)}`);
    }
  });

  it('should answer for a value the inline form threw on', () => {
    // `x instanceof Error ? x.message : String(x)` threw here, because
    // `String(Object.create(null))` is a TypeError
    expect(errorMessage(Object.create(null))).toBe('Unknown error');
  });

  it('should fall back to the string form when a message getter throws', () => {
    // not a value the inline form threw on -- it gave `[object Object]` too --
    // but `x.message` read directly would have thrown
    expect(
      errorMessage({
        get message(): string {
          throw new Error('getter');
        },
      })
    ).toBe('[object Object]');
  });

  it('should never be empty', () => {
    expect(errorMessage(new Error(''))).toBe('Error');
    expect(errorMessage('')).toBe('Unknown error');
    expect(errorMessage(undefined)).toBe('Unknown error');
  });

  it('should be the same function on the root entry', async () => {
    const root = await import('../src/index.js');
    expect(root.errorMessage).toBe(errorMessage);
  });
});

describe('a crash, which is anything that is not a CLIError', () => {
  const GENERIC = /^Error: Something went wrong\. Run it again with DEBUG=sigil:error set/;

  let exitCode: typeof process.exitCode;

  beforeEach(() => {
    exitCode = process.exitCode;
    vi.stubEnv('FORCE_COLOR', '0');
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.unstubAllEnvs();
  });

  it('should print the real name, message and stack from source, and exit 1', () => {
    const out = sink();
    errorHandler(new TypeError("Cannot read properties of undefined (reading 'x')"), {
      stderr: out.stream,
    });

    expect(out.text).toMatch(/^TypeError: Cannot read properties of undefined \(reading 'x'\)\n/);
    expect(out.text).toMatch(/\n {4}at /);
    expect(process.exitCode).toBe(1);
  });

  it('should print one generic line, and nothing the error said, when built', () => {
    const out = sink();
    errorHandler(new TypeError('secret path /home/author/app.ts'), {
      crashes: 'message',
      stderr: out.stream,
    });

    expect(out.text).toMatch(GENERIC);
    expect(out.text.trimEnd().split('\n')).toHaveLength(1);
    expect(out.text).not.toContain('secret');
    expect(out.text).not.toContain('TypeError');
    expect(process.exitCode).toBe(1);
  });

  it('should keep the exit code a crash asks for, and the generic line', () => {
    const out = sink();
    errorHandler(Object.assign(new Error('boom'), { exitCode: 4 }), {
      crashes: 'message',
      stderr: out.stream,
    });

    expect(out.text).toMatch(GENERIC);
    expect(process.exitCode).toBe(4);
  });

  it('should print a CLIError by its message alone in both forms', () => {
    for (const crashes of ['message', 'stack'] as const) {
      const out = sink();
      errorHandler(new CLIError('No branch called "main"'), { crashes, stderr: out.stream });

      expect(out.text).toBe('Error: No branch called "main"\n');
    }
  });

  it('should read the form off the parse state when the context names none', () => {
    const out = sink();
    const state = { settings: { crashes: 'message' } } as unknown as ParseState;
    errorHandler(new Error('boom'), { state, stderr: out.stream });

    expect(out.text).toMatch(GENERIC);
  });

  it('should let the context beat the state', () => {
    const out = sink();
    const state = { settings: { crashes: 'message' } } as unknown as ParseState;
    errorHandler(new Error('boom'), { crashes: 'stack', state, stderr: out.stream });

    expect(out.text).toMatch(/^Error: boom\n {4}at /);
  });

  it('should print the cause chain beneath a heading, and stop at a cycle', () => {
    const a = new Error('outer', { cause: new Error('inner') });
    const looped = new Error('loops');
    (looped as { cause?: unknown }).cause = looped;
    const out = sink();

    errorHandler(a, { stderr: out.stream });
    errorHandler(looped, { stderr: out.stream });

    expect(out.text).toMatch(/^Error: outer\n[\s\S]*\nCaused by:\nError: inner\n/);
    expect(out.text.match(/Caused by:/g)).toHaveLength(1);
  });

  it('should leave a thrown string as the plain line, there being no stack to show', () => {
    const out = sink();
    errorHandler('just a string', { stderr: out.stream });

    expect(out.text).toBe('Error: just a string\n');
  });

  it('should dim the frames inside Node and node_modules, and not the app’s own', () => {
    vi.stubEnv('FORCE_COLOR', '1');
    const err = new Error('boom');
    err.stack = [
      'Error: boom',
      '    at run (/app/src/commands/deploy.ts:3:9)',
      '    at load (/app/node_modules/dep/index.js:1:1)',
      '    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)',
    ].join('\n');
    const out = sink();

    errorHandler(err, { stderr: out.stream });

    const lines = out.text.split('\n');
    expect(lines[0]).toBe('\u001B[1;31mError: boom\u001B[22;39m');
    expect(lines[1]).toBe('    at run (/app/src/commands/deploy.ts:3:9)');
    expect(lines[2]).toBe('\u001B[2m    at load (/app/node_modules/dep/index.js:1:1)\u001B[22m');
    expect(lines[3]).toContain('\u001B[2m');
  });

  it('should read a CLIError from another copy of the package as one, which instanceof cannot', async () => {
    vi.resetModules();
    const other = await import('../src/util/cli-error.js');
    const foreign = new other.CLIError('from a plugin', { exitCode: 5 });
    const out = sink();

    // two copies are two classes, which is the case the brand exists for
    expect(foreign).not.toBeInstanceOf(CLIError);
    errorHandler(foreign, { crashes: 'message', stderr: out.stream });

    expect(out.text).toBe('Error: from a plugin\n');
    expect(process.exitCode).toBe(5);
  });

  it('should not let a path in a frame put a sequence on the terminal', () => {
    const err = new Error('boom');
    err.stack = 'Error: boom\n    at run (/app\u001B]0;owned\u0007/deploy.ts:3:9)';
    const out = sink();

    errorHandler(err, { stderr: out.stream });

    expect(out.text).toBe('Error: boom\n    at run (/app\\x1B]0;owned\\x07/deploy.ts:3:9)\n');
  });

  it('should not throw from a stack or a cause that is a getter of somebody’s own', () => {
    const hostile = new Error('real message');
    Object.defineProperty(hostile, 'stack', {
      get() {
        throw new Error('stack getter');
      },
    });
    const causeful = new Error('with a cause');
    Object.defineProperty(causeful, 'cause', {
      get() {
        throw new Error('cause getter');
      },
    });

    for (const err of [hostile, causeful]) {
      const out = sink();
      expect(() => errorHandler(err, { stderr: out.stream })).not.toThrow();
      expect(out.text).toMatch(/^Error: (real message|with a cause)\n/);
      expect(process.exitCode).toBe(1);
    }
  });

  it('should escape the path a stack opens with, which is not a frame', () => {
    // what a CommonJS `SyntaxError` does: the file and its line come first
    const err = new SyntaxError('Unexpected token');
    err.stack =
      '/app\u001B]0;owned\u0007/bad.cjs:1\nSyntaxError: Unexpected token\n    at wrap (node:internal)';
    const out = sink();

    errorHandler(err, { stderr: out.stream });

    expect(out.text.split('\n').slice(0, 2)).toEqual([
      '/app\\x1B]0;owned\\x07/bad.cjs:1',
      'SyntaxError: Unexpected token',
    ]);
  });

  it('should write no color to a stream that is not a terminal', () => {
    // nothing forces it, and a sink has no `isTTY`
    vi.stubEnv('FORCE_COLOR', undefined);
    vi.stubEnv('NO_COLOR', undefined);
    const out = sink();
    errorHandler(new Error('boom'), { stderr: out.stream });

    expect(out.text).not.toContain('\u001B');
  });

  it('should be one line without a name in the serialized form when built', () => {
    const state = {
      format: 'json',
      schema: {},
      settings: {},
    } as unknown as ParseState;

    expect(JSON.parse(renderError(new TypeError('secret'), { crashes: 'message', state }))).toEqual(
      {
        error: { message: expect.stringMatching(/^Something went wrong\./) },
      }
    );
    expect(JSON.parse(renderError(new TypeError('real'), { crashes: 'stack', state }))).toEqual({
      error: { message: 'real', name: 'TypeError' },
    });
  });

  it('should put a CLIError’s code in the serialized form, whatever class it is', () => {
    class Refused extends CLIError {}
    const state = { format: 'json', schema: {}, settings: {} } as unknown as ParseState;

    expect(
      JSON.parse(
        renderError(new Refused('no such project', { code: 'no-such-project' }), {
          crashes: 'message',
          state,
        })
      )
    ).toEqual({ error: { code: 'no-such-project', message: 'no such project', name: 'CLIError' } });
  });
});

/**
 * A Node system error is a report and not a crash (SIG-819): `ENOENT` out of a
 * `readFile()` on a path the user typed is the file system answering what they
 * asked, and a built app used to print only the generic line over it.
 */
describe('a system error, which is a report by default', () => {
  const GENERIC = /Something went wrong/;

  let exitCode: typeof process.exitCode;

  beforeEach(() => {
    exitCode = process.exitCode;
    vi.stubEnv('FORCE_COLOR', '0');
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.unstubAllEnvs();
  });

  /** What Node throws where a read of `path` finds nothing. */
  function missing(path: string): NodeJS.ErrnoException {
    return Object.assign(new Error(`ENOENT: no such file or directory, open '${path}'`), {
      code: 'ENOENT',
      errno: -2,
      path,
      syscall: 'open',
    });
  }

  it.each(['message', 'stack'] as const)(
    'should print the message alone, with no stack, when crashes is %s',
    (crashes) => {
      const out = sink();
      errorHandler(missing('x.json'), { crashes, stderr: out.stream });

      expect(out.text).toBe("Error: ENOENT: no such file or directory, open 'x.json'\n");
      expect(process.exitCode).toBe(1);
    }
  );

  it('should keep the exit code the error names', () => {
    const out = sink();
    errorHandler(Object.assign(missing('x.json'), { exitCode: 4 }), {
      crashes: 'message',
      stderr: out.stream,
    });

    expect(process.exitCode).toBe(4);
  });

  it('should escape the path the message quotes, which is the user’s', () => {
    for (const crashes of ['message', 'stack'] as const) {
      const out = sink();
      errorHandler(missing('/a\u001B]0;owned\u0007\nforged'), { crashes, stderr: out.stream });

      expect(out.text).toBe(
        "Error: ENOENT: no such file or directory, open '/a\\x1B]0;owned\\x07\\x0Aforged'\n"
      );
      expect(out.text).not.toContain('\u001B');
    }
  });

  it('should leave a code with no syscall a crash, since npm and rolldown set one too', () => {
    const out = sink();
    errorHandler(Object.assign(new Error('x'), { code: 'PARSE_ERROR' }), {
      crashes: 'message',
      stderr: out.stream,
    });

    expect(out.text).toMatch(GENERIC);
  });

  it('should leave a syscall that is not a string, and a code that is not, a crash', () => {
    for (const fields of [
      { code: 'ENOENT', syscall: 2 },
      { code: 2, syscall: 'open' },
      { syscall: 'open' },
    ]) {
      const out = sink();
      errorHandler(Object.assign(new Error('x'), fields), {
        crashes: 'message',
        stderr: out.stream,
      });

      expect(out.text).toMatch(GENERIC);
    }
  });

  it('should leave an Error that wraps a system error a crash, and a thrown look-alike', () => {
    const wrapped = new Error('Could not load the config', { cause: missing('x.json') });
    const out = sink();
    errorHandler(wrapped, { crashes: 'message', stderr: out.stream });
    errorHandler(
      { code: 'ENOENT', syscall: 'open', message: 'not an Error' },
      {
        crashes: 'message',
        stderr: out.stream,
      }
    );

    expect(out.text.split('\n').filter(Boolean)).toEqual([
      expect.stringMatching(GENERIC),
      expect.stringMatching(GENERIC),
    ]);
  });

  it('should not throw from a code that is a getter of somebody’s own', () => {
    const hostile = new Error('x');
    Object.defineProperty(hostile, 'code', {
      get() {
        throw new Error('no');
      },
    });
    const out = sink();

    expect(() => errorHandler(hostile, { crashes: 'message', stderr: out.stream })).not.toThrow();
    expect(out.text).toMatch(GENERIC);
  });

  it('should put the system code and an escaped message in the serialized form', () => {
    const state = { format: 'json', schema: {}, settings: {} } as unknown as ParseState;

    expect(JSON.parse(renderError(missing("a\u001B'"), { crashes: 'message', state }))).toEqual({
      error: {
        code: 'ENOENT',
        message: "ENOENT: no such file or directory, open 'a\\x1B''",
        name: 'Error',
      },
    });
  });
});
