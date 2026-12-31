import { createFullscreenCanvas, createInlineCanvas } from '../../src/canvas/backend.js';
import { createTerminal, type ProcessLike } from '../../src/terminal/index.js';
import { createLiveRegion } from '../../src/terminal/live.js';
import {
  BEGIN_SYNC,
  CURSOR_HOME,
  cursorUp,
  DISABLE_MOUSE_BUTTONS,
  DISABLE_MOUSE_SGR,
  DISABLE_PASTE,
  ENABLE_MOUSE_BUTTONS,
  ENABLE_MOUSE_SGR,
  ENABLE_PASTE,
  END_SYNC,
  ENTER_ALT_SCREEN,
  ERASE_DOWN,
  HIDE_CURSOR,
  LEAVE_ALT_SCREEN,
  POP_KEYBOARD_FLAGS,
  PUSH_KEYBOARD_FLAGS,
  SHOW_CURSOR,
} from '../../src/terminal/sequences.js';
import { holdSuspend } from '../../src/util/suspend.js';
import { twoTurns } from '../turns.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** A process that records what it is told and stops nothing. */
function createProc() {
  const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
  const proc = {
    kills: [] as string[],
    /** What each signal's listener count was as it was raised. */
    listening: [] as number[],
    pid: 4321,
    count: (event: string) => handlers.get(event)?.length ?? 0,
    emit(event: string) {
      for (const handler of (handlers.get(event) ?? []).slice()) {
        handler();
      }
    },
    kill(_pid: number, signal: string) {
      proc.kills.push(signal);
      proc.listening.push(proc.count(signal));
    },
    listenerCount: (event: string) => proc.count(event),
    listeners: (event: string) => handlers.get(event) ?? [],
    on(event: string, listener: (...args: unknown[]) => void) {
      handlers.set(event, [...(handlers.get(event) ?? []), listener]);
    },
    removeListener(event: string, listener: (...args: unknown[]) => void) {
      handlers.set(
        event,
        (handlers.get(event) ?? []).filter((it) => it !== listener)
      );
    },
  };
  return proc satisfies ProcessLike;
}

function createStream(columns = 40) {
  const stream = {
    chunks: [] as string[],
    columns,
    isTTY: true,
    refreshed: 0,
    rows: 10,
    _refreshSize() {
      stream.refreshed++;
    },
    /**
     * What has been written since the last call, without the markers around a frame, which
     * are `sync-frames.test.ts`'s subject.
     */
    take: () =>
      stream.chunks.splice(0).join('').replaceAll(BEGIN_SYNC, '').replaceAll(END_SYNC, ''),
    write(chunk: string) {
      stream.chunks.push(chunk);
      return true;
    },
  };
  return stream;
}

function setup() {
  const proc = createProc();
  const stdout = createStream();
  const raw: boolean[] = [];
  const terminal = createTerminal({
    proc,
    stderr: createStream(),
    stdin: { isTTY: true, setRawMode: (mode) => raw.push(mode) },
    stdout,
  });
  return { proc, raw, stdout, terminal };
}

describe.skipIf(process.platform === 'win32')('a stop with SIGTSTP (SIG-1448)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('should give everything back, stop for real, and take it all again', () => {
    const { proc, raw, stdout, terminal } = setup();
    terminal.enterAltScreen();
    terminal.enableKeyboardProtocol();
    terminal.enableBracketedPaste();
    terminal.enableMouse();
    terminal.hideCursor();
    terminal.setRawMode(true);
    stdout.take();
    raw.length = 0;

    proc.emit('SIGTSTP');

    expect(stdout.take()).toBe(
      DISABLE_MOUSE_BUTTONS +
        DISABLE_MOUSE_SGR +
        DISABLE_PASTE +
        POP_KEYBOARD_FLAGS +
        LEAVE_ALT_SCREEN +
        SHOW_CURSOR
    );
    expect(raw).toEqual([false]);
    // raised with the listener off, so that the default action is what happens
    expect(proc.kills).toEqual(['SIGTSTP']);
    expect(proc.listening).toEqual([0]);

    proc.emit('SIGCONT');

    expect(stdout.take()).toBe(
      ENTER_ALT_SCREEN +
        PUSH_KEYBOARD_FLAGS +
        ENABLE_PASTE +
        ENABLE_MOUSE_SGR +
        ENABLE_MOUSE_BUTTONS +
        HIDE_CURSOR
    );
    expect(raw).toEqual([false, true]);
    expect(stdout.refreshed).toBe(1);
    expect(proc.count('SIGTSTP')).toBe(1);
    terminal.restore();
  });

  it('should stop and continue a second time', () => {
    const { proc, stdout, terminal } = setup();
    terminal.hideCursor();
    stdout.take();

    for (let i = 0; i < 2; i++) {
      proc.emit('SIGTSTP');
      expect(stdout.take()).toBe(SHOW_CURSOR);
      proc.emit('SIGCONT');
      expect(stdout.take()).toBe(HIDE_CURSOR);
    }
    expect(proc.kills).toEqual(['SIGTSTP', 'SIGTSTP']);
    terminal.restore();
  });

  it('should write nothing for a SIGCONT that no stop came before', () => {
    const { proc, raw, stdout, terminal } = setup();
    terminal.hideCursor();
    terminal.setRawMode(true);
    stdout.take();
    raw.length = 0;

    proc.emit('SIGCONT');

    expect(stdout.take()).toBe('');
    expect(raw).toEqual([]);
    terminal.restore();
  });

  it('should take it all again when the stop is discarded', () => {
    vi.useFakeTimers();
    const { proc, stdout, terminal } = setup();
    terminal.hideCursor();
    stdout.take();

    proc.emit('SIGTSTP');
    stdout.take();
    // an orphaned process group: the kernel drops it, so no SIGCONT comes
    vi.advanceTimersByTime(1000);

    expect(stdout.take()).toBe(HIDE_CURSOR);
    expect(proc.count('SIGTSTP')).toBe(1);
    terminal.restore();
  });

  it('should leave the screen and the stop to a host that listens', () => {
    const { proc, stdout, terminal } = setup();
    terminal.hideCursor();
    stdout.take();
    proc.on('SIGTSTP', () => {});

    proc.emit('SIGTSTP');

    expect(stdout.take()).toBe('');
    expect(proc.kills).toEqual([]);
    terminal.restore();
  });

  it('should listen only while something is held', async () => {
    const { proc, terminal } = setup();
    expect(proc.count('SIGTSTP') + proc.count('SIGCONT')).toBe(0);

    terminal.hideCursor();
    expect(proc.count('SIGTSTP')).toBe(1);
    expect(proc.count('SIGCONT')).toBe(1);

    terminal.showCursor();
    await twoTurns();
    expect(proc.count('SIGTSTP') + proc.count('SIGCONT')).toBe(0);
  });

  it('should not drop a stop that came just before the last holder let go', () => {
    const { proc, terminal } = setup();
    terminal.hideCursor();
    terminal.showCursor();

    proc.emit('SIGTSTP');

    expect(proc.kills).toEqual(['SIGTSTP']);
  });

  it('should stop once for two terminals, both giving back and taking again', () => {
    const { proc, stdout, terminal } = setup();
    const other = createStream();
    const second = createTerminal({ proc, stdin: undefined, stdout: other });
    terminal.hideCursor();
    second.enterAltScreen();
    stdout.take();
    other.take();

    proc.emit('SIGTSTP');

    expect(proc.kills).toEqual(['SIGTSTP']);
    expect(stdout.take()).toBe(SHOW_CURSOR);
    expect(other.take()).toBe(LEAVE_ALT_SCREEN);

    proc.emit('SIGCONT');

    expect(stdout.take()).toBe(HIDE_CURSOR);
    expect(other.take()).toBe(ENTER_ALT_SCREEN);
    terminal.restore();
    second.restore();
  });

  it('should not leave the alternate screen twice when restored while stopped', () => {
    // a second `?1049l` puts the cursor back where it was saved, over the shell's lines
    const { proc, raw, stdout, terminal } = setup();
    terminal.enterAltScreen();
    terminal.hideCursor();
    terminal.setRawMode(true);
    proc.emit('SIGTSTP');
    stdout.take();
    raw.length = 0;

    proc.emit('SIGTERM');

    expect(stdout.take()).toBe('');
    expect(raw).toEqual([]);
  });

  it('should record what is asked for while stopped and write it on continue', () => {
    const { proc, raw, stdout, terminal } = setup();
    terminal.hideCursor();
    proc.emit('SIGTSTP');
    stdout.take();

    terminal.enableBracketedPaste();
    terminal.setRawMode(true);
    terminal.showCursor();

    expect(stdout.take()).toBe('');
    expect(raw).toEqual([]);

    proc.emit('SIGCONT');

    expect(stdout.take()).toBe(ENABLE_PASTE);
    expect(raw).toEqual([true]);
    terminal.restore();
  });

  it('should write again after letting go while stopped', () => {
    const { proc, stdout, terminal } = setup();
    terminal.hideCursor();
    proc.emit('SIGTSTP');
    terminal.showCursor();
    stdout.take();

    terminal.hideCursor();

    expect(stdout.take()).toBe(HIDE_CURSOR);
    terminal.restore();
  });

  it('should listen for nothing on a process it cannot signal', () => {
    const proc = createProc();
    const bare: ProcessLike = { on: proc.on, removeListener: proc.removeListener };
    const terminal = createTerminal({ proc: bare, stdout: createStream() });

    terminal.hideCursor();

    expect(proc.count('SIGTSTP') + proc.count('SIGCONT')).toBe(0);
    terminal.restore();
  });

  it('should stop with SIGSTOP for a holder that cannot have the stop discarded', () => {
    const proc = createProc();
    const release = holdSuspend({ hard: true, resume: () => {}, suspend: () => {} }, proc);

    proc.emit('SIGTSTP');

    expect(proc.kills).toEqual(['SIGSTOP']);
    release(true);
    expect(proc.count('SIGTSTP') + proc.count('SIGCONT')).toBe(0);
  });

  it('should share one listener with another copy of the runtime', async () => {
    // two copies each listening would take each other for a host, and Ctrl-Z would do nothing
    const proc = createProc();
    const first = holdSuspend({ resume: () => {}, suspend: () => {} }, proc);
    vi.resetModules();
    const copy = await import('../../src/util/suspend.js');
    expect(copy.holdSuspend).not.toBe(holdSuspend);
    const second = copy.holdSuspend({ resume: () => {}, suspend: () => {} }, proc);

    expect(proc.count('SIGTSTP')).toBe(1);
    proc.emit('SIGTSTP');
    expect(proc.kills).toEqual(['SIGTSTP']);
    first(true);
    second(true);
    proc.emit('SIGCONT');
  });

  describe('a live region', () => {
    it('should erase itself and draw again below what the shell wrote', () => {
      const { proc, stdout, terminal } = setup();
      const region = createLiveRegion({ terminal });
      region.render('one\ntwo');
      stdout.take();

      proc.emit('SIGTSTP');
      expect(stdout.take()).toBe(cursorUp(1) + CURSOR_HOME + ERASE_DOWN + SHOW_CURSOR);

      // a timer that fires before the process has stopped draws nothing
      region.render('three\nfour');
      expect(stdout.take()).toBe('');

      proc.emit('SIGCONT');
      expect(stdout.take()).toBe(HIDE_CURSOR + 'three\r\nfour');
      region.stop();
    });

    it('should draw the same frame again when nothing was rendered while stopped', () => {
      const { proc, stdout, terminal } = setup();
      const region = createLiveRegion({ terminal });
      region.render('working');
      proc.emit('SIGTSTP');
      stdout.take();

      proc.emit('SIGCONT');

      expect(stdout.take()).toBe(HIDE_CURSOR + 'working');
      region.stop();
    });

    it('should leave the frame it had when it finishes with no text while paused', () => {
      const { proc, stdout, terminal } = setup();
      const region = createLiveRegion({ terminal });
      region.render('working');
      proc.emit('SIGTSTP');
      stdout.take();

      region.done();

      expect(stdout.take()).toContain('working\r\n');
    });

    it('should draw the newest frame after a line was written while stopped', () => {
      const { proc, stdout, terminal } = setup();
      const region = createLiveRegion({ terminal });
      region.render('old');
      proc.emit('SIGTSTP');
      region.render('new');
      region.write('a line');
      stdout.take();

      proc.emit('SIGCONT');

      expect(stdout.take()).toBe(HIDE_CURSOR + 'new');
      region.stop();
    });

    it('should erase nothing of the shell when restored after a resize while stopped', () => {
      const { proc, stdout, terminal } = setup();
      let resized = (): void => {};
      Object.assign(stdout, {
        on: (event: string, fn: () => void) => {
          if (event === 'resize') {
            resized = fn;
          }
        },
      });
      const region = createLiveRegion({ terminal });
      region.render('working');
      proc.emit('SIGTSTP');
      resized();
      stdout.take();

      proc.emit('SIGTERM');

      expect(stdout.take()).toBe('');
    });

    it('should leave its last frame when it finishes while paused', () => {
      const { proc, stdout, terminal } = setup();
      const region = createLiveRegion({ terminal });
      region.render('working');
      proc.emit('SIGTSTP');
      stdout.take();

      region.done('done');

      expect(stdout.take()).toContain('done\r\n');
    });
  });

  describe('an inline canvas', () => {
    const draw = (text: string) => (painter: { text(x: number, y: number, t: string): void }) =>
      painter.text(0, 0, text);

    it('should erase itself and repaint in full, with no walk up', () => {
      const { proc, stdout, terminal } = setup();
      const canvas = createInlineCanvas({ height: 2, terminal });
      canvas.render(draw('hello'));
      stdout.take();

      proc.emit('SIGTSTP');
      expect(stdout.take()).toContain(ERASE_DOWN);

      canvas.render(draw('later'));
      expect(stdout.take()).toBe('');

      proc.emit('SIGCONT');
      const again = stdout.take();
      expect(again).toContain('later');
      // reserving its two rows afresh, rather than walking up over the shell's
      expect(again.indexOf('\n')).toBeLessThan(again.indexOf(cursorUp(1)));
      canvas.stop();
    });

    it('should leave its last frame when it finishes while paused', () => {
      const { proc, stdout, terminal } = setup();
      const canvas = createInlineCanvas({ terminal });
      canvas.render(draw('kept'));
      proc.emit('SIGTSTP');
      stdout.take();

      canvas.done();

      expect(stdout.take()).toContain('kept');
    });
  });

  describe('a full screen canvas', () => {
    it('should repaint every cell once the screen is back', () => {
      const { proc, stdout, terminal } = setup();
      const canvas = createFullscreenCanvas({ terminal });
      canvas.render((painter) => painter.text(0, 0, 'hello'));
      stdout.take();

      proc.emit('SIGTSTP');
      expect(stdout.take()).toContain(LEAVE_ALT_SCREEN);

      canvas.present();
      expect(stdout.take()).toBe('');

      proc.emit('SIGCONT');
      const again = stdout.take();
      expect(again.indexOf(ENTER_ALT_SCREEN)).toBeGreaterThanOrEqual(0);
      expect(again.indexOf('hello')).toBeGreaterThan(again.indexOf(ENTER_ALT_SCREEN));
      canvas.stop();
    });
  });
});
