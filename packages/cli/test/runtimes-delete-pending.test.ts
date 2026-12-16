import { releaseHolders } from '../../sigil/test/executable.ts';
import { tempDir } from './temp.ts';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// PROBE for SIG-1197: what Windows answers for a directory removed while another process holds it.
const WINDOWS = process.platform === 'win32';
const box = tempDir('sigil-pending-');
const pids = join(box, 'holders.log');

function outcome(label: string, fn: () => unknown): { step: string; result: string } {
  try {
    const value = fn();

    return { step: label, result: `ok ${typeof value === 'string' ? value : ''}`.trim() };
  } catch (error) {
    const { code, syscall } = error as NodeJS.ErrnoException;

    return { step: label, result: `${code} ${syscall}` };
  }
}

async function hold(dir: string, kind: 'cwd' | 'opendir' | 'watch', ready: string): Promise<void> {
  const code =
    kind === 'cwd'
      ? ''
      : kind === 'opendir'
        ? `globalThis.h = require('node:fs').opendirSync(process.env.DIR);`
        : `globalThis.h = require('node:fs').watch(process.env.DIR, () => {});`;
  const child = spawn(
    process.execPath,
    [
      '-e',
      `${code} require('node:fs').writeFileSync(process.env.HOLD_READY, '1'); setTimeout(() => {}, 600000)`,
    ],
    {
      cwd: kind === 'cwd' ? dir : box,
      detached: true,
      env: { ...process.env, DIR: dir, HOLD_READY: ready },
      stdio: 'ignore',
      windowsHide: true,
    }
  );

  child.unref();
  writeFileSync(pids, `${readFileSync(pids, 'utf-8')}${child.pid}\n`);

  const until = Date.now() + 30_000;

  while (!existsSync(ready) && Date.now() < until) {
    await new Promise((done) => setTimeout(done, 50));
  }

  expect(existsSync(ready)).toBe(true);
}

afterEach(async () => {
  await releaseHolders(pids);
});

describe.runIf(WINDOWS)('a directory removed while another process holds it (SIG-1197)', () => {
  for (const kind of ['cwd', 'opendir', 'watch'] as const) {
    it(`should record what each step answers: ${kind}`, async () => {
      expect(box.startsWith(tmpdir())).toBe(true);
      writeFileSync(pids, '');

      const root = join(box, `root-${kind}`);
      const dir = join(root, 'triple');

      mkdirSync(dir, { recursive: true });
      await hold(dir, kind, join(box, `ready-${kind}`));

      const steps = [
        outcome('rmdir', () => rmdirSync(dir)),
        outcome('exists', () => String(existsSync(dir))),
        outcome('stat', () => String(statSync(dir).isDirectory())),
        outcome('mkdir inside', () => mkdirSync(join(dir, 'x'))),
        outcome('mkdtemp inside', () => mkdtempSync(join(dir, 'p-'))),
        outcome('mkdir recursive dir', () => mkdirSync(dir, { recursive: true })),
        outcome('mkdtemp after mkdir', () => mkdtempSync(join(dir, 'q-'))),
        outcome('exists after', () => String(existsSync(dir))),
      ];

      console.info(`PROBE ${kind}: ${JSON.stringify(steps)}`);
      await releaseHolders(pids);
      writeFileSync(pids, '');
      console.info(
        `PROBE ${kind} released: ${JSON.stringify([
          outcome('exists', () => String(existsSync(dir))),
          outcome('mkdtemp', () => mkdtempSync(join(dir, 'r-'))),
          outcome('mkdir recursive dir', () => mkdirSync(dir, { recursive: true })),
          outcome('mkdtemp', () => mkdtempSync(join(dir, 's-'))),
        ])}`
      );
    }, 90_000);
  }
});
