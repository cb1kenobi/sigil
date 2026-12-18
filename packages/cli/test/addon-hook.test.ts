import { exampleAddon } from './native-addon.ts';
import { tempDir } from './temp.js';
import { whichSync } from '@ttylabs/sigil/which';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The hook a packaged binary installs on the module loader (SIG-1258), run in a process of its own.
 *
 * `installAddonHook()` changes what `require()` does for the whole process, so it cannot be tried
 * in the test runner. A child imports the built helper, registers an addon the way a binary's
 * prelude does, installs the hook and loads a `.node` file from a path that is not there -- which
 * is what a package that computes its addon's path does in a binary. The addon is the real one
 * `examples/xxhash` carries, since `dlopen()` is the one thing a stand-in cannot be tried against.
 */

const helper = pathToFileURL(
  fileURLToPath(import.meta.resolve('@ttylabs/sigil/internal/addon'))
).href;
const hasBun = Boolean(whichSync('bun'));

const addon = exampleAddon();

/** What the child prints: a JSON object of what each probe came to. */
const PROBES = `
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { embedAddons, installAddonHook } from ${JSON.stringify(helper)};

const bytes = readFileSync(process.env.ADDON);
const entry = (pkg, path, extra = {}) => ({
  hash: process.env.HASH, name: 'x', package: pkg, path, read: () => bytes, size: bytes.length, ...extra,
});
embedAddons(JSON.parse(process.env.EMBED).map(([pkg, path, extra]) => entry(pkg, path, extra)));
installAddonHook();

const require = createRequire(import.meta.url);
const out = {};
const probe = (name, fn) => {
  try { out[name] = fn(); } catch (e) { out[name] = 'ERR ' + (e.code ?? e.name) + ': ' + String(e.message).split('\\n')[0]; }
};
const keys = (m) => Object.keys(m).length > 0;

probe('absolute', () => keys(require('/nowhere/at/all/native/x.node')));
probe('relative', () => keys(require('./native/x.node')));
probe('named', () => keys(require('@scope/x-platform')));
probe('missing', () => require('/nowhere/at/all/native/y.node'));
probe('existing', () => keys(require(process.env.ADDON)));
probe('unrelated', () => require('/nowhere/at/all/not-an-addon'));
console.log(JSON.stringify(out));
`;

/** Runs the probes under a runtime, with the cache pointed at a directory of the test's own. */
function probe(runtime: string, embed: unknown[]) {
  const cache = tempDir('sigil-hook-cache-');
  const script = join(tempDir('sigil-hook-script-'), 'probe.mjs');
  writeFileSync(script, PROBES);

  const env = {
    ADDON: addon!,
    EMBED: JSON.stringify(embed),
    HASH: createHash('sha256').update(readFileSync(addon!)).digest('hex'),
    HOME: cache,
    PATH: process.env.PATH ?? '',
    TMPDIR: cache,
    USERPROFILE: cache,
    XDG_CACHE_HOME: cache,
  };
  // the cache is a directory of the test's own, asserted before anything is written to it
  expect(env.XDG_CACHE_HOME.startsWith(tmpdir())).toBe(true);

  const ran = spawnSync(runtime, [script], { encoding: 'utf-8', env });
  expect(ran.status, ran.stderr).toBe(0);

  return {
    cache,
    out: JSON.parse(ran.stdout.trim().split('\n').at(-1)!) as Record<string, unknown>,
  };
}

const EMBED = [
  ['pkg', 'native/x.node'],
  ['@scope/x-platform', 'x.node', { main: true }],
];

describe.skipIf(addon === undefined)('the loader hook', () => {
  for (const [runtime, skip] of [
    [process.execPath, false],
    ['bun', !hasBun],
  ] as const) {
    describe.skipIf(skip)(`under ${runtime === 'bun' ? 'bun' : 'node'}`, () => {
      it('should answer a require of a .node file that is not there from the binary', () => {
        const { cache, out } = probe(runtime, EMBED);

        expect(out.absolute).toBe(true);
        expect(out.relative).toBe(true);
        // and wrote it to the cache, which is where a binary has to put what it cannot load in place
        expect(
          readdirSync(join(cache, 'sigil', 'addons')).filter((f) => f.endsWith('.node'))
        ).toHaveLength(1);
      });

      it('should answer a require of a package whose main is the addon, by its name', () => {
        expect(probe(runtime, EMBED).out.named).toBe(true);
      });

      it('should leave a request for a file the binary does not carry to fail as it did', () => {
        const { out } = probe(runtime, EMBED);

        expect(out.missing).toMatch(/^ERR MODULE_NOT_FOUND/);
        expect(out.unrelated).toMatch(/^ERR MODULE_NOT_FOUND/);
      });

      it('should load a file that is there from where it is, and write nothing', () => {
        const { cache, out } = probe(runtime, EMBED);

        expect(out.existing).toBe(true);
        // one file, for the two requests above and not three
        expect(readdirSync(join(cache, 'sigil', 'addons'))).toHaveLength(1);
      });

      it('should do nothing in a program that carries no addon', () => {
        const { cache, out } = probe(runtime, []);

        expect(out.absolute).toMatch(/^ERR MODULE_NOT_FOUND/);
        expect(out.existing).toBe(true);
        expect(existsSync(join(cache, 'sigil'))).toBe(false);
      });
    });
  }

  it('should answer for a Node single executable whose own require has refused', () => {
    const { out } = probe(process.execPath, EMBED);
    expect(out.absolute).toBe(true);

    const script = join(tempDir('sigil-hook-fallback-'), 'fallback.mjs');
    writeFileSync(
      script,
      `${PROBES.replace(/console\.log.*$/m, '')}
const ask = globalThis[Symbol.for('@ttylabs/sigil.require')];
const refused = Object.assign(new Error('refused'), { code: 'ERR_UNKNOWN_BUILTIN_MODULE' });
const result = {};
try { result.found = Object.keys(ask('/nowhere/native/x.node', refused)).length > 0; } catch (e) { result.found = String(e); }
try { ask('/nowhere/native/other.node', refused); } catch (e) { result.same = e === refused; }
console.log(JSON.stringify(result));`
    );
    const cache = tempDir('sigil-hook-cache-');
    const ran = spawnSync(process.execPath, [script], {
      encoding: 'utf-8',
      env: {
        ADDON: addon!,
        EMBED: JSON.stringify(EMBED),
        HASH: createHash('sha256').update(readFileSync(addon!)).digest('hex'),
        HOME: cache,
        PATH: process.env.PATH ?? '',
        TMPDIR: cache,
        USERPROFILE: cache,
        XDG_CACHE_HOME: cache,
      },
    });

    expect(ran.status, ran.stderr).toBe(0);
    expect(JSON.parse(ran.stdout.trim().split('\n').at(-1)!)).toEqual({ found: true, same: true });
  });
});
