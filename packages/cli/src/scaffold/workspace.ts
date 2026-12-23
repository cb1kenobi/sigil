/**
 * The monorepo `sigil new` is run in: where its root is, which directories its member globs
 * cover, and the one edit that adds a directory to them (SIG-1430).
 *
 * The walk to the root is `package-manager.ts`'s, so `new`, the install line and the build
 * agree on where a workspace starts. What each manager does with a glob was run, not recalled:
 * see "`sigil new` in a monorepo" in `packages/cli/AGENTS.md`.
 */

import {
  type Installer,
  isWorkspaceRoot,
  managedDirectories,
  vltWorkspaces,
} from '../build/package-manager.ts';
import { json, readTextSync, rewrite } from '@ttylabs/sigil/config';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';

/** The file a manager reads its member globs from. */
export type WorkspaceFile = 'package.json' | 'pnpm-workspace.yaml' | 'vlt.json';

/** A workspace's member globs. */
export interface Members {
  /** The file they are read from, and the one a directory is added to. */
  readonly file: WorkspaceFile;
  /** The globs, or `undefined` when the file holds something this does not read. */
  readonly patterns: readonly string[] | undefined;
}

/** Whether a directory is a member: covered, taken out by a `!` glob, neither, or not known. */
export type Membership = 'absent' | 'excluded' | 'member' | 'unknown';

/** A path with its symlinks resolved, as far as it exists. */
export function realTarget(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    const up = dirname(path);
    return up === path ? path : join(realTarget(up), basename(path));
  }
}

/** The path from a workspace's root to a directory in it, with forward slashes. */
export function fromRoot(root: string, dir: string): string {
  return relative(root, dir).split(sep).join('/');
}

/**
 * The root of the workspace a directory is in.
 *
 * @param from - A real path, which need not exist.
 * @returns The nearest workspace root at or above it, within the package manager walk's bounds.
 */
export function findWorkspaceRoot(from: string): string | undefined {
  for (const { dir, manifest } of managedDirectories({ root: from })) {
    if (isWorkspaceRoot(dir, manifest)) {
      return dir;
    }
  }
  return undefined;
}

/**
 * The package a directory is in, below a workspace's root.
 *
 * @param root - The workspace's root, which is not asked about.
 * @param dir - The directory, which is.
 * @returns The nearest directory from `dir` up to the root that holds a `package.json`.
 */
export function packageAbove(root: string, dir: string): string | undefined {
  for (let at = dir; at !== root && at !== dirname(at); at = dirname(at)) {
    if (existsSync(join(at, 'package.json'))) {
      return at;
    }
  }
  return undefined;
}

/** A file's JSON object, read as JSONC, or `undefined` when it does not read. */
function readObject(path: string): Record<string, unknown> | undefined {
  try {
    return json(path).readSync().value as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** The globs a `workspaces` value holds: a string, a list, or an object of either. */
function globsOf(value: unknown, keys?: readonly string[]): string[] | undefined {
  if (typeof value === 'string') {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.every((v) => typeof v === 'string') ? (value as string[]) : undefined;
  }
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const all: string[] = [];
  for (const key of keys ?? Object.keys(value)) {
    const inner = (value as Record<string, unknown>)[key];
    if (inner === undefined) {
      continue;
    }
    const globs = typeof inner === 'object' && !Array.isArray(inner) ? undefined : globsOf(inner);
    if (globs === undefined) {
      return undefined;
    }
    all.push(...globs);
  }
  return all;
}

/** Whether a root's `package.json` has a `workspaces` of its own. */
export function declaresWorkspaces(root: string): boolean {
  const manifest = readObject(join(root, 'package.json'));
  return manifest !== undefined && manifest.workspaces !== undefined;
}

/**
 * The member globs a manager reads at a workspace's root.
 *
 * pnpm reads `pnpm-workspace.yaml` and nothing else. npm, Bun and Yarn read `workspaces` in
 * `package.json`. vlt reads `vlt.json`'s, else `package.json`'s, else pnpm's.
 *
 * @param root - The root.
 * @param manager - The workspace's manager.
 * @returns The file and its globs.
 */
export function membersOf(root: string, manager: Installer): Members {
  const yaml = (): Members => {
    const path = join(root, 'pnpm-workspace.yaml');
    const text = existsSync(path) ? readFileSync(path, 'utf-8') : '';
    return { file: 'pnpm-workspace.yaml', patterns: readWorkspaceYaml(text)?.patterns };
  };

  if (manager === 'pnpm') {
    return yaml();
  }
  if (manager === 'vlt' && vltWorkspaces(root) !== undefined) {
    return { file: 'vlt.json', patterns: globsOf(vltWorkspaces(root)) };
  }

  const manifest = readObject(join(root, 'package.json'));
  const workspaces = manifest?.workspaces;
  if (workspaces === undefined || workspaces === null) {
    if (manager === 'vlt' && existsSync(join(root, 'pnpm-workspace.yaml'))) {
      return yaml();
    }
    return { file: 'package.json', patterns: manifest ? [] : undefined };
  }
  return { file: 'package.json', patterns: globsOf(workspaces, ['packages']) };
}

/** Whether one glob segment matches one directory name. */
function segmentMatches(segment: string, name: string): boolean {
  if (!/[*?]/.test(segment)) {
    return segment === name;
  }
  // a wildcard names no dot directory and no `node_modules`, in all four managers
  if ((name.startsWith('.') && !segment.startsWith('.')) || name === 'node_modules') {
    return false;
  }
  const source = segment
    .replace(/[.+^$|]/g, '\\$&')
    .replace(/\*+/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${source}$`).test(name);
}

/** Whether the segments of a glob match the names of a path. */
function segmentsMatch(glob: readonly string[], names: readonly string[]): boolean {
  const [head, ...rest] = glob;
  if (head === undefined) {
    return names.length === 0;
  }
  if (head === '**') {
    for (let skip = 0; skip <= names.length; skip++) {
      if (segmentsMatch(rest, names.slice(skip))) {
        return true;
      }
      const name = names[skip];
      if (name !== undefined && (name.startsWith('.') || name === 'node_modules')) {
        return false;
      }
    }
    return false;
  }
  return (
    names[0] !== undefined && segmentMatches(head, names[0]) && segmentsMatch(rest, names.slice(1))
  );
}

/** A glob without the `./`, the leading and the trailing `/` that change nothing. */
function normalized(glob: string): string {
  return glob.replace(/^(\.\/|\/)+/, '').replace(/\/+$/, '');
}

/**
 * Whether a member glob matches a directory.
 *
 * @returns `undefined` for a glob this does not evaluate: braces, classes, extended globs.
 */
export function globMatches(glob: string, path: string): boolean | undefined {
  if (/[{}()[\]\\]/.test(glob)) {
    return undefined;
  }
  return segmentsMatch(normalized(glob).split('/'), path.split('/'));
}

/**
 * Whether a workspace's globs cover a directory.
 *
 * A `!` glob takes a directory out wherever it stands in the list. npm, Bun and vlt let a later
 * glob that names the directory itself put it back; pnpm does not.
 *
 * @param patterns - The globs, or `undefined` when they could not be read.
 * @param path - The directory, from the root.
 * @param manager - The workspace's manager.
 * @param nested - Whether the directory is inside another package.
 * @returns The answer, with the `!` glob that excluded it.
 */
export function membership(
  patterns: readonly string[] | undefined,
  path: string,
  manager: Installer,
  nested = false
): { state: Membership; glob?: string } {
  let covering: string | undefined;
  let excluding: string | undefined;
  let unread = false;
  let unreadNegation = false;

  for (const raw of patterns ?? []) {
    const bangs = /^!*/.exec(raw)![0].length;
    const glob = raw.slice(bangs);
    const found = globMatches(glob, path);
    if (found === undefined) {
      unread = true;
      unreadNegation ||= bangs % 2 === 1;
    } else if (found) {
      if (bangs % 2 === 1) {
        excluding = raw;
      } else {
        covering = raw;
        if (manager !== 'pnpm' && normalized(glob) === path) {
          excluding = undefined;
        }
      }
    }
  }

  if (excluding !== undefined) {
    return { state: 'excluded', glob: excluding };
  }
  if (patterns === undefined || unreadNegation || (unread && covering === undefined)) {
    return { state: 'unknown' };
  }
  if (covering === undefined) {
    return { state: 'absent' };
  }
  // vlt's `**` stops at a package, so a glob over one inside it is not to be trusted
  if (manager === 'vlt' && nested && normalized(covering) !== path) {
    return { state: 'unknown' };
  }
  return { state: 'member', glob: covering };
}

/**
 * The directories a new package can plainly go in: the literal front of each glob that is a
 * directory and one final `*` or `**`.
 *
 * @returns Each from the root, `''` for the root itself.
 */
export function simplePlaces(patterns: readonly string[] | undefined): string[] {
  const places = new Set<string>();
  for (const raw of patterns ?? []) {
    const parts = normalized(raw).split('/');
    const last = parts.pop();
    if (
      !raw.startsWith('!') &&
      (last === '*' || last === '**') &&
      parts.every((part) => !/[*?{}()[\]\\]/.test(part))
    ) {
      places.add(parts.join('/'));
    }
  }
  return [...places];
}

// -- pnpm-workspace.yaml ------------------------------------------------------

/** What is read of a `pnpm-workspace.yaml`: its `packages`, and where the last one is. */
interface WorkspaceYaml {
  readonly patterns: string[];
  /** The line of the `packages:` key. */
  readonly key?: number;
  /** Whether the list is written `[...]`, which is read and not edited. */
  readonly flow?: boolean;
  /** The last item of the block list. */
  readonly last?: { line: number; indent: string; quote: '' | "'" | '"' };
}

/** One scalar of the list, with what may follow it, or `undefined` for anything else. */
function scalar(text: string): { value: string; quote: '' | "'" | '"' } | undefined {
  const quoted = /^('(?:[^']|'')*'|"(?:[^"\\]|\\.)*")\s*(?:\s#.*)?$/.exec(text)?.[1];
  if (quoted?.startsWith("'")) {
    return { value: quoted.slice(1, -1).replaceAll("''", "'"), quote: "'" };
  }
  if (quoted !== undefined) {
    try {
      return { value: JSON.parse(quoted) as string, quote: '"' };
    } catch {
      return undefined;
    }
  }
  const plain = text.replace(/\s+#.*$/, '').trimEnd();
  // an indicator first is a tag, an alias, an anchor or a collection; `!apps/x` unquoted is a tag
  return plain === '' || /^[-?:,[\]{}#&*!|>'"%@`]|:\s|:$/.test(plain)
    ? undefined
    : { value: plain, quote: '' };
}

/**
 * The `packages` of a `pnpm-workspace.yaml`, read narrowly: a block list, or a list on one line.
 * A YAML parser is not a dependency of this package, and the one edit made to the file is a line
 * after the last item, so what is not plainly that shape is left alone.
 *
 * @param text - The file.
 * @returns What it holds, or `undefined` for a shape this does not read.
 */
export function readWorkspaceYaml(text: string): WorkspaceYaml | undefined {
  // a lone CR ends a line in YAML and not in the split below
  if (/\r(?!\n)/.test(text)) {
    return undefined;
  }
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const content = lines.filter((line) => !/^\s*(#.*)?$/.test(line));
  if (content[0] === '---') {
    content.shift();
  }
  // a second document, a directive, a merge or explicit key, or a root that is not a block
  // mapping starting at the margin
  if (
    content.some((line) => /^(---|\.\.\.)(\s|$)|^%|^<<|^\?(\s|$)/.test(line)) ||
    (content.length > 0 && !/^[^\s[{-][^#]*?:(\s|$)/.test(content[0] as string))
  ) {
    return undefined;
  }

  const keys = lines.flatMap((line, index) => {
    const found = /^(['"]?)packages\1[ \t]*:(?=[ \t]|$)/.exec(line);
    return found ? [{ index, rest: line.slice(found[0].length).trim() }] : [];
  });
  const [key, again] = keys;
  if (again) {
    return undefined;
  }
  if (!key) {
    return { patterns: [] };
  }

  if (key.rest !== '' && !key.rest.startsWith('#')) {
    const flow = /^\[(.*)\]\s*(#.*)?$/.exec(key.rest)?.[1];
    if (flow === undefined) {
      return undefined;
    }
    const items = flow.match(/\s*('(?:[^']|'')*'|"(?:[^"\\]|\\.)*"|[^,'"]+)\s*(,|$)/g) ?? [];
    if (items.join('') !== flow && flow.trim() !== '') {
      return undefined;
    }
    const values = items.map((item) => scalar(item.replace(/,\s*$/, '').trim()));
    return values.every((v) => v !== undefined)
      ? { patterns: values.map((v) => v.value), key: key.index, flow: true }
      : undefined;
  }

  const patterns: string[] = [];
  let last: WorkspaceYaml['last'];
  for (let index = key.index + 1; index < lines.length; index++) {
    const line = lines[index] as string;
    if (/^\s*(#.*)?$/.test(line)) {
      continue;
    }
    const item = /^( *)-(?:[ \t]+(.*))?$/.exec(line);
    if (!item) {
      // the next key ends the list; anything indented is a shape this does not read
      if (/^[^\s#]/.test(line)) {
        break;
      }
      return undefined;
    }
    const [, indent = '', rest = ''] = item;
    const value = scalar(rest.trimEnd());
    if (value === undefined || (last !== undefined && indent !== last.indent)) {
      return undefined;
    }
    patterns.push(value.value);
    last = { line: index, indent, quote: value.quote };
  }
  return { patterns, key: key.index, ...(last && { last }) };
}

/** A string as a YAML scalar, in the quoting of the list it joins. */
function yamlScalar(value: string, quote: '' | "'" | '"'): string {
  if (quote === '"') {
    return JSON.stringify(value);
  }
  // bare only with a `/` after a letter: `123`, `true` and `null` are not strings bare
  return quote === '' && /^[a-z_][\w.@-]*\/[\w./@-]*$/i.test(value)
    ? value
    : `'${value.replaceAll("'", "''")}'`;
}

/**
 * A `pnpm-workspace.yaml` with one more member, every other byte as it was.
 *
 * @returns The text, or `undefined` when the list is not one this edits.
 */
export function addToWorkspaceYaml(text: string, path: string): string | undefined {
  const found = readWorkspaceYaml(text);
  if (!found || found.flow) {
    return undefined;
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';

  if (found.key === undefined) {
    const gap = text === '' || text.endsWith('\n') ? '' : eol;
    return `${text}${gap}packages:${eol}  - ${yamlScalar(path, "'")}${eol}`;
  }

  const lines = text.split(/(?<=\n)/);
  const at = found.last?.line ?? found.key;
  const line = `${found.last?.indent ?? '  '}- ${yamlScalar(path, found.last?.quote ?? "'")}`;
  const before = lines[at] as string;
  lines.splice(at, 1, before.endsWith('\n') ? `${before}${line}${eol}` : `${before}${eol}${line}`);
  return lines.join('');
}

// -- the edit -------------------------------------------------------------------

/** A JSON workspace file with one more member, or `undefined` when its shape is not one edited. */
function withMember(
  file: 'package.json' | 'vlt.json',
  doc: Record<string, unknown>,
  path: string
): Record<string, unknown> | undefined {
  const value = doc.workspaces;
  let next: unknown;
  if (value === undefined || value === null) {
    next = [path];
  } else if (typeof value === 'string') {
    next = [value, path];
  } else if (Array.isArray(value)) {
    next = [...(value as unknown[]), path];
  } else if (typeof value === 'object') {
    // an object's `packages`: npm's only list, and one of vlt's groups
    const held = (value as Record<string, unknown>).packages;
    const list = held === undefined ? [] : typeof held === 'string' ? [held] : held;
    if (!Array.isArray(list) || (file === 'package.json' && held === undefined)) {
      return undefined;
    }
    next = { ...value, packages: [...(list as unknown[]), path] };
  } else {
    return undefined;
  }
  return { ...doc, workspaces: next };
}

/**
 * Whether a directory can be added to the workspace file without rewriting it, which is asked
 * before anything is written.
 *
 * @param root - The workspace's root.
 * @param members - What the manager reads.
 * @param path - The directory, from the root.
 * @returns Whether the edit can be made.
 */
export function canAddMember(root: string, members: Members, path: string): boolean {
  // the entry is a glob to whoever reads it
  if (/[*?{}()[\]\\]|^[!#]/.test(path)) {
    return false;
  }
  const file = join(root, members.file);
  if (!existsSync(file) || members.patterns === undefined) {
    return false;
  }
  try {
    if (members.file === 'pnpm-workspace.yaml') {
      return addToWorkspaceYaml(readTextSync(file) ?? '', path) !== undefined;
    }
    const doc = readObject(file);
    return doc !== undefined && withMember(members.file, doc, path) !== undefined;
  } catch {
    return false;
  }
}

/**
 * Adds a directory to a workspace file, atomically, and reads it back: a file that does not
 * then cover the directory is put back as it was.
 *
 * @param root - The workspace's root.
 * @param manager - The workspace's manager.
 * @param path - The directory, from the root.
 * @returns Whether the directory is now a member.
 */
export async function addMember(root: string, manager: Installer, path: string): Promise<boolean> {
  const members = membersOf(root, manager);
  if (!canAddMember(root, members, path)) {
    return false;
  }
  const file = join(root, members.file);
  const before = readFileSync(file, 'utf-8');

  if (members.file === 'pnpm-workspace.yaml') {
    await rewrite(file, (now) => addToWorkspaceYaml(now ?? '', path) as string, undefined);
  } else {
    const store = json(file);
    const doc = store.readSync().value as Record<string, unknown>;
    store.writeSync(withMember(members.file, doc, path));
  }

  if (membership(membersOf(root, manager).patterns, path, manager).state === 'member') {
    return true;
  }
  await rewrite(file, () => before, undefined);
  return false;
}

// -- what the root already has ----------------------------------------------

/** The files that say a repository is linted or formatted its own way. */
const LINTER_CONFIGS = [
  '.oxlintrc.json',
  '.oxlintrc.jsonc',
  'oxlint.config.ts',
  '.oxfmtrc.json',
  '.oxfmtrc.jsonc',
  'oxfmt.config.ts',
  ...['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].flatMap((ext) => [
    `eslint.config.${ext}`,
    `prettier.config.${ext}`,
  ]),
  ...['', '.js', '.cjs', '.json', '.yml', '.yaml'].map((ext) => `.eslintrc${ext}`),
  ...['', '.json', '.json5', '.yml', '.yaml', '.toml', '.js', '.mjs', '.cjs'].map(
    (ext) => `.prettierrc${ext}`
  ),
  'biome.json',
  'biome.jsonc',
  'dprint.json',
  'dprint.jsonc',
];

/**
 * The linter or formatter setup a workspace's root has.
 *
 * @returns The file that says so, or `undefined`.
 */
export function rootLinterConfig(root: string): string | undefined {
  const file = LINTER_CONFIGS.find((name) => existsSync(join(root, name)));
  if (file !== undefined) {
    return file;
  }
  const manifest = readObject(join(root, 'package.json'));
  return manifest?.eslintConfig !== undefined || manifest?.prettier !== undefined
    ? 'package.json'
    : undefined;
}

/**
 * Whether a workspace's root has a Biome configuration, beside any other linter's, since Biome
 * refuses a second one below it that does not say `"root": false`.
 */
export function rootHasBiome(root: string): boolean {
  return ['biome.json', 'biome.jsonc'].some((name) => existsSync(join(root, name)));
}

/**
 * Whether a Yarn workspace is installed with Plug'n'Play, which the toolchain does not read.
 *
 * Yarn 2 and later use it unless `.yarnrc.yml` says otherwise; Yarn 1 has none.
 *
 * @param root - The workspace's root.
 * @returns Whether it is.
 */
export function usesPnp(root: string): boolean {
  if (['.pnp.cjs', '.pnp.js', '.pnp.loader.mjs'].some((file) => existsSync(join(root, file)))) {
    return true;
  }
  const read = (file: string): string => {
    try {
      return readFileSync(join(root, file), 'utf-8');
    } catch {
      return '';
    }
  };
  const rc = read('.yarnrc.yml');
  const linker = process.env.YARN_NODE_LINKER ?? /^nodeLinker:\s*['"]?([\w-]+)/m.exec(rc)?.[1];
  if (linker !== undefined) {
    return linker === 'pnp';
  }
  const declared = String(readObject(join(root, 'package.json'))?.packageManager ?? '');
  return (
    existsSync(join(root, '.yarnrc.yml')) ||
    /^yarn@(?!1\.)/.test(declared) ||
    /^__metadata:/m.test(read('yarn.lock'))
  );
}
