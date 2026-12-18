/**
 * Loaded into a spawned node (`--import`) on the runs whose job is to measure
 * memory, and never on a timed run. At exit it writes the process's peak
 * resident set size, in bytes, to the file `SIGIL_BENCH_RSS_FILE` names.
 *
 * `process.resourceUsage().maxRSS` is the kernel's own high-water mark for the
 * process (`ru_maxrss`), so it does not depend on when it is read and it
 * includes what the process freed again. libuv reports it in KiB on every
 * platform, macOS included, where `getrusage()` itself answers in bytes.
 */
import { writeFileSync } from 'node:fs';

process.on('exit', () => {
  const file = process.env.SIGIL_BENCH_RSS_FILE;
  if (file) {
    writeFileSync(file, String(process.resourceUsage().maxRSS * 1024));
  }
});
