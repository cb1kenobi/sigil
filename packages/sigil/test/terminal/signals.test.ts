import { tempDir } from '../temp.js';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * The restore path, proven against a real process rather than a fake one.
 *
 * `terminal.test.ts` covers the logic with a recording process object, which is
 * where the branches are. What it cannot show is the part that only exists
 * outside this process: that a signal handler does not swallow the signal, that
 * the cursor sequence actually reaches the stream before the process is gone,
 * and that a closed pipe does not take the CLI down with it. Those need a child.
 *
 * The child runs the built output, since Node resolves the `.js` specifiers this
 * source is written with only after the build rewrites them.
 *
 * None of it runs on Windows, which has no signals to restore on: `kill()` there
 * is a `TerminateProcess`, so no handler runs, nothing is written on the way out,
 * and the child reports no signal -- there is nothing left for these assertions
 * to be about. The pipe cases go with them rather than being kept separately
 * alive, since they shell out to `head -1`, which cmd.exe does not have.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = join(root, 'dist', 'terminal.mjs');
const windows = process.platform === 'win32';

let dir: string;

function fixture(name: string, body: string): string {
  const file = join(dir, name);
  writeFileSync(file, body.replace('<TERMINAL>', JSON.stringify(dist)));
  return file;
}

beforeAll(() => {
  if (windows) {
    return;
  }
  if (!existsSync(dist)) {
    const built = spawnSync('pnpm', ['build'], { cwd: root, encoding: 'utf-8' });
    // a build that never started has no output to report, so say what stopped
    // it instead of printing two `undefined`s
    if (built.error || built.status !== 0) {
      throw new Error(
        `build failed:\n${built.error?.message ?? `${built.stdout}\n${built.stderr}`}`
      );
    }
  }
  dir = tempDir('sigil-terminal-');
}, 120000);

/**
 * Runs a child and resolves with everything about how it ended.
 *
 * @param file - The script to run.
 * @param opts - How to run it.
 * @returns What the child wrote and how it died.
 */
function run(
  file: string,
  opts: { signal?: NodeJS.Signals; stdio?: 'pipe' } = {}
): Promise<{ code: number | null; signal: NodeJS.Signals | null; stderr: string; stdout: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'pipe'] });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d;
      // the child says when it is ready to be signalled, so the signal cannot
      // race the handler being installed
      if (opts.signal && stdout.includes('ready')) {
        child.kill(opts.signal);
      }
    });
    child.stderr.on('data', (d) => (stderr += d));

    child.on('error', reject);
    child.on('close', (code, signal) => resolvePromise({ code, signal, stderr, stdout }));
  });
}

/**
 * Runs a child that blocks itself until it has been sent the signal, so that the signal
 * is caught during synchronous work and delivered after it, whatever the machine's load.
 *
 * The body calls `block()` where the signal should arrive, and `carryOn()` where a
 * program that lost it would go on.
 *
 * @param name - The fixture's file name.
 * @param body - What the child does.
 * @param signal - What it is sent while blocked.
 * @returns How it ended, and what it said on stderr.
 */
function interrupt(
  name: string,
  body: string,
  signal: NodeJS.Signals
): Promise<{ code: number | null; signal: NodeJS.Signals | null; stderr: string }> {
  const marker = join(dir, `${name}.sent`);
  const file = fixture(
    `${name}.mjs`,
    `
    import { existsSync, writeSync } from 'node:fs';
    import { PassThrough } from 'node:stream';
    import { createTerminal } from <TERMINAL>;
    import * as components from ${JSON.stringify(pathToFileURL(join(root, 'dist', 'components.mjs')))};
    import { runApp, useApp } from ${JSON.stringify(pathToFileURL(join(root, 'dist', 'app.mjs')))};
    import { text } from ${JSON.stringify(pathToFileURL(join(root, 'dist', 'element.mjs')))};

    const stdin = new PassThrough();
    stdin.isTTY = true;
    stdin.setRawMode = () => {};
    const terminal = createTerminal({ isTTY: true, stdin });
    const block = () => {
      writeSync(2, 'blocked\\n');
      const end = Date.now() + 20000;
      while (!existsSync(${JSON.stringify(marker)})) {
        if (Date.now() > end) throw new Error('never signalled');
      }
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
    const child = spawn(process.execPath, [file], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    let sent = false;
    child.stderr.on('data', (d) => {
      stderr += d;
      if (!sent && stderr.includes('blocked')) {
        sent = true;
        child.kill(signal);
        writeFileSync(marker, '');
      }
    });
    child.on('error', reject);
    child.on('close', (code, died) => resolvePromise({ code, signal: died, stderr }));
  });
}

const spinner = `const s = components.createSpinner({ terminal }); s.start('x');`;

/** Everything that draws through a terminal and gives it back, blocked while it holds it. */
const USERS: [string, string][] = [
  ['spinner', `${spinner} block(); s.stop(); carryOn();`],
  [
    'progress',
    `const p = components.createProgress({ terminal, total: 2 }); p.tick(); block(); p.done(); carryOn();`,
  ],
  [
    'tasks',
    `await components.tasks([{ title: 'a', task: () => block() }], { terminal }); carryOn();`,
  ],
  [
    'multi-progress',
    `const m = components.createMultiProgress({ terminal }); m.add({ total: 2 }); block(); m.done(); carryOn();`,
  ],
  [
    'prompt',
    `setImmediate(() => stdin.write('a\\r'));
    await components.textPrompt({ message: 'q', terminal, validate: () => { block(); } });
    carryOn();`,
  ],
  [
    'runApp',
    `await runApp(() => {
      const app = useApp();
      setTimeout(() => { block(); app.exit(0); }, 10);
      return text('x');
    }, { terminal }).exited;
    carryOn();`,
  ],
  // released while the loop is reading, where one turn comes before the next read
  [
    'a file read callback',
    `const { readFile } = await import('node:fs');
    readFile(process.argv[1], () => { terminal.hideCursor(); block(); terminal.showCursor(); carryOn(); });`,
  ],
  ['createTerminal', `terminal.setRawMode(true); block(); terminal.setRawMode(false); carryOn();`],
];

const SHOW = '\u001b[?25h';
const HIDE = '\u001b[?25l';

describe.skipIf(windows)('restoring in a real process', () => {
  it('should show the cursor again on a normal exit', async () => {
    const file = fixture(
      'exit.mjs',
      `
      import { createTerminal } from <TERMINAL>;
      const term = createTerminal({ isTTY: true });
      term.hideCursor();
      process.exitCode = 0;
      `
    );

    const { code, stdout } = await run(file);

    expect(code).to.equal(0);
    expect(stdout).to.equal(HIDE + SHOW);
  });

  // a listener on a signal replaces the default action, so a CLI that hid its
  // cursor would stop dying on Ctrl-C. Restoring must not cost the signal
  it.each<NodeJS.Signals>(['SIGINT', 'SIGTERM'])(
    'should show the cursor again on %s and still die from it',
    async (signal) => {
      const file = fixture(
        `signal-${signal}.mjs`,
        `
        import { createTerminal } from <TERMINAL>;
        const term = createTerminal({ isTTY: true });
        term.hideCursor();
        console.log('ready');
        // nothing else is keeping this alive, so hold it open for the signal
        setInterval(() => {}, 1000);
        `
      );

      const { signal: died, stdout } = await run(file, { signal });

      expect(stdout).to.contain(HIDE);
      expect(stdout).to.contain(SHOW);
      expect(died, 'the signal was swallowed').to.equal(signal);
    },
    30000
  );

  // a frame is one write, so the only middle there is to die in is a write that broke off
  describe('a frame cut in half by a write that failed (SIG-1446)', () => {
    const cut = (after: string): string => `
      import { createLiveRegion, createTerminal } from <TERMINAL>;
      let broken = false;
      const stdout = {
        columns: 40, isTTY: true, rows: 10, on() {}, removeListener() {},
        write(chunk) {
          if (chunk.includes('second') && !broken) {
            broken = true;
            process.stdout.write(chunk.slice(0, chunk.indexOf('second') + 3));
            throw Object.assign(new Error('write EAGAIN'), { code: 'EAGAIN' });
          }
          return process.stdout.write(chunk);
        },
      };
      const region = createLiveRegion({ terminal: createTerminal({ stdout }) });
      region.render('first');
      ${after}
    `;
    const BEGIN = '\u001b[?2026h';
    const END = '\u001b[?2026l';

    it('should be ended when the process crashes of it', async () => {
      const { code, stderr, stdout } = await run(
        fixture('cut-crash.mjs', cut(`region.render('second');`))
      );

      expect(stderr).to.contain('EAGAIN');
      expect(code).to.equal(1);
      expect(stdout).to.contain(`${BEGIN}\r\u001b[0Jsec${END}`);
      expect(stdout.endsWith(SHOW)).to.equal(true);
    }, 30000);

    it.each<NodeJS.Signals>(['SIGINT', 'SIGTERM', 'SIGHUP'])(
      'should be ended when the process dies of %s',
      async (signal) => {
        const { signal: died, stdout } = await run(
          fixture(
            `cut-${signal}.mjs`,
            cut(`
              try { region.render('second'); } catch {}
              // not through the terminal, whose next frame would end this one
              process.stdout.write('ready');
              setInterval(() => {}, 1000);
            `)
          ),
          { signal }
        );

        expect(died).to.equal(signal);
        expect(stdout).to.contain(`${BEGIN}\r\u001b[0Jsecready${END}`);
        expect(stdout.endsWith(SHOW)).to.equal(true);
      },
      30000
    );
  });

  describe.each<NodeJS.Signals>(['SIGINT', 'SIGTERM', 'SIGHUP'])(
    'a %s caught during synchronous work and dropped by the teardown after it',
    (signal) => {
      it.each(USERS)(
        'should still end a program using %s',
        async (name, body) => {
          const ended = await interrupt(`${name}-${signal}`, body, signal);

          expect(ended.stderr).to.not.contain('carried on');
          expect(ended.signal).to.equal(signal);
        },
        30000
      );
    }
  );

  // nothing is left for the loop to do, so only the wait itself gives the signal a turn
  it('should die of a signal when the program ends right after the spinner stops', async () => {
    const ended = await interrupt('natural', `${spinner} block(); s.stop();`, 'SIGINT');

    expect(ended.signal).to.equal('SIGINT');
  }, 30000);

  it('should leave a signal to a host that listens for it', async () => {
    const ended = await interrupt(
      'host',
      `process.on('SIGINT', () => writeSync(2, 'host heard '));
      ${spinner} block(); s.stop(); carryOn();`,
      'SIGINT'
    );

    expect(ended.stderr).to.contain('host heard carried on');
    expect(ended.code).to.equal(0);
  }, 30000);

  // a referenced `setImmediate` set from `beforeExit` brings `beforeExit` round again
  it('should let a program end whose beforeExit listener draws', async () => {
    const file = fixture(
      'before-exit.mjs',
      `
      import { createTerminal } from <TERMINAL>;
      const terminal = createTerminal({ isTTY: true });
      let rounds = 0;
      process.on('beforeExit', () => {
        if (++rounds > 5) process.exit(9);
        terminal.hideCursor();
        terminal.showCursor();
      });
      `
    );

    const { code } = await run(file);

    expect(code).to.equal(0);
  }, 30000);

  it('should leave raw mode behind on a signal', async () => {
    const file = fixture(
      'raw.mjs',
      `
      import { createTerminal } from <TERMINAL>;
      // reported as it happens, not from an 'exit' handler: a process killed by
      // a signal never emits 'exit', which is the whole reason the signal
      // handlers exist alongside it
      const stdin = {
        isTTY: true,
        setRawMode: (on) => process.stderr.write(on ? 'entered-raw ' : 'left-raw'),
      };
      const term = createTerminal({ isTTY: true, stdin });
      term.setRawMode(true);
      console.log('ready');
      setInterval(() => {}, 1000);
      `
    );

    const { stderr } = await run(file, { signal: 'SIGINT' });

    expect(stderr).to.contain('entered-raw');
    expect(stderr).to.contain('left-raw');
  });

  // the path CI actually takes: no TTY, so nothing can be repainted, and an
  // animating spinner must not become a line per tick in the build log
  it('should degrade to plain lines when the output is a pipe', async () => {
    const file = fixture(
      'live.mjs',
      `
      import { createTerminal, createLiveRegion } from <TERMINAL>;
      const term = createTerminal();
      const region = createLiveRegion({ terminal: term });
      for (const spin of ['|', '/', '-', '\\\\']) {
        region.render(spin + ' Building', 'Building');
      }
      region.write('compiled foo.js');
      region.render('/ Linking', 'Linking');
      region.done('Built');
      `
    );

    const { stdout } = await run(file);

    expect(stdout).to.equal('Building\ncompiled foo.js\nLinking\nBuilt\n');
    // eslint-disable-next-line no-control-regex
    expect(stdout, 'wrote an escape sequence into a pipe').to.not.match(/\u001b/);
  });

  // the failure mode this is built to avoid: a prompt reached in a pipeline or a
  // CI job waits forever on a stdin that will never produce a keystroke, and a
  // hung build says nothing about which question went unanswered
  it('should refuse to prompt with no terminal rather than hang', async () => {
    const file = fixture(
      'prompt.mjs',
      `
      import { textPrompt } from ${JSON.stringify(join(root, 'dist', 'components.mjs'))};
      try {
        await textPrompt({ message: 'Your name' });
        process.stderr.write('RETURNED');
      } catch (err) {
        process.stderr.write(err.name + ': ' + err.message + ' aborted=' + err.aborted);
      }
      `
    );

    const { stderr } = await run(file);

    expect(stderr).to.contain('PromptError');
    expect(stderr).to.contain('Your name');
    // not an abort: nobody pressed anything, there was nobody there at all
    expect(stderr).to.contain('aborted=false');
    expect(stderr).to.not.contain('RETURNED');
  });

  // `mycli --help | head -1` kills a CLI that did nothing wrong, because an
  // `error` event with no listener is an uncaught exception
  it('should survive the reader closing the pipe', async () => {
    const file = fixture(
      'epipe.mjs',
      `
      import { createTerminal } from <TERMINAL>;
      const term = createTerminal();
      // far more than a pipe buffer, so the write outlives the reader
      for (let i = 0; i < 200000; i++) {
        term.write('line ' + i + '\\n');
      }
      // the EPIPE arrives as an 'error' event, so it lands after this turn of
      // the loop rather than out of the write itself -- which is exactly how a
      // spinner learns to stop between frames. Waited for by what it reports and not for a
      // length of time: a loaded machine can take longer than any one delay to deliver it
      for (let i = 0; i < 500 && !term.closed; i++) {
        await new Promise((r) => setTimeout(r, 10));
      }
      process.stderr.write(term.closed ? 'went-quiet' : 'stayed-open');
      process.stderr.write(term.write('more') ? ' still-writing' : ' refused');
      `
    );

    const child = spawn(`${JSON.stringify(process.execPath)} ${JSON.stringify(file)} | head -1`, {
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));

    const ended = await new Promise<{ code: number | null }>((res) =>
      child.on('close', (code) => res({ code }))
    );

    expect(stderr).to.not.contain('EPIPE');
    expect(stderr).to.not.contain('Error');
    expect(ended.code, 'the CLI died of a closed pipe').to.equal(0);

    // and once it knows, it stops trying
    expect(stderr).to.contain('went-quiet');
    expect(stderr).to.contain('refused');
  }, 30000);
});
