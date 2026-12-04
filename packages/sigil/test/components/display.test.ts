import { mountLive } from '../../src/components/mount.js';
import { createProgress, renderBar } from '../../src/components/progress.js';
import { createSpinner, DOTS, LINE } from '../../src/components/spinner.js';
import { table, tableView, tableWidths } from '../../src/components/table.js';
import { box, renderToString, text } from '../../src/element/index.js';
import { themedCascade } from '../../src/theme/index.js';
import { stringWidth } from '../../src/width/index.js';
import { runsOf, sourcesOf } from '../runs-of.js';
import { screenSetup, setup } from './helpers.js';
import { describe, expect, it, vi } from 'vitest';

/**
 * The spinner, the progress bar, and the table.
 *
 * All three are element trees now, so what a test reads is the screen rather
 * than the bytes: a frame is a diff against the one before it, and the last
 * write is a handful of changed cells rather than a picture of anything. The
 * table is the exception and still reads as a string, because a string is what
 * it produces.
 *
 * The rules about not having a terminal are asserted through the recording
 * stream, because there the claim is precisely about what was *written* -- one
 * line per change rather than one per frame.
 */

/**
 * Advances the spinner's own clock and then lets the frame it asked for run.
 *
 * A tick sets a signal, which asks the renderer for a frame rather than painting
 * one: the animation says *when the state changes* and the frame loop says when
 * that reaches the screen, which is the whole point of having a frame loop. The
 * two are separate timers, and vitest does not run a timer scheduled during an
 * advance within that same advance -- so a test that only advanced the interval
 * would be reading the frame before last.
 *
 * @param ms - How far to advance the spinner's interval.
 */
function animate(ms: number): void {
  vi.advanceTimersByTime(ms);
  vi.advanceTimersToNextTimer();
}

describe('createSpinner()', () => {
  it('should draw nothing until it is started', () => {
    const ui = screenSetup();
    createSpinner({ ansi: ui.ansi, ascii: false, terminal: ui.terminal, text: 'Building' });

    expect(ui.log).to.deep.equal([]);
  });

  it('should draw a frame and the text when started', () => {
    const ui = screenSetup();
    createSpinner({ ansi: ui.ansi, ascii: false, terminal: ui.terminal, text: 'Building' }).start();

    expect(ui.frame).to.equal(`${DOTS.frames[0]} Building`);
  });

  it('should advance a frame per interval', () => {
    vi.useFakeTimers();
    try {
      const ui = screenSetup();
      // paced at zero, so the frame the tick asks for is the frame that runs:
      // the renderer coalesces to thirty a second, and a test that advanced
      // only the spinner's own interval would be reading the frame before last
      createSpinner({
        ansi: ui.ansi,
        ascii: false,
        frameMs: 0,
        interval: 10,
        terminal: ui.terminal,
        text: 'Building',
      }).start();

      animate(10);
      expect(ui.frame).to.equal(`${DOTS.frames[1]} Building`);

      animate(10);
      expect(ui.frame).to.equal(`${DOTS.frames[2]} Building`);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should wrap around the frames', () => {
    vi.useFakeTimers();
    try {
      const ui = screenSetup();
      createSpinner({
        ansi: ui.ansi,
        ascii: false,
        frameMs: 0,
        frames: LINE,
        interval: 10,
        terminal: ui.terminal,
        text: 'x',
      }).start();

      animate(10 * LINE.frames.length);

      expect(ui.frame).to.equal(`${LINE.frames[0]} x`);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should redraw when the text changes', () => {
    const ui = screenSetup();
    const spinner = createSpinner({
      ansi: ui.ansi,
      ascii: false,
      terminal: ui.terminal,
      text: 'One',
    }).start();

    spinner.text = 'Two';

    expect(ui.frame).to.equal(`${DOTS.frames[0]} Two`);
    expect(spinner.text).to.equal('Two');
  });

  it.each([
    ['succeed', '✔'],
    ['fail', '✖'],
    ['warn', '⚠'],
    ['info', 'ℹ'],
  ])('should leave a marked line behind on %s', (method, symbol) => {
    const ui = screenSetup();
    const spinner = createSpinner({
      ansi: ui.ansi,
      ascii: false,
      terminal: ui.terminal,
      text: 'Working',
    }).start();

    (spinner[method as 'succeed'] as (text?: string) => void)('Finished');

    expect(ui.log).to.contain(`${symbol} Finished`);
    expect(spinner.spinning).to.equal(false);
  });

  it('should keep the current text when settled with nothing', () => {
    const ui = screenSetup();
    createSpinner({ ansi: ui.ansi, ascii: false, terminal: ui.terminal, text: 'Working' })
      .start()
      .succeed();

    expect(ui.log).to.contain('✔ Working');
  });

  it('should erase on stop, leaving nothing', () => {
    const ui = screenSetup();
    const spinner = createSpinner({
      ansi: ui.ansi,
      ascii: false,
      terminal: ui.terminal,
      text: 'Working',
    }).start();

    spinner.stop();

    expect(ui.log).to.deep.equal([]);
  });

  it('should write a line that stays, above the spinner', () => {
    const ui = screenSetup();
    const spinner = createSpinner({
      ansi: ui.ansi,
      ascii: false,
      terminal: ui.terminal,
      text: 'Building',
    }).start();

    spinner.write('compiled foo.js');

    expect(ui.log).to.deep.equal(['compiled foo.js', `${DOTS.frames[0]} Building`]);
  });

  // a disposed renderer paints nothing ever again, so keeping it made `start()`
  // after a settle a call that set `spinning` and changed the screen not at all
  it('should start again after it has settled', () => {
    const ui = screenSetup();
    const spinner = createSpinner({
      ansi: ui.ansi,
      ascii: false,
      terminal: ui.terminal,
      text: 'One',
    }).start();

    spinner.succeed('First done');
    spinner.start('Two');

    expect(spinner.spinning).to.equal(true);
    expect(ui.log).to.deep.equal(['\u2714 First done', `${DOTS.frames[0]} Two`]);
  });

  it('should start again after it was stopped', () => {
    const ui = screenSetup();
    const spinner = createSpinner({
      ansi: ui.ansi,
      ascii: false,
      terminal: ui.terminal,
      text: 'One',
    }).start();

    spinner.stop();
    spinner.start('Two');

    expect(ui.log).to.deep.equal([`${DOTS.frames[0]} Two`]);
  });

  describe('when there is no terminal', () => {
    // a timer waking the process eighty times a second to render nothing
    it('should not start a timer', () => {
      vi.useFakeTimers();
      try {
        const { ansi, terminal } = setup({ isTTY: false });
        createSpinner({ ansi, terminal, text: 'Building' }).start();

        expect(vi.getTimerCount()).to.equal(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('should write one line per text change, not per frame', () => {
      const { ansi, stdout, terminal } = setup({ isTTY: false });
      const spinner = createSpinner({ ansi, terminal, text: 'Building' }).start();

      spinner.text = 'Building';
      spinner.text = 'Linking';
      spinner.succeed('Done');

      expect(stdout.text).to.equal('Building\nLinking\n✔ Done\n');
    });
  });
});

describe('a spinner started from an effect', () => {
  // SIG-321. The view reads the label to build its text node, and the renderer
  // ran that build tracked -- so starting a spinner from an effect subscribed the
  // effect to the spinner's own label, and every later `text = ...` ran it again
  it('should not re-run the effect when the text is changed from outside', () => {
    const ui = screenSetup();
    const spinner = createSpinner({
      ansi: ui.ansi,
      ascii: false,
      terminal: ui.terminal,
      text: 'a',
    });

    expect(
      runsOf(
        () => spinner.start(),
        () => {
          spinner.text = 'b';
        }
      )
    ).toBe(2);
    expect(ui.frame).to.equal(`${DOTS.frames[0]} b`);
    spinner.stop();
  });

  it.each(['succeed', 'fail', 'warn', 'info'] as const)(
    'should not re-run the effect that called %s() when the spinner is started again',
    (method) => {
      // settling mounts a spinner nobody started, and that mount is a build too
      const ui = screenSetup();
      const spinner = createSpinner({ ansi: ui.ansi, terminal: ui.terminal, text: 'a' });

      expect(
        runsOf(
          () => spinner[method]('done'),
          () => spinner.start('again')
        )
      ).toBe(2);
      spinner.stop();
    }
  );

  it('should leave the effect that changed the text subscribed to nothing', () => {
    // a frame flushes the renderer's own effects, and that drain read each of
    // them tracked: the label's effect became a source of the caller's. It
    // returns nothing, so the caller never re-ran and the run count cannot see
    // it -- the graph can
    const ui = screenSetup();
    const spinner = createSpinner({ ansi: ui.ansi, terminal: ui.terminal, text: 'a' }).start();

    expect(
      sourcesOf(() => {
        spinner.text = 'b';
      })
    ).toBe(0);
    expect(ui.frame).to.match(/ b$/);
    spinner.stop();
  });
});

describe('a bar relabelled from an effect', () => {
  it('should leave the effect subscribed to nothing', () => {
    // SIG-321: the frame the setter paints drained the label's effect tracked
    const ui = screenSetup();
    const bar = createProgress({ ansi: ui.ansi, terminal: ui.terminal, total: 10 });

    expect(
      sourcesOf(() => {
        bar.text = 'Copying';
      })
    ).toBe(0);
    bar.stop();
  });
});

describe('renderBar()', () => {
  it('should fill in proportion', () => {
    expect(renderBar(0, 10, '#', '-')).to.equal('----------');
    expect(renderBar(0.5, 10, '#', '-')).to.equal('#####-----');
    expect(renderBar(1, 10, '#', '-')).to.equal('##########');
  });

  it('should clamp what is out of range', () => {
    expect(renderBar(-1, 4, '#', '-')).to.equal('----');
    expect(renderBar(2, 4, '#', '-')).to.equal('####');
    expect(renderBar(Number.NaN, 4, '#', '-')).to.equal('----');
  });

  // a bar measured in characters is twice the width it was asked for, and wraps
  it('should keep to its width when the characters are wide', () => {
    const bar = renderBar(0.5, 10, '█', '░');
    expect(stringWidth(bar)).to.equal(10);

    const wide = renderBar(0.5, 10, '🟩', '⬜');
    expect(stringWidth(wide)).to.be.lessThanOrEqual(10);
  });

  it('should always draw at least one cell', () => {
    expect(renderBar(1, 0, '#', '-')).to.equal('#');
  });

  it('should not draw a bar full before the work is done', () => {
    expect(renderBar(0.999, 10, '#', '-')).to.equal('#########-');
    expect(renderBar(0.97, 13, '#', '-')).to.equal('############-');
    expect(renderBar(1 - Number.EPSILON, 1, '#', '-')).to.equal('-');
  });

  it('should fill a cell only once the work has reached it', () => {
    expect(renderBar(0.05, 10, '#', '-')).to.equal('----------');
    expect(renderBar(0.19, 10, '#', '-')).to.equal('#---------');
    expect(renderBar(0.2, 10, '#', '-')).to.equal('##--------');
  });

  it('should fill every cell when the value reaches an awkward total', () => {
    for (const total of [3, 7, 11, 13, 23, 49, 97]) {
      for (const width of [1, 4, 10, 13, 23, 40]) {
        expect(renderBar(total / total, width, '#', '-')).to.equal('#'.repeat(width));
      }
    }
  });
});

describe('createProgress()', () => {
  it('should draw at zero when created', () => {
    const ui = screenSetup();
    createProgress({ ansi: ui.ansi, barWidth: 10, terminal: ui.terminal, text: 'Files' });

    expect(ui.frame).to.equal(
      'Files \u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591 0%'
    );
  });

  it('should move forward on tick', () => {
    const ui = screenSetup();
    const bar = createProgress({ ansi: ui.ansi, barWidth: 10, terminal: ui.terminal, total: 10 });

    bar.tick();
    expect(bar.current).to.equal(1);
    expect(ui.frame).to.contain('10%');

    bar.tick(4);
    expect(ui.frame).to.contain('50%');
  });

  it('should clamp to the total', () => {
    const ui = screenSetup();
    const bar = createProgress({ ansi: ui.ansi, terminal: ui.terminal, total: 5 });

    bar.tick(99);
    expect(bar.current).to.equal(5);

    bar.current = -3;
    expect(bar.current).to.equal(0);
  });

  it('should redraw when the total changes', () => {
    const ui = screenSetup();
    const bar = createProgress({ ansi: ui.ansi, barWidth: 10, terminal: ui.terminal, total: 10 });

    bar.current = 5;
    expect(ui.frame).to.contain('50%');

    bar.total = 20;
    expect(ui.frame).to.contain('25%');
  });

  it('should finish at the total on done', () => {
    const ui = screenSetup();
    const bar = createProgress({ ansi: ui.ansi, barWidth: 4, terminal: ui.terminal, total: 10 });

    bar.done('Copied');

    expect(bar.current).to.equal(10);
    expect(ui.log.join('\n')).to.contain('Copied');
    expect(ui.log.join('\n')).to.contain('100%');
  });

  it('should not draw the bar full while the percentage says 99%', () => {
    const ui = screenSetup();
    const bar = createProgress({ ansi: ui.ansi, barWidth: 13, terminal: ui.terminal, total: 3 });

    bar.current = 2.999;
    expect(ui.frame).to.equal(`${'\u2588'.repeat(12)}\u2591 99%`);

    bar.current = 3;
    expect(ui.frame).to.equal(`${'\u2588'.repeat(13)} 100%`);
  });

  it('should size the bar to the terminal when not told', () => {
    const ui = screenSetup({ columns: 60 });
    createProgress({ ansi: ui.ansi, terminal: ui.terminal });

    // a third of sixty, and the bar is the only wide run of block characters
    const bar = ui.frame.match(/[\u2591\u2588]+/)?.[0] ?? '';
    expect(stringWidth(bar)).to.equal(20);
  });

  it('should keep the bar within its bounds on a very wide terminal', () => {
    const ui = screenSetup({ columns: 400 });
    createProgress({ ansi: ui.ansi, terminal: ui.terminal });

    const bar = ui.frame.match(/[\u2591\u2588]+/)?.[0] ?? '';
    expect(stringWidth(bar)).to.equal(40);
  });

  describe('when there is no terminal', () => {
    // a bar whose last word is 90% is one the reader cannot tell from a build
    // that stopped there
    it('should say it finished whatever step divides into', () => {
      const { ansi, stdout, terminal } = setup({ isTTY: false });
      const bar = createProgress({ ansi, step: 30, terminal, text: 'Files', total: 100 });

      for (let i = 0; i < 100; i++) {
        bar.tick();
      }

      expect(stdout.text).to.equal('Files 0%\nFiles 30%\nFiles 60%\nFiles 90%\nFiles 100%\n');
    });

    // a bar redrawn a thousand times is a thousand lines of nothing
    it('should write a line every step percent', () => {
      const { ansi, stdout, terminal } = setup({ isTTY: false });
      const bar = createProgress({ ansi, step: 25, terminal, text: 'Files', total: 100 });

      for (let i = 0; i < 100; i++) {
        bar.tick();
      }

      expect(stdout.text).to.equal('Files 0%\nFiles 25%\nFiles 50%\nFiles 75%\nFiles 100%\n');
    });
  });
});

describe('table()', () => {
  // `padCell()` was ordinary string work and a cell with a tab in it came back
  // as a string; a cell grid refuses a control character, so it threw instead
  it('should take a control character in a cell', () => {
    const tab = String.fromCharCode(9);
    const bell = String.fromCharCode(7);

    expect(
      table([
        [`a${tab}b`, 'x'],
        ['c', 'y'],
      ])
    ).to.equal('a b  x\nc    y');
    expect(table([[`a${bell}b`]])).to.equal('ab');
  });

  // a row of a table is a line: a cell two lines tall would push every row after
  // it down and leave the column beside it looking at the wrong row
  it('should put a cell with a newline on one line', () => {
    expect(table([['a\nb', 'x']])).to.equal('a b  x');
  });

  // `tableCell()` dropped the ESC byte and kept `[31m`, so a coloured cell drew its
  // parameters as text and the column was sized for them (SIG-705)
  it('should draw a styled cell as its plain text and size the column for it', () => {
    const red = (word: string): string => `\u001B[31m${word}\u001B[39m`;

    expect(
      table([
        [red('x'), 'one'],
        ['bb', 'two'],
      ])
    ).to.equal('x   one\nbb  two');
    expect(table([[`\u001B]8;;https://example.com\u0007link\u001B]8;;\u0007`]])).to.equal('link');
  });

  it('should draw a value that is not a string as it always did', () => {
    const when = new Date(Date.UTC(2024, 0, 2, 3, 4, 5));

    expect(
      table([[1.5, true, null, undefined, 10n, when, 'a b', Symbol('s'), [1, 2], {}]])
    ).to.equal(`1.5  true      10  ${String(when)}  a b  Symbol(s)  1,2  [object Object]`);
  });

  it('should align columns to their widest cell', () => {
    const out = table([
      ['a', 'one'],
      ['bbb', 'two'],
    ]);

    expect(out).to.equal('a    one\nbbb  two');
  });

  it('should read column names off the first row', () => {
    const { ansi } = setup();
    const out = table([{ name: 'foo', size: 1 }], { ansi });

    expect(out.split('\n')[0]).to.equal('name  size');
  });

  it('should take declared columns', () => {
    const { ansi } = setup();
    const out = table([{ a: 1, b: 2 }], {
      ansi,
      columns: [{ header: 'B', key: 'b' }],
    });

    expect(out).to.equal('B\n2');
  });

  // the header went through `toDisplayLine()` alone, which dropped the ESC byte and
  // kept `[1m`: it drew the parameters and the column was sized for them (SIG-709)
  it('should draw a styled column header as its plain text and size the column for it', () => {
    const { ansi } = setup();
    const out = table([{ b: 2 }], {
      ansi,
      columns: [{ header: '\u001B[1mH\u001B[22m', key: 'b' }],
    });

    expect(out).to.equal('H\n2');
  });

  it('should keep the text of a header or a cell after a lone C1 character', () => {
    const { ansi } = setup();
    const out = table([{ b: `caf${String.fromCharCode(0x9f)} rest` }], {
      ansi,
      columns: [{ header: `na${String.fromCharCode(0x9f)}me`, key: 'b' }],
    });

    expect(out).to.equal('na\uFFFDme\ncaf\uFFFD rest');
  });

  it('should right align a column', () => {
    const { ansi } = setup();
    const out = table(
      [
        ['a', '1'],
        ['b', '1000'],
      ],
      { ansi, columns: [{}, { align: 'right' }] }
    );

    expect(out).to.equal('a     1\nb  1000');
  });

  it('should truncate to a maxWidth', () => {
    const { ansi } = setup();
    const out = table([['a very long cell indeed']], {
      ansi,
      columns: [{ maxWidth: 10 }],
    });

    expect(out).to.equal('a very lo…');
  });

  it('should line up columns of wide characters', () => {
    const { ansi } = setup();
    const out = table(
      [
        ['日本', 'x'],
        ['a', 'y'],
      ],
      { ansi }
    );

    // both second columns start at the same display column, which is what
    // lining up means -- and is not what counting characters would give
    const [first, second] = out.split('\n');
    expect(stringWidth(first.slice(0, first.indexOf('x')))).to.equal(
      stringWidth(second.slice(0, second.indexOf('y')))
    );
  });

  it('should indent and space as told', () => {
    const { ansi } = setup();
    const out = table([['a', 'b']], { ansi, gap: 4, indent: 2 });

    expect(out).to.equal('  a    b');
  });

  // trailing spaces are invisible and make a copied line longer than it shows
  it('should not pad the last column', () => {
    const { ansi } = setup();
    const out = table(
      [
        ['a', 'long'],
        ['b', 'x'],
      ],
      { ansi }
    );

    expect(out.split('\n')[1]).to.equal('b  x');
  });

  it('should fill in a missing cell', () => {
    const { ansi } = setup();
    const out = table([{ a: 1, b: 2 }, { a: 3 }], { ansi });

    expect(out.split('\n')[2]).to.equal('3');
  });

  it('should return nothing for no rows', () => {
    expect(table([])).to.equal('');
  });
});

describe('tableView()', () => {
  // it read the columns off the first row with `Object.keys(rows[0])`, so no rows
  // and no `columns` threw `TypeError: Cannot convert undefined or null to object`
  // where `table([])` had always answered `''`
  it('should build an empty table for no rows rather than throwing', () => {
    const { element, width } = tableView([]);

    expect(element.classes).to.include('sigil-table');
    expect(element.children).to.have.length(0);
    expect(width).to.equal(1);
    expect(renderToString(element, { width })).to.equal(table([]));
  });

  it('should still draw the headings of the columns it was given for no rows', () => {
    const { element, width } = tableView([], { columns: ['a', 'b'] });

    expect(renderToString(element, { width })).to.equal('a  b');
  });

  // a column's width was `Math.max(heading, ...cells)`, which puts every row on
  // the stack as an argument and threw `RangeError: Maximum call stack size
  // exceeded` past about 124,000 rows on a main thread. A million, because a
  // vitest worker has four times that stack; the whole of `tableView()` is run on a
  // real main thread with a small stack in `data-sized.test.ts`
  it('should measure a column over more rows than a call has room for arguments', () => {
    const cells = Array.from({ length: 1_000_000 }, (_, i) => [
      { text: '', width: i === 123_456 ? 9 : 1 },
    ]);

    expect(tableWidths(['heading'], cells, [{}], true)).to.deep.equal([9]);
    expect(tableWidths(['heading'], cells, [{}], false)).to.deep.equal([9]);
    expect(tableWidths(['a much longer heading'], cells, [{}], true)).to.deep.equal([21]);
  });
});

describe('tableView() and the level it was built at', () => {
  // SIG-629. A painted qrcodeView() chose its content by the level it was built at,
  // and drew a negative when the renderer's was different. A table has no content
  // that depends on the level -- its view reads none, and only the facade passes one
  // on to the string render -- so the level is the cascade's alone and a view built
  // at one level draws exactly what the facade does at the one it is shown at
  it('should draw at the level it is shown at, whatever level it was built at', () => {
    const rows = [{ name: 'a', size: 1 }];
    const sheets = ['.sigil-table { color: red }'];
    for (const [built, shown] of [
      [0, 3],
      [3, 0],
    ] as const) {
      const { element, width } = tableView(rows, { colorLevel: built });
      const out = renderToString(element, {
        cascade: themedCascade({ sheets }),
        colorLevel: shown,
        width,
      });
      expect(out, `built ${built}, shown ${shown}`).to.equal(
        table(rows, { colorLevel: shown, theme: sheets[0] })
      );
    }
    // not vacuous: the level really does change what is drawn
    expect(table(rows, { colorLevel: 3, theme: sheets[0] })).to.not.equal(
      table(rows, { colorLevel: 0, theme: sheets[0] })
    );
  });
});

describe('a built-in and the background it is drawn against', () => {
  // `themedCascade()` sets the scheme and `render()` rebuilds the whole media
  // context on its first frame, so a scheme handed to `mountLive()` has to be passed
  // on as well as into the cascade -- otherwise the renderer silently drops it.
  // Found by reading the two together rather than by a failing test
  it('should keep a scheme a caller handed to mountLive', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const h = setup();
      const label = text('x', { class: 'sigil-prompt-hint sigil-muted' });
      const mounted = mountLive(() => box({}, label), {
        colorLevel: 2,
        colorScheme: scheme,
        terminal: h.terminal,
      });
      mounted.frame();
      expect(label.style.dim, scheme).toBe(scheme === 'dark');
      mounted.stop();
    }
  });
});
