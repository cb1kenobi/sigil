// TEMPORARY (SIG-1102): prints what scripts/shared-pipe-mode.mjs sees on this runner.
// Removed before the final push.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { release } from 'node:os';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';

const script = fileURLToPath(new URL('../scripts/shared-pipe-mode.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('..', import.meta.url));

const run = (command: string, args: string[]): string => {
  const out = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 100_000 });
  return `${out.stdout}${out.stderr}${out.error ? `error: ${out.error.message}` : ''}`;
};

describe.skipIf(process.platform === 'win32')('SIG-1102 probe', () => {
  it('prints the platform', () => {
    let proc = '';
    try {
      proc = readFileSync('/proc/version', 'utf8').trim();
    } catch {}
    console.log(
      `SIG1102 platform=${process.platform} arch=${process.arch} node=${process.version} libuv=${process.versions.uv} kernel=${release()} ${proc}\n` +
        `SIG1102 bun: ${run('bun', ['-v']).trim()}`
    );
  });
  it('pipes', { timeout: 120_000 }, () => {
    console.log(`SIG1102 --pipe node ${process.version}\n${run(process.execPath, [script])}`);
  });
  it('terminal', { timeout: 120_000 }, () => {
    console.log(
      `SIG1102 --terminal node ${process.version}\n${run('bun', [script, '--terminal'])}`
    );
  });
  it('read', { timeout: 120_000 }, () => {
    console.log(
      `SIG1102 --read node ${process.version}\n${run(process.execPath, [script, '--read'])}`
    );
  });
});
