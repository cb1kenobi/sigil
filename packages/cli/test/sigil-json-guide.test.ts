import { parseTarget } from '../src/build/compile.ts';
import { appFile } from '../src/build/launcher.ts';
import { parseSpec } from '../src/build/runtimes.ts';
import { bakedUpdateCheck } from '../src/build/update-check.ts';
import { SIGIL_JSON_GUIDE } from '../src/commands/_inspect.ts';
import add from '../src/commands/add.ts';
import build from '../src/commands/build.ts';
import pkg from '../src/commands/package.ts';
import reference from '../src/commands/reference.ts';
import { CONFIG_SCHEMA, FIELDS, FREEFORM, readSigilConfig } from '../src/config.ts';
import { SITE_URL } from '../src/scaffold/agents.ts';
import { blocks } from './guides.ts';
import { tempDir } from './temp.ts';
import { json } from '@ttylabs/sigil/config';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The `sigil.json` guide, `packages/sigil/docs/sigil-json.md`, held to the reader that reads the
 * file (SIG-1359).
 *
 * The settings file has one reader, `readSigilConfig()`, and nothing made a page that documents it
 * fail when the reader changed: a key could be added to `config.ts` and appear on no page, which is
 * what `compileCache` was for the two days it was in the code and not on the site. So the page is
 * read here as a list of claims about the reader, and each claim the reader can answer is asked of
 * it:
 *
 * - **every key the reader accepts has a section**, and every section is a key it accepts. The
 *   reader's keys are `CONFIG_SCHEMA`'s, which `readSigilConfig()` validates against, and
 *   `FIELDS`', which it picks a section's keys by; this holds the two to each other as well,
 *   because a key in one and not the other is accepted by half of the reader;
 * - **a section's type is the schema's**: `boolean`, `string`, `string[]`, or the choices;
 * - **a section says which command reads it**, from the list of commands that read the file;
 * - **every `jsonc` block is a file the reader accepts**, every dotted name in a code span is a key,
 *   and every flag in one is a flag a command declares;
 * - what the page says of the compile cache's launcher is what the build writes, in the one word it
 *   can be held to without building: the file name.
 *
 * What it does not check is what each key does, which `config.test.ts` and the commands' own tests
 * pin, and which a page cannot be held to except by being read.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..', '..');
const GUIDE = join(repo, 'packages', 'sigil', 'docs', 'sigil-json.md');

/** The page, with LF line endings, which a Windows checkout does not have. */
const guide = readFileSync(GUIDE, 'utf-8').replace(/\r\n/g, '\n');

/**
 * Which commands read each key, as the command code has it (SIG-1359): `build.ts` and
 * `package.ts` read their sections, and `checkConfig()` asks `build.out` of the output guard,
 * `package.runtime` and `package.target` of `parseSpec()` and `parseTarget()`, and every
 * `updateCheck` key of `bakedUpdateCheck()` -- the functions `build` and `package` ask. `add`
 * reads `components` and `reference` reads its two. Written out here rather than derived, so a page
 * that says another command reads a key fails against what somebody read in the code, and the
 * answer for a key whose reader changes is an edit to this table and the page together.
 */
const READERS: Readonly<Record<string, readonly string[]>> = {
  'build.addons': ['sigil build'],
  'build.external': ['sigil build', 'sigil package'],
  'build.name': ['sigil build', 'sigil package'],
  'build.out': ['sigil build', 'sigil package', 'sigil check'],
  'build.safelist': ['sigil build', 'sigil package'],
  'build.shake': ['sigil build', 'sigil package'],
  'build.sourcemap': ['sigil build'],
  compileCache: ['sigil build'],
  components: ['sigil add'],
  crashes: ['sigil build', 'sigil package'],
  features: ['sigil build', 'sigil package', 'sigil check'],
  locale: ['sigil build', 'sigil package'],
  'package.aot': ['sigil package', 'sigil check'],
  'package.out': ['sigil package'],
  'package.runtime': ['sigil package', 'sigil check'],
  'package.target': ['sigil package', 'sigil check'],
  'reference.out': ['sigil reference'],
  'reference.snapshot': ['sigil reference'],
  'updateCheck.distTag': ['sigil build', 'sigil package', 'sigil check'],
  'updateCheck.package': ['sigil build', 'sigil package', 'sigil check'],
  'updateCheck.path': ['sigil build', 'sigil package', 'sigil check'],
  'updateCheck.prefix': ['sigil build', 'sigil package', 'sigil check'],
  'updateCheck.registry': ['sigil build', 'sigil package', 'sigil check'],
  'updateCheck.repo': ['sigil build', 'sigil package', 'sigil check'],
  'updateCheck.type': ['sigil build', 'sigil package', 'sigil check'],
  'updateCheck.url': ['sigil build', 'sigil package', 'sigil check'],
};

/** One `###` section of the page: the key it is headed by and what it says. */
interface Section {
  readonly body: string;
  readonly key: string;
}

/**
 * Every `### \`key\`` section, outside a fence.
 *
 * @param markdown - The page.
 * @returns The sections, in order.
 */
function sections(markdown: string): Section[] {
  const found: { body: string[]; key: string }[] = [];
  let fenced = false;
  let current: { body: string[]; key: string } | undefined;

  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) {
      fenced = !fenced;
    }

    const heading = fenced ? null : /^(#{2,3}) (.*)$/.exec(line);

    if (heading) {
      const key = heading[1] === '###' ? /^`([^`]+)`$/.exec(heading[2]!)?.[1] : undefined;

      current = key === undefined ? undefined : { body: [], key };

      if (current) {
        found.push(current);
      }
      continue;
    }

    current?.body.push(line);
  }

  return found.map((section) => ({ body: section.body.join('\n'), key: section.key }));
}

/**
 * What the page should say a key's type is, from the schema that validates it.
 *
 * @param key - The key, as written in the file.
 * @returns The code spans of the type sentence, in order.
 */
function typeOf(key: string): string[] {
  // a map with names of its own, which no schema entry types: an object of booleans
  if (FREEFORM.includes(key)) {
    return ['object'];
  }

  const spec = CONFIG_SCHEMA[key]!;

  if (spec.choices) {
    return spec.choices.map((choice) => `"${String(choice)}"`);
  }

  const base = spec.type === 'bool' ? 'boolean' : String(spec.type);

  return [spec.multiple ? `${base}[]` : base];
}

/**
 * The first sentence of a section that starts with `label`, such as `Type`.
 *
 * @param body - The section.
 * @param label - What the line starts with.
 * @returns The line, without the label.
 */
function claim(body: string, label: string): string | undefined {
  return body
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith(`${label}: `))
    ?.slice(label.length + 2);
}

/**
 * The code spans in a stretch of text.
 *
 * @param text - Markdown.
 * @returns What is between the backticks, in order.
 */
function spans(text: string): string[] {
  return [...text.matchAll(/`([^`\n]+)`/g)].map((match) => match[1]!);
}

/**
 * Every flag a command that reads the file declares, and the two a `format: true` adds, which are
 * not in its `options`.
 */
const FLAGS: ReadonlySet<string> = new Set(
  [add, build, pkg, reference].flatMap((command) => [
    ...(command.format ? ['--format', '--json'] : []),
    ...Object.keys(command.options ?? {}).flatMap((format) =>
      [...format.matchAll(/--[a-z][\w-]*/g)].map((flag) => flag[0])
    ),
  ])
);

/** The keys the reader accepts: the schema's, a section's from `FIELDS`, and the free-form maps. */
const KEYS: readonly string[] = [...Object.keys(CONFIG_SCHEMA), ...FREEFORM].toSorted();

describe('the sigil.json guide', () => {
  it('should be held to the reader through both of its lists, which agree', () => {
    const picked = Object.entries(FIELDS)
      .flatMap(([section, fields]) => fields.map((field) => `${section}.${field}`))
      .toSorted();
    const sectioned = KEYS.filter((key) => key.includes('.'));

    // the two are the reader's: the schema types a value, and `FIELDS` is what picks a section's
    // keys out of the file. A key in one only is accepted by half of `readSigilConfig()`
    expect(picked).toEqual(sectioned);
    expect(KEYS.length).toBeGreaterThan(20);
  });

  it('should document every key the reader accepts, and only those', () => {
    const documented = sections(guide)
      .map((section) => section.key)
      .toSorted();

    expect(documented).toEqual(KEYS);
  });

  it('should give each key the type the reader declares for it', () => {
    for (const { body, key } of sections(guide)) {
      const said = claim(body, 'Type');

      expect(said, `${key} has no "Type:" line`).toBeDefined();
      // the type is what comes before the default, and the spans of that stretch are the type
      expect(spans(said!.split('Default:')[0]!), key).toEqual(typeOf(key));
    }
  });

  it('should say a default, and the commands that read each key are the ones that do', () => {
    for (const { body, key } of sections(guide)) {
      const said = claim(body, 'Type')!;

      expect(said, `${key} says no default`).toContain('Default:');
      expect(said, `${key} says no reader`).toContain('Read by:');

      const readers = spans(said.split('Read by:')[1]!.split('Kind:')[0]!);

      expect(readers, key).toEqual(READERS[key]);
    }
  });

  it('should show only files the reader accepts, with no key it would drop and no value a command refuses', () => {
    const files = blocks(guide).filter((block) => block.info === 'jsonc');

    expect(files.length).toBeGreaterThan(0);

    for (const { body } of files) {
      const root = tempDir('sigil-json-guide-');
      const file = join(root, 'sigil.json');

      writeFileSync(file, body);

      // the reader drops a key it does not know, which is the mistake the page warns about, so
      // every leaf of the example has to be one it knows
      const written = json(file).readSync().value as Record<string, unknown>;
      const leaves = Object.entries(written).flatMap(([key, value]) =>
        value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        !FREEFORM.includes(key)
          ? Object.keys(value).map((field) => `${key}.${field}`)
          : [key]
      );

      expect(leaves.length, body).toBeGreaterThan(0);
      for (const leaf of leaves) {
        expect(KEYS, `${leaf} in ${body}`).toContain(leaf);
      }

      // and what the reader leaves to the commands, which `sigil check` asks the same functions
      const config = readSigilConfig(root);

      expect(Object.keys(config).length, body).toBeGreaterThan(0);
      if (config.package?.runtime) {
        parseSpec(config.package.runtime);
      }
      for (const target of config.package?.target ?? []) {
        parseTarget(target);
      }
      bakedUpdateCheck({ compiled: false, config, packageName: 'mycli' });
    }
  });

  it('should name only keys and flags that exist', () => {
    const named = new Set(spans(guide));
    const dotted = [...named].filter(
      (span) =>
        /^(?:build|package|reference|updateCheck)\.[a-zA-Z]+$/.test(span) && span !== 'package.json'
    );
    const flags = [...named].filter((span) => /^--[a-z][\w-]*$/.test(span));

    expect(dotted.length).toBeGreaterThan(10);
    expect(flags.length).toBeGreaterThan(5);

    for (const span of dotted) {
      expect(KEYS, span).toContain(span);
    }
    for (const flag of flags) {
      expect(FLAGS, flag).toContain(flag);
    }
  });

  it('should name the file the compile cache writes, and the two variables Node reads', () => {
    expect(guide).toContain(`\`${appFile('<name>')}\``);
    expect(guide).toContain('NODE_COMPILE_CACHE');
    expect(guide).toContain('NODE_DISABLE_COMPILE_CACHE');
    expect(guide).toContain('module.enableCompileCache()');
  });

  it('should be the page the commands, the READMEs, the skill and Getting started point at', () => {
    expect(SIGIL_JSON_GUIDE).toBe(`${SITE_URL}/docs/sigil-json`);
    expect(basename(GUIDE, '.md')).toBe('sigil-json');

    for (const command of [build, pkg]) {
      const examples = [command.examples].flat();

      expect(
        examples.some((one) => typeof one === 'object' && one.label?.includes(SIGIL_JSON_GUIDE))
      ).toBe(true);
    }

    for (const file of [
      join(repo, 'packages', 'cli', 'README.md'),
      join(repo, 'packages', 'sigil', 'README.md'),
      join(repo, 'packages', 'sigil', 'docs', 'getting-started.md'),
    ]) {
      expect(readFileSync(file, 'utf-8'), file).toContain('sigil-json');
    }
    expect(
      readFileSync(join(repo, 'packages', 'cli', 'skills', 'sigil-cli', 'SKILL.md'), 'utf-8')
    ).toContain('node_modules/@ttylabs/sigil/docs/sigil-json.md');
  });

  it('should be the one copy, with the toolchain README holding a pointer to it', () => {
    const readme = readFileSync(join(repo, 'packages', 'cli', 'README.md'), 'utf-8').replace(
      /\r\n/g,
      '\n'
    );
    const start = readme.indexOf('\n## Configuration\n');
    const configuration = readme.slice(start, readme.indexOf('\n## ', start + 1));

    expect(start).toBeGreaterThan(-1);
    // a section that grows past a pointer and an example is the second copy this guards against
    expect(configuration.split('\n').length).toBeLessThan(40);
    expect(configuration).toContain('docs/sigil-json.md');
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
        lines.some((line) => line.includes(SIGIL_JSON_GUIDE)),
        `${command}: ${help.stdout}`
      ).toBe(true);
    }
  });
});
