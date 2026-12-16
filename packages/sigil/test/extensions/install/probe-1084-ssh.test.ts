// SIG-1084 item 4: temporary probe. A git dependency over a real ssh, installed by each manager, with and
// without a way to prompt for the key's passphrase.
import { installDependencies } from '../../../src/extensions/install/dependencies.js';
import { appendFileSync, chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const file = process.env.PROBE_SSH_ENV;
const REAL_GIT = spawnSync('/usr/bin/which', ['git'], { encoding: 'utf8' }).stdout.trim();
const REAL_SSH = spawnSync('/usr/bin/which', ['ssh'], { encoding: 'utf8' }).stdout.trim();
const dirs: Record<string, string> = JSON.parse(process.env.PROBE_MANAGERS ?? '{}');
const say = (line: unknown): void => {
  const text = `PROBE4 ${JSON.stringify(line)}`;
  console.log(text);
  if (process.env.PROBE_OUT) appendFileSync(process.env.PROBE_OUT, `${text}\n`);
};

describe.skipIf(file === undefined)('probe: a manager over ssh', () => {
  const env = file === undefined ? ({} as Record<string, string>) : JSON.parse(readFileSync(file, 'utf8'));
  const variants: [string, Record<string, string>][] = [
    ['nothing', {}],
    ['SSH_ASKPASS', { SSH_ASKPASS: env.askpass }],
    ['SSH_ASKPASS + DISPLAY', { DISPLAY: ':0', SSH_ASKPASS: env.askpass }],
    ['SSH_ASKPASS + REQUIRE=force', { SSH_ASKPASS: env.askpass, SSH_ASKPASS_REQUIRE: 'force' }],
  ];

  for (const label of Object.keys(dirs)) {
    const name = label.replace(/-.*$/, '');

    for (const [variant, extra] of variants) {
      it(
        `${label}: ${variant}`,
        async () => {
          const box = mkdtempSync(join(tmpdir(), 'p4box-'));
          const app = join(box, 'app');
          mkdirSync(app);
          const manifest = { dependencies: { left: `git+${env.url}` } };
          writeFileSync(join(app, 'package.json'), JSON.stringify(manifest));
          const bin = join(box, 'nodebin');
          mkdirSync(bin);
          copyFileSync(process.execPath, join(bin, 'node'));
          chmodSync(join(bin, 'node'), 0o755);
          const gitBin = join(box, 'git');
          mkdirSync(gitBin);
          const real = REAL_GIT;
          writeFileSync(join(gitBin, 'git'), `#!/bin/sh\nexec "${real}" "$@"\n`, { mode: 0o755 });
          writeFileSync(join(gitBin, 'ssh'), `#!/bin/sh\nexec "${REAL_SSH}" "$@"\n`, { mode: 0o755 });
          const keep = ['PATH', 'BUN_INSTALL_CACHE_DIR', 'XDG_CACHE_HOME', 'npm_config_cache', 'PNPM_HOME', 'YARN_CACHE_FOLDER', 'GIT_SSH_COMMAND', 'GIT_TERMINAL_PROMPT', 'SSH_ASKPASS', 'SSH_ASKPASS_REQUIRE', 'DISPLAY', 'SSH_AUTH_SOCK'];
          const saved = Object.fromEntries(keep.map((k) => [k, process.env[k]]));
          process.env.PATH = [dirs[label]!, ...(name === 'npm' ? [] : [bin]), gitBin, ...(name === 'npm' ? ['/usr/bin', '/bin'] : [])].join(delimiter);
          process.env.BUN_INSTALL_CACHE_DIR = join(box, 'bun-cache');
          process.env.XDG_CACHE_HOME = join(box, 'xdg');
          process.env.npm_config_cache = join(box, 'npm-cache');
          process.env.PNPM_HOME = join(box, 'pnpm-home');
          process.env.YARN_CACHE_FOLDER = join(box, 'yarn-cache');
          process.env.GIT_SSH_COMMAND = env.sshCommand;
          process.env.GIT_TERMINAL_PROMPT = '0';
          delete process.env.SSH_AUTH_SOCK;
          delete process.env.DISPLAY;
          delete process.env.SSH_ASKPASS;
          delete process.env.SSH_ASKPASS_REQUIRE;
          Object.assign(process.env, extra);
          writeFileSync(env.askLog, '');
          const started = Date.now();

          try {
            const error = await installDependencies(app, manifest, { timeout: 60_000 }).then(
              () => undefined,
              (e: Error) => e
            );

            say({
              label,
              variant,
              ms: Date.now() - started,
              ok: error === undefined,
              askpassCalls: readFileSync(env.askLog, 'utf8').trim().split('\n').filter(Boolean).length,
              message: error === undefined ? '' : error.message.replace(/\s+/g, ' ').slice(-420),
            });
          } finally {
            for (const [k, v] of Object.entries(saved)) {
              if (v === undefined) delete process.env[k];
              else process.env[k] = v;
            }
          }
          expect(true).toBe(true);
        },
        120_000
      );
    }
  }
});
