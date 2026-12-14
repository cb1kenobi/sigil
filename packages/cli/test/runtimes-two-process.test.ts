import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

/**
 * Two builds filling one runtime cache at once, as two processes (SIG-1147).
 *
 * `runtimes-integrity.test.ts` drives two builds in one process, with a hook on the executable's
 * rename starting the second inside the window, so the test chooses the interleaving and nothing
 * else could. The limit recorded under "A download writes the record before the executable" in
 * `packages/cli/AGENTS.md` is wider than that, in two forms, and neither was seen between two
 * real processes. This file is the two real processes, and it is what that limit's words are
 * measured against.
 *
 * What is real and what is chosen. Every file operation is the kernel's, in processes with
 * nothing shared but the cache directory -- so what a rename does to a directory another process
 * is removing, and what a removal does to a file another process has just moved in, is the
 * platform's own answer. What is **chosen** is the order: `runtimes-two-process-child.ts` stops
 * the one build at a named step, and the origin is a stand-in server that holds the archive's
 * response on request. A natural-timing run of the same two builds hits neither form often enough
 * to be a test -- the counts are in the limit's paragraph -- so these pin the outcome of each
 * form, once it is made to happen, on every platform CI runs.
 *
 * The cache and the home directory are a scratch directory in every process, and the child
 * refuses to run if its cache is anywhere else.
 */

const box = tempDir('sigil-two-process-');
const child = join(dirname(fileURLToPath(import.meta.url)), 'runtimes-two-process-child.ts');
const VERSION = '9.9.9';
const EXE = process.platform === 'win32' ? 'node.exe' : 'node';

/** The archive's name as the origin publishes it for this host, which is what a build asks for. */
const hostFile = (): string => {
  const os =
    process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'darwin' : 'linux';
  const arch = process.arch === 'x64' ? 'x64' : 'arm64';

  return `node-v${VERSION}-${os}-${arch}.${process.platform === 'win32' ? 'zip' : 'tar.gz'}`;
};

const archive = tgz([{ data: 'REAL', path: `./node-v${VERSION}-x/bin/${EXE}` }]);
const digest = createHash('sha256').update(archive).digest('hex');

/** A held response: the archive's request has arrived, and the answer waits for `release()`. */
interface Hold {
  readonly arrived: Promise<void>;
  release(): void;
}

let server: Server;
let port = 0;
/** How many times the archive was asked for, which is how many downloads were made. */
let archives = 0;
let held: { arrived: () => void; gate: Promise<void> } | undefined;

beforeAll(async () => {
  server = createServer((request, response) => {
    const url = request.url ?? '';

    if (url.endsWith('/SHASUMS256.txt')) {
      response.end(`${digest}  ${hostFile()}\n`);
      return;
    }

    archives += 1;

    const hold = held;
    held = undefined;

    void (hold ? (hold.arrived(), hold.gate) : Promise.resolve()).then(() => response.end(archive));
  });

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  held = undefined;
  await new Promise<void>((done) => {
    server.closeAllConnections();
    server.close(() => done());
  });
});

/** The next archive request is held until `release()`. */
function holdNext(build: Build): Hold {
  let release!: () => void;
  let arrived!: () => void;
  const gate = new Promise<void>((done) => (release = done));
  // a build that never fetches is the other outcome, and it is a failure to say so rather than a hang
  const when = new Promise<void>((done, fail) => {
    const timer = setTimeout(
      () => fail(new Error('the second build never asked for the archive: it did not download')),
      60_000
    );
    // or one that ended without asking, which is the same answer sooner
    void build.exited.then(() => {
      clearTimeout(timer);
      fail(new Error('the second build ended without asking for the archive'));
    });

    arrived = () => {
      clearTimeout(timer);
      done();
    };
  });

  // the rejection is the awaiting test's to see; a test that failed earlier must not leave it unhandled
  void when.catch(() => undefined);
  held = { arrived, gate };

  return { arrived: when, release };
}

/** What one build reported. */
interface Report {
  atReturn: { content: string | undefined; exists: boolean };
  entry: string;
  error: { message: string; name: string } | undefined;
  path: string | undefined;
  said: { left: boolean | 'replaced' | undefined; why: string | undefined }[];
  seen: Record<string, string>;
  use?: { content: string | undefined; exists: boolean };
}

/** Every build a test started, so that one still waiting when the test failed is ended. */
const all: Build[] = [];

/** One build, running. */
class Build {
  readonly exited: Promise<number | null>;
  private readonly process: ChildProcess;
  private errors = '';
  private output = '';
  private done = false;

  constructor(
    private readonly role: string,
    private readonly dir: string,
    options: { hold?: boolean; park?: boolean; pause?: 'read' | 'remove' | 'unlinked' } = {}
  ) {
    const home = join(dir, 'home');

    all.push(this);

    this.process = spawn(process.execPath, [child], {
      env: {
        ...process.env,
        // every place a platform keeps a cache, so that no platform's rule reaches a real one
        HOME: home,
        LOCALAPPDATA: home,
        TWO_CTL: join(dir, 'ctl'),
        TWO_HOLD: options.hold ? '1' : '0',
        TWO_PARK: options.park ? '1' : '0',
        TWO_PAUSE: options.pause ?? '',
        TWO_PORT: String(port),
        TWO_ROLE: role,
        TWO_SCRATCH: home,
        USERPROFILE: home,
        XDG_CACHE_HOME: join(home, 'xdg'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.process.stdout!.on('data', (chunk: Buffer) => void (this.output += chunk.toString()));
    this.process.stderr!.on('data', (chunk: Buffer) => void (this.errors += chunk.toString()));
    this.exited = new Promise((settle) => {
      // a spawn that failed has no `close`, and would leave every wait on it to its deadline
      this.process.on('error', (error) => {
        this.errors += String(error);
        this.done = true;
        settle(null);
      });
      this.process.on('close', (code) => {
        this.done = true;
        settle(code);
      });
    });
  }

  /** Ends it, for a test that failed with it still waiting. */
  kill(): void {
    this.process.kill();
  }

  private file(event: string): string {
    return join(this.dir, 'ctl', `${this.role}.${event}`);
  }

  /** Waits for the build to say it reached a step, and fails with what it printed if it died first. */
  async reached(event: string): Promise<string> {
    const give = Date.now() + 90_000;

    while (!existsSync(this.file(event))) {
      if (this.done) {
        throw new Error(`${this.role} ended before ${event}: ${this.errors}${this.output}`);
      }

      if (Date.now() > give) {
        this.process.kill();
        throw new Error(`${this.role} did not reach ${event} in 90s: ${this.errors}`);
      }

      await new Promise((again) => setTimeout(again, 5));
    }

    return readFileSync(this.file(event), 'utf-8');
  }

  /** Tells it to carry on from a step. */
  go(event: string): void {
    writeFileSync(this.file(`go.${event}`), '');
  }

  /** What it reported when it was done, once it exited zero. */
  async report(): Promise<Report> {
    const code = await this.exited;

    if (code !== 0) {
      throw new Error(`${this.role} exited ${code}: ${this.errors}${this.output}`);
    }

    return JSON.parse(this.output.trim().split('\n').at(-1)!) as Report;
  }
}

let runs = 0;

/** A fresh scratch directory for one scenario: its home, which holds the cache, and its signals. */
function scenario(): string {
  runs += 1;

  const dir = join(box, `run-${runs}`);
  mkdirSync(join(dir, 'ctl'), { recursive: true });

  return dir;
}

/**
 * Puts a verified runtime in the cache and then makes it fail its check, as the leftover of an
 * older run, a corrupted write or another tool would. The executable's content is what changed.
 */
async function stale(dir: string): Promise<string> {
  const report = await new Build('S', dir).report();
  const path = report.path!;

  expect(report.atReturn.content).toBe('REAL');
  writeFileSync(path, 'STALE');

  return path;
}

afterEach(() => {
  held = undefined;

  for (const build of all.splice(0)) {
    build.kill();
  }
});

describe('two builds filling one runtime cache, as two processes (SIG-1147)', () => {
  const SLOW = { timeout: 120_000 };

  /**
   * Form 1: build B is stopped at `pause` while it judges a stale executable, and build A, which
   * found the same entry, removes it, downloads and returns. B then goes on -- with its own download
   * held, for `'remove'`, which still downloads (SIG-1157) -- so that what it did to A's entry can be looked at before anything is put back.
   */
  async function form1(pause: 'read' | 'remove', through = false) {
    const dir = scenario();
    const path = await stale(dir);
    const before = archives;

    const second = new Build('B', dir, { pause });
    await second.reached(pause);

    const first = new Build('A', dir, { hold: through, park: true });
    const returned = JSON.parse(await first.reached('returned')) as Report;

    // verified, as handed back: the one thing that must always be true of a path
    expect(returned.atReturn).toEqual({ content: 'REAL', exists: true });
    expect(returned.path).toBe(path);
    expect(returned.error).toBeUndefined();
    // A removed the stale entry itself, in both schedules
    expect(returned.said).toEqual([
      { left: false, why: 'no longer matches its verification record' },
    ]);
    expect(archives - before).toBe(1);

    // 'read': B finds A's entry replaced and looks at it again (SIG-1157). It answers to its record,
    // so B downloads nothing and the one download is A's. 'remove': B is past that look and removes
    // a finished entry, so it downloads too, and its archive is held until the test has looked. And
    // A fetches its own once more when it uses its runtime through `holding()` (SIG-1156)
    const downloads = (pause === 'remove' ? 2 : 1) + (through ? 1 : 0);
    const hold = pause === 'remove' ? holdNext(second) : undefined;

    second.go(pause);
    await hold?.arrived;

    await first.reached('parked');
    first.go('use');
    const a = await first.report();

    hold?.release();
    const b = await second.report();

    // what B ends with is verified, whether it downloaded or used A's
    expect(b.error).toBeUndefined();
    expect(b.path).toBe(path);
    expect(b.atReturn).toEqual({ content: 'REAL', exists: true });
    expect(archives - before).toBe(downloads);

    // nothing is left that fails its check: a third build uses it with no request
    const third = await new Build('C', dir).report();

    expect(third.atReturn).toEqual({ content: 'REAL', exists: true });
    expect(third.said).toEqual([]);
    expect(archives - before).toBe(downloads);

    return { a, b };
  }

  // Form 1, as it was found (SIG-1147) and as SIG-1148 narrowed it. B has read the record and the
  // executable of a cached runtime that fails its check, and has not yet judged them. A, which
  // found the same entry, removes it, downloads and returns. B then judges what it read, which does
  // not match -- but B looked at the entry again before removing, and it is not the entry B read,
  // so B leaves it alone. It downloaded anyway until SIG-1157: B now checks what is there against
  // its record, finds A's verified runtime, and uses it, with no request of its own.
  it(
    'should leave the entry another build replaced while it was being checked, and use it',
    SLOW,
    async () => {
      const { a, b } = await form1('read');

      // A's runtime is where A was told, throughout: nothing removed it
      expect(a.use).toEqual({ content: 'REAL', exists: true });
      expect(b.said).toEqual([]);
    }
  );

  // What SIG-1148 left of form 1: the time between B's second look and its removal. B has judged
  // the entry, looked again and found it as it read it, and is about to remove it. A replaces it
  // in that time, and B removes an entry that is A's, finished and verified.
  it(
    'should still remove a finished entry that appears between the second look and the removal',
    SLOW,
    async () => {
      const { a, b } = await form1('remove');

      // A's runtime was removed after A was handed it: a build that cannot find its runtime
      expect(a.use).toEqual({ content: undefined, exists: false });
      expect(b.said).toEqual([{ left: false, why: 'no longer matches its verification record' }]);
    }
  );

  // What SIG-1156 does about the window above. A is handed its runtime, B removes it, and A's use
  // goes through `holding()`, which looks at the path before the use and resolves again: A ends on a
  // verified runtime, not on the bare `ENOENT` the test above pins for a use that does not look.
  it(
    'should fetch a runtime again that another build removed after it was handed out',
    SLOW,
    async () => {
      const { a } = await form1('remove', true);

      expect(a.error).toBeUndefined();
      expect(a.use).toEqual({ content: 'REAL', exists: true });
    }
  );

  // Form 2. Build B has unlinked the files of a cached runtime that fails its check and not yet
  // removed the directory. Build A downloads, and both its renames land in a directory that is
  // about to go: neither answers `ENOENT`, so the recovery that handles a removed directory is
  // not reached, and B's removal of the directory takes what A moved in.
  it(
    'should end with a verified runtime for the build removing the entry, and a path gone from the one that moved into it',
    SLOW,
    async () => {
      const dir = scenario();
      const path = await stale(dir);
      const before = archives;

      const second = new Build('B', dir, { pause: 'unlinked' });
      await second.reached('unlinked');

      const first = new Build('A', dir, { park: true });
      const returned = JSON.parse(await first.reached('returned')) as Report;

      // the directory was there, so nothing was refused and nothing is said
      expect(returned.error).toBeUndefined();
      expect(returned.path).toBe(path);
      expect(returned.atReturn).toEqual({ content: 'REAL', exists: true });
      expect(returned.said.map((one) => one.why)).toEqual([undefined]);
      expect(archives - before).toBe(1);

      const hold = holdNext(second);
      second.go('unlinked');
      await hold.arrived;

      await first.reached('parked');
      first.go('use');
      const a = await first.report();

      expect(a.use).toEqual({ content: undefined, exists: false });

      hold.release();
      const b = await second.report();

      // the removal of the directory found it not empty, and what it did next took A's files
      expect(b.seen.rmdir).toBe('ENOTEMPTY');
      expect(b.error).toBeUndefined();
      expect(b.path).toBe(path);
      expect(b.atReturn).toEqual({ content: 'REAL', exists: true });
      expect(b.said.map((one) => one.why)).toEqual(['no longer matches its verification record']);
      expect(archives - before).toBe(2);

      const third = await new Build('C', dir).report();

      expect(third.atReturn).toEqual({ content: 'REAL', exists: true });
      expect(third.said).toEqual([]);
      expect(archives - before).toBe(2);
    }
  );
});
