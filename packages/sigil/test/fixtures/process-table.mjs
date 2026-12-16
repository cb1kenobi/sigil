/**
 * Prints the process table, one row to a line, with no PowerShell and no WMI:
 *
 *   bun process-table.mjs  ->  pid TAB ppid TAB created TAB name TAB path
 *
 * For `systemListing()` in `dependencies.test.ts` on Windows (SIG-1166). The rows are the
 * ones `Get-CimInstance Win32_Process` was asked for -- `created` is the same FILETIME
 * `ToFileTimeUtc()` gives, `path` is its `ExecutablePath`, empty for a process this one may
 * not open -- but read through `kernel32` from Bun's FFI: a toolhelp snapshot for the pids,
 * parents and names, and a limited-rights handle for each process's path and creation time.
 * The first query of a Windows machine's WMI took 3.3 to 10.2 s of a job's first read, where
 * this is as quick to start as an empty program.
 *
 * `LISTING_STALL` equal to `LISTING_ATTEMPT` is the attempt that sleeps before it reads
 * anything, which is how a test makes a listing that says nothing (`readTable()`'s retry).
 * Windows only: it opens `kernel32.dll`.
 */

import { dlopen, FFIType, ptr } from 'bun:ffi';

if (
  process.env.LISTING_STALL !== undefined &&
  process.env.LISTING_STALL === process.env.LISTING_ATTEMPT
) {
  await Bun.sleep(600_000);
}

const kernel = dlopen('kernel32.dll', {
  CloseHandle: { args: [FFIType.ptr], returns: FFIType.i32 },
  CreateToolhelp32Snapshot: { args: [FFIType.u32, FFIType.u32], returns: FFIType.ptr },
  GetProcessTimes: {
    args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr],
    returns: FFIType.i32,
  },
  OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.ptr },
  Process32FirstW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  Process32NextW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  QueryFullProcessImageNameW: {
    args: [FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr],
    returns: FFIType.i32,
  },
}).symbols;

// TH32CS_SNAPPROCESS, and PROCESS_QUERY_LIMITED_INFORMATION, which is all a path and the times need
const SNAPSHOT_PROCESS = 2;
const QUERY_LIMITED = 0x1000;
// the size of a PROCESSENTRY32W on a 64-bit Windows, and where its fields are in it
const ENTRY_SIZE = 568;
const PID_AT = 8;
const PARENT_AT = 32;
const NAME_AT = 44;
const NAME_BYTES = 520;
const utf16 = new TextDecoder('utf-16le');
const snapshot = kernel.CreateToolhelp32Snapshot(SNAPSHOT_PROCESS, 0);
const entry = new Uint8Array(ENTRY_SIZE);
const view = new DataView(entry.buffer);
const rows = [];

view.setUint32(0, ENTRY_SIZE, true);

for (
  let more = kernel.Process32FirstW(snapshot, ptr(entry));
  more;
  more = kernel.Process32NextW(snapshot, ptr(entry))
) {
  const pid = view.getUint32(PID_AT, true);
  const name = utf16.decode(entry.slice(NAME_AT, NAME_AT + NAME_BYTES)).split('\0')[0];
  const handle = kernel.OpenProcess(QUERY_LIMITED, 0, pid);
  let path = '';
  let created = 0n;

  if (handle) {
    const buffer = new Uint8Array(1040);
    const size = new Uint32Array([520]);
    const made = new BigUint64Array(1);
    // the exit, kernel and user times, which are asked for because the call takes them
    const rest = [new BigUint64Array(1), new BigUint64Array(1), new BigUint64Array(1)];

    if (kernel.QueryFullProcessImageNameW(handle, 0, ptr(buffer), ptr(size))) {
      path = utf16.decode(buffer.slice(0, size[0] * 2));
    }

    if (kernel.GetProcessTimes(handle, ptr(made), ptr(rest[0]), ptr(rest[1]), ptr(rest[2]))) {
      created = made[0];
    }

    kernel.CloseHandle(handle);
  }

  rows.push(`${pid}\t${view.getUint32(PARENT_AT, true)}\t${created}\t${name}\t${path}`);
}

kernel.CloseHandle(snapshot);
console.log(rows.join('\n'));
