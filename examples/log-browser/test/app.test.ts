import {
  EnvironmentContext,
  type Environment,
  REAL,
  type Resource,
  resourceClass,
} from '../src/browser.ts';
import * as jsx from '../src/root.tsx';
import * as tag from '../src/root.ui.ts';
import { type App, runApp } from '@ttylabs/sigil/app';
import type { Element } from '@ttylabs/sigil/element';
import { provideContext } from '@ttylabs/sigil/renderer';
import {
  createTestTerminal,
  frame,
  KEYS,
  pressEscape,
  type TestTerminal,
} from '@ttylabs/sigil/testing';
import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The browser run by `runApp()` over a test terminal, with the world behind
 * `EnvironmentContext` replaced: a seeded cluster, a short history, and a clock
 * the test turns by hand. Both roots, since the markup is the one thing the twins
 * do not share and a prop dropped from one of them is what this would catch.
 */

interface Mounted {
  app: App;
  press(...keys: string[]): Promise<void>;
  escape(): Promise<void>;
  screen(): string;
  settle(): Promise<void>;
  term: TestTerminal;
  tick(times?: number): Promise<void>;
}

const mounted: Mounted[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const it of mounted.splice(0)) {
    it.app.exit(0);
    await it.app.exited;
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

async function mount(
  root: { App: () => Element; stylesheet: string },
  opts: Partial<Environment> & {
    colorLevel?: 0 | 1;
    columns?: number;
    mouse?: boolean;
    rows?: number;
  } = {}
): Promise<Mounted> {
  const term = createTestTerminal({
    colorLevel: opts.colorLevel ?? 0,
    columns: opts.columns ?? 100,
    rows: opts.rows ?? 20,
  });
  let tick: (() => void) | undefined;
  const env: Environment = {
    ...REAL,
    backlog: 500,
    clock: {
      every(_ms, fn) {
        tick = fn;
        return () => {
          tick = undefined;
        };
      },
    },
    ...opts,
  };
  const app = runApp(() => provideContext(EnvironmentContext, env, root.App), {
    detect: false,
    gatherStats: true,
    mouse: opts.mouse ?? false,
    sheets: [root.stylesheet],
    terminal: term.terminal,
  });

  // an effect, the frame it asks for, and an effect that frame wakes are each a
  // turn of their own
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      await frame(app);
    }
  };
  const it: Mounted = {
    app,
    async escape() {
      await pressEscape(term);
      await settle();
    },
    async press(...keys) {
      for (const key of keys) {
        await term.press(key);
        await settle();
      }
    },
    screen: () => term.viewport.join('\n'),
    settle,
    term,
    async tick(times = 1) {
      for (let i = 0; i < times; i++) {
        tick?.();
      }
      await settle();
    },
  };
  mounted.push(it);
  await settle();
  return it;
}

/** A log line or a table row as drawn, less the scrollbar, whose thumb moves as lines arrive. */
const unbarred = (line: string): string => line.slice(0, -4);

/**
 * The row the cursor is on, which the pointer marks: `❯`, or `>` where the
 * terminal is taken to draw ASCII only, which is a Windows runner's.
 */
const cursorRow = (it: Mounted): string =>
  unbarred(it.term.viewport.find((line) => /^[│|] [❯>] /.test(line)) ?? '');

/** Every row of the screen, as one string, for a file's lines which carry no clock of their own. */
const screenLines = (it: Mounted): string => it.term.viewport.map(unbarred).join('\n');

/** The log lines on screen, oldest first. */
const logLines = (it: Mounted): string[] =>
  it.term.viewport.filter((line) => /\d\d:\d\d:\d\d\.\d{3} /.test(line)).map(unbarred);

/** Every element under one, depth first. */
const walk = (el: Element): Element[] => [el, ...el.children.flatMap(walk)];

/** A wheel notch over a cell, as a terminal reports one in SGR mode. */
const wheel = (direction: 'down' | 'up', x: number, y: number): string =>
  `\u001b[<${direction === 'up' ? 64 : 65};${x};${y}M`;

describe.each([
  ['jsx', jsx],
  ['ui', tag],
])('the log browser, in %s', (_, root) => {
  it('should open on the pods, and go between views with the : bar', async () => {
    const it = await mount(root);
    expect(it.screen()).toMatch(/pods · 18/);
    expect(it.screen()).toMatch(/NAMESPACE +NAME +STATUS/);

    await it.press(':', 's', 'v', 'c');
    expect(it.screen()).toMatch(/:\s+svc\s+→ services/);
    await it.press(KEYS.enter);
    expect(it.screen()).toMatch(/services · 10/);
    expect(it.screen()).toMatch(/CLUSTER-IP/);

    // a fuzzy match, completed with Tab
    await it.press(':', 'd', 'p', 'l', KEYS.tab);
    expect(it.screen()).toMatch(/:\s+deployments/);
    await it.press(KEYS.enter);
    expect(it.screen()).toMatch(/deployments · 10/);

    await it.press(':', 'n', 'o', 'p', 'e', KEYS.enter);
    expect(it.screen()).toMatch(/no command "nope"/);

    // Escape walks back the way it came
    await it.escape();
    expect(it.screen()).toMatch(/services · 10/);
    await it.escape();
    expect(it.screen()).toMatch(/pods · 18/);

    await it.press(':', 'q', KEYS.enter);
    expect(await it.app.exited).toBe(0);
  });

  it('should take a command typed in one read, as a paste or a fast hand sends it', async () => {
    // `:` shows the bar and focuses its field, and the four keys after it arrive
    // before any frame has run: they are the field's, not the table's `l`
    const it = await mount(root);
    await it.press(':logs\r');
    expect(it.screen()).toMatch(/logs · all pods · 500 lines/);
    await it.press(':svc\r');
    expect(it.screen()).toMatch(/services · 10/);
  });

  it('should keep the table live, and draw a pod in trouble in its role across the row', async () => {
    // at sixteen colours, where a role is a colour to read back
    const it = await mount(root, { colorLevel: 1, rows: 30 });
    const before = it.screen();
    // a second at a time until a pod crashes, which the seeded cluster does early
    let crashed: string | undefined;
    for (let s = 0; s < 60 && crashed === undefined; s++) {
      await it.tick(4);
      crashed = it.term.viewport.find((line) => line.includes('CrashLoopBackOff'));
    }
    expect(it.screen()).not.toBe(before);
    const app = /\b([a-z]+)-\S+ +CrashLoopBackOff +1 /.exec(crashed ?? '')?.[1];
    expect(app).toBeDefined();
    // the role is the row's, and every cell takes its colour from there: the name,
    // the status, the restarts and the age alike, and nothing on the cell itself
    const rows = walk(it.app.view.root).filter((el) => el.classes.includes('sigil-list-row'));
    const words = (row: Element): Element[] => walk(row).filter((el) => /\w/.test(el.text ?? ''));
    const crashing = rows.find((row) => words(row).some((el) => el.text === 'CrashLoopBackOff'));
    const running = rows.find((row) => words(row).some((el) => el.text === 'Running'));
    expect(crashing?.classes).toContain('sigil-error');
    expect(running?.classes).not.toContain('sigil-error');
    const red = words(crashing as Element);
    expect(red.length).toBeGreaterThan(5);
    expect(red.filter((el) => el.classes.includes('sigil-error'))).toEqual([]);
    // red is the first of the basic sixteen, and the terminal's own colour is -1
    expect(new Set(red.map((el) => el.style.color))).toEqual(new Set([1]));
    expect(new Set(words(running as Element).map((el) => el.style.color))).toEqual(new Set([-1]));

    // and its deployment is a replica short
    await it.press(':', 'd', 'e', 'p', 'l', 'o', 'y', KEYS.enter);
    const row = it.term.viewport.find((line) => line.includes(` ${app} `)) ?? '';
    const [, ready, desired] = /(\d)\/(\d)/.exec(row) ?? [];
    expect(Number(ready)).toBe(Number(desired) - 1);
  });

  it('should keep the cursor on its pod across a reading that reorders the table', async () => {
    // sorted by CPU, which every reading changes, so the rows move under the cursor
    const it = await mount(root, { rows: 30 });
    await it.press('5', KEYS.down, KEYS.down, KEYS.down);
    expect(it.screen()).toMatch(/CPU ?[▼v]/);
    const podAt = (line: string): string =>
      /\b([a-z]+-[a-z0-9]{5}-[a-z0-9]{5})\b/.exec(line)?.[1] ?? '';
    const pods = (): string[] => it.term.viewport.map(podAt).filter((name) => name !== '');
    const pod = podAt(cursorRow(it));
    expect(pod).not.toBe('');
    const at = pods().indexOf(pod);

    // a second at a time until the pod has moved, which a busy cluster does at once
    let moved = false;
    for (let s = 0; s < 30 && !moved; s++) {
      await it.tick(4);
      moved = pods().indexOf(pod) !== at;
    }
    expect(moved).toBe(true);
    expect(podAt(cursorRow(it))).toBe(pod);
  });

  it('should filter a table as the filter is typed, and drop it on Escape', async () => {
    const it = await mount(root);
    await it.press('/', 'w', 'r', 'k');
    expect(it.screen()).toMatch(/pods · 4 of 18/);
    expect(it.term.viewport.filter((line) => /worker-/.test(line))).toHaveLength(4);

    // Enter keeps it and hands the keys back to the table
    await it.press(KEYS.enter);
    expect(it.screen()).toMatch(/pods · 4 of 18 .*\/wrk/);
    await it.press(KEYS.down);
    expect(cursorRow(it)).toMatch(/worker-/);

    // a describe and back is still the filtered table
    await it.press(KEYS.enter);
    expect(it.screen()).toMatch(/describe · pods · worker-/);
    await it.escape();
    expect(it.screen()).toMatch(/pods · 4 of 18 .*\/wrk/);

    await it.escape();
    expect(it.screen()).toMatch(/pods · 18 /);
  });

  it('should describe a row in a pager, search it, and come back to the row', async () => {
    const it = await mount(root);
    await it.press(KEYS.down, KEYS.down);
    const row = cursorRow(it);
    const name = /\b(api-\S+)/.exec(row)?.[1] as string;
    expect(name).toBeDefined();

    await it.press(KEYS.enter);
    expect(it.screen()).toContain(`describe · pods · ${name}`);
    expect(it.screen()).toMatch(/Namespace: +default/);

    // the pager's own search, Enter to run it
    await it.press('/', 'R', 'e', 's', 't', 'a', 'r', 't', KEYS.enter);
    expect(it.screen()).toMatch(/Restart Count: +0/);

    // the first Escape clears the pager's search, the second goes back
    await it.escape();
    await it.escape();
    expect(it.screen()).toMatch(/pods · 18/);
    expect(cursorRow(it)).toContain(name);
    // and the pager goes with its view, rather than waiting under it for the next
    expect(walk(it.app.view.root).some((el) => el.text.includes('Restart Count'))).toBe(false);

    // and the next describe is a pager of its own, the last one gone with its view
    await it.press(KEYS.down, KEYS.enter);
    const next = /\b(web-\S+)/.exec(it.screen())?.[1] as string;
    expect(it.screen()).toMatch(new RegExp(`Name: +${next}`));
    expect(it.screen()).not.toContain(name);
  });

  it('should drop a filter when a command leaves a describe for another table', async () => {
    const it = await mount(root);
    await it.press('/', 'w', 'r', 'k', KEYS.enter, KEYS.enter);
    expect(it.screen()).toMatch(/describe · pods · worker-/);

    // a filter is about the table it was typed over: Escape back to the pods
    // keeps it, and a command to the services is a table it was never typed on
    await it.press(':', 's', 'v', 'c', KEYS.enter);
    expect(it.screen()).toMatch(/services · 10 /);
    expect(it.screen()).not.toMatch(/\/wrk/);
  });

  it('should not go back to a describe, whose pager went with its view', async () => {
    const it = await mount(root);
    await it.press(KEYS.enter);
    expect(it.screen()).toMatch(/describe · pods · /);

    // a command leaves the describe, which disposes its pager, so Escape from
    // the logs has to go back past it to the table rather than to an empty
    // describe with nothing in it to focus
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter);
    expect(it.screen()).toMatch(/logs · /);
    await it.escape();
    expect(it.screen()).toMatch(/pods · 18/);
    expect(it.screen()).not.toMatch(/describe/);
  });

  it("should open the current pod's logs on l, and only that pod's", async () => {
    const it = await mount(root);
    const name = /\b(api-\S+)/.exec(it.term.viewport.find((line) => /❯|>/.test(line)) ?? '')?.[1];
    expect(name).toBeDefined();
    await it.press('l');
    expect(it.screen()).toMatch(new RegExp(`logs · ${name} · 500 lines`));
    const lines = logLines(it);
    expect(lines.length).toBeGreaterThan(5);
    for (const line of lines) {
      expect(line).toContain(name as string);
    }
    await it.escape();
    expect(it.screen()).toMatch(/pods · 18/);
  });

  it('should follow new lines, stop when the reader moves up, and start again on End', async () => {
    const it = await mount(root);
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter);
    expect(it.screen()).toMatch(/following/);
    const first = logLines(it).at(-1);

    await it.tick(4);
    expect(it.screen()).toMatch(/following/);
    const newest = logLines(it).at(-1);
    expect(newest).not.toBe(first);

    // reading history: the next lines arrive under the screen, not on it
    await it.press(KEYS.up);
    expect(it.screen()).toMatch(/paused/);
    const reading = logLines(it);
    await it.tick(4);
    expect(logLines(it)).toStrictEqual(reading);

    await it.press(KEYS.end);
    expect(it.screen()).toMatch(/following/);
    await it.tick(2);
    expect(logLines(it).at(-1)).not.toBe(reading.at(-1));
    expect(logLines(it).at(-1)).toMatch(/\d\d:\d\d:\d\d\.\d{3} /);

    // and it goes on following while another view is up
    await it.press(':', 'p', 'o', KEYS.enter);
    const before = logLines(it);
    await it.tick(4);
    await it.press(':', 'l', 'o', 'g', KEYS.enter);
    expect(it.screen()).toMatch(/following/);
    expect(logLines(it).at(-1)).not.toBe(before.at(-1));

    // F stops and starts it too
    await it.press('F');
    expect(it.screen()).toMatch(/paused/);
    await it.press('F');
    expect(it.screen()).toMatch(/following/);
  });

  it('should stop following when the wheel scrolls up, rather than pulling the reader back', async () => {
    const it = await mount(root, { mouse: true });
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter);
    expect(it.screen()).toMatch(/following/);
    await it.press(wheel('up', 20, 8), wheel('up', 20, 8));
    const reading = logLines(it);
    await it.tick(4);
    expect(it.screen()).toMatch(/paused/);
    expect(logLines(it)).toStrictEqual(reading);
  });

  it('should keep a cursor on the newest line while following, and say which line it is', async () => {
    const it = await mount(root);
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter);
    expect(it.screen()).toMatch(/line 500 of 500 {2}following/);
    await it.tick(2);
    // the cursor rides with the log, and the one reversed row is the newest
    const lit = (): Element[] =>
      walk(it.app.view.root).filter((el) => el.classes.includes('sigil-pager-cursor'));
    const text = (row: Element): string => row.children.map((run) => run.text).join('');
    expect(lit()).toHaveLength(1);
    expect(text(lit()[0] as Element)).toBe(
      (logLines(it).at(-1) as string).replace(/^[│| ]+/, '').trimEnd()
    );
    expect(it.screen()).toMatch(/line 5\d\d of 5\d\d {2}following/);

    // up moves it a line and pauses the follow, and the lines then arrive under it
    await it.press(KEYS.up);
    const paused = /line (\d+) of (\d+) {2}paused/.exec(it.screen());
    expect(Number(paused?.[1])).toBe(Number(paused?.[2]) - 1);
    const reading = logLines(it);
    await it.tick(3);
    expect(logLines(it)).toStrictEqual(reading);
    expect(lit()).toHaveLength(1);
    // and G is the newest line, following again
    await it.press('G');
    expect(it.screen()).toMatch(/line (\d+) of \1 {2}following/);
  });

  it('should copy the line under the cursor on y, as OSC 52', async () => {
    const it = await mount(root);
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter);
    await it.press(KEYS.up, KEYS.up);
    const line =
      it.app.view.root &&
      (walk(it.app.view.root)
        .filter((el) => el.classes.includes('sigil-pager-cursor'))
        .map((row) => row.children.map((run) => run.text).join(''))[0] as string);
    expect(line).toMatch(/^\d\d:\d\d:\d\d\.\d{3} /);
    await it.press('y');
    expect(it.term.output).toContain(`]52;c;${Buffer.from(line.trimEnd()).toString('base64')}`);
    expect(it.screen()).toMatch(/copied line 498/);
    // Enter is left alone, for an app that wants to open the line
    const before = it.term.output.length;
    await it.press(KEYS.enter);
    expect(it.term.output.slice(before)).not.toContain(']52;');
  });

  it('should search with /, step with n and N, and filter with &', async () => {
    const it = await mount(root);
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter);
    await it.press('/', 'u', 'p', 's', 't', 'r', 'e', 'a', 'm', KEYS.enter);
    const found = /\/upstream {2}match 1 of (\d+)/.exec(it.screen());
    expect(found).not.toBeNull();
    const count = (found as RegExpExecArray)[1] as string;
    expect(Number(count)).toBeGreaterThan(1);
    expect(logLines(it)[0]).toMatch(/upstream/);

    // n steps on and N comes back
    await it.press('n');
    expect(it.screen()).toMatch(new RegExp(`match 2 of ${count}`));
    await it.press('N');
    expect(it.screen()).toMatch(new RegExp(`match 1 of ${count}`));
    await it.escape();
    expect(it.screen()).not.toMatch(/match 1 of/);

    // & keeps only the lines that match, case-insensitively until a capital is typed
    await it.press('&', 'u', 'p', 's', 't', 'r', 'e', 'a', 'm', KEYS.enter);
    expect(it.screen()).toMatch(new RegExp(`&upstream {2}showing ${count} of 500`));
    expect(logLines(it).length).toBeGreaterThan(0);
    for (const line of logLines(it)) {
      expect(line).toContain('upstream');
    }
    // an empty one shows every line again
    await it.press('&', KEYS.enter);
    expect(it.screen()).not.toMatch(/&upstream/);
    await it.press('&', 'U', 'p', 's', 't', 'r', 'e', 'a', 'm', KEYS.enter);
    expect(it.screen()).toMatch(/No matches for Upstream/);
    // Escape clears the filter before it leaves the view
    await it.escape();
    expect(it.screen()).toMatch(/logs · /);
    expect(it.screen()).not.toMatch(/Upstream/);
    expect(logLines(it).length).toBeGreaterThan(5);
  });

  it('should keep following a filtered log, with the new lines that match', async () => {
    const it = await mount(root);
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter);
    await it.press('&', ...'upstream', KEYS.enter);
    expect(it.screen()).toMatch(/following/);
    const shown = logLines(it);
    expect(shown.length).toBeGreaterThan(0);
    for (const line of shown) {
      expect(line).toContain('upstream');
    }
    await it.tick(40);
    expect(it.screen()).toMatch(/following/);
    const later = logLines(it);
    expect(later.at(-1)).not.toBe(shown.at(-1));
    for (const line of later) {
      expect(line).toContain('upstream');
    }
  });

  it('should show the less urgent levels or not, on L', async () => {
    const it = await mount(root);
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter);
    await it.press('L', 'L');
    expect(it.screen()).toMatch(/showing warn and worse/);
    expect(logLines(it).length).toBeGreaterThan(0);
    for (const line of logLines(it)) {
      expect(line).toMatch(/ (WARN |ERROR) /);
    }
    await it.press('L', 'L');
    expect(it.screen()).toMatch(/showing every level/);
    expect(logLines(it).some((line) => / (INFO|DEBUG) /.test(line))).toBe(true);
  });

  it("should draw a line in its level's role, and what the search matched reversed", async () => {
    const it = await mount(root);
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter, '/', ...'upstream');
    await it.press(KEYS.enter);
    // the screen keeps characters and not their colours, so this reads the tree
    // the colours are drawn from: a role class on the line, `match` on the run
    const rows = () =>
      walk(it.app.view.root).filter((el) => el.classes.includes('sigil-pager-line'));
    const text = (row: Element): string => row.children.map((run) => run.text).join('');
    const error = rows().find((row) => text(row).includes('upstream'));
    expect(error?.classes).toContain('sigil-error');
    expect(
      (error?.children ?? [])
        .filter((run) => run.classes.includes('sigil-pager-match'))
        .map((run) => run.text)
    ).toStrictEqual(['upstream']);
    // a search redraws the lines already on screen, not only the ones it scrolls
    // to: a line in view is found where it is, and the view does not move
    const time = /\d\d:\d\d:\d\d\.\d{3}/.exec(logLines(it).at(-3) ?? '')?.[0] as string;
    await it.press('/', ...time, KEYS.enter);
    const found = walk(it.app.view.root).find(
      (el) => el.classes.includes('sigil-pager-match') && el.text === time
    );
    expect(found).toBeDefined();

    // and every line on screen in its own level's role
    const roles = { DEBUG: 'sigil-muted', ERROR: 'sigil-error', WARN: 'sigil-warn' };
    expect(rows().length).toBeGreaterThan(10);
    for (const row of rows()) {
      const level = / (DEBUG|INFO|WARN|ERROR) /.exec(text(row))?.[1] as string;
      const role = roles[level as keyof typeof roles];
      // the one line under the cursor also carries the cursor's own classes, which the
      // test below is about
      const own = row.classes.filter(
        (name) =>
          name.startsWith('sigil-') &&
          !['sigil-focus', 'sigil-pager-cursor', 'sigil-pager-line'].includes(name)
      );
      if (role === undefined) {
        expect(own).toStrictEqual([]);
      } else {
        expect(own).toStrictEqual([role]);
      }
    }
  });
});

describe('a log at its cap', () => {
  it('should let the oldest lines go, from the log and from the view', async () => {
    const it = await mount(tag, { backlog: 500, maxLines: 510 });
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter);
    await it.press(KEYS.home);
    const first = logLines(it)[0];
    await it.tick(12);
    expect(it.screen()).toMatch(/logs · all pods · 510 lines/);
    await it.press(KEYS.home);
    expect(logLines(it)[0]).not.toBe(first);
  });

  it('should open held to its cap when the backlog is longer', async () => {
    const it = await mount(tag, { backlog: 600, maxLines: 510 });
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter);
    expect(it.screen()).toMatch(/logs · all pods · 510 lines/);
  });
});

describe('a log file', () => {
  it('should be read whole, then followed as it grows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'log-browser-'));
    dirs.push(dir);
    const file = join(dir, 'app.log');
    writeFileSync(
      file,
      [
        '2026-11-10T09:00:00Z INFO starting',
        '2026-11-10T09:00:01Z WARN disk at 81%',
        '2026-11-10T09:00:02Z ERROR could not reach db',
        '',
      ].join('\n')
    );
    const it = await mount(tag, { file });
    expect(it.screen()).toContain('file: ');
    expect(it.screen()).toMatch(/logs · .*app\.log · 3 lines/);
    expect(screenLines(it)).toContain('could not reach db');

    // half a line is drawn as far as it got, and is that one line when the rest comes
    appendFileSync(file, '2026-11-10T09:00:03Z INFO recon');
    await it.tick();
    expect(it.screen()).toMatch(/4 lines/);
    expect(screenLines(it)).toContain('INFO recon');
    expect(screenLines(it)).not.toContain('reconnected');
    appendFileSync(file, 'nected\n');
    await it.tick();
    expect(it.screen()).toMatch(/4 lines/);
    expect(screenLines(it)).toContain('INFO reconnected');

    await it.press('L', 'L', 'L');
    expect(it.screen()).toMatch(/showing error and worse/);
    expect(it.screen()).toContain('could not reach db');
    expect(it.screen()).not.toContain('INFO reconnected');
  });
});

describe('a log file longer than the cap', () => {
  it('should keep only the newest lines, when it is read and before it grows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'log-browser-'));
    dirs.push(dir);
    const file = join(dir, 'big.log');
    const at = (n: number): string => `2026-11-10T09:00:00Z INFO line ${n}`;
    writeFileSync(file, `${Array.from({ length: 30 }, (_, n) => at(n + 1)).join('\n')}\n`);

    // a file that has stopped growing is never appended to, so the cap has to
    // hold on the first read or not at all
    const it = await mount(tag, { file, maxLines: 10 });
    expect(it.screen()).toMatch(/big\.log · 10 lines/);
    await it.press(KEYS.home);
    expect(screenLines(it)).toContain('line 21');
    expect(it.screen()).not.toMatch(/line 20\b/);
  });
});

describe('fifty thousand lines', () => {
  it('should build only the rows on screen', async () => {
    const it = await mount(tag, { backlog: 50_000 });
    await it.press(':', 'l', 'o', 'g', 's', KEYS.enter);
    expect(it.screen()).toMatch(/50,000 lines/);
    await it.tick(8);
    await it.press(KEYS.pageUp, KEYS.pageUp, KEYS.home);
    const last = it.app.view.stats;
    // the whole tree, three tables and their rows included: a log that built a row
    // per line would be fifty thousand of them
    expect(last?.elements).toBeLessThan(2000);
    expect(it.screen()).toMatch(/50,0\d\d lines/);
  });
});

describe('resourceClass()', () => {
  it('should put a pod in trouble in its role, and leave everything else as it is', () => {
    const pod = (status: string): Resource => ({ status }) as unknown as Resource;
    expect(resourceClass(pod('CrashLoopBackOff'))).toBe('sigil-error');
    expect(resourceClass(pod('Pending'))).toBe('sigil-warn');
    expect(resourceClass(pod('ContainerCreating'))).toBe('sigil-warn');
    expect(resourceClass(pod('Running'))).toBeUndefined();
    // a service and a deployment have no status
    expect(resourceClass({ name: 'api' } as unknown as Resource)).toBeUndefined();
  });
});
