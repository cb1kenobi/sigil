import type { WatchSource } from '../../src/config/index.js';
import { watch as fsWatch } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * What a `WatchSource` may and may not be written as, checked by the compiler.
 *
 * `onEvent` takes an optional `recheck` that is honoured only when it is exactly
 * `true` (SIG-1312), so a source that hands `onEvent` straight to `fs.watch`,
 * whose listener is called with `('change', name)`, would deliver an argument
 * that means nothing. It no longer type-checks, and the `@ts-expect-error` below
 * is what keeps that so: the break was a side effect of the signature until
 * SIG-1319 pinned it, and a later edit that loosened `onEvent` to take anything
 * would have let the pass-through back in with every test still green. `pnpm
 * type-check` covers the test tree, so a line that stops erroring fails the
 * build as surely as one that starts.
 *
 * The runtime half -- that an argument which is not `true` is an ordinary event
 * -- is `should take anything but \`true\` for an event` in `watch.test.ts`.
 */
describe('a WatchSource handing its listener to fs.watch', () => {
  it('should be written as a wrapper, because fs.watch calls its listener with arguments', () => {
    const wrapped: WatchSource = (path, onEvent) => {
      const watcher = fsWatch(path, () => onEvent());
      return () => watcher.close();
    };

    const passThrough: WatchSource = (path, onEvent) => {
      // @ts-expect-error `onEvent` is `(recheck?: boolean) => void` and `fs.watch`'s listener takes `('rename' | 'change', filename)`
      const watcher = fsWatch(path, onEvent);
      return () => watcher.close();
    };

    expect(typeof wrapped).toBe('function');
    expect(typeof passThrough).toBe('function');
  });
});
