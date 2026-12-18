import { type Addon, assertAddonsFit, type Host } from '../src/build/addons.ts';
import { parseTarget } from '../src/build/compile.ts';
import {
  assertPlatformPackages,
  type TreePackage,
  uncarriedPackages,
} from '../src/build/native-packages.ts';
import { addonDiagnostics, NATIVE_ADDONS_GUIDE } from '../src/commands/_inspect.ts';
import build from '../src/commands/build.ts';
import pkg from '../src/commands/package.ts';
import { readSigilConfig } from '../src/config.ts';
import { run } from '../src/index.js';
import { SITE_URL } from '../src/scaffold/agents.ts';
import { linkedFixture } from './copy-fixture.ts';
import { blocks } from './guides.ts';
import { tempDir } from './temp.ts';
import { extractAddon, requireAddon } from '@ttylabs/sigil/internal/addon';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The native addons guide, `packages/sigil/docs/native-addons.md`, read as claims about the
 * toolchain (SIG-1264).
 *
 * A guide about what a build prints is worth reading only while it prints that. The guides that
 * grow the app `sigil new` writes are replayed by `guides.test.ts`; this one cannot be, since its
 * subject is a package with a `.node` file in it and no scaffold has one. So each place the page
 * says what the toolchain does is held to the toolchain separately:
 *
 * - **every message block** under "What each message means" is produced here, by the function that
 *   prints it, and the page has to hold what it produced. The two notes `sigil build` writes are
 *   produced by building the real `@node-rs/xxhash`, the way `build-addons.test.ts` does; the
 *   refusals and warnings of `sigil package` are produced by the functions that raise them, over
 *   packages written for the test, since no test packages a binary on every machine. A block may
 *   leave a stretch out with `...`, as a transcript does, and nothing else;
 * - **a message that cannot be produced from here** is held to words that both the page and the
 *   source say, which is weaker, and is said so below rather than passed off as the same check;
 * - **every flag in a `sh` block** is one the command declares, and **every `sigil.json` block**
 *   is read by the reader the toolchain reads `sigil.json` with.
 *
 * A message block with no producer fails, and so does a producer with no block, so a message the
 * page starts to quote is a message somebody has pinned.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..', '..');
const example = join(repo, 'examples', 'xxhash');
const buildable = join(here, 'fixtures', 'buildable');
const GUIDE = join(repo, 'packages', 'sigil', 'docs', 'native-addons.md');

/** The page, with LF line endings, which a Windows checkout does not have. */
const guide = readFileSync(GUIDE, 'utf-8').replace(/\r\n/g, '\n');

/** Folds line breaks and runs of spaces, which a terminal width moves. */
function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * What the page quotes of a message, as the stretches between its `...`.
 *
 * @param block - The block's text.
 * @returns Each stretch, folded.
 */
function pieces(block: string): string[] {
  return block
    .split('...')
    .map(flat)
    .filter((piece) => piece !== '');
}

/**
 * Whether `produced` holds each stretch of `block`, in order.
 *
 * @param block - What the page shows.
 * @param produced - What the toolchain printed.
 * @returns Which stretch was not found, or `undefined` when all were.
 */
function missing(block: string, produced: string): string | undefined {
  const text = flat(produced);
  let at = 0;

  for (const piece of pieces(block)) {
    const found = text.indexOf(piece, at);

    if (found === -1) {
      return piece;
    }
    at = found + piece.length;
  }

  return undefined;
}

/**
 * The page's message blocks: each `###` under "What each message means" and the first `text`
 * fence after it.
 */
function messages(): Map<string, string> {
  const section = guide.split(/^## What each message means$/m)[1]?.split(/^## /m)[0] ?? '';
  const found = new Map<string, string>();

  for (const part of section.split(/^### /m).slice(1)) {
    const title = part.split('\n')[0]!;
    const fence = /^```text\n([\s\S]*?)^```$/m.exec(part);

    if (fence) {
      found.set(title, fence[1]!);
    }
  }

  return found;
}

/** Runs the CLI with both streams captured, as `build-addons.test.ts` does. */
async function sigil(...argv: string[]) {
  const chunks: string[] = [];
  const spies: { mockRestore: () => void }[] = (['stdout', 'stderr'] as const).map((stream) =>
    vi.spyOn(process[stream], 'write').mockImplementation(((chunk: string | Uint8Array) => {
      chunks.push(chunk.toString());
      return true;
    }) as typeof process.stdout.write)
  );

  for (const level of ['error', 'warn'] as const) {
    spies.push(
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        chunks.push(args.map(String).join(' '));
      })
    );
  }

  try {
    await run(argv);
  } finally {
    for (const spy of spies) {
      spy.mockRestore();
    }
  }

  return chunks.join('');
}

let exitCode: typeof process.exitCode;

beforeEach(() => {
  exitCode = process.exitCode;
});

afterEach(() => {
  process.exitCode = exitCode;
});

/**
 * An app that depends on the real `@node-rs/xxhash`, which `examples/xxhash` installs, as
 * `build-addons.test.ts` writes one: linked from its real path, so the platform package is
 * beside it.
 *
 * @param config - What `sigil.json` says, when it says anything.
 * @returns The app's root.
 */
function xxhashApp(config?: unknown): string {
  const root = linkedFixture(buildable, 'sigil-addons-guide-');
  const xxhash = dirname(createRequire(join(example, 'package.json')).resolve('@node-rs/xxhash'));

  mkdirSync(join(root, 'node_modules', '@node-rs'), { recursive: true });
  symlinkSync(xxhash, join(root, 'node_modules', '@node-rs', 'xxhash'), 'junction');
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      dependencies: { '@node-rs/xxhash': '1.7.8', '@ttylabs/sigil': '*' },
      name: 'buildable',
      type: 'module',
    })
  );
  writeFileSync(
    join(root, 'src', 'index.ts'),
    `import { xxh64 } from '@node-rs/xxhash';
export default {
  desc: 'hash hello',
  name: 'buildable',
  run() {
    process.stdout.write(\`\${xxh64(Buffer.from('hello')).toString(16)}\\n\`);
  },
};
`
  );
  rmSync(join(root, 'src', 'commands'), { force: true, recursive: true });

  if (config !== undefined) {
    writeFileSync(join(root, 'sigil.json'), JSON.stringify(config));
  }

  return root;
}

/**
 * What this machine's own addon is called, said as the page says it: the page shows
 * `darwin-arm64`, and a build prints the platform it ran on.
 */
function onTheGuidesMachine(text: string): string {
  return text
    .replace(/xxhash\.[\w-]+\.node/g, 'xxhash.darwin-arm64.node')
    .replace(/\((?:darwin|linux|windows)-[\w+-]+\)/g, '(darwin-arm64)')
    .replace(/runs on [\w+-]+ only/g, 'runs on darwin-arm64 only');
}

/** A package's directory in a temporary app, with a manifest and no files of its own. */
function pack(root: string, name: string, manifest: Record<string, unknown> = {}): string {
  const dir = join(root, 'node_modules', name);

  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', ...manifest }));
  return dir;
}

/** An addon the bundle holds, with the fields these messages read. */
function addon(file: string, platform: Addon['platform'], arches: string[], more = {}): Addon {
  return {
    arches,
    dependents: [],
    file,
    hash: 'a'.repeat(64),
    importers: [],
    key: 'x',
    name: 'x',
    package: 'x',
    path: 'x.node',
    platform,
    size: 1,
    version: '1.0.0',
    ...more,
  };
}

/** The message of whatever a call throws. */
function thrown(call: () => unknown): string {
  try {
    call();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('expected a throw');
}

/** A machine that is none of the targets, and has no libc to say. */
const elsewhere: Host = { is: () => false, libc: () => undefined };
const linux = parseTarget('linux-x64');

/** A tree package, with what the platform-package check reads. */
function treePackage(
  dir: string,
  name: string,
  optional: [string, TreePackage | undefined][],
  fields: TreePackage['fields'] = {}
): TreePackage {
  return { dir, fields, main: undefined, name, optional: new Map(optional), version: '1.0.0' };
}

/** What produces each message block, by the title the page gives it. */
const PRODUCERS: Readonly<Record<string, () => Promise<string> | string>> = {
  'A package is left as an import': async () => {
    const root = xxhashApp();
    const err = await sigil('build', root, '--no-sourcemap');

    expect(process.exitCode, err).toBeFalsy();
    return onTheGuidesMachine(err);
  },

  'A native addon was carried': async () => {
    const root = xxhashApp({ build: { addons: ['@node-rs/xxhash'] } });
    const err = await sigil('build', root, '--no-sourcemap');

    expect(process.exitCode, err).toBeFalsy();
    return onTheGuidesMachine(err);
  },

  'The package is left as an import but is not installed with the app': () => {
    const [found] = addonDiagnostics(
      {
        addonExternals: [
          {
            addons: ['xxhash.darwin-arm64.node'],
            kinds: ['darwin-arm64'],
            loaders: ['@node-rs/xxhash'],
            package: '@node-rs/xxhash',
          },
        ],
        unusedAddons: [],
      },
      { installed: [], manifest: 'package.json', root: '.' }
    );

    return found!.message;
  },

  '`build.addons` lists a name that carries nothing': () => {
    const [found] = addonDiagnostics(
      { addonExternals: [], unusedAddons: ['nope'] },
      { installed: [], manifest: 'package.json', root: '.' }
    );

    return found!.message;
  },

  'A name is in both lists': async () => {
    const root = xxhashApp({
      build: { addons: ['@node-rs/xxhash'], external: ['@node-rs/xxhash'] },
    });
    const err = await sigil('check', root);

    expect(process.exitCode).toBeTruthy();
    return err;
  },

  "`sigil package`: the target's platform package is not installed": () => {
    const root = tempDir('sigil-addons-guide-tree-');
    const dir = join(root, 'xxhash');
    const darwin = treePackage(join(root, 'darwin'), '@node-rs/xxhash-darwin-arm64', [], {
      cpu: ['arm64'],
      os: ['darwin'],
    });
    const tree = [
      treePackage(dir, '@node-rs/xxhash', [
        ['@node-rs/xxhash-darwin-arm64', darwin],
        ['@node-rs/xxhash-linux-x64-gnu', undefined],
      ]),
      darwin,
    ];

    return thrown(() => assertPlatformPackages(tree, new Set([dir]), linux, 'glibc'));
  },

  '`sigil package`: an addon is for another platform': () => {
    const root = tempDir('sigil-addons-guide-fit-');
    const loader = join(pack(root, 'keytar'), 'lib', 'keytar.js');
    const file = join(root, 'node_modules', 'keytar', 'keytar.node');

    return thrown(() =>
      assertAddonsFit(
        [addon(file, 'darwin', ['arm64'], { importers: [loader] })],
        [linux],
        elsewhere
      )
    );
  },

  '`sigil package`: an addon is for another C library': () => {
    const root = tempDir('sigil-addons-guide-libc-');
    const loader = join(pack(root, 'keytar'), 'lib', 'keytar.js');
    const file = join(root, 'node_modules', 'keytar', 'keytar.node');

    return thrown(() =>
      assertAddonsFit(
        [addon(file, 'linux', ['x64'], { importers: [loader], libc: 'musl' })],
        [linux],
        elsewhere
      )
    );
  },

  '`sigil package`: a package may be absent': () => {
    const root = tempDir('sigil-addons-guide-optional-');
    const mac = treePackage(join(root, 'fsevents'), 'fsevents', [], { os: ['darwin'] });
    const dir = join(root, 'chokidar');
    const tree = [treePackage(dir, 'chokidar', [['fsevents', mac]]), mac];

    return assertPlatformPackages(tree, new Set([dir]), linux, 'glibc').join('\n');
  },

  "`sigil package`: an optional dependency's addon is for another platform": () => {
    const root = tempDir('sigil-addons-guide-fsevents-');
    const watcher = join(
      pack(root, 'chokidar', { optionalDependencies: { fsevents: '2' } }),
      'i.js'
    );
    const dir = pack(root, 'fsevents');

    return assertAddonsFit(
      [
        addon(join(dir, 'fsevents.node'), 'darwin', ['arm64'], {
          dependents: [watcher],
          importers: [join(dir, 'fsevents.js')],
        }),
      ],
      [linux],
      elsewhere
    ).join('\n');
  },

  '`sigil package`: a package holds an addon and none is for the target': () => {
    const root = tempDir('sigil-addons-guide-uncarried-');
    const dir = pack(root, 'acme-native');

    mkdirSync(join(dir, 'build', 'Release'), { recursive: true });
    writeFileSync(join(dir, 'build', 'Release', 'native.node'), 'bytes');

    return uncarriedPackages(
      [treePackage(dir, 'acme-native', [])],
      new Set([dir]),
      [],
      linux,
      'glibc'
    ).join('\n');
  },

  '`sigil package`: the app has externals': async () => {
    const root = xxhashApp();
    const err = await sigil('package', root, '--runtime', 'bun', '--external', '@node-rs/xxhash');

    expect(process.exitCode).toBeTruthy();
    return err;
  },

  'The binary: the copy inside it is damaged': () => {
    const dir = tempDir('sigil-addons-guide-cache-');

    return thrown(() => extractAddon('x', 'a'.repeat(64), 3, () => new Uint8Array(3), { dir }));
  },

  'The binary: it was not packaged with the addon': () =>
    thrown(() => requireAddon('@scope/pkg', 'x.node', '1.0.0')),

  'The binary: it could not write the addon': () => {
    const dir = tempDir('sigil-addons-guide-unwritable-');
    const bytes = new Uint8Array([1, 2, 3]);
    const hash = createHash('sha256').update(bytes).digest('hex');

    // a directory that is under a file cannot be made, on any platform
    writeFileSync(join(dir, 'file'), 'x');

    return thrown(() =>
      extractAddon('x', hash, bytes.byteLength, () => bytes, { dir: join(dir, 'file', 'cache') })
    );
  },

  '`sigil package`: there is no musl target': () => thrown(() => parseTarget('linux-x64-musl')),

  "`sigil build`: the addon is loaded by the app's own code": async () => {
    const root = linkedFixture(buildable, 'sigil-addons-guide-own-');
    const dir = join(root, 'vendor', 'thing');

    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{"name":"thing"}');
    writeFileSync(join(dir, 'native.node'), 'not really an addon, and never loaded\n'.repeat(4));
    writeFileSync(join(dir, 'index.cjs'), "module.exports = require('./native.node');");
    writeFileSync(
      join(root, 'src', 'index.ts'),
      `import thing from '../vendor/thing/index.cjs';
export default { baseDir: import.meta.dirname, commands: './commands', desc: typeof thing, name: 'buildable' };
`
    );

    const err = await sigil('build', root);

    expect(process.exitCode, err).toBeTruthy();
    // the page shows the path from the app's root, as a reader's own would be
    return err.replace(/\S*[\\/]vendor[\\/]thing[\\/]native\.node/, 'vendor/thing/native.node');
  },
};

/**
 * What the page says that no test here can produce, held to words the page and the source both
 * say. Weaker than a producer, and named so: `assertAddonsCarried()` and `assertSelfContained()`
 * are private to the command, and the cache directory is asked of the machine.
 */
const ANCHORED: Readonly<
  Record<string, { readonly anchors: readonly string[]; readonly source: string }>
> = {
  '`sigil package`: an addon the bundle does not reach': {
    anchors: [
      'holds a native addon file the bundle does not reach',
      'a binary has no directory to find it in',
    ],
    source: join(here, '..', 'src', 'commands', 'package.ts'),
  },
  'The binary: no native build was found': {
    anchors: ['No native build was found for', 'which carries'],
    source: join(repo, 'packages', 'sigil', 'src', 'internal', 'addon.ts'),
  },
  'The binary: the bindings file was not found': {
    anchors: ['Could not locate the bindings file. Tried:', 'This program carries:'],
    source: join(repo, 'packages', 'sigil', 'src', 'internal', 'addon.ts'),
  },
  'The binary: there is no cache directory': {
    anchors: [
      'there is no cache directory to write it to. Set XDG_CACHE_HOME to a directory that can be written to.',
    ],
    source: join(repo, 'packages', 'sigil', 'src', 'internal', 'addon.ts'),
  },
};

describe('the native addons guide', () => {
  const quoted = messages();

  it('should hold every message it quotes to what the toolchain prints', async () => {
    expect(quoted.size).toBeGreaterThan(10);

    for (const [title, block] of quoted) {
      const producer = PRODUCERS[title];
      const anchored = ANCHORED[title];

      expect(producer !== undefined || anchored !== undefined, `no producer for "${title}"`).toBe(
        true
      );

      if (producer) {
        const produced = await producer();

        expect(missing(block, produced), `${title}: the page's text is not what is printed`).toBe(
          undefined
        );
      }
    }
  }, 240_000);

  it('should hold the two notes quoted in full under `sigil build` to what a build prints', async () => {
    const section = guide.split(/^## `sigil build`$/m)[1]?.split(/^## /m)[0] ?? '';
    const fences = [...section.matchAll(/^```text\n([\s\S]*?)^```$/gm)].map((one) => one[1]!);

    expect(fences).toHaveLength(2);
    expect(missing(fences[0]!, await PRODUCERS['A package is left as an import']!())).toBe(
      undefined
    );
    expect(missing(fences[1]!, await PRODUCERS['A native addon was carried']!())).toBe(undefined);
  }, 120_000);

  it('should have a block for every message that is produced or anchored here', () => {
    expect([...quoted.keys()].toSorted()).toEqual(
      [...Object.keys(PRODUCERS), ...Object.keys(ANCHORED)].toSorted()
    );
  });

  it('should say, in the page and in the source, the words an anchored message is held to', () => {
    for (const [title, { anchors, source }] of Object.entries(ANCHORED)) {
      const block = flat(quoted.get(title) ?? '');
      const text = flat(readFileSync(source, 'utf-8'));

      for (const anchor of anchors) {
        expect(block, `${title}: the page`).toContain(anchor);
        expect(text, `${title}: ${source}`).toContain(anchor);
      }
    }
  });

  it('should use only flags that `sigil build` and `sigil package` declare', () => {
    const options = (command: typeof build): Set<string> =>
      new Set(
        Object.keys(command.options ?? {}).flatMap((format) =>
          [...format.matchAll(/--[a-z][\w-]*/g)].map((flag) => flag[0])
        )
      );
    const declared = { build: options(build), package: options(pkg) };
    let seen = 0;

    for (const { body, info } of blocks(guide)) {
      if (info !== 'sh') {
        continue;
      }

      for (const line of body.split('\n')) {
        const command = /^sigil (build|package)\b(.*)$/.exec(line);

        if (!command) {
          continue;
        }

        for (const flag of command[2]!.matchAll(/(?<![\w-])--[a-z][\w-]*/g)) {
          seen++;
          expect(declared[command[1] as 'build' | 'package'], `${line}: ${flag[0]}`).toContain(
            flag[0]
          );
        }
      }
    }

    // a page that stopped showing a command would pass the loop above with nothing to check
    expect(seen).toBeGreaterThan(2);
  });

  it('should show a `sigil.json` that sigil reads, and means what the page says', () => {
    const files = blocks(guide).filter(
      (block) => block.info === 'jsonc' && /title="sigil\.json"/.test(block.meta)
    );

    expect(files.length).toBeGreaterThan(0);

    for (const { body } of files) {
      const root = tempDir('sigil-addons-guide-config-');

      writeFileSync(join(root, 'sigil.json'), body);
      expect(readSigilConfig(root).build?.addons).toEqual(['@node-rs/xxhash']);
    }
  });

  it('should be the page the commands, the README and the skill point at', () => {
    expect(NATIVE_ADDONS_GUIDE).toBe(`${SITE_URL}/docs/native-addons`);
    expect(basename(GUIDE, '.md')).toBe('native-addons');

    for (const command of [build, pkg]) {
      const examples = [command.examples].flat();

      expect(
        examples.some((one) => typeof one === 'object' && one.label?.includes(NATIVE_ADDONS_GUIDE))
      ).toBe(true);
    }

    for (const file of [
      join(repo, 'packages', 'cli', 'README.md'),
      join(repo, 'packages', 'sigil', 'README.md'),
    ]) {
      expect(readFileSync(file, 'utf-8')).toContain('native-addons.md');
    }
    expect(
      readFileSync(join(repo, 'packages', 'cli', 'skills', 'sigil-cli', 'SKILL.md'), 'utf-8')
    ).toContain('node_modules/@ttylabs/sigil/docs/native-addons.md');
  });

  it('should print the guide address whole on an 80-column help screen', () => {
    for (const command of ['build', 'package']) {
      const help = spawnSync(
        process.execPath,
        [join(here, '..', 'src', 'sigil.ts'), command, '--help'],
        {
          encoding: 'utf-8',
          env: { ...process.env, COLUMNS: '80', FORCE_COLOR: '0' },
          timeout: 60_000,
        }
      );
      const lines = help.stdout.split('\n');

      // a line the help wrapped would hold half of the address, so it is whole only on one line
      expect(
        lines.some((line) => line.includes(NATIVE_ADDONS_GUIDE)),
        `${command}: ${help.stdout}`
      ).toBe(true);
      expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(80);
    }
  });
});
