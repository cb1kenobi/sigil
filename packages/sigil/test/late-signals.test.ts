import { removeSignalListener } from '../src/terminal/index.js';
import { writeExecutable } from './executable.js';
import { tempDir } from './temp.js';
import { twoTurns } from './turns.js';
import { until } from './until.js';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * A signal that arrives once the program a host is running has ended, but before the
 * host has heard that it did (SIG-1449).
 *
 * The host blocks itself, its program ends, and only then is the host signalled: the
 * loop hears of the program first, the listeners come off, and the signal is delivered
 * to nobody. `terminal/signals.test.ts` has the same for a terminal (SIG-1447). The
 * fixtures run the built package, and there are no signals to send on Windows.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const windows = process.platform === 'win32';

let dir: string;

beforeAll(() => {
  if (windows) {
    return;
  }
  if (!existsSync(join(root, 'dist', 'vt.mjs'))) {
    const built = spawnSync('pnpm', ['build'], { cwd: root, encoding: 'utf-8' });
    if (built.error || built.status !== 0) {
      throw new Error(
        `build failed:\n${built.error?.message ?? `${built.stdout}\n${built.stderr}`}`
      );
    }
  }
  dir = tempDir('sigil-late-signals-');
}, 120000);

const entry = (name: string): string =>
  JSON.stringify(pathToFileURL(join(root, 'dist', `${name}.mjs`)));

/** A shell word for a path under the temp directory. */
const quoted = (path: string): string => `'${path.replaceAll("'", `'\\''`)}'`;

interface Ended {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
}

/**
 * Runs a host and signals it between its program ending and it hearing that it did.
 *
 * In the body, `PROGRAM` is a shell script that runs until it is told to end. `whenRunning()`
 * waits for it to be running, tells it to end and blocks until the signal has been sent.
 *
 * @param name - What the fixture's files are called.
 * @param body - What the host does.
 * @param signal - What it is sent, or nothing for a host that is not signalled.
 * @returns How it ended.
 */
function host(name: string, body: string, signal?: NodeJS.Signals): Promise<Ended> {
  const at = (suffix: string): string => join(dir, `${name}.${suffix}`);
  const program = `echo $$ > ${quoted(at('pid'))}; while [ -d ${quoted(dir)} ] && [ ! -e ${quoted(at('go'))} ]; do sleep 0.01; done`;
  writeFileSync(
    at('mjs'),
    `
    import { existsSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    import { PassThrough } from 'node:stream';
    import { createTerminal } from ${entry('terminal')};
    import { editor as editorPrompt } from ${entry('components')};
    import { createEmulator, spawnInEmulator } from ${entry('vt')};
    import { main } from ${entry('index')};

    const PROGRAM = ${JSON.stringify(program)};
    const PID = ${JSON.stringify(at('pid'))};
    const GO = ${JSON.stringify(at('go'))};
    const stdin = new PassThrough();
    stdin.isTTY = true;
    stdin.setRawMode = () => {};
    const terminal = createTerminal({ isTTY: true, stdin });
    const whenRunning = () => {
      if (!existsSync(${JSON.stringify(at('pid'))}) || !readFileSync(${JSON.stringify(at('pid'))}, 'utf8').endsWith('\\n')) {
        return setImmediate(whenRunning);
      }
      writeFileSync(${JSON.stringify(at('go'))}, '');
      block();
    };
    const block = () => {
      writeSync(2, 'blocked\\n');
      const end = Date.now() + 20000;
      while (!existsSync(${JSON.stringify(at('sent'))})) {
        if (Date.now() > end) throw new Error('never signalled');
      }
    };
    // runs "before" ahead of the next call of one of a builtin's functions, and "after" once the
    // stretch that made the call is over, with no turn of the loop between
    const around = (builtin, name, before, after) => {
      const exports = process.getBuiltinModule(builtin);
      const real = exports[name];
      exports[name] = (...args) => {
        exports[name] = real;
        syncBuiltinESMExports();
        before?.();
        const result = real(...args);
        if (after) process.nextTick(after);
        return result;
      };
      syncBuiltinESMExports();
    };
    // a terminal that lets go leaves a listener of its own on each signal for two turns
    const letGo = () => {
      terminal.hideCursor();
      terminal.showCursor();
    };
    const endProgram = () => {
      while (!existsSync(PID) || !readFileSync(PID, 'utf8').endsWith('\\n')) {}
      writeFileSync(GO, '');
      block();
    };
    // turns of the loop and not a time, which a loaded machine could let run out before
    // the loop had read the signal
    const carryOn = (turns = 5) => {
      if (turns > 0) return setImmediate(carryOn, turns - 1);
      writeSync(2, 'carried on');
      process.exit(0);
    };
    ${body}
    `
  );

  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [at('mjs')], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    let sent = false;
    child.stderr.on('data', (d) => {
      stderr += d;
      if (signal && !sent && stderr.includes('blocked\n')) {
        sent = true;
        const pid = readFileSync(at('pid'), 'utf8').trim();
        // ended: a zombie where the host is too busy to have reaped it, and gone where it has
        until(() => {
          const ps = spawnSync('ps', ['-o', 'stat=', '-p', pid], { encoding: 'utf-8' });
          expect(ps.stdout.trim()).to.match(/^(Z|$)/);
        }).then(() => {
          child.kill(signal);
          writeFileSync(at('sent'), '');
        }, reject);
      }
    });
    child.on('error', reject);
    child.on('close', (code, died) => resolvePromise({ code, signal: died, stderr }));
  });
}

/** Writes an executable extension that runs `script`, and answers with a `main()` that mounts it. */
function extension(name: string, script: string): string {
  const file = join(dir, `${name}.sh`);
  writeExecutable(file, `#!/bin/sh\n${script}\n`);
  return `main({ argv: ['tool'], schema: { extensions: { tool: ${JSON.stringify(file)} }, name: 'host' } })`;
}

/** Each place that stops listening when its program ends, blocked while it is running one. */
const PLACES: Record<string, (name: string) => string> = {
  editorPrompt: () => `
    setImmediate(() => stdin.write('\\r'));
    setImmediate(whenRunning);
    await editorPrompt({ editor: PROGRAM + '; :', message: 'q', terminal });
    carryOn();`,
  spawnInEmulator: () => `
    const child = spawnInEmulator(createEmulator({ cols: 20, rows: 5 }), '/bin/sh', ['-c', PROGRAM]);
    // blocked in the close event the emulator stops listening on, and ahead of it: a signal
    // caught before that event is delivered first
    child.process.prependOnceListener('close', block);
    setImmediate(function end() {
      if (!existsSync(PID)) return setImmediate(end);
      writeFileSync(GO, '');
    });
    await child.exited;
    carryOn();`,
  'an extension': (name) => {
    const at = (suffix: string): string => quoted(join(dir, `${name}.${suffix}`));
    const run = extension(
      name,
      `echo $$ > ${at('pid')}; while [ ! -e ${at('go')} ]; do sleep 0.01; done`
    );
    return `
    const run = ${run};
    setImmediate(whenRunning);
    await run;
    carryOn();`;
  },
};

/** A test's own name for its files. */
const named = (place: string, what: string): string => `${place.replaceAll(' ', '-')}-${what}`;

describe.skipIf(windows)('a signal dropped by a program runner that stopped listening', () => {
  describe.each<NodeJS.Signals>(['SIGHUP', 'SIGTERM'])('%s', (signal) => {
    it.each(Object.keys(PLACES))(
      'should still end a host running %s',
      async (place) => {
        const name = named(place, signal);
        const ended = await host(name, PLACES[place]!(name), signal);

        expect(ended.stderr).to.not.contain('carried on');
        expect(ended.signal).to.equal(signal);
      },
      30000
    );
  });

  // no program is mistaken for the one whose Ctrl-C this is: an editor and an extension
  // ignore it while they run, and one that came that late is still theirs
  it.each(['editorPrompt', 'an extension'])(
    'should go on ignoring SIGINT for %s',
    async (place) => {
      const name = named(place, 'SIGINT');
      const ended = await host(name, PLACES[place]!(name), 'SIGINT');

      expect(ended.stderr).to.contain('carried on');
      expect(ended.code).to.equal(0);
    },
    30000
  );

  // the listener a terminal leaves behind raises a signal once nothing else listens, so one
  // still on when the program's runner started listening raised a Ctrl-C meant for the program
  it.each([
    // ahead of the directory the editor makes before it listens
    [
      'editorPrompt',
      `around('node:fs', 'mkdtempSync', letGo); around('node:child_process', 'spawn', undefined, endProgram);`,
      `setImmediate(() => stdin.write('\\r'));
    await editorPrompt({ editor: PROGRAM + '; :', message: 'q', terminal });`,
    ],
    // an extension listens once it has started its program
    ['an extension', `around('node:child_process', 'spawn', letGo, endProgram);`, ''],
  ])(
    'should go on ignoring SIGINT for %s when a terminal had only just let go',
    async (place, arrange, run) => {
      const name = named(place, 'let-go');
      const body = run
        ? `${run}\n    carryOn();`
        : PLACES[place]!(name).replace('setImmediate(whenRunning);', '');
      const ended = await host(name, `${arrange}\n${body}`, 'SIGINT');

      expect(ended.stderr).to.contain('carried on');
      expect(ended.code).to.equal(0);
    },
    30000
  );

  it('should still end a host running spawnInEmulator on SIGINT', async () => {
    const name = named('spawnInEmulator', 'SIGINT');
    const ended = await host(name, PLACES.spawnInEmulator!(name), 'SIGINT');

    expect(ended.signal).to.equal('SIGINT');
  }, 30000);

  it.each(Object.keys(PLACES))(
    'should leave a signal to a host that listens for it while running %s',
    async (place) => {
      const name = named(place, 'heard');
      const ended = await host(
        name,
        `process.on('SIGTERM', () => writeSync(2, 'host heard '));\n${PLACES[place]!(name)}`,
        'SIGTERM'
      );

      expect(ended.stderr).to.contain('host heard carried on');
      expect(ended.stderr.split('host heard')).to.have.length(2);
    },
    30000
  );

  // not late: the listener left behind goes on while this one is being handed the signal,
  // and must not be counted as somebody else's
  it('should end a host whose editor is still open when the signal comes', async () => {
    const at = (suffix: string): string => join(dir, `open.${suffix}`);
    const ended = await host(
      'open',
      `setImmediate(() => stdin.write('\\r'));
      setImmediate(function opened() {
        if (!existsSync(PID) || !readFileSync(PID, 'utf8').endsWith('\\n')) return setImmediate(opened);
        process.kill(process.pid, 'SIGTERM');
        setTimeout(() => { writeSync(2, 'carried on'); process.exit(0); }, 2000);
      });
      // without the host's stderr, which the editor would otherwise hold open after it
      await editorPrompt({ editor: 'exec 2>/dev/null; ' + PROGRAM + '; :', message: 'q', terminal });`
    );
    // the editor outlived its host, and is told to end
    writeFileSync(at('go'), '');

    expect(ended.stderr).to.not.contain('carried on');
    expect(ended.signal).to.equal('SIGTERM');
  }, 30000);

  // an emulator and a terminal alive at once: whichever lets go last is the one that
  // leaves a listener behind, and it is one
  it('should leave one listener a signal behind for a terminal and an emulator', async () => {
    const counts = `['SIGHUP', 'SIGINT', 'SIGTERM'].map((s) => process.listenerCount(s)).join()`;
    const ended = await host(
      'holders',
      `terminal.hideCursor();
      const child = spawnInEmulator(createEmulator({ cols: 20, rows: 5 }), '/bin/sh', ['-c', ':']);
      terminal.showCursor();
      await child.exited;
      writeSync(2, 'left ' + ${counts});`
    );

    expect(ended.stderr).to.equal('left 1,1,1');
    expect(ended.code).to.equal(0);
  }, 30000);

  // the runner re-raises what killed its child, and a listener of its own left over from
  // the run would take that one turn later, which `process.exit()` never gives it
  it.each<NodeJS.Signals>(['SIGHUP', 'SIGTERM'])(
    'should die at once of the %s that killed an extension',
    async (signal) => {
      const run = extension(`mirror-${signal}`, `kill -${signal.slice(3)} $$`);
      const ended = await host(
        `mirrored-${signal}`,
        `await ${run}; writeSync(2, 'carried on'); process.exit(0);`
      );

      expect(ended.stderr).to.not.contain('carried on');
      expect(ended.signal).to.equal(signal);
    },
    30000
  );
});

describe('letting go of a signal', () => {
  // a second replacement was added beside the first, which then stayed for good and did
  // nothing with the signal
  it('should leave one replacement for a listener let go of twice', async () => {
    const proc = new EventEmitter();
    const listener = (_signal: NodeJS.Signals): void => {};
    proc.on('SIGTERM', listener);

    removeSignalListener('SIGTERM', listener, proc);
    removeSignalListener('SIGTERM', listener, proc);

    expect(proc.listenerCount('SIGTERM')).to.equal(1);
    await twoTurns();
    expect(proc.listenerCount('SIGTERM')).to.equal(0);
  });

  it('should add nothing for a listener that is not on the signal', () => {
    const proc = new EventEmitter();
    const other = (): void => {};
    proc.on('SIGTERM', other);

    removeSignalListener('SIGTERM', () => {}, proc);

    expect(proc.listeners('SIGTERM')).to.deep.equal([other]);
  });
});
