import { renderToString, text } from '../../src/element/index.js';
import {
  createEffect,
  createResource,
  createRoot,
  Loading,
  onCleanup,
} from '../../src/renderer/index.js';
import { flush, State } from '../../src/signals/index.js';
import { ui } from '../../src/template/index.js';
import { type ComponentRef } from '../../src/template/ir.js';
import { jsx } from '../../src/template/runtime.js';
import { describe, expect, it } from 'vitest';

/** What the JSX transform is handed: a component, whose props the type checker has already seen. */
const component = Loading as unknown as ComponentRef;

interface Deferred<T> {
  readonly promise: Promise<T>;
  reject(error: unknown): void;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, reject, resolve };
}

async function settled(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
}

/** A loader whose every call waits for the test to answer it. */
function loader() {
  const calls: { answer: Deferred<string>; key: number }[] = [];
  return {
    calls,
    load: (key: number): Promise<string> => {
      const answer = deferred<string>();
      calls.push({ answer, key });
      return answer.promise;
    },
  };
}

/** What an element draws, over one line. */
const draw = (el: ReturnType<typeof text>): string =>
  renderToString(el, { colorLevel: 0, width: 30 });

/**
 * Builds the resource and the view under one owner and hands both back, so what a test does
 * stays inside the scope the load runs in.
 */
function mount(
  options: {
    error?: boolean;
    initial?: string;
    reload?: boolean;
    syntax?: 'jsx' | 'ui';
  } = {}
) {
  const key = new State(1);
  const { calls, load } = loader();
  const events: string[] = [];
  let dispose = (): void => {};
  const view = createRoot((stop) => {
    dispose = stop;
    const res = createResource(() => key.get(), load, { initial: options.initial });
    const children = (value: () => string | undefined) => {
      events.push('built');
      onCleanup(() => events.push('gone'));
      // read in an effect, which is how a branch kept across loads follows its value
      const el = text('');
      createEffect(() => {
        el.setText(`got ${value() ?? 'nothing'}`);
      });
      return el;
    };
    const fallback = () => text('loading');
    const error = options.error
      ? (err: () => unknown) => text(`failed ${(err() as Error).message}`)
      : undefined;
    if (options.syntax === 'ui') {
      return ui`<${Loading} resource=${res} fallback=${fallback} error=${error} reload=${options.reload}>${children}</>`;
    }
    return jsx(component, { children, error, fallback, reload: options.reload, resource: res });
  });
  return { calls, dispose, events, key, view };
}

describe.each(['jsx', 'ui'] as const)('Loading, from %s', (syntax) => {
  it('should draw the fallback until the first load lands, and the children after', async () => {
    const { calls, dispose, view } = mount({ syntax });
    expect(draw(view)).toBe('loading');
    calls[0]!.answer.resolve('A');
    await settled();
    flush();
    expect(draw(view)).toBe('got A');
    dispose();
  });

  it('should keep the children, and not rebuild them, while a later load is in flight', async () => {
    const { calls, dispose, events, key, view } = mount({ syntax });
    calls[0]!.answer.resolve('A');
    await settled();
    flush();
    key.set(2);
    flush();
    expect(calls).toHaveLength(2);
    expect(draw(view), 'the held value is still on screen').toBe('got A');
    expect(events).toStrictEqual(['built']);

    calls[1]!.answer.resolve('B');
    await settled();
    flush();
    expect(events).toStrictEqual(['built']);
    expect(draw(view), 'the same branch follows the new value').toBe('got B');
    dispose();
  });

  it('should draw the fallback again for each load when asked to reload', async () => {
    const { calls, dispose, events, key, view } = mount({ reload: true, syntax });
    calls[0]!.answer.resolve('A');
    await settled();
    flush();
    expect(draw(view)).toBe('got A');
    key.set(2);
    flush();
    expect(draw(view)).toBe('loading');
    expect(events).toStrictEqual(['built', 'gone']);
    calls[1]!.answer.resolve('B');
    await settled();
    flush();
    expect(draw(view)).toBe('got B');
    dispose();
  });

  it('should end the loading when the first load fails, and hand the children the error to read', async () => {
    const { calls, dispose, view } = mount({ syntax });
    calls[0]!.answer.reject(new Error('no route'));
    await settled();
    flush();
    expect(draw(view), 'a failure is an answer, and `latest()` is still the initial value').toBe(
      'got nothing'
    );
    dispose();
  });

  it('should draw the error branch while the resource holds an error', async () => {
    const { calls, dispose, key, view } = mount({ error: true, syntax });
    expect(draw(view)).toBe('loading');
    calls[0]!.answer.reject(new Error('no route'));
    await settled();
    flush();
    expect(draw(view)).toBe('failed no route');

    // held until the next load settles, so a retry in flight is still the error
    key.set(2);
    flush();
    expect(draw(view)).toBe('failed no route');
    calls[1]!.answer.resolve('B');
    await settled();
    flush();
    expect(draw(view)).toBe('got B');
    dispose();
  });

  it('should go from the children to the error and back, building only what it draws', async () => {
    const { calls, dispose, events, key, view } = mount({ error: true, syntax });
    calls[0]!.answer.resolve('A');
    await settled();
    flush();
    key.set(2);
    flush();
    calls[1]!.answer.reject(new Error('gone'));
    await settled();
    flush();
    expect(draw(view)).toBe('failed gone');
    key.set(3);
    flush();
    calls[2]!.answer.resolve('C');
    await settled();
    flush();
    expect(draw(view)).toBe('got C');
    expect(events).toStrictEqual(['built', 'gone', 'built']);
    dispose();
  });

  it('should draw the fallback, not the error, for a retry when it reloads', async () => {
    const { calls, dispose, key, view } = mount({ error: true, reload: true, syntax });
    calls[0]!.answer.reject(new Error('no route'));
    await settled();
    flush();
    expect(draw(view)).toBe('failed no route');
    key.set(2);
    flush();
    expect(draw(view)).toBe('loading');
    calls[1]!.answer.resolve('B');
    await settled();
    flush();
    expect(draw(view)).toBe('got B');
    dispose();
  });

  it('should count a load that answers undefined as an answer', async () => {
    const key = new State(1);
    const view = createRoot(() => {
      const res = createResource(
        () => key.get(),
        () => Promise.resolve(undefined)
      );
      const children = () => text('done');
      const fallback = () => text('loading');
      return syntax === 'ui'
        ? ui`<${Loading} resource=${res} fallback=${fallback}>${children}</>`
        : jsx(component, { children, fallback, resource: res });
    });
    expect(draw(view)).toBe('loading');
    await settled();
    flush();
    expect(draw(view)).toBe('done');
  });

  it('should dispose the branch it is showing with its owner', async () => {
    const { calls, dispose, events } = mount({ syntax });
    calls[0]!.answer.resolve('A');
    await settled();
    flush();
    dispose();
    expect(events).toStrictEqual(['built', 'gone']);
  });
});
