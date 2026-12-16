// SIG-1084 item 1: does `taskkill /T` do the work on Windows, or does libuv's job object end the tree anyway?
// Temporary probe. `node item1.mjs` is the orchestrator; it runs `node item1.mjs host ...` per variant.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const win = process.platform === 'win32';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
const read = (dir, name) => {
  const p = join(dir, name);
  return existsSync(p) ? Number(readFileSync(p, 'utf8')) : undefined;
};

const [, , mode, variant, action, dir] = process.argv;

if (mode === 'grand') {
  writeFileSync(join(variant, 'grand.pid'), String(process.pid));
  setInterval(() => {}, 1000);
} else if (mode === 'mid') {
  // the manager stand-in: starts the grandchild the way `variant` says, holding its stdout
  const options = { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true };
  writeFileSync(join(dir, 'mid.pid'), String(process.pid));
  if (variant === 'inherit') {
    spawn(process.execPath, [self, 'grand', dir], options);
  } else if (variant === 'detached') {
    spawn(process.execPath, [self, 'grand', dir], { ...options, detached: true });
  } else if (variant === 'cmd') {
    // a launcher that is not node: cmd.exe starts it
    spawn(`"${process.execPath}" "${self}" grand "${dir}"`, [], { ...options, shell: true });
  } else if (variant === 'ping-inherit' || variant === 'ping-pipe' || variant === 'node-pipe') {
    // a program that is not node, and the stdio a manager gives a git (pipes)
    const piped = variant !== 'ping-inherit';
    const argv = variant === 'node-pipe' ? [process.execPath, [self, 'grand', dir]] : win ? ['ping', ['-n', '300', '127.0.0.1']] : ['sleep', ['300']];
    const g = spawn(argv[0], argv[1], { ...options, stdio: piped ? ['ignore', 'pipe', 'pipe'] : options.stdio });
    if (piped) { g.stdout.resume(); g.stderr.resume(); }
    writeFileSync(join(dir, 'grand.pid'), String(g.pid));
  } else if (variant === 'launcher') {
    // a launcher that starts the real thing and leaves: the grandchild is orphaned
    spawn(process.execPath, [self, 'grand', dir], { ...options, detached: true }).unref();
    setTimeout(() => process.exit(0), 1500);
  }
  setInterval(() => {}, 1000);
} else if (mode === 'host') {
  // what `run()` is: spawns the manager the way it does, and stops it the way `expire()` does
  mkdirSync(dir, { recursive: true });
  const mid = spawn(process.execPath, [self, 'mid', variant, action, dir], {
    cwd: dir,
    detached: !win,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  mid.stdout.resume();
  mid.stderr.resume();
  for (let i = 0; i < 100 && read(dir, 'grand.pid') === undefined; i++) await sleep(100);
  await sleep(1500);
  writeFileSync(join(dir, 'host.pid'), String(process.pid));
  writeFileSync(join(dir, 'midchild.pid'), String(mid.pid));
  let said = '';
  if (action === 'kill-manager') {
    if (win) mid.kill();
    else mid.kill('SIGKILL');
    await sleep(3000);
  } else if (action === 'tree') {
    if (win) {
      const k = spawnSync(join(process.env.SystemRoot, 'System32', 'taskkill.exe'), ['/pid', String(mid.pid), '/T', '/F'], { encoding: 'utf8' });
      said = `exit ${k.status}: ${(k.stdout + k.stderr).trim().replace(/\s+/g, ' ')}`;
      mid.kill();
    } else {
      process.kill(-mid.pid, 'SIGKILL');
    }
    await sleep(3000);
  } else if (action === 'host-exits') {
    process.exit(0);
  } else if (action === 'host-killed') {
    writeFileSync(join(dir, 'ready'), '1');
    await sleep(60000);
  }
  writeFileSync(join(dir, 'result.json'), JSON.stringify({ said }));
  process.exit(0);
} else {
  const root = mkdtempSync(join(tmpdir(), 'probe1-'));
  console.log(`PROBE1 env ${JSON.stringify({ platform: process.platform, node: process.version, release: process.release.name })}`);
  const variants = ['ping-inherit', 'ping-pipe', 'node-pipe', 'inherit'];
  const actions = ['kill-manager', 'host-killed'];
  for (const variant of variants) {
    for (const action of actions) {
      const dir = join(root, `${variant}-${action}`);
      mkdirSync(dir, { recursive: true });
      const host = spawn(process.execPath, [self, 'host', variant, action, dir], { stdio: 'ignore', windowsHide: true });
      let hostExit;
      host.once('exit', (c) => (hostExit = c));
      if (action === 'host-killed') {
        for (let i = 0; i < 150 && !existsSync(join(dir, 'ready')); i++) await sleep(100);
        if (win) spawnSync(join(process.env.SystemRoot, 'System32', 'taskkill.exe'), ['/pid', String(host.pid), '/F']);
        else host.kill('SIGKILL');
        await sleep(3000);
      } else {
        for (let i = 0; i < 200 && hostExit === undefined; i++) await sleep(100);
        if (action === 'host-exits') await sleep(3000);
      }
      const grand = read(dir, 'grand.pid');
      const mid = read(dir, 'mid.pid');
      const result = existsSync(join(dir, 'result.json')) ? JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')) : {};
      console.log(
        `PROBE1 ${JSON.stringify({ variant, action, grand: grand === undefined ? 'never started' : alive(grand) ? 'ALIVE' : 'gone', manager: mid === undefined ? '?' : alive(mid) ? 'ALIVE' : 'gone', ...result })}`
      );
      for (const pid of [grand, mid]) {
        if (pid !== undefined && alive(pid)) {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {}
        }
      }
    }
  }
  process.exit(0);
}
