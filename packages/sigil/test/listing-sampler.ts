import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// TEMPORARY (SIG-1166): started by `setup.ts` in the first worker of a Windows CI job, so that the
// first read of the process table in the job is made with nothing else of ours before it. It runs
// on as a process of its own and writes `sigil-1166-sampler.log` in the temporary directory, which
// `listing-probe.test.ts` prints once it is done.

export const SAMPLER_LOG: string = join(tmpdir(), 'sigil-1166-sampler.log');
const ORDER: string = 'C';

export const FFI: string = String.raw`
import { dlopen, FFIType, ptr } from 'bun:ffi';
const k = dlopen('kernel32.dll', {
  CreateToolhelp32Snapshot: { args: [FFIType.u32, FFIType.u32], returns: FFIType.ptr },
  Process32FirstW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  Process32NextW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.ptr },
  QueryFullProcessImageNameW: { args: [FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  GetProcessTimes: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  CloseHandle: { args: [FFIType.ptr], returns: FFIType.i32 },
});
const snap = k.symbols.CreateToolhelp32Snapshot(2, 0);
const buf = new Uint8Array(568);
const dv = new DataView(buf.buffer);
const rows = [];
const text = new TextDecoder('utf-16le');
dv.setUint32(0, 568, true);
let more = k.symbols.Process32FirstW(snap, ptr(buf));
while (more) {
  const pid = dv.getUint32(8, true);
  const name = text.decode(buf.slice(44, 44 + 520)).split('\0')[0];
  let path = '';
  let made = 0n;
  const h = k.symbols.OpenProcess(0x1000, 0, pid);
  if (h) {
    const name16 = new Uint8Array(1040);
    const size = new Uint32Array([520]);
    const made1 = new BigUint64Array(1);
    const spare = [new BigUint64Array(1), new BigUint64Array(1), new BigUint64Array(1)];
    if (k.symbols.QueryFullProcessImageNameW(h, 0, ptr(name16), ptr(size))) {
      path = text.decode(name16.slice(0, size[0] * 2));
    }
    if (k.symbols.GetProcessTimes(h, ptr(made1), ptr(spare[0]), ptr(spare[1]), ptr(spare[2]))) {
      made = made1[0];
    }
    k.symbols.CloseHandle(h);
  }
  rows.push(pid + '\t' + dv.getUint32(32, true) + '\t' + made + '\t' + name + '\t' + path);
  more = k.symbols.Process32NextW(snap, ptr(buf));
}
k.symbols.CloseHandle(snap);
console.log(rows.join('\n'));
`;

export const SAMPLER: string =
  String.raw`
import { spawn } from 'node:child_process';
import { uptime } from 'node:os';
import { join } from 'node:path';

const [ffi, order, forMs] = process.argv.slice(2);
const sys = process.env.SystemRoot ?? 'C:\\Windows';
const powershell = join(sys, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const flags = ['-NoProfile', '-NonInteractive', '-Command'];
const CIM = '$ProgressPreference = "SilentlyContinue"; Get-CimInstance Win32_Process | ForEach-Object { $made = 0; if ($_.CreationDate) { $made = $_.CreationDate.ToFileTimeUtc() }; "$($_.ProcessId)` +
  '`' +
  String.raw`t$($_.ParentProcessId)` +
  '`' +
  String.raw`t$made` +
  '`' +
  String.raw`t$($_.Name)` +
  '`' +
  String.raw`t$($_.ExecutablePath)" }';
const all = {
  'bun-ffi': { args: ['run', ffi], program: 'bun' },
  cim: { args: [...flags, CIM], program: powershell },
  'node-empty': { args: ['-e', '0'], program: process.execPath },
  'ps-empty': { args: [...flags, '1'], program: powershell },
};
const orders = {
  A: ['cim', 'ps-empty', 'bun-ffi', 'cim', 'node-empty'],
  B: ['ps-empty', 'cim', 'bun-ffi', 'cim', 'node-empty'],
  C: ['bun-ffi', 'cim', 'ps-empty', 'bun-ffi', 'node-empty'],
};
const started = Date.now();
const say = (value) => console.log('PROBE1166 ' + JSON.stringify(value));

function run(phase, label) {
  const from = Date.now();
  const at = { node: process.versions.node, os: Math.round(uptime()), phase, run: Math.round((from - started) / 100) / 10, time: new Date(from).toISOString() };
  return new Promise((done) => {
    let first = -1;
    let out = '';
    let err = '';
    let finished = false;
    const finish = (extra) => {
      if (finished) return;
      finished = true;
      clearTimeout(limit);
      say({ ...at, label, firstMs: first, ms: Date.now() - from, rows: out.split('\n').filter((l) => l.trim() !== '').length, ...(err === '' ? {} : { stderr: err.trim().slice(-300) }), ...extra });
      done();
    };
    const how = all[label];
    const child = spawn(how.program, how.args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const limit = setTimeout(() => { child.kill(); finish({ killed: true }); }, 90000);
    child.stdout.on('data', (c) => { first = first < 0 ? Date.now() - from : first; out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => finish({ error: e.message }));
    child.on('close', (code) => finish({ code }));
  });
}

say({ order, phase: 'start', time: new Date().toISOString(), os: Math.round(uptime()), image: process.env.ImageVersion ?? '' });
for (const label of orders[order]) await run('cold', label);
const until = Date.now() + Number(forMs);
while (Date.now() < until) {
  const tick = Date.now();
  for (const label of ['node-empty', 'ps-empty', 'cim', 'bun-ffi']) await run('sample', label);
  await new Promise((d) => setTimeout(d, Math.max(0, 15000 - (Date.now() - tick))));
}
say({ phase: 'done', time: new Date().toISOString() });
`;

/** Starts the sampler, once per job, in whichever worker comes first. */
export function startSampler(): void {
  if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true') {
    return;
  }

  try {
    closeSync(openSync(join(tmpdir(), 'sigil-1166.lock'), 'wx'));
  } catch {
    return;
  }

  const dir = join(tmpdir(), 'sigil-1166');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'ffi.js'), FFI);
  writeFileSync(join(dir, 'sampler.mjs'), SAMPLER);

  const out = openSync(SAMPLER_LOG, 'a');

  spawn(
    process.execPath,
    [join(dir, 'sampler.mjs'), join(dir, 'ffi.js'), ORDER, String(14 * 60_000)],
    { detached: true, stdio: ['ignore', out, out], windowsHide: true }
  ).unref();
}
