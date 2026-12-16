// SIG-1084 items 1 and 3: temporary probe. How each real manager's tree ends under the installer's
// stop, and whether killing the manager alone would have ended it.
import { installDependencies } from '../../../src/extensions/install/dependencies.js';
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const win = process.platform === 'win32';
// resolved before a test narrows PATH, which would take the lister and git away
const PS = win
  ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : ['/bin/ps', '/usr/bin/ps'].find((p) => existsSync(p)) ?? 'ps';
const REAL_GIT = spawnSync(win ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe') : '/usr/bin/which', ['git'], { encoding: 'utf8' }).stdout.split(/\r?\n/)[0]!.trim();
const dirs: Record<string, string> = JSON.parse(process.env.PROBE_MANAGERS ?? '{}');
const out = process.env.PROBE_OUT;
const say = (line: unknown): void => {
  const text = `PROBE3 ${JSON.stringify(line)}`;
  console.log(text);
  if (out) appendFileSync(out, `${text}\n`);
};
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

interface Row {
  cmd: string;
  name: string;
  pid: number;
  ppid: number;
}

async function table(): Promise<Row[]> {
  const ps = win
    ? spawn(PS, ['-NoProfile', '-NonInteractive', '-Command', '$ProgressPreference = "SilentlyContinue"; Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.Name)`t$($_.CommandLine)" }'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    : spawn(PS, ['-axo', 'pid=,ppid=,comm=,args='], { stdio: ['ignore', 'pipe', 'ignore'] });
  let text = '';
  ps.stdout!.on('data', (c) => (text += c));
  await new Promise((done) => ps.once('close', done));
  const rows: Row[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (win) {
      const [pid, ppid, name, ...cmd] = line.split('\t');
      if (pid && /^\d+$/.test(pid)) rows.push({ cmd: cmd.join('\t'), name: name ?? '', pid: Number(pid), ppid: Number(ppid) });
    } else {
      const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/.exec(line);
      if (m) rows.push({ cmd: m[4]!, name: m[3]!, pid: Number(m[1]), ppid: Number(m[2]) });
    }
  }
  return rows;
}

function under(all: Row[], top: number): Row[] {
  const found: Row[] = [];
  const seen = new Set([top]);
  for (let again = true; again; ) {
    again = false;
    for (const one of all) {
      if (seen.has(one.ppid) && !seen.has(one.pid)) {
        seen.add(one.pid);
        found.push(one);
        again = true;
      }
    }
  }
  return found;
}

const short = (row: Row): string => `${row.pid}<${row.ppid} ${row.name} ${row.cmd.replace(/\s+/g, ' ').slice(0, 110)}`;

function git(): string {
  if (win) {
    return dirname(REAL_GIT);
  }
  const bin = join(mkdtempSync(join(tmpdir(), 'p3git-')), 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nexec "${REAL_GIT}" "$@"\n`, { mode: 0o755 });
  return bin;
}

function nodeOnly(): string {
  const bin = join(mkdtempSync(join(tmpdir(), 'p3node-')), 'bin');
  mkdirSync(bin);
  copyFileSync(process.execPath, join(bin, win ? 'node.exe' : 'node'));
  if (!win) chmodSync(join(bin, 'node'), 0o755);
  return bin;
}

const ARGS: Record<string, string[]> = {
  bun: ['install', '--production', '--omit=peer', '--ignore-scripts', '--no-save'],
  npm: ['install', '--omit=dev', '--legacy-peer-deps', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', '--loglevel=error'],
  pnpm: ['install', '--prod', '--ignore-scripts', '--ignore-workspace', '--no-lockfile', '--config.auto-install-peers=false', '--ignore-pnpmfile', '--config.manage-package-manager-versions=false'],
  yarn: ['install', '--production', '--ignore-scripts', '--no-lockfile', '--non-interactive'],
};

function find(dir: string, name: string): string | undefined {
  for (const file of existsSync(dir) ? readdirSync(dir) : []) {
    const lower = file.toLowerCase();
    if (win ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`].includes(lower) : lower === name) return join(dir, file);
  }
  return undefined;
}

/** A server that takes a request and never answers it, and says when one came. */
async function hang(): Promise<{ close: () => void; port: number; requested: Promise<void> }> {
  const sockets = new Set<Socket>();
  let ask!: () => void;
  const requested = new Promise<void>((done) => (ask = done));
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.once('data', ask);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    close: () => {
      for (const s of sockets) s.destroy();
      server.close();
    },
    port: (server.address() as { port: number }).port,
    requested,
  };
}

const NAMES = Object.keys(dirs);

describe.skipIf(NAMES.length === 0)('probe: real managers', () => {
  for (const label of NAMES) {
    const name = label.replace(/-.*$/, '');

    for (const how of ['installer', 'manager-alone'] as const) {
      it(
        `${label} ${how}`,
        async () => {
          const server = await hang();
          const box = mkdtempSync(join(tmpdir(), 'p3box-'));
          const app = join(box, 'app');
          mkdirSync(app);
          const manifest = { dependencies: { left: `git+http://127.0.0.1:${server.port}/left.git` } };
          writeFileSync(join(app, 'package.json'), JSON.stringify(manifest));
          const saved: Record<string, string | undefined> = Object.fromEntries(['PATH','Path','BUN_INSTALL_CACHE_DIR','XDG_CACHE_HOME','npm_config_cache','PNPM_HOME','YARN_CACHE_FOLDER'].map((k) => [k, process.env[k]]));
          const paths = [dirs[label]!, ...(name === 'npm' ? [] : [nodeOnly()]), git()];
          process.env.PATH = paths.join(delimiter);
          if (win) process.env.Path = process.env.PATH;
          process.env.BUN_INSTALL_CACHE_DIR = join(box, 'bun-cache');
          process.env.XDG_CACHE_HOME = join(box, 'xdg');
          process.env.npm_config_cache = join(box, 'npm-cache');
          process.env.PNPM_HOME = join(box, 'pnpm-home');
          process.env.YARN_CACHE_FOLDER = join(box, 'yarn-cache');

          const baseline = new Set((await table()).map((r) => r.pid));
          let tree: Row[] = [];
          let reads = 0;
          const readTree = async (): Promise<void> => {
            await server.requested;
            for (let i = 0; i < 30; i++) {
              const all = await table();
              reads++;
              const mine = under(all, process.pid).filter((r) => !baseline.has(r.pid) && !/powershell|^ps$|conhost/i.test(r.name));
              if (mine.some((r) => /git/i.test(r.name) || /git/i.test(r.cmd.split(' ')[0] ?? ''))) {
                tree = mine;
                return;
              }
              tree = mine;
              await sleep(200);
            }
          };

          let result: Record<string, unknown> = {};
          const started = Date.now();

          try {
            if (how === 'installer') {
              const reading = readTree();
              const error = await installDependencies(app, manifest, { timeout: win ? 25_000 : 15_000 }).then(
                () => undefined,
                (e: Error) => e
              );
              result = { elapsed: Date.now() - started, message: String(error?.message ?? 'resolved').slice(0, 260) };
              await server.requested.catch(() => undefined);
              await Promise.race([reading, sleep(1000)]);
            } else {
              const path = find(dirs[label]!, name)!;
              const shell = /\.(cmd|bat)$/i.test(path);
              const child: ChildProcess = spawn(shell ? [`"${path}"`, ...ARGS[name]!].join(' ') : path, shell ? [] : ARGS[name]!, {
                cwd: app,
                detached: !win && !shell,
                env: process.env,
                shell: shell ? (process.env.ComSpec ?? process.env.COMSPEC ?? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe")) : false,
                stdio: ['ignore', 'pipe', 'pipe'],
                windowsHide: true,
              });
              child.stdout!.resume();
              child.stderr!.resume();
              await Promise.race([readTree(), sleep(60_000)]);
              result = { managerPid: child.pid };
              child.kill(win ? undefined : 'SIGKILL');
              await sleep(4000);
            }

            const after = await table();
            const alive = tree.filter((t) => after.some((a) => a.pid === t.pid && a.name === t.name));

            say({
              label,
              how,
              platform: process.platform,
              reads,
              tree: tree.map(short),
              survivors: alive.map(short),
              ...result,
            });

            for (const s of alive) {
              try {
                process.kill(s.pid, 'SIGKILL');
              } catch {}
            }
          } finally {
            server.close();
            for (const [k, v] of Object.entries(saved)) {
              if (v === undefined) delete process.env[k];
              else process.env[k] = v;
            }
          }
          expect(true).toBe(true);
        },
        180_000
      );
    }
  }
});
