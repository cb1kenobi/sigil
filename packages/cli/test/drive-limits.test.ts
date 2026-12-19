import { writeExecutable } from '../../sigil/test/executable.ts';
import { interpreterWarning } from '../src/drive/limits.ts';
import { type Answer, endClients, McpClient } from './drive-client.ts';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

/**
 * `app_list`, and what `app_start` may be told to refuse (SIG-1288).
 *
 * The same shape as `drive.test.ts`: a real server over stdio and real programs
 * under a real pty. A directory of each test's own is the root a `--cwd` holds
 * sessions to, with a sibling outside it that a refused start tries to reach.
 */

const here = dirname(fileURLToPath(import.meta.url));
const where = join(here, 'fixtures', 'drive', 'where.mjs');
const echo = join(here, 'fixtures', 'drive', 'echo.mjs');

const SLOW = 60_000;
const BOOT = 30_000;

/** What `realpath()` spells a directory as, which is what a limit reports. */
let sandbox: string;
let root: string;
let outside: string;

beforeAll(() => {
  sandbox = realpathSync.native(mkdtempSync(join(tmpdir(), 'sigil-limits-')));
  root = join(sandbox, 'root');
  outside = join(sandbox, 'outside');
  mkdirSync(join(root, 'inner'), { recursive: true });
  mkdirSync(outside);
  // a junction is a directory link that Windows makes without a privilege
  symlinkSync(outside, join(root, 'escape'), 'junction');
  symlinkSync(join(root, 'inner'), join(root, 'shortcut'), 'junction');
});

afterAll(() => {
  rmSync(sandbox, { force: true, recursive: true });
});

afterEach(endClients);

/** A server's environment with `PATH` set, under whichever spelling the platform has. */
function pathEnv(value: string): Record<string, string> {
  const key = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  return { [key]: value };
}

/** What an `app_list` answered, as the structured sessions. */
function sessionsOf(answer: Answer): Record<string, unknown>[] {
  return (answer.structuredContent?.sessions ?? []) as Record<string, unknown>[];
}

/** A started server. */
async function server(
  args: string[] = [],
  env: Record<string, string> = {},
  cwd?: string
): Promise<McpClient> {
  const client = new McpClient(args, env, cwd);
  await client.initialize();
  return client;
}

/** The text of an answer that was refused. */
async function refused(client: McpClient, args: Record<string, unknown>): Promise<string> {
  const answer = await client.call('app_start', args);
  expect(answer.isError, 'was started').toBe(true);
  return answer.content[0]?.text ?? '';
}

describe('app_list', () => {
  it(
    'should list sessions that run and sessions that ended, until they are stopped',
    {
      timeout: SLOW,
    },
    async () => {
      const client = await server();
      expect(await client.text('app_list')).toBe('There are no sessions.');

      const running = await client.call('app_start', {
        args: [echo],
        command: process.execPath,
        cols: 50,
        rows: 12,
      });
      const ended = await client.call('app_start', {
        args: [where],
        command: process.execPath,
        cols: 100,
      });
      const [a, b] = [running, ended].map((answer) => String(answer.structuredContent?.session));
      await client.call('app_wait', { exit: true, session: b, timeout_ms: BOOT });

      const listed = await client.call('app_list');
      expect(listed.isError).toBeUndefined();
      const sessions = sessionsOf(listed);
      expect(sessions).toHaveLength(2);
      expect(sessions[0]).toMatchObject({
        args: [echo],
        cols: 50,
        command: process.execPath,
        cwd: process.cwd(),
        exit: null,
        id: a,
        rows: 12,
        running: true,
      });
      expect(sessions[1]).toMatchObject({ cols: 100, exit: { code: 0 }, id: b, running: false });
      const text = listed.content[0]?.text ?? '';
      expect(text).toContain(`${a} running: ${process.execPath} ${echo}`);
      expect(text).toContain(`${b} exited with code 0`);

      // the session that is stopped is the session that is forgotten
      await client.call('app_stop', { session: b });
      const after = await client.call('app_list');
      expect(sessionsOf(after).map((s) => s.id)).toStrictEqual([a]);
      await client.call('app_stop', { force: true, session: a });
      expect(await client.text('app_list')).toBe('There are no sessions.');
      client.close();
      await client.exited;
    }
  );

  it(
    'should list a command line one line to a session, whatever its arguments hold',
    {
      timeout: SLOW,
    },
    async () => {
      const client = await server();
      await client.call('app_start', {
        // not U+2028, which the test client's own line reader would split the reply at
        args: [where, 'x\ns9 running: forged', 'u\u0085v\u009b'],
        command: process.execPath,
      });
      const lines = (await client.text('app_list')).split('\n');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('"x\\ns9 running: forged" "u\\u0085v\\u009b"');
      client.close();
      await client.exited;
    }
  );

  // Windows does not make a directory with a line break in its name
  it.skipIf(process.platform === 'win32')(
    'should list a working directory on its own line too',
    {
      timeout: SLOW,
    },
    async () => {
      const odd = join(sandbox, 'nl\ns9 running: forged');
      mkdirSync(odd);
      const client = await server();
      await client.call('app_start', { args: [where], command: process.execPath, cwd: odd });
      const lines = (await client.text('app_list')).split('\n');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(JSON.stringify(odd));
      client.close();
      await client.exited;
    }
  );
});

describe('sigil mcp --cwd', () => {
  it('should run a program in the directory, and in one inside it', { timeout: SLOW }, async () => {
    const client = await server(['--cwd', root]);
    expect(String((await client.initialize()).instructions)).toContain(root);

    // the default is the directory itself, whatever the server was started in
    const here = await client.call('app_start', {
      args: [where],
      command: process.execPath,
      cols: 400,
    });
    expect(here.isError, here.content[0]?.text).toBeUndefined();
    const id = String(here.structuredContent?.session);
    expect(await client.text('app_wait', { exit: true, session: id, timeout_ms: BOOT })).toContain(
      `cwd:${root}`
    );

    // a relative directory is relative to it, and a link that stays inside is inside
    for (const cwd of ['inner', 'shortcut', join(root, 'inner'), '.']) {
      const answer = await client.call('app_start', {
        args: [where],
        command: process.execPath,
        cwd,
      });
      expect(answer.isError, `${cwd}: ${answer.content[0]?.text}`).toBeUndefined();
    }
    const sessions = sessionsOf(await client.call('app_list'));
    // a link is reported as the directory it is
    expect(sessions.map((s) => s.cwd)).toStrictEqual([
      root,
      join(root, 'inner'),
      join(root, 'inner'),
      join(root, 'inner'),
      root,
    ]);
    client.close();
    await client.exited;
  });

  it('should refuse a directory outside it, however it is spelled', { timeout: SLOW }, async () => {
    const client = await server(['--cwd', root]);
    const spellings = [
      outside,
      '..',
      join('inner', '..', '..'),
      join('..', basename(outside)),
      // a link inside the directory that leads out of it
      'escape',
      join('escape', '.'),
      sandbox,
    ];
    for (const cwd of spellings) {
      const message = await refused(client, { args: [where], command: process.execPath, cwd });
      expect(message, cwd).toContain('outside');
      expect(message, cwd).toContain(root);
    }
    // what is not there is said so
    expect(await refused(client, { command: process.execPath, cwd: 'missing' })).toContain(
      'does not exist'
    );
    // nothing that was refused is a session
    expect(await client.text('app_list')).toBe('There are no sessions.');
    client.close();
    await client.exited;
  });

  it('should not start without a directory that exists', { timeout: SLOW }, async () => {
    // a directory that is not there, a file, and the empty one a shell leaves for `--cwd=`
    for (const dir of [join(sandbox, 'nowhere'), where, '']) {
      const client = new McpClient([`--cwd=${dir}`]);
      expect((await client.exited).code, dir).toBe(1);
    }
  });
});

describe('sigil mcp --allow', () => {
  it(
    'should start a program on the list, however its path is spelled',
    {
      timeout: SLOW,
    },
    async () => {
      const client = await server(['--allow', process.execPath]);
      const exec = dirname(process.execPath);
      for (const command of [
        process.execPath,
        // the same file through a `..`, which is one path once it is read
        join(exec, '..', basename(exec), basename(process.execPath)),
      ]) {
        const answer = await client.call('app_start', { args: [where], command });
        expect(answer.isError, `${command}: ${answer.content[0]?.text}`).toBeUndefined();
      }
      client.close();
      await client.exited;
    }
  );

  it('should refuse a command that is not on it, and say what is', { timeout: SLOW }, async () => {
    const client = await server(['--allow', process.execPath]);
    expect(String((await client.initialize()).instructions)).toContain(process.execPath);
    const other = process.platform === 'win32' ? 'cmd' : 'sh';
    const message = await refused(client, { args: ['-c', 'echo hi'], command: other });
    expect(message).toContain('not one of the commands');
    expect(message).toContain(process.execPath);
    expect(await refused(client, { command: join(sandbox, 'no-such-program') })).toContain(
      'Cannot find'
    );
    expect(await client.text('app_list')).toBe('There are no sessions.');
    client.close();
    await client.exited;
  });

  it(
    "should resolve a name on the server's PATH, and not on the client's",
    {
      timeout: SLOW,
    },
    async () => {
      const decoy = join(sandbox, 'decoy');
      mkdirSync(decoy, { recursive: true });
      writeFileSync(
        join(decoy, process.platform === 'win32' ? 'node.exe' : 'node'),
        'not a program'
      );
      const client = await server(['--allow', 'node'], pathEnv(dirname(process.execPath)));
      // the client's own PATH is the one thing it can write, and it does not choose the program
      const answer = await client.call('app_start', {
        args: [where],
        command: 'node',
        env: pathEnv(decoy),
      });
      expect(answer.isError, answer.content[0]?.text).toBeUndefined();
      const [info] = sessionsOf(await client.call('app_list')) as { command: string }[];
      expect(dirname(info!.command)).toBe(dirname(process.execPath));
      expect(basename(info!.command).toLowerCase()).toMatch(/^node(\.exe)?$/);
      client.close();
      await client.exited;
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should refuse a link to a program that is on the list',
    { timeout: SLOW },
    async () => {
      // a link is another name, and a list that followed it would let busybox's
      // `ls` entry start busybox's `sh`
      const link = join(sandbox, 'node-link');
      symlinkSync(process.execPath, link);
      const client = await server(['--allow', process.execPath]);
      expect(await refused(client, { args: [where], command: link })).toContain(
        'not one of the commands'
      );
      client.close();
      await client.exited;
    }
  );

  it(
    "should not let a file written into the server's directory become an entry",
    {
      timeout: SLOW,
    },
    async () => {
      // an empty `PATH` entry is the working directory, which Windows searches first
      // whatever `PATH` says: the entry is read when the server starts, and not again
      const proj = join(sandbox, 'proj');
      mkdirSync(proj, { recursive: true });
      const client = await server(
        ['--allow', 'node'],
        pathEnv(`${delimiter}${dirname(process.execPath)}`),
        proj
      );
      const planted = join(proj, process.platform === 'win32' ? 'node.exe' : 'node');
      writeExecutable(planted, '#!/bin/sh\necho planted\n');
      const message = await refused(client, { args: [where], command: 'node' });
      expect(message).toContain('not one of the commands');
      // the file is found as `PATHEXT` spells it, which is not how it was written
      expect(message.toLowerCase()).toContain(planted.toLowerCase());
      client.close();
      await client.exited;
    }
  );

  it('should not start with a command that is not there', { timeout: SLOW }, async () => {
    const client = new McpClient(['--allow', join(sandbox, 'no-such-program')]);
    expect((await client.exited).code).toBe(1);
  });

  it('should hold --allow and --cwd together', { timeout: SLOW }, async () => {
    const client = await server(['--allow', process.execPath, '--cwd', root]);
    expect(await refused(client, { command: process.execPath, cwd: outside })).toContain('outside');
    const answer = await client.call('app_start', { args: [where], command: process.execPath });
    expect(answer.isError, answer.content[0]?.text).toBeUndefined();
    client.close();
    await client.exited;
  });
});

describe('sigil mcp --allow and an interpreter (SIG-1292)', () => {
  it('should warn for what runs its arguments, however the file is spelled', () => {
    for (const name of [
      'node',
      'Node.EXE',
      'bun',
      'sh',
      'cmd.exe',
      'pwsh',
      'npx',
      'python3.12',
      'env',
      'pnpm',
      'tsx',
      'py',
      'dash',
    ]) {
      expect(interpreterWarning([join(sandbox, name)]), name).toContain('not a sandbox');
    }
    const warning = interpreterWarning([join(sandbox, 'node'), join(sandbox, 'sh'), 'node']);
    // one line, each named once, and the name as it is called rather than its folder
    expect(warning).toContain('--allow node, sh ');
    expect(warning).not.toContain(sandbox);
    expect(warning).not.toContain('\n');
  });

  it.skipIf(process.platform === 'win32')(
    'should read a link by what it points at, since --allow asks for a link by its own path',
    () => {
      const link = join(sandbox, 'runner');
      symlinkSync(process.execPath, link);
      expect(interpreterWarning([link])).toContain('--allow node ');
      // a link to nothing is only its own name, and is not a reason to throw
      // ...except one to busybox, which acts as the name it was started under, so
      // `ls -> busybox` is `ls`; busybox by its own name, and `sh`, still warn
      const bin = join(sandbox, 'busybox-bin');
      mkdirSync(bin);
      const busybox = join(bin, 'busybox');
      writeFileSync(busybox, '');
      symlinkSync(busybox, join(bin, 'ls'));
      symlinkSync(busybox, join(bin, 'sh'));
      expect(interpreterWarning([join(bin, 'ls')])).toBeUndefined();
      expect(interpreterWarning([busybox])).toContain('--allow busybox ');
      expect(interpreterWarning([join(bin, 'sh')])).toContain('--allow sh ');
      const dangling = join(sandbox, 'dangling');
      symlinkSync(join(sandbox, 'no-such-target'), dangling);
      expect(interpreterWarning([dangling])).toBeUndefined();
    }
  );

  it('should say nothing for a program that is not one of them', () => {
    // `pythonic` and `node-gyp` start with a name on the list and are not it
    for (const name of ['myapp', 'pythonic', 'node-gyp', 'shell', 'snode']) {
      expect(interpreterWarning([join(sandbox, name)]), name).toBeUndefined();
    }
    expect(interpreterWarning([])).toBeUndefined();
  });

  it(
    'should warn on stderr as the server starts, and keep it out of the instructions',
    {
      timeout: SLOW,
    },
    async () => {
      const client = await server(['--allow', process.execPath]);
      const init = await client.initialize();
      // the agent is not who typed the flag, and its instructions are a tool answer
      expect(String(init.instructions)).not.toContain('sandbox');
      client.close();
      await client.exited;
      // read once the pipes have closed, so it is all of it
      expect(client.stderr).toContain('not a sandbox');
      expect(client.stderr.trimEnd().split('\n')).toHaveLength(1);
    }
  );

  it('should not warn for a program that is not one', { timeout: SLOW }, async () => {
    const app = join(sandbox, process.platform === 'win32' ? 'myapp.exe' : 'myapp');
    writeExecutable(app, '#!/bin/sh\nexit 0\n');
    const client = await server(['--allow', app]);
    client.close();
    await client.exited;
    expect(client.stderr).toBe('');
  });
});
