/**
 * Loaded into a spawned node (`--import`) on the runs whose job is to measure
 * memory, and never on a timed run. At exit it writes the process's peak
 * resident set size, in bytes, to the file `SIGIL_BENCH_RSS_FILE` names.
 *
 * `process.resourceUsage().maxRSS` is the kernel's own high-water mark for the
 * process (`ru_maxrss`), so it does not depend on when it is read and it
 * includes what the process freed again. libuv reports it in KiB on every
 * platform, macOS included, where `getrusage()` itself answers in bytes.
 *
 * It writes only when its parent is the harness, which names itself in
 * `SIGIL_BENCH_RSS_PARENT`. The environment is inherited, so without that a
 * node the command started in turn would write the same file, and the figure
 * would be a grandchild's under the name of a launcher.
 */
import { writeFileSync } from 'node:fs';

process.on('exit', () => {
  const file = process.env.SIGIL_BENCH_RSS_FILE;
  if (file && process.ppid === Number(process.env.SIGIL_BENCH_RSS_PARENT)) {
    writeFileSync(file, String(process.resourceUsage().maxRSS * 1024));
  }
});
