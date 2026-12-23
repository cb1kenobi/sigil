/**
 * `extensionsCommand()`: install, uninstall, list and link, as one command.
 */

import { command } from '../../command.js';
import { writeOut } from '../../output.js';
import type { Command } from '../../types.js';
import { defaultRegistryURL } from '../../updates/registry.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { setRunExitCode } from '../../util/run-slot.js';
import type { ExtensionRecord } from '../record.js';
import { redactGitUrl, redactUrl } from './download.js';
import type { InstalledExtension } from './types.js';

/** What `list` answers for each extension, and what `--json` says. */
interface Row {
  readonly desc?: string;
  readonly kind: string;
  readonly linked: boolean;
  readonly mount: string;
  readonly package: string;
  readonly problem?: string;
  /** The registry an npm package was resolved from, redacted as an address is. Only an npm record that has one. */
  readonly registry?: string;
  readonly source: string;
  readonly version: string;
}

/** What `upgrade` answers for each extension, and what `--json` says: one per name, in the order they were asked. */
interface UpgradeResult {
  /** The version installed before. Absent when nothing readable was installed under the name. */
  readonly from?: string;
  /** The name it is mounted under. */
  readonly name: string;
  /** Why it was skipped, or the message it failed with. Absent otherwise. */
  readonly reason?: string;
  readonly status: 'current' | 'failed' | 'skipped' | 'upgraded' | 'would-upgrade';
  /** The version installed now, or with `--dry-run` the one it would be. Absent for a skip or a failure. */
  readonly to?: string;
}

/** The installer, loaded when a command that needs it runs and not before. */
const installer = (): Promise<typeof import('./install.js')> => import('./install.js');

/** The store, which is light and which `list` reads without the installer. */
const store = (): Promise<typeof import('./store.js')> => import('./store.js');

/** The mount path, for what it skipped: `list` is the one command that asks. */
const mountPath = (): Promise<typeof import('../index.js')> => import('../index.js');

/**
 * The commands that manage the extensions an app mounts.
 *
 * Mounted explicitly -- `commands: { extensions: extensionsCommand({ dir }) }` --
 * because nothing is added to an app automatically, and because where an app
 * keeps its extensions is the app's to say. The `run`s import the installer
 * when they run, so an app that mounts this and is never asked to install
 * anything has not loaded a fetch, a tar reader or zlib.
 *
 * @param options - `dir` is the directory the installs go in, which is the same
 *   one `installedExtensions()` is asked about.
 * @returns A command with `install`, `uninstall`, `list`, `link` and `upgrade` under it.
 */
export function extensionsCommand(options: { dir: string }): Command {
  const { dir } = options;

  return {
    commands: {
      install: command({
        args: [
          {
            desc: 'An npm package, an https URL, a git repository (github:user/repo, git+https://), a .tgz file, or a directory (./ or an absolute path)',
            name: '<source>',
          },
        ],
        desc: 'Install an extension',
        options: {
          '--allow-scripts': {
            desc: "Run the install scripts of the extension's dependencies, which are never run otherwise",
            type: 'bool',
          },
          '--force': { desc: 'Replace a different extension under the same name', type: 'bool' },
          '--integrity [sri]': {
            desc: 'Check the download against this digest, as sha512-<base64>. A URL without one is installed unverified',
          },
          '--name [name]': { desc: "What to mount it as, instead of the package's name" },
          '--registry [url]': {
            desc: "The npm registry to look an npm package up in and to install a package's dependencies from, an https URL. It outranks npm_config_registry, and for the package itself a scope's npm_config_@scope:registry; that scope's dependencies still follow its own setting",
          },
        },

        async run({ argv }) {
          const { installExtension } = await installer();
          const installed = await installExtension(argv.source, {
            dir,
            // the spinner is for a person at a terminal, and the library draws nothing unasked
            progress: true,
            ...(argv.allowScripts
              ? {
                  allowScripts: true,
                  onScripts: (packages: readonly string[], incomplete?: string) => {
                    // a scan that was cut short names what it found and says it is not all
                    const named =
                      packages.length === 0
                        ? 'none named'
                        : packages.map(escapeControls).join(', ');
                    const limit =
                      incomplete === undefined
                        ? ''
                        : ` (the list is incomplete: ${incomplete}, so scripts of other packages may run)`;

                    process.stderr.write(
                      `running install scripts (--allow-scripts): ${named}${limit}\n`
                    );
                  },
                }
              : {}),
            ...(argv.force ? { force: true } : {}),
            ...(argv.integrity !== undefined ? { integrity: argv.integrity } : {}),
            ...(argv.name !== undefined ? { name: argv.name } : {}),
            ...(argv.registry !== undefined ? { registry: argv.registry } : {}),
          });

          // a URL with nothing to check it against is installed, and says so on
          // the stream that is not the answer. An npm install never gets here
          if (installed.record.source.type === 'url' && !installed.record.source.integrity) {
            process.stderr.write(
              'warning: nothing verified this download. Pass --integrity sha512-<base64> to check it against a digest you trust.\n'
            );
          }

          for (const warning of installed.warnings ?? []) {
            process.stderr.write(`warning: ${warning}\n`);
          }

          writeOut(`${announce(installed)}\n`);
        },
      }),

      link: command({
        args: [{ desc: 'A package directory, used where it is', name: '<path>' }],
        desc: 'Use a directory as an extension, in place',
        options: {
          '--name [name]': { desc: "What to mount it as, instead of the package's name" },
        },

        async run({ argv }) {
          const { linkExtension } = await installer();

          writeOut(
            `${announce(await linkExtension(argv.path, { dir, ...(argv.name !== undefined ? { name: argv.name } : {}) }))}\n`
          );
        },
      }),

      list: command({
        desc: 'List the installed extensions',
        format: true,

        async run(state) {
          const { format } = state;
          const [{ listMounts }, { skippedExtensions }] = await Promise.all([store(), mountPath()]);
          const mounts = listMounts(dir);
          const rows: Row[] = mounts.map(({ mount, problem, record }) => ({
            kind: record?.kind ?? 'unknown',
            linked: record?.linked ?? false,
            mount,
            package: record?.name ?? '',
            source: record ? where(record) : '',
            version: record?.version ?? '',
            ...(record?.desc ? { desc: record.desc } : {}),
            ...(record ? registryField(record) : {}),
            ...(problem ? { problem } : {}),
          }));

          // what the mount left out of this run's tree, and why: a record can be
          // sound and its extension still not mounted -- a name the app's own
          // command has, a module that will not load -- and an extension the app
          // declared itself is reported here too, as the one place to ask
          for (const { name, path, reason } of skippedExtensions(state)) {
            const at = rows.findIndex((row) => row.mount === name);
            const row = rows[at];

            if (row === undefined) {
              rows.push({
                kind: 'unknown',
                linked: false,
                mount: name,
                package: '',
                problem: reason,
                source: path,
                version: '',
              });
            } else if (row.problem === undefined) {
              rows[at] = { ...row, problem: reason };
            }
          }

          // the human form only where nothing asked for data, which is the
          // question a command asks `state.format` and the rule `main()` gives
          // every command that opts in: stdout belongs to the serializer once
          // one is selected
          if (format === undefined) {
            writeOut(
              table(
                rows,
                new Map(
                  mounts.flatMap(({ mount, record }) =>
                    record?.source.type === 'git' ? [[mount, shortCommit(record.version)]] : []
                  )
                )
              )
            );
          }

          return { extensions: rows };
        },
      }),

      upgrade: command({
        args: [
          {
            desc: 'The names they are mounted under; every installed extension when none is given',
            name: '[names...]',
          },
        ],
        desc: 'Install the newest version of installed extensions',
        format: true,
        options: {
          '--dry-run': {
            desc: 'Say what would be upgraded, and change nothing',
            type: 'bool',
          },
        },

        async run({ argv, format }) {
          const { upgradeExtension } = await installer();
          const { readRecord } = await store();
          const dry = argv.dryRun === true;
          // data is what a format asked for, and then stdout is the serializer's alone
          const human = format === undefined;
          const listed = argv.names?.length ? [] : (await store()).listMounts(dir);
          const results: UpgradeResult[] = [];
          const names: string[] = argv.names?.length
            ? [...new Set<string>(argv.names)]
            : listed.map(({ mount }) => mount);
          // a record that cannot be read is listed, and says so there: it has nothing to be
          // upgraded from. Answered in its place in the order, which is `list`'s
          const unusable = new Map(
            listed.flatMap(({ mount, problem, record }) =>
              record === undefined || problem !== undefined
                ? [[mount, problem ?? 'its record is unusable'] as const]
                : []
            )
          );

          if (listed.length === 0 && !argv.names?.length && human) {
            writeOut('No extensions are installed.\n');
          }

          let failed = 0;

          // one at a time, and one failure does not stop the rest: each is its own install, and
          // what failed is left as it was
          for (const mount of names) {
            const unreadable = unusable.get(mount);

            if (unreadable !== undefined) {
              results.push({ name: mount, reason: unreadable, status: 'skipped' });

              if (human) {
                writeOut(`Skipped ${escapeControls(mount)}: ${escapeControls(unreadable)}.\n`);
              }

              continue;
            }

            const held = readRecord(dir, mount);
            const from = typeof held === 'object' ? held.version : undefined;

            try {
              const result = await upgradeExtension(mount, { dir, dryRun: dry });
              const shown = escapeControls(mount);

              switch (result.status) {
                case 'current':
                  results.push({
                    from: result.version,
                    name: mount,
                    status: 'current',
                    to: result.version,
                  });

                  if (human) {
                    writeOut(`${shown} is up to date (${escapeControls(result.version)}).\n`);
                  }

                  break;

                case 'skipped':
                  results.push({
                    ...(from === undefined ? {} : { from }),
                    name: mount,
                    reason: result.reason,
                    status: 'skipped',
                  });

                  if (human) {
                    writeOut(`Skipped ${shown}: ${escapeControls(result.reason)}\n`);
                  }

                  break;

                case 'would-upgrade':
                  results.push({
                    from: result.from,
                    name: mount,
                    status: 'would-upgrade',
                    to: result.to,
                  });

                  if (human) {
                    writeOut(
                      `Would upgrade ${shown} ${escapeControls(result.from)} -> ${escapeControls(result.to)}\n`
                    );
                  }

                  break;

                case 'upgraded':
                  results.push({
                    from: result.from,
                    name: mount,
                    status: 'upgraded',
                    to: result.installed.record.version,
                  });

                  for (const warning of result.installed.warnings ?? []) {
                    process.stderr.write(`warning: ${warning}\n`);
                  }

                  if (human) {
                    writeOut(
                      `Upgraded ${shown} ${escapeControls(result.from)} -> ${escapeControls(result.installed.record.version)} (${result.installed.record.kind}) from ${escapeControls(where(result.installed.record))}\n`
                    );
                  }

                  break;
              }
            } catch (error) {
              if (!(error instanceof CLIError)) {
                throw error;
              }

              failed++;
              results.push({
                ...(from === undefined ? {} : { from }),
                name: mount,
                reason: error.message,
                status: 'failed',
              });
              process.stderr.write(
                `Could not upgrade ${escapeControls(mount)}: ${error.message}\n`
              );
            }
          }

          if (failed > 0) {
            const summary = `${failed} of ${names.length} extensions could not be ${dry ? 'checked' : 'upgraded'}, and each is left as it was.`;

            // thrown, it would be what a format serializes **instead of** the results, which are
            // the answer: so with one selected the code is set and the line goes to stderr
            if (!human) {
              process.stderr.write(`${summary}\n`);
              setRunExitCode(1);

              return results;
            }

            throw new CLIError(summary);
          }

          return results;
        },
      }),

      uninstall: command({
        args: [{ desc: 'The name it is mounted under', name: '<mount>' }],
        desc: 'Remove an installed or linked extension',
        // spelled out: a command with no `options` infers its `argv` wide, and
        // `argv.mount` would be `unknown`
        options: {},

        async run({ argv }) {
          const { uninstallExtension } = await installer();

          await uninstallExtension(argv.mount, { dir });
          writeOut(`Removed ${escapeControls(argv.mount)}.\n`);
        },
      }),
    },
    desc: 'Install, link, list, upgrade and remove extensions',
  };
}

/** What an install or a link ends with, and what it replaced when it replaced something. */
function announce({ mount, record, replaced }: InstalledExtension): string {
  const line = `${record.linked ? 'Linked' : 'Installed'} ${escapeControls(mount)} ${escapeControls(record.version)} (${record.kind}) from ${escapeControls(where(record))}`;

  return replaced
    ? `${line}\nIt replaced ${escapeControls(replaced.name)} ${escapeControls(replaced.version)}, from ${escapeControls(where(replaced))}`
    : line;
}

/**
 * Where a record's package came from, as one phrase.
 *
 * The record may have been edited, and only the source's `type` and `registry` are checked when
 * one is read: any other field that is not text is shown as `?`, since this is printed after an
 * install has replaced the record and must not throw.
 */
function where({ source }: ExtensionRecord): string {
  const text = (value: unknown): string => (typeof value === 'string' ? value : '?');

  switch (source.type) {
    case 'npm': {
      const registry = registryOf({ source });

      // the default is the case nobody needs told; any other is where it is from
      return `npm ${text(source.spec)}${registry !== undefined && !isDefault(registry) ? ` (${registry})` : ''}`;
    }
    case 'url':
      // redacted again here: a record is a file somebody may have written, or
      // an older installer did, with a token in it
      return `${redactUrl(text(source.url))}${source.integrity ? '' : ' (unverified)'}`;
    case 'git':
      // redacted again, for the reason a URL is, and the ref is shown as it was typed
      return `${redactGitUrl(text(source.url))}${typeof source.ref === 'string' ? `#${source.ref}` : ''}`;
    case 'file':
      return text(source.path);
    case 'link':
      return `${text(source.path)} (linked)`;
  }
}

/** The registry a record kept, redacted again: it is a file somebody may have written. */
function registryOf({ source }: Pick<ExtensionRecord, 'source'>): string | undefined {
  if (source.type !== 'npm' || typeof source.registry !== 'string' || source.registry === '') {
    return undefined;
  }

  // what a URL parser makes of it is what a fetch would reach, and `redactUrl()`
  // reads only the `scheme://` spelling: `https:me:pw@host` is the same credential
  try {
    const url = new URL(source.registry);

    if (url.host !== '') {
      return `${url.protocol}//${url.username || url.password ? '…@' : ''}${url.host}${url.pathname === '/' ? '' : url.pathname}${url.search ? '?…' : ''}${url.hash ? '#…' : ''}`;
    }
  } catch {
    // not a URL: redacted as text
  }

  return redactUrl(source.registry);
}

/** `{ registry }` for a row, when the record kept one. */
function registryField(record: ExtensionRecord): { registry?: string } {
  const registry = registryOf(record);

  return registry === undefined ? {} : { registry };
}

/** Whether a registry is npm's own, however many slashes the record ended in. */
function isDefault(registry: string): boolean {
  let end = registry.length;

  // not `replace(/\/+$/)`, which backtracks quadratically on a long run of slashes
  while (end > 0 && registry[end - 1] === '/') {
    end--;
  }

  return registry.slice(0, end) === defaultRegistryURL;
}

/**
 * A git record's version as the table shows it: the commit's first 12 digits.
 *
 * Forty digits make a column wider than anything else in the table, and nobody
 * reads them to the end. `--json` keeps all of them, which is
 * where a program asks for the commit, and so does the record. A version that is not a
 * full commit of lowercase digits -- a record another version wrote -- is shown
 * as it is. (A reinstall of one commit is `<commit>.1` as a **directory**, in the
 * record's `path`; its `version` is still the commit.)
 */
function shortCommit(version: string): string {
  return version.replace(/^([0-9a-f]{12})(?:[0-9a-f]{28}|[0-9a-f]{52})$/, '$1');
}

/**
 * The rows as aligned columns, and what was skipped under them.
 *
 * @param rows - What `list` answers.
 * @param versions - A shorter spelling of a row's version, by mount, for the table
 *   alone: the rows are what `--json` serializes and are not touched.
 */
function table(rows: readonly Row[], versions: ReadonlyMap<string, string>): string {
  if (rows.length === 0) {
    return 'No extensions are installed.\n';
  }

  const head = ['NAME', 'PACKAGE', 'VERSION', 'KIND', 'SOURCE'];
  const body = rows.map((row) => [
    row.mount,
    row.package,
    versions.get(row.mount) ?? row.version,
    row.kind,
    row.source,
  ]);
  const all = [head, ...body].map((line) => line.map(escapeControls));
  const widths = head.map((_, at) => Math.max(...all.map((line) => line[at]!.length)));
  const lines = all.map((line) =>
    line
      .map((cell, at) => cell.padEnd(widths[at]!))
      .join('  ')
      .trimEnd()
  );

  const skipped = rows
    .filter((row) => row.problem)
    .map((row) => `  ${escapeControls(row.mount)}: ${escapeControls(row.problem)}`);

  return `${lines.join('\n')}\n${skipped.length ? `\nNot usable:\n${skipped.join('\n')}\n` : ''}`;
}
