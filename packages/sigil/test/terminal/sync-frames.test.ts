/**
 * Every frame is marked with synchronized output, DECSET 2026 (SIG-1446).
 *
 * A terminal that knows the mode shows a marked frame whole. What can go wrong is a
 * begin with no end, which holds the screen back, so most of what is here counts the
 * two. The bytes are kept as a stream per descriptor and as one log of both, since a
 * stderr line above a region is written between two writes to stdout.
 */

import { createFullscreenCanvas, createInlineCanvas } from '../../src/canvas/index.js';
import {
  BEGIN_SYNC,
  createLiveRegion,
  createTerminal,
  END_SYNC,
  ERASE_DOWN,
  type Terminal,
} from '../../src/terminal/index.js';
import { Screen } from '../../src/testing/screen.js';
import { describe, expect, it } from 'vitest';

type Handler = (...args: unknown[]) => void;

/** A process that can be signalled, and remembers what was raised again. */
function fakeProc() {
  const handlers = new Map<string, Set<Handler>>();
  const killed: string[] = [];
  return {
    emit(event: string): void {
      for (const handler of Array.from(handlers.get(event) ?? [])) {
        handler(event);
      }
    },
    kill(_pid: number, signal: string): boolean {
      killed.push(signal);
      return true;
    },
    killed,
    listenerCount: (event: string) => handlers.get(event)?.size ?? 0,
    on(event: string, handler: Handler): void {
      handlers.set(event, (handlers.get(event) ?? new Set()).add(handler));
    },
    pid: 1,
    removeListener(event: string, handler: Handler): void {
      handlers.get(event)?.delete(handler);
    },
  };
}

interface Setup {
  /** Every write to either stream, in order. */
  log: string[];
  /** Set to take half of the next write and throw. */
  fail: { err?: boolean; out?: boolean };
  proc: ReturnType<typeof fakeProc>;
  screen: Screen;
  terminal: Terminal;
}

function setup(isTTY = true): Setup {
  const log: string[] = [];
  const fail: Setup['fail'] = {};
  const proc = fakeProc();
  const screen = new Screen(20, 8);
  const stream = (name: 'err' | 'out') => ({
    columns: 20,
    isTTY,
    on() {},
    removeListener() {},
    rows: 8,
    write(chunk: string): boolean {
      if (fail[name]) {
        fail[name] = false;
        log.push(chunk.slice(0, Math.floor(chunk.length / 2)));
        throw Object.assign(new Error('write EAGAIN'), { code: 'EAGAIN' });
      }
      log.push(chunk);
      screen.write(chunk);
      return true;
    },
  });
  const terminal = createTerminal({
    env: {},
    isTTY,
    proc: proc as never,
    stderr: stream('err') as never,
    stdin: undefined,
    stdout: stream('out') as never,
  });
  return { fail, log, proc, screen, terminal };
}

/** Windows has no `SIGTSTP`, so nothing listens for one there. */
const windows = process.platform === 'win32';

const count = (text: string, marker: string): number => text.split(marker).length - 1;

/** Whether the last marker written leaves the terminal holding its output. */
const held = (log: string[]): boolean => {
  const all = log.join('');
  return all.lastIndexOf(BEGIN_SYNC) > all.lastIndexOf(END_SYNC);
};

/** What a user would be looking at, the log above the region included. */
const shown = (screen: Screen): string => screen.log.map((line) => line.trimEnd()).join('\n');

const row =
  (...rows: string[]) =>
  (painter: { text: (x: number, y: number, s: string) => unknown }) => {
    for (const [y, text] of rows.entries()) {
      painter.text(0, y, text);
    }
  };

/** The three things that draw frames, each able to draw one line of text. */
const drawers = {
  'a full-screen canvas': (terminal: Terminal) => {
    const canvas = createFullscreenCanvas({ terminal });
    return { draw: (text: string) => canvas.render(row(text)), stop: () => canvas.stop() };
  },
  'a live region': (terminal: Terminal) => {
    const region = createLiveRegion({ terminal });
    return { draw: (text: string) => region.render(text), stop: () => region.stop() };
  },
  'an inline canvas': (terminal: Terminal) => {
    const canvas = createInlineCanvas({ terminal });
    return { draw: (text: string) => canvas.render(row(text)), stop: () => canvas.stop() };
  },
};

describe.each(Object.entries(drawers))('the frames of %s', (_name, create) => {
  it('should each be one write, marked at both ends', () => {
    const { log, terminal } = setup();
    const drawer = create(terminal);
    drawer.draw('one');
    log.length = 0;

    drawer.draw('two');

    expect(log).toHaveLength(1);
    expect(log[0].startsWith(BEGIN_SYNC)).toBe(true);
    expect(log[0].endsWith(END_SYNC)).toBe(true);
    expect(count(log[0], BEGIN_SYNC)).toBe(1);
    expect(count(log[0], END_SYNC)).toBe(1);
  });

  it('should write nothing at all for a frame that changed nothing', () => {
    const { log, terminal } = setup();
    const drawer = create(terminal);
    drawer.draw('one');
    log.length = 0;

    drawer.draw('one');

    expect(log).toEqual([]);
  });

  it('should have no markers where the output is not a terminal', () => {
    const { log, terminal } = setup(false);
    const drawer = create(terminal);
    drawer.draw('one');
    drawer.draw('two');
    drawer.stop();

    expect(log.join('')).toContain('two');
    expect(log.join('')).not.toContain('\x1b[?2026');
  });

  it.each(['SIGINT', 'SIGTERM', 'SIGHUP', 'exit'])(
    'should be ended on %s after a write that broke off inside one',
    (event) => {
      const { fail, log, proc, terminal } = setup();
      const drawer = create(terminal);
      drawer.draw('one');
      fail.out = true;
      expect(() => drawer.draw('a longer second line')).toThrow('EAGAIN');
      expect(held(log)).toBe(true);
      log.length = 0;

      proc.emit(event);

      // before anything else that is put back, since a terminal may hold that too
      expect(log[0]).toBe(END_SYNC);
      expect(held(log)).toBe(false);
    }
  );

  it.skipIf(windows)('should be ended before the process stops for Ctrl-Z', () => {
    const { fail, log, proc, terminal } = setup();
    const drawer = create(terminal);
    drawer.draw('one');
    fail.out = true;
    expect(() => drawer.draw('a longer second line')).toThrow('EAGAIN');
    log.length = 0;

    proc.emit('SIGTSTP');

    expect(log[0]).toBe(END_SYNC);
    expect(proc.killed).toEqual(['SIGTSTP']);
  });

  it('should owe no end once the next frame is whole', () => {
    const { fail, log, terminal } = setup();
    const drawer = create(terminal);
    drawer.draw('one');
    fail.out = true;
    expect(() => drawer.draw('a longer second line')).toThrow('EAGAIN');
    drawer.draw('three');
    log.length = 0;

    terminal.restore();

    expect(log.join('')).not.toContain(END_SYNC);
  });
});

/** The two that sit under a log, each with a row drawn. */
const inline = {
  'a live region': (terminal: Terminal) => {
    const region = createLiveRegion({ terminal });
    region.render('region');
    return region;
  },
  'an inline canvas': (terminal: Terminal) => {
    const canvas = createInlineCanvas({ terminal });
    canvas.render(row('region'));
    return canvas;
  },
};

describe.each(Object.entries(inline))('a line written above %s', (_name, create) => {
  it('should be one frame with the erase and the redraw', () => {
    const { log, screen, terminal } = setup();
    const region = create(terminal);
    log.length = 0;

    region.write('a line');

    expect(log).toHaveLength(1);
    expect(log[0].startsWith(BEGIN_SYNC)).toBe(true);
    expect(log[0].endsWith(END_SYNC)).toBe(true);
    expect(shown(screen).trimEnd()).toBe('a line\nregion');
  });

  it('should be one frame around a line that goes to stderr', () => {
    const { log, screen, terminal } = setup();
    create(terminal);
    log.length = 0;

    terminal.writeStatus('a line');

    expect(log).toHaveLength(3);
    expect(log[0].startsWith(BEGIN_SYNC)).toBe(true);
    expect(log[0]).not.toContain(END_SYNC);
    // stderr may be somebody else's screen, so it gets the line and nothing more
    expect(log[1]).toBe('a line\r\n');
    expect(log[2].endsWith(END_SYNC)).toBe(true);
    expect(shown(screen).trimEnd()).toBe('a line\nregion');
  });

  it('should end the frame when the write to stderr throws', () => {
    const { fail, log, screen, terminal } = setup();
    create(terminal);
    fail.err = true;

    expect(() => terminal.writeStatus('a line')).toThrow('EAGAIN');

    expect(held(log)).toBe(false);
    expect(shown(screen)).toContain('region');
  });

  it.skipIf(windows)('should write the line alone while the process is stopped', () => {
    const { log, proc, terminal } = setup();
    const region = create(terminal);
    proc.emit('SIGTSTP');
    log.length = 0;

    region.write('a line');

    expect(log).toEqual(['a line\r\n']);
  });
});

describe('an inline canvas that changes size', () => {
  it('should erase the old rows inside the frame that draws the new ones', () => {
    const { log, screen, terminal } = setup();
    const canvas = createInlineCanvas({ terminal });
    canvas.render(row('one'));
    log.length = 0;

    canvas.resize(20, 3);
    expect(log).toEqual([]);
    canvas.render(row('one', 'two', 'three'));

    expect(log).toHaveLength(1);
    expect(log[0]).toContain(ERASE_DOWN);
    expect(log[0].startsWith(BEGIN_SYNC)).toBe(true);
    expect(shown(screen).trimEnd()).toBe('one\ntwo\nthree');
  });

  it.each(['stop', 'done'] as const)(
    'should still erase them when %s() comes before another frame',
    (end) => {
      const { screen, terminal } = setup();
      const canvas = createInlineCanvas({ terminal });
      canvas.render(row('one'));
      canvas.resize(20, 3);

      canvas[end]();

      expect(shown(screen).trim()).toBe('');
    }
  );

  it('should erase the rows it drew when it is resized twice', () => {
    const { screen, terminal } = setup();
    const canvas = createInlineCanvas({ terminal });
    canvas.render(row('one', 'x'));
    canvas.resize(20, 4);
    canvas.resize(20, 2);
    canvas.render(row('two', 'three'));

    expect(shown(screen).trimEnd()).toBe('two\nthree');
  });
});
