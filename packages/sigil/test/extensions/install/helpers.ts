import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { vi } from 'vitest';

/** One thing to write into a test archive. */
export interface Member {
  /** File bytes, or a link's target. */
  readonly data?: string | Buffer;
  /** Written as the pax `path` record, so the name is not the header's own 100 bytes. */
  readonly long?: 'gnu' | 'pax';
  readonly mode?: number;
  readonly path: string;
  /** The ustar type flag. */
  readonly type?: '0' | '1' | '2' | '3' | '5' | '6' | 'S';
}

function octal(value: number, width: number): string {
  return `${value.toString(8).padStart(width - 1, '0')}\0`;
}

/** One 512-byte ustar header and what follows it, padded. */
function block(name: string, type: string, data: Buffer, mode: number, link = ''): Buffer {
  const header = Buffer.alloc(512);

  header.write(name.slice(0, 100), 0, 'utf8');
  header.write(octal(mode, 8), 100, 'latin1');
  header.write(octal(0, 8), 108, 'latin1');
  header.write(octal(0, 8), 116, 'latin1');
  header.write(octal(data.length, 12), 124, 'latin1');
  header.write(octal(0, 12), 136, 'latin1');
  header.write('        ', 148, 'latin1');
  header.write(type, 156, 'latin1');
  header.write(link, 157, 'utf8');
  header.write('ustar\0', 257, 'latin1');
  header.write('00', 263, 'latin1');

  const sum = header.reduce((total, byte) => total + byte, 0);

  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');

  return Buffer.concat([header, data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}

/** A pax record: its length counts the digits it starts with. */
function pax(key: string, value: string): Buffer {
  const rest = Buffer.from(` ${key}=${value}\n`);
  let length = rest.length + 1;

  while (String(length).length + rest.length !== length) {
    length = String(length).length + rest.length;
  }

  return Buffer.concat([Buffer.from(String(length)), rest]);
}

/** A tar archive, uncompressed. */
export function tar(members: readonly Member[]): Buffer {
  const parts: Buffer[] = [];

  for (const member of members) {
    const type = member.type ?? (member.path.endsWith('/') ? '5' : '0');
    const data = member.data === undefined ? Buffer.alloc(0) : Buffer.from(member.data);
    const isLink = type === '1' || type === '2';

    if (member.long === 'pax') {
      parts.push(block('PaxHeader', 'x', pax('path', member.path), 0o644));
    } else if (member.long === 'gnu') {
      parts.push(block('././@LongLink', 'L', Buffer.from(`${member.path}\0`), 0o644));
    }

    parts.push(
      block(
        member.long ? member.path.slice(0, 50) : member.path,
        type,
        isLink || type === '5' ? Buffer.alloc(0) : data,
        member.mode ?? (type === '5' ? 0o755 : 0o644),
        isLink ? String(member.data ?? '') : ''
      )
    );
  }

  return Buffer.concat([...parts, Buffer.alloc(1024)]);
}

/** A `.tgz`. */
export function tgz(members: readonly Member[]): Buffer {
  return gzipSync(tar(members));
}

/** What a package is, in the fields the installer reads. */
export type Manifest = Record<string, unknown>;

/** The members of an npm-shaped tarball: everything under `package/`, as `npm pack` writes it. */
export function pkg(
  manifest: Manifest,
  files: Record<string, string | Buffer> = {},
  prefix = 'package/'
): Member[] {
  return [
    { path: `${prefix}package.json`, data: JSON.stringify(manifest) },
    ...Object.entries(files).map(([path, data]) => ({ data, path: `${prefix}${path}` })),
  ];
}

/** A sigil extension's files, which is a manifest and the module it names. */
export function sigilPkg(name: string, version?: string, extra: Manifest = {}): Member[] {
  return pkg(
    {
      name,
      ...(version === undefined ? {} : { version }),
      sigil: { extension: './dist/extension.mjs' },
      ...extra,
    },
    { 'dist/extension.mjs': 'export default { desc: "an extension" };\n' }
  );
}

/** The SRI string for some bytes. */
export function sri(bytes: Buffer, algorithm: 'sha256' | 'sha384' | 'sha512' = 'sha512'): string {
  return `${algorithm}-${createHash(algorithm).update(bytes).digest('base64')}`;
}

/**
 * A reader for what the installer wrote, **independent of the one in `src/`**.
 *
 * It lists the directory and parses each `extension.json` itself, which is what
 * `installedExtensions()` does -- so a test that reads records through this is a
 * test of the format and not of the installer agreeing with itself. The first
 * install test also asks `installedExtensions()` itself, which is the reader that
 * matters.
 */
export function readRecords(dir: string): Record<string, Record<string, unknown>> {
  const found: Record<string, Record<string, unknown>> = {};

  for (const mount of readdirSync(dir)) {
    const file = join(dir, mount, 'extension.json');

    if (existsSync(file)) {
      found[mount] = JSON.parse(readFileSync(file, 'utf-8'));
    }
  }

  return found;
}

/** A `Response` the way `fetch` would answer with these bytes. */
export function answer(
  body: Buffer | string,
  init: ResponseInit & { url?: string } = {}
): Response {
  const response = new Response(body, init);

  if (init.url) {
    Object.defineProperty(response, 'url', { value: init.url });
  }

  return response;
}

/**
 * Takes every `npm_config_*` variable out of the environment, until
 * `vi.unstubAllEnvs()`.
 *
 * A variable set in a shell, or exported by `npm run`, is read by an install
 * (SIG-1005), so a test that asserts the address of the default registry has to
 * start from none.
 */
export function withoutNpmConfig(): void {
  for (const key of Object.keys(process.env)) {
    if (/^npm_config_/i.test(key)) {
      vi.stubEnv(key, undefined);
    }
  }
}

/**
 * Writes a script the test is about to run, without this process ever holding the file
 * open for writing: `packages/cli/test/executable.ts`'s `writeExecutable()`, which is
 * why (SIG-482, `ETXTBSY` on Linux), and which is not imported because it is another
 * package's test helper and is imported there with a `.ts` extension this package's
 * tsconfig refuses. The mode is set by the shell for the same reason.
 */
export function writeStub(path: string, contents: string): void {
  const wrote = spawnSync('/bin/sh', ['-c', 'cat > "$1" && chmod 755 "$1"', 'sh', path], {
    encoding: 'utf-8',
    input: contents,
  });

  if (wrote.status !== 0) {
    throw new Error(`Could not write ${path}: ${wrote.stderr}`);
  }
}

/** Runs `git` in a repository, with an identity and nothing from the machine's own config. */
export function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args],
    {
      cwd,
      encoding: 'utf-8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: '', GIT_CONFIG_NOSYSTEM: '1' },
    }
  ).trim();
}

/** A repository with a first commit, and its `file:` address the way a source spells it. */
export function repositoryIn(
  box: string,
  name: string,
  files: Record<string, string>
): { address: string; at: string; first: string } {
  const at = join(box, name);

  mkdirSync(at, { recursive: true });
  git(at, 'init', '--quiet');
  git(at, 'symbolic-ref', 'HEAD', 'refs/heads/main');

  return { address: `git+${pathToFileURL(at).href}`, at, first: commit(at, files, 'first') };
}

/** Writes files, commits them, and answers the commit. */
export function commit(at: string, files: Record<string, string>, message: string): string {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(at, path)), { recursive: true });
    writeFileSync(join(at, path), data);
  }

  git(at, 'add', '--all');
  git(at, 'commit', '--quiet', '--message', message);

  return git(at, 'rev-parse', 'HEAD');
}

/** A built sigil extension's files, as a repository that commits its output holds them. */
export function built(name: string, version: string): Record<string, string> {
  return {
    'dist/extension.mjs': 'export default { desc: "an extension" };\n',
    'package.json': JSON.stringify({
      name,
      sigil: { extension: './dist/extension.mjs' },
      version,
    }),
  };
}
