import { BASH_BOUND, BASH_TEST, bashError, spawnBashSync } from '../../sigil/test/bash.ts';
import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { CLIError } from '@ttylabs/sigil/error-handler';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What a build says when the cache entry's path is not a directory it can fill.
 *
 * A dangling link makes `mkdir` answer `ENOENT` on every try, so the second `ENOENT` of
 * `place()` (SIG-1159) is not another build's removal (SIG-1184). A file or a link to a file
 * makes `mkdir` answer `EEXIST`, a link to itself answers `ELOOP`, and a link whose target runs
 * through a file answers `ENOTDIR`, before that second `ENOENT` can be asked about (SIG-1191).
 * Each names what is there and how to clear it, and a real double removal still gets the old
 * message. `cache()` is mocked into a directory of this file's own and `fetch` is stubbed, so
 * nothing here reads or writes the user's real runtime cache or the network.
 */

const box = tempDir('sigil-broken-link-');

const VERSION = '9.9.9';
const TARGET = { arch: 'x64', platform: 'linux' } as const;
const EXE = process.platform === 'win32' ? 'node.exe' : 'node';
const RECORD = 'sigil-verified.json';

const seam = vi.hoisted(() => ({
  renaming: undefined as ((to: string) => void) | undefined,
  /** Set by a test whose cache path has to hold a character `word()` must quote. */
  root: undefined as string | undefined,
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    renameSync: (from: string, to: string) => {
      seam.renaming?.(String(to));

      return actual.renameSync(from, to);
    },
  };
});

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(seam.root ?? box, 'cache', ...paths),
}));

const { removeHint, resolve } = await import('../src/build/runtimes.ts');

const entry = (): string => join(seam.root ?? box, 'cache', 'sigil/runtimes', 'node', VERSION);

/** A link whose target is not there. A junction on Windows, which needs no privilege. */
function dangle(at: string, target: string): void {
  mkdirSync(dirname(at), { recursive: true });
  symlinkSync(target, at, 'junction');
}

function origin(): void {
  const bytes = tgz([{ data: 'REAL', path: `./node-v9.9.9-x/bin/${EXE}` }]);
  const digest = createHash('sha256').update(bytes).digest('hex');

  const names = ['darwin', 'linux', 'win'].flatMap((os) =>
    ['x64', 'arm64'].flatMap((arch) =>
      ['tar.gz', 'zip'].map((ext) => `node-v${VERSION}-${os}-${arch}.${ext}`)
    )
  );

  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(
      url.endsWith('/SHASUMS256.txt')
        ? new Response(`${names.map((name) => `${digest}  ${name}`).join('\n')}\n`)
        : new Response(new Uint8Array(bytes))
    )
  );
}

describe('a broken link at the cache entry path (SIG-1184)', () => {
  beforeEach(() => {
    seam.root = undefined;
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    seam.renaming = undefined;
    origin();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should name the link and how to clear it, not a removal that never happened', async () => {
    const target = join(box, 'nowhere');

    dangle(entry(), target);

    const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);
    const message = (failure as Error).message;

    expect(failure).toBeInstanceOf(CLIError);
    expect(message).toContain(entry());
    expect(message).toMatch(/is a link to /);
    expect(message).toContain(target);
    expect(message).toMatch(/Remove it \((rm|rmdir) /);
    expect(message).not.toMatch(/removed its cache entry twice/);
    expect(message).not.toMatch(/used\. Run it again\./);
    expect(message).not.toMatch(/ENOENT/);

    // nothing cached, nothing followed, and the link itself is as it was
    expect(lstatSync(entry()).isSymbolicLink()).toBe(true);
    expect(existsSync(join(target, EXE))).toBe(false);
    expect(readdirSync(dirname(entry())).filter((name) => name.includes('.partial-'))).toEqual([]);
  });

  it('should escape a control character in the link target it echoes', async () => {
    const target = join(box, 'bad\u001b[31mtarget');

    dangle(entry(), target);

    const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);
    const message = (failure as Error).message;

    expect(message).toContain('is a link to ');
    // the ESC byte itself never reaches a terminal
    expect(message).not.toContain('\u001b');
  });

  it('should still say another build removed the entry twice when nothing is at its path', async () => {
    seam.renaming = (to) => {
      if (to === join(entry(), RECORD)) {
        rmSync(entry(), { force: true, recursive: true });
      }
    };

    const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

    expect((failure as Error).message).toMatch(/another build removed its cache entry twice/);
    expect((failure as Error).message).not.toMatch(/is a link/);
  });
});

describe('a file or a link mkdir refuses at the cache entry path (SIG-1191)', () => {
  beforeEach(() => {
    seam.root = undefined;
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    seam.renaming = undefined;
    origin();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** The refusal names the path, says a directory has to be there, and says how to remove it. */
  function refusal(error: unknown): string {
    expect(error).toBeInstanceOf(CLIError);
    const message = (error as Error).message;

    expect(message).toContain(entry());
    expect(message).toMatch(/has to be a directory there/);
    expect(message).toMatch(/Remove it \((rm|rmdir) /);
    expect(message).not.toMatch(/removed its cache entry twice/);
    expect(message).not.toMatch(/EEXIST|ELOOP|ENOTDIR/);
    // the obstacle is left as it was, and the download cached nothing
    expect(readdirSync(dirname(entry())).filter((name) => name.includes('.partial-'))).toEqual([]);

    return message;
  }

  it('should name a file at the entry path and how to remove it', async () => {
    mkdirSync(dirname(entry()), { recursive: true });
    writeFileSync(entry(), 'not a runtime');

    const message = refusal(await resolve('node', VERSION, TARGET).catch((error: Error) => error));

    expect(message).toMatch(/is a file,/);
    // on Windows the hint for a file names `del`
    if (process.platform === 'win32') {
      expect(message).toMatch(/, or del /);
    }
    expect(lstatSync(entry()).isFile()).toBe(true);
    expect(readFileSync(entry(), 'utf-8')).toBe('not a runtime');
  });

  // a link to a file, a link through a file, and a link to itself need a privilege on Windows that
  // a directory junction does not. A junction is a directory link, which `mkdir` accepts, so it is
  // not a stand-in for any of the three: the first two point at a file, and a junction to itself
  // would be a directory. All three skip there. The file above runs everywhere, and on Windows it
  // checks that the hint names `del`
  it.skipIf(process.platform === 'win32')(
    'should name a link to a file at the entry path and how to remove it',
    async () => {
      const target = join(box, 'real-file');

      mkdirSync(dirname(entry()), { recursive: true });
      writeFileSync(target, 'kept');
      symlinkSync(target, entry());

      const message = refusal(
        await resolve('node', VERSION, TARGET).catch((error: Error) => error)
      );

      expect(message).toMatch(/is a link to /);
      expect(message).toContain(target);
      expect(lstatSync(entry()).isSymbolicLink()).toBe(true);
      expect(readFileSync(target, 'utf-8')).toBe('kept');
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should name a link through a file at the entry path and how to remove it',
    async () => {
      const file = join(box, 'real-file');
      const target = join(file, 'x');

      mkdirSync(dirname(entry()), { recursive: true });
      writeFileSync(file, 'kept');
      symlinkSync(target, entry());

      const message = refusal(
        await resolve('node', VERSION, TARGET).catch((error: Error) => error)
      );

      expect(message).toMatch(/is a link to /);
      expect(message).toContain(target);
      expect(lstatSync(entry()).isSymbolicLink()).toBe(true);
      expect(readFileSync(file, 'utf-8')).toBe('kept');
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should name a link to itself at the entry path and how to remove it',
    async () => {
      mkdirSync(dirname(entry()), { recursive: true });
      symlinkSync(entry(), entry());

      const message = refusal(
        await resolve('node', VERSION, TARGET).catch((error: Error) => error)
      );

      expect(message).toContain(`is a link to ${entry()}`);
      expect(lstatSync(entry()).isSymbolicLink()).toBe(true);
    }
  );
});

describe('a cache path the removal command has to quote (SIG-1192)', { timeout: BASH_TEST }, () => {
  beforeEach(() => {
    seam.root = undefined;
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    seam.renaming = undefined;
    origin();
  });

  afterEach(() => {
    seam.root = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /**
   * The commands the hint tells the reader to paste: `rm <path>`, or on Windows `rmdir <path>` and
   * `del <path>`. The English around the second is not part of the command.
   */
  function removalCommands(message: string): string[] {
    const held = /Remove it \((.*)\) and run it again\./.exec(message);

    if (held?.[1] === undefined) {
      throw new Error(`no removal command in:\n${message}`);
    }

    const hint = held[1];
    const clause = hint.indexOf(', or del ');

    if (clause === -1) {
      return [hint];
    }

    return [hint.slice(0, clause), hint.slice(clause + ', or '.length).replace(/ for a file$/, '')];
  }

  /**
   * The path a shell passes when the printed command is pasted into it.
   *
   * A string compare against the quotes `word()` writes cannot see a quoting a shell still
   * expands. A shell that is not installed answers nothing; one that ran and failed throws.
   */
  function shellArgument(command: string, shell: string): string | undefined {
    const script = [
      `rm() { printf '%s\\n' "$1"; }`,
      `rmdir() { printf '%s\\n' "$1"; }`,
      `del() { printf '%s\\n' "$1"; }`,
      command,
    ].join('\n');
    const args = ['-c', script];
    const out = spawnBashSync(shell, args, { timeout: BASH_BOUND });

    if ((out.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
      return undefined;
    }

    if (out.error !== undefined || out.status !== 0) {
      throw bashError(shell, args, out);
    }

    return out.stdout.replace(/\n$/, '');
  }

  /** A file at an entry whose path holds `segment`, and the refusal `resolve()` prints. */
  async function blocked(segment: string): Promise<string> {
    seam.root = join(tempDir('sigil-quote-'), segment);
    mkdirSync(dirname(entry()), { recursive: true });
    writeFileSync(entry(), 'not a runtime');

    const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

    expect(failure).toBeInstanceOf(CLIError);
    expect((failure as Error).message).toContain(entry());
    expect(lstatSync(entry()).isFile()).toBe(true);

    return (failure as Error).message;
  }

  /**
   * The printed command has to come back from the shell as the path it names.
   *
   * `$` and a backtick expand inside the double quotes the hint used to print, and a `"` ends
   * them, so each of the three is its own path. zsh as well as bash: both expand those, and zsh
   * is the shell a diagnostic is pasted into by default where it is installed.
   */
  function pins(message: string, path: string): void {
    for (const command of removalCommands(message)) {
      const bash = shellArgument(command, 'bash');

      if (bash !== undefined) {
        expect(bash).toBe(path);
      }

      const zsh = shellArgument(command, 'zsh');

      if (zsh !== undefined) {
        expect(zsh).toBe(path);
      }

      // where neither shell is installed, the spelling is what still pins the quotes
      expect(command).toContain(`'${path}'`);
    }
  }

  // `$HOME` and `echo` are the expansions a broken quoting would perform. The payload is `echo`,
  // so a quoting that still expands runs nothing else.
  it.each([
    ['$', 'hold$HOME'],
    ['a backtick', 'hold`echo PWNED`'],
  ])('should quote a cache path holding %s', async (_label, segment) => {
    const message = await blocked(segment);

    pins(message, entry());
  });

  // a file name cannot hold `"` on Windows, so this case is the platforms that can make one
  it.skipIf(process.platform === 'win32')(
    'should quote a cache path holding a double quote',
    async () => {
      const message = await blocked('hold"quote');

      pins(message, entry());
    }
  );

  // an ordinary temp path is slashes, dots and hyphens, which is `word()`'s plain word. On
  // Windows the same entry holds backslashes, so the bare form is a POSIX claim
  it.skipIf(process.platform === 'win32')(
    'should leave a cache path that is one plain word bare',
    async () => {
      mkdirSync(dirname(entry()), { recursive: true });
      writeFileSync(entry(), 'not a runtime');

      const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect(failure).toBeInstanceOf(CLIError);
      expect((failure as Error).message).toContain(`Remove it (rm ${entry()}) and run it again.`);
    }
  );
});

describe('the removal command on Windows (SIG-1192)', () => {
  const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform') as PropertyDescriptor;

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { ...origPlatform, value: 'win32' });
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', origPlatform);
  });

  // string assertions, because this machine has no `cmd.exe` and no `pwsh` to paste into.
  // `word()` single-quotes every one of these (a backslash is not a plain word), which `cmd.exe`
  // reads as part of the name. Double quotes are what both Windows shells read for a plain path,
  // a space, an apostrophe, `&`, `^` and a lone `%`. `$`, a backtick and U+201C, U+201D or U+201E
  // are a PowerShell single-quoted string: the first two expand in double quotes, and each of the
  // three ends one. `%NAME%` for a set variable still expands in `cmd.exe` inside the double
  // quotes. A lone `%` is the case this table pins: there is no spelling both shells read for
  // `%NAME%`
  const plain = String.raw`C:\Users\chris\AppData\Local\sigil\runtimes\node\22.19.0`;
  const spaced = String.raw`C:\Users\Chris Smith\AppData\Local\sigil\runtimes\node\22.19.0`;
  const apostrophe = String.raw`C:\Users\O'Brien\AppData\Local\sigil\runtimes\node\22.19.0`;
  const dollar = String.raw`C:\Users\foo$HOME\AppData\Local\sigil\runtimes\node\22.19.0`;
  const ticked = 'C:\\Users\\foo`bar`\\AppData\\Local\\sigil\\runtimes\\node\\22.19.0';
  const both = String.raw`C:\Users\O'Brien\$HOME\AppData\Local\sigil\runtimes\node\22.19.0`;
  const ampersand = String.raw`C:\Users\a&b\AppData\Local\sigil\runtimes\node\22.19.0`;
  const caret = String.raw`C:\Users\a^b\AppData\Local\sigil\runtimes\node\22.19.0`;
  const percent = String.raw`C:\Users\a%b\AppData\Local\sigil\runtimes\node\22.19.0`;
  // U+2019 is a single quote to PowerShell and stays literal inside double quotes
  const curlyApostrophe = 'C:\\Users\\O\u2019Brien\\AppData\\Local\\sigil\\runtimes\\node\\22.19.0';
  const leftDouble = 'C:\\Users\\a\u201cb\\AppData\\Local\\sigil\\runtimes\\node\\22.19.0';
  const rightDouble = 'C:\\Users\\a\u201db\\AppData\\Local\\sigil\\runtimes\\node\\22.19.0';
  const lowDouble = 'C:\\Users\\a\u201eb\\AppData\\Local\\sigil\\runtimes\\node\\22.19.0';
  // `$` sends this to the single-quoted branch, where each of U+2018 through U+201B is doubled
  const smartSingles =
    'C:\\Users\\\u2018a\u2019b\u201ac\u201b\\$HOME\\AppData\\Local\\sigil\\runtimes\\node\\22.19.0';

  it.each([
    ['a plain path', plain, `"${plain}"`],
    ['a space', spaced, `"${spaced}"`],
    ['an apostrophe', apostrophe, `"${apostrophe}"`],
    ['a dollar', dollar, `'${dollar}'`],
    ['a backtick', ticked, `'${ticked}'`],
    // PowerShell doubles `'`, which is not bash's `'\''`. A dollar alone cannot see that
    [
      'a dollar beside an apostrophe',
      both,
      String.raw`'C:\Users\O''Brien\$HOME\AppData\Local\sigil\runtimes\node\22.19.0'`,
    ],
    // `&` and `^` are literal inside double quotes in both shells. A lone `%` is too.
    // Escaping any of the three fails these rows
    ['an ampersand', ampersand, `"${ampersand}"`],
    ['a caret', caret, `"${caret}"`],
    ['a lone percent', percent, `"${percent}"`],
    ['a typographic apostrophe', curlyApostrophe, `"${curlyApostrophe}"`],
    // U+201C, U+201D and U+201E each end a PowerShell double-quoted string
    ['a left double quotation mark', leftDouble, `'${leftDouble}'`],
    ['a right double quotation mark', rightDouble, `'${rightDouble}'`],
    ['a low-9 double quotation mark', lowDouble, `'${lowDouble}'`],
    [
      'a dollar beside typographic single quotes',
      smartSingles,
      "'C:\\Users\\\u2018\u2018a\u2019\u2019b\u201a\u201ac\u201b\u201b\\$HOME\\" +
        "AppData\\Local\\sigil\\runtimes\\node\\22.19.0'",
    ],
  ])('should quote a Windows cache path with %s', (_label, path, quoted) => {
    expect(removeHint(path)).toBe(`rmdir ${quoted}, or del ${quoted} for a file`);
  });
});
