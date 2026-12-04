/**
 * One row of the README's cost table, measured in this process: what
 * `measure.ts` runs once per row per run, so that each is a fresh process.
 *
 * Mounts the editor over a test terminal at 160 by 45, a directory holding one
 * file, opens it from the tree, and types forty keys at the top of it. Each key
 * is the key fed in and a frame forced, by wall clock -- `frame()` paints at
 * once, so the time around it is the whole cost -- and what is reported is their
 * median. Opening is Enter on the file's row until the screen shows its tab.
 *
 * The answer is appended to `MEASURE_OUT` as a line of JSON.
 */

import { App, stylesheet } from '../src/root.tsx';
import { createWorkspace, WorkspaceContext } from '../src/workspace.ts';
import { ROWS } from './rows.ts';
import { runApp } from '@ttylabs/sigil/app';
import { provideContext } from '@ttylabs/sigil/renderer';
import { createTestTerminal, frame, KEYS } from '@ttylabs/sigil/testing';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { expect, it } from 'vitest';

const KEYS_TYPED = 40;

const median = (xs: number[]): number => {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
};

it('should measure the row it was asked for', async () => {
  const index = Number(process.env.MEASURE_ROW);
  const out = process.env.MEASURE_OUT;
  const row = ROWS[index];
  if (!row || !out) {
    throw new Error('MEASURE_ROW and MEASURE_OUT name the row and where its answer goes');
  }
  // the borders and the guides come from `unicodeSupported()`
  process.env.TERM = 'xterm-256color';
  process.env.WT_SESSION = '1';

  const dir = mkdtempSync(join(tmpdir(), 'sigil-editor-measure-'));
  try {
    const text = row.text();
    writeFileSync(join(dir, row.name), text);
    const term = createTestTerminal({ colorLevel: 3, columns: 160, rows: 45 });
    const app = runApp(() => provideContext(WorkspaceContext, createWorkspace(dir), App), {
      detect: false,
      sheets: [stylesheet],
      terminal: term.terminal,
    });
    await frame(app);
    // the tree reads the directory once it is drawn, which is a promise away
    for (let i = 0; i < 100 && !term.viewport.join('\n').includes(row.name); i++) {
      await frame(app);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const input = app.input;
    if (!input) {
      throw new Error('the app refused to start');
    }
    const screen = (): string => term.viewport.join('\n');
    input.feed(KEYS.home);
    app.view.frame();
    input.feed(KEYS.down);
    app.view.frame();

    const started = performance.now();
    input.feed(KEYS.enter);
    app.view.frame();
    for (let i = 0; i < 100 && !screen().includes(`─ ${row.name}`); i++) {
      await frame(app);
    }
    const open = performance.now() - started;
    expect(screen()).toContain(`─ ${row.name}`);

    const keys: number[] = [];
    for (let i = 0; i < KEYS_TYPED; i++) {
      const t = performance.now();
      input.feed('x');
      app.view.frame();
      keys.push(performance.now() - t);
    }
    expect(screen()).toContain('x'.repeat(KEYS_TYPED));

    appendFileSync(
      out,
      `${JSON.stringify({
        bytes: Buffer.byteLength(text),
        index,
        key: median(keys),
        lines: text.split('\n').length - 1,
        open,
      })}\n`
    );
    app.exit(0);
    await app.exited;
  } finally {
    rmSync(dir, { force: true, maxRetries: 5, recursive: true });
  }
});
