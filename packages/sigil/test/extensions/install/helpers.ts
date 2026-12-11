import type { Member } from '../../tar.js';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { vi } from 'vitest';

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

  // the user's own `.npmrc` is read too (SIG-1019), and a test never reads the
  // developer's: this names a file that is not there. A test that wants one
  // stubs `NPM_CONFIG_USERCONFIG` over it
  vi.stubEnv('NPM_CONFIG_USERCONFIG', join(tmpdir(), 'sigil-test-no-npmrc', '.npmrc'));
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
