/**
 * Loaded into a spawned node (`--import`) on the runs whose job is to measure
 * memory, and never on a timed run. At exit it writes the process's peak
 * resident set size, in bytes, to the file `SIGIL_BENCH_RSS_FILE` names.
 *
 * On macOS and Windows that is `process.resourceUsage().maxRSS`, the kernel's own
 * high-water mark for the process (`ru_maxrss`), so it does not depend on when it
 * is read and it includes what the process freed again. libuv reports it in KiB
 * on every platform, macOS included, where `getrusage()` itself answers in bytes.
 *
 * On Linux `ru_maxrss` is not the child's own: the kernel carries it across
 * `exec`, and the address space a child had before `exec` was a copy of the
 * harness's, so every child read at least what the harness held when it spawned
 * it -- in a whole run about 300 MB, the same for `node -e ''` as for oclif
 * (SIG-1351). `VmHWM` in `/proc/self/status` is the high-water mark of the address
 * space the process has now, which `exec` replaced, so that is what is read there.
 * Where it cannot be read nothing is written and the result has no `rss`: no figure
 * is better than the harness's under the child's name.
 *
 * It writes only when its parent is the harness, which names itself in
 * `SIGIL_BENCH_RSS_PARENT`. The environment is inherited, so without that a
 * node the command started in turn would write the same file, and the figure
 * would be a grandchild's under the name of a launcher.
 */
import { readFileSync, writeFileSync } from 'node:fs';

/** @returns {number | undefined} The peak in bytes, or `undefined` where it cannot be read. */
function peak() {
  if (process.platform !== 'linux') {
    return process.resourceUsage().maxRSS * 1024;
  }
  try {
    const match = /^VmHWM:\s+(\d+) kB$/m.exec(readFileSync('/proc/self/status', 'utf8'));
    return match ? Number(match[1]) * 1024 : undefined;
  } catch {
    return undefined;
  }
}

process.on('exit', () => {
  const file = process.env.SIGIL_BENCH_RSS_FILE;
  if (file && process.ppid === Number(process.env.SIGIL_BENCH_RSS_PARENT)) {
    const bytes = peak();
    if (bytes !== undefined) {
      writeFileSync(file, String(bytes));
    }
  }
});
