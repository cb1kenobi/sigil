import { replacing } from './swap.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** What `capture-transcripts.ts` captures, as its arguments name it. */
export const KINDS = ['guides', 'home', 'components', 'demos', 'cli', 'playback'] as const;

export type Kind = (typeof KINDS)[number];

/**
 * What one kind was asked for: `'all'` is the whole kind, written as a full run writes it, and a
 * list is those names alone. A kind that is not a key was not asked for, and is not touched.
 */
export type Selection = Partial<Record<Kind, 'all' | readonly string[]>>;

/** The names a kind accepts, as the script lists them. `home` is one file and has no names. */
export interface Names {
  cli: readonly string[];
  components: readonly string[];
  demos: readonly string[];
  guides: readonly string[];
  playback: readonly string[];
}

/** An argument the script cannot read. Its message says what would have been accepted. */
export class SelectionError extends Error {}

/** The usage line, as the docblock of the script and the error say it. */
export const USAGE = 'node scripts/capture-transcripts.ts [<kind>[:<name>]...]';

/** A name as it is typed after the colon, which is shorter than the one it is stored under. */
const typed = (kind: Kind, name: string): string =>
  kind === 'demos' ? name.replace(/^demos\//u, '').replace(/\.js$/u, '') : name;

/**
 * The spelling a name is stored under, so that the spellings a person types for one thing are one
 * name: a guide with or without `.md`, a demo with or without `demos/` and `.js`.
 */
function canonical(kind: Kind, name: string): string {
  if (kind === 'guides') {
    return name.endsWith('.md') ? name : `${name}.md`;
  }
  if (kind === 'demos') {
    return `${name.startsWith('demos/') ? '' : 'demos/'}${name}${name.endsWith('.js') ? '' : '.js'}`;
  }
  return name;
}

/**
 * Reads the script's arguments.
 *
 * With none, every kind is captured whole, which is what the script did before it took any. An
 * argument is a kind, which captures all of it, or `kind:name`, which captures that one: a guide
 * file, a component slug, or a demo path as `demos/` lists it (`components/53-settled-answers`).
 * A kind named whole and by name is whole, and `home` has no names, so `home:x` is an error. An argument that names
 * nothing the script captures is an error that lists what it would have taken, so a typo never
 * becomes a run that captured nothing.
 *
 * @param args - `process.argv.slice(2)`.
 * @param names - What each kind has.
 * @returns What to capture.
 * @throws SelectionError If an argument is not a kind, or its name is not one of the kind's.
 */
export function parseSelection(args: readonly string[], names: Names): Selection {
  if (args.length === 0) {
    return {
      cli: 'all',
      components: 'all',
      demos: 'all',
      guides: 'all',
      home: 'all',
      playback: 'all',
    };
  }

  const chosen: Record<string, Set<string> | 'all'> = {};
  for (const arg of args) {
    const at = arg.indexOf(':');
    const kind = at === -1 ? arg : arg.slice(0, at);
    if (!(KINDS as readonly string[]).includes(kind)) {
      throw new SelectionError(
        `unknown kind "${kind}" in "${arg}": the kinds are ${KINDS.join(', ')}\nusage: ${USAGE}`
      );
    }
    const known = kind as Kind;
    if (at === -1) {
      chosen[known] = 'all';
      continue;
    }

    if (known === 'home') {
      throw new SelectionError(
        `"${arg}": \`home\` is one file and has no names, so it is \`home\``
      );
    }
    const name = canonical(known, arg.slice(at + 1));
    if (!names[known].includes(name)) {
      throw new SelectionError(
        `unknown ${known} name "${arg.slice(at + 1)}" in "${arg}": the names are\n` +
          names[known].map((valid) => `  ${known}:${typed(known, valid)}`).join('\n')
      );
    }
    const so = chosen[known];
    if (so !== 'all') {
      (chosen[known] = so ?? new Set()).add(name);
    }
  }

  return Object.fromEntries(
    Object.entries(chosen).map(([kind, names]) => [kind, names === 'all' ? names : [...names]])
  );
}

/** What one kind of a run is to do. */
export interface Plan {
  /** The names asked for, or `undefined` for the whole kind. */
  names: readonly string[] | undefined;
  /** Whether the kind is captured at all. */
  run: boolean;
  /** Whether the kind replaces its directories (`store()`'s `whole`) rather than writing into them. */
  whole: boolean;
}

/**
 * What a run is to do for a kind. The script asks this and nothing else, so that "a kind that was
 * not asked for is not captured, and a named one never replaces a directory" is decided here,
 * where a test reads it, and not in five lines of a script.
 *
 * @param selection - What `parseSelection()` read.
 * @param kind - The kind.
 * @returns Whether to capture it, which names, and whether to replace its directories.
 */
export function plan(selection: Selection, kind: Kind): Plan {
  const chosen = selection[kind];
  return {
    names: chosen === 'all' ? undefined : chosen,
    run: chosen !== undefined,
    whole: chosen === 'all',
  };
}

/** One directory and every file it is to hold, by path from it. */
export interface Target {
  dir: string;
  files: Readonly<Record<string, string>>;
}

/**
 * Writes what was captured.
 *
 * `whole` replaces each directory with its files and nothing else, written beside it and swapped
 * in once all are (`replacing()`), so that what a kind no longer has is gone. Otherwise each file
 * is written where it is and **nothing else is read, moved or removed**: a run that was asked for
 * one component leaves the other eighty-three, and a directory that holds a file nobody asked
 * about, exactly as they were. A throw while writing leaves the files already written, one by
 * one, and none half written to by a capture, since every capture was made before the first
 * write.
 *
 * @param targets - The directories and what each holds.
 * @param whole - Whether a target is its files alone, or a place they are put into.
 */
export async function store(targets: readonly Target[], whole: boolean): Promise<void> {
  if (whole) {
    await replacing(
      targets.map((target) => target.dir),
      (staged) => {
        for (const [at, target] of targets.entries()) {
          put(staged[at]!, target.files);
        }
      }
    );
    return;
  }
  for (const target of targets) {
    put(target.dir, target.files);
  }
}

function put(dir: string, files: Readonly<Record<string, string>>): void {
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    const file = join(dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}
