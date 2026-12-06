import { box, type Element, text } from '../../src/element/index.js';
import { runApp, useApp } from '../../src/renderer/app.js';
import { createEffect, createRoot, onCleanup, render } from '../../src/renderer/index.js';
import { flush, State } from '../../src/signals/index.js';
import { ui } from '../../src/template/index.js';
import { jsx } from '../../src/template/runtime.js';
import { createTestTerminal } from '../../src/testing/index.js';
import { describe, expect, it } from 'vitest';

/**
 * The owner path a coded error carries (SIG-902): `in <Outer> > <Inner> > effect`,
 * between the sentence and the link. See "The owner path on a coded diagnostic" in
 * `src/renderer/AGENTS.md`.
 */

/** What `fn` threw. */
function thrown(fn: () => unknown): Error {
  try {
    fn();
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
}

/** The `in ...` line of a message, or `undefined` where it has none. */
function pathOf(error: Error): string | undefined {
  return error.message.split('\n').find((line) => line.startsWith('in '));
}

/** A refused effect, which is the coded error that is raised inside an effect body. */
const refused = (): void => {
  createEffect((async () => {}) as never);
};

describe('the owner path on a coded error', () => {
  it('should name each component, outermost first, and end at the effect, through the ui tag', () => {
    const Inner = (): Element => {
      refused();
      return box();
    };
    const Outer = (): Element => ui`<box><${Inner} /></box>`;

    const error = thrown(() => createRoot(() => ui`<${Outer} />`));

    expect(error.message).toContain('[SIGIL_ASYNC_EFFECT]');
    expect(pathOf(error)).toBe('in <Outer> > <Inner> > effect');
    // between the sentence and the link, where a reader looks for it
    expect(error.message.split('\n').map((line) => line.slice(0, 4))).toEqual([
      '[SIG',
      'in <',
      'See ',
    ]);
  });

  it('should name each component through the JSX runtime too', () => {
    const Leaf = (): Element => {
      refused();
      return box();
    };
    const Branch = (): Element => jsx(Leaf, {}) as Element;
    const Trunk = (): Element => jsx(Branch, {}) as Element;

    expect(pathOf(thrown(() => createRoot(() => jsx(Trunk, {}))))).toBe(
      'in <Trunk> > <Branch> > <Leaf> > effect'
    );
  });

  it('should end at the component where no effect is running', () => {
    const Inner = (): Element => {
      useApp();
      return box();
    };
    const Outer = (): Element => ui`<${Inner} />`;

    const error = thrown(() => createRoot(() => ui`<${Outer} />`));

    expect(error.message).toContain('[SIGIL_USE_APP_OUTSIDE_APP]');
    expect(pathOf(error)).toBe('in <Outer> > <Inner>');
  });

  it('should show an unnamed component as <anonymous>', () => {
    const anonymous = (() => (): Element => {
      useApp();
      return box();
    })();
    expect(anonymous.name).toBe('');

    expect(pathOf(thrown(() => createRoot(() => ui`<${anonymous} />`)))).toBe('in <anonymous>');
  });

  it('should escape a name the app chose, so it cannot forge a line or move the cursor', () => {
    const Evil = (): Element => {
      useApp();
      return box();
    };
    Object.defineProperty(Evil, 'name', {
      value: `A\u001b]0;pwned\u0007\nSee elsewhere ${String.fromCharCode(0x202e)}`,
    });

    const error = thrown(() => createRoot(() => ui`<${Evil} />`));

    expect(error.message.replaceAll('\n', '')).not.toMatch(/[\p{Cc}\p{Cf}]/u);
    expect(pathOf(error)).toBe('in <A\\x1B]0;pwned\\x07\\x0ASee elsewhere \\u{202E}>');
    // one line of its own: the name's newline did not start another
    expect(error.message.split('\n')).toHaveLength(3);
  });

  it('should add no line outside any owner', () => {
    const error = thrown(() => useApp());

    expect(pathOf(error)).toBeUndefined();
    expect(error.message.split('\n')).toHaveLength(2);
    expect(error.message.split('\n')[1]).toMatch(/^See /u);
  });

  it('should add no line under an owner that names no component and runs no effect', () => {
    expect(pathOf(thrown(() => createRoot(() => useApp())))).toBeUndefined();
  });

  it('should say `in effect` for an effect under a root that names no component', () => {
    expect(pathOf(thrown(() => createRoot(refused)))).toBe('in effect');
  });

  it('should add no line to a bare effect, which has no owner', () => {
    expect(pathOf(thrown(refused))).toBeUndefined();
  });

  it('should leave out the outermost components of a very deep path', () => {
    const levels: string[] = [];
    const deep = (n: number): Element => {
      if (n === 0) {
        useApp();
        return box();
      }
      const Level = Object.defineProperty((): Element => deep(n - 1), 'name', {
        value: `L${n}`,
      });
      levels.push(`<L${n}>`);
      return jsx(Level, {}) as Element;
    };

    const path = pathOf(thrown(() => createRoot(() => deep(30))));

    // the nearest twelve, nearest last, and a mark where the rest were
    expect(path).toBe(`in ... > ${levels.slice(-12).join(' > ')}`);
  });

  it('should name the app, and not the wrapper runApp() puts around it', () => {
    function MyApp(): Element {
      refused();
      return text('x');
    }
    const { terminal } = createTestTerminal({ columns: 30, rows: 6 });

    const error = thrown(() => runApp(MyApp, { detect: false, terminal }));

    expect(pathOf(error)).toBe('in <MyApp> > effect');
  });

  it('should start at the first named component under render(() => ...), not at <anonymous>', () => {
    const Bad = (): Element => {
      useApp();
      return box();
    };
    const App = (): Element => ui`<box><${Bad} /></box>`;
    const { terminal } = createTestTerminal({ columns: 30, rows: 6 });

    expect(pathOf(thrown(() => render(() => ui`<${App} />`, { terminal })))).toBe(
      'in <App> > <Bad>'
    );
    // a named root function is the root's own name
    expect(pathOf(thrown(() => render(App, { terminal })))).toBe('in <App> > <Bad>');
  });
});

describe('a component owner', () => {
  it('should run what the component registered when the tree is disposed', () => {
    const ran: string[] = [];
    const Child = (): Element => {
      onCleanup(() => ran.push('child'));
      return box();
    };
    const Parent = (): Element => {
      onCleanup(() => ran.push('parent'));
      return ui`<${Child} />`;
    };

    createRoot((dispose) => {
      void ui`<${Parent} />`;
      expect(ran).toEqual([]);
      dispose();
    });

    expect(ran.toSorted()).toEqual(['child', 'parent']);
  });

  it('should be disposed when the effect that built it runs again, not left behind', () => {
    const tick = new State(0);
    const ran: number[] = [];
    const Row = (): Element => {
      const at = tick.get();
      onCleanup(() => ran.push(at));
      return box();
    };

    createRoot((dispose) => {
      createEffect(() => {
        void ui`<${Row} />`;
      });
      expect(ran).toEqual([]);
      tick.set(1);
      // now, rather than on the scheduler's microtask
      flush();
      // the first run's component went with that run
      expect(ran).toEqual([0]);
      dispose();
    });

    // and the second run's went with the root, each exactly once
    expect(ran).toEqual([0, 1]);
  });
});
