import { App, stylesheet } from '../src/root.js';
import { SystemContext } from '../src/system.js';
import { runApp } from '@ttylabs/sigil/app';
import { provideContext } from '@ttylabs/sigil/renderer';
import { createTestTerminal, ctrl, frame, KEYS, pressEscape } from '@ttylabs/sigil/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The monitor run by `runApp()` over a fake terminal, with a fake machine behind
 * `SystemContext`: a sampler, a clock and a kill the test drives. Exactly what
 * `src/ui.js` does, minus the real terminal and the real machine.
 */

const proc = (pid, cpu, mem) => ({
  cpu,
  mem,
  name: `proc-${pid}`,
  pid,
  rss: pid * 1024,
  started: 'at boot',
  user: 'chris',
});

const mounted = [];

function mount({
  colorLevel = 0,
  columns = 100,
  mouse = false,
  cores = [0.25, 0.75],
  memory = { total: 16 * 1024 ** 3, used: 8 * 1024 ** 3 },
  pid = 99999,
  rows = 30,
  processes = [],
  sample,
} = {}) {
  const term = createTestTerminal({ colorLevel, columns, rows });
  const data = { processes };
  let n = 0;
  let tick;
  /** Lets go of a reading `data.hold` held, with what it read when it began. */
  let release = () => {};
  let stopped = false;
  let samplerStopped = false;
  const killed = [];
  const system = {
    clock: {
      every(_ms, fn) {
        tick = fn;
        return () => {
          stopped = true;
        };
      },
    },
    interval: 1000,
    kill: (it) => killed.push(it),
    pid,
    sampler: () => ({
      sample:
        sample ??
        (async () => {
          n++;
          // a `ps` that failed, once
          if (data.fail) {
            const message = data.fail;
            data.fail = undefined;
            throw new Error(message);
          }
          const snap = {
            cores,
            memory,
            net: { rx: 1024 * n, tx: 512 * n },
            processes: data.processes,
          };
          // a slow `ps`: it read the machine when it began, and answers later
          if (data.hold) {
            data.hold = false;
            await new Promise((resolve) => {
              release = resolve;
            });
          }
          return snap;
        }),
      stop() {
        samplerStopped = true;
      },
    }),
  };
  const app = runApp(() => provideContext(SystemContext, system, App), {
    detect: false,
    mouse,
    sheets: [stylesheet],
    terminal: term.terminal,
  });

  // four, because a sampler that resolves, a state write and the frame it asks
  // for are each a turn of their own
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await frame(app);
    }
  };
  const press = async (...keys) => {
    for (const key of keys) {
      await term.press(key);
      await settle();
    }
  };
  const escape = async () => {
    await pressEscape(term);
    await settle();
  };
  const step = async () => {
    await tick();
    await settle();
  };
  const screen = () => term.viewport.join('\n');
  const it = {
    app,
    data,
    escape,
    killed,
    press,
    release: () => release(),
    get samples() {
      return n;
    },
    tick: () => tick(),
    screen,
    settle,
    step,
    get stopped() {
      return stopped;
    },
    get samplerStopped() {
      return samplerStopped;
    },
    term,
  };
  mounted.push(it);
  return it;
}

// a terminal that draws Unicode, which every assertion on a border or a glyph
// here is written against. A `Panel` asks `unicodeSupported()`, and on Windows
// that is no unless the environment names a terminal that does -- so a CI runner,
// which names none, drew every panel in ASCII. `TERM` is the spelling the glyph
// cases below use for the same thing, and their ASCII case overrides it
beforeEach(() => {
  vi.stubEnv('TERM', 'xterm-256color');
});

afterEach(async () => {
  for (const it of mounted.splice(0)) {
    it.app.exit();
    await it.app.exited;
  }
  vi.unstubAllEnvs();
});

/** Selects the process on the row `by` below the top, then kills it through the dialog. */
async function killRow(app, by) {
  for (let i = 0; i < by; i++) {
    await app.press('j');
  }
  await app.press('x');
  // the dialog opens on No, so a destructive answer takes a deliberate move
  await app.press(KEYS.tab, KEYS.enter);
}

describe('the system monitor', () => {
  it('should draw four titled panels and the key-help footer', async () => {
    const app = mount({ processes: [proc(1, 5, 1), proc(2, 9, 2)] });
    await app.settle();
    await app.step();
    const screen = app.screen();
    expect(screen).toContain('─ cpu · 2 cores ─');
    expect(screen).toContain('─ memory ─');
    expect(screen).toContain('─ network ─');
    expect(screen).toContain('─ processes · 2 of 2 ─');
    expect(screen).toContain('8.0 GiB / 16 GiB');
    expect(screen).toMatch(/cpu1 .* 75%/);
    expect(screen).toMatch(/↑\/↓ select · s sort · \/ filter · x kill · t theme · q quit/);
  });

  it('should sort by cpu first, highest at the top', async () => {
    const app = mount({ processes: [proc(1, 5, 1), proc(2, 90, 2), proc(3, 40, 3)] });
    await app.step();
    const order = app
      .screen()
      .split('\n')
      .flatMap((line) => /proc-(\d+)/.exec(line)?.[1] ?? []);
    expect(order).toEqual(['2', '3', '1']);
  });

  it('should kill the selected process only after the dialog is answered yes', async () => {
    const app = mount({ processes: [proc(1, 5, 1), proc(2, 90, 2), proc(3, 40, 3)] });
    await app.step();

    await app.press('j', 'x');
    expect(app.screen()).toContain('Send SIGTERM to proc-3 (pid 3)?');
    await app.press(KEYS.enter);
    expect(app.killed).toEqual([]);

    await killRow(app, 0);
    expect(app.killed).toEqual([3]);
    expect(app.screen()).toContain('sent SIGTERM to 3');
  });

  it('should send nothing when the pid went to a new process of the same name and user', async () => {
    const app = mount({ processes: [proc(1, 5, 1), proc(2, 90, 2), proc(3, 40, 3)] });
    await app.step();
    await app.press('j', 'x');
    expect(app.screen()).toContain('Send SIGTERM to proc-3 (pid 3)?');

    // proc-3 exits and its pid goes to another proc-3 of the same user before the
    // answer, with no tick in between: only the start time tells them apart, and
    // only a reading taken after Yes can see it
    app.data.processes = [proc(1, 5, 1), proc(2, 90, 2), { ...proc(3, 40, 3), started: 'later' }];
    await app.press(KEYS.tab, KEYS.enter);
    expect(app.killed).toEqual([]);
    expect(app.screen()).toContain('proc-3 (pid 3) has exited: nothing sent');
  });

  it('should wait for the reading in flight, then take one of its own, before it checks the pid', async () => {
    const app = mount({ processes: [proc(1, 5, 1), proc(2, 90, 2), proc(3, 40, 3)] });
    await app.step();
    await app.press('j', 'x');

    // a reading begins while proc-3 is still there, and is slow to answer
    app.data.hold = true;
    app.tick();
    await app.press(KEYS.tab, KEYS.enter);
    expect(app.killed).toEqual([]);

    // proc-3 exits and its pid is reused, and only then does the slow reading
    // answer -- with proc-3 in it, because that is what it saw
    app.data.processes = [proc(1, 5, 1), proc(2, 90, 2), { ...proc(3, 40, 3), started: 'later' }];
    app.release();
    await app.settle();
    expect(app.killed).toEqual([]);
    expect(app.screen()).toContain('proc-3 (pid 3) has exited: nothing sent');
  });

  it('should still send when only the user column changed, from a uid to a name', async () => {
    // /etc/passwd could not be read for the first sample and could for the next
    const app = mount({ processes: [{ ...proc(3, 40, 3), user: '1000' }] });
    await app.step();
    await app.press('x');
    app.data.processes = [proc(3, 40, 3)];
    await app.press(KEYS.tab, KEYS.enter);
    expect(app.killed).toEqual([3]);
  });

  it('should send nothing when the reading after Yes fails, rather than trust the one before it', async () => {
    const app = mount({ processes: [proc(3, 40, 3)] });
    await app.step();
    await app.press('x');

    // the process list cannot be read after the answer, so whether pid 3 is
    // still proc-3 is not known -- and the last reading shown says it is
    app.data.fail = 'ps went away';
    await app.press(KEYS.tab, KEYS.enter);
    expect(app.killed).toEqual([]);
    expect(app.screen()).toContain('pid 3 not checked, nothing sent');
  });

  it('should keep the table when a reading fails, rather than blank it', async () => {
    const app = mount({ processes: [proc(3, 40, 3)] });
    await app.step();
    app.data.fail = 'ps went away';
    await app.step();
    expect(app.screen()).toContain('proc-3');
    expect(app.screen()).toContain('processes · 1 of 1');
  });

  it('should take no reading after quitting while Yes waits for one in flight', async () => {
    const app = mount({ processes: [proc(3, 40, 3)] });
    await app.step();
    await app.press('x');
    app.data.hold = true;
    app.tick();
    await app.press(KEYS.tab, KEYS.enter);
    const before = app.samples;

    // quit while the answer waits on the reading that began before it
    app.app.exit();
    await app.app.exited;
    app.release();
    await app.settle();
    expect(app.samples).toBe(before);
    expect(app.killed).toEqual([]);
  });

  it('should ignore x while a kill is still being checked', async () => {
    const app = mount({ processes: [proc(3, 40, 3)] });
    await app.step();
    await app.press('x');
    app.data.hold = true;
    app.tick();
    await app.press(KEYS.tab, KEYS.enter);
    expect(app.screen()).toContain('checking pid 3...');

    // a second dialog now would be answered while the first answer is pending
    await app.press('x');
    expect(app.screen()).not.toContain('Send SIGTERM');

    app.release();
    await app.settle();
    expect(app.killed).toEqual([3]);
  });

  it('should refuse to kill pid 1 or the monitor itself, without asking', async () => {
    const app = mount({ pid: 2, processes: [proc(1, 90, 1), proc(2, 50, 2)] });
    await app.step();

    await app.press('x');
    expect(app.screen()).not.toContain('Send SIGTERM');
    expect(app.screen()).toContain('pid 1 is init: not sending it SIGTERM');

    await app.press('j', 'x');
    expect(app.screen()).not.toContain('Send SIGTERM');
    expect(app.screen()).toContain('that is this monitor: quit with q');
    expect(app.killed).toEqual([]);
  });

  it('should keep the selection on the same row when a refresh reorders the table', async () => {
    const app = mount({ processes: [proc(1, 5, 1), proc(2, 90, 2), proc(3, 40, 3)] });
    await app.step();
    await app.press('j'); // proc-3, the second row

    // proc-3 moves from the second row to the third and proc-2 takes its place:
    // the highlight stays where the eye left it, on the second row
    app.data.processes = [proc(1, 99, 1), proc(2, 60, 2), proc(3, 50, 3)];
    await app.step();
    await killRow(app, 0);
    expect(app.killed).toEqual([2]);
  });

  it('should draw the selected row in reverse video, and move it with j and k', async () => {
    const app = mount({
      colorLevel: 1,
      processes: [proc(1, 5, 1), proc(2, 90, 2), proc(3, 40, 3)],
    });
    await app.step();
    const rowOf = (name) => app.term.viewport.findIndex((line) => line.includes(name));

    await app.press('j');
    expect(app.term.screen.lastInverse?.row).toBe(rowOf('proc-3'));
    await app.press('j');
    expect(app.term.screen.lastInverse?.row).toBe(rowOf('proc-1'));
    await app.press('k', 'k');
    expect(app.term.screen.lastInverse?.row).toBe(rowOf('proc-2'));
  });

  it('should select the row that is clicked', async () => {
    const app = mount({
      colorLevel: 1,
      mouse: true,
      processes: [proc(1, 5, 1), proc(2, 90, 2), proc(3, 40, 3)],
    });
    await app.step();
    const row = app.term.viewport.findIndex((line) => line.includes('proc-3'));
    const column = (app.term.viewport[row] ?? '').indexOf('proc-3') + 1;
    expect(app.term.screen.lastInverse?.row).not.toBe(row);

    // SGR mouse: press then release at the same cell is a click
    await app.press(`\x1b[<0;${column};${row + 1}M`, `\x1b[<0;${column};${row + 1}m`);
    expect(app.term.screen.lastInverse?.row).toBe(row);
  });

  it('should say what a click on a heading sorted by, as s does', async () => {
    const app = mount({ mouse: true, processes: [proc(1, 5, 9), proc(2, 90, 2), proc(3, 40, 3)] });
    await app.step();
    const row = app.term.viewport.findIndex((line) => line.includes('PID'));
    const column = (app.term.viewport[row] ?? '').indexOf('MEM%') + 1;
    expect(app.screen()).not.toContain('sorted by');

    await app.press(`\x1b[<0;${column};${row + 1}M`, `\x1b[<0;${column};${row + 1}m`);
    expect(app.screen()).toContain('MEM% ▼');
    expect(app.screen()).toContain('sorted by mem');

    // the third click on a heading clears the sort, and the rows are in pid order
    await app.press(`\x1b[<0;${column};${row + 1}M`, `\x1b[<0;${column};${row + 1}m`);
    await app.press(`\x1b[<0;${column};${row + 1}M`, `\x1b[<0;${column};${row + 1}m`);
    expect(app.screen()).toContain('sorted by pid');
  });

  it('should say what a digit sorted by, once the table has the focus', async () => {
    const app = mount({ mouse: true, processes: [proc(1, 5, 9), proc(2, 90, 2), proc(3, 40, 3)] });
    await app.step();
    // a click on a row gives the table the focus, which is what the digits need
    const row = app.term.viewport.findIndex((line) => line.includes('proc-3'));
    const column = (app.term.viewport[row] ?? '').indexOf('proc-3') + 1;
    await app.press(`\x1b[<0;${column};${row + 1}M`, `\x1b[<0;${column};${row + 1}m`);
    expect(app.screen()).not.toContain('sorted by');

    // the fourth column is MEM%
    await app.press('4');
    expect(app.screen()).toContain('MEM% ▼');
    expect(app.screen()).toContain('sorted by mem');
  });

  it('should not replace a later footer message with the sort it came after', async () => {
    // one chunk, so no frame lands between the sort and the theme: a footer written
    // at the next frame would say `sorted by mem` where the last thing done was a theme
    const app = mount({ processes: [proc(1, 5, 9), proc(2, 90, 2)] });
    await app.step();
    await app.term.press('st');
    await app.settle();
    expect(app.screen()).toContain('theme: mono');
    expect(app.screen()).not.toContain('sorted by');
  });

  it('should cycle the sort column with s', async () => {
    const app = mount({ processes: [proc(1, 5, 9), proc(2, 90, 2), proc(3, 40, 3)] });
    await app.step();
    await app.press('s');
    expect(app.screen()).toContain('MEM% ▼');
    expect(app.screen()).toContain('sorted by mem');
    const first = /proc-(\d+)/.exec(app.screen().split('PID')[1] ?? '')?.[1];
    expect(first).toBe('1');
  });

  it('should order by pid, then by name, as s steps on', async () => {
    const app = mount({
      processes: [
        { ...proc(10, 5, 1), name: 'bash' },
        { ...proc(2, 9, 2), name: 'zsh' },
        { ...proc(30, 7, 3), name: 'node' },
      ],
    });
    await app.step();
    const order = () =>
      app
        .screen()
        .split('\n')
        .flatMap((line) => /\d+ chris .*? (bash|zsh|node)\b/.exec(line)?.[1] ?? []);
    expect(order()).toEqual(['zsh', 'node', 'bash']);
    await app.press('s', 's');
    expect(app.screen()).toContain('sorted by pid');
    expect(order()).toEqual(['zsh', 'bash', 'node']);
    await app.press('s');
    expect(app.screen()).toContain('sorted by name');
    expect(order()).toEqual(['bash', 'node', 'zsh']);
  });

  it('should order names by the locale, not by code unit', async () => {
    const app = mount({
      processes: [
        { ...proc(10, 5, 1), name: 'zeta' },
        { ...proc(20, 9, 2), name: '\u00e9lan' },
        { ...proc(30, 7, 3), name: 'bash' },
      ],
    });
    await app.step();
    await app.press('s', 's', 's');
    expect(app.screen()).toContain('sorted by name');
    const names = app
      .screen()
      .split('\n')
      .flatMap((line) => /\d+ chris .*? (\u00e9lan|bash|zeta)/.exec(line)?.[1] ?? []);
    expect(names).toEqual(['bash', '\u00e9lan', 'zeta']);
  });

  it('should keep processes that tie in pid order, whichever way the column runs', async () => {
    // the machine hands them over in any order; two at 0.0% must not trade places
    // from one reading to the next, so the pid breaks the tie going up and going down
    const app = mount({ processes: [proc(30, 0, 1), proc(10, 0, 1), proc(20, 0, 1)] });
    await app.step();
    const pids = () =>
      app
        .screen()
        .split('\n')
        .flatMap((line) => /proc-(\d+)/.exec(line)?.[1] ?? []);
    expect(pids()).toEqual(['10', '20', '30']);
    app.data.processes = [proc(20, 0, 1), proc(30, 0, 1), proc(10, 0, 1)];
    await app.step();
    expect(pids()).toEqual(['10', '20', '30']);
  });

  it('should keep the row when the selected process went away', async () => {
    const app = mount({ processes: [proc(4, 5, 1), proc(5, 90, 2), proc(6, 40, 3)] });
    await app.step();
    await app.press('j'); // proc-6, the second row

    // proc-6 exits: the highlight stays on the second row, which is proc-4 now
    app.data.processes = [proc(4, 5, 1), proc(5, 90, 2)];
    await app.step();
    await killRow(app, 0);
    expect(app.killed).toEqual([4]);
  });

  it('should filter on / and keep the filter on Enter', async () => {
    const app = mount({ processes: [proc(1, 5, 1), proc(22, 90, 2), proc(3, 40, 3)] });
    await app.step();
    await app.press('/', '22', KEYS.enter);
    expect(app.screen()).toContain('processes · 1 of 3');
    expect(app.screen()).not.toContain('proc-3');
  });

  it('should show the whole filter as it is typed, not only its last letter', async () => {
    // SIG-318: a text field drew only the window it was last laid out at, so in
    // a row with no width it shrank to the caret and showed only the last letter.
    // One key per frame here, as a person types: typed in one go, the field never
    // saw a layout between keys
    const app = mount({ processes: [proc(1, 5, 1), proc(2, 9, 2)] });
    await app.step();
    await app.press('/', 'p', 'r', 'o', 'c');
    expect(app.screen()).toMatch(/filter proc/);
  });

  it('should take q as text in the filter, and drop the filter on Escape', async () => {
    const app = mount({ processes: [proc(1, 5, 1)] });
    await app.step();
    await app.press('/', 'q');
    expect(app.app.running).toBe(true);
    expect(app.screen()).toContain('processes · 0 of 1');

    await app.escape();
    expect(app.screen()).toContain('processes · 1 of 1');
    await app.press('q');
    expect(await app.app.exited).toBe(0);
  });

  it('should take its keys with nothing focused, and leave them to the filter when it is focused', async () => {
    // SIG-308: the app's keys are fallbacks, under the focused element. Nothing is
    // focused at the start, which used to mean no key reached them
    const app = mount({ processes: [proc(1, 5, 1), proc(2, 90, 2)] });
    await app.step();
    expect(app.app.input.focus.current.get()).toBeUndefined();

    await app.press('s');
    expect(app.screen()).toContain('sorted by mem');

    // typed into the filter, an `s` is a letter and `t` is not the theme
    await app.press('/', 's', 't');
    expect(app.screen()).toMatch(/filter st/);
    expect(app.screen()).toContain('sorted by mem');
    expect(app.screen()).not.toContain('theme: mono');

    // and the filter handing the focus back leaves nothing focused, with the keys working
    await app.press(KEYS.enter);
    expect(app.app.input.focus.current.get()).toBeUndefined();
    await app.press('t');
    expect(app.screen()).toContain('theme: mono');
  });

  it('should exit 0 on q and give the terminal back', async () => {
    const app = mount();
    await app.step();
    expect(app.term.screen.alternate).toBe(true);

    await app.press('q');
    expect(await app.app.exited).toBe(0);
    expect(app.term.screen.alternate).toBe(false);
    expect(app.term.stdin.rawMode).toBe(false);
  });

  it('should exit 130 on Ctrl-C, even with the filter focused', async () => {
    const app = mount();
    await app.step();
    await app.press('/', 'ab', ctrl('c'));
    expect(await app.app.exited).toBe(130);
    expect(app.term.screen.alternate).toBe(false);
  });

  it('should switch themes with t', async () => {
    const app = mount();
    await app.step();
    await app.press('t');
    expect(app.screen()).toContain('theme: mono');
  });

  it('should restyle the roles when the theme moves, a dialog included', async () => {
    const ESC = String.fromCharCode(0x1b);
    // not pid 1, which the monitor refuses to kill without opening the dialog
    const app = mount({ colorLevel: 1, processes: [proc(4, 5, 1)] });
    await app.step();
    // the framework's accent is cyan, and violet's is magenta
    expect(app.term.output).toContain(`${ESC}[36m`);
    expect(app.term.output).not.toContain(`${ESC}[35m`);

    await app.press('t', 't');
    expect(app.term.output).toContain(`${ESC}[35mtheme: violet`);

    // a dialog is appended beside the app's root rather than inside it, so the
    // theme has to be on the host for the dialog's title to follow. The title
    // rather than the focused button since SIG-199: a button's focus is the
    // focus role, inverse, which is the same under every palette
    await app.press('x');
    expect(app.term.output).toMatch(new RegExp(`${ESC}\\[1;95mKill process`));
    expect(app.term.output).toContain(`[ ${ESC}[7mNo${ESC}[27m ]`);
  });

  it('should come back to the framework colours after a lap of the themes, leaking nothing', async () => {
    const ESC = String.fromCharCode(0x1b);
    const app = mount({ colorLevel: 1 });
    await app.step();
    // violet is magenta where the framework is cyan
    await app.press('t', 't');
    expect(app.term.output).toContain(`${ESC}[35mtheme: violet`);

    // amber, phosphor, neon and round to `sigil`: no theme sheet at all, so the
    // accent is the framework's cyan again with nothing restated to get it there
    const seen = app.term.output.length;
    await app.press('t', 't', 't', 't');
    expect(app.screen()).toContain('theme: sigil');
    expect(app.term.output.slice(seen)).toContain(`${ESC}[36mtheme: sigil`);
  });

  it('should reflow into a smaller screen', async () => {
    const app = mount({ processes: [proc(1, 5, 1)] });
    await app.step();
    app.term.resize(64, 20);
    await app.settle();
    const lines = app.term.viewport;
    expect(lines).toHaveLength(20);
    expect(lines[0]).toMatch(/^╭─ cpu · 2 cores ─+╮╭─ memory ─+╮$/);
    expect(lines.every((line) => [...line].length <= 64)).toBe(true);
    expect(app.screen()).toContain('proc-1');
  });

  it('should refit the footer to a resize, with the status keeping its width beside it', async () => {
    // the footer used to be told the terminal's width less a guess at the status,
    // read only when the bindings or the focus moved -- so a resize left it fitted
    // to the old width. It is fitted to its box now, which is the row less the status
    const app = mount({ columns: 60, processes: [proc(1, 5, 1)] });
    await app.step();
    expect(app.term.viewport.at(-1)).toBe(' ↑/↓ select · s sort · / filter · x kill · q quit …');

    app.term.resize(100, 30);
    await app.settle();
    expect(app.term.viewport.at(-1)).toBe(
      ' ↑/↓ select · s sort · / filter · x kill · t theme · q quit'
    );

    await app.press('t');
    app.term.resize(40, 30);
    await app.settle();
    const footer = app.term.viewport.at(-1) ?? '';
    expect(footer).toMatch(/^ ↑\/↓ select · q quit … +theme: mono$/);
    expect([...footer].length).toBeLessThanOrEqual(40);
  });

  it('should fit the screen however many cores there are, wrapping them into columns', async () => {
    // the root is a flex item of the runner's host, and a flex item keeps its
    // content's height as a minimum unless told otherwise: eighteen cores pushed
    // the screen past its bottom edge and never wrapped until runApp() gave the
    // root `min-height: 0`, which the stylesheet no longer has to say
    const app = mount({ cores: Array.from({ length: 18 }, () => 0.5), rows: 24 });
    await app.step();
    const lines = app.term.viewport;
    expect(lines.at(-1)).toContain('↑/↓ select');
    expect(lines.some((line) => /cpu0 .* cpu9 /.test(line))).toBe(true);
    expect(app.screen()).toContain('─ processes ·');
  });

  it('should stop sampling when it exits, and stop the reading still in flight', async () => {
    const app = mount();
    await app.step();
    expect(app.stopped).toBe(false);
    expect(app.samplerStopped).toBe(false);
    app.app.exit();
    await app.app.exited;
    expect(app.stopped).toBe(true);
    // what kills a `ps` still running, which would otherwise hold the process open
    expect(app.samplerStopped).toBe(true);
  });

  it('should not start a sample while the last one is still being read', async () => {
    let calls = 0;
    /** @type {(snap: object) => void} */
    let finish = () => {};
    const sample = () => {
      calls++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    const app = mount({ sample });
    await app.settle();
    expect(calls).toBe(1);

    // the clock ticks twice while the first reading is still out
    app.tick();
    app.tick();
    await app.settle();
    expect(calls).toBe(1);

    finish({ cores: [0.5], memory: { total: 2, used: 1 }, net: { rx: 0, tx: 0 }, processes: [] });
    await app.settle();
    app.tick();
    await app.settle();
    expect(calls).toBe(2);
  });

  it('should report a reading that fails, and read again on the next tick', async () => {
    let calls = 0;
    const sample = async () => {
      calls++;
      if (calls === 1) {
        throw new Error('ps went away');
      }
      return { cores: [0.5], memory: { total: 2, used: 1 }, net: { rx: 0, tx: 0 }, processes: [] };
    };
    const app = mount({ sample });
    await app.settle();
    expect(app.screen()).toContain('could not read the system: ps went away');

    // a failed reading is over, so the next tick is not skipped as overlapping it,
    // and the one that lands takes the failure down
    app.tick();
    await app.settle();
    expect(calls).toBe(2);
    expect(app.screen()).not.toContain('could not read the system');
  });

  it('should take down only the failure it put up when a reading lands', async () => {
    const app = mount({ processes: [proc(3, 40, 3)] });
    await app.step();
    app.data.fail = 'ps went away';
    await app.step();
    expect(app.screen()).toContain('could not read the system: ps went away');

    // something else said something since, and that stays
    await app.press('s');
    await app.step();
    expect(app.screen()).toContain('sorted by mem');
  });

  // A chart draws in braille where the terminal can show it and in ASCII where
  // it cannot, and it asks `unicodeSupported()`, which reads the environment --
  // so the glyph set is pinned rather than left to the machine running the
  // suite. Windows without Windows Terminal is ASCII, which is how this test
  // failed on every Windows job while it assumed braille. `TERM` answers on
  // every platform; the rest are what Windows also asks, blanked so the ASCII
  // case is ASCII inside Windows Terminal too
  const GLYPHS = {
    ascii: {
      ConEmuTask: '',
      TERM: 'dumb',
      TERMINAL_EMULATOR: '',
      TERMINUS_SUBLIME: '',
      TERM_PROGRAM: '',
      WT_SESSION: '',
    },
    unicode: { TERM: 'xterm-256color' },
  };

  it.each([
    ['braille', 'unicode', /│ +│ +[⠁-⣿] +│$/m, / 0% ┤ +│$/m],
    // the panel's border falls back with the glyphs, so its edge is ASCII here too
    ['ASCII', 'ascii', /\| +\| +\* +\|$/m, / 0% \+ +\|$/m],
  ])(
    'should draw the first memory sample on the history chart rather than a line along its floor, in %s',
    async (_name, glyphs, point, floor) => {
      for (const [key, value] of Object.entries(GLYPHS[glyphs])) {
        vi.stubEnv(key, value);
      }
      try {
        const app = mount();
        await app.step();
        const screen = app.screen();
        // the one reading, 50%, is a point mid-plot, and the row at 0% is empty
        expect(screen).toMatch(point);
        expect(screen).toMatch(floor);
      } finally {
        vi.unstubAllEnvs();
      }
    }
  );
});
