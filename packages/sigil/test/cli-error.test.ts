import { CLIError, errorHandler, main, renderError, UsageError } from '../src/index.js';
import { runCommand } from '../src/testing/index.js';
import type { Schema } from '../src/types.js';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const GENERIC = /^Error: Something went wrong\. Run it again with DEBUG=sigil:error set/;

beforeEach(() => {
  vi.stubEnv('FORCE_COLOR', '0');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A schema whose one command throws what it is given. */
function throwing(what: () => unknown, settings?: Schema['settings']): Schema {
  return {
    commands: {
      go: {
        run() {
          throw what();
        },
      },
    },
    name: 'mycli',
    ...(settings && { settings }),
  };
}

describe('CLIError, which is a failure reported on purpose', () => {
  it('should be an Error that exits 1 and has no code unless it is given one', () => {
    const err = new CLIError('No such project');

    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('CLIError');
    expect(err.message).toBe('No such project');
    expect(err.exitCode).toBe(1);
    expect(err.code).toBeUndefined();
  });

  it('should carry a code of its own choosing, an exit code and a cause', () => {
    const cause = new Error('underneath');
    const err = new CLIError('No such project', { cause, code: 'no-such-project', exitCode: 4 });

    expect(err.code).toBe('no-such-project');
    expect(err.exitCode).toBe(4);
    expect(err.cause).toBe(cause);
  });

  it('should be what UsageError is a subclass of, with its closed code and exit 2', () => {
    const err = new UsageError('Unknown option "--nope"', 'unknown-option');

    expect(err).toBeInstanceOf(CLIError);
    expect(err).toBeInstanceOf(UsageError);
    expect(err.code).toBe('unknown-option');
    expect(err.exitCode).toBe(2);
    expect(err.name).toBe('UsageError');
  });

  it('should not be a UsageError for being a CLIError', () => {
    expect(new CLIError('x')).not.toBeInstanceOf(UsageError);
  });

  it('should leave nothing enumerable on the instance but what it was given', () => {
    expect(Object.keys(new CLIError('x'))).toEqual(['code', 'exitCode', 'name']);
    expect(JSON.stringify(Object.getOwnPropertySymbols(new CLIError('x')))).toBe('[]');
  });

  it('should be subclassable by an app, with its own name and code', () => {
    class NoSuchProject extends CLIError {
      constructor(name: string) {
        super(`No project called "${name}"`, { code: 'no-such-project' });
        this.name = 'NoSuchProject';
      }
    }

    const err = new NoSuchProject('demo');

    expect(err).toBeInstanceOf(CLIError);
    expect(err.code).toBe('no-such-project');
    expect(err.exitCode).toBe(1);
  });
});

describe('what main() prints for the three kinds', () => {
  it('should print a CLIError by its message alone, and exit 1', async () => {
    const ran = await runCommand({
      argv: ['go'],
      schema: throwing(() => new CLIError('No project called "demo"')),
    });

    expect(ran.err).toBe('Error: No project called "demo"\n');
    expect(ran.code).toBe(1);
  });

  it('should exit with the code a CLIError was given', async () => {
    const ran = await runCommand({
      argv: ['go'],
      schema: throwing(() => new CLIError('expired', { exitCode: 3 })),
    });

    expect(ran.err).toBe('Error: expired\n');
    expect(ran.code).toBe(3);
  });

  it('should print a plain Error as a crash, with its stack, from source', async () => {
    const ran = await runCommand({ argv: ['go'], schema: throwing(() => new Error('boom')) });

    expect(ran.err).toMatch(/^Error: boom\n {4}at /);
    expect(ran.code).toBe(1);
  });

  it('should print a crash as one generic line when the schema says it is built', async () => {
    const ran = await runCommand({
      argv: ['go'],
      schema: throwing(() => new TypeError('secret'), { crashes: 'message' }),
    });

    expect(ran.err).toMatch(GENERIC);
    expect(ran.err).not.toContain('secret');
    expect(ran.err.trimEnd().split('\n')).toHaveLength(1);
    expect(ran.code).toBe(1);
  });

  it("should let the call's settings beat the schema's", async () => {
    const ran = await runCommand({
      argv: ['go'],
      schema: throwing(() => new Error('boom'), { crashes: 'message' }),
      settings: { crashes: 'stack' },
    });

    expect(ran.err).toMatch(/^Error: boom\n {4}at /);
  });

  it('should not turn a CLIError into a crash in either form', async () => {
    for (const crashes of ['message', 'stack'] as const) {
      const ran = await runCommand({
        argv: ['go'],
        schema: throwing(() => new CLIError('on purpose'), { crashes }),
      });

      expect(ran.err).toBe('Error: on purpose\n');
    }
  });

  it('should print a usage error by its message and exit 2 in the built form too', async () => {
    const ran = await runCommand({
      argv: ['go', '--nope'],
      schema: {
        ...throwing(() => 1, { crashes: 'message' }),
        settings: { allowUnknownOptions: false, crashes: 'message' },
      },
    });

    expect(ran.err).toBe('Error: Unknown option "--nope"\n');
    expect(ran.code).toBe(2);
  });

  it('should print an invalid declaration as a crash, since the schema is the bug', async () => {
    const ran = await runCommand({
      argv: ['noop'],
      schema: { commands: { noop: { run: null } } } as never,
      settings: { crashes: 'message' },
    });

    expect(ran.err).toMatch(GENERIC);
  });

  it('should hand a custom handler the answer on its context', async () => {
    let seen: unknown;
    await main({
      argv: ['go'],
      schema: throwing(() => new Error('boom'), {
        crashes: 'message',
        errorHandler: (_err, ctx) => void (seen = ctx.crashes),
      }),
    });

    expect(seen).toBe('message');
  });

  it('should refuse a crashes that is neither, rather than print stacks on a typo', async () => {
    const ran = await runCommand({
      argv: ['go'],
      schema: throwing(() => new Error('boom')),
      settings: { crashes: 'messages' as never },
    });

    expect(ran.err).toMatch(
      /^TypeError: \[SIGIL_SETTINGS_INVALID\] Expected settings.crashes to be "message" or "stack"\nSee \S+\n/
    );
  });
});

describe('a nested main() that names no crashes', () => {
  it('should inherit what the run around it was told, which is how a built shell stays built', async () => {
    const seen: unknown[] = [];
    const inner: Schema = {
      ...throwing(() => new Error('inner boom')),
      settings: { errorHandler: (_err, ctx) => void seen.push(ctx.crashes) },
    };
    const outer: Schema = {
      name: 'outer',
      async run() {
        await main({ argv: ['go'], schema: inner });
      },
      settings: { crashes: 'message' },
    };

    await runCommand({ argv: [], schema: outer });

    // the default handler would have printed the stack of a schema that says nothing
    expect(seen).toEqual(['message']);
  });
});

describe('a renderer that was handed no settings', () => {
  it('should print a crash the way the running main() would, which is how runApp() reports one', async () => {
    let inside = '';
    const schema: Schema = {
      name: 'mycli',
      run() {
        // what `runApp()` does for a frame that threw: it has no state to read
        inside = renderError(new TypeError('secret'));
      },
      settings: { crashes: 'message' },
    };

    await runCommand({ argv: [], schema });

    expect(inside).toMatch(GENERIC);
    // and outside any run it is the stack, which is what an unbuilt program is owed
    expect(renderError(new TypeError('secret'))).toMatch(/^TypeError: secret\n {4}at /);
  });
});

describe('errorHandler() called on its own', () => {
  it('should default to the stack, which is what an unbuilt program is owed', () => {
    const chunks: string[] = [];
    const stderr = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(String(chunk));
        cb();
      },
    }) as unknown as NodeJS.WritableStream;
    const before = process.exitCode;

    errorHandler(new RangeError('bad'), { stderr });
    process.exitCode = before;

    expect(chunks.join('')).toMatch(/^RangeError: bad\n {4}at /);
  });
});
