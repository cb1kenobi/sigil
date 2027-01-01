import { createTerminal, type OutputStream } from '../../src/terminal/index.js';
import { createLiveRegion, frameHeight } from '../../src/terminal/live.js';
import {
  BEGIN_SYNC,
  CURSOR_HOME,
  cursorUp,
  END_SYNC,
  ERASE_DOWN,
  HIDE_CURSOR,
  SHOW_CURSOR,
} from '../../src/terminal/sequences.js';
import { describe, expect, it } from 'vitest';

function createStream(opts: { columns?: number; isTTY?: boolean } = {}) {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  return {
    columns: opts.columns ?? 20,
    isTTY: opts.isTTY ?? true,
    written: [] as string[],

    /** Without the markers around a frame, which are `sync-frames.test.ts`'s subject. */
    get output() {
      return this.written.join('').replaceAll(BEGIN_SYNC, '').replaceAll(END_SYNC, '');
    },

    on(event: string, listener: (...args: unknown[]) => void) {
      let set = listeners.get(event);
      if (!set) {
        listeners.set(event, (set = new Set()));
      }
      set.add(listener);
      return this;
    },

    removeListener(event: string, listener: (...args: unknown[]) => void) {
      listeners.get(event)?.delete(listener);
      return this;
    },

    emit(event: string) {
      // eslint-disable-next-line unicorn/no-useless-spread
      for (const listener of [...(listeners.get(event) ?? [])]) {
        listener();
      }
    },

    write(chunk: string) {
      this.written.push(chunk);
      return true;
    },
  };
}

function setup(opts: { columns?: number; isTTY?: boolean; stderrTTY?: boolean } = {}) {
  const stdout = createStream(opts);
  // a fake `stderr` as well as a fake `stdout`, or the terminal's EPIPE guard
  // goes on the real `process.stderr` -- which under vitest is one stream shared
  // by every test in the worker, so the file's twenty-eight terminals trip
  // Node's ten-listener warning on a stream this test never meant to touch
  const stderr = createStream({ ...opts, isTTY: opts.stderrTTY ?? opts.isTTY });
  const proc = { on() {}, removeListener() {}, listenerCount: () => 0 };
  const terminal = createTerminal({
    env: {},
    isTTY: opts.isTTY ?? true,
    proc,
    stderr: stderr as unknown as OutputStream,
    stdin: undefined,
    stdout: stdout as unknown as OutputStream,
  });
  const region = createLiveRegion({ terminal });
  return { region, stderr, stdout, terminal };
}

/** What a repaint of a region `rows` tall looks like. */
function repaint(rows: number) {
  return cursorUp(rows - 1) + CURSOR_HOME + ERASE_DOWN;
}

describe('frameHeight()', () => {
  it('should count a short line as one row', () => {
    expect(frameHeight('hello', 20)).to.equal(1);
  });

  it('should count the rows a line wraps to', () => {
    expect(frameHeight('x'.repeat(45), 20)).to.equal(3);
  });

  it('should count an empty line as a row', () => {
    expect(frameHeight('', 20)).to.equal(1);
    expect(frameHeight('a\n\nb', 20)).to.equal(3);
  });

  // counting characters rather than columns wraps a CJK label at twice the
  // width it really does, and the repaint then walks up too few rows
  it('should measure columns rather than characters', () => {
    expect(frameHeight('日'.repeat(10), 20)).to.equal(1);
    expect(frameHeight('日'.repeat(11), 20)).to.equal(2);
  });

  it('should not count a combining mark as a column', () => {
    expect(frameHeight('á'.repeat(20), 20)).to.equal(1);
  });

  it('should survive a width of zero', () => {
    expect(frameHeight('hi', 0)).to.equal(2);
  });
});

describe('createLiveRegion()', () => {
  describe('drawing', () => {
    it('should write the first frame with nothing to erase', () => {
      const { region, stdout } = setup();

      region.render('one');

      expect(stdout.output).to.equal(HIDE_CURSOR + 'one');
    });

    it('should erase the previous frame before the next', () => {
      const { region, stdout } = setup();

      region.render('one');
      stdout.written.length = 0;
      region.render('two');

      expect(stdout.output).to.equal(repaint(1) + 'two');
    });

    // the cursor walks up by the rows the frame occupies, not by its newlines
    it('should walk up the rows a wrapped frame occupied', () => {
      const { region, stdout } = setup({ columns: 10 });

      region.render('x'.repeat(25)); // three rows at ten columns
      stdout.written.length = 0;
      region.render('short');

      expect(stdout.output).to.equal(repaint(3) + 'short');
    });

    it('should count the lines of a multi-line frame', () => {
      const { region, stdout } = setup();

      region.render('a\nb\nc');
      stdout.written.length = 0;
      region.render('d');

      expect(stdout.output).to.equal(repaint(3) + 'd');
    });

    it('should not repaint a frame that did not change', () => {
      const { region, stdout } = setup();

      region.render('same');
      stdout.written.length = 0;
      region.render('same');

      expect(stdout.output).to.equal('');
    });

    it('should hide the cursor while drawing and show it after', () => {
      const { region, stdout } = setup();

      region.render('one');
      expect(stdout.output).to.contain(HIDE_CURSOR);

      region.stop();
      expect(stdout.output).to.contain(SHOW_CURSOR);
    });

    // a full-screen app that hid the cursor and then ran a spinner is still
    // hiding it when the spinner stops: showing it there puts a cursor back on
    // somebody else's screen, over a frame that never asked for one
    it('should not show a cursor it did not hide', () => {
      const { region, stdout, terminal } = setup();

      terminal.hideCursor();
      stdout.written.length = 0;

      region.render('one');
      expect(stdout.output).to.not.contain(HIDE_CURSOR);

      region.stop();
      expect(stdout.output).to.not.contain(SHOW_CURSOR);

      // and the one that did hide it still owes it
      terminal.showCursor();
      expect(stdout.output).to.contain(SHOW_CURSOR);
    });

    // the region that evicts another is not the region that hid the cursor, and
    // the one being evicted hands it back on the way out
    it('should hand the cursor to the region that evicts it', () => {
      const { stdout, terminal } = setup();
      const first = createLiveRegion({ terminal });
      const second = createLiveRegion({ terminal });

      first.render('one');
      stdout.written.length = 0;

      second.render('two');
      // the evicted region clears what it drew and hands the cursor back, and
      // the new one hides it again, so the second region owns it from here
      expect(stdout.output).to.contain(repaint(1) + SHOW_CURSOR);
      expect(stdout.output.endsWith(HIDE_CURSOR + 'two')).to.equal(true);

      stdout.written.length = 0;
      second.stop();
      expect(stdout.output).to.contain(SHOW_CURSOR);
    });
  });

  describe('clearing and finishing', () => {
    it('should erase the region on clear', () => {
      const { region, stdout } = setup();

      region.render('one');
      stdout.written.length = 0;
      region.clear();

      expect(stdout.output).to.equal(repaint(1));
    });

    it('should leave nothing behind on stop', () => {
      const { region, stdout } = setup();

      region.render('one');
      stdout.written.length = 0;
      region.stop();

      expect(stdout.output).to.equal(repaint(1) + SHOW_CURSOR);
      expect(region.active).to.equal(false);
    });

    // the frame stays, so the cursor has to come off the end of it or the next
    // thing written lands on its last row
    it('should leave the last frame and move below it on done', () => {
      const { region, stdout } = setup();

      region.render('working');
      stdout.written.length = 0;
      region.done('done!');

      expect(stdout.output).to.equal(repaint(1) + 'done!' + '\r\n' + SHOW_CURSOR);
      expect(region.active).to.equal(false);
    });

    it('should keep what is on screen when done is given nothing', () => {
      const { region, stdout } = setup();

      region.render('working');
      stdout.written.length = 0;
      region.done();

      expect(stdout.output).to.equal('\r\n' + SHOW_CURSOR);
    });

    it('should be safe to stop twice', () => {
      const { region, stdout } = setup();

      region.render('one');
      region.stop();
      stdout.written.length = 0;
      region.stop();

      expect(stdout.output).to.equal('');
    });
  });

  describe('output that stays', () => {
    // a console.log() while a spinner runs lands inside the spinner's own line
    it('should write above the region and redraw underneath', () => {
      const { region, stdout } = setup();

      region.render('spinner');
      stdout.written.length = 0;
      region.write('a log line');

      expect(stdout.output).to.equal(repaint(1) + 'a log line\r\n' + 'spinner');
    });

    it('should add the newline the caller left off', () => {
      const { region, stdout } = setup();

      region.write('no newline');

      expect(stdout.output).to.equal('no newline\r\n');
    });

    it('should not add a second newline', () => {
      const { region, stdout } = setup();

      region.write('has one\n');

      expect(stdout.output).to.equal('has one\r\n');
    });

    it('should write straight through when nothing is drawn', () => {
      const { region, stdout } = setup();

      region.write('plain');

      expect(stdout.output).to.equal('plain\r\n');
    });
  });

  // a bare line feed leaves the cursor in its column on a terminal that does not
  // translate it, so each line started under the end of the last (SIG-1474)
  describe('line endings', () => {
    it('should end every line with a carriage return on a screen', () => {
      const { region, stdout } = setup();

      region.render('one\ntwo');
      region.write('log\nmore');
      region.done('end\nlast');

      expect(stdout.output).to.equal(
        HIDE_CURSOR +
          'one\r\ntwo' +
          repaint(2) +
          'log\r\nmore\r\n' +
          'one\r\ntwo' +
          repaint(2) +
          'end\r\nlast\r\n' +
          SHOW_CURSOR
      );
    });

    it('should not double a carriage return the text already has', () => {
      const { region, stdout } = setup();

      region.render('one\r\ntwo');
      region.write('log\r\n');
      region.done();

      expect(stdout.output).not.to.contain('\r\r\n');
      expect(stdout.output).to.contain('log\r\n');
    });

    it('should leave a pipe its bare line feeds', () => {
      const { region, stderr, stdout } = setup({ isTTY: false });

      region.render('one\ntwo');
      region.write('log');
      region.write('status', 'stderr');
      region.done('end\nlast');

      expect(stdout.output).to.equal('one\ntwo\nlog\nend\nlast\n');
      expect(stderr.output).to.equal('status\n');
    });

    it('should ask stderr, not stdout, what a stderr line ends with', () => {
      const piped = setup({ stderrTTY: false });
      piped.region.render('spin');
      piped.region.write('a\nb', 'stderr');

      expect(piped.stderr.output).to.equal('a\nb\n');

      const screen = setup({ isTTY: false, stderrTTY: true });
      screen.region.render('spin');
      screen.region.write('a\nb', 'stderr');

      expect(screen.stderr.output).to.equal('a\r\nb\r\n');
    });
  });

  describe('resize', () => {
    // the rows the last frame occupies is not the number it occupied when it
    // was drawn, and there is no way to recover the real one
    it('should clean from where it is rather than walk up a stale count', () => {
      const { region, stdout, terminal } = setup({ columns: 10 });

      region.render('x'.repeat(25));
      stdout.written.length = 0;

      stdout.columns = 40;
      stdout.emit('resize');
      region.render('after');

      expect(terminal.width).to.equal(40);
      expect(stdout.output).to.equal(CURSOR_HOME + ERASE_DOWN + 'after');
    });

    it('should repaint even when the frame is unchanged', () => {
      const { region, stdout } = setup();

      region.render('same');
      stdout.written.length = 0;

      stdout.emit('resize');
      region.render('same');

      expect(stdout.output).to.equal(CURSOR_HOME + ERASE_DOWN + 'same');
    });

    it('should go back to normal repaints afterwards', () => {
      const { region, stdout } = setup();

      region.render('one');
      stdout.emit('resize');
      region.render('two');
      stdout.written.length = 0;
      region.render('three');

      expect(stdout.output).to.equal(repaint(1) + 'three');
    });
  });

  describe('when there is no terminal', () => {
    it('should not move the cursor at all', () => {
      const { region, stdout } = setup({ isTTY: false });

      region.render('one');
      region.render('two');

      expect(stdout.output).to.equal('one\ntwo\n');
      expect(region.isLive).to.equal(false);
    });

    it('should not hide the cursor', () => {
      const { region, stdout } = setup({ isTTY: false });

      region.render('one');

      expect(stdout.output).to.not.contain(HIDE_CURSOR);
    });

    // an animating frame would be a line per tick, which is what `plain` is for
    it('should write one line per change, not one per frame', () => {
      const { region, stdout } = setup({ isTTY: false });

      for (const spin of ['|', '/', '-', '\\']) {
        region.render(`${spin} Building`, 'Building');
      }
      region.render('- Linking', 'Linking');

      expect(stdout.output).to.equal('Building\nLinking\n');
    });

    it('should still write permanent output', () => {
      const { region, stdout } = setup({ isTTY: false });

      region.render('frame', 'plain');
      region.write('a log line');

      expect(stdout.output).to.equal('plain\na log line\n');
    });

    it('should leave the final line on done', () => {
      const { region, stdout } = setup({ isTTY: false });

      region.render('working', 'Building');
      region.done('Built');

      expect(stdout.output).to.equal('Building\nBuilt\n');
    });
  });

  describe('sharing the terminal', () => {
    // a spinner still ticking underneath a prompt draws over it on its next
    // frame, so the second region takes the screen and the first stands down
    it('should clear and stand down when something else claims the region', () => {
      const { region, stdout, terminal } = setup();

      region.render('spinner');
      stdout.written.length = 0;

      const other = createLiveRegion({ terminal });
      other.render('prompt');

      expect(region.active).to.equal(false);
      expect(stdout.output).to.equal(repaint(1) + SHOW_CURSOR + HIDE_CURSOR + 'prompt');
    });

    it('should not draw again once it has been evicted', () => {
      const { region, stdout, terminal } = setup();

      region.render('spinner');
      createLiveRegion({ terminal }).render('prompt');
      stdout.written.length = 0;

      region.render('spinner again');

      expect(stdout.output).to.equal('');
    });
  });
});
