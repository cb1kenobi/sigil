// spec: https://specifications.freedesktop.org/basedir-spec/basedir-spec-latest.html

import { homedir, tmpdir } from 'node:os';
import nodePath, { delimiter, isAbsolute, join, normalize } from 'node:path';

const paths = {
  darwin: {
    cache: '~/Library/Caches',
    config: '~/Library/Preferences',
    data: '~/Library/Application Support',
    state: '~/Library/state',
  },
  linux: {
    cache: '~/.cache',
    config: '~/.config',
    data: '~/.local/share',
    state: '~/.local/state',
  },
  win32: {
    cache: ['%LOCALAPPDATA%', '~/AppData/Local'],
    config: '~\\.config',
    data: ['%APPDATA%', '~/AppData/Roaming'],
    state: ['%LOCALAPPDATA%', '~/AppData/Local'],
  },
} as const;

let _cache: string | undefined;
let _config: string | undefined;
let _configDirs: string[] | undefined;
let _data: string | undefined;
let _dataDirs: string[] | undefined;
let _home: string | undefined;
let _state: string | undefined;
let _tmp: string | undefined;

/**
 * The user's cache directory, which is `XDG_CACHE_HOME` or the platform's own, with any segments
 * joined onto it.
 */
export function cache(...paths: string[]): string | undefined {
  if (!_cache) {
    _cache = resolvePath('XDG_CACHE_HOME', 'cache');
  }
  return _cache && paths ? join(_cache, ...paths) : _cache;
}

/**
 * The user's config directory: `XDG_CONFIG_HOME`, or the platform's own.
 *
 * Named for the variable it reads rather than called `config()`, which is what
 * it was. `@ttylabs/sigil/config` is a module about config *files*, and
 * `paths.config()` beside it is a prose collision rather than a code one -- two
 * things called the same word, one of which is a directory and the other a
 * layered merge. Renamed rather than explained, and renamed to the spelling
 * that makes the pair below obvious: this reads `XDG_CONFIG_HOME` and
 * `configDirs()` reads `XDG_CONFIG_DIRS`, so each function is named for its own
 * variable.
 */
export function configHome(...paths: string[]): string | undefined {
  if (!_config) {
    _config = resolvePath('XDG_CONFIG_HOME', 'config');
  }
  return _config && paths ? join(_config, ...paths) : _config;
}

/**
 * The config search path, which is `configHome()` first and then each directory of
 * `XDG_CONFIG_DIRS`.
 */
export function configDirs(): string[] | undefined {
  if (!_configDirs) {
    _configDirs = combinePaths(configHome(), splitDirs(process.env.XDG_CONFIG_DIRS));
  }
  return _configDirs;
}

/**
 * The user's data directory, which is `XDG_DATA_HOME` or the platform's own, with any segments
 * joined onto it.
 */
export function data(...paths: string[]): string | undefined {
  if (!_data) {
    _data = resolvePath('XDG_DATA_HOME', 'data');
  }
  return _data && paths ? join(_data, ...paths) : _data;
}

/** The data search path, which is `data()` first and then each directory of `XDG_DATA_DIRS`. */
export function dataDirs(): string[] | undefined {
  if (!_dataDirs) {
    _dataDirs = combinePaths(
      // `data()`, not `configHome()`: copied from `configDirs()` above, this put
      // the config home at the head of the data search path
      data(),
      splitDirs(process.env.XDG_DATA_DIRS)
    );
  }
  return _dataDirs;
}

const homeDirRegExp = /^~([\\|/].*)?$/;
const winEnvVarRegExp = /(%([^%]*)%)/g;

/**
 * Resolves a path into an absolute path.
 *
 * @param segments - The path segments to join and resolvePath.
 * @returns the expanded path.
 */
export function expand(...segments: string[]): string {
  const dir = home();
  if (dir) {
    // a `~` with no home to put over it stays a `~`, which `baseDir()` then
    // refuses the way it refuses any other relative path. An empty home used
    // to reach this as `'.'` -- see `home()` -- so `expand('~')` answered with
    // the working directory, which is a real path and therefore the one
    // failure the caller cannot see
    segments[0] = segments[0].replace(homeDirRegExp, `${dir}$1`);
  }

  if (process.platform === 'win32') {
    return normalize(
      join(...segments).replace(winEnvVarRegExp, (s, m, n) => {
        return process.env[n] || m;
      })
    );
  }

  return normalize(join(...segments));
}

/** The user's home directory, with any segments joined onto it. */
export function home(...paths: string[]): string | undefined {
  if (!_home) {
    _home = homedir();
  }
  // `paths.length`, not `paths`: an array is always truthy, so a bare `home()`
  // went through `join()` and there was no way back out of it. `join('')` is
  // `'.'`, so a home the platform could not name came back as the working
  // directory, and `expand()` had no falsy value to leave a `~` alone over
  return paths.length ? join(_home, ...paths) : _home;
}

/**
 * The user's runtime directory, `XDG_RUNTIME_DIR`, which has no platform fallback and so is
 * `undefined` where it is unset.
 */
export function runtime(...paths: string[]): string | undefined {
  const dir = resolvePath('XDG_RUNTIME_DIR');
  return dir && paths ? join(dir, ...paths) : dir;
}

/**
 * The user's state directory, which is `XDG_STATE_HOME` or the platform's own, with any segments
 * joined onto it.
 */
export function state(...paths: string[]): string | undefined {
  if (!_state) {
    _state = resolvePath('XDG_STATE_HOME', 'state');
  }
  return _state && paths ? join(_state, ...paths) : _state;
}

/** The operating system's temporary directory, with any segments joined onto it. */
export function tmp(...paths: string[]): string | undefined {
  if (!_tmp) {
    _tmp = tmpdir();
  }
  return _tmp && paths ? join(_tmp, ...paths) : _tmp;
}

function combinePaths(
  primary: string | undefined,
  additional: (string | undefined)[] | undefined
): string[] | undefined {
  const paths = new Set<string>();
  if (primary) {
    paths.add(primary);
  }

  if (additional) {
    for (const path of additional) {
      if (path) {
        paths.add(path);
      }
    }
  }

  return Array.from(paths);
}

function resolvePath(env: string, type?: string) {
  return baseDir(process.env[env]) ?? (type && resolveTypePath(type));
}

/**
 * Reads one candidate base directory -- an XDG environment variable, a segment
 * of one of the `_DIRS` lists, or an entry from the table above -- and answers
 * with it only if it survives.
 *
 * The spec says a base directory must be absolute and that a relative one is to
 * be ignored, so `XDG_CACHE_HOME=./.cache` falls back instead of putting a
 * cache in whatever directory the app was started from. `~` is expanded before
 * that is asked, which is what makes the whole module agree on one spelling:
 * the table's own entries are written `~/...`, `XDG_CONFIG_DIRS` has always
 * expanded its segments, and only the environment variables read here were
 * taken literally -- so `XDG_CACHE_HOME=~/.cache` reached `mkdir` as a
 * directory named `~`, which is the defect the table entries were fixed for one
 * round earlier.
 *
 * The absoluteness is `node:path`'s, so it is the running platform's: a
 * drive-relative `C:foo` is not absolute on Windows and neither is a bare
 * `C:\foo` anywhere else, and each is right for the platform it is asked on.
 *
 * Exported because it has a second reader, which is what this file's own
 * entries keep insisting on: `src/completion/installer.ts` reads
 * `XDG_DATA_HOME` and `ZDOTDIR` and needs this rule rather than a three-line
 * copy of it -- the rule being the XDG spec's for *any* base directory rather
 * than anything about caches or configs. It deliberately does **not** fall back
 * to the platform table, which is `resolvePath()`'s half: a caller that wants
 * "the data directory" wants `data()`, and a caller that wants "this variable,
 * read properly" wants this.
 *
 * @param value - The variable's value, or nothing where it is unset.
 * @returns The directory, or nothing where the value named none that counts.
 */
export function baseDir(value: string | undefined): string | undefined {
  // a missing, empty, or whitespace-only value is one nobody configured, and
  // none of them is absolute -- the blank ones fall out of `isAbsolute()`
  // rather than being trimmed, since leading whitespace in a real path is the
  // caller's
  if (!value) {
    return;
  }

  const dir = expand(value);
  return isAbsolute(dir) ? dir : undefined;
}

/**
 * Splits an `XDG_*_DIRS` value into the base directories it names.
 *
 * An empty segment -- `XDG_CONFIG_DIRS=:/etc/xdg`, or a list written with a
 * trailing separator -- is a hole in the list rather than a directory, and
 * `expand('')` is `'.'`: truthy, so `combinePaths()` could not tell it from a
 * real entry and the working directory joined the config search path.
 */
function splitDirs(value: string | undefined): (string | undefined)[] | undefined {
  return value?.split(delimiter).map((dir) => baseDir(dir));
}

/** One platform's base directories: a path, or the candidates to try in order. */
type Dirs = Readonly<Record<string, string | readonly string[]>>;

function resolveTypePath(type: string) {
  // every platform that is not Windows or macOS follows the XDG spec this file
  // is written from, so Linux is what they get rather than a crash: the table
  // has three keys and `process.platform` has nine values, and `paths.freebsd`
  // is `undefined`, so indexing it threw
  const platforms: Readonly<Partial<Record<string, Dirs>>> = paths;
  const forPlatform: Dirs = platforms[process.platform] ?? paths.linux;
  const dirs = forPlatform[type];

  if (typeof dirs === 'object') {
    // a candidate that does not expand is not a candidate. `expand()` leaves
    // `%LOCALAPPDATA%` as it found it when the variable is unset, and the
    // literal is truthy -- so the array stopped at its first entry and
    // `~/AppData/Local`, the fallback the array exists for, was unreachable
    for (const dir of dirs) {
      const path = baseDir(dir);
      if (path) {
        return path;
      }
    }
    return;
  }

  // the string entries are `~`-relative too. Only the win32 array fallbacks
  // were expanded, so `cache()` on macOS and Linux answered with a literal
  // `'~/Library/Caches'` -- not a path anything can open, and one that
  // `mkdirSync` turns into a directory named `~` in the working directory
  return dirs && baseDir(dirs);
}

/** The part of `node:path` that `isInside()` reads, so a caller can ask with the other platform's. */
export type InsideRules = Pick<typeof nodePath, 'isAbsolute' | 'relative' | 'resolve' | 'sep'>;

/**
 * Whether a path lies strictly inside a directory, by path arithmetic alone.
 *
 * The one definition of a question that was written out in several places --
 * `sigil build`'s bundle unwind, runtime cache and clean guard, the extension
 * installer's archive reader and link guard, `sigil reference`'s publish
 * warning and the file picker's confinement -- and each copy answered for a
 * directory asked about itself, and for a child called `..foo`, in its own way.
 * It is for input that came from somebody else's data, where a `..` is how a
 * write lands outside the directory it was meant for.
 *
 * **Strictly** inside: the directory is not inside itself, because most callers
 * ask about a file or a subdirectory below it. A caller that wants the directory
 * counted too says so beside the call, by comparing the two itself rather than
 * through a second path rule here.
 *
 * Asked of `relative()` rather than of a string prefix. A prefix needs a
 * separator appended, so that `dist-old` is not read as inside `dist`, and the
 * root is the one directory `resolve()` already ends in one. A prefix is also
 * case-sensitive where Windows is not, so `c:\users\me\app\x` was outside
 * `C:\Users\me\app`; `win32.relative()` compares the way that filesystem does.
 * What `relative()` answers is the way down from `dir` to `target`, and `target`
 * is inside when that is not empty (the directory itself), does not climb
 * (`..` as a whole segment, so a child called `..foo` is a child), and is not
 * absolute (another drive).
 *
 * Lexical rather than through `realpath`: a symlink somebody put inside the
 * directory is a layout they chose, and what this guards against is a path that
 * *says* it goes elsewhere.
 *
 * The path module is a parameter so both platforms' semantics can be asked on
 * one machine; everything that is not a test takes the host's.
 *
 * @param dir - The directory.
 * @param target - The path, relative to the working directory or absolute.
 * @param path - The path semantics to ask with.
 * @returns Whether `target` resolves to something under `dir`.
 */
export function isInside(dir: string, target: string, path: InsideRules = nodePath): boolean {
  const rel = path.relative(path.resolve(dir), path.resolve(target));

  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}
