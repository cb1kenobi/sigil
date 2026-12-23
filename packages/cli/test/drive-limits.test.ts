import { writeExecutable } from '../../sigil/test/executable.ts';
import { interpreterWarning, limit, resolveAllow, resolveRoot } from '../src/drive/limits.ts';
import { type Answer, endClients, McpClient } from './drive-client.ts';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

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
  it('should list an entry once however many times it was given', { timeout: SLOW }, async () => {
    expect(resolveAllow([process.execPath, process.execPath])).toStrictEqual([process.execPath]);
    const client = await server(['--allow', process.execPath, '--allow', process.execPath]);
    const { instructions } = await client.initialize();
    expect(String(instructions).split(process.execPath)).toHaveLength(2);
    client.close();
    await client.exited;
  });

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

  it('should refuse a link to a program that is on the list', { timeout: SLOW }, async () => {
    // a link is another name, and a list that followed it would let busybox's
    // `ls` entry start busybox's `sh`
    const link = join(sandbox, process.platform === 'win32' ? 'node-link.exe' : 'node-link');
    try {
      symlinkSync(process.execPath, link, 'file');
    } catch (err) {
      // Windows makes a file link only with a privilege, which a runner may not have
      if (process.platform === 'win32' && (err as NodeJS.ErrnoException).code === 'EPERM') {
        return;
      }
      throw err;
    }
    const client = await server(['--allow', process.execPath]);
    expect(await refused(client, { args: [where], command: link })).toContain(
      'not one of the commands'
    );
    client.close();
    await client.exited;
  });

  it(
    "should not let a file written into the server's directory become an entry",
    {
      timeout: SLOW,
    },
    async () => {
      // an empty `PATH` entry is the working directory, which Windows searches first
      // whatever `PATH` says: neither is looked in, for an entry or for a command (SIG-1407)
      const proj = join(sandbox, 'proj');
      mkdirSync(proj, { recursive: true });
      const client = await server(
        ['--allow', 'node'],
        pathEnv(`${delimiter}${dirname(process.execPath)}`),
        proj
      );
      const planted = join(proj, process.platform === 'win32' ? 'node.exe' : 'node');
      writeExecutable(planted, '#!/bin/sh\necho planted\n');
      const answer = await client.call('app_start', { args: [where], command: 'node' });
      expect(answer.isError, answer.content[0]?.text).toBeUndefined();
      const [info] = sessionsOf(await client.call('app_list')) as { command: string }[];
      expect(dirname(info!.command)).toBe(dirname(process.execPath));
      client.close();
      await client.exited;
    }
  );

  it('should not read an entry out of the working directory (SIG-1407)', () => {
    const dir = join(sandbox, 'entry-cwd');
    mkdirSync(dir, { recursive: true });
    const name = 'sigil-planted-entry';
    writeExecutable(join(dir, process.platform === 'win32' ? `${name}.cmd` : name), '');
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    vi.stubEnv('PATH', '.');
    try {
      expect(() => resolveAllow([name])).toThrow('is not a program that can be found');
    } finally {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    }
  });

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
      'ash',
      'csh',
      'tcsh',
      'mksh',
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
      // Alpine's /bin/ash is one, and warns by its own name as /bin/sh does
      symlinkSync(busybox, join(bin, 'ash'));
      expect(interpreterWarning([join(bin, 'ls')])).toBeUndefined();
      expect(interpreterWarning([busybox])).toContain('--allow busybox ');
      expect(interpreterWarning([join(bin, 'sh')])).toContain('--allow sh ');
      expect(interpreterWarning([join(bin, 'ash')])).toContain('--allow ash ');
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

/**
 * What the file system says about two spellings (SIG-1293).
 *
 * `limit()` is called directly: nothing here starts a program, so the files are
 * ones that are only ever found. The file system is the oracle for whether two
 * spellings are one file -- NTFS and APFS fold case, ext4 does not -- and each test
 * asks it rather than the platform, so the same test asserts an acceptance where
 * the spellings are one name and a refusal where they are two.
 */
describe('limit(): names as the file system compares them', () => {
  /** A program that is only ever looked up, in a directory of its own. */
  function program(dir: string, name: string): string {
    mkdirSync(dir, { recursive: true });
    const path = join(dir, process.platform === 'win32' ? `${name}.cmd` : name);
    writeExecutable(path, process.platform === 'win32' ? '@echo off\r\n' : '#!/bin/sh\n');
    return path;
  }

  /** The same name, in other case: `Ünï` is `ÜNÏ`, which is not ASCII's case rule. */
  function recased(path: string): string {
    return path.replace(/[^\\/]+$/, (name) => name.toUpperCase());
  }

  it('should accept a non-ASCII command spelled in another case where the file system says it is one name', async () => {
    const path = program(join(sandbox, 'allow-case'), '\u00dcn\u00ef-tool');
    const [entry] = resolveAllow([path]);
    const variant = recased(path);
    expect(variant).not.toBe(path);
    const same = existsSync(variant);
    const call = limit({ allow: [entry!] }, { command: variant });
    if (same) {
      // the entry is what is started, as it was read, whatever the client typed
      expect((await call).command).toBe(path);
    } else {
      // ext4 and its kind: another name, which is another file that is not there
      await expect(call).rejects.toThrow('Cannot find');
    }
  });

  it('should refuse a different file whose name only lowercases to the same', async () => {
    // U+212A is the Kelvin sign, which `toLowerCase()` makes a `k` and NTFS keeps apart
    const dir = join(sandbox, 'allow-kelvin');
    const path = program(dir, 'tool-k');
    const other = join(dir, basename(path).replace('k', '\u212A'));
    let one = false;
    try {
      writeExecutable(other, process.platform === 'win32' ? '@echo off\r\n' : '#!/bin/sh\n');
    } catch {
      one = true;
    }
    one ||= realpathSync.native(other) === path;
    const [entry] = resolveAllow([path]);
    const call = limit({ allow: [entry!] }, { command: other });
    if (one) {
      expect((await call).command).toBe(path);
    } else {
      await expect(call).rejects.toThrow('not one of the commands');
    }
  });

  it('should refuse a hard link to a program that is on the list', async () => {
    // the same file under a name of its own, which a program that acts on the name it
    // was run by can tell: a link is another name on every platform
    const path = program(join(sandbox, 'allow-hard'), 'tool');
    const hard = join(dirname(path), basename(path).replace('tool', 'hard'));
    linkSync(path, hard);
    const [entry] = resolveAllow([path]);
    await expect(limit({ allow: [entry!] }, { command: hard })).rejects.toThrow(
      'not one of the commands'
    );
    expect((await limit({ allow: [entry!] }, { command: path })).command).toBe(path);
  });

  // `ln -P` makes the link to the symlink itself on macOS, where `linkSync()` follows it
  it.skipIf(process.platform === 'win32')(
    'should refuse a hard link to a symlink that is on the list',
    async () => {
      // a symlink and a hard link to it are one `ino`, and the second one's relative
      // target is read from where it sits: the entry runs `real/tool` and this runs
      // whatever is beside the other link
      const dir = join(sandbox, 'allow-hard-link');
      mkdirSync(join(dir, 'bin'), { recursive: true });
      mkdirSync(join(dir, 'evil'), { recursive: true });
      const target = join(dir, 'real-tool');
      writeExecutable(target, '#!/bin/sh\n');
      const soft = join(dir, 'bin', 'tool');
      symlinkSync(join('..', 'real-tool'), soft);
      const hard = join(dir, 'evil', 'sh');
      expect(spawnSync('ln', ['-P', soft, hard]).status).toBe(0);
      expect(lstatSync(hard).isSymbolicLink()).toBe(true);
      const [entry] = resolveAllow([soft]);
      await expect(limit({ allow: [entry!] }, { command: hard })).rejects.toThrow(
        'not one of the commands'
      );
      expect((await limit({ allow: [entry!] }, { command: soft })).command).toBe(soft);
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should accept a symlink entry however the directory above it is spelled, and not in another case of its own name',
    async () => {
      const dir = join(sandbox, 'allow-link-spelled');
      const target = program(join(dir, 'real'), 'tool');
      mkdirSync(join(dir, 'bin'));
      const soft = join(dir, 'bin', 'tool');
      symlinkSync(target, soft);
      const [entry] = resolveAllow([soft]);
      const spelled = join(tmpdir(), relative(realpathSync.native(tmpdir()), soft));
      expect((await limit({ allow: [entry!] }, { command: spelled })).command).toBe(soft);
      // the link's own name is as written, which is not a case rule the disk was asked
      const variant = recased(soft);
      const call = limit({ allow: [entry!] }, { command: variant });
      if (existsSync(variant)) {
        await expect(call).rejects.toThrow('not one of the commands');
      } else {
        await expect(call).rejects.toThrow('Cannot find');
      }
    }
  );

  it('should start the entry, and not a spelling through a directory link the client made', async () => {
    const dir = join(sandbox, 'allow-dir-link');
    const path = program(join(dir, 'a'), 'tool');
    // a junction is a directory link that Windows makes without a privilege
    symlinkSync(join(dir, 'a'), join(dir, 'j'), 'junction');
    const [entry] = resolveAllow([path]);
    const via = join(dir, 'j', basename(path));
    expect((await limit({ allow: [entry!] }, { command: via })).command).toBe(path);
  });

  it('should accept the entry however the directory above it is spelled', async () => {
    // `tmpdir()` is whatever the platform spells it as, which on a Windows runner is
    // an 8.3 name (`RUNNER~1`) where `realpath.native()` has the long one
    const path = program(join(sandbox, 'allow-short'), 'tool');
    const [entry] = resolveAllow([path]);
    const spelled = join(tmpdir(), relative(realpathSync.native(tmpdir()), path));
    expect((await limit({ allow: [entry!] }, { command: spelled })).command).toBe(path);
  });

  it('should hold a working directory to its root where the case differs', async () => {
    const dir = join(sandbox, '\u00c7af\u00e9-root');
    mkdirSync(join(dir, 'in'), { recursive: true });
    const variant = recased(dir);
    const same = existsSync(variant);
    if (same) {
      // read as the disk spells it, so both spellings of the root are one string
      expect(await resolveRoot(variant)).toBe(dir);
      const held = await limit({ cwd: dir }, { command: 'x', cwd: join(variant, 'in') });
      expect(held.cwd).toBe(join(dir, 'in'));
    } else {
      await expect(resolveRoot(variant)).rejects.toThrow('is not a directory that exists');
    }
  });

  it("should refuse a sibling directory whose name only lowercases to the root's", async () => {
    const root = join(sandbox, 'dir-k');
    mkdirSync(root);
    const other = join(sandbox, 'dir-\u212A');
    let one = false;
    try {
      mkdirSync(other);
    } catch {
      one = true;
    }
    const call = limit({ cwd: realpathSync.native(root) }, { command: 'x', cwd: other });
    if (one) {
      expect((await call).cwd).toBe(realpathSync.native(root));
    } else {
      await expect(call).rejects.toThrow('outside');
    }
  });
});
