/**
 * Settings that live in a config file: `settings list`, `get` and `set`.
 *
 *   node demos/guides/05-settings.js                  # every line below, in order
 *   node demos/guides/05-settings.js settings list
 *   node demos/guides/05-settings.js settings set editor.theme dark
 *
 * The file is `TOOL_CONFIG` where that is set and the user's config directory
 * where it is not. A bare run points it at a directory of its own and removes it
 * afterwards, so walking the tour never touches a real config.
 */
import { main } from '@ttylabs/sigil';
import { createConfig, json } from '@ttylabs/sigil/config';
import { configHome } from '@ttylabs/sigil/paths';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

/** What can be set, and what each setting is when nobody has said. */
const schema = {
  'editor.tabWidth': { type: 'int', default: 2, env: 'TOOL_TAB_WIDTH' },
  'editor.theme': { type: 'string', choices: ['light', 'dark'], default: 'light' },
};

/** The user's file, which is the layer a `set` writes to. */
const file = () =>
  process.env.TOOL_CONFIG || configHome('tool', 'config.json') || join(homedir(), '.tool.json');

const loadConfig = () => createConfig({ layers: [{ name: 'user', store: json(file()) }], schema });

export const app = {
  name: 'tool',
  completion: false,
  schema: false,
  commands: {
    settings: {
      desc: 'Read and change settings',
      commands: {
        list: {
          desc: 'Every setting, as it is now',
          format: true,
          async run({ format }) {
            const config = await loadConfig();
            const settings = config.get();
            if (format === undefined) {
              console.log(JSON.stringify(settings, null, 2));
            }
            return settings;
          },
        },

        get: {
          desc: 'One setting',
          args: ['<key>'],
          format: true,
          async run({ argv, format }) {
            const config = await loadConfig();
            const value = config.get(argv.key);
            if (format === undefined) {
              console.log(value);
            }
            return { key: argv.key, value };
          },
        },

        set: {
          desc: 'Change a setting, in the user file',
          args: ['<key>', '<value>'],
          format: true,
          async run({ argv, format }) {
            const config = await loadConfig();
            // the schema checks it: a value outside `choices`, or one the type rejects,
            // throws here with the key and what was wrong, and nothing is written
            config.set(argv.key, argv.value);
            await config.save();
            if (format === undefined) {
              console.log(`${argv.key} = ${config.get(argv.key)}`);
            }
            return { key: argv.key, value: config.get(argv.key) };
          },
        },
      },
    },
  },
};

/** What a bare run walks, and why each one is worth seeing. */
const tour = [
  [['settings', 'list'], 'nothing configured: the schema defaults'],
  [['settings', 'set', 'editor.theme', 'dark'], 'a write goes to the user file'],
  [['settings', 'get', 'editor.theme', '--json'], 'and the next run reads it back, as data'],
  [['settings', 'set', 'editor.theme', 'mauve'], 'a value outside `choices` is refused, unwritten'],
];

if (process.argv.length > 2) {
  await main({ schema: app });
} else {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-settings-demo-'));
  process.env.TOOL_CONFIG = join(dir, 'config.json');
  try {
    for (const [argv, why] of tour) {
      console.log(`\n--- tool ${argv.join(' ')}\n    ${why}`);
      await main({ argv, schema: app });
      if (process.exitCode) {
        console.log(`    (exit code ${process.exitCode})`);
        process.exitCode = 0;
      }
    }
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
}
