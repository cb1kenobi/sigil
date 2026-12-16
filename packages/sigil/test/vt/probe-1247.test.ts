import { createEmulator } from '../../src/vt/emulator.js';
import { spawnInEmulator } from '../../src/vt/spawn.js';
import { floodParent, seenExit } from './flood.js';
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { describe, it } from 'vitest';

// TEMPORARY probe for SIG-1247: removed before review

const out = process.env.PROBE_OUT ?? 'probe.log';
const iterations = Number(process.env.PROBE_ITER ?? 20);
const tag = process.env.PROBE_TAG ?? 'x';

function log(entry: unknown): void {
  appendFileSync(out, `${JSON.stringify(entry)}\n`);
}

describe('probe', () => {
  for (let i = 0; i < iterations; i++) {
    it(`iteration ${i}`, async () => {
      const t0 = performance.now();
      const at = () => Math.round(performance.now() - t0);
      const trace: Record<string, unknown> = { tag, i };
      let reads = 0;
      let firstRead = -1;
      let lastRead = -1;
      const vt = createEmulator({ cols: 80, rows: 6 });
      const stub = {
        cols: 80,
        rows: 6,
        write: () => {
          reads++;
          if (firstRead < 0) {
            firstRead = at();
          }
          lastRead = at();
        },
        on: () => () => {},
      } as unknown as typeof vt;
      let maxGap = 0;
      let beat = performance.now();
      const heart = setInterval(() => {
        const now = performance.now();
        maxGap = Math.max(maxGap, now - beat);
        beat = now;
      }, 20);
      const child = spawnInEmulator(stub, process.execPath, ['-e', floodParent(process.execPath)]);
      trace.pid = child.process.pid;
      const closed = new Promise<void>((resolve) =>
        child.process.once('close', () => {
          trace.closeAt = at();
          resolve();
        })
      );
      child.process.once('exit', () => {
        trace.exitAt = at();
        seenExit(child.process);
      });
      let dumped = false;
      const watchdog = setTimeout(() => {
        dumped = true;
        trace.hung = true;
        trace.exitCode = child.process.exitCode;
        trace.reads = reads;
        trace.firstRead = firstRead;
        trace.lastRead = lastRead;
        trace.maxGap = Math.round(maxGap);
        trace.at = at();
        try {
          trace.procs = execFileSync(
            'powershell',
            [
              '-NoProfile',
              '-Command',
              "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Select-Object ProcessId,ParentProcessId,@{n='cmd';e={$_.CommandLine.Substring(0,[Math]::Min(120,$_.CommandLine.Length))}} | ConvertTo-Json -Compress",
            ],
            { encoding: 'utf8', timeout: 20000 }
          );
        } catch (error) {
          trace.procsError = String(error);
        }
        log(trace);
        child.kill();
      }, 15000);
      await child.exited;
      trace.exitedAt = at();
      child.kill();
      await Promise.race([closed, new Promise((r) => setTimeout(r, 25000))]);
      clearTimeout(watchdog);
      clearInterval(heart);
      if (!dumped) {
        trace.reads = reads;
        trace.firstRead = firstRead;
        trace.lastRead = lastRead;
        trace.maxGap = Math.round(maxGap);
        trace.waited = (trace.exitedAt as number) - ((trace.exitAt as number) ?? 0);
        log(trace);
      }
    }, 60000);
  }
});
