import { tempDir } from '../../temp.js';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// TEMPORARY probe for SIG-1162: removed before the PR is done.
const WINDOWS = process.platform === 'win32';
const SYSTEM = process.env.SystemRoot ?? 'C:\\Windows';
const POWERSHELL = join(SYSTEM, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const PWSH = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';

const RUNNER = `
const { spawn, spawnSync } = require('node:child_process');
const { existsSync, openSync, readFileSync, writeFileSync } = require('node:fs');
const SYSTEM = process.env.SystemRoot || 'C:\\\\Windows';

module.exports = async function run(v, box, wait) {
  const mark = box + '\\\\mark-' + v.name;
  const log = box + '\\\\log-' + v.name;
  const stdio = v.stdio === 'ignore' ? 'ignore'
    : v.stdio === 'file' ? ['ignore', openSync(log, 'a'), openSync(log, 'a')]
    : v.stdio === 'inherit' ? 'inherit'
    : ['pipe', 'pipe', 'pipe'];
  const env = v.env === 'minimal'
    ? { SystemRoot: SYSTEM, PROBE_MARK: mark, PATH: box }
    : { ...process.env, PROBE_MARK: mark };
  let args;
  if (v.kind === 'node') args = ['-e', "require('node:fs').writeFileSync(process.env.PROBE_MARK, String(process.pid)); setTimeout(() => {}, 30000)"];
  else if (v.kind === 'cmd') args = ['/d', '/s', '/c', 'echo cmd>%PROBE_MARK%'];
  else if (v.kind === 'command') args = ['-NoProfile', '-NonInteractive', '-Command', "[IO.File]::WriteAllText($env:PROBE_MARK, [string]$PID); Start-Sleep -Seconds 30"];
  else if (v.kind === 'bare') args = ['-File', box + '\\\\probe.ps1'];
  else if (v.kind === 'exit7') args = ['-NoProfile', '-NonInteractive', '-Command', 'exit 7'];
  else if (v.kind === 'version') args = ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()'];
  else if (v.kind === 'help') args = ['-?'];
  else if (v.kind === 'flags') args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', box + '\\\\flags.ps1'];
  else if (v.kind === 'cmdlet') args = ['-NoProfile', '-NonInteractive', '-Command', "Set-Content -LiteralPath $env:PROBE_MARK -Value $PID; Start-Sleep -Seconds 30"];
  else args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'].concat(v.hidden ? ['-WindowStyle', 'Hidden'] : [], ['-File', box + '\\\\probe.ps1']);
  const command = v.kind === 'node' ? process.execPath : v.kind === 'cmd' ? (process.env.ComSpec || SYSTEM + '\\\\System32\\\\cmd.exe') : v.exe;
  const result = { name: v.name };
  const t0 = Date.now();
  let out = '';
  const child = spawn(command, args, { detached: v.detached, env, stdio, windowsHide: v.hide !== false });
  result.pid = child.pid;
  if (v.stdio === 'pipe') { child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; }); }
  child.once('error', (e) => { result.error = e.message; });
  child.once('exit', (code, signal) => { result.exit = { code, hex: code === null ? null : (code >>> 0).toString(16), signal, ms: Date.now() - t0 }; });
  while (Date.now() - t0 < (v.wait || wait) && !existsSync(mark) && !(result.exit && Date.now() - t0 > result.exit.ms + 1000)) await new Promise((r) => setTimeout(r, 50));
  if (existsSync(mark)) { result.markMs = Date.now() - t0; result.mark = readFileSync(mark, 'utf-8').trim(); await new Promise((r) => setTimeout(r, 500)); }
  if (existsSync(mark + '.info')) result.info = readFileSync(mark + '.info', 'utf-8').trim();
  if (existsSync(mark + '.results')) result.results = readFileSync(mark + '.results', 'utf-8').trim().split(/\r?\n/);
  if (existsSync(mark + '.err')) result.err = readFileSync(mark + '.err', 'utf-8').trim();
  if (!result.mark) {
    const q = spawnSync(SYSTEM + '\\\\System32\\\\tasklist.exe', ['/FI', 'PID eq ' + child.pid, '/FO', 'LIST', '/V'], { encoding: 'utf-8' });
    result.tasklist = (q.stdout || '').replace(/\\s+/g, ' ').trim();
    const g = spawnSync(POWERSHELL_EXE, ['-NoProfile', '-NonInteractive', '-Command', 'Get-Process -Id ' + child.pid + ' | Format-List Id,CPU,HandleCount,Responding,Threads | Out-String -Width 200'], { encoding: 'utf-8', windowsHide: true, timeout: 20000 });
    result.process = ((g.stdout || '') + (g.stderr || '')).replace(/\\s+/g, ' ').trim().slice(0, 400);
  }
  if (v.stdio === 'file' && existsSync(log)) result.output = readFileSync(log, 'utf-8').trim().slice(0, 600);
  if (v.stdio === 'pipe') result.output = out.trim().slice(0, 600);
  spawnSync(SYSTEM + '\\\\System32\\\\taskkill.exe', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  return result;
};
const POWERSHELL_EXE = SYSTEM + '\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe';
if (require.main === module) {
  const [, , file, outFile] = process.argv;
  const { v, box, wait } = JSON.parse(readFileSync(file, 'utf-8'));
  module.exports(v, box, wait).then((r) => { writeFileSync(outFile, JSON.stringify(r)); process.exit(0); });
}
`;

const PS1 = `[IO.File]::WriteAllText($env:PROBE_MARK, [string]$PID)
try { [IO.File]::WriteAllText($env:PROBE_MARK + '.info', 'interactive=' + [Environment]::UserInteractive + ' inredir=' + [Console]::IsInputRedirected + ' outredir=' + [Console]::IsOutputRedirected + ' host=' + $Host.Name + ' psv=' + $PSVersionTable.PSVersion) } catch { [IO.File]::WriteAllText($env:PROBE_MARK + '.err', [string]$_) }
Start-Sleep -Seconds 30
`;

const FLAGS = `$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class P {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct SI { public int cb; public string r, d, t; public int x, y, xs, ys, xc, yc, fa, fl; public short sw, cb2; public IntPtr r2, hi, ho, he; }
  [StructLayout(LayoutKind.Sequential)]
  public struct PI { public IntPtr hp, ht; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)]
  public struct SA { public int n; public IntPtr sd; public int inherit; }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CreateProcess(string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref SI si, out PI pi);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern IntPtr CreateFile(string n, uint access, uint share, ref SA sa, uint disp, uint fl, IntPtr t);
  [DllImport("kernel32.dll")] public static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] public static extern bool GetExitCodeProcess(IntPtr h, out uint code);
  [DllImport("kernel32.dll")] public static extern bool TerminateProcess(IntPtr h, uint code);
}
'@
$ps = $env:SystemRoot + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
$dir = Split-Path $env:PROBE_MARK
$script = $dir + '\\probe.ps1'
$results = $env:PROBE_MARK + '.results'
$flagSets = [ordered]@{ none = 0; noWindow = 0x08000000; detached = 0x8; newGroup = 0x200; detachedNewGroup = 0x208; newConsole = 0x10; noWindowNewGroup = 0x08000200 }
$outer = $env:PROBE_MARK
foreach ($name in $flagSets.Keys) {
  foreach ($handles in 'nul', 'none') {
    $mark = $dir + '\\fm-' + $name + '-' + $handles
    [Environment]::SetEnvironmentVariable('PROBE_MARK', $mark)
    $si = New-Object P+SI
    $si.cb = [Runtime.InteropServices.Marshal]::SizeOf($si)
    $si.fl = 1
    $si.sw = 0
    $inherit = $false
    if ($handles -eq 'nul') {
      $sa = New-Object P+SA
      $sa.n = [Runtime.InteropServices.Marshal]::SizeOf($sa)
      $sa.inherit = 1
      $r = [P]::CreateFile('NUL', 0xC0000000, 3, [ref]$sa, 3, 0, [IntPtr]::Zero)
      $si.fl = 0x101
      $si.hi = $r
      $si.ho = $r
      $si.he = $r
      $inherit = $true
    }
    $pi = New-Object P+PI
    $cmd = '"' + $ps + '" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $script + '"'
    $started = Get-Date
    $ok = [P]::CreateProcess($null, $cmd, [IntPtr]::Zero, [IntPtr]::Zero, $inherit, [uint32]$flagSets[$name], [IntPtr]::Zero, $null, [ref]$si, [ref]$pi)
    if (-not $ok) { Add-Content $results ($name + ' ' + $handles + ': CreateProcess failed ' + [Runtime.InteropServices.Marshal]::GetLastWin32Error()); continue }
    $w = [P]::WaitForSingleObject($pi.hp, 4000)
    $code = [uint32]0
    [void][P]::GetExitCodeProcess($pi.hp, [ref]$code)
    $ms = [int]((Get-Date) - $started).TotalMilliseconds
    $marked = Test-Path $mark
    if ($w -ne 0) { [void][P]::TerminateProcess($pi.hp, 1) }
    Add-Content $results ($name + ' ' + $handles + ': exited=' + ($w -eq 0) + ' code=' + $code + ' ms=' + $ms + ' marked=' + $marked)
  }
}
[Environment]::SetEnvironmentVariable('PROBE_MARK', $outer)
[IO.File]::WriteAllText($outer, 'done')
`;

interface Variant {
  name: string;
  kind:
    | 'node'
    | 'cmd'
    | 'file'
    | 'command'
    | 'cmdlet'
    | 'bare'
    | 'exit7'
    | 'version'
    | 'help'
    | 'flags';
  exe?: string;
  detached: boolean;
  stdio: 'ignore' | 'file' | 'pipe' | 'inherit';
  hide?: boolean;
  hidden?: boolean;
  wait?: number;
  env?: 'minimal';
  nested?: 'detached' | 'attached';
}

const V = (
  name: string,
  rest: Partial<Variant> & { detached: boolean; stdio: Variant['stdio'] }
): Variant => ({
  name,
  kind: 'file',
  exe: POWERSHELL,
  ...rest,
});

const VARIANTS: Variant[] = [
  V('ps-det-ignore-bare-file', { kind: 'bare', detached: true, stdio: 'ignore' }),
  V('ps-det-ignore-exit7', { kind: 'exit7', detached: true, stdio: 'ignore' }),
  V('ps-att-ignore-exit7', { kind: 'exit7', detached: false, stdio: 'ignore' }),
  V('ps-det-file-version', { kind: 'version', detached: true, stdio: 'file' }),
  V('ps-det-file-help', { kind: 'help', detached: true, stdio: 'file' }),
  V('ps-flags', { kind: 'flags', detached: false, stdio: 'file', wait: 120_000 }),
];

describe.runIf(WINDOWS)('SIG-1162 probe', () => {
  it('should measure a detached PowerShell', async () => {
    const box = tempDir('sigil-probe-1162-');

    writeFileSync(join(box, 'runner.cjs'), RUNNER);
    writeFileSync(join(box, 'probe.ps1'), PS1);
    writeFileSync(join(box, 'flags.ps1'), FLAGS);

    const run = createRequire(import.meta.url)(join(box, 'runner.cjs')) as (
      v: Variant,
      box: string,
      wait: number
    ) => Promise<unknown>;
    const wait = 10_000;
    const lines: string[] = [];

    for (const v of VARIANTS) {
      let result: unknown;

      if (v.nested === undefined) {
        result = await run(v, box, wait);
      } else {
        const input = join(box, `in-${v.name}.json`);
        const output = join(box, `out-${v.name}.json`);

        writeFileSync(input, JSON.stringify({ v, box, wait }));
        spawn(process.execPath, [join(box, 'runner.cjs'), input, output], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        }).unref();

        const until = Date.now() + wait + 60_000;

        while (!existsSync(output) && Date.now() < until) {
          await new Promise((done) => setTimeout(done, 100));
        }

        result = existsSync(output)
          ? JSON.parse(readFileSync(output, 'utf-8'))
          : { name: v.name, error: 'nested runner wrote nothing' };
      }

      lines.push(JSON.stringify(result));
      console.info(`PROBE1162 ${JSON.stringify(result)}`);
    }

    spawnSync('cmd', ['/c', 'ver'], { stdio: 'inherit' });
    console.info(`PROBE1162-DONE node ${process.version} ${lines.length}`);
    expect(lines).toHaveLength(VARIANTS.length);
  }, 900_000);
});
