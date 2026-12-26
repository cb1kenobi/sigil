import { lookup, resolveSigil } from '../src/api/lookup.ts';
import * as surface from '../src/api/surface.ts';
import * as helper from './api-surface.ts';
import { pkg } from './api-surface.ts';
import { installSigil } from './installed-sigil.ts';
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * `sigil api <name>` (SIG-1274): an export of the installed `@ttylabs/sigil`, looked up.
 *
 * Driven from **source**, as `command-surface.test.ts` is, against the **built**
 * `@ttylabs/sigil` -- which is what the command reads: its `exports` map, its `.d.mts`
 * files and its docs. An app is a temp directory with a copy of the package installed
 * the way a publish ships it (`installSigil()`), at a version that is not the
 * workspace's and with a README section the workspace does not have, so an answer that
 * came from the wrong package is visible in what it says rather than only in where it
 * looked.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bin = join(root, 'src', 'sigil.ts');

/** A line only the installed copy's README holds. */
const MARKER = 'INSTALLED_COPY_ONLY_MARKER';

const temps: string[] = [];

/** A fresh directory, removed after the suite. */
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-api-'));
  temps.push(dir);
  return dir;
}

/** An app with its own copy of the runtime, at version 9.9.9. */
let app: string;

beforeAll(() => {
  app = temp();
  writeFileSync(
    join(app, 'package.json'),
    JSON.stringify({ dependencies: { '@ttylabs/sigil': '*' }, name: 'api-app' }),
    'utf-8'
  );
  const installed = installSigil(join(app, 'node_modules'));
  const manifest = join(installed, 'package.json');
  const parsed = JSON.parse(readFileSync(manifest, 'utf-8')) as Record<string, unknown>;
  writeFileSync(manifest, JSON.stringify({ ...parsed, version: '9.9.9' }), 'utf-8');
  appendFileSync(
    join(installed, 'README.md'),
    [
      '',
      '## A probe section',
      '',
      '```ts',
      "import { createResource } from '@ttylabs/sigil/renderer';",
      `createResource(); // ${MARKER}`,
      '```',
      '',
    ].join('\n'),
    'utf-8'
  );
});

afterAll(() => {
  for (const dir of temps) {
    rmSync(dir, { force: true, recursive: true });
  }
});

/** One run of the command in `cwd`. */
function api(cwd: string, ...argv: string[]) {
  const result = spawnSync(process.execPath, [bin, 'api', ...argv], {
    cwd,
    encoding: 'utf-8',
    // NODE_PATH is a place `require()` looks, so a run under pnpm finds the workspace through it
    // from anywhere; an app that has none of its own is the case the toolchain's copy is for
    env: { ...process.env, FORCE_COLOR: '0', NODE_PATH: '', NO_COLOR: '1' },
  });
  return { code: result.status, stderr: result.stderr, stdout: result.stdout };
}

/** What a `--json` run wrote, parsed. */
function json(cwd: string, ...argv: string[]) {
  const run = api(cwd, ...argv, '--json');
  return { ...run, body: JSON.parse(run.stdout) as Record<string, any> };
}

describe('sigil api', () => {
  describe('the answer', () => {
    it('should say which subpath exports a function, its signature, its JSDoc and its docs', () => {
      const { body, code, stderr } = json(app, 'createResource');

      expect(code).toBe(0);
      expect(stderr).toBe('');
      expect(body.ok).toBe(true);
      expect(body.name).toBe('createResource');
      expect(body.declarations).toHaveLength(1);

      const [found] = body.declarations;

      expect(found.kind).toBe('value');
      expect(found.subpaths).toEqual(['./renderer']);
      expect(found.imports).toEqual(['@ttylabs/sigil/renderer']);
      expect(found.signature).toContain('declare function createResource<K, V>(');
      expect(found.doc).toContain('Loads a value from a key');
      // the JSDoc is the words and not the comment around them
      expect(found.doc).not.toContain('/**');
      expect(found.doc).not.toMatch(/^\s*\*/m);
      // the README and a guide both show it, and a page is named relative to the package
      expect(found.sections.map((section: { page: string }) => section.page)).toContain(
        'README.md'
      );
      for (const section of found.sections) {
        expect(section.page).toMatch(/^(?:README\.md|docs\/[\w./-]+\.md)$/);
        expect(section.text).toContain('createResource');
      }
    });

    it('should answer a type as well as a value, from the same read of the declarations', () => {
      const { body } = json(app, 'ResourceOptions');
      const [found] = body.declarations;

      expect(found.kind).toBe('type');
      expect(found.subpaths).toEqual(['./signals']);
      expect(found.signature).toContain('interface ResourceOptions<K, V>');
    });

    it('should give a name that two subpaths re-export once, with both subpaths', () => {
      const { body } = json(app, 'Button');

      expect(body.declarations).toHaveLength(1);
      expect(body.declarations[0].subpaths).toEqual(['./components', './components/button']);
      expect(body.declarations[0].imports).toEqual([
        '@ttylabs/sigil/components',
        '@ttylabs/sigil/components/button',
      ]);
    });

    it('should give two declarations of one spelling as two answers', () => {
      // `Layer` is declared by `./canvas` and again by `./style`: not one binding
      const { body } = json(app, 'Layer');

      expect(body.declarations.map((one: { subpaths: string[] }) => one.subpaths)).toEqual([
        ['./canvas'],
        ['./style'],
      ]);
    });

    it('should keep the JSDoc of the members in the signature only when asked', () => {
      const plain = json(app, 'ResourceOptions').body.declarations[0].signature as string;
      const kept = json(app, 'ResourceOptions', '--comments').body.declarations[0]
        .signature as string;

      expect(plain).not.toContain('/**');
      expect(plain).not.toMatch(/\n\s*\n/);
      expect(kept).toContain('/**');
      expect(kept).toContain('Defaults to `Object.is`');
    });

    it('should write null for what a declaration has none of, because JSON has no undefined', () => {
      // 167 of the runtime's declarations have no JSDoc, and the serializer refuses undefined
      const { body, code, stderr } = json(app, 'AfterRunHookData');

      expect(stderr).toBe('');
      expect(code).toBe(0);
      expect(body.declarations[0].doc).toBeNull();
      expect(body.declarations[0].declaredAs).toBeNull();
      expect(body.declarations[0].signature).toContain('AfterRunHookData');
    });

    it('should hand back a one-line JSDoc without the space the comment margin left', () => {
      const { body } = json(app, 'ARC');

      expect(body.declarations[0].doc).toBe('A quarter circle that sweeps round.');
    });

    it('should say when the declaration file names an export something else', () => {
      // the bundler's chunk declares `run` and exports it as `runPrompt`
      const [found] = json(app, 'runPrompt').body.declarations;

      expect(found.declaredAs).toBe('run');
      expect(found.signature).toContain('declare function run<T>(');
      expect(api(app, 'runPrompt').stdout).toContain('names it `run`');
    });

    it('should write the text form to stdout, whole', () => {
      const { code, stderr, stdout } = api(app, 'createResource');

      expect(code).toBe(0);
      expect(stderr).toBe('');
      expect(stdout).toContain('createResource (value)');
      expect(stdout).toContain('import: @ttylabs/sigil/renderer');
      expect(stdout).toContain('Loads a value from a key');
      expect(stdout).toContain('declare function createResource<K, V>(');
      expect(stdout).toContain('Documented in:');
      expect(stdout).toContain('README.md > ');
    });
  });

  describe('which package answers', () => {
    it("should answer for the app's own copy, and say which version it is", () => {
      const { body } = json(app, 'createResource');

      expect(body.package.name).toBe('@ttylabs/sigil');
      expect(body.package.version).toBe('9.9.9');
      expect(body.package.source).toBe('project');
      expect(realpathSync(body.package.directory)).toBe(
        realpathSync(join(app, 'node_modules', '@ttylabs', 'sigil'))
      );
      expect(api(app, 'createResource').stdout).toContain('@ttylabs/sigil 9.9.9');
    });

    it("should read the installed copy's docs, not the workspace's", () => {
      const { body } = json(app, 'createResource');
      const text = body.declarations[0].sections
        .map((one: { text: string }) => one.text)
        .join('\n');

      expect(text).toContain(MARKER);
      expect(readFileSync(join(pkg, 'README.md'), 'utf-8')).not.toContain(MARKER);
    });

    it("should fall back to the toolchain's own copy where the working directory has none", () => {
      const { body } = json(temp(), 'createResource');

      expect(body.package.source).toBe('toolchain');
      expect(body.package.version).not.toBe('9.9.9');
      expect(realpathSync(body.package.directory)).toBe(realpathSync(pkg));
    });

    it('should resolve from --dir instead of the working directory', () => {
      const { body } = json(temp(), 'createResource', '--dir', app);

      expect(body.package.source).toBe('project');
      expect(body.package.version).toBe('9.9.9');
    });

    it('should resolve a copy from the working directory, from below the app too', () => {
      const nested = join(app, 'src', 'deep');
      mkdirSync(nested, { recursive: true });

      expect(resolveSigil(nested)?.version).toBe('9.9.9');
    });
  });

  describe('a name that is not exported', () => {
    it('should suggest the nearest export through @ttylabs/sigil/suggest, and exit non-zero', () => {
      const { code, stderr, stdout } = api(app, 'creatResource');

      expect(code).not.toBe(0);
      expect(stdout).toBe('');
      expect(stderr).toContain(
        'No export named "creatResource" in installed @ttylabs/sigil 9.9.9.'
      );
      expect(stderr).toContain('Did you mean "createResource"?');
    });

    it('should say so in --json, with the suggestion and the same exit code', () => {
      const { body, code, stderr } = json(app, 'creatResource');

      expect(code).toBe(1);
      expect(stderr).toBe('');
      expect(body.ok).toBe(false);
      expect(body.suggestion).toBe('createResource');
      expect(body.package.version).toBe('9.9.9');
    });

    it('should refuse the default export, which is a keyword in every example and not a name', () => {
      expect(json(app, 'default').code).toBe(1);
    });

    // a control character is not an argument on Windows, and the rule is the parser's
    it.skipIf(process.platform === 'win32')(
      'should escape a name that holds a control character where it echoes it',
      () => {
        const { code, stderr } = api(app, 'ev\u001b]8;;http://x\u001b\\nm');

        expect(code).toBe(1);
        expect(stderr).toContain('No export named');
        expect(stderr).not.toContain('\u001b]8');
      }
    );

    it('should say so when --dir has no copy, and not answer for another one', () => {
      const { code, stderr, stdout } = api(app, 'createResource', '--dir', join(temp(), 'nope'));

      expect(code).toBe(1);
      expect(stdout).toBe('');
      expect(stderr).toContain('Cannot find @ttylabs/sigil from');
    });

    it('should suggest nothing where nothing is near', () => {
      const { body, code } = json(app, 'zzzzqqqqxxxx');

      expect(code).toBe(1);
      expect(body.suggestion).toBeNull();
      expect(api(app, 'zzzzqqqqxxxx').stderr).not.toContain('Did you mean');
    });

    it('should not answer for what is only in ./internal/*, which is outside semver', () => {
      // `loadAddon` is the toolchain's, on `@ttylabs/sigil/internal/addon`: the control first,
      // so that renaming it cannot leave this passing for a name nobody exports
      const internal = surface.entries(pkg).find((one) => one.subpath === './internal/addon');

      expect(internal && surface.declaredExports(internal.declarations).has('loadAddon')).toBe(
        true
      );
      const { body, code } = json(app, 'loadAddon');

      expect(code).toBe(1);
      expect(body.ok).toBe(false);
    });
  });

  describe('a subpath', () => {
    it('should list what a subpath exports, with the kind and the first sentence of each doc', () => {
      const { body, code, stderr } = json(app, './renderer');

      expect(code).toBe(0);
      expect(stderr).toBe('');
      expect(body.ok).toBe(true);
      expect(body.subpath).toBe('./renderer');
      expect(body.import).toBe('@ttylabs/sigil/renderer');
      expect(body.package.version).toBe('9.9.9');

      const names = body.exports.map((one: { name: string }) => one.name);
      expect(names).toEqual([...names].sort());
      const found = (name: string) =>
        body.exports.find((one: { name: string }) => one.name === name);
      expect(found('createResource')).toMatchObject({ kind: 'value' });
      expect(found('createResource').summary).toContain('Loads a value from a key');
      // a first sentence, and not the paragraph that follows it
      expect(found('createResource').summary).not.toContain('\n');
      expect(found('Component')).toMatchObject({ kind: 'type' });
    });

    it('should read the same listing from the specifier an app writes', () => {
      const bare = json(app, './renderer').body;

      expect(json(app, '@ttylabs/sigil/renderer').body.exports).toEqual(bare.exports);
      expect(json(app, './renderer/').body.exports).toEqual(bare.exports);
    });

    it.each(['.', '@ttylabs/sigil'])('should list the root for %s', (root) => {
      const { body, code } = json(app, root);
      expect(code).toBe(0);
      expect(body.subpath).toBe('.');
      expect(body.import).toBe('@ttylabs/sigil');
      expect(body.exports.some((one: { name: string }) => one.name === 'main')).toBe(true);
    });

    it('should write one line a name in the text form', () => {
      const { code, stderr, stdout } = api(app, './renderer');

      expect(code).toBe(0);
      expect(stderr).toBe('');
      expect(stdout).toContain('./renderer (');
      expect(stdout).toContain('import: @ttylabs/sigil/renderer');
      expect(stdout).toMatch(/^createResource +value +Loads a value from a key/m);
      expect(stdout).toMatch(/^Component +type +A component/m);
    });

    it('should not list a default export, which is not a name an app imports by', () => {
      for (const { subpath, exports } of [json(app, './renderer').body, json(app, '.').body]) {
        expect(
          exports.some((one: { name: string }) => one.name === 'default'),
          subpath
        ).toBe(false);
      }
    });

    it('should suggest the nearest subpath for one that is not, and exit non-zero', () => {
      const { code, stderr, stdout } = api(app, './compnents');

      expect(code).toBe(1);
      expect(stdout).toBe('');
      expect(stderr).toContain('No subpath "./compnents" in installed @ttylabs/sigil 9.9.9.');
      expect(stderr).toContain('Did you mean "./components"?');

      const { body, code: formatted } = json(app, './compnents');
      expect(formatted).toBe(1);
      expect(body).toMatchObject({ ok: false, suggestion: './components' });
    });

    it('should not list ./internal/*, which is outside semver', () => {
      const { body, code } = json(app, './internal/addon');

      expect(code).toBe(1);
      expect(body.ok).toBe(false);
    });
  });

  describe('a signature', () => {
    it('should be asked of a chunk that imports a type the bundler renamed', () => {
      // what the tests below are about, so that a build that stops renaming it is seen here.
      // `Element$1` is the element chunk's `Element`, renamed in the runtime chunk because the
      // chunk's `namespace JSX` declares an `Element` of its own
      const entry = surface.entries(pkg).find((one) => one.subpath === './jsx-runtime')!;
      const chunk = surface.declaredOrigins(entry.declarations).get('jsx')!.split('#')[0]!;
      expect(readFileSync(chunk, 'utf-8')).toContain('import { t as Element$1 }');
    });

    // a test each, because each starts the toolchain and five in a row outran one limit on a
    // busy runner (SIG-1456)
    it.each(['jsx', 'Children', 'JsxFactory', 'RefProps'])(
      'should name the type the bundler renamed, where nothing else has the name, in %s',
      (name) => {
        const signature = json(app, name).body.declarations[0].signature as string;
        expect(signature).not.toContain('Element$1');
        expect(signature).toContain('Element');
        if (name === 'jsx') {
          expect(signature).toContain('key?: number | string): Element;');
        }
      }
    );

    it('should keep a suffix where the bare name is something else in the same file', () => {
      // `HostProps$1` and `HostProps` are two types in one chunk, and `type Element = Element$1`
      // would read as an alias of itself: each is the bundler telling the two apart
      expect(json(app, 'HostProps').body.declarations[0].signature).toContain('HostProps$1 &');
      expect(json(app, 'JSX').body.declarations[0].signature).toContain('type Element = Element$1');
      expect(json(app, 'cellStyle').body.declarations[0].signature).toContain('): Style$1;');
    });
  });

  describe('the skill', () => {
    const skill = readFileSync(join(root, 'skills', 'sigil-cli', 'SKILL.md'), 'utf-8');

    it('should tell an agent to run it before guessing an import', () => {
      // in the description, which is what an agent reads to decide to load the skill
      expect(/^description: .*sigil api.*$/m.test(skill)).toBe(true);
      expect(skill).toContain('## `sigil api`');
      expect(skill).toContain('**Run it before guessing an import.**');
      expect(skill).toContain('| Import a name without guessing');
    });
  });

  describe('the one definition', () => {
    it('should read the runtime with the reader the surface test uses, and not a copy of it', () => {
      expect(helper.declaredExports).toBe(surface.declaredExports);
      expect(helper.declaredOrigins).toBe(surface.declaredOrigins);
      expect(helper.documentedIn).toBe(surface.documentedIn);
      expect(helper.codeIdentifiers).toBe(surface.codeIdentifiers);
      // and what the test's `documentedBySubpath()` says is what a section is found under
      const found = surface.documentedSections(pkg);
      for (const [subpath, names] of helper.documentedBySubpath()) {
        for (const name of names) {
          expect(found.has(`${subpath}:${name}`), `${subpath}:${name}`).toBe(true);
        }
      }
    });

    it('should write a fence back with the marker it was opened with', () => {
      // a `~~~` block, and a four-backtick one showing Markdown, which on three backticks
      // would close at the inner fence and leave the rest as prose and a fence open
      const dir = temp();
      const body = [
        '````md',
        '```ts',
        "import { createResource } from '@ttylabs/sigil/renderer';",
        '```',
        '````',
        '',
        '~~~ts',
        'createResource();',
        '~~~',
      ].join('\n');
      writeFileSync(join(dir, 'README.md'), `## Showing Markdown\n\n${body}\n`, 'utf-8');
      const texts = [...surface.documentedSections(dir).values()].flat().map((one) => one.text);

      expect(texts.length).toBeGreaterThan(0);
      for (const text of texts) {
        expect(text).toBe(body);
      }
    });

    it('should list no section with nothing under its own heading', () => {
      // a heading that names the export, with everything it says in a subsection: it is found
      // for the name, and with the heading's weight it would rank first as an empty excerpt
      const installed = installSigil(join(temp(), 'node_modules'));
      writeFileSync(
        join(installed, 'README.md'),
        [
          '## `@ttylabs/sigil/renderer`',
          '',
          '### `createResource`',
          '',
          '#### Loading',
          '',
          '```ts',
          "import { createResource } from '@ttylabs/sigil/renderer';",
          'createResource();',
          '```',
          '',
        ].join('\n'),
        'utf-8'
      );
      rmSync(join(installed, 'docs'), { force: true, recursive: true });
      const [found] = lookup(installed, 'createResource');

      expect(found?.sections.length).toBeGreaterThan(0);
      for (const section of found?.sections ?? []) {
        expect(section.text.trim(), section.trail.join(' > ')).not.toBe('');
      }
      expect(found?.sections[0]?.text).toContain('createResource();');
    });

    it('should list two sections whose headings read the same, and one found twice once', () => {
      // two `#### Example` under one heading are two sections; the import under each makes
      // both of them found for `createResource`
      const installed = installSigil(join(temp(), 'node_modules'));
      const example = (call: string): string[] => [
        '#### Example',
        '',
        '```ts',
        "import { createResource } from '@ttylabs/sigil/renderer';",
        call,
        '```',
        '',
      ];
      writeFileSync(
        join(installed, 'README.md'),
        [
          '## `@ttylabs/sigil/renderer`',
          '',
          ...example('createResource(first);'),
          ...example('createResource(second);'),
          // and one section found for `ARC` on both of the subpaths that export it, which is
          // one section and is listed once
          '## Spinners',
          '',
          '```ts',
          "import { ARC } from '@ttylabs/sigil/components';",
          "import { ARC as SAME } from '@ttylabs/sigil/components/spinner';",
          'spin(ARC, SAME);',
          '```',
          '',
        ].join('\n'),
        'utf-8'
      );
      rmSync(join(installed, 'docs'), { force: true, recursive: true });
      const [found] = lookup(installed, 'createResource');
      const texts = found?.sections.map((section) => section.text) ?? [];

      expect(texts.filter((text) => text.includes('createResource(first)'))).toHaveLength(1);
      expect(texts.filter((text) => text.includes('createResource(second)'))).toHaveLength(1);
      const [arc] = lookup(installed, 'ARC');

      expect(arc?.subpaths).toEqual(['./components', './components/spinner']);
      expect(arc?.sections.map((section) => section.trail)).toEqual([['Spinners']]);
    });

    it('should answer the workspace in process as the command does', () => {
      const [found] = lookup(pkg, 'createResource');

      expect(found?.imports).toEqual(['@ttylabs/sigil/renderer']);
    });
  });
});
