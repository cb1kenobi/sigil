import { createSinkCanvas } from '../../src/canvas/index.js';
import { keyHelpEntries } from '../../src/components/key-help.js';
import { Pane, paneControl } from '../../src/components/pane.js';
import { box, type Element, text } from '../../src/element/index.js';
import { type Catalog, loadCatalog } from '../../src/i18n/index.js';
import { type InputRouter, QUERY_TIMEOUT } from '../../src/input/index.js';
import { type App, AppContext, runApp, useApp } from '../../src/renderer/app.js';
import {
  createEffect,
  onCleanup,
  onMount,
  provideContext,
  useContext,
} from '../../src/renderer/index.js';
import { State } from '../../src/signals/index.js';
import { Cascade, parseStylesheet } from '../../src/style/index.js';
import { createTestTerminal, ctrl, KEYS, tick } from '../../src/testing/index.js';
import { parseTheme } from '../../src/theme/index.js';
import { CLIError } from '../../src/util/cli-error.js';
import { until } from '../until.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `runApp()`: the seven steps every interactive program used to write by hand,
 * driven through the testing terminal -- which is the seam an example's smoke
 * test uses, so these double as the proof that one can be written.
 *
 * `detect: false` throughout, except where the probe is what is being asked
 * about: a query nobody answers waits out its deadline, and a test that is not
 * about the probe has no reason to write one.
 */

const apps: App[] = [];

// a test terminal claims to be a TTY, and the report of a failed frame is colored by the
// stream it goes to (SIG-822) -- so what the machine running the suite exports
// (`GITHUB_ACTIONS`, `TERM`) would decide whether a stack arrives as text or as
// styled lines. The tests that are about color say what they mean themselves
beforeEach(() => {
  vi.stubEnv('NO_COLOR', '1');
  // `FORCE_COLOR` outranks `NO_COLOR`, so one exported outside would color the report anyway
  vi.stubEnv('FORCE_COLOR', undefined);
});

/** Runs an app over a test terminal, remembering it so a failed test still ends it. */
function start(component: () => Element, opts: Parameters<typeof runApp>[1] = {}) {
  const term = createTestTerminal({ columns: 30, rows: 6 });
  const app = runApp(component, { detect: false, terminal: term.terminal, ...opts });
  apps.push(app);
  return { app, term };
}

afterEach(async () => {
  for (const app of apps.splice(0)) {
    app.exit();
    await app.exited;
  }
  process.exitCode = undefined;
  vi.unstubAllEnvs();
});

describe('runApp()', () => {
  it('should draw on the alternate screen and give the screen back when Ctrl-C ends it, with 130', async () => {
    const { app, term } = start(() => text('hello app'));
    app.view.frame();

    expect(term.screen.alternate).toBe(true);
    expect(term.viewport[0]).toBe('hello app');
    expect(term.stdin.rawMode).toBe(true);
    expect(app.interactive).toBe(true);

    await term.press(ctrl('c'));
    // what a shell reports for a program Ctrl-C interrupted
    expect(await app.exited).toBe(130);

    expect(app.running).toBe(false);
    expect(term.screen.alternate).toBe(false);
    expect(term.stdin.rawMode).toBe(false);
    expect(app.view.mounted).toBe(false);
    // and stdin is let go of, which is what lets the process end: raw mode alone
    // comes back through `restore()`, but a `data` listener holds the loop open
    expect(term.stdin.listenerCount('data')).toBe(0);
  });

  it('should quit on a Ctrl-C after a paste whose handler fed an unfinished one', async () => {
    // a paste handler that fed an unfinished paste took the bytes after the end
    // marker as that paste's content, so the Ctrl-C there never reached `quit`
    const { app, term } = start(() => text('x'));
    app.input?.onPaste((event) => {
      event.stop();
      if (event.text === 'hello') {
        app.input?.feed('\u001b[200~IN');
      }
    });

    await term.press('\u001b[200~hello\u001b[201~\u0003');
    expect(await app.exited).toBe(130);
  });

  it('should leave Ctrl-D to the app, which is end of input and not an interrupt', async () => {
    // an element that reads Ctrl-D, as a `Repl` does on an empty line: it has to get it
    const seen: string[] = [];
    const line = text('line', { focusable: true });
    line.onKey = (event) => {
      if (event.key.ctrl && event.key.name === 'd') {
        seen.push('eof');
        event.stop();
      }
    };
    const { app, term } = start(() => box({}, line));
    app.input?.focus.focus(line);
    await term.press(ctrl('d'));
    expect(seen).toEqual(['eof']);
    expect(app.running).toBe(true);
    await term.press(ctrl('c'));
    expect(await app.exited).toBe(130);
  });

  it('should not end on Ctrl-D when nothing used it either', async () => {
    const { app, term } = start(() => text('x'));
    await term.press(ctrl('d'));
    await tick();
    expect(app.running).toBe(true);
  });

  it('should give the focus up in the frame that hides it, before any key', () => {
    // a pane collapsed around the focused row: the key help, `:focus` and
    // `onFocusChange` read the focus, and they must not have to wait for a key to
    // find it moved
    const list = text('list', { focusable: true });
    const editor = text('editor', { focusable: true });
    const side = Pane({ ascii: false, collapsible: true, size: 8 }, list);
    // no quitKey, whose `quit` is a binding of its own and is not what moves here
    const { app } = start(() => box({ 'flex-direction': 'row' }, side, editor), {
      quitKey: false,
    });
    app.view.frame();
    app.input?.describe('down', { description: 'next file', scope: list });
    app.input?.focus.focus(list);
    expect(app.input?.bindings().map((binding) => binding.description)).toEqual(['next file']);

    paneControl(side)?.collapse();
    app.view.frame();

    expect(app.input?.focus.current.get()).toBe(editor);
    expect(app.input?.bindings().map((binding) => binding.description)).toEqual([]);
  });

  it('should hand the component the router while its body is still running', () => {
    let seen: App | undefined;
    let ring: Element[] = [];
    const row = text('row', { focusable: true });
    const { app } = start(() => {
      seen = useApp();
      // the router exists at build time, which is the whole reason the host is
      // built before the component: a control can ask for the ring in its body
      ring = [...(seen.input?.focus.ring() ?? [])];
      return box({}, row);
    });

    expect(seen).toBe(app);
    expect(seen?.input).toBeDefined();
    expect(seen?.input).toBe(app.input);
    // empty while building -- the row is not in the tree yet -- and there after
    expect(ring).toEqual([]);
    expect(app.input?.focus.ring()).toEqual([row]);
  });

  it('should settle exited with the code exit() was given, once', async () => {
    const { app } = start(() => text('x'));
    app.exit(3);
    app.exit(4);
    expect(await app.exited).toBe(3);
  });

  it('should refuse an exit() whose code is not an integer, and still take the next one', async () => {
    const { app } = start(() => text('x'));
    for (const bad of [1.5, Number.NaN, Number.POSITIVE_INFINITY, '2' as unknown as number]) {
      expect(() => app.exit(bad)).toThrow(TypeError);
    }
    // a refused call latched nothing, so it does not use up the first one
    app.exit(3);
    expect(await app.exited).toBe(3);
  });

  it('should leave no unhandled rejection when exit() is given a fraction and exited feeds end()', async () => {
    const { commandLine } = await import('../../src/components/command-repl.js');
    const line = await commandLine({ schema: { completion: false, name: 'ops', schema: false } });
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown): number => rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    try {
      const { app } = start(() => text('x'));
      // the README's pattern
      void app.exited.then((code) => line.end(code));
      expect(() => app.exit(1.5)).toThrow('Expected an exit code that is an integer');
      app.exit(2);
      expect(await app.exited).toBe(2);
      await new Promise((resolve) => setImmediate(resolve));
      expect(rejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onRejection);
    }
  });

  it('should settle exited with 0 for an exit() given no code', async () => {
    const { app } = start(() => text('x'));
    app.exit();
    expect(await app.exited).toBe(0);
  });

  describe('ready() and whenReady (SIG-847)', () => {
    /** What `whenReady` is, without waiting for ever on one that is not coming. */
    const settled = (app: App): Promise<boolean | 'pending'> =>
      Promise.race([app.whenReady, tick(20).then(() => 'pending' as const)]);

    it('should settle whenReady with true once ready() is called, and not before', async () => {
      const { app } = start(() => text('x'));
      expect(await settled(app)).toBe('pending');
      app.ready();
      expect(await settled(app)).toBe(true);
    });

    it('should settle whenReady when the component calls ready() through useApp()', async () => {
      const { app } = start(() => {
        useApp().ready();
        return text('x');
      });
      expect(await settled(app)).toBe(true);
    });

    it('should do nothing the second time ready() is called, or after the app has gone', async () => {
      const { app } = start(() => text('x'));
      app.ready();
      app.ready();
      expect(await app.whenReady).toBe(true);
      app.exit();
      await app.exited;
      app.ready();
      expect(await app.whenReady).toBe(true);
    });

    it('should leave whenReady pending for an app that never calls ready() and never ends', async () => {
      const { app } = start(() => text('x'));
      expect(await settled(app)).toBe('pending');
      expect(app.running).toBe(true);
    });

    it('should settle whenReady with false when the app exits before calling ready()', async () => {
      const { app } = start(() => text('x'));
      app.exit(0);
      expect(await app.whenReady).toBe(false);
      // and a late call cannot turn the answer into a yes
      app.ready();
      expect(await app.whenReady).toBe(false);
    });

    it('should settle whenReady with false when the quit key ends the app first', async () => {
      const { app, term } = start(() => text('x'));
      await term.press(ctrl('c'));
      expect(await app.whenReady).toBe(false);
    });

    it('should settle whenReady with false when the component body throws', async () => {
      const term = createTestTerminal({ columns: 30, rows: 6 });
      let held: App | undefined;
      expect(() =>
        runApp(
          () => {
            held = useApp();
            throw new Error('body broke');
          },
          { detect: false, terminal: term.terminal }
        )
      ).toThrow('body broke');
      expect(await settled(held as App)).toBe(false);
    });

    it('should settle whenReady with false at once for an app that refused to start', async () => {
      const term = createTestTerminal({ columns: 30, rows: 6, isTTY: false });
      const app = runApp(() => text('x'), { terminal: term.terminal });
      expect(await settled(app)).toBe(false);
    });
  });

  it('should touch neither process.exitCode nor process.exit()', async () => {
    const quit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    try {
      const { app } = start(() => text('x'));
      app.exit(7);
      expect(await app.exited).toBe(7);
      expect(process.exitCode).toBeUndefined();
      expect(quit).not.toHaveBeenCalled();
    } finally {
      quit.mockRestore();
    }
  });

  it('should see the quit key before a focused element that claims every key', async () => {
    const row = text('greedy', { focusable: true });
    const claimed: string[] = [];
    row.onKey = (event) => {
      claimed.push(event.key.name);
      event.stop();
    };
    const { app, term } = start(() => box({}, row));
    app.input?.focus.focus(row);

    await term.press('a');
    await term.press(ctrl('c'));
    await app.exited;

    expect(claimed).toEqual(['a']);
    expect(app.running).toBe(false);
  });

  it('should leave Ctrl-C to the app when quit is false', async () => {
    const { app, term } = start(() => text('x'), { quit: false });
    await term.press(ctrl('c'));
    await tick();
    expect(app.running).toBe(true);
  });

  it('should take a quit key of the caller choosing', async () => {
    const { app, term } = start(() => text('x'), { quit: (key) => key.name === 'q' });
    await term.press(ctrl('c'));
    await tick();
    expect(app.running).toBe(true);
    await term.press('q');
    await app.exited;
    expect(app.running).toBe(false);
  });

  it('should end with 0 on q, which is the app choosing to go and not an interrupt', async () => {
    const { app, term } = start(() => text('x'));
    app.view.frame();
    expect(app.input?.focus.current.get()).toBeUndefined();

    // nothing focused: the one case the focus walk cannot serve
    await term.press('q');

    expect(await app.exited).toBe(0);
    expect(term.screen.alternate).toBe(false);
    expect(term.stdin.rawMode).toBe(false);
    expect(term.stdin.listenerCount('data')).toBe(0);
  });

  it('should leave q to a focused text field, and quit on it from anywhere else', async () => {
    const typed: string[] = [];
    const field = text('field', { focusable: true });
    field.onKey = (event) => {
      typed.push(event.key.name);
      event.stop();
    };
    const other = text('other', { focusable: true });
    const { app, term } = start(() => box({}, field, other));

    app.input?.focus.focus(field);
    await term.press('q');
    await tick();
    expect(typed).toEqual(['q']);
    expect(app.running).toBe(true);

    app.input?.focus.focus(other);
    await term.press('q');
    expect(await app.exited).toBe(0);
  });

  it('should quit on Ctrl-C with 130 whatever quitKey says', async () => {
    const { app, term } = start(() => text('x'), { quitKey: false });
    await term.press(ctrl('c'));
    expect(await app.exited).toBe(130);
  });

  it('should leave q alone when quitKey is false', async () => {
    const { app, term } = start(() => text('x'), { quitKey: false });
    await term.press('q');
    await tick();
    expect(app.running).toBe(true);
    expect(app.input?.bindings()).toEqual([]);
  });

  it('should quit on the key quitKey names, and not on q', async () => {
    const { app, term } = start(() => text('x'), { quitKey: 'ctrl+x' });
    await term.press('q');
    await tick();
    expect(app.running).toBe(true);

    await term.press('\u0018');
    expect(await app.exited).toBe(0);
  });

  it('should refuse a quitKey of two keys, with the terminal given back', () => {
    const term = createTestTerminal({ columns: 30, rows: 6 });

    expect(() =>
      runApp(() => text('x'), { detect: false, quitKey: 'g g', terminal: term.terminal })
    ).toThrow(/one key/);

    expect(term.stdin.rawMode).toBe(false);
    expect(term.stdin.listenerCount('data')).toBe(0);
    expect(term.screen.alternate).toBe(false);
  });

  it('should list q as quit, so a key-help footer shows it without the app writing the line', () => {
    const { app } = start(() => text('x'));

    expect(app.input?.bindings().map((b) => [b.keys, b.description])).toEqual([['q', 'quit']]);
  });

  it('should list q through the catalog, so a translated app does not get an English word', async () => {
    const catalog: Catalog = { quit: 'beenden' };
    await loadCatalog({ de: async () => catalog }, {}, 'de');
    try {
      const { app } = start(() => text('x'));
      expect(app.input?.bindings().map((b) => b.description)).toEqual(['beenden']);
    } finally {
      await loadCatalog(undefined, {});
    }
  });

  it("should merge with an app's own `q` described as quit, which is one line and not two", () => {
    const { app } = start(() => {
      useApp().input.bind('q', () => {}, { description: 'quit', priority: 9 });
      return text('x');
    });

    const infos = app.input?.bindings() ?? [];
    expect(infos.map((b) => [b.keys, b.description])).toEqual([
      ['q', 'quit'],
      ['q', 'quit'],
    ]);
    expect(keyHelpEntries(infos).map((e) => [e.label, e.description])).toEqual([['q', 'quit']]);
  });

  it.each([true, null, 3, {}, ['q']])(
    'should refuse a quitKey that is neither a string nor false: %j',
    (quitKey) => {
      const term = createTestTerminal({ columns: 30, rows: 6 });

      expect(() =>
        runApp(() => text('x'), {
          detect: false,
          quitKey: quitKey as never,
          terminal: term.terminal,
        })
      ).toThrow(/quitKey is a key spec or false/);

      // and before anything was taken
      expect(term.stdin.rawMode).toBe(false);
      expect(term.stdin.listenerCount('data')).toBe(0);
      expect(term.screen.alternate).toBe(false);
    }
  );

  it.each(['g g', ''])(
    'should refuse a quitKey that is not one key, %j, even where it would refuse to start',
    (quitKey) => {
      // no terminal on the output: the refusal that never builds a router or
      // calls the component, which is where a piped run used to pass what a
      // terminal threw on
      const term = createTestTerminal({ columns: 30, rows: 6, isTTY: false });

      expect(() =>
        runApp(() => text('x'), {
          detect: false,
          onError: () => {},
          quitKey,
          terminal: term.terminal,
        })
      ).toThrow(quitKey === '' ? /names no key/ : /A fallback is one key/);
    }
  );

  it('should read an undefined quitKey as the default, and only that', async () => {
    const { app, term } = start(() => text('x'), { quitKey: undefined });
    await term.press('q');
    expect(await app.exited).toBe(0);
  });

  it("should give an app's own binding on q the key first, and its own exit code", async () => {
    const { app, term } = start(() => {
      const mine = useApp();
      mine.input?.bind('q', () => mine.exit(7));
      return text('x');
    });
    await term.press('q');
    expect(await app.exited).toBe(7);
  });

  it('should leave q to the root for an app that opts out, which is what a fallback of its own is for', async () => {
    const seen: string[] = [];
    const { app, term } = start(
      () => {
        useApp().input.fallback('q', () => seen.push('mine'));
        return text('x');
      },
      { quitKey: false }
    );
    await term.press('q');
    await tick();
    expect(seen).toEqual(['mine']);
    expect(app.running).toBe(true);
  });

  it('should end when the renderer is disposed from a handler', async () => {
    const { app } = start(() => text('x'));
    app.view.dispose();
    // the app ending itself, which is a clean exit
    expect(await app.exited).toBe(0);
    expect(app.running).toBe(false);
  });

  it('should end with 129 when stdin ends, which is a terminal hanging up', async () => {
    const { app, term } = start(() => text('x'));
    term.stdin.end();
    expect(await app.exited).toBe(129);
    expect(app.running).toBe(false);
  });

  it('should end with 1 when stdin ends in an error', async () => {
    const { app, term } = start(() => text('x'));
    term.stdin.destroy(new Error('stdin broke'));
    expect(await app.exited).toBe(1);
  });

  it('should report the error stdin ended in, once the screen is back, rather than dropping it', async () => {
    const { app, term } = start(() => text('x'));
    app.view.frame();
    term.stdin.destroy(new Error('stdin broke'));
    expect(await app.exited).toBe(1);
    expect(term.screen.alternate).toBe(false);
    // written once, on the main screen: the backend held it while the app owned
    // the screen, the way it holds every other failure's line
    expect(term.lines.join('\n')).toContain('stdin broke');
    expect(term.output.split('stdin broke')).toHaveLength(2);
  });

  it('should hand the error stdin ended in to onError', async () => {
    const reports: unknown[] = [];
    const { app, term } = start(() => text('x'), { onError: (error) => reports.push(error) });
    term.stdin.destroy(new Error('stdin broke'));
    expect(await app.exited).toBe(1);
    expect(reports.map(String)).toEqual(['Error: stdin broke']);
  });

  describe('the keyboard protocol (SIG-854)', () => {
    const query = '\u001b[?u';
    const push = '\u001b[>1u';
    const pop = '\u001b[<u';

    it('should write nothing about the keyboard unless the app asked', async () => {
      const { app, term } = start(() => text('x'));
      await tick(5);
      expect(term.output).not.toContain(query);
      expect(term.output).not.toContain(push);
      app.exit();
      await app.exited;
      expect(term.output).not.toContain(pop);
    });

    it('should push once the terminal answers, and pop before leaving the alternate screen', async () => {
      const { app, term } = start(() => text('x'), { keyboard: true });
      expect(term.output).toContain(query);
      expect(term.output).not.toContain(push);
      // not granted yet, so an app saying which key to press says the one that always works
      expect(app.input?.keyboard.get()).toBe(false);

      await term.press('\u001b[?0u');
      expect(term.output).toContain(push);
      expect(app.input?.keyboard.get()).toBe(true);
      expect(term.screen.alternate).toBe(true);

      // and Shift-Enter is a key the app can bind from here on
      const fired: string[] = [];
      app.input?.bind('shift+enter', () => void fired.push('shift+enter'));
      await term.press('\u001b[13;2u');
      expect(fired).toEqual(['shift+enter']);

      const input = app.input;
      app.exit();
      await app.exited;
      expect(input?.keyboard.get()).toBe(false);
      const out = term.output;
      expect(out.split(push)).toHaveLength(2);
      expect(out.split(pop)).toHaveLength(2);
      // each screen has its own stack: the pop written after the switch back would
      // leave this one pushed
      expect(out.indexOf(pop)).toBeLessThan(out.lastIndexOf('\u001b[?1049l'));
    });

    it('should push nothing for a terminal that never answers', async () => {
      const { app, term } = start(() => text('x'), { keyboard: true });
      await tick(QUERY_TIMEOUT + 20);
      expect(term.output).not.toContain(push);
      expect(app.input?.keyboard.get()).toBe(false);
      app.exit();
      await app.exited;
      expect(term.output).not.toContain(pop);
    });
  });

  describe('a handler of the app that throws (SIG-524)', () => {
    // each of these used to be an uncaught exception out of the stdin `data`
    // listener, with the terminal on the alternate screen, the cursor hidden and
    // the mouse reporting. Now it is a failure like a frame that throws: the
    // terminal goes back, the error is said once, and `exited` is 1

    /** An app with the mouse on, so that what it turned on is what has to come off. */
    const run = (component: () => Element, opts: Parameters<typeof runApp>[1] = {}) =>
      start(component, { mouse: { motion: true }, ...opts });

    /** What has to be true of a terminal once an app is over. */
    function expectGivenBack(term: ReturnType<typeof start>['term']) {
      expect(term.screen.alternate).toBe(false);
      expect(term.screen.cursorHidden).toBe(false);
      expect(term.stdin.rawMode).toBe(false);
      for (const event of ['data', 'end', 'error']) {
        expect(term.stdin.listenerCount(event)).toBe(0);
      }
      // the mouse tracking a shell would otherwise go on receiving, and the paste
      // mode that wraps what is typed after it in markers
      expect(term.output).toContain('\u001b[?1003l');
      expect(term.output).toContain('\u001b[?1006l');
      expect(term.output).toContain('\u001b[?2004l');
    }

    it('should end with 1 and the terminal back when a key handler throws', async () => {
      const reports: Array<{ alternate: boolean; error: unknown; raw: boolean }> = [];
      const field = text('field', { focusable: true });
      field.onKey = (event) => {
        if (event.key.name === 'x') {
          throw new Error('key handler broke');
        }
      };
      const { app, term } = run(() => box({}, field), {
        onError: (error) =>
          reports.push({ alternate: term.screen.alternate, error, raw: term.stdin.rawMode }),
      });
      app.view.frame();
      app.input?.focus.focus(field);
      expect(term.screen.alternate).toBe(true);
      expect(term.stdin.rawMode).toBe(true);

      await term.press('x');
      expect(await app.exited).toBe(1);

      // said once, and after the screen was back rather than over the frame
      expect(reports).toHaveLength(1);
      expect(String(reports[0]?.error)).toContain('key handler broke');
      expect(reports[0]).toMatchObject({ alternate: false, raw: false });
      expect(app.running).toBe(false);
      expectGivenBack(term);
    });

    it('should end with 1 and the terminal back when a mouse handler throws', async () => {
      const reports: unknown[] = [];
      const button = text('press', { focusable: true });
      button.onMouse = (event) => {
        if (event.kind === 'click') {
          throw new Error('mouse handler broke');
        }
      };
      const { app, term } = run(() => box({}, button), {
        onError: (error) => reports.push(error),
      });
      app.view.frame();
      expect(term.screen.alternate).toBe(true);

      await term.press('\u001b[<0;2;1M', '\u001b[<0;2;1m');
      expect(await app.exited).toBe(1);

      expect(reports.map(String)).toEqual(['Error: mouse handler broke']);
      expectGivenBack(term);
    });

    it('should say the error once on the main screen when there is no onError', async () => {
      const { app, term } = run(() => text('x'));
      app.input?.fallback('x', () => {
        throw new Error('fallback broke');
      });
      app.view.frame();

      await term.press('x');
      expect(await app.exited).toBe(1);

      expectGivenBack(term);
      expect(term.lines.join('\n')).toContain('fallback broke');
      expect(term.output.split('fallback broke')).toHaveLength(2);
    });

    it('should settle 1 over an exit(0) that was already latched', async () => {
      const { app, term } = run(() => text('x'));
      app.input?.fallback('x', () => {
        app.exit(0);
        throw new Error('after exit broke');
      });

      await term.press('x');
      expect(await app.exited).toBe(1);
      expectGivenBack(term);
    });

    it('should run no more of the app once one handler has failed, and report only the first', async () => {
      const reports: unknown[] = [];
      const ran: string[] = [];
      const { app, term } = run(() => text('x'), { onError: (error) => reports.push(error) });
      app.input?.fallback('x', () => {
        ran.push('x');
        throw new Error('first broke');
      });
      app.input?.fallback('y', () => {
        ran.push('y');
        throw new Error('second broke');
      });

      // one read, three keys
      await term.press('xyy');
      expect(await app.exited).toBe(1);

      expect(ran).toEqual(['x']);
      expect(reports.map(String)).toEqual(['Error: first broke']);
      expectGivenBack(term);
    });

    // `stop()` runs the `onEnd()` handlers only for a stream failure still on its
    // way -- stdin destroyed with an error whose emit is a tick off -- and raises
    // what they throw. Let go of from inside the router's own `onError`, that used
    // to leave the data listener as an uncaught exception, on the alternate screen
    it('should report an onEnd handler that throws when a failed key handler stops the router', async () => {
      const reports: Array<{ alternate: boolean; error: unknown }> = [];
      const { app, term } = run(() => text('x'), {
        onError: (error) => reports.push({ alternate: term.screen.alternate, error }),
      });
      app.input?.onEnd(() => {
        throw new Error('onEnd broke');
      });
      app.input?.fallback('x', () => {
        term.stdin.destroy(new Error('stdin broke'));
        throw new Error('key handler broke');
      });
      app.view.frame();

      await term.press('x');
      expect(await app.exited).toBe(1);

      // the handler that ended the app first, then the stream error the router was
      // stopped over, then what its `onEnd()` handler threw -- each said once, and
      // all of them on the main screen
      expect(reports.map((one) => String(one.error))).toEqual([
        'Error: key handler broke',
        'Error: stdin broke',
        'Error: onEnd broke',
      ]);
      expect(reports.every((one) => !one.alternate)).toBe(true);
      expectGivenBack(term);
    });

    it('should report each of several onEnd handlers that throw when a failed handler stops the router', async () => {
      const reports: unknown[] = [];
      const { app, term } = run(() => text('x'), { onError: (error) => reports.push(error) });
      app.input?.onEnd(() => {
        throw new Error('first onEnd broke');
      });
      app.input?.onEnd(() => {
        throw new Error('second onEnd broke');
      });
      app.input?.fallback('x', () => {
        term.stdin.destroy(new Error('stdin broke'));
        throw new Error('key handler broke');
      });

      await term.press('x');
      expect(await app.exited).toBe(1);

      // opened up rather than said as one aggregate line, as the teardown's are
      expect(reports.map(String)).toEqual([
        'Error: key handler broke',
        'Error: stdin broke',
        'Error: first onEnd broke',
        'Error: second onEnd broke',
      ]);
      expectGivenBack(term);
    });

    // the stream's own `'end'` listener has no caller either, so what an `onEnd()`
    // handler of the app's throws there is a failure of the app like any other
    // handler's, and not an uncaught exception (SIG-697)
    it('should end with 1 and report an onEnd handler that throws as stdin ends', async () => {
      const reports: unknown[] = [];
      const { app, term } = run(() => text('x'), { onError: (error) => reports.push(error) });
      app.input?.onEnd(() => {
        throw new Error('onEnd broke');
      });
      app.view.frame();

      term.stdin.end();
      expect(await app.exited).toBe(1);

      expect(reports.map(String)).toEqual(['Error: onEnd broke']);
      expectGivenBack(term);
    });

    it('should end with 1 when a paste or a resize handler throws', async () => {
      const paste = run(() => text('x'));
      paste.app.input?.onPaste(() => {
        throw new Error('paste broke');
      });
      await paste.term.paste('hello');
      expect(await paste.app.exited).toBe(1);
      expectGivenBack(paste.term);

      const resize = run(() => text('x'));
      resize.app.input?.onResize(() => {
        throw new Error('resize broke');
      });
      const told: string[] = [];
      resize.app.input?.onResize(() => void told.push('second'));
      resize.term.resize(20, 5);
      expect(await resize.app.exited).toBe(1);
      // the router is stopped at the first failure, so the next handler is not told
      expect(told).toEqual([]);
      expectGivenBack(resize.term);
    });
  });

  it('should end when a frame fails, with the terminal back before the error is reported', async () => {
    const boom = new State(false);
    const reports: Array<{ alternate: boolean; error: unknown; raw: boolean }> = [];
    const { app, term } = start(
      () => {
        const label = text('');
        createEffect(() => {
          if (boom.get()) {
            throw new Error('frame broke');
          }
          label.setText('fine');
        });
        return label;
      },
      {
        onError: (error) =>
          reports.push({ alternate: term.screen.alternate, error, raw: term.stdin.rawMode }),
      }
    );
    app.view.frame();
    expect(term.screen.alternate).toBe(true);

    boom.set(true);
    app.view.frame();
    expect(await app.exited).toBe(1);

    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ alternate: false, raw: false });
    expect(String(reports[0]?.error)).toContain('frame broke');
    expect(term.screen.alternate).toBe(false);
    expect(term.stdin.rawMode).toBe(false);
    expect(app.running).toBe(false);
  });

  it('should give the terminal back and rethrow when the component body throws', () => {
    const term = createTestTerminal({ columns: 30, rows: 6 });
    expect(() =>
      runApp(
        () => {
          throw new Error('body broke');
        },
        { detect: false, terminal: term.terminal }
      )
    ).toThrow('body broke');
    expect(term.stdin.rawMode).toBe(false);
    expect(term.stdin.listenerCount('data')).toBe(0);
    expect(term.screen.alternate).toBe(false);
  });

  it.each([
    ['', false],
    [' after exit() was called', true],
  ])(
    'should settle exited with 1 when the component body throws%s, rather than leaving it pending',
    async (_, exitFirst) => {
      const term = createTestTerminal({ columns: 30, rows: 6 });
      let held: App | undefined;
      expect(() =>
        runApp(
          () => {
            held = useApp();
            if (exitFirst) {
              held.exit(4);
            }
            throw new Error('body broke');
          },
          { detect: false, mouse: { motion: true }, terminal: term.terminal }
        )
      ).toThrow('body broke');
      // the handle `useApp()` gave the body is one a caller can keep, and the app
      // failed -- so 1, whatever code the body asked for before it threw
      const settled = await Promise.race([held?.exited, tick(20).then(() => 'pending')]);
      expect(settled).toBe(1);
      expect(held?.running).toBe(false);
      // and the router is let go of with everything it turned on: listeners, raw
      // mode and the mouse tracking a shell would otherwise go on receiving
      for (const event of ['data', 'end', 'error']) {
        expect(term.stdin.listenerCount(event)).toBe(0);
      }
      expect(term.stdin.rawMode).toBe(false);
      expect(term.output).toContain('\u001b[?1003l');
      expect(term.output).toContain('\u001b[?1006l');
    }
  );

  it('should say the app failed to start, not to read App.view in onMount(), once the component body has thrown (SIG-612)', () => {
    const term = createTestTerminal({ columns: 30, rows: 6 });
    let held: App | undefined;
    expect(() =>
      runApp(
        () => {
          held = useApp();
          throw new Error('body broke');
        },
        { detect: false, terminal: term.terminal }
      )
    ).toThrow('body broke');
    // no onMount() will ever run and no renderer will ever exist, so the advice
    // the message gave while the body was being built is untrue from here on
    expect(() => held?.view).toThrow('App.view is not there because the app failed to start');
  });

  it('should drop every resize subscription when a stylesheet fails to parse', () => {
    const term = createTestTerminal({ columns: 30, rows: 6 });
    // counted at the terminal, which is what both the router and a full-screen
    // canvas subscribe through -- and the canvas does it the moment it is built
    const live = new Set<object>();
    const onResize = term.terminal.onResize.bind(term.terminal);
    term.terminal.onResize = (handler) => {
      const token = {};
      live.add(token);
      const off = onResize(handler);
      return () => {
        live.delete(token);
        off();
      };
    };
    expect(() =>
      runApp(() => text('x'), { detect: false, sheets: ['/*'], terminal: term.terminal })
    ).toThrow(/unterminated comment/);
    expect(live.size).toBe(0);
    expect(term.stdin.rawMode).toBe(false);
    expect(term.stdin.listenerCount('data')).toBe(0);
    expect(term.screen.alternate).toBe(false);
  });

  it('should write an error reported while it owns the screen once the screen is back', async () => {
    const { app, term } = start(() => {
      onMount(() => {
        throw new Error('mount broke');
      });
      return text('still up');
    });
    app.view.frame();

    // a mount that throws is reported and the app stays up, so the line waits
    // for the main screen rather than being drawn into the middle of a frame
    expect(app.running).toBe(true);
    expect(term.viewport[0]).toBe('still up');
    expect(term.lines.join('\n')).not.toContain('mount broke');

    app.exit();
    // survived, so the app ended itself; and the exit code is the app's to set
    expect(await app.exited).toBe(0);
    expect(term.screen.alternate).toBe(false);
    expect(term.lines.join('\n')).toContain('mount broke');
    expect(process.exitCode).toBeUndefined();
  });

  it('should hold an error reported after it started until the screen is back', async () => {
    const { app, term } = start(() => text('still up'));
    let thrown = false;
    app.view.onFrame(() => {
      if (!thrown) {
        thrown = true;
        throw new Error('frame handler broke');
      }
    });
    app.view.invalidate();
    app.view.frame();

    expect(app.running).toBe(true);
    expect(term.viewport.join('\n')).not.toContain('frame handler broke');

    app.exit();
    await app.exited;
    expect(term.lines.join('\n')).toContain('frame handler broke');
  });

  it('should end cleanly when exit() is called while the component is still being built', async () => {
    const { app, term } = start(() => {
      useApp().exit(4);
      return text('never shown for long');
    });
    expect(await app.exited).toBe(4);
    expect(app.view.mounted).toBe(false);
    expect(term.screen.alternate).toBe(false);
    expect(term.stdin.rawMode).toBe(false);
  });

  it('should put back a cursor the app hid itself, which no backend owes', async () => {
    const { app, term } = start(() => {
      useApp().terminal.hideCursor();
      return text('x');
    });
    app.exit();
    await app.exited;
    const out = term.output;
    expect(out.lastIndexOf('\u001b[?25h')).toBeGreaterThan(out.lastIndexOf('\u001b[?25l'));
  });

  it('should not ask for bracketed paste with paste false', async () => {
    const { term } = start(() => text('x'), { paste: false });
    await tick();
    expect(term.output).not.toContain('\u001b[?2004h');
  });

  it.each([
    ['stdin is not a terminal', { inputTTY: false }, {}],
    ['the output is not a terminal', { isTTY: false }, {}],
    ['it was asked to draw inline', { inputTTY: false }, { fullscreen: false }],
  ] as const)(
    'should refuse with one line and 1, drawing nothing, when %s',
    async (_, terminalOpts, appOpts) => {
      const term = createTestTerminal({ columns: 30, rows: 6, ...terminalOpts });
      let built = false;
      const app = runApp(
        () => {
          built = true;
          return text('a frame nobody asked for');
        },
        { terminal: term.terminal, ...appOpts }
      );

      expect(await app.exited).toBe(1);
      expect(built).toBe(false);
      expect(app.interactive).toBe(false);
      expect(app.running).toBe(false);
      expect(app.input).toBeUndefined();
      expect(() => app.view).toThrow(/refused/);
      expect(term.stdin.rawMode).toBe(false);
      // nothing drawn: no alternate screen, no cursor hidden, no frame -- and one
      // line, which went to stderr (the test terminal's one stream holds both)
      expect(term.output).not.toContain('\u001b[?1049h');
      expect(term.output).not.toContain('\u001b[?25l');
      expect(term.output).not.toContain('a frame nobody asked for');
      expect(term.output).toMatch(
        /^Error: Cannot run an app because stdin or the output is not a terminal[^\n]*\n$/
      );
      expect(process.exitCode).toBeUndefined();
    }
  );

  it('should write the refusal to stderr and nothing to stdout', async () => {
    const out: string[] = [];
    const err: string[] = [];
    const { createTerminal } = await import('../../src/terminal/index.js');
    const proc = { listenerCount: () => 0, on: () => {}, removeListener: () => {} };
    const terminal = createTerminal({
      isTTY: false,
      proc,
      stderr: { write: (chunk: string) => err.push(chunk) > 0 },
      stdout: { write: (chunk: string) => out.push(chunk) > 0 },
    });
    const app = runApp(() => text('x'), { terminal });
    expect(await app.exited).toBe(1);
    expect(out).toEqual([]);
    expect(err.join('')).toMatch(/^Error: Cannot run an app because .*\n$/);
    expect(err.join('').split('\n')).toHaveLength(2);
  });

  it('should end with 1 after a failed frame reported through the default onError', async () => {
    const boom = new State(false);
    const { app, term } = start(() => {
      const label = text('');
      createEffect(() => {
        if (boom.get()) {
          throw new Error('frame broke by default');
        }
        label.setText('fine');
      });
      return label;
    });
    app.view.frame();
    boom.set(true);
    app.view.frame();

    expect(await app.exited).toBe(1);
    expect(term.lines.join('\n')).toContain('frame broke by default');
    expect(process.exitCode).toBeUndefined();
  });

  it('should end with 1 and stop the router when a custom onError throws over a timer frame', async () => {
    // SIG-348: `render()` raises what `onError` throws from the call that was
    // reporting, and a frame that failed on the frame timer has only the timer
    // to raise from -- an uncaught exception, before `finish()` could stop the
    // router or settle `exited`. The runner reports the throw instead
    const boom = new State(false);
    const reports: string[] = [];
    const { app, term } = start(
      () => {
        onCleanup(() => {
          throw new Error('cleanup broke');
        });
        const label = text('');
        createEffect(() => {
          if (boom.get()) {
            throw new Error('timer frame broke');
          }
          label.setText('fine');
        });
        return label;
      },
      {
        onError: (error) => {
          reports.push((error as Error).message);
          // a CLIError, so that what is said is the line and not a stack: the screen
          // this reads is a few rows tall and a stack is not
          throw new CLIError(`re ${(error as Error).message}`);
        },
      }
    );
    // not `view.frame()`: the frame the scheduler asks for is the path that had
    // no caller
    boom.set(true);

    expect(await app.exited).toBe(1);
    expect(reports).toEqual(['cleanup broke', 'timer frame broke']);
    expect(term.stdin.listenerCount('data')).toBe(0);
    expect(term.screen.alternate).toBe(false);
    expect(term.screen.cursorHidden).toBe(false);
    const said = term.lines.join('\n');
    expect(said).toContain('re cleanup broke');
    expect(said).toContain('re timer frame broke');
  });

  // SIG-822: the report was colored by asking `process.stderr`, which is not the
  // stream an app on a terminal of its own writes to
  describe('the color of a crash it reports', () => {
    /** Fails the first frame with a plain `Error`, which is a crash and prints a stack. */
    const crash = (): Element => {
      const label = text('x');
      label.onResize = () => {
        throw new Error('styled frame broke');
      };
      return label;
    };

    it("should style a crash for the app's terminal, not for process.stderr", async () => {
      // what makes a TTY colored, said here rather than inherited from the machine
      vi.stubEnv('NO_COLOR', undefined);
      vi.stubEnv('FORCE_COLOR', undefined);
      vi.stubEnv('TERM', 'xterm-256color');
      expect(process.stderr.isTTY).toBeFalsy();
      const { app, term } = start(crash);

      expect(await app.exited).toBe(1);
      expect(term.output).toContain('\u001B[1;31mError: styled frame broke\u001B[22;39m');
    });
  });

  // SIG-342: the default report trimmed with an unanchored `/[\r\n]+$/`, which is
  // quadratic in an interior run of newlines -- and a message can hold one
  describe('an error whose message holds a long run of newlines', () => {
    const gap = '\n'.repeat(200_000);

    /** Fails the second frame with `frame${gap}broke`, and says how the report came out. */
    async function report() {
      const boom = new State(false);
      const { app, term } = start(() => {
        const label = text('');
        createEffect(() => {
          if (boom.get()) {
            throw new Error(`frame${gap}broke`);
          }
          label.setText('fine');
        });
        return label;
      });
      app.view.frame();
      boom.set(true);
      app.view.frame();
      return { code: await app.exited, output: term.output };
    }

    // The assertions here are booleans and counts, never `toContain()` of this text on
    // the output (SIG-868). A failed one hands vitest the 200,000-line string to
    // diff, which is roughly quadratic: under `FORCE_COLOR=1` the expectation could
    // not match -- each line is wrapped in a style -- and the file spent minutes in
    // the *reporter* after the test function had thrown, with sigil done in a few
    // hundred ms and no timeout able to fire on it. A failure has to arrive as
    // `false`, not as a hang.
    it('should not stall reporting it', async () => {
      const { code, output } = await report();

      expect(code).toBe(1);
      // on a screen, so each of those lines ends with a carriage return too (SIG-1506)
      const written = `Error: frame${gap}broke\n`.replaceAll('\n', '\r\n');
      expect(output.includes(written)).toBe(true);
    });

    it('should style each line of it on its own when color is on', async () => {
      // what makes a TTY colored, said here rather than inherited from the machine
      vi.stubEnv('NO_COLOR', undefined);
      vi.stubEnv('FORCE_COLOR', undefined);
      vi.stubEnv('TERM', 'xterm-256color');
      const { code, output } = await report();

      expect(code).toBe(1);
      // one heading style per line of the message: `gap` is 200,000 breaks, so
      // 200,001 lines of it
      const heading = '\u001B[1;31m';
      expect(output.split(heading).length - 1).toBe(200_001);
      // and the plain form is not there to be found, which is what stalled the
      // plain test when this was set outside
      expect(output.includes(`Error: frame${gap}broke\n`)).toBe(false);
    });
  });

  it('should end with 1 when the first frame fails inside runApp()', async () => {
    // a resize handler runs inside the first frame's layout, and `render()` paints
    // that frame before it returns -- so the failure is reported before there is a
    // renderer to ask whether it is still mounted
    const reports: unknown[] = [];
    const { app, term } = start(
      () => {
        const label = text('x');
        label.onResize = () => {
          throw new Error('first frame broke');
        };
        return label;
      },
      { onError: (error) => reports.push(error) }
    );

    expect(app.view.mounted).toBe(false);
    expect(await app.exited).toBe(1);
    expect(reports).toHaveLength(1);
    expect(term.screen.alternate).toBe(false);
  });

  it('should settle exited with 1 when the first frame fails after exit(0) was latched in the body', async () => {
    // `exit()` from the body defers its teardown so that the first frame still
    // runs -- and that frame can fail, which is a crash rather than the success
    // the body asked for
    const reports: unknown[] = [];
    const { app, term } = start(
      () => {
        useApp().exit(0);
        const label = text('x');
        label.onResize = () => {
          throw new Error('first frame broke');
        };
        return label;
      },
      { onError: (error) => reports.push(error) }
    );
    expect(await app.exited).toBe(1);
    expect(reports.map(String)).toEqual(['Error: first frame broke']);
    expect(term.screen.alternate).toBe(false);
  });

  it('should settle exited with 1 when a later frame fails after exit() was latched in it', async () => {
    const go = new State(false);
    const reports: unknown[] = [];
    const { app } = start(
      () => {
        const held = useApp();
        createEffect(() => {
          if (go.get()) {
            held.exit(0);
          }
        });
        createEffect(() => {
          if (go.get()) {
            throw new Error('frame broke after exit');
          }
        });
        return text('x');
      },
      { onError: (error) => reports.push(error) }
    );
    app.view.frame();
    go.set(true);
    app.view.frame();
    expect(await app.exited).toBe(1);
    expect(reports.map(String)).toEqual(['Error: frame broke after exit']);
  });

  it('should keep the code exit() chose when a cleanup throws on the way out', async () => {
    const reports: unknown[] = [];
    const { app } = start(
      () => {
        onCleanup(() => {
          throw new Error('cleanup broke');
        });
        return text('x');
      },
      { onError: (error) => reports.push(error) }
    );
    app.exit(3);
    // the app was already going by an exit that chose its code; a cleanup that
    // throws on the way is reported, and is not the failure that ended it
    expect(await app.exited).toBe(3);
    expect(reports.map(String)).toEqual(['Error: cleanup broke']);
  });

  it('should settle exited with 0 when a cleanup throws during a view.dispose() the app called', async () => {
    const { app, term } = start(() => {
      onCleanup(() => {
        throw new Error('cleanup on dispose');
      });
      return text('x');
    });
    app.view.frame();
    // read inside the unmount, which is when the runner's own handler runs
    const seen: boolean[] = [];
    app.view.onDispose(() => seen.push(app.view.failed));
    app.view.dispose();
    expect(seen).toEqual([false]);
    // an unmount the app's own code asked for is as intentional as `exit()`, so
    // its cleanup throwing is reported -- once, on the main screen -- and does not
    // turn the app ending itself into a failure
    expect(await app.exited).toBe(0);
    expect(term.screen.alternate).toBe(false);
    expect(term.lines.join('\n')).toContain('cleanup on dispose');
    expect(term.output.split('cleanup on dispose')).toHaveLength(2);
  });

  it('should settle exited with 1 when stdin errors after exit() latched a code, before the teardown', async () => {
    const reports: unknown[] = [];
    const { app, term } = start(() => text('x'), { onError: (error) => reports.push(error) });
    app.exit(0);
    // in the same turn, so the listener is still there and the teardown is not
    term.stdin.emit('error', new Error('stdin broke after exit'));
    expect(await app.exited).toBe(1);
    expect(reports.map(String)).toEqual(['Error: stdin broke after exit']);
  });

  it('should report, not crash on, the error stdin was destroyed with after exit() latched a code', async () => {
    const { app, term } = start(() => text('x'));
    app.view.frame();
    app.exit(0);
    // `destroy(err)` emits a tick later, which is after the teardown's microtask
    // has taken the router's listener off -- an `'error'` nobody listens for is
    // an uncaught exception, on the way out of a quit the app handled
    term.stdin.destroy(new Error('late stdin'));
    expect(await app.exited).toBe(1);
    expect(term.screen.alternate).toBe(false);
    // the event is still on its way, and something is there to take it
    expect(term.stdin.listenerCount('error')).toBe(1);
    await tick();
    // and it took itself off with it
    expect(term.stdin.listenerCount('error')).toBe(0);
    expect(term.lines.join('\n')).toContain('late stdin');
    expect(term.output.split('late stdin')).toHaveLength(2);
  });

  it.each([
    ['after the emit', true],
    ['before the emit, in the same turn', false],
  ])(
    'should let the next app over a stdin that failed under the last one choose its own code, started %s',
    async (_, afterTick) => {
      const term = createTestTerminal({ columns: 30, rows: 6 });
      const first = runApp(() => text('first'), { detect: false, terminal: term.terminal });
      first.exit(0);
      term.stdin.destroy(new Error('old stdin'));
      expect(await first.exited).toBe(1);
      if (afterTick) {
        await tick();
      }

      // the stream still carries `errored`, which is history to a router that was
      // not listening when it failed: claiming it re-reported an error that ended
      // somebody else, beat this app's own 0, and left a guard for an emit that
      // was not coming again
      const reports: unknown[] = [];
      const next = runApp(() => text('next'), {
        detect: false,
        onError: (error) => reports.push(error),
        terminal: term.terminal,
      });
      apps.push(next);
      next.exit(0);
      expect(await next.exited).toBe(0);
      expect(reports).toEqual([]);
      // one guard at most -- the first app's, while its emit is still to come
      expect(term.stdin.listenerCount('error')).toBe(afterTick ? 0 : 1);
      await tick();
      expect(term.stdin.listenerCount('error')).toBe(0);
    }
  );

  it('should report each error several throwing onEnd handlers threw during the teardown, once', async () => {
    const reports: unknown[] = [];
    const { app, term } = start(() => text('x'), { onError: (error) => reports.push(error) });
    app.input?.onEnd(() => {
      throw new Error('handler one');
    });
    app.input?.onEnd(() => {
      throw new Error('handler two');
    });
    app.exit(0);
    term.stdin.destroy(new Error('late stdin'));
    expect(await app.exited).toBe(1);
    // the router's aggregate opened up: each as itself, rather than one line
    // saying that handlers threw
    expect(reports.map(String)).toEqual([
      'Error: late stdin',
      'Error: handler one',
      'Error: handler two',
    ]);
  });

  it('should not crash when an app starts between a stdin destroy and its emit, and exits', async () => {
    const term = createTestTerminal({ columns: 30, rows: 6 });
    term.stdin.destroy(new Error('gap'));
    // the only router there will be, attached after `errored` was set and before
    // the emit: its teardown takes the emit's only listener off
    const reports: unknown[] = [];
    const app = runApp(() => text('x'), {
      detect: false,
      onError: (error) => reports.push(error),
      terminal: term.terminal,
    });
    apps.push(app);
    app.exit(0);
    // a failure from before it started, so it chooses its own code
    expect(await app.exited).toBe(0);
    expect(reports).toEqual([]);
    expect(term.stdin.listenerCount('error')).toBe(1);
    await tick();
    expect(term.stdin.listenerCount('error')).toBe(0);
  });

  it("should settle exited when an onEnd handler of the app's own throws during the teardown", async () => {
    const reports: unknown[] = [];
    const { app, term } = start(() => text('x'), { onError: (error) => reports.push(error) });
    app.input?.onEnd(() => {
      throw new Error('handler broke');
    });
    app.exit(0);
    // told from inside `stop()`, which is inside the teardown: a throw there cut
    // the teardown short before `restore()` and before `exited` settled
    term.stdin.destroy(new Error('late stdin'));
    const settled = await Promise.race([app.exited, tick(20).then(() => 'pending')]);
    expect(settled).toBe(1);
    expect(reports.map(String)).toEqual(['Error: late stdin', 'Error: handler broke']);
    expect(term.screen.alternate).toBe(false);
    expect(term.stdin.rawMode).toBe(false);
    expect(app.running).toBe(false);
  });

  it.each([
    [
      'the body',
      () => {
        useApp().exit(0);
        return text('gone');
      },
    ],
    [
      "the first frame's onMount",
      () => {
        const app = useApp();
        onMount(() => app.exit(0));
        return text('gone');
      },
    ],
  ])('should not probe the terminal for an app %s already ended', async (_, component) => {
    const term = createTestTerminal({ columns: 30, rows: 6 });
    const written: string[] = [];
    const write = term.terminal.write.bind(term.terminal);
    term.terminal.write = (chunk) => {
      written.push(String(chunk));
      return write(chunk);
    };
    const app = runApp(component, { terminal: term.terminal });
    apps.push(app);
    expect(await app.exited).toBe(0);
    await tick();
    // neither XTVERSION nor the DA1 every probe ends on: a reply would come back
    // on a stdin nobody reads any more, and land in the shell
    expect(written.join('')).not.toContain('\u001b[>q');
    expect(written.join('')).not.toContain('\u001b[c');
  });

  it('should draw inline under the log, following its content, with fullscreen false', async () => {
    const { app, term } = start(() => text('inline row'), { fullscreen: false });
    app.view.frame();
    expect(term.screen.alternate).toBe(false);
    expect(term.lines).toEqual(['inline row']);
    expect(app.view.backend.height).toBe(1);

    app.exit();
    await app.exited;
    // and the last frame is left in the log, which is what inline is for
    expect(term.lines).toEqual(['inline row']);
  });

  it("should style through the app's sheets", () => {
    const { app, term } = start(
      () => box({ 'flex-direction': 'column' }, text('shown'), text('gone', { class: 'gone' })),
      { sheets: ['.gone { display: none }'] }
    );
    app.view.frame();
    expect(term.viewport.slice(0, 2)).toEqual(['shown', '']);
  });

  it.each([
    ['a prop beats a sheet rule that is not important', '.gone { display: none }', ['inside:y']],
    ['an important sheet rule beats a prop', '.gone { display: none !important }', ['outside:y']],
  ])(
    'should show a box a handler showed to the next key in the same read, where %s (SIG-384)',
    async (_, sheet, expected) => {
      const got: string[] = [];
      const inside = box({ focusable: true }, text('inside'));
      const outside = box({ focusable: true }, text('outside'));
      const section = box({ class: 'gone', display: 'none' }, inside);
      inside.onKey = (event) => void got.push(`inside:${event.key.name}`);
      outside.onKey = (event) => void got.push(`outside:${event.key.name}`);
      const { app, term } = start(() => box({ 'flex-direction': 'column' }, section, outside), {
        sheets: [sheet],
      });
      app.view.frame();
      app.input?.focus.focus(outside);
      app.input?.bind('x', () => {
        section.setProps({ display: 'flex' });
        app.input?.focus.focus(inside);
      });

      // `x` shows the box and moves the focus into it, and `y` is in the same read, before any frame
      await term.press('xy');

      expect(got).toEqual(expected);
    }
  );

  it('should draw through the framework sheet, under the app sheets', () => {
    const muted = text('quiet', { class: 'sigil-muted' });
    const loud = text('loud', { class: 'sigil-muted' });
    // at a colour level, because level 0 drops every attribute at resolve time
    const { app } = start(() => box({}, muted, box({ class: 'loud' }, loud)), {
      colorLevel: 1,
      sheets: ['.loud .sigil-muted { dim: false }'],
    });
    app.view.frame();
    // the framework's role, which a bare `render()` would not have applied
    expect(muted.style.dim).toBe(true);
    // and the app's own sheet beats it
    expect(loud.style.dim).toBe(false);
  });

  it('should give a root with no size of its own the whole width, as a block would', () => {
    const { app, term } = start(() => box({ border: 'ascii' }, text('x')));
    app.view.frame();
    expect(term.viewport[0]).toBe(`+${'-'.repeat(28)}+`);
  });

  it('should fill the screen with a root that grows', () => {
    const { app, term } = start(() => box({ border: 'ascii', 'flex-grow': 1 }, text('x')));
    app.view.frame();
    expect(term.viewport[5]).toBe(`+${'-'.repeat(28)}+`);
  });

  it('should keep a root that grows on the screen when its content is taller than the screen', () => {
    // a flex item's automatic minimum is its content, so without the host's rule
    // the root is twelve rows tall on a six-row screen and its bottom edge is
    // drawn nowhere -- the trap the system monitor walked into with 18 cores
    const lines = Array.from({ length: 10 }, (_, i) => text(`line ${i}`));
    const { app, term } = start(() =>
      box(
        { border: 'ascii', 'flex-direction': 'column', 'flex-grow': 1, overflow: 'hidden' },
        ...lines
      )
    );
    app.view.frame();
    expect(term.viewport[5]).toBe(`+${'-'.repeat(28)}+`);
  });

  it('should let the app sheets give the root a minimum of their own', () => {
    const lines = Array.from({ length: 10 }, (_, i) => text(`line ${i}`));
    const { app, term } = start(
      () =>
        box(
          { border: 'ascii', class: 'root', 'flex-direction': 'column', 'flex-grow': 1 },
          ...lines
        ),
      { sheets: ['.root { min-height: auto }'] }
    );
    app.view.frame();
    // the author asked for the content minimum back, so the bottom edge is off screen
    expect(term.viewport[5]).toBe(`|line 4${' '.repeat(22)}|`);
  });

  it('should quit on Ctrl-C ahead of a binding the component made that takes every key', async () => {
    const { app, term } = start(() => {
      useApp().input.bind((event) => event.stop());
      return text('x');
    });
    await term.press(ctrl('c'));
    await app.exited;
    expect(app.running).toBe(false);
  });

  it('should leave nothing on the main screen when an effect exits in the middle of a frame', async () => {
    const leave = new State(false);
    const { app, term } = start(() => {
      const label = text('drawn on the alternate screen');
      createEffect(() => {
        if (leave.get()) {
          useApp().exit();
        }
      });
      return label;
    });
    app.view.frame();
    leave.set(true);
    app.view.frame();
    await app.exited;

    expect(term.screen.alternate).toBe(false);
    expect(term.lines).toEqual([]);
  });

  it('should deliver a click to the element under it with mouse on', async () => {
    const clicks: string[] = [];
    const button = text('press', { focusable: true });
    button.onMouse = (event) => {
      if (event.kind === 'click') {
        clicks.push(`${event.x},${event.y}`);
      }
    };
    const { app, term } = start(() => box({}, button), { mouse: true });
    app.view.frame();

    // column 2 row 1, one-based, is cell 1,0 -- inside `press`
    await term.press('\u001b[<0;2;1M', '\u001b[<0;2;1m');
    expect(clicks).toEqual(['1,0']);
  });

  it('should take a backend of the caller choosing', () => {
    const term = createTestTerminal({ columns: 30, rows: 6 });
    const backend = createSinkCanvas({ terminal: term.terminal });
    const app = runApp(() => text('nowhere'), { backend, detect: false, terminal: term.terminal });
    apps.push(app);
    app.view.frame();
    expect(app.view.backend).toBe(backend);
    expect(term.lines.join('')).not.toContain('nowhere');
  });

  it('should ask the terminal what it is by default, and not wait for it to exit', async () => {
    const term = createTestTerminal({ columns: 30, rows: 6 });
    const app = runApp(() => text('x'), { terminal: term.terminal });
    apps.push(app);
    await tick();
    // primary device attributes, the query every probe ends on
    expect(term.output).toContain('\u001b[c');
    app.exit();
    await app.exited;
    expect(app.running).toBe(false);
  });

  describe('a colorLevel the app named, and a reply that says the terminal can do more', () => {
    const SHEET = `
      text { color: gray }
      @media (color-level: 3) { text { color: cyan } }
      @media (prefers-color-scheme: light) { text { background-color: blue } }
    `;
    // the three replies of a Ghostty on a light background: its name, which is
    // truecolour, and its background
    const REPLY = [
      '\u001b]11;rgb:ffff/ffff/ffff\u0007',
      '\u001bP>|Ghostty 1.0.1\u001b\\',
      '\u001b[?62;c',
    ] as const;

    async function probed(opts: Parameters<typeof runApp>[1], terminalLevel: 0 | 1 | 2 | 3) {
      const term = createTestTerminal({ colorLevel: terminalLevel, columns: 30, rows: 6 });
      let label: Element | undefined;
      const app = runApp(
        () => {
          label = text('x');
          return label;
        },
        { detect: { background: true }, sheets: [SHEET], terminal: term.terminal, ...opts }
      );
      apps.push(app);
      await tick();
      await term.press(...REPLY);
      // the reply is read on a later turn, and what it taught shows on the label once the frame it
      // asked for has run -- both tests below expect the background to have been learned
      await until(() => expect(label?.style.backgroundColor).toBe(4));
      return label as Element;
    }

    it('should stay at that level after detect() replies, and still learn the background', async () => {
      const label = await probed({ colorLevel: 1 }, 1);
      expect(label.style.color, 'a reply raised the level the app named').toBe(8);
      expect(label.style.backgroundColor, 'the background was not learned').toBe(4);
    });

    it('should refine a level the app did not name, exactly as before', async () => {
      const label = await probed({}, 1);
      expect(label.style.color).toBe(6);
      expect(label.style.backgroundColor).toBe(4);
    });
  });

  it('should refuse to answer view while the component is being built', () => {
    let thrown: unknown;
    start(() => {
      try {
        void useApp().view;
      } catch (error) {
        thrown = error;
      }
      return text('x');
    });
    expect((thrown as Error).message).toMatch(/onMount/);
  });

  it('should answer view in an onMount() of the first frame, which is the place the refusal says to read it', () => {
    const read: unknown[] = [];
    let thrown: unknown;
    const { app } = start(() => {
      const self = useApp();
      onMount(() => {
        try {
          read.push(self.view);
        } catch (error) {
          thrown = error;
        }
      });
      return text('x');
    });

    expect(thrown).toBeUndefined();
    expect(read).toHaveLength(1);
    // the renderer `runApp()` goes on to hold, not another one
    expect(read[0]).toBe(app.view);
  });

  it('should keep an effect that reads view in an onMount() of the first frame running', async () => {
    const source = new State('a');
    const seen: string[] = [];
    const { app } = start(() => {
      const self = useApp();
      onMount(() => {
        createEffect(() => {
          const value = source.get();
          // the read that threw on the first run, which left the effect with
          // nothing to re-run on
          void self.view;
          seen.push(value);
        });
      });
      return text('x');
    });

    expect(seen).toEqual(['a']);
    source.set('b');
    app.view.frame();
    expect(seen).toEqual(['a', 'b']);
    expect(app.running).toBe(true);
  });

  it('should run an onMount() effect again when its first run read a signal and then threw (SIG-611)', async () => {
    const source = new State('a');
    const seen: string[] = [];
    const { app, term } = start(() => {
      onMount(() => {
        createEffect(() => {
          seen.push(source.get());
          if (seen.length === 1) {
            throw new Error('mount effect broke');
          }
        });
      });
      return text('x');
    });
    app.view.frame();
    expect(seen).toEqual(['a']);

    source.set('b');
    app.view.frame();
    // it went quiet for good before the fix: the throw tore the effect down
    expect(seen).toEqual(['a', 'b']);
    expect(app.running).toBe(true);

    app.exit();
    await app.exited;
    // reported once, from the run that threw
    expect(term.lines.join('\n')).toContain('mount effect broke');
  });

  it('should still report an error from a first-frame onMount() after the screen is back, now that view is readable there', async () => {
    const { app, term } = start(() => {
      const self = useApp();
      onMount(() => {
        void self.view;
        throw new Error('mount broke after view');
      });
      return text('still up');
    });
    app.view.frame();

    expect(term.lines.join('\n')).not.toContain('mount broke after view');
    app.exit();
    await app.exited;
    expect(term.lines.join('\n')).toContain('mount broke after view');
  });
});

describe('the README example', () => {
  it('should run as written, and settle with 0 when Enter ends it', async () => {
    function App() {
      const app = useApp();
      app.input?.bind((event) => {
        if (event.key.name === 'enter') {
          event.stop();
          app.exit();
        }
      });
      return box({ 'flex-grow': 1 }, text('Enter saves, Ctrl-C quits'));
    }

    const term = createTestTerminal({ columns: 40, rows: 10 });
    const app = runApp(App, { detect: false, terminal: term.terminal });
    apps.push(app);
    app.view.frame();
    expect(term.viewport[0]).toContain('Enter saves');
    await term.press(KEYS.enter);
    expect(await app.exited).toBe(0);
  });
});

describe('app.setTheme()', () => {
  /**
   * Waits out the frames a swap asked for on its own: nobody here calls `frame()`. Only for a test
   * that says the swap changed **nothing**, which has nothing to wait for; a test that says it
   * changed something waits for that with `until()`.
   */
  const frames = () => new Promise((resolve) => setTimeout(resolve, 40));

  /** An accent that only the theme colours, and an info line the app colours too. */
  function two(opts: Parameters<typeof runApp>[1] = {}) {
    let accent: Element | undefined;
    let info: Element | undefined;
    const started = start(
      () => {
        accent = text('accent', { class: 'sigil-accent' });
        info = text('info', { class: 'sigil-info' });
        return box({}, accent, info);
      },
      { colorLevel: 3, frameMs: 1, sheets: ['.sigil-info { color: red }'], ...opts }
    );
    return { ...started, accent: accent as unknown as Element, info: info as unknown as Element };
  }

  it('should restyle the running app on its own, with no frame asked for', async () => {
    const { accent, app } = two({ theme: '.sigil-accent { color: green }' });
    expect(accent.style.color).toBe(2);

    app.setTheme('.sigil-accent { color: magenta }');
    // not yet: a frame is asked for, and it arrives by the clock
    expect(accent.style.color).toBe(2);
    await until(() => expect(accent.style.color).toBe(5));
  });

  it('should leave nothing of the old theme behind, with no reset sheet', async () => {
    // the point of the swap: the old theme's `italic` is gone with its sheet,
    // where adding a second sheet over the first used to leave it standing
    const { accent, app } = two({ theme: '.sigil-accent { color: green; italic: true }' });
    expect(accent.style.italic).toBe(true);

    app.setTheme('.sigil-accent { color: magenta }');
    await until(() => expect(accent.style.color).toBe(5));
    expect(accent.style.italic).toBe(false);
  });

  it('should go back to the framework defaults for undefined', async () => {
    const { accent, app } = two({ theme: '.sigil-accent { color: green; italic: true }' });
    app.setTheme(undefined);
    // the framework's accent is cyan
    await until(() => expect(accent.style.color).toBe(6));
    expect(accent.style.italic).toBe(false);
    expect(app.cascade.sheets.map((sheet) => sheet.origin)).toEqual(['framework', 'app', 'app']);
  });

  it('should insert a theme where a theme goes when the app started with none', async () => {
    // added last, and still between the framework's sheet and the app's: the
    // origin places it, so the app's red beats it and its green beats the
    // framework's cyan
    const { accent, app, info } = two();
    expect(accent.style.color).toBe(6);

    app.setTheme('.sigil-accent, .sigil-info { color: green }');
    await until(() => expect(accent.style.color).toBe(2));
    expect(info.style.color).toBe(1);
  });

  it('should take a parsed sheet as well as source', async () => {
    const { accent, app } = two();
    app.setTheme(parseTheme('.sigil-accent { color: yellow }'));
    await until(() => expect(accent.style.color).toBe(3));
  });

  it('should keep the old theme on screen when the new one does not parse', async () => {
    const { accent, app } = two({ theme: '.sigil-accent { color: green }' });
    const sheets = [...app.cascade.sheets];

    expect(() => app.setTheme('.sigil-accent { not-a-property: 1 }')).toThrow();
    await frames();
    expect(app.cascade.sheets).toEqual(sheets);
    expect(accent.style.color).toBe(2);
    // and the app can still swap afterwards
    app.setTheme('.sigil-accent { color: blue }');
    await until(() => expect(accent.style.color).toBe(4));
  });

  it('should refuse a stylesheet that is not at origin theme, whatever the app already has', () => {
    // two histories that used to answer differently: with no theme yet it was added
    // after the app's sheets, and with one it replaced into the theme's slot
    for (const theme of [undefined, '.sigil-accent { color: green }']) {
      const { app } = two({ theme });
      const sheets = [...app.cascade.sheets];
      expect(() => app.setTheme(parseStylesheet('.sigil-accent { color: red }'))).toThrow(
        /parseTheme\(/
      );
      expect(() =>
        app.setTheme(parseStylesheet('.sigil-accent { color: red }', { origin: 'framework' }))
      ).toThrow(/origin "theme".*"framework"/);
      expect(app.cascade.sheets).toEqual(sheets);
    }
  });

  it('should refuse a theme option that is not at origin theme, and leave nothing running', () => {
    const term = createTestTerminal({ columns: 30, rows: 6 });
    expect(() =>
      runApp(() => text('x'), {
        detect: false,
        terminal: term.terminal,
        theme: parseStylesheet('.sigil-accent { color: red }'),
      })
    ).toThrow(/parseTheme\(/);
    expect(term.screen.alternate).toBe(false);
    expect(term.stdin.rawMode).toBe(false);
    // and a theme at the right origin is taken as it always was
    const { app } = two({ theme: parseTheme('.sigil-accent { color: red }') });
    expect(app.cascade.sheets.map((sheet) => sheet.origin)).toEqual([
      'framework',
      'theme',
      'app',
      'app',
    ]);
  });

  it('should put the new theme in the old one’s turn, not at the end of its origin', async () => {
    // a second sheet at origin theme, added after the first. At equal specificity
    // the later one wins, so a theme swapped in by `remove()` and `add()` would
    // jump over it, where `replace()` leaves it winning
    const { accent, app } = two({ theme: '.sigil-accent { color: green }' });
    app.cascade.add(parseTheme('.sigil-accent { color: red }'));
    await until(() => expect(accent.style.color).toBe(1));

    app.setTheme('.sigil-accent { color: blue }');
    await frames();
    expect(accent.style.color).toBe(1);
    expect(app.cascade.sheets.map((sheet) => sheet.origin)).toEqual([
      'framework',
      'theme',
      'app',
      'app',
      'theme',
    ]);
  });

  it('should add rather than replace once the app took its theme out of the cascade', async () => {
    const theme = parseTheme('.sigil-accent { color: green }');
    const { accent, app } = two({ theme });
    app.cascade.remove(theme);
    await until(() => expect(accent.style.color).toBe(6));

    // `setTheme()` owns the sheet it set, and that one is gone: this is an add
    app.setTheme('.sigil-accent { color: blue }');
    await until(() => expect(accent.style.color).toBe(4));
    app.setTheme(undefined);
    await until(() => expect(accent.style.color).toBe(6));
  });

  it('should leave a sheet the app swapped in itself to the app', async () => {
    const theme = parseTheme('.sigil-accent { color: green }');
    const { accent, app } = two({ theme });
    const mine = parseTheme('.sigil-accent { color: magenta }');
    app.cascade.replace(theme, mine);

    // not the sheet it set any more, so it neither replaces nor removes it
    app.setTheme('.sigil-accent { color: blue }');
    await frames();
    expect(app.cascade.sheets).toContain(mine);
    app.setTheme(undefined);
    await frames();
    expect(app.cascade.sheets).toContain(mine);
    expect(app.cascade.sheets.filter((sheet) => sheet.origin === 'theme')).toEqual([mine]);
    await until(() => expect(accent.style.color).toBe(5));
  });

  it('should refuse one stylesheet as both the theme and an app sheet', () => {
    const shared = parseTheme('.sigil-accent { color: green }');
    const term = createTestTerminal({ columns: 30, rows: 6 });
    expect(() =>
      runApp(() => text('x'), {
        detect: false,
        sheets: [shared],
        terminal: term.terminal,
        theme: shared,
      })
    ).toThrow(/same stylesheet/);
    expect(term.screen.alternate).toBe(false);

    // and the same from the other side: a sheet the cascade already holds
    const { app } = two({ sheets: [shared] });
    expect(() => app.setTheme(shared)).toThrow(/already holds/);
    expect(app.cascade.sheets.filter((sheet) => sheet === shared)).toHaveLength(1);
  });

  it('should answer for a refused app with the refusal, whatever cascade it was given', async () => {
    const term = createTestTerminal({ isTTY: false });
    const app = runApp(() => text('x'), { cascade: new Cascade(), terminal: term.terminal });
    expect(await app.exited).toBe(1);
    expect(() => app.setTheme('.sigil-accent { color: red }')).toThrow(/refused/);
    expect(() => app.setTheme('.sigil-accent { color: red }')).not.toThrow(/cascade option/);
  });

  it('should do nothing for the sheet that is already the theme', () => {
    const { app } = two();
    const theme = parseTheme('.sigil-accent { color: green }');
    app.setTheme(theme);
    let told = 0;
    app.cascade.onChange(() => told++);

    app.setTheme(theme);
    app.setTheme(theme);
    expect(told).toBe(0);
    expect(app.cascade.sheets.filter((sheet) => sheet === theme)).toHaveLength(1);
  });

  it('should say to use cascade.replace() where the app was given a cascade of its own', () => {
    const cascade = new Cascade([parseTheme('.sigil-accent { color: green }')]);
    const { app } = start(() => text('x'), { cascade });

    expect(app.cascade).toBe(cascade);
    expect(() => app.setTheme('.sigil-accent { color: red }')).toThrow(/cascade\.replace\(/);
    expect(() => app.setTheme(undefined)).toThrow(/cascade option/);
    expect(cascade.sheets).toHaveLength(1);
  });

  it('should restyle a cascade the caller swapped itself, with no setTheme()', async () => {
    const old = parseTheme('.sigil-accent { color: green }');
    const cascade = new Cascade([old]);
    let accent: Element | undefined;
    const { app } = start(() => (accent = text('x', { class: 'sigil-accent' })), {
      cascade,
      colorLevel: 3,
      frameMs: 1,
    });
    expect(accent?.style.color).toBe(2);

    app.cascade.replace(old, parseTheme('.sigil-accent { color: blue }'));
    await until(() => expect(accent?.style.color).toBe(4));
  });

  it('should expose the cascade while the body runs, through useApp() too', () => {
    let seen: Cascade | undefined;
    const { app } = start(() => {
      seen = useApp().cascade;
      return text('x');
    });
    expect(seen).toBeDefined();
    expect(seen).toBe(app.cascade);
    // the runner's own: the framework's sheet first
    expect(app.cascade.sheets[0]?.origin).toBe('framework');
  });

  it('should refuse for an app that never started, as view does', async () => {
    const term = createTestTerminal({ isTTY: false });
    const app = runApp(() => text('x'), { terminal: term.terminal });
    expect(await app.exited).toBe(1);
    expect(() => app.cascade).toThrow(/refused/);
    expect(() => app.setTheme('.sigil-accent { color: red }')).toThrow(/refused/);
  });

  it('should stop restyling once the app has ended', async () => {
    const { accent, app } = two({ theme: '.sigil-accent { color: green }' });
    app.exit();
    await app.exited;

    app.setTheme('.sigil-accent { color: magenta }');
    await frames();
    expect(accent.style.color).toBe(2);
  });
});

describe('useApp()', () => {
  it('should type input as the router inside a body, and as possibly missing on what runApp() returns', () => {
    // SIG-1270: this is a compile-time test, and `pnpm check` is where it fails. A body only
    // runs in an app that started, so it has a router to read without a guard; the handle
    // `runApp()` returns is where a refusal to start shows, and it keeps the `undefined`
    let inside: InputRouter | undefined;
    const { app } = start(() => {
      const router: InputRouter = useApp().input;
      inside = router;
      return text('x');
    });
    // @ts-expect-error -- `undefined` is what a refused start leaves here
    const outside: InputRouter = app.input;
    expect(inside).toBe(outside);
  });

  it('should throw outside runApp(), where AppContext reads undefined', () => {
    expect(() => useApp()).toThrow(/outside runApp/);
    expect(useContext(AppContext)).toBeUndefined();
  });

  it('should throw SIGIL_APP_WITHOUT_INPUT when the app AppContext provides has no input', () => {
    // SIG-1385: `runApp()` never provides one, but `AppContext` is public
    const bare = { exit() {} } as unknown as App;
    expect(() => provideContext(AppContext, bare, () => useApp())).toThrow(
      /\[SIGIL_APP_WITHOUT_INPUT\].*no input router/
    );
    // and an app that has one is answered as it was
    const input = {} as InputRouter;
    const full = { exit() {}, input } as unknown as App;
    expect(provideContext(AppContext, full, () => useApp().input)).toBe(input);
  });
});
