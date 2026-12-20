import type { WatchSource } from '../../src/config/index.js';
import { EventEmitter } from 'node:events';
import { watch as fsWatch } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * What a `WatchSource` may be written as, checked by the compiler.
 *
 * `onEvent` took no argument before SIG-1312 gave it an optional `recheck`, and a
 * source written then could hand it straight to `fs.watch` or to an emitter's
 * `change` listener, which call it with `('change', name)` or a path. The argument
 * is `unknown` so that such a source still compiles: only an argument that is
 * exactly `true` asks for a re-read, so whatever those listeners are called with
 * is an ordinary event. A parameter narrowed to `boolean` refuses both under
 * `strictFunctionTypes` with TS2345, which is the break this file is here to stop.
 * `pnpm type-check` covers the test tree, so a narrowed type fails the build.
 *
 * The runtime half -- that an argument which is not `true` is an ordinary event
 * -- is `should take anything but \`true\` for an event` in `watch.test.ts`.
 */
describe('a WatchSource written against the earlier onEvent', () => {
  it('should compile handing onEvent straight to fs.watch or an emitter', () => {
    const passThrough: WatchSource = (path, onEvent) => {
      const watcher = fsWatch(path, onEvent);
      return () => watcher.close();
    };

    const emitter = new EventEmitter<{ change: [path: string] }>();
    const fromEmitter: WatchSource = (_path, onEvent) => {
      emitter.on('change', onEvent);
      return () => emitter.off('change', onEvent);
    };

    const wrapped: WatchSource = (path, onEvent) => {
      const watcher = fsWatch(path, () => onEvent());
      return () => watcher.close();
    };

    expect([passThrough, fromEmitter, wrapped].every((s) => typeof s === 'function')).toBe(true);
  });
});
