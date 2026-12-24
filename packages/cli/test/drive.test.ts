import { endClients, hello, McpClient } from './drive-client.ts';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * `sigil mcp`: an agent starts a full-screen app, presses keys and reads the
 * screen (SIG-1268).
 *
 * Every test is end to end: the server is a real child process speaking JSON-RPC
 * on its stdio, the program is a real one under a real pty, and what is asserted
 * is what an agent would read. `examples/hello` is the app a screen is read
 * from, so it has to be built, which `pnpm test` does first.
 */

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): string => join(here, 'fixtures', 'drive', name);

/** A test that starts a server, a program and a wait for each of them has a lot of node to start. */
const SLOW = 60_000;

/** The first screen of a program waits for node to start, which is slow on a loaded machine. */
const BOOT = 30_000;

afterEach(endClients);

/**
 * The session id out of an `app_start` answer.
 *
 * @param answer - What `app_start` answered.
 * @returns The id.
 */
function sessionOf(answer: { structuredContent?: Record<string, unknown> }): string {
  return String(answer.structuredContent?.session);
}

/** A running server with a program started in it. */
async function started(
  command: string,
  args: string[],
  extra: Record<string, unknown> = {}
): Promise<{ client: McpClient; id: string }> {
  const client = new McpClient();
  await client.initialize();
  const answer = await client.call('app_start', { args, command, ...extra });
  expect(answer.isError, answer.content[0]?.text).toBeUndefined();
  return { client, id: sessionOf(answer) };
}

describe('sigil mcp', () => {
  it('should list the tools, and say how to use them', { timeout: SLOW }, async () => {
    const client = new McpClient();
    const info = await client.initialize();
    expect(info.serverInfo).toMatchObject({ name: 'sigil' });
    expect(String(info.instructions)).toContain('app_start');
    // the picture is app_screen's, and an agent reads this before it reads any schema
    expect(String(info.instructions)).toContain('format "png"');

    const listed = await client.request('tools/list');
    const tools = (listed.result as { tools: { inputSchema: unknown; name: string }[] }).tools;
    expect(tools.map((tool) => tool.name)).toStrictEqual([
      'app_start',
      'app_keys',
      'app_type',
      'app_screen',
      'app_wait',
      'app_resize',
      'app_stop',
      'app_list',
      'api_lookup',
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema, tool.name).toMatchObject({ type: 'object' });
    }
    client.close();
    expect(await client.exited).toStrictEqual({ code: 0, signal: null });
  });

  describe('examples/hello', () => {
    it('should count what Enter presses, as the screen says it', { timeout: SLOW }, async () => {
      expect(existsSync(hello), `${hello} is not built; run pnpm build`).toBe(true);
      const { client, id } = await started(process.execPath, [hello], {
        cols: 60,
        // the colours are the thing read below, and whether a program draws any is
        // the environment's to say -- CI's says none
        env: { COLORTERM: 'truecolor', FORCE_COLOR: '3', TERM: 'xterm-256color' },
        rows: 16,
      });

      // the first frame, and then the app has had its moment to take the keyboard.
      // A frame is painted top to bottom and can reach a slow reader in pieces, so
      // what is waited for is the last thing in it, the bottom of the border
      // (SIG-1443)
      const first = await client.text('app_wait', {
        session: id,
        text: '╯',
        timeout_ms: BOOT,
      });
      expect(first).toContain('hello, full screen');
      expect(first).toContain('0 presses');
      expect(first).toContain('╭');
      expect(first).toMatch(/-- 60x16 \| .*running \| waited \d+ ms: the text appeared/);
      await client.text('app_wait', { session: id });

      // Enter counts the row that has the focus, Down moves it
      await client.text('app_keys', { session: id, keys: 'enter down enter' });
      const counted = await client.text('app_wait', { session: id, text: '2 presses' });
      expect(counted).toMatch(/│ +parser +1 +│/);
      expect(counted).toMatch(/│ +canvas +1 +│/);
      expect(counted).toMatch(/│ +layout +0 +│/);

      // the focus is the one thing the text cannot say, and the styles can: a
      // blue run along the row that has it
      const styled = await client.text('app_screen', { format: 'styled', session: id });
      expect(styled).toMatch(/^row 5 col \d+-\d+: .*bg=ansi:4/m);
      expect(styled).toMatch(/^row 1 col \d+-\d+: bold$/m);

      // q quits, and what the stop says is how it went
      await client.text('app_keys', { keys: 'q', session: id });
      const waited = await client.call('app_wait', { exit: true, session: id });
      expect(waited.structuredContent).toMatchObject({
        exit: { code: 0, signal: null },
        running: false,
        waited: { reason: 'exit' },
      });
      const stopped = await client.call('app_stop', { session: id });
      expect(stopped.content[0]?.text).toContain(`${id} exited with code 0`);
      expect(stopped.structuredContent).toMatchObject({ exit: { code: 0 }, session: id });

      client.close();
      expect(await client.exited).toStrictEqual({ code: 0, signal: null });
    });
  });

  describe('a program that reads a line at a time', () => {
    it(
      'should take typed text, a resize and a key, and report the exit',
      { timeout: SLOW },
      async () => {
        const { client, id } = await started(process.execPath, [fixture('echo.mjs')], {
          cols: 40,
          rows: 10,
        });
        const ready = await client.text('app_wait', {
          session: id,
          text: 'ready 40x10',
          timeout_ms: BOOT,
        });
        expect(ready).toContain('ready 40x10');

        // text is typed as a keyboard would, and a line break is Enter
        await client.text('app_type', { session: id, text: 'hello there\n' });
        expect(await client.text('app_wait', { session: id, text: 'got:hello there' })).toContain(
          'got:hello there'
        );

        // a key spelt as a binding is
        await client.text('app_keys', { keys: 'a b c enter', session: id });
        expect(await client.text('app_wait', { session: id, text: 'got:abc' })).toContain(
          'got:abc'
        );

        // a resize reaches the program, and the screen is its new size
        const resized = await client.text('app_resize', { cols: 50, rows: 12, session: id });
        expect(resized).toMatch(/-- 50x12 /);
        expect(await client.text('app_wait', { session: id, text: 'size 50x12' })).toContain(
          'size 50x12'
        );

        // a wait that cannot be satisfied says so and is not an error
        const timedOut = await client.call('app_wait', {
          session: id,
          text: 'never printed',
          timeout_ms: 200,
        });
        expect(timedOut.isError).toBeUndefined();
        expect(timedOut.structuredContent).toMatchObject({ waited: { reason: 'timeout' } });

        // Ctrl-C is a key like another, and ends this program with its own code
        await client.text('app_keys', { keys: 'ctrl+c', session: id });
        expect(await client.text('app_wait', { session: id, text: '^C seen' })).toContain(
          '^C seen'
        );
        const ended = await client.call('app_stop', { session: id });
        expect(ended.structuredContent).toMatchObject({ exit: { code: 7 } });

        client.close();
        await client.exited;
      }
    );

    it('should give the program its exit code where it chose one', { timeout: SLOW }, async () => {
      const { client, id } = await started(process.execPath, [fixture('echo.mjs')]);
      await client.text('app_wait', { session: id, text: 'ready', timeout_ms: BOOT });
      await client.text('app_type', { session: id, text: 'quit 3\n', settle_ms: 0 });
      const waited = await client.call('app_wait', { exit: true, session: id });
      expect(waited.structuredContent).toMatchObject({ exit: { code: 3 }, running: false });
      client.close();
      await client.exited;
    });

    it(
      'should hang a program up that is stopped, and say how it ended',
      { timeout: SLOW },
      async () => {
        const { client, id } = await started(process.execPath, [fixture('echo.mjs')]);
        await client.text('app_wait', { session: id, text: 'ready', timeout_ms: BOOT });
        const stopped = await client.call('app_stop', { session: id });
        // node's default for a hangup is to end, by that signal; Windows has no signals,
        // and closing the console ends the program with STATUS_CONTROL_C_EXIT
        expect(stopped.structuredContent).toMatchObject({
          exit:
            process.platform === 'win32'
              ? { code: 0xc000013a, signal: null }
              : { code: null, signal: 'SIGHUP' },
        });
        // and the session is gone
        const again = await client.call('app_screen', { session: id });
        expect(again.isError).toBe(true);
        expect(again.content[0]?.text).toContain(`no session "${id}"`);
        client.close();
        await client.exited;
      }
    );
  });

  describe('a wait', () => {
    it(
      'should not call a screen quiet that has not been drawn yet',
      { timeout: SLOW },
      async () => {
        const { client, id } = await started(process.execPath, [fixture('slow.mjs')]);
        const waited = await client.text('app_wait', { session: id, timeout_ms: BOOT });
        expect(waited).toContain('drawn at last');
        expect(waited).toContain('the screen went quiet');
        client.close();
        await client.exited;
      }
    );

    it(
      "should not take a terminal's own preamble for the program drawing",
      { timeout: SLOW },
      async () => {
        const { client, id } = await started(process.execPath, [fixture('preamble.mjs')]);
        const waited = await client.text('app_wait', { session: id, timeout_ms: BOOT });
        expect(waited).toContain('drawn at last');
        client.close();
        await client.exited;
      }
    );

    it('should find text on a screen that never goes quiet', { timeout: SLOW }, async () => {
      const { client, id } = await started(process.execPath, [fixture('anim.mjs')]);
      // the first output, so that what is timed below is the wait for text and not node's start
      await client.text('app_wait', { idle_ms: 1, session: id, timeout_ms: BOOT });
      const waited = await client.call('app_wait', {
        session: id,
        text: 'loaded ok',
        timeout_ms: 500,
      });
      expect(waited.isError).toBeUndefined();
      expect(waited.structuredContent).toMatchObject({ waited: { reason: 'text' } });
      client.close();
      await client.exited;
    });
  });

  describe('a wait before the program has drawn', () => {
    it('should not take a refused key or a resize for a start', { timeout: SLOW }, async () => {
      const { client, id } = await started(process.execPath, [fixture('slow.mjs')]);
      expect((await client.call('app_keys', { keys: 'bogus+', session: id })).isError).toBe(true);
      await client.text('app_resize', { cols: 60, rows: 20, session: id });
      const waited = await client.text('app_wait', { session: id, timeout_ms: BOOT });
      expect(waited).toContain('drawn at last');
      client.close();
      await client.exited;
    });
  });

  describe('a bad format', () => {
    it(
      'should be refused before the keys are sent, and name the formats the tool takes',
      { timeout: SLOW },
      async () => {
        const { client, id } = await started(process.execPath, [fixture('echo.mjs')]);
        await client.text('app_wait', { session: id, text: 'ready', timeout_ms: BOOT });
        await client.text('app_type', { session: id, text: 'abc' });
        const before = await client.text('app_screen', { session: id });

        // pressed, the `x` would join the line and the Enter would print `got:abcx`
        const keys = await client.call('app_keys', { format: 'png', keys: 'x enter', session: id });
        expect(keys.isError).toBe(true);
        expect(keys.content[0]?.text).toContain('Expected format to be "text" or "styled"');
        expect(keys.content[0]?.text).not.toContain('png"');

        expect(await client.text('app_screen', { session: id })).toBe(before);
        await client.text('app_type', { session: id, text: 'z\n' });
        expect(await client.text('app_wait', { session: id, text: 'got:' })).toContain('got:abcz');
        client.close();
        await client.exited;
      }
    );

    it(
      'should name the picture on app_screen, which is the one tool that takes it',
      { timeout: SLOW },
      async () => {
        const { client, id } = await started(process.execPath, [fixture('echo.mjs')]);
        await client.text('app_wait', { session: id, text: 'ready', timeout_ms: BOOT });
        const screen = await client.call('app_screen', { format: 'gif', session: id });
        expect(screen.isError).toBe(true);
        expect(screen.content[0]?.text).toContain(
          'Expected format to be "text", "styled" or "png"'
        );
        for (const name of ['app_wait', 'app_resize']) {
          const answer = await client.call(name, {
            cols: 40,
            format: 'gif',
            rows: 10,
            session: id,
          });
          expect(answer.isError, name).toBe(true);
          expect(answer.content[0]?.text, name).toContain(
            'Expected format to be "text" or "styled"'
          );
        }
        client.close();
        await client.exited;
      }
    );
  });

  describe('a call that is wrong', () => {
    it(
      'should answer with an error the agent can act on, and go on serving',
      { timeout: SLOW },
      async () => {
        const { client, id } = await started(process.execPath, [fixture('echo.mjs')]);
        await client.text('app_wait', { session: id, text: 'ready', timeout_ms: BOOT });

        const key = await client.call('app_keys', { keys: 'bogus+', session: id });
        expect(key.isError).toBe(true);
        expect(key.content[0]?.text).toContain('Unknown key name "bogus+"');

        const missing = await client.call('app_start', { command: 'sigil-no-such-program' });
        expect(missing.isError).toBe(true);
        expect(missing.content[0]?.text).toMatch(/ENOENT|not found|no such/i);

        const directory = await client.call('app_start', {
          command: process.execPath,
          cwd: fixture('no-such-directory'),
        });
        expect(directory.isError).toBe(true);

        const size = await client.call('app_resize', { cols: 0, rows: 5, session: id });
        expect(size.isError).toBe(true);
        expect(size.content[0]?.text).toContain('cols');

        // a client need not enforce `required`, and a missing size is not a size of 0
        const unsized = await client.call('app_resize', { rows: 5, session: id });
        expect(unsized.isError).toBe(true);
        expect(unsized.content[0]?.text).toContain('Expected cols to be a whole number');

        const session = await client.call('app_screen', { session: 's99' });
        expect(session.isError).toBe(true);
        expect(session.content[0]?.text).toContain(`the sessions are: ${id}`);

        const named = await client.call('app_start', { args: [1], command: process.execPath });
        expect(named.isError).toBe(true);

        const empty = await client.call('app_wait', { session: id, text: '' });
        expect(empty.isError).toBe(true);

        // and the session that was there is as it was
        expect(await client.text('app_screen', { session: id })).toContain('ready');
        client.close();
        await client.exited;
      }
    );

    it(
      'should send nothing to the program when a call is refused, so a retry does not send it twice',
      { timeout: SLOW },
      async () => {
        const { client, id } = await started(process.execPath, [fixture('echo.mjs')]);
        await client.text('app_wait', { session: id, text: 'ready', timeout_ms: BOOT });

        // a client need not enforce the schema, and each of these is refused only
        // once what it was to send has been checked along with everything else
        const refused = await Promise.all([
          client.call('app_keys', { format: 'Styled', keys: 'k', session: id }),
          client.call('app_keys', { keys: 'e', session: id, settle_ms: 999_999 }),
          client.call('app_type', { scrollback: -1, session: id, text: 't' }),
          client.call('app_type', { format: 'html', session: id, text: 'u' }),
          // an image is app_screen's alone, and asking for one here sends nothing either
          client.call('app_keys', { format: 'png', keys: 'n', session: id }),
          client.call('app_type', { format: 'png', session: id, text: 'g' }),
          // read as false, this would type the text key by key, its line break an Enter
          client.call('app_type', { paste: 'true', session: id, text: 'p\n' }),
          client.call('app_wait', { exit: 'true', session: id }),
          client.call('app_stop', { force: 1, session: id }),
          client.call('app_resize', { cols: 50, rows: 12, session: id, settle_ms: -1 }),
        ]);
        for (const answer of refused) {
          expect(answer.isError).toBe(true);
        }

        await client.text('app_type', { session: id, text: 'done\n' });
        const screen = await client.text('app_wait', { session: id, text: 'got:' });
        expect(screen).toContain('got:done');
        expect(screen).not.toContain('size 50x12');
        client.close();
        await client.exited;
      }
    );
  });
});

/**
 * The promise a server makes: every program it started ends with it.
 *
 * What is asked is whether the process ids are alive, and so it is asked of the
 * kernel: a program and the child it holds, both named on the screen by the
 * fixture. Gone is `ESRCH` from `kill(pid, 0)`. Windows has no process groups to
 * kill and no signals to send the server: `child.kill('SIGTERM')` is `TerminateProcess`
 * there, so no handler of the server's runs and the signal cases below cannot be
 * written for it. What stands in for them is the two ways a server ends there that
 * can be asserted -- closing its stdin, which is how every client ends one, and being
 * terminated outright -- and what each leaves running is measured, on every
 * platform, by `left()`.
 */
describe('a server that ends', () => {
  /** Whether a process is there. */
  function alive(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === 'EPERM';
    }
  }

  /** Waits for a process to be gone, which is a turn or two of the kernel's reaping. */
  async function gone(pid: number): Promise<boolean> {
    for (let waited = 0; waited < 10_000; waited += 50) {
      if (!alive(pid)) {
        return true;
      }
      await new Promise((settle) => setTimeout(settle, 50));
    }
    return false;
  }

  /**
   * What is still running of a program and the child it held, once what ended them
   * has had its turn. What is left is killed, so a run that fails here leaves nothing on the
   * machine (one that fails earlier leaves the fixtures to their own two minutes).
   */
  async function left(program: number, held: number): Promise<{ held: boolean; program: boolean }> {
    const result = { held: !(await gone(held)), program: !(await gone(program)) };
    for (const [pid, there] of [
      [program, result.program],
      [held, result.held],
    ] as const) {
      if (there) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // gone since
        }
      }
    }
    return result;
  }

  /** A server holding a program, and the two process ids that program printed. */
  async function holding(mode: 'detached' | 'ignore' | 'mixed' | 'plain'): Promise<{
    client: McpClient;
    held: number;
    id: string;
    program: number;
  }> {
    const { client, id } = await started(process.execPath, [fixture('hold.mjs'), mode]);
    const screen = await client.text('app_wait', {
      session: id,
      text: 'pids ',
      timeout_ms: BOOT,
    });
    const [, program, held] = /pids (\d+) (\d+)/.exec(screen) ?? [];
    expect(program, screen).toBeDefined();
    expect(alive(Number(program))).toBe(true);
    expect(alive(Number(held))).toBe(true);
    return { client, held: Number(held), id, program: Number(program) };
  }

  it('should kill what it started when stdin closes', { timeout: SLOW }, async () => {
    const { client, held, program } = await holding('plain');
    client.close();
    expect(await client.exited).toStrictEqual({ code: 0, signal: null });
    expect(await gone(program), 'the program').toBe(true);
    expect(await gone(held), 'what the program started').toBe(true);
  });

  it(
    'should kill what a program started that ends on the hangup and left a child that ignores it',
    { timeout: SLOW },
    async () => {
      // the program goes at the first hangup; its child is nobody's but the group's
      const { client, held, program } = await holding('mixed');
      client.close();
      await client.exited;
      expect(await left(program, held)).toStrictEqual({
        held: false,
        program: false,
      });
    }
  );

  it(
    'should kill what a stopped program started, as it does when it ends the server',
    { timeout: SLOW },
    async () => {
      const { client, held, id, program } = await holding('mixed');
      const stopped = await client.call('app_stop', { session: id });
      expect(stopped.isError, stopped.content[0]?.text).toBeUndefined();
      expect(await left(program, held)).toStrictEqual({
        held: false,
        program: false,
      });
      client.close();
      await client.exited;
    }
  );

  it(
    'should kill a program that ignores the hangup, and what it started',
    { timeout: SLOW },
    async () => {
      const { client, held, program } = await holding('ignore');
      client.close();
      await client.exited;
      expect(await left(program, held)).toStrictEqual({
        held: false,
        program: false,
      });
    }
  );

  /**
   * A program that is not node, holding a child that ignores the hangup. The child of a
   * node program on Windows is also in a job of libuv's, which ends it when its parent
   * does, so only a parent that is not libuv's says whether the console is what reaches
   * it: `cmd.exe` there, and `sh` elsewhere.
   */
  async function shellHolding(): Promise<{ client: McpClient; held: number; id: string }> {
    const windows = process.platform === 'win32';
    const held = fixture('held.mjs');
    // a path with a space in it would need quoting that cmd.exe reads differently from the
    // C runtime, and a checkout is not named like one on any runner
    const client = new McpClient();
    await client.initialize();
    const answer = await client.call('app_start', {
      args: windows
        ? ['/d', '/c', process.execPath, held, 'ignore', 'pid']
        : ['-c', `"${process.execPath}" "${held}" ignore pid; true`],
      command: windows ? 'cmd.exe' : 'sh',
    });
    expect(answer.isError, answer.content[0]?.text).toBeUndefined();
    const id = sessionOf(answer);
    const screen = await client.text('app_wait', { session: id, text: 'held ', timeout_ms: BOOT });
    const [, child] = /held (\d+)/.exec(screen) ?? [];
    expect(child, screen).toBeDefined();
    expect(Number(child)).toBeGreaterThan(0);
    return { client, held: Number(child), id };
  }

  it.each(['stopped', 'stdin closed'] as const)(
    'should kill what a program that is not node started, when %s',
    { timeout: SLOW },
    async (how) => {
      const { client, held, id } = await shellHolding();
      expect(alive(held)).toBe(true);
      if (how === 'stopped') {
        const stopped = await client.call('app_stop', { session: id });
        expect(stopped.isError, stopped.content[0]?.text).toBeUndefined();
      } else {
        client.close();
      }
      const survived = !(await gone(held));
      if (survived) {
        process.kill(held, 'SIGKILL');
      }
      expect(survived, 'what the program started').toBe(false);
      client.close();
      await client.exited;
    }
  );

  it(
    'should leave a child that a program detached from its own group, as no platform reaches it',
    { timeout: SLOW },
    async () => {
      // the limit of the promise, written down where it is measured: a child that
      // detached is in no group, on no console and, on Windows, in none of libuv's jobs,
      // and is nobody's but its own
      const { client, held, id, program } = await holding('detached');
      let survived = false;
      try {
        const stopped = await client.call('app_stop', { session: id });
        expect(stopped.isError, stopped.content[0]?.text).toBeUndefined();
        expect(await gone(program), 'the program').toBe(true);
        await new Promise((settle) => setTimeout(settle, 1500));
        survived = alive(held);
      } finally {
        // nothing else reaches it, which is what is being asserted
        try {
          process.kill(held, 'SIGKILL');
        } catch {
          // gone
        }
      }
      expect(survived).toBe(true);
      client.close();
      await client.exited;
    }
  );

  it(
    'should kill a program that ignores the hangup when it is stopped, and what it started',
    { timeout: SLOW },
    async () => {
      const { client, held, id, program } = await holding('ignore');
      const stopped = await client.call('app_stop', { session: id });
      expect(stopped.isError, stopped.content[0]?.text).toBeUndefined();
      expect(await left(program, held)).toStrictEqual({
        held: false,
        program: false,
      });
      client.close();
      await client.exited;
    }
  );

  it(
    'should end a program that is stopped on a plain hangup, and what it started',
    { timeout: SLOW },
    async () => {
      const { client, held, id, program } = await holding('plain');
      const stopped = await client.call('app_stop', { session: id });
      expect(stopped.isError, stopped.content[0]?.text).toBeUndefined();
      expect(await left(program, held)).toStrictEqual({
        held: false,
        program: false,
      });
      client.close();
      await client.exited;
    }
  );

  it(
    'should end a program that takes the hangup when it is killed outright',
    { timeout: SLOW },
    async () => {
      // nothing in the server runs at SIGKILL, so what ends the program is the
      // terminal closing under it: the kernel hangs the session up. What the
      // program started is not promised -- the contract in packages/cli/AGENTS.md
      const { client, held, program } = await holding('plain');
      client.child.kill('SIGKILL');
      await client.exited;
      expect(await gone(program), 'the program').toBe(true);
      // whether that child outlives its program is the platform's on POSIX (macOS
      // leaves it, Linux's hangup reaches it), so it is not asserted there. Windows
      // leaves nothing (packages/cli/AGENTS.md), and that is asserted, before the
      // cleanup kill could hide a child that survived
      const survived = process.platform === 'win32' && !(await gone(held));
      try {
        process.kill(held, 'SIGKILL');
      } catch {
        // already gone
      }
      expect(await gone(held)).toBe(true);
      if (process.platform === 'win32') {
        expect(survived, 'what the program started').toBe(false);
      }
    }
  );

  it('should answer the pid of the program it started', { timeout: SLOW }, async () => {
    // node-pty on Windows names the pid only once the program has started, and an
    // answer built before then said 0, which an agent signalling it reads as its own group
    const client = new McpClient();
    await client.initialize();
    const answer = await client.call('app_start', {
      args: [fixture('hold.mjs')],
      command: process.execPath,
    });
    expect(answer.isError, answer.content[0]?.text).toBeUndefined();
    const id = sessionOf(answer);
    const screen = await client.text('app_wait', { session: id, text: 'pids ', timeout_ms: BOOT });
    const [, program] = /pids (\d+) /.exec(screen) ?? [];
    expect(program, screen).toBeDefined();
    expect(answer.structuredContent?.pid).toBe(Number(program));
    expect(answer.content[0]?.text).toContain(`(pid ${program})`);
    await client.call('app_stop', { force: true, session: id });
    client.close();
    await client.exited;
  });

  // a stop that outlives the hangup, or skips it, hands the pty a SIGKILL -- which node-pty
  // refuses on Windows and @ttylabs/pty drops there, so this is asked on every platform
  for (const force of [true, false]) {
    it(
      `should end a program that ignores the hangup when it is stopped${force ? ' with force' : ''}`,
      { timeout: SLOW },
      async () => {
        const { client, id, program } = await holding('ignore');
        const stopped = await client.call('app_stop', { force, session: id });
        expect(stopped.isError, stopped.content[0]?.text).toBeUndefined();
        expect(await gone(program), 'the program').toBe(true);
        // and the server is still there to answer
        const listed = await client.call('app_screen', { session: id });
        expect(listed.isError).toBe(true);
        client.close();
        expect(await client.exited).toStrictEqual({ code: 0, signal: null });
      }
    );
  }

  // a signal reaches the server's handlers on POSIX only: see the comment above
  describe.skipIf(process.platform === 'win32')('by a signal', () => {
    it.each(['SIGTERM', 'SIGINT', 'SIGHUP'] as const)(
      'should kill what it started on %s',
      { timeout: SLOW },
      async (signal) => {
        const { client, held, program } = await holding('ignore');
        client.child.kill(signal);
        const exit = await client.exited;
        // the conventional status for being ended by a signal: 128 and its number
        expect(exit.code).toBeGreaterThan(128);
        expect(await gone(program), 'the program').toBe(true);
        expect(await gone(held), 'what the program started').toBe(true);
      }
    );

    it('should start nothing once it has been told to end', { timeout: SLOW }, async () => {
      // the signal's sender and the client are two actors: a call in transit when
      // Ctrl-C is pressed must not leave a program that ignores the hangup behind
      const { client, program } = await holding('ignore');
      client.child.kill('SIGTERM');
      await new Promise((settle) => setTimeout(settle, 100));
      const late = await client.call('app_start', {
        args: [fixture('hold.mjs'), 'ignore'],
        command: process.execPath,
      });
      expect(late.isError).toBe(true);
      expect(late.content[0]?.text).toContain('ending');
      await client.exited;
      expect(await gone(program), 'the program').toBe(true);
    });

    it('should take a second signal as an order to go now', { timeout: SLOW }, async () => {
      // a program that ignores the hangup holds the server for its grace; asking
      // again is how a person says they cannot wait
      const { client, held, program } = await holding('ignore');
      client.child.kill('SIGTERM');
      await new Promise((settle) => setTimeout(settle, 100));
      const asked = Date.now();
      client.child.kill('SIGTERM');
      const exit = await client.exited;
      expect(exit.code).toBe(143);
      // the grace is 1.5 s from the first signal, and waiting it out is what is refused
      expect(Date.now() - asked).toBeLessThan(1000);
      expect(await gone(program), 'the program').toBe(true);
      expect(await gone(held), 'what the program started').toBe(true);
    });
  });
});
