import { installedExtensions } from '../../../src/extensions/index.js';
import { extensionsCommand, installExtension } from '../../../src/extensions/install/index.js';
import { recordedRegistry, registryFor } from '../../../src/extensions/install/registry.js';
import { readRecord } from '../../../src/extensions/install/store.js';
import type { ExtensionRecord } from '../../../src/extensions/record.js';
import { runCommand } from '../../../src/testing/command.js';
import { CLIError } from '../../../src/util/cli-error.js';
import { tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { answer, readRecords, sigilPkg, sri, withoutNpmConfig } from './helpers.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A record remembers the registry it was resolved from (SIG-1021). Every request is
 * a stub, and no test reads the developer's own `.npmrc`: `withoutNpmConfig()`
 * points the user file at one that is not there.
 */

const TOKEN = 'npm_s3cr3t-T0KEN-value';
const bytes = tgz(sigilPkg('thing', '1.0.0'));

let box: string;
let dir: string;
let calls: { authorization: string | undefined; url: string }[];

beforeEach(() => {
  box = tempDir('sigil-ext-record-registry-');
  dir = join(box, 'extensions');
  calls = [];
  withoutNpmConfig();
});

afterEach(() => {
  expect(process.exitCode, 'a run left an exit code on the worker').toBeUndefined();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** A project directory: a `package.json` and the `.npmrc` it is given. */
function project(npmrc: string): string {
  const root = tempDir('sigil-record-registry-project-');

  writeFileSync(join(root, 'package.json'), '{}');
  writeFileSync(join(root, '.npmrc'), npmrc);

  return root;
}

/** Answers every registry a test names as `<registry>/thing`, with tarballs beside it. */
function serve(...registries: string[]): void {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({
      authorization: new Headers(init?.headers).get('authorization') ?? undefined,
      url,
    });

    for (const registry of registries) {
      if (url === `${registry}/thing`) {
        return answer(
          JSON.stringify({
            'dist-tags': { latest: '1.0.0' },
            versions: {
              '1.0.0': { dist: { integrity: sri(bytes), tarball: `${registry}/thing/-/t.tgz` } },
            },
          })
        );
      }

      if (url === `${registry}/thing/-/t.tgz`) {
        return answer(bytes);
      }
    }

    return answer('not found', { status: 404 });
  });
}

/** The `source` the one install under `dir` recorded, read by a reader that is not the installer's. */
function recordedSource(): Record<string, unknown> {
  return readRecords(dir).thing!.source as Record<string, unknown>;
}

/** Runs `host extensions <argv>`. */
function run(...argv: string[]): ReturnType<typeof runCommand> {
  return runCommand({
    argv: ['extensions', ...argv],
    schema: { commands: { extensions: extensionsCommand({ dir }) }, name: 'host' },
  });
}

/** Rewrites the one record under `dir`. */
function edit(change: (record: Record<string, any>) => void): void {
  const file = join(dir, 'thing', 'extension.json');
  const record = JSON.parse(readFileSync(file, 'utf-8')) as Record<string, any>;

  change(record);
  writeFileSync(file, JSON.stringify(record));
}

describe('the registry a record keeps', () => {
  it("should be npm's own when nothing else was configured", async () => {
    serve('https://registry.npmjs.org');
    await installExtension('thing', { dir });

    expect(recordedSource()).toEqual({
      integrity: sri(bytes),
      registry: 'https://registry.npmjs.org',
      spec: 'thing',
      type: 'npm',
    });
  });

  it('should be the registry option, without its trailing slash', async () => {
    serve('https://acme.test/npm');
    await installExtension('thing', { dir, registry: 'https://acme.test/npm/' });

    expect(recordedSource().registry).toBe('https://acme.test/npm');
  });

  it('should be the registry the environment named, or a .npmrc did', async () => {
    serve('https://env.test', 'https://file.test/npm');
    vi.stubEnv('npm_config_registry', 'https://env.test');
    await installExtension('thing', { dir });

    expect(recordedSource().registry).toBe('https://env.test');

    vi.stubEnv('npm_config_registry', undefined);
    await installExtension('thing', {
      cwd: project('registry=https://file.test/npm/\n'),
      dir,
      force: true,
    });

    expect(recordedSource().registry).toBe('https://file.test/npm');
  });

  it('should be where the package was resolved, not what a scope said about another one', async () => {
    serve('https://scoped.test', 'https://registry.npmjs.org');
    vi.stubEnv('npm_config_@acme:registry', 'https://scoped.test');
    await installExtension('thing', { dir });

    expect(recordedSource().registry).toBe('https://registry.npmjs.org');
  });

  it('should never hold a token, though the install sent one', async () => {
    serve('https://acme.test/npm');
    await installExtension('thing', {
      cwd: project(`registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n`),
      dir,
    });

    expect(calls.map((call) => call.authorization)).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`]);
    expect(readFileSync(join(dir, 'thing', 'extension.json'), 'utf-8')).not.toContain(TOKEN);
  });

  it('should be read back by the mount, which has no use for it', async () => {
    serve('https://acme.test/npm');
    await installExtension('thing', { dir, registry: 'https://acme.test/npm' });

    expect(Object.keys(installedExtensions(dir))).toEqual(['thing']);
  });
});

describe('recordedRegistry()', () => {
  it('should accept what an install records, and an install refuses what would not be accepted', async () => {
    for (const registry of ['https://Acme.test:443/npm//', 'https://xn--bcher-kva.test/a']) {
      const record = await installedFrom(registry);

      expect(recordedRegistry(record), registry).toBe(recordedSource().registry);
    }

    // outside what a path may hold: refused the same way whatever the running node would have
    // done to them, since the record is read by whichever node runs next
    for (const registry of ['https://acme.test/npm/\u00fc', 'https://acme.test/a{b}']) {
      await expect(installExtension('thing', { dir, registry }), registry).rejects.toThrow(
        /percent-encode/
      );
    }
  });

  it('should refuse every character outside a path, on every node, as one rule', () => {
    // `^` and `|` are the ones node 22 leaves alone and 24 does not, or the reverse
    for (const path of ['a^b', 'a|b', 'a{b}', 'a`b', 'a"b', 'a<b>', '\u00fc', 'a\\b']) {
      expect(() => registryFor('thing', `https://acme.test/${path}`), path).toThrow(
        /percent-encode/
      );
    }

    // and what is a path character is not refused
    for (const path of ['npm', "a-b_c.d~e!f$g&h'i(j)k*l+m,n;o=p:q@r", 'a//b']) {
      expect(registryFor('thing', `https://acme.test/${path}`), path).toBe(
        `https://acme.test/${path}`
      );
    }
  });

  it('should refuse a record holding a path character node 22 wrote raw, so that a record reads the same on every node (the cross-version case)', () => {
    const record: ExtensionRecord = {
      format: 1,
      kind: 'sigil',
      linked: false,
      name: 'thing',
      path: '1.0.0',
      source: {
        integrity: 'sha512-x',
        registry: 'https://acme.test/a^b',
        spec: 'thing',
        type: 'npm',
      },
      version: '1.0.0',
    };

    expect(() => recordedRegistry(record)).toThrow(/percent-encode/);
  });

  /** Installs `thing` from `registry`, and answers its record. */
  async function installedFrom(registry: string): Promise<ExtensionRecord> {
    serve(new URL(registry).origin + new URL(registry).pathname.replace(/\/+$/, ''));

    return (await installExtension('thing', { dir, force: true, registry })).record;
  }

  async function installed(registry?: string): Promise<ExtensionRecord> {
    serve('https://acme.test/npm', 'https://registry.npmjs.org');

    return (await installExtension('thing', { dir, ...(registry ? { registry } : {}) })).record;
  }

  it('should return the registry the record was resolved from', async () => {
    expect(recordedRegistry(await installed('https://acme.test/npm'))).toBe(
      'https://acme.test/npm'
    );
    expect(recordedRegistry(await installed())).toBe('https://registry.npmjs.org');
  });

  it('should have nothing to say for a record an older installer wrote', async () => {
    const record = await installed('https://acme.test/npm');
    const { source } = record;

    expect(source.type).toBe('npm');
    delete (source as { registry?: string }).registry;

    expect(recordedRegistry(record)).toBeUndefined();
  });

  it('should have nothing to say for a source that is not an npm package', () => {
    const record: ExtensionRecord = {
      format: 1,
      kind: 'sigil',
      linked: true,
      name: 'thing',
      path: '/x',
      source: { path: '/x', type: 'link' },
      version: '1',
    };

    expect(recordedRegistry(record)).toBeUndefined();
  });

  it('should refuse a registry somebody put credentials in, and not print them', async () => {
    const record = await installed('https://acme.test/npm');
    const hand: ExtensionRecord = {
      ...record,
      source: {
        ...(record.source as object),
        registry: 'https://me:hunter2@acme.test/npm',
      } as never,
    };

    let thrown: unknown;

    try {
      recordedRegistry(hand);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(CLIError);
    expect((thrown as Error).message).not.toContain('hunter2');
    expect((thrown as Error).message).toContain("this extension's record");
  });

  it('should resolve again against the recorded registry, whatever is configured now', async () => {
    const first = await installed('https://acme.test/npm');

    calls.length = 0;
    // the configuration of the moment names a registry that answers nothing
    vi.stubEnv('npm_config_registry', 'https://elsewhere.test');
    serve('https://acme.test/npm');

    await installExtension('thing', { dir, force: true, registry: recordedRegistry(first)! });

    expect(calls.map((call) => call.url)).toEqual([
      'https://acme.test/npm/thing',
      'https://acme.test/npm/thing/-/t.tgz',
    ]);
  });

  it('should key the token on the recorded registry, which the record never held', async () => {
    const first = await installed('https://acme.test/npm');
    const cwd = project(
      `//acme.test/npm/:_authToken=${TOKEN}\n//elsewhere.test/:_authToken=wrong\nregistry=https://elsewhere.test\n`
    );

    calls.length = 0;
    serve('https://acme.test/npm');
    await installExtension('thing', { cwd, dir, force: true, registry: recordedRegistry(first)! });

    expect(calls.map((call) => call.authorization)).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`]);
  });
});

describe('list', () => {
  it("should include the registry in --json, npm own's included", async () => {
    serve('https://registry.npmjs.org');
    await installExtension('thing', { dir });

    const ran = await run('list', '--json');

    expect(JSON.parse(ran.out).extensions[0].registry).toBe('https://registry.npmjs.org');
  });

  it("should show a registry that is not npm's in the table, and say nothing of npm's", async () => {
    serve('https://acme.test/npm', 'https://registry.npmjs.org');
    await installExtension('thing', { dir, registry: 'https://acme.test/npm' });

    expect((await run('list')).out).toMatch(/npm thing \(https:\/\/acme\.test\/npm\)\n/);

    await installExtension('thing', { dir, force: true });

    const table = (await run('list')).out;

    expect(table).toMatch(/npm thing\n/);
    expect(table).not.toContain('registry.npmjs.org');
  });

  it("should treat npm's own address with a trailing slash as npm's own", async () => {
    serve('https://registry.npmjs.org');
    await installExtension('thing', { dir });
    edit((record) => {
      record.source.registry = 'https://registry.npmjs.org/';
    });

    expect((await run('list')).out).toMatch(/npm thing\n/);
  });

  it('should print a record with no registry as it always was, and give --json none', async () => {
    serve('https://registry.npmjs.org');
    await installExtension('thing', { dir });
    edit((record) => {
      delete record.source.registry;
    });

    expect((await run('list')).out).toMatch(/npm thing\n/);
    expect(JSON.parse((await run('list', '--json')).out).extensions[0]).not.toHaveProperty(
      'registry'
    );
  });

  it('should redact credentials and a query a record was edited to hold, in both forms', async () => {
    serve('https://registry.npmjs.org');
    await installExtension('thing', { dir });
    edit((record) => {
      record.source.registry = 'https://me:hunter2@acme.test/npm?token=abc123';
    });

    const table = await run('list');
    const json = await run('list', '--json');

    expect(table.out).toContain('https://…@acme.test/npm?…');
    expect(table.out + json.out).not.toContain('hunter2');
    expect(table.out + json.out).not.toContain('abc123');
  });

  it('should redact credentials in the spelling with no slashes too, and take an empty one for none', async () => {
    serve('https://registry.npmjs.org');
    await installExtension('thing', { dir });
    edit((record) => {
      record.source.registry = 'https:me:hunter2@acme.test/npm';
    });

    const out = (await run('list')).out + (await run('list', '--json')).out;

    expect(out).not.toContain('hunter2');
    expect(out).toContain('https://…@acme.test/npm');

    edit((record) => {
      record.source.registry = '';
    });

    expect((await run('list')).out).toMatch(/npm thing\n/);
  });

  it('should call a registry that is not text an unusable record', async () => {
    serve('https://registry.npmjs.org');
    await installExtension('thing', { dir });
    edit((record) => {
      record.source.registry = 42;
    });

    expect(readRecord(dir, 'thing')).toMatch(/source\.registry/);
    expect((await run('list')).out).toMatch(
      /thing: its extension.json is unusable: "source.registry"/
    );
  });

  it('should show the registry in what an install announces', async () => {
    serve('https://acme.test/npm');

    const ran = await run('install', 'thing', '--registry', 'https://acme.test/npm');

    expect(ran.out).toMatch(/from npm thing \(https:\/\/acme\.test\/npm\)\n/);
  });
});
