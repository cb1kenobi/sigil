import { box, type Element } from '../../src/element/index.js';
import { runApp } from '../../src/renderer/app.js';
import {
  createEffect,
  createResource,
  createRoot,
  onMount,
  render,
  runWithOwner,
  getOwner,
} from '../../src/renderer/index.js';
import { effect, flush, resource, State, unowned } from '../../src/signals/index.js';
import { ui } from '../../src/template/index.js';
import { jsx } from '../../src/template/runtime.js';
import { createTestTerminal } from '../../src/testing/index.js';
import { describe, expect, it } from 'vitest';

/**
 * A bare `effect()` or `resource()` made while a component body runs is refused
 * (SIG-1382). See "A bare `effect()` or `resource()` called while a component body
 * runs throws" in `src/signals/AGENTS.md`.
 */

/** What `fn` threw, or `undefined` for a call that did not. */
function thrown(fn: () => unknown): (Error & { code?: string }) | undefined {
  try {
    fn();
  } catch (error) {
    return error as Error;
  }
  return undefined;
}

/** Builds `body` as a component, the way the `ui` tag does. */
function inComponent(body: () => void): void {
  const Component = (): Element => {
    body();
    return box();
  };
  createRoot(() => jsx(Component, {}));
}

describe('a bare effect() or resource() in a component body', () => {
  it('should throw SIGIL_BARE_EFFECT_IN_COMPONENT from effect(), naming the fix', () => {
    const error = thrown(() => inComponent(() => effect(() => {})));

    expect(error?.code).toBe('SIGIL_BARE_EFFECT_IN_COMPONENT');
    expect(error?.message).toContain('[SIGIL_BARE_EFFECT_IN_COMPONENT] A bare effect()');
    expect(error?.message).toContain('createEffect()');
    expect(error?.message).toContain('unowned()');
    expect(error?.message).toContain('in <Component>');
  });

  it('should throw the same code from resource(), naming createResource()', () => {
    const error = thrown(() =>
      inComponent(() =>
        resource(
          () => 1,
          () => 2
        )
      )
    );

    expect(error?.code).toBe('SIGIL_BARE_EFFECT_IN_COMPONENT');
    expect(error?.message).toContain('A bare resource()');
    expect(error?.message).toContain('createResource()');
  });

  it('should throw in the root function of render(), which is a component body too', () => {
    const { terminal } = createTestTerminal({ columns: 20, rows: 4 });

    const error = thrown(() => render(() => (effect(() => {}), box()), { terminal }));

    expect(error?.code).toBe('SIGIL_BARE_EFFECT_IN_COMPONENT');
  });

  it('should throw in the root component of runApp(), which provideContext() wraps', () => {
    const { terminal } = createTestTerminal({ columns: 20, rows: 4 });

    const error = thrown(() =>
      runApp(() => (effect(() => {}), box()), { detect: false, terminal })
    );

    expect(error?.code).toBe('SIGIL_BARE_EFFECT_IN_COMPONENT');
  });

  it('should still throw after a createEffect() ran in the same body, so its body restored the mark', () => {
    const error = thrown(() =>
      inComponent(() => {
        createEffect(() => {});
        effect(() => {});
      })
    );

    expect(error?.code).toBe('SIGIL_BARE_EFFECT_IN_COMPONENT');
  });

  it('should throw in a component the ui tag built inside another', () => {
    const Inner = (): Element => (effect(() => {}), box());
    const Outer = (): Element => ui`<box><${Inner} /></box>`;

    const error = thrown(() => createRoot(() => ui`<${Outer} />`));

    expect(error?.code).toBe('SIGIL_BARE_EFFECT_IN_COMPONENT');
    expect(error?.message).toContain('in <Outer> > <Inner>');
  });

  it('should leave the layer usable after the refusal', () => {
    expect(thrown(() => inComponent(() => effect(() => {})))).toBeDefined();

    const seen: number[] = [];
    const count = new State(1);
    const stop = effect(() => void seen.push(count.get()));
    stop();

    expect(seen).toEqual([1]);
  });
});

describe('what is not a component body', () => {
  it('should not throw for a bare effect() or resource() outside any component', () => {
    const seen: number[] = [];
    const stop = effect(() => void seen.push(1));
    const loaded = resource(
      () => 1,
      (key) => key
    );

    expect(seen).toEqual([1]);
    stop();
    loaded.dispose();
  });

  it('should not throw in a createRoot() callback, which is not a component', () => {
    createRoot((dispose) => {
      effect(() => {})();
      dispose();
    });
  });

  it('should not throw in a component called with no owner, where there is no tree to outlive', () => {
    const stops: (() => void)[] = [];
    const Component = (): Element => (stops.push(effect(() => {})), box());

    expect(thrown(() => ui`<${Component} />`)).toBeUndefined();
    for (const stop of stops) {
      stop();
    }
  });

  it('should not throw in the body of an effect a component made, on its first run or a later one', () => {
    const tick = new State(0);
    const stops: (() => void)[] = [];
    const errors: unknown[] = [];
    inComponent(() => {
      createEffect(() => {
        try {
          // a child of this effect: ended when this one runs again
          stops.push(effect(() => void tick.get()));
        } catch (error) {
          errors.push(error);
        }
        tick.get();
      });
    });

    tick.set(1);
    flush();

    expect(errors).toEqual([]);
    expect(stops).toHaveLength(2);
  });

  it('should not throw in a callback that runs after the body returned', () => {
    const stops: (() => void)[] = [];
    const errors: unknown[] = [];
    const { terminal } = createTestTerminal({ columns: 20, rows: 4 });
    const view = render(
      () => {
        onMount(() => {
          try {
            stops.push(effect(() => {}));
          } catch (error) {
            errors.push(error);
          }
        });
        return box();
      },
      { terminal }
    );

    expect(errors).toEqual([]);
    expect(stops).toHaveLength(1);
    stops[0]!();
    view.dispose();
  });
});

describe('the ways out of the refusal', () => {
  it('should not throw under unowned(), and hand back an effect the caller ends', () => {
    const seen: number[] = [];
    const count = new State(1);
    let stop: (() => void) | undefined;

    inComponent(() => {
      stop = unowned(() => effect(() => void seen.push(count.get())));
    });

    count.set(2);
    flush();
    stop?.();
    count.set(3);
    flush();

    expect(seen).toEqual([1, 2]);
  });

  it('should refuse again once unowned() has returned', () => {
    const error = thrown(() =>
      inComponent(() => {
        unowned(() => effect(() => {}))();
        effect(() => {});
      })
    );

    expect(error?.code).toBe('SIGIL_BARE_EFFECT_IN_COMPONENT');
  });

  it('should not throw under runWithOwner(), which detaches the same way', () => {
    const stops: (() => void)[] = [];
    inComponent(() => {
      const owner = getOwner();
      runWithOwner(owner, () => stops.push(effect(() => {})));
    });

    expect(stops).toHaveLength(1);
    stops[0]!();
  });

  it('should not throw for createEffect() or createResource(), the owned forms', () => {
    inComponent(() => {
      createEffect(() => {});
      createResource(
        () => 1,
        (key) => key
      );
    });
  });

  it('should not throw for a resource() that brings its own effect', () => {
    inComponent(() => {
      resource(
        () => 1,
        (key) => key,
        { effect: createEffect }
      );
    });
  });
});
