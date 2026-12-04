import { tempDir } from '../temp.ts';
import { load } from './examples.ts';
import { EPOCH, type Script } from './recorder.ts';
import { provideContext } from '@ttylabs/sigil/renderer';
import { ctrl, KEYS } from '@ttylabs/sigil/testing';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The moment the recording is made at, as git reads a date. */
const NOW = new Date(EPOCH).toISOString();

/** What the client runs git through. */
interface Git {
  readonly cwd: string;
  readFile(path: string, limit: number): Promise<Buffer | undefined>;
  run(args: readonly string[], opts?: unknown): Promise<string>;
}

/** Long enough between the two edits below that git keeps them as two hunks. */
const MIDDLE = `
// Each name on the command line gets a greeting of its own.
// Nothing is printed for a name that is empty, and a name
// is never trimmed, so what was typed is what is said.
// The greeting itself is greet()'s, in greet.ts, and that
// is the one place to change what is said.
`;

const APP = `import { greet } from './greet.ts';

const names = process.argv.slice(2);
${MIDDLE}
for (const name of names) {
  console.log(greet(name));
}
`;

const GREET = `/** Says hello, politely. */
export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
`;

const README = `# Larkspur

A small greeter.

## Usage

Run it with a list of names.
`;

/** The same, changed at the top and at the bottom. */
const APP_CHANGED = `import { greet } from './greet.ts';

const names = process.argv.slice(2);
const loud = process.env.LOUD === '1';
${MIDDLE}
for (const name of names) {
  console.log(greet(name));
}

if (names.length === 0) {
  console.error('Who should I greet?');
  process.exitCode = 1;
}
`;

/**
 * A repository to look at: four commits on `main`, two other branches, one file
 * staged, one changed in two places, one not tracked.
 *
 * Git is told nothing about the machine it is on: no system config, a global
 * config of its own, an identity and a date for every commit in the environment,
 * so the hashes are the same on every machine -- a hash is the content, the
 * parent, the author and the time, and every one of them is set here.
 */
function repository(): { dir: string; env: Record<string, string | undefined> } {
  const home = tempDir('sigil-recording-git-');
  const dir = join(home, 'larkspur');
  mkdirSync(dir);
  const config = join(home, 'gitconfig');
  writeFileSync(
    config,
    '[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n\tsafecrlf = false\n[commit]\n\tgpgsign = false\n'
  );
  const env: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(process.env)) {
    // a GIT_DIR or a GIT_INDEX_FILE from a hook would point git at another repository
    if (!name.startsWith('GIT_')) {
      env[name] = value;
    }
  }
  Object.assign(env, {
    // what the client commits has this date, and a relative one is worked out
    // from this instant: git asks its own clock otherwise, and "6 weeks ago"
    // would be a different number in a month. `GIT_TEST_DATE_NOW` is git's own
    // hook for its test suite and has been for years
    GIT_AUTHOR_DATE: NOW,
    GIT_AUTHOR_EMAIL: 'ada@example.com',
    GIT_AUTHOR_NAME: 'Ada Lovelace',
    GIT_CEILING_DIRECTORIES: home,
    // git reads `$XDG_CONFIG_HOME/git/ignore` and `attributes` whatever
    // `GIT_CONFIG_GLOBAL` says, which is how a user's own ignore file hid a file
    // of the recording's
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    GIT_COMMITTER_DATE: NOW,
    GIT_COMMITTER_EMAIL: 'ada@example.com',
    GIT_COMMITTER_NAME: 'Ada Lovelace',
    GIT_CONFIG_GLOBAL: config,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TEST_DATE_NOW: String(EPOCH / 1000),
  });
  const git = (when: string | undefined, ...args: string[]): void => {
    execFileSync('git', args, {
      cwd: dir,
      env: { ...env, ...(when ? { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } : {}) },
      stdio: 'pipe',
    });
  };
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };

  git(undefined, 'init', '-q', '--object-format=sha1');
  write('README.md', README);
  write('package.json', '{\n  "name": "larkspur",\n  "type": "module"\n}\n');
  git(undefined, 'add', '.');
  git('2026-10-01T09:00:00Z', 'commit', '-q', '-m', 'Start the project');
  write('src/greet.ts', GREET);
  git(undefined, 'add', '.');
  git('2026-10-08T14:30:00Z', 'commit', '-q', '-m', 'Add greet()');
  write('src/app.ts', APP);
  git(undefined, 'add', '.');
  git('2026-10-15T11:15:00Z', 'commit', '-q', '-m', 'Read names from the command line');
  write('README.md', `${README}\nNames are separated by spaces.\n`);
  git(undefined, 'add', '.');
  git('2026-10-22T16:45:00Z', 'commit', '-q', '-m', 'Document the arguments');
  git(undefined, 'branch', 'feature/login');
  git(undefined, 'branch', 'fix/typo');

  // the work in progress
  write('src/app.ts', APP_CHANGED);
  write('README.md', `${README}\nNames are separated by spaces.\n\n## License\n\nMIT\n`);
  git(undefined, 'add', 'README.md');
  write('notes.md', '# Notes\n\n- greet in other languages\n');
  return { dir, env };
}

export const gitClient: Script = {
  name: 'git-client',
  title: 'git-client: a lazygit-shaped git client',
  columns: 120,
  rows: 32,
  async run(rec) {
    const { App, stylesheet } = await load('git-client', 'root.ui.ts');
    const { GitContext, createGit } = await load<{
      GitContext: Parameters<typeof provideContext>[0];
      createGit(opts: { cwd: string; env: Record<string, string | undefined> }): Git;
    }>('git-client', 'git.ts');
    const repo = repository();
    const real = createGit({ cwd: repo.dir, env: repo.env });
    let running = 0;
    const counted = <T>(work: Promise<T>): Promise<T> => {
      running++;
      return work.finally(() => {
        running--;
      });
    };
    const git: Git = {
      cwd: real.cwd,
      readFile: (path, limit) => counted(real.readFile(path, limit)),
      run: (args, opts) => counted(real.run(args, opts)),
    };
    rec.waitsFor(() => running > 0, 'git');

    await rec.start(() => provideContext(GitContext, git, App), { sheets: [stylesheet] });
    await rec.hold(2000);
    // the diff follows the cursor, and a hunk is staged on its own
    await rec.press(KEYS.down);
    rec.expect('src/app.ts');
    await rec.hold(1500);
    await rec.press('4', ']');
    await rec.hold(1200);
    await rec.press(KEYS.space);
    await rec.hold(1800);
    // a file that is not tracked yet
    await rec.press('1', KEYS.down, KEYS.space);
    await rec.hold(1500);
    rec.poster();
    // the commit message is written in a dialog, and Ctrl-S commits
    await rec.press('c');
    await rec.hold(800);
    await rec.type('Warn when no names are given');
    await rec.hold(800);
    await rec.press(ctrl('s'));
    await rec.hold(2200);
    // the log has it, and a branch is made from where it is
    await rec.press('3', KEYS.down);
    await rec.hold(1500);
    await rec.press('2', 'n');
    await rec.hold(700);
    await rec.type('feature/spanish');
    await rec.press(KEYS.enter);
    await rec.hold(2400);
  },
};
