import { main } from '../src/index.js';
import { writeOut } from '../src/output.js';
import type { ParseState, Schema } from '../src/types.js';
import { skipReason } from '../src/updates/auto.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A sink that keeps what it was given. */
function sink(): { text(): string; write(text: string): boolean } {
  const chunks: string[] = [];
  return {
    text: () => chunks.join(''),
    write(text: string): boolean {
      chunks.push(text);
      return true;
    },
  };
}

/** What reached the real streams, which a sink must keep them from. */
let stdout: string[] = [];
let stderr: string[] = [];

beforeEach(() => {
  stdout = [];
  stderr = [];
  vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
    stdout.push(String(chunk));
    return true;
  }) as never);
  vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
    stderr.push(String(chunk));
    return true;
  }) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

function app(extra: Partial<Schema> = {}): Schema {
  return {
    commands: {
      boom: {
        run(): void {
          throw new Error('it broke');
        },
      },
      list: { format: true, run: () => [{ name: 'a' }, { name: 'b' }] },
      print: {
        run(): void {
          writeOut('printed\n');
        },
      },
      talk: {
        run(): void {
          console.log('said');
        },
      },
    },
    completion: false,
    name: 'app',
    schema: false,
    version: '1.2.3',
    ...extra,
  };
}

describe('main({ stdout, stderr })', () => {
  it('should write help to the stdout it was given, and nothing to the process', async () => {
    const out = sink();
    await main({ argv: ['--help'], schema: app(), stdout: out });
    expect(out.text()).toContain('Usage: app');
    expect(stdout).toEqual([]);
  });

  it('should write --version there', async () => {
    const out = sink();
    await main({ argv: ['--version'], schema: app(), stdout: out });
    expect(out.text()).toBe('1.2.3\n');
    expect(stdout).toEqual([]);
  });

  it('should write a formatted result there', async () => {
    const out = sink();
    await main({ argv: ['list', '--json'], schema: app(), stdout: out });
    expect(JSON.parse(out.text())).toEqual([{ name: 'a' }, { name: 'b' }]);
    expect(stdout).toEqual([]);
  });

  it('should write what a command prints through writeOut() there', async () => {
    const out = sink();
    await main({ argv: ['print'], schema: app(), stdout: out });
    expect(out.text()).toBe('printed\n');
    expect(stdout).toEqual([]);
  });

  it('should render an error to the stderr it was given, and still set the exit code', async () => {
    const err = sink();
    await main({ argv: ['boom'], schema: app(), stderr: err });
    expect(err.text()).toContain('it broke');
    expect(stderr).toEqual([]);
    expect(process.exitCode).toBe(1);
  });

  it("should not catch a command's own console.log, which is the command's", async () => {
    const out = sink();
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await main({ argv: ['talk'], schema: app(), stdout: out });
    expect(log).toHaveBeenCalledWith('said');
    expect(out.text()).toBe('');
  });

  it('should leave the process streams as they were with no sink', async () => {
    await main({ argv: ['--version'], schema: app() });
    expect(stdout.join('')).toBe('1.2.3\n');
  });

  it('should let a nested main() write where the call around it was writing, stream by stream', async () => {
    const out = sink();
    const err = sink();
    const inner = sink();
    const schema = app({
      commands: {
        compose: {
          async run(): Promise<void> {
            await main({ argv: ['--version'], schema: app() });
            await main({ argv: ['boom'], schema: app() });
            await main({ argv: ['print'], schema: app(), stdout: inner });
          },
        },
      },
    });
    await main({ argv: ['compose'], schema, stderr: err, stdout: out });
    expect(out.text()).toBe('1.2.3\n');
    expect(err.text()).toContain('it broke');
    // and its own, where it names one
    expect(inner.text()).toBe('printed\n');
    expect(stdout).toEqual([]);
    expect(stderr).toEqual([]);
  });

  it('should keep two calls in flight apart', async () => {
    const first = sink();
    const second = sink();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow = app({
      commands: {
        slow: {
          async run(): Promise<void> {
            await gate;
            writeOut('slow\n');
          },
        },
      },
    });
    const one = main({ argv: ['slow'], schema: slow, stdout: first });
    await main({ argv: ['print'], schema: app(), stdout: second });
    release();
    await one;
    expect(first.text()).toBe('slow\n');
    expect(second.text()).toBe('printed\n');
  });

  it('should refuse a sink with no write(), through the error path', async () => {
    await main({ argv: ['print'], schema: app(), stdout: {} as never });
    expect(stderr.join('')).toContain(
      'Expected stdout to be a stream or an object with a write() method'
    );
    expect(process.exitCode).toBe(1);
    expect(stdout).toEqual([]);
  });

  it('should render that refusal to a stderr sink it was also given', async () => {
    const err = sink();
    await main({ argv: ['print'], schema: app(), stderr: err, stdout: 'no' as never });
    expect(err.text()).toContain('Expected stdout to be a stream');
    expect(stderr).toEqual([]);
  });

  it('should render a refusal of any other option to the stderr it was given', async () => {
    // the sinks are read first, so a host's screen is not written over by a mistake
    // in the options beside them
    for (const opts of [{ settings: null as never }, { importModule: 'no' as never }]) {
      const err = sink();
      await main({ argv: ['print'], schema: app(), stderr: err, ...opts });
      expect(err.text()).toMatch(/Expected (settings|importModule)/);
    }
    expect(stderr).toEqual([]);
  });

  it('should not start an update check whose notice would land in a sink', async () => {
    let reason: string | undefined;
    const schema = app({
      commands: {
        ask: {
          run(state: ParseState): void {
            void state;
            reason = skipReason({ env: {} });
          },
        },
      },
    });
    await main({ argv: ['ask'], schema, stderr: sink(), stdout: sink() });
    expect(reason).toBe('stderr is not a terminal');
  });
});
