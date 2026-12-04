import {
  createHistory,
  replHistoryEnv,
  replHistoryFile,
} from '../../src/components/repl-history.js';
import { home, state } from '../../src/paths.js';
import { tempDir } from '../temp.js';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * The person running an app may turn its saved history off, or move it, with an
 * environment variable (SIG-766).
 *
 * The environment is the process's, so every variable a test sets is put back as it was
 * found, and a test names the variable it uses by writing it down here.
 */

const VARIABLES = [
  'SIGIL_HIST_APP_HISTORY',
  'SIGIL_HIST_OTHER_HISTORY',
  'SIGIL_HIST_CUSTOM',
  'SIGIL_HIST_TWO_HISTORY',
];

const saved = new Map<string, string | undefined>();

beforeEach(() => {
  for (const name of VARIABLES) {
    saved.set(name, process.env[name]);
    delete process.env[name];
  }
});

afterEach(() => {
  for (const [name, value] of saved) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
  saved.clear();
});

describe('replHistoryEnv()', () => {
  it.each([
    ['mycli', 'MYCLI_HISTORY'],
    ['my-cli', 'MY_CLI_HISTORY'],
    ['my.cli.v2', 'MY_CLI_V2_HISTORY'],
    ['@acme/deploy', 'ACME_DEPLOY_HISTORY'],
    ['  my  cli--', 'MY_CLI_HISTORY'],
    ['café', 'CAFE_HISTORY'],
    ['naïve-app', 'NAIVE_APP_HISTORY'],
    ['7zip', '_7ZIP_HISTORY'],
    ['cloud-shell', 'CLOUD_SHELL_HISTORY'],
    ['i', 'I_HISTORY'],
  ])('should derive the variable for %j as %s', (name, expected) => {
    expect(replHistoryEnv(name)).toBe(expected);
  });

  it.each(['mycli', 'a.b-c', '@s/x y', '日本語-app', '9', '___', 'ß-app'])(
    'should derive nothing a shell would refuse from %j',
    (name) => {
      const variable = replHistoryEnv(name);
      if (variable !== undefined) {
        expect(variable).toMatch(/^[A-Z_][A-Z0-9_]*$/);
      }
    }
  );

  it.each(['', '---', '日本語', '@/'])(
    'should derive no variable where nothing of %j survives',
    (name) => {
      expect(replHistoryEnv(name)).toBeUndefined();
    }
  );

  describe('a derived name another program reads (SIG-781)', () => {
    it.each([
      ['node-repl', 'NODE_REPL_HISTORY'],
      ['Node.REPL', 'NODE_REPL_HISTORY'],
      ['psql', 'PSQL_HISTORY'],
      ['sqlite', 'SQLITE_HISTORY'],
      ['python', 'PYTHON_HISTORY'],
    ])('should refuse %j, which derives %s, and say how to name one', (name, variable) => {
      expect(() => replHistoryEnv(name)).toThrow(TypeError);
      expect(() => replHistoryEnv(name)).toThrow(variable);
      expect(() => replHistoryEnv(name)).toThrow(/\{ env: /);
      // and so does the function that reads it, before it reads anything
      expect(() => replHistoryFile(name)).toThrow(TypeError);
    });

    it('should let the app name that variable itself, or give the switch up', () => {
      expect(replHistoryEnv('node-repl', 'NODE_REPL_HISTORY')).toBe('NODE_REPL_HISTORY');
      expect(replHistoryEnv('node-repl', 'NODE_APP_HISTORY')).toBe('NODE_APP_HISTORY');
      expect(replHistoryEnv('node-repl', false)).toBeUndefined();
      expect(() => replHistoryFile('node-repl', { env: false })).not.toThrow();
    });

    it('should leave names that only look like them alone', () => {
      expect(replHistoryEnv('node')).toBe('NODE_HISTORY');
      expect(replHistoryEnv('node-repl-2')).toBe('NODE_REPL_2_HISTORY');
    });

    it('should derive one name for a-b and a_b, which is documented and not caught', () => {
      expect(replHistoryEnv('a-b')).toBe('A_B_HISTORY');
      expect(replHistoryEnv('a_b')).toBe('A_B_HISTORY');
    });
  });

  it('should take the variable the app chose, and none for false', () => {
    expect(replHistoryEnv('mycli', 'MY_TOOL_HISTORY')).toBe('MY_TOOL_HISTORY');
    expect(replHistoryEnv('mycli', false)).toBeUndefined();
  });

  it.each(['', 'MY-TOOL', '1TOOL', 'MY TOOL', 'M=T', true])(
    'should refuse %j as the name of a variable',
    (env) => {
      expect(() => replHistoryEnv('mycli', env as string)).toThrow(TypeError);
    }
  );
});

describe('replHistoryFile() and the variable', () => {
  it('should be the usual place where the variable is not set', () => {
    expect(replHistoryFile('sigil-hist-app')).toBe(state('sigil-hist-app', 'history'));
    expect(replHistoryFile('sigil-hist-app', 'other')).toBe(state('sigil-hist-app', 'other'));
    expect(replHistoryFile('sigil-hist-app', { file: 'other' })).toBe(
      state('sigil-hist-app', 'other')
    );
  });

  it.each(['', ' ', '\t \n'])('should be no file where the variable is %j', (value) => {
    process.env.SIGIL_HIST_APP_HISTORY = value;

    expect(replHistoryFile('sigil-hist-app')).toBeUndefined();
    expect(replHistoryFile('sigil-hist-app', 'other')).toBeUndefined();
  });

  it('should be the file the variable names, whatever file the app asked for', () => {
    const file = join(tempDir('sigil-history-env-'), 'mine');
    process.env.SIGIL_HIST_APP_HISTORY = file;

    expect(replHistoryFile('sigil-hist-app')).toBe(file);
    expect(replHistoryFile('sigil-hist-app', 'other')).toBe(file);
  });

  it('should take a path as typed, a relative one from the working directory and a ~ as home', () => {
    process.env.SIGIL_HIST_APP_HISTORY = join('some', 'where');
    expect(replHistoryFile('sigil-hist-app')).toBe(resolve('some', 'where'));

    process.env.SIGIL_HIST_APP_HISTORY = ` ${join('some', 'where')}`;
    expect(replHistoryFile('sigil-hist-app')).toBe(resolve(` ${join('some', 'where')}`));

    process.env.SIGIL_HIST_APP_HISTORY = join('~', 'hist');
    expect(replHistoryFile('sigil-hist-app')).toBe(join(home() ?? '', 'hist'));
  });

  it('should read the variable the app configured, and not the derived one', () => {
    const file = join(tempDir('sigil-history-env-custom-'), 'mine');
    process.env.SIGIL_HIST_CUSTOM = file;
    process.env.SIGIL_HIST_APP_HISTORY = '';

    expect(replHistoryFile('sigil-hist-app', { env: 'SIGIL_HIST_CUSTOM' })).toBe(file);
    process.env.SIGIL_HIST_CUSTOM = '';
    expect(replHistoryFile('sigil-hist-app', { env: 'SIGIL_HIST_CUSTOM' })).toBeUndefined();
    delete process.env.SIGIL_HIST_CUSTOM;
    expect(replHistoryFile('sigil-hist-app', { env: 'SIGIL_HIST_CUSTOM' })).toBe(
      state('sigil-hist-app', 'history')
    );
  });

  it('should ignore every variable where the app turned the switch off', () => {
    process.env.SIGIL_HIST_APP_HISTORY = '';

    expect(replHistoryFile('sigil-hist-app', { env: false })).toBe(
      state('sigil-hist-app', 'history')
    );
    expect(replHistoryFile('sigil-hist-app', { env: false, file: 'other' })).toBe(
      state('sigil-hist-app', 'other')
    );
  });

  it('should read null options as none, for a caller without types', () => {
    expect(replHistoryFile('sigil-hist-app', null as never)).toBe(
      state('sigil-hist-app', 'history')
    );
  });

  it('should refuse a variable name that is not one', () => {
    expect(() => replHistoryFile('sigil-hist-app', { env: 'NOT A NAME' })).toThrow(TypeError);
  });

  it('should leave a path the app passed to createHistory() itself alone', () => {
    const file = join(tempDir('sigil-history-env-own-'), 'history');
    process.env.SIGIL_HIST_APP_HISTORY = '';

    // `createHistory()` and a REPL's `historyFile` never read the environment: the app
    // that passes its own path has made its own choice
    createHistory({ file }).add('one');

    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
  });
});

describe('a history over what replHistoryFile() answers', () => {
  it('should stay in memory and write nothing where the variable is set and empty', () => {
    process.env.SIGIL_HIST_OTHER_HISTORY = '';
    const usual = state('sigil-hist-other', 'history');
    const history = createHistory({ file: replHistoryFile('sigil-hist-other') });

    history.add('login --token abc');
    history.add('deploy prod');

    expect(history.file).toBeUndefined();
    expect(history.entries).toEqual(['login --token abc', 'deploy prod']);
    expect(usual === undefined || !existsSync(usual)).toBe(true);
  });

  it('should write where the variable says', () => {
    const file = join(tempDir('sigil-history-env-write-'), 'moved');
    process.env.SIGIL_HIST_TWO_HISTORY = file;
    const history = createHistory({ file: replHistoryFile('sigil-hist-two') });

    history.add('deploy prod');

    expect(history.file).toBe(file);
    expect(readFileSync(file, 'utf8')).toBe('"deploy prod"\n');
    expect(createHistory({ file: replHistoryFile('sigil-hist-two') }).entries).toEqual([
      'deploy prod',
    ]);
  });
});
