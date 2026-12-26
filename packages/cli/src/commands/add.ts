/**
 * `sigil add`: copy a component's source into the app, so you own it.
 *
 * ## It is an eject, not an install
 *
 * This is where it parts company with shadcn, which is otherwise the model.
 * There, nothing is installed and copying is the only way to get anything.
 * Here the components ship in `@ttylabs/sigil/components` and work with no
 * toolchain involved, so **nobody needs `add` to use a spinner**.
 *
 * The ladder, which the command prints when it is given nothing to do:
 *
 * 1. Theme it -- `.sigil-spinner-frame { color: magenta }`. An ordinary rule
 *    against the classes the component draws with, beaten by nothing, and it
 *    keeps the component's upgrades.
 * 2. Override a prop at the call site, for a one-off.
 * 3. Eject it, when the structure or the behaviour has to change -- which the
 *    cascade cannot reach.
 *
 * Only the third costs the upgrades, and saying so is the honest way to offer
 * it. A tool that leads with copying teaches people to fork what they could
 * have themed.
 *
 * ## It shows what it will write
 *
 * `add` puts code from a package somebody installed into their source tree. The
 * plan is printed first and nothing is written until it is accepted, and the
 * printing and the writing read the same plan rather than being two walks that
 * agree for now.
 */

import {
  CONFIG_FILE,
  DEFAULT_REGISTRY,
  findAppRoot,
  loadRegistry,
  parseSpec,
  type Plan,
  planAdd,
  readConfig,
  registryEntry,
  type Registry,
} from '../registry/index.ts';
import { isQuiet, writeNote } from '../report.ts';
import { command, type AnyCommand, CLIError } from '@ttylabs/sigil';
import { confirm } from '@ttylabs/sigil/components/prompt';
import { table } from '@ttylabs/sigil/components/table';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { canReadKeys } from '@ttylabs/sigil/input';
import { writeOut } from '@ttylabs/sigil/output';
import { byCodeUnit } from '@ttylabs/sigil/reference';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * Prints what a registry has, which is what `add` with no entries does.
 *
 * Listing rather than erroring, because "what can I add" is the question
 * somebody has at that moment and an empty usage line does not answer it.
 *
 * @param registry - The registry to describe.
 */
function list(registry: Registry): void {
  const rows = Object.entries(registry.manifest.entries)
    // by code unit rather than by `localeCompare`, which reads the process
    // locale: the same registry should not list in two orders on two machines
    .sort(([a], [b]) => byCodeUnit(a, b))
    .map(([name, entry]) => ({ Component: name, Description: entry.desc }));

  // the heading is the one line here not drawn by `table()`, which strips
  // control characters itself, and the version on it is the registry's text
  const heading = `${escapeControls(registry.pkg)} ${escapeControls(registry.manifest.version)}`;
  writeOut(`\n${heading}\n\n${table(rows)}\n\n` + `Add one with \`sigil add <component>\`.\n\n`);

  // wrapped to the terminal rather than broken by hand at about seventy columns,
  // which is what this was and which is ragged at forty and narrow at two hundred
  writeNote(
    [
      'Most customization does not need one. A built-in is restyled with an',
      'ordinary rule against the classes it draws with, which keeps it up to',
      'date; ejecting is for when the structure or the behaviour has to change.',
    ],
    process.stdout
  );
}

/**
 * Prints the plan.
 *
 * The entries pulled in as dependencies are called out separately from the ones
 * that were asked for: a command that quietly writes four files when one was
 * named is one nobody can predict.
 *
 * @param plan - What would be written.
 * @param registry - Where it comes from.
 * @param target - Where it lands, for the heading.
 */
function describe(plan: Plan, registry: Registry, target: string): void {
  // everything on these lines is somebody else's text -- the registry's paths,
  // names and version, and argv's package and `--dir` -- printed straight to
  // stdout just before a question about writing files, so a control character
  // in any of it is escaped rather than handed to the terminal. What goes
  // through `writeNote()` below is drawn on a canvas, which strips them itself
  const version = escapeControls(registry.manifest.version);
  writeOut(`\nFrom ${escapeControls(registry.pkg)} ${version} into ${escapeControls(target)}:\n\n`);

  for (const file of plan.files) {
    const note = file.exists ? '  (overwrites)' : '';
    writeOut(`  ${escapeControls(file.shown)}${note}\n`);
  }

  if (plan.pulled.length > 0) {
    writeOut(`\nAlso needed: ${plan.pulled.map(escapeControls).join(', ')}\n`);
  }

  const classes = plan.entries
    .flatMap((name) => registryEntry(registry, name)?.classes ?? [])
    .sort();

  if (classes.length > 0) {
    // the separator goes with the note it precedes, which is the same rule the
    // one below `apply()` keeps -- and this one is the instance the first fix
    // missed: with it left behind, a quiet `add` ended in a blank line, which
    // its own test caught
    if (!isQuiet()) {
      writeOut('\n');
    }
    writeNote(
      [
        `These draw with ${classes.map((c) => `.${c}`).join(', ')} --`,
        'restyling those needs no copy, and keeps the component up to date.',
      ],
      process.stdout
    );
  }
}

/** Writes the plan, making directories as it goes. */
function apply(plan: Plan): void {
  for (const file of plan.files) {
    mkdirSync(dirname(file.to), { recursive: true });
    copyFileSync(file.from, file.to);
  }
}

const add: AnyCommand = command({
  args: [
    {
      desc: 'The entries to copy in, named as the listing shows them, or as @scope/package/entry for another registry. With none, lists what the registry has',
      multiple: true,
      name: '[components...]',
    },
  ],
  desc: 'Copy a component into your app, so you own it',
  examples: [
    { label: 'List what there is to copy', text: 'sigil add' },
    { label: 'Copy one, without being asked first', text: 'sigil add spinner --yes' },
    {
      label: 'Copy several into a directory you name',
      text: 'sigil add select-key badge --dir src/ui --yes',
    },
    {
      label: 'Replace a copy you have with the current one',
      text: 'sigil add spinner --force --yes',
    },
    { label: "Copy from another package's registry", text: 'sigil add @acme/ui/button' },
  ],
  options: {
    '--dir [path]': {
      desc: `Where they land, overriding ${CONFIG_FILE} and the convention`,
    },
    '--force': {
      desc: 'Overwrite a file that is already there',
      type: 'bool',
    },
    '-y, --yes': {
      desc: 'Write without asking',
      type: 'bool',
    },
  },

  async run({ argv }) {
    const root = findAppRoot(process.cwd());
    const specs = (argv.components as string[] | undefined) ?? [];

    // with nothing named there is nothing to resolve a package from, so the
    // listing is the default registry's
    if (specs.length === 0) {
      list(loadRegistry(root, DEFAULT_REGISTRY));
      return;
    }

    // every spec has to name the same registry: two registries in one plan
    // means two `registryDeps` namespaces, and a dep that resolves in one and
    // not the other is a failure nobody could read. One call per registry is
    // the answer, and it is what the error says.
    const parsed = specs.map((spec) => parseSpec(spec));
    const packages = [...new Set(parsed.map((p) => p.pkg))];

    if (packages.length > 1) {
      throw new CLIError(
        `One registry at a time, and this names ${packages.map(escapeControls).join(' and ')}. ` +
          `Run \`sigil add\` once per registry.`
      );
    }

    const registry = loadRegistry(root, packages[0] as string);
    const config = readTarget(root, argv.dir as string | undefined);
    const plan = planAdd(
      registry,
      parsed.map((p) => p.entry),
      config.target,
      root,
      config.typed
    );

    if (plan.missing.length > 0) {
      const have = Object.keys(registry.manifest.entries).sort().map(escapeControls).join(', ');
      const asked = plan.missing.map((n) => `"${escapeControls(n)}"`).join(' or ');
      throw new CLIError(`${escapeControls(registry.pkg)} has no ${asked}. It has: ${have}`);
    }

    const clashes = plan.files.filter((file) => file.exists);

    if (clashes.length > 0 && !argv.force) {
      throw new CLIError(
        `${clashes.map((f) => escapeControls(f.shown)).join(', ')} already ${clashes.length === 1 ? 'exists' : 'exist'}. ` +
          `Pass --force to overwrite, having looked at what is there.`
      );
    }

    describe(plan, registry, config.shown);

    if (!argv.yes) {
      // asked of `canReadKeys()`, the definition `confirm()` itself uses, so the two cannot
      // disagree -- and before the question, because the prompt's own refusal names
      // the question (`Cannot prompt for "Write these files?"`) and says nothing of
      // the flag that answers it. The plan above is already printed, which is what
      // `--yes` would have written
      if (!canReadKeys()) {
        throw new CLIError(
          '--yes is required where there is nobody to ask: add writes the files listed above and does not do it unasked.\n  Pass --yes to write them, or run this at a terminal and it will ask.'
        );
      }

      writeOut('\n');
      if (!(await confirm({ message: 'Write these files?' }))) {
        // through the note writer, so the two outcomes of one dialogue are
        // treated the same way: `Copied 1 file.` below is gated, and a declined
        // one is as much a note about what happened as the other
        writeNote(['Nothing written.'], process.stdout);
        return;
      }
    }

    apply(plan);

    // the separator belongs to the note it precedes, so it goes with it: a
    // quiet run that left a blank line behind is one where "nothing" is not
    // nothing. The one above the confirm is a separator before a *prompt*,
    // which survives quiet, so it stays -- and the plan above it is the answer,
    // since `add` writes files and the list of what it wrote is what was asked
    if (!isQuiet()) {
      writeOut('\n');
    }
    writeNote(
      [
        `Copied ${plan.files.length} file${plan.files.length === 1 ? '' : 's'}.`,
        'They are yours now -- edit them freely, and note that they no longer',
        `follow ${registry.pkg} when it changes.`,
      ],
      process.stdout
    );
  },
});

/**
 * Where the files land, and how to print it.
 *
 * `--dir` beats the config, which beats the convention, and the answer is shown
 * either way -- a guess nobody can see is the kind that costs an afternoon, and
 * this one writes files.
 *
 * A relative `--dir` is from the app's root and an absolute one is where it
 * says. A declared `components` is relative and inside the app: `readConfig()`
 * refuses an absolute one, and one that leaves the app. A conventional one that
 * is a link out is refused by `planAdd()`, which is why it is not `typed`.
 *
 * @param root - The app root.
 * @param dir - What `--dir` said, if anything.
 * @returns The absolute target, the way to print it, and whether it was typed.
 */
function readTarget(
  root: string,
  dir: string | undefined
): { shown: string; target: string; typed: boolean } {
  if (dir !== undefined) {
    return { shown: dir, target: resolve(root, dir), typed: true };
  }

  const config = readConfig(root);

  return {
    shown: config.declared ? config.components : `${config.components} (no ${CONFIG_FILE})`,
    target: join(root, config.components),
    typed: false,
  };
}

export default add;
