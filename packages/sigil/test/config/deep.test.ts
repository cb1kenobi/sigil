import {
  createConfig,
  createConfigSync,
  json,
  object,
  type ConfigStore,
} from '../../src/config/index.js';
import { diffMerged } from '../../src/config/watch.js';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// the diff, so that one test can have it run out of stack
vi.mock('../../src/config/watch.js', async (original) => {
  const real = await original<typeof import('../../src/config/watch.js')>();
  return { ...real, diffMerged: vi.fn(real.diffMerged) };
});

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sigil-deep-'));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  rmSync(root, { force: true, recursive: true });
});

// far past any stack, so that the machine's does not decide the test. Never
// compared or printed, which would overflow in the test itself
const DEEP = `${'{"a":'.repeat(100_000)}1${'}'.repeat(100_000)}`;

const deep = (): object => {
  let value: object = { a: 1 };
  for (let i = 0; i < 100_000; i++) {
    value = { a: value };
  }
  return value;
};

/** A config file under the scratch root. */
function file(contents: string): string {
  const path = join(root, 'c.json');
  writeFileSync(path, contents);
  return path;
}

const overflow = (): never => {
  throw new RangeError('Maximum call stack size exceeded');
};

const named = (path: string): string => `Failed to read ${path}: it is nested too deeply`;

describe('a deeply nested layer threw a bare RangeError (SIG-1534)', () => {
  it('should name the file, from createConfig() and createConfigSync()', async () => {
    const path = file(DEEP);
    const layers = [{ name: 'u', store: json(path) }];

    await expect(createConfig({ layers })).rejects.toThrow(named(path));
    expect(() => createConfigSync({ layers })).toThrow(named(path));
  });

  it('should name the layer where there is no file', async () => {
    const layers = [{ name: 'built', store: object(deep()) }];
    const refusal = 'Failed to read the config layer "built": it is nested too deeply';

    await expect(createConfig({ layers })).rejects.toThrow(refusal);
    expect(() => createConfigSync({ layers })).toThrow(refusal);
  });

  it('should name the layer where its store runs out of stack reading', async () => {
    const store: ConfigStore = {
      format: 'x',
      read: async () => overflow(),
      readSync: overflow,
    };
    const layers = [{ name: 'remote', store }];
    const refusal = 'Failed to read the config layer "remote": it is nested too deeply';

    await expect(createConfig({ layers })).rejects.toThrow(refusal);
    expect(() => createConfigSync({ layers })).toThrow(refusal);
  });

  it('should leave any other error as it was', async () => {
    const thrown = new RangeError('Invalid array length');
    const store: ConfigStore = {
      format: 'x',
      read: () => Promise.reject(thrown),
      readSync: () => {
        throw thrown;
      },
    };
    const layers = [{ name: 'u', store }];

    await expect(createConfig({ layers })).rejects.toBe(thrown);
    expect(() => createConfigSync({ layers })).toThrow(thrown);
  });

  it('should name the deepest layer where the merge runs out of stack', () => {
    // the merge and the freeze recurse too, and which of the walks a value
    // runs out in is the runtime's business, so the freeze is made to
    vi.spyOn(Object, 'freeze').mockImplementationOnce(overflow);
    const low = file('{"a": {"b": {"c": 1}}}');
    const layers = [
      { name: 'high', store: object({ a: 1 }) },
      { name: 'low', store: json(low) },
    ];

    expect(() => createConfigSync({ layers })).toThrow(named(low));
  });

  it('should leave the overflow as it was where there is no layer to name', () => {
    vi.spyOn(Object, 'freeze').mockImplementationOnce(overflow);

    expect(() => createConfigSync()).toThrow(RangeError);
  });

  it('should name the file from a save that reads it again', async () => {
    const path = file('{"a": 1}');
    const config = createConfigSync({ layers: [{ name: 'u', store: json(path) }] });
    config.set('b', 2);
    writeFileSync(path, DEEP);

    expect(() => config.saveSync()).toThrow(named(path));
    await expect(config.save()).rejects.toThrow(named(path));
  });

  it('should name the layer where a store runs out of stack on a later read', async () => {
    let reads = 0;
    const later = (): { value: object } => (reads++ === 0 ? { value: { a: 1 } } : overflow());
    const store = {
      ...object({ a: 1 }),
      read: async () => later(),
      readSync: later,
    };
    const errors: Error[] = [];
    let changed = (): void => {};
    vi.useFakeTimers();
    const config = createConfigSync({
      layers: [{ name: 'u', store: { ...store, source: 'remote' } }],
      watch: {
        onError: (e) => errors.push(e as Error),
        source: (_path, onEvent) => {
          changed = () => onEvent();
          return () => {};
        },
      },
    });
    config.watch(() => {});
    const refusal = named('remote');

    changed();
    vi.advanceTimersByTime(1000);
    expect(errors.map((e) => e.message)).toEqual([refusal]);

    config.set('b', 2);
    expect(() => config.saveSync()).toThrow(refusal);
    await expect(config.save()).rejects.toThrow(refusal);
  });

  /** A watched config over one file, its source fired by hand. */
  function watched() {
    vi.useFakeTimers();
    const path = file('{"a": 1}');
    let changed = (): void => {};
    const errors: Error[] = [];
    const config = createConfigSync({
      layers: [{ name: 'u', store: json(path) }],
      watch: {
        onError: (e) => errors.push(e as Error),
        source: (_path, onEvent) => {
          changed = () => onEvent();
          return () => {};
        },
      },
    });
    const seen: unknown[] = [];
    config.watch(() => seen.push(config.get('a')));
    const reload = (): void => {
      changed();
      // the debounce, and the retry a failed read gets
      vi.advanceTimersByTime(1000);
    };
    return { config, errors, path, reload, seen };
  }

  it('should report a reload of a file that became too deep, and keep the value', () => {
    const { config, errors, path, reload, seen } = watched();
    writeFileSync(path, DEEP);
    reload();

    expect(errors.map((e) => e.message)).toEqual([named(path)]);
    expect(config.get('a')).toBe(1);
    expect(seen).toEqual([]);
  });

  it('should keep the value where only the merge of a reload runs out', () => {
    const { config, errors, path, reload, seen } = watched();
    writeFileSync(path, '{"a": {"b": 2}}');
    const freeze = vi.spyOn(Object, 'freeze').mockImplementation(overflow);
    reload();
    freeze.mockRestore();

    expect(errors.map((e) => e.message)).toEqual([named(path)]);
    expect(config.get('a')).toBe(1);
    expect(seen).toEqual([]);

    reload();
    expect(seen).toEqual([{ b: 2 }]);
  });

  it('should report a diff that runs out of stack, out of the timer', () => {
    // the diff recurses in a timer's callback, where a throw ends the process
    const { config, errors, path, reload, seen } = watched();
    writeFileSync(path, '{"a": 2}');
    vi.mocked(diffMerged).mockImplementationOnce(overflow);
    reload();

    expect(errors.map((e) => e.message)).toEqual([named(path)]);
    expect(config.get('a')).toBe(2);
    expect(seen).toEqual([]);
  });
});
