import { tempDir } from '../../temp.js';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { uptime } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';

// TEMPORARY (SIG-1166): a probe of how long a first read of the process table takes on a hosted
// Windows runner, and what a cheaper read would take. Removed before the PR is finished.

const WIN = process.platform === 'win32';
const ORDER: string = 'A';
const SAMPLE_FOR = Number(process.env.PROBE_FOR ?? 10 * 60_000);
const EVERY = 15_000;

const CIM =
  '$ProgressPreference = "SilentlyContinue"; Get-CimInstance Win32_Process | ForEach-Object { $made = 0; if ($_.CreationDate) { $made = $_.CreationDate.ToFileTimeUtc() }; "$($_.ProcessId)`t$($_.ParentProcessId)`t$made`t$($_.Name)`t$($_.ExecutablePath)" }';
const CIM_PROPS =
  '$ProgressPreference = "SilentlyContinue"; Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,Name,ExecutablePath | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)" }';

const FFI = `
import { dlopen, FFIType, ptr } from 'bun:ffi';
const k = dlopen('kernel32.dll', {
  CreateToolhelp32Snapshot: { args: [FFIType.u32, FFIType.u32], returns: FFIType.ptr },
  Process32FirstW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  Process32NextW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  CloseHandle: { args: [FFIType.ptr], returns: FFIType.i32 },
});
const snap = k.symbols.CreateToolhelp32Snapshot(2, 0);
const buf = new Uint8Array(568);
const dv = new DataView(buf.buffer);
const rows = [];
dv.setUint32(0, 568, true);
let more = k.symbols.Process32FirstW(snap, ptr(buf));
while (more) {
  const name = new TextDecoder('utf-16le').decode(buf.slice(44, 44 + 520)).split('\\0')[0];
  rows.push(dv.getUint32(8, true) + '\\t' + dv.getUint32(32, true) + '\\t' + name);
  more = k.symbols.Process32NextW(snap, ptr(buf));
}
k.symbols.CloseHandle(snap);
console.log(rows.join('\\n'));
`;

interface Candidate {
  args: string[];
  program: string;
}

function candidates(ffi: string): Record<string, Candidate> {
  const sys = process.env.SystemRoot ?? process.env.SYSTEMROOT ?? 'C:\\Windows';
  const powershell = join(sys, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const flags = ['-NoProfile', '-NonInteractive', '-Command'];

  if (!WIN) {
    return {
      cim: { args: ['-axo', 'pid=,ppid=,command='], program: 'ps' },
      'node-empty': { args: ['-e', '0'], program: process.execPath },
    };
  }

  return {
    'bun-empty': { args: ['-e', '0'], program: 'bun' },
    'bun-ffi': { args: ['run', ffi], program: 'bun' },
    cim: { args: [...flags, CIM], program: powershell },
    'cim-props': { args: [...flags, CIM_PROPS], program: powershell },
    'cmd-empty': { args: ['/d', '/c', 'exit 0'], program: join(sys, 'System32', 'cmd.exe') },
    'node-empty': { args: ['-e', '0'], program: process.execPath },
    'ps-empty': { args: [...flags, '1'], program: powershell },
    tasklist: { args: ['/fo', 'csv', '/nh'], program: join(sys, 'System32', 'tasklist.exe') },
    wmic: {
      args: [
        'process',
        'get',
        'ProcessId,ParentProcessId,CreationDate,Name,ExecutablePath',
        '/format:csv',
      ],
      program: join(sys, 'System32', 'wbem', 'WMIC.exe'),
    },
  };
}

const ORDERS: Record<string, string[]> = {
  // the current listing cold, then what it is made of, then the alternatives
  A: ['cim', 'ps-empty', 'cim', 'wmic', 'bun-ffi', 'tasklist', 'cim-props', 'node-empty'],
  // PowerShell on its own first, so that the first CIM is warm in PowerShell and cold in WMI
  B: ['ps-empty', 'cim', 'cim', 'wmic', 'bun-ffi', 'tasklist', 'cim-props', 'node-empty'],
  // neither PowerShell nor WMI before the first, then each
  C: ['bun-ffi', 'bun-ffi', 'cim', 'ps-empty', 'wmic', 'cim-props', 'tasklist', 'node-empty'],
  // WMI through wmic first
  D: ['wmic', 'cim', 'ps-empty', 'bun-ffi', 'cim-props', 'tasklist', 'node-empty'],
};

const SAMPLED = ['node-empty', 'ps-empty', 'cim', 'bun-ffi', 'wmic'];

const started = Date.now();

function run(phase: string, label: string, how: Candidate | undefined): Promise<void> {
  const from = Date.now();
  const at = {
    node: process.versions.node,
    os: Math.round(uptime()),
    phase,
    run: Math.round((from - started) / 100) / 10,
    time: new Date(from).toISOString(),
  };

  return new Promise((done) => {
    if (how === undefined) {
      console.info(`PROBE1166 ${JSON.stringify({ ...at, label, skipped: true })}`);
      done();
      return;
    }

    let first = -1;
    let out = '';
    let err = '';
    let finished = false;
    const finish = (extra: Record<string, unknown>) => {
      if (finished) {
        return;
      }

      finished = true;
      clearTimeout(limit);
      console.info(
        `PROBE1166 ${JSON.stringify({
          ...at,
          label,
          firstMs: first,
          ms: Date.now() - from,
          rows: out.split('\n').filter((line) => line.trim() !== '').length,
          ...(err === '' ? {} : { stderr: err.trim().slice(-200) }),
          ...extra,
        })}`
      );
      done();
    };
    const child = spawn(how.program, how.args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const limit = setTimeout(() => {
      child.kill();
      finish({ killed: true });
    }, 90_000);

    child.stdout.on('data', (chunk: Buffer) => {
      first = first < 0 ? Date.now() - from : first;
      out += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => void (err += chunk.toString()));
    child.on('error', (error) => finish({ error: error.message }));
    child.on('close', (code) => finish({ code }));
  });
}

describe('listing probe (SIG-1166)', () => {
  it(
    'should measure a cold first read of the process table, and then sample the job',
    { timeout: SAMPLE_FOR + 15 * 60_000 },
    async () => {
      const box = tempDir('sigil-listing-probe-');
      const ffi = join(box, 'ffi.js');

      writeFileSync(ffi, FFI);

      const all = candidates(ffi);

      console.info(
        `PROBE1166 ${JSON.stringify({
          arch: process.arch,
          env: process.env.RUNNER_NAME ?? '',
          image: process.env.ImageVersion ?? '',
          order: ORDER,
          phase: 'start',
          platform: process.platform,
          time: new Date().toISOString(),
        })}`
      );

      for (const label of WIN ? ORDERS[ORDER]! : ['cim', 'node-empty']) {
        await run('cold', label, all[label]);
      }

      const until = Date.now() + SAMPLE_FOR;

      while (Date.now() < until) {
        const tick = Date.now();

        for (const label of WIN ? SAMPLED : ['cim', 'node-empty']) {
          await run('sample', label, all[label]);
        }

        await new Promise((done) => setTimeout(done, Math.max(0, EVERY - (Date.now() - tick))));
      }
    }
  );
});
