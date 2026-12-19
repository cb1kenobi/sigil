// TEMPORARY, SIG-1302 diagnostic: removed before the PR is ready.
import { createConfig, json } from '../../src/config/index.js';
import { mkdtempSync, renameSync, rmSync, watch, writeFileSync, readFileSync } from 'node:fs';
import { cpus, loadavg, platform, release, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function atomically(path: string, text: string): void {
  const temp = `${path}.${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, path);
}

describe('SIG-1302 diagnostic', () => {
  it(
    'should measure raw fs.watch and the config watcher side by side',
    { timeout: 240000 },
    async () => {
      const root = mkdtempSync(join(tmpdir(), 'sigil-diag-'));
      const path = join(root, 'config.json');
      writeFileSync(path, '{"a":0}');
      console.log(
        `DIAG env ${platform()} ${release()} cpus=${cpus().length} load=${loadavg().map((n) => n.toFixed(1))} tmp=${root} node=${process.version}`
      );

      let rawEvents = 0;
      let rawAt = 0;
      const raw = watch(root, { persistent: false }, () => {
        rawEvents++;
        rawAt = performance.now();
      });

      const config = await createConfig({ layers: [{ name: 'user', store: json(path) }] });
      let seen = 0;
      let seenAt = 0;
      const stop = config.watch('a', () => {
        seen++;
        seenAt = performance.now();
      });

      const rows: string[] = [];
      let lostRaw = 0;
      let lostConfig = 0;
      // a spacing per round: the failing tests write the next replace within tens of ms of the last event
      for (let i = 1; i <= 60; i++) {
        const rawBefore = rawEvents;
        const seenBefore = seen;
        const t0 = performance.now();
        atomically(path, `{"a":${i}}`);
        let waited = 0;
        while ((rawEvents === rawBefore || seen === seenBefore) && waited < 6000) {
          await sleep(10);
          waited += 10;
        }
        const rawLat = rawEvents === rawBefore ? 'LOST' : (rawAt - t0).toFixed(0);
        const cfgLat = seen === seenBefore ? 'LOST' : (seenAt - t0).toFixed(0);
        if (rawLat === 'LOST') lostRaw++;
        if (cfgLat === 'LOST') lostConfig++;
        const disk = readFileSync(path, 'utf8');
        rows.push(`${i}:raw=${rawLat},cfg=${cfgLat}${disk === `{"a":${i}}` ? '' : ',DISKWRONG'}`);
        // one in three rounds goes immediately, as the failing tests do
        if (i % 3 !== 0) await sleep(100);
      }
      console.log(`DIAG rows ${rows.join(' ')}`);
      console.log(`DIAG load-after=${loadavg().map((n) => n.toFixed(1))}`);
      console.log(`DIAG summary lostRaw=${lostRaw} lostConfig=${lostConfig} of 60`);
      stop();
      raw.close();
      rmSync(root, { recursive: true, force: true });
      expect(true).toBe(true);
    }
  );
});

describe('SIG-1302 diagnostic: the failing sequence, repeated with fresh watchers', () => {
  it(
    'should replay watch-real "second atomic replace" 25 times and say what each saw',
    { timeout: 400000 },
    async () => {
      const out: string[] = [];
      let failures = 0;
      for (let round = 0; round < 25; round++) {
        const root = mkdtempSync(join(tmpdir(), 'sigil-diag2-'));
        const path = join(root, 'config.json');
        writeFileSync(path, '{"a":1}');
        const config = await createConfig({ layers: [{ name: 'user', store: json(path) }] });
        const t0 = performance.now();
        const stamp = (): string => (performance.now() - t0).toFixed(0);
        const log: string[] = [];
        let rawEvents = 0;
        const raw = watch(root, { persistent: false }, () => {
          rawEvents++;
          log.push(`raw@${stamp()}`);
        });
        const values: unknown[] = [];
        const stop = config.watch('a', (c) => {
          values.push(c.value);
          log.push(`cfg(${String(c.value)})@${stamp()}`);
        });

        // the cold change, re-applied exactly as `changed()` does
        let tries = 0;
        for (; tries < 20 && values.length < 1; tries++) {
          atomically(path, '{"a":2}');
          log.push(`w2#${tries}@${stamp()}`);
          for (let waited = 0; waited < 200 && values.length < 1; waited += 10) await sleep(10);
        }
        let result = 'ok';
        for (const [n, want] of [
          [3, 2],
          [4, 3],
        ] as const) {
          atomically(path, `{"a":${n}}`);
          log.push(`w${n}@${stamp()}`);
          let waited = 0;
          for (; waited < 4000 && values.length < want; waited += 10) await sleep(10);
          if (values.length < want) {
            result = `FAIL-at-w${n}`;
            // keep going for a long time: does it ever arrive, and does anything else?
            let extra = 0;
            for (; extra < 15000 && values.length < want; extra += 10) await sleep(10);
            log.push(values.length < want ? `NEVER(+${extra}ms)` : `late@${stamp()}`);
            // and does a plain further write wake it?
            atomically(path, `{"a":${n + 100}}`);
            log.push(`poke@${stamp()}`);
            for (let w2 = 0; w2 < 2000; w2 += 10) await sleep(10);
            log.push(`afterpoke values=${values.join(',')} raw=${rawEvents}`);
            break;
          }
        }
        if (result !== 'ok') failures++;
        out.push(`#${round} ${result} tries=${tries} ${result === 'ok' ? '' : log.join(' ')}`);
        stop();
        raw.close();
        rmSync(root, { recursive: true, force: true });
      }
      console.log(
        `DIAG2 load=${loadavg().map((n) => n.toFixed(1))}\n${out.join('\n')}\nDIAG2 failures=${failures} of 25`
      );
      expect(true).toBe(true);
    }
  );
});
