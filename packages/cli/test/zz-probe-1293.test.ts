import {
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';

// TEMPORARY: SIG-1293 measurement, deleted before the PR is ready
it('probe', () => {
  const out: string[] = [];
  const log = (k: string, v: unknown) =>
    out.push(
      `PROBE1293 ${k} = ${typeof v === 'string' ? v : JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? `${x}n` : x))}`
    );
  const d = mkdtempSync(join(tmpdir(), 'probe-'));
  log('platform', process.platform);
  log('tmpdir', tmpdir());
  log('tmpdir.native', realpathSync.native(tmpdir()));
  log('tmpdir.js', realpathSync(tmpdir()));
  const id = (p: string, l = false) => {
    try {
      const s = (l ? lstatSync : statSync)(p, { bigint: true });
      return { dev: s.dev, ino: s.ino, nlink: s.nlink, link: s.isSymbolicLink() };
    } catch (e) {
      return String((e as Error).message);
    }
  };
  mkdirSync(join(d, 'Çafé'));
  mkdirSync(join(d, 'Other'));
  writeFileSync(join(d, 'Çafé', 'Tool.txt'), 'x');
  writeFileSync(join(d, 'Other', 'Tool.txt'), 'x');
  linkSync(join(d, 'Çafé', 'Tool.txt'), join(d, 'Çafé', 'Hard.txt'));
  log('file', id(join(d, 'Çafé', 'Tool.txt')));
  log('file.upperCase', id(join(d, 'ÇAFÉ', 'TOOL.TXT')));
  log('file.lowerCase', id(join(d, 'çafé', 'tool.txt')));
  log('hard', id(join(d, 'Çafé', 'Hard.txt')));
  log('other', id(join(d, 'Other', 'Tool.txt')));
  log('dir', id(join(d, 'Çafé')));
  log('native.upper', realpathSync.native(join(d, 'ÇAFÉ', 'TOOL.TXT')));
  log('js.upper', realpathSync(join(d, 'ÇAFÉ', 'TOOL.TXT')));
  log('native.lower.dir', realpathSync.native(join(d, 'çafé')));
  try {
    mkdirSync(join(d, 'k'));
    mkdirSync(join(d, 'K'));
    log('kelvin', 'distinct');
  } catch (e) {
    log('kelvin', (e as NodeJS.ErrnoException).code ?? String(e));
  }
  try {
    mkdirSync(join(d, 'ß'));
    mkdirSync(join(d, 'SS'));
    log('sharp-s', 'distinct');
  } catch (e) {
    log('sharp-s', (e as NodeJS.ErrnoException).code ?? String(e));
  }
  try {
    mkdirSync(join(d, 'İ'));
    mkdirSync(join(d, 'i'));
    log('dotted-I', 'distinct');
  } catch (e) {
    log('dotted-I', (e as NodeJS.ErrnoException).code ?? String(e));
  }
  try {
    symlinkSync(join(d, 'Other'), join(d, 'junction'), 'junction');
    log('junction.lstat', id(join(d, 'junction'), true));
    log('junction.native', realpathSync.native(join(d, 'junction')));
    log('junction.native.file', realpathSync.native(join(d, 'junction', 'tool.txt')));
  } catch (e) {
    log('junction', String(e));
  }
  try {
    symlinkSync(join(d, 'Other', 'Tool.txt'), join(d, 'flink'), 'file');
    log('filelink.lstat', id(join(d, 'flink'), true));
    log('filelink.native', realpathSync.native(join(d, 'flink')));
  } catch (e) {
    log('filelink', String(e));
  }
  if (process.platform === 'win32') {
    const { spawnSync } = require('node:child_process');
    const r = spawnSync('cmd', ['/c', 'dir', '/x', '/b', tmpdir().replace(/[^\\]+$/, '')], {
      encoding: 'utf8',
    });
    log('dir /x of tmp parent', String(r.stdout).split('\n').slice(0, 15).join(' | '));
  }
  console.log(out.join('\n'));
  rmSync(d, { force: true, recursive: true });
});
