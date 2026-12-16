// SIG-1084: temporary. Puts each manager in a directory of its own and writes PROBE_MANAGERS to GITHUB_ENV.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const win = process.platform === 'win32';
const root = join(process.env.RUNNER_TEMP, 'managers');
mkdirSync(root, { recursive: true });
const where = (name) => spawnSync(win ? 'where' : 'which', [name], { encoding: 'utf8' }).stdout.split(/\r?\n/).find(Boolean);
const dirs = {};
const log = (m) => console.log(`SETUP ${m}`);
const npm = (args) => execFileSync(win ? 'npm.cmd' : 'npm', args, { encoding: 'utf8', shell: win, stdio: ['ignore', 'pipe', 'pipe'] });

dirs.npm = dirname(where('node'));
log(`npm dir ${dirs.npm}: ${readdirSync(dirs.npm).join(' ')}`);

for (const [label, spec] of [['pnpm', 'pnpm@12.29.0'], ['yarn', 'yarn@1.22.22']]) {
  const prefix = join(root, label);
  mkdirSync(prefix, { recursive: true });
  writeFileSync(join(prefix, 'package.json'), '{}');
  npm(['install', '--prefix', prefix, spec, '--no-audit', '--no-fund']);
  dirs[label] = join(prefix, 'node_modules', '.bin');
  log(`${label} dir ${dirs[label]}: ${readdirSync(dirs[label]).join(' ')}`);
}

const bun = where('bun');
if (bun) {
  dirs.bun = dirname(bun);
  log(`bun dir ${dirs.bun}: ${readdirSync(dirs.bun).join(' ')}`);
}

try {
  const asset = win ? 'pnpm-win32-x64.zip' : process.platform === 'darwin' ? `pnpm-darwin-${process.arch === 'arm64' ? 'arm64' : 'x64'}.tar.gz` : 'pnpm-linux-x64.tar.gz';
  const res = await fetch(`https://github.com/pnpm/pnpm/releases/download/v12.29.0/${asset}`);
  if (!res.ok) throw new Error(`${res.status}`);
  const file = join(root, asset);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  const dest = join(root, 'pnpm-exe');
  mkdirSync(dest, { recursive: true });
  execFileSync(win ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar', [win ? '-xf' : '-xzf', file, '-C', dest]);
  dirs['pnpm-exe'] = dest;
  log(`pnpm-exe dir ${dest}: ${readdirSync(dest).join(' ')}`);
} catch (e) {
  log(`no standalone pnpm: ${e.message}`);
}

for (const [label, dir] of Object.entries(dirs)) {
  const out = spawnSync(join(dir, label === 'npm' ? (win ? 'npm.cmd' : 'npm') : label === 'pnpm-exe' ? (win ? 'pnpm.exe' : 'pnpm') : label + (win && label !== 'bun' ? '.cmd' : win ? '.exe' : '')), ['--version'], { encoding: 'utf8', shell: win });
  log(`${label} --version: ${(out.stdout + out.stderr).trim().split('\n')[0]} (status ${out.status})`);
}

appendFileSync(process.env.GITHUB_ENV, `PROBE_MANAGERS=${JSON.stringify(dirs)}\n`);
