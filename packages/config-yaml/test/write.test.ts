import { yaml } from '../src/index.js';
import { editsFor } from '../src/write.js';
import { absent, file, read } from './helpers.js';
import { createConfigSync } from '@ttylabs/sigil/config';
import { describe, expect, it } from 'vitest';
import { Alias } from 'yaml';

/**
 * The widest argument list `Array.prototype.push` is called with while `run` runs,
 * which is the size of a spread into it: `push(...edits)` is every edit at once.
 *
 * Narrower than `observeArrays()` in `packages/sigil/test/`, which counts every method
 * a spread feeds, because that file is outside this package's `rootDir` and a test here
 * cannot import it; `editsFor()` appends with `push()` and nothing else.
 */
function widestPush<T>(run: () => T): { result: T; widest: number } {
  const original = Array.prototype.push;
  let widest = 0;
  Array.prototype.push = function (this: unknown[], ...items: unknown[]): number {
    widest = Math.max(widest, items.length);
    return original.apply(this, items);
  };
  try {
    return { result: run(), widest };
  } finally {
    Array.prototype.push = original;
  }
}

describe('writing a value back', () => {
  /** A config over one YAML layer. */
  const over = (path: string) => createConfigSync({ layers: [{ name: 'u', store: yaml(path) }] });

  describe('the acceptance test: one key set, every other byte identical', () => {
    it('should keep the comments, the anchors, the quoting and the indentation', () => {
      const source = `# the app's settings
server:
  # where to listen
  port: 8080
  host: example.com
  tls: true
defaults: &d
  retries: 3
staging:
  <<: *d
  host: staging.example.com
plugins:
  - a
  - b
motd: |
  line one
  line two
quoted: 'single'
flow: {x: 1, y: 2}
`;
      const path = file(source);
      const config = over(path);
      config.set('server.port', 9090);
      config.saveSync();

      expect(read(path)).toBe(source.replace('8080', '9090'));
    });

    it('should keep a four-space document four-space', () => {
      const source = 'server:\n    port: 8080\n    host: h\n';
      const path = file(source);
      const config = over(path);
      config.set('server.host', 'other');
      config.saveSync();

      expect(read(path)).toBe(source.replace('h\n', 'other\n'));
    });

    it('should keep CRLF, a byte order mark and a trailing blank line', () => {
      const source = '\uFEFFserver:\r\n  port: 8080\r\n\r\n';
      const path = file(source);
      const config = over(path);
      config.set('server.port', 9090);
      config.saveSync();

      expect(read(path)).toBe('\uFEFFserver:\r\n  port: 9090\r\n\r\n');
    });

    it('should keep a file with no final newline without one', () => {
      const path = file('a: 1');
      const config = over(path);
      config.set('a', 2);
      config.saveSync();

      expect(read(path)).toBe('a: 2');
    });
  });

  describe('the diff, which is why anything survives at all', () => {
    it('should emit nothing where nothing differs', () => {
      expect(editsFor({ a: 1, b: { c: 2 } }, { a: 1, b: { c: 2 } })).toStrictEqual([]);
    });

    it('should emit one edit per differing leaf', () => {
      expect(editsFor({ a: 1, b: { c: 2, d: 3 } }, { a: 1, b: { c: 9, d: 3 } })).toStrictEqual([
        { at: ['b', 'c'], drop: false, value: 9 },
      ]);
    });

    it('should emit a removal for a key the target does not have', () => {
      expect(editsFor({ a: 1, b: 2 }, { a: 1 })).toStrictEqual([{ at: ['b'], drop: true }]);
    });

    it('should emit one edit for a subtree whose kind changed', () => {
      // rather than one per leaf under it, which is what keeps no edit a prefix
      // of another and so makes the order not matter
      expect(editsFor({ a: { b: 1 } }, { a: 2 })).toStrictEqual([
        { at: ['a'], drop: false, value: 2 },
      ]);
    });

    it('should diff a sequence by index, which is what keeps a comment on an untouched item', () => {
      expect(editsFor({ a: [1, 2, 3] }, { a: [1, 9, 3] })).toStrictEqual([
        { at: ['a', '1'], drop: false, value: 9 },
      ]);
    });

    it('should drop a shortened sequence from the tail first', () => {
      // so that a shorter target does not renumber under the sets that follow
      expect(editsFor({ a: [1, 2, 3] }, { a: [1] })).toStrictEqual([
        { at: ['a', '2'], drop: true },
        { at: ['a', '1'], drop: true },
      ]);
    });

    it('should diff a list of changed elements without spreading its edits, which threw', () => {
      // each level returned its own list and its parent spread it into `push()`,
      // which puts every edit on the call stack as an argument: an app's main
      // thread threw past about 124,000, and this file runs in a worker whose stack
      // is four times as large. A million of them cost 252 ms on a laptop, which is
      // under three times of headroom on a Windows runner, so what is asserted is the
      // widest argument list an array method was called with (SIG-861): one edit at a
      // time here, and the whole list for a spread. What it does not see is a spread
      // into anything but `push()`
      const n = 20_000;
      const { result: edits, widest } = widestPush(() =>
        editsFor(
          { a: { list: Array.from({ length: n }, () => 0) } },
          { a: { list: Array.from({ length: n }, () => 1) } }
        )
      );
      // more than nothing, or a wrapper that saw no call would pass
      expect(widest).toBeGreaterThan(0);
      expect(widest).toBeLessThan(100);
      expect(edits).toHaveLength(n);
      expect(edits[0]).toStrictEqual({ at: ['a', 'list', '0'], drop: false, value: 1 });
      expect(edits[n - 1]).toStrictEqual({
        at: ['a', 'list', String(n - 1)],
        drop: false,
        value: 1,
      });
    });

    it('should append to a sequence rather than rewriting it', () => {
      expect(editsFor({ a: [1] }, { a: [1, 2] })).toStrictEqual([
        { at: ['a', '1'], drop: false, value: 2 },
      ]);
    });

    it('should keep a comment on a sequence item nothing touched', () => {
      // through the whole list rather than `set('plugins.1', ...)`, which is
      // **core's** rule rather than this store's: a dotted path addresses object
      // keys, so `writePath()` refuses a non-object ancestor and the array
      // methods are how a list is changed. The diff is what makes replacing the
      // whole list touch one item
      const source = 'plugins:\n  - a # first\n  - b # second\n';
      const path = file(source);
      const config = over(path);
      config.set('plugins', ['a', 'z']);
      config.saveSync();

      expect(read(path)).toBe('plugins:\n  - a # first\n  - z # second\n');
    });

    it('should append through push rather than rewriting the list', () => {
      const source = 'plugins:\n  - a # first\n';
      const path = file(source);
      const config = over(path);
      config.push('plugins', 'b');
      config.saveSync();

      expect(read(path)).toBe('plugins:\n  - a # first\n  - b\n');
    });
  });

  describe('the paths a write refuses', () => {
    it('should refuse a write through an alias, which setIn throws an internal error about', () => {
      // measured: `setIn(['c','p'], 9)` over `c: *b` raises
      // `Expected YAML collection at c. Remaining path: p`, which names neither
      // the file nor anything a user can act on
      const path = file('base: &b\n  p: 1\nc: *b\n');
      const config = over(path);
      config.set('c.p', 9);

      expect(() => config.saveSync()).toThrow(/"c" is an alias, on line 3/);
      // and the file is untouched, because the render happens before the write
      expect(read(path)).toBe('base: &b\n  p: 1\nc: *b\n');
    });

    it('should refuse replacing an alias, which would drop the reference', () => {
      const path = file('a: &x 1\nb: *x\n');
      const config = over(path);
      config.set('b', 2);

      expect(() => config.saveSync()).toThrow(/"b" is an alias, on line 2/);
    });

    it('should refuse a write at or under an aliased anchor', () => {
      // writing `base.p` moves `c.p` as well -- a path the write never claimed
      // -- so the document would no longer hold the value it was handed
      const path = file('base: &b\n  p: 1\nc:\n  <<: *b\n');
      const config = over(path);
      config.set('base.p', 9);

      expect(() => config.saveSync()).toThrow(/"base" carries an anchor another node aliases/);
    });

    it('should refuse deleting an aliased anchor, which leaves the document unserializable', () => {
      // measured: `deleteIn(['a'])` over `a: &x 1\nb: *x` leaves a document
      // whose `toString()` throws `Unresolved alias`, so the file cannot be
      // written at all
      const path = file('a: &x 1\nb: *x\n');
      const config = over(path);
      config.delete('a');

      expect(() => config.saveSync()).toThrow(/carries an anchor another node aliases/);
    });

    it('should refuse removing a key a map takes from a merge', () => {
      // measured: `deleteIn(['c','p'])` answers **false** and changes nothing,
      // so the value still reads 1 after a `delete()` said it was gone. Silent,
      // which is the worst of the three
      const path = file('base: &b\n  p: 1\nc:\n  <<: *b\n  q: 2\n');
      const config = over(path);
      config.delete('c.p');

      expect(() => config.saveSync()).toThrow(/comes from the merge key on line 4/);
    });

    it('should allow setting a key a map takes from a merge, which shadows it', () => {
      // the one place this differs from the three above: `yaml` writes the key
      // into the map, the anchor is untouched, and a re-read answers exactly
      // what was written. Shadowing is the only way to make that path hold that
      // value without editing an anchor every map that merges it also reads
      const path = file('base: &b\n  p: 1\nc:\n  <<: *b\n  q: 2\n');
      const config = over(path);
      config.set('c.p', 99);
      config.saveSync();

      expect(read(path)).toBe('base: &b\n  p: 1\nc:\n  <<: *b\n  q: 2\n  p: 99\n');
      // the value really is what was asked for, and `base` really is untouched
      expect(yaml(path).readSync().value).toStrictEqual({
        base: { p: 1 },
        c: { p: 99, q: 2 },
      });
    });

    it('should find an alias inside a sequence, which fences the anchor it names', () => {
      // the alias walk descends a sequence as well as a mapping: without that,
      // `*b` inside a list is not found, `&b` is not in the aliased set, and a
      // write to `base.p` is allowed -- which moves `list.0.p`, a path the
      // write never claimed
      const path = file('base: &b\n  p: 1\nlist:\n  - *b\n');
      const config = over(path);
      config.set('base.p', 9);

      expect(() => config.saveSync()).toThrow(/"base" carries an anchor another node aliases/);
    });

    it('should refuse dropping an ancestor that holds an aliased anchor', () => {
      // the fences check **prefixes** of the edit path and the exact path, and
      // `editsFor()` emits a drop or a kind-changing replacement of a whole
      // subtree as one edit at the ancestor -- so the anchor buried inside it
      // was never consulted and `yaml` threw its own `Unresolved alias`, with
      // neither the file nor the path in it, which is exactly the message
      // these refusals exist to replace
      //
      // The last four are a **kind** change, which is the shape a review round
      // measured going straight through: `editsFor()` descends only where the
      // two sides are the same kind, so a map becoming an array or a `Date` --
      // or an array becoming a map -- arrives as one replacement at the parent
      // carrying a collection, which the guard used to exempt
      for (const [body, target] of [
        ['grp:\n  host: &k example.com\nother: *k\n', { other: 'example.com' }],
        ['grp:\n  host: &k example.com\nother: *k\n', { grp: 5, other: 'example.com' }],
        ['grp:\n  &k host: example.com\nother: *k\n', { other: 'host' }],
        ['grp:\n  host: &k example.com\nother: *k\n', { grp: ['x'], other: 'example.com' }],
        ['grp:\n  host: &k example.com\nother: *k\n', { grp: new Date(0), other: 'example.com' }],
        ['grp:\n  &k host: example.com\nother: *k\n', { grp: ['x'], other: 'host' }],
        ['grp:\n  - &k example.com\nother: *k\n', { grp: { a: 1 }, other: 'example.com' }],
      ] as const) {
        const path = file(body);
        const before = read(path);
        expect(() => yaml(path).writeSync(target), body).toThrow(
          /Cannot write "grp".*which carries an anchor another node aliases/s
        );
        expect(read(path), body).toBe(before);
      }
    });

    it('should still descend into a collection, which meets the fence at its own path', () => {
      // the other side of it, or the guard above would refuse every write to a
      // map that happens to hold an anchor somewhere under it
      const path = file('grp:\n  host: &k example.com\n  port: 1\nother: *k\n');
      yaml(path).writeSync({ grp: { host: 'example.com', port: 2 }, other: 'example.com' });
      expect(read(path)).toContain('port: 2');
      expect(read(path)).toContain('&k');
    });

    it('should add a new key whose value is a collection, which has no fence under it', () => {
      // the third side, and what says the guard asking about **every** edit is
      // not simply total: the two edits that carry a collection are a kind
      // change and a **new** key, and a path the document has nothing at can
      // have no fence under it, because every fence is read off the document
      const path = file('grp:\n  host: &k example.com\nother: *k\n');
      yaml(path).writeSync({
        grp: { host: 'example.com' },
        other: 'example.com',
        added: { a: 1 },
      });

      expect(read(path)).toContain('added:');
      expect(read(path)).toContain('&k');
      expect(read(path)).toContain('*k');
    });

    it('should allow a write to an anchor nothing aliases, which shares nothing', () => {
      // the narrowing rather than caution: an anchor nobody refers to is a
      // label, so editing what it names moves nothing else -- and the write
      // preserves the anchor either way
      const path = file('e: &y\n  p: 1\n');
      const config = over(path);
      config.set('e.p', 2);
      config.saveSync();

      expect(read(path)).toBe('e: &y\n  p: 2\n');
    });

    it('should leave an alias on a path the write does not touch', () => {
      // which is the whole of what the diff buys: nothing rewrote the lines
      // holding it
      const path = file('base: &b\n  p: 1\nc: *b\nother: 1\n');
      const config = over(path);
      config.set('other', 2);
      config.saveSync();

      expect(read(path)).toBe('base: &b\n  p: 1\nc: *b\nother: 2\n');
    });

    it('should check every edit before applying any', () => {
      // `Show`'s own rule in the runtime: build first and touch nothing until
      // there is something to put there, because that is the only order where a
      // failure needs no undo. Two edits, the second refused -- the first must
      // not reach the file
      const source = 'ok: 1\nbase: &b\n  p: 1\nc: *b\n';
      const path = file(source);
      const config = over(path);
      config.set('ok', 2);
      config.set('c.p', 9);

      expect(() => config.saveSync()).toThrow(/alias/);
      expect(read(path)).toBe(source);
    });
  });

  describe('writing where there is nothing to write into', () => {
    it('should write a file that is not there', () => {
      const path = absent();
      const config = over(path);
      config.set('server.port', 8080);
      config.saveSync();

      expect(read(path)).toBe('server:\n  port: 8080\n');
    });

    it('should write into a file holding nothing but whitespace', () => {
      const path = file('\n  \n');
      const config = over(path);
      config.set('a', 1);
      config.saveSync();

      expect(read(path)).toBe('a: 1\n');
    });
  });

  describe('what it refuses to write', () => {
    it('should refuse a value YAML cannot hold, naming the path', () => {
      const path = file('a: 1\n');
      expect(() => yaml(path).writeSync({ a: new Map() })).toThrow(
        /Cannot write .*Map of this kind.*\(at "a"\)/
      );
    });

    it('should refuse a document whose root is not a mapping', () => {
      const path = file('a: 1\n');
      expect(() => yaml(path).writeSync(42)).toThrow(/must hold an object/);
      expect(() => yaml(path).writeSync([1, 2])).toThrow(/must hold an object/);
    });
  });

  it('should touch no file where the write changes nothing', async () => {
    // which keeps the mtime a watcher reads, and makes `apply()` of a freshly
    // read value a no-op rather than a rewrite of the same bytes
    const source = '# keep me\na: 1\n';
    const path = file(source);
    const before = (await import('node:fs')).statSync(path).mtimeMs;
    await new Promise((done) => setTimeout(done, 10));

    yaml(path).writeSync({ a: 1 });

    expect(read(path)).toBe(source);
    expect((await import('node:fs')).statSync(path).mtimeMs).toBe(before);
  });

  describe('the claimed paths, which is what makes the re-read mean something', () => {
    it('should leave a key another process changed alone', () => {
      // a store handed a whole document can only diff the whole of it, so a key
      // another process changed between the read and the write is reverted --
      // which is the defect `WriteOptions.paths` exists for
      const path = file('mine: 1\ntheirs: 1\n');
      const store = yaml(path);

      store.writeSync({ mine: 2, theirs: 1 }, { paths: ['mine'] });
      expect(read(path)).toBe('mine: 2\ntheirs: 1\n');

      // somebody else writes while this process holds a stale read
      yaml(path).writeSync({ mine: 2, theirs: 99 });
      store.writeSync({ mine: 3, theirs: 1 }, { paths: ['mine'] });

      expect(yaml(path).readSync().value).toStrictEqual({ mine: 3, theirs: 99 });
    });

    it('should write the whole document where nothing was claimed', () => {
      // which is the only thing `write(value)` can mean on its own
      const path = file('mine: 1\ntheirs: 1\n');
      yaml(path).writeSync({ mine: 2 });

      expect(yaml(path).readSync().value).toStrictEqual({ mine: 2 });
    });
  });

  it('should write both halves the same way', async () => {
    const source = '# c\na: 1\n';
    const sync = file(source);
    const async = file(source);

    yaml(sync).writeSync({ a: 2 });
    await yaml(async).write({ a: 2 });

    expect(read(sync)).toBe(read(async));
    expect(read(sync)).toBe('# c\na: 2\n');
  });

  describe('a key the document does not spell as a string', () => {
    it('should edit the key it has rather than appending a second one', () => {
      // the write used to leave `1: a` and add `"1": b`, after which the read
      // refused the result with `Map keys must be unique` -- `save()` exiting
      // normally having written a config nothing can load
      for (const [body, target, want] of [
        ['1: a\n', { '1': 'b' }, '1: b\n'],
        ['true: a\n', { true: 'b' }, 'true: b\n'],
        ['2.5: a\n', { '2.5': 'b' }, '2.5: b\n'],
      ] as const) {
        const path = file(body);
        yaml(path).writeSync(target);
        expect(read(path), body).toBe(want);
        expect(yaml(path).readSync().value, body).toStrictEqual(target);
      }
    });

    it('should delete it, where it used to be a silent no-op', () => {
      for (const body of ['1: a\nname: x\n', 'true: a\nname: x\n']) {
        const path = file(body);
        yaml(path).writeSync({ name: 'x' });
        expect(read(path), body).toBe('name: x\n');
      }
    });

    it('should build a sequence rather than a mapping for an index', () => {
      // `collectionFromPath` builds an array for a numeric key and a mapping
      // for a string one, and every segment used to be `String(i)`
      const path = file('a: 1\n');
      yaml(path).writeSync({ a: 1, items: [1, 2] });
      expect(yaml(path).readSync().value).toStrictEqual({ a: 1, items: [1, 2] });
      expect(Array.isArray((yaml(path).readSync().value as { items: unknown }).items)).toBe(true);
    });
  });

  describe('a scalar carrying an explicit tag', () => {
    it('should refuse a value of a different type rather than letting the tag rewrite it', () => {
      // `a: !!bool true` set to the string `'false'` left the file **byte
      // identical** and read back boolean `true` -- the write silently not
      // taking -- and `a: !!int 5` set to `'nope'` wrote `!!int .nan`, which the
      // next read refuses with `Unresolved tag`
      for (const [body, target] of [
        ['a: !!bool true\n', { a: 'false' }],
        ['a: !!bool true\n', { a: 2 }],
        ['a: !!str 5\n', { a: 6 }],
        ['a: !!int 5\n', { a: 'nope' }],
        ['a: !!float 1.5\n', { a: 'x' }],
      ] as const) {
        const path = file(body);
        expect(() => yaml(path).writeSync(target), body).toThrow(/carries the tag/);
        expect(read(path), body).toBe(body);
      }
    });

    it('should allow a value of the same type, which the tag re-stringifies as itself', () => {
      for (const [body, target] of [
        ['a: !!str 5\n', { a: '6' }],
        ['a: !!int 5\n', { a: 6 }],
        ['a: !!bool true\n', { a: false }],
      ] as const) {
        const path = file(body);
        yaml(path).writeSync(target);
        expect(yaml(path).readSync().value, body).toStrictEqual(target);
      }
    });

    it('should refuse a same-type value the tag cannot spell back', () => {
      // the `typeof` proxy this guard first used let these through: the type
      // matches and the tag still cannot write the value as itself, so the
      // file stopped parsing. `!!float` is the sharp one -- JS has no spelling
      // of `2.0`, so an integer-valued number onto it is an unreadable file
      for (const [body, target] of [
        ['a: !!int 5\n', { a: 1.5 }],
        ['a: !!int 5\n', { a: 1e21 }],
        ['a: !!int 5\n', { a: Infinity }],
        ['a: !!float 1.5\n', { a: 2 }],
      ] as const) {
        const path = file(body);
        const before = read(path);
        expect(() => yaml(path).writeSync(target), body).toThrow(
          /would not write .* back as itself/
        );
        expect(read(path), body).toBe(before);
      }
    });

    it('should refuse null onto a tag, which typeof object let straight through', () => {
      // `typeof null` is `'object'`, which the old guard exempted as a kind
      // change -- so `!!bool true` set to `null` wrote `a: !!bool false` and
      // read back **false**, and `!!str 5` read back the string `"null"`.
      // Silent wrong data with no throw anywhere
      for (const body of ['a: !!bool true\n', 'a: !!str 5\n', 'a: !!int 5\n']) {
        const path = file(body);
        expect(() => yaml(path).writeSync({ a: null }), body).toThrow(
          /would not write null back as itself/
        );
      }
      // and the tag that does take it
      const path = file('a: !!null ~\n');
      yaml(path).writeSync({ a: null });
      expect(yaml(path).readSync().value).toStrictEqual({ a: null });
    });

    it('should still take a collection, which replaces the node and its tag', () => {
      // the one case the old `'object'` test was right about
      const path = file('a: !!int 5\n');
      yaml(path).writeSync({ a: { b: 1 } });
      expect(yaml(path).readSync().value).toStrictEqual({ a: { b: 1 } });
    });

    it('should leave an untagged scalar alone', () => {
      const path = file('a: true\n');
      yaml(path).writeSync({ a: 'false' });
      expect(yaml(path).readSync().value).toStrictEqual({ a: 'false' });
    });

    it('should take a string onto the non-specific tag, which read.ts admits', () => {
      // `!` is in `CORE_TAGS`, so `a: ! true` reads as the string `"true"` --
      // and with no case for it in `tagTakes()` every write onto it was
      // refused, so a document the store reads could not be written at that
      // key. A string round-trips exactly, because the core schema resolves
      // `!` on a scalar to its own text
      const path = file('a: ! true\n');
      yaml(path).writeSync({ a: 'false' });
      expect(read(path)).toBe('a: ! "false"\n');
      expect(yaml(path).readSync().value).toStrictEqual({ a: 'false' });

      const plain = file('a: ! 8080\n');
      yaml(plain).writeSync({ a: 'nope' });
      expect(yaml(plain).readSync().value).toStrictEqual({ a: 'nope' });
    });

    it('should refuse anything but a string onto the non-specific tag', () => {
      // each of these renders and then reads back as a **string** of itself --
      // `8080` as `'8080'`, `true` as `'true'`, `null` as `'null'` -- which is
      // the silent type change the other four tags are refused for
      for (const target of [{ a: 8080 }, { a: true }, { a: null }] as const) {
        const path = file('a: ! true\n');
        expect(() => yaml(path).writeSync(target), JSON.stringify(target)).toThrow(
          /would not write .* back as itself/
        );
        expect(read(path), JSON.stringify(target)).toBe('a: ! true\n');
      }
    });
  });

  describe('a path that descends through a merge key', () => {
    const nested = 'base: &b\n  nest:\n    a: 1\n    b: 2\nc:\n  <<: *b\n';

    it('should refuse a set deeper than the merged key, which lost a key', () => {
      // the own pair shadows the whole merged `nest` rather than merging into
      // it, so asking for `{a: 9, b: 2}` wrote `c.nest.a` and the read answered
      // `{a: 9}` -- key `b` gone, with no throw
      const path = file(nested);
      const value = yaml(path).readSync().value as { c: { nest: { a: number } } };
      value.c.nest.a = 9;
      expect(() => yaml(path).writeSync(value)).toThrow(/comes from the merge key/);
      expect(read(path)).toBe(nested);
    });

    it('should refuse one that would turn a sequence into a mapping', () => {
      const body = 'base: &b\n  items:\n    - 1\n    - 2\nc:\n  <<: *b\n';
      const path = file(body);
      const value = yaml(path).readSync().value as { c: { items: number[] } };
      value.c.items[0] = 9;
      expect(() => yaml(path).writeSync(value)).toThrow(/comes from the merge key/);
      expect(read(path)).toBe(body);
    });

    it('should refuse a delete below one, which threw a raw yaml message', () => {
      // `Expected YAML collection at nest. Remaining path: a`, naming neither
      // the file nor the path
      const path = file(nested);
      const value = yaml(path).readSync().value as { c: { nest: { a?: number } } };
      delete value.c.nest.a;
      expect(() => yaml(path).writeSync(value)).toThrow(/comes from the merge key/);
      expect(read(path)).toBe(nested);
    });

    it('should still shadow the merged key itself, which is documented and works', () => {
      const path = file('base: &b\n  p: 1\n  q: 2\nc:\n  <<: *b\n');
      const value = yaml(path).readSync().value as { c: { p: number } };
      value.c.p = 9;
      yaml(path).writeSync(value);
      expect(read(path)).toContain('p: 9');
      expect((yaml(path).readSync().value as { c: { p: number } }).c.p).toBe(9);
    });
  });

  describe('an anchor on a key', () => {
    const body = '&k host: example.com\ncopy: *k\n';

    it('should refuse a removal, which left the document unrenderable', () => {
      // `deleteIn()` had already removed the pair the alias points at, after
      // which `toString()` threw `Unresolved alias` naming no file
      const path = file(body);
      expect(() => yaml(path).writeSync({ copy: 'host' })).toThrow(/its key carries an anchor/);
      expect(read(path)).toBe(body);
    });

    it('should still allow its value to be edited, which keeps both', () => {
      const path = file(body);
      yaml(path).writeSync({ copy: 'host', host: 'other' });
      expect(read(path)).toContain('&k');
      expect(read(path)).toContain('*k');
      expect(read(path)).toContain('other');
    });
  });
});

describe('a non-object root with a claim (SIG-1462)', () => {
  // it read as an object lacking the key, so the claimed key was deleted
  it('should be refused and leave the file as it was', () => {
    const source = 'a: 1\nb: 2\n';
    const path = file(source);
    for (const value of [[1, 2], null, 'x']) {
      expect(() => yaml(path).writeSync(value, { paths: ['a'] })).toThrow(/must hold an object/);
    }
    expect(read(path)).toBe(source);
  });
});

describe('a dotted or empty key is not a nested path or the root (SIG-1457)', () => {
  /** Writes what the file holds, changed. */
  const change = (path: string, edit: (value: any) => void): void => {
    const value = yaml(path).readSync().value as Record<string, unknown>;
    edit(value);
    yaml(path).writeSync(value);
  };

  it('should keep the tag of a nested key that a dotted key is spelled like', () => {
    // the two shared one entry and the later one won, so the write went through
    // and left a file the next read refused
    const source = 'a:\n  b: !!int 5\n"a.b": !!bool true\n';
    const path = file(source);
    expect(() =>
      change(path, (v) => {
        v.a.b = false;
      })
    ).toThrow(/"a\.b" in .* carries the tag .*int on line 2/);
    expect(read(path)).toBe(source);
  });

  it("should not take an empty key's anchor for the document's", () => {
    const path = file('"": &k v\nother: *k\nkeep: 1\n');
    change(path, (v) => {
      v.keep = 2;
    });
    expect(read(path)).toBe('"": &k v\nother: *k\nkeep: 2\n');
  });

  it('should not take a dotted key for a child of the section before the dot', () => {
    const path = file('a:\n  p: 1\n"a.b": &k v\nother: *k\n');
    change(path, (v) => {
      delete v.a;
    });
    expect(read(path)).toBe('"a.b": &k v\nother: *k\n');
  });
});

describe("an aliased anchor on a merge key's value (SIG-1458)", () => {
  // the walk skipped the merge pair, so the write reached `yaml`, which threw
  // `Unresolved alias` naming neither file nor path
  const cases: [string, string, number][] = [
    ['the merge source itself', 'c:\n  <<: &src\n    p: 1\n  q: 2\nother: *src\n', 3],
    ['inside the merge source', 'c:\n  <<:\n    p: &src 1\n  q: 2\nother: *src\n', 3],
    ['one of a list of sources', 'c:\n  <<: [&src { p: 1 }]\n  q: 2\nother: *src\n', 2],
    ['under a section', 'c:\n  d:\n    <<: &src { p: 1 }\n    q: 2\nother: *src\n', 3],
  ];

  it.each(cases)('should refuse removing a section holding %s', (_, source, line) => {
    const path = file(source);
    const value = yaml(path).readSync().value as Record<string, unknown>;
    delete value.c;
    expect(() => yaml(path).writeSync(value)).toThrow(
      new RegExp(`^Cannot remove "c" from .*: .*an anchor another node aliases, on line ${line}$`)
    );
    expect(read(path)).toBe(source);
  });

  it('should refuse replacing such a section with a scalar', () => {
    const source = cases[0]![1];
    const path = file(source);
    const value = yaml(path).readSync().value as Record<string, unknown>;
    expect(() => yaml(path).writeSync({ ...value, c: 1 })).toThrow(
      /^Cannot write "c" in .*merge key in it holds an anchor/
    );
    expect(read(path)).toBe(source);
  });

  it('should still write beside the merge, and over a key it gives', () => {
    const path = file('c:\n  <<: &src\n    p: 1\n  q: 2\nother: *src\nkeep: 1\n');
    const value = yaml(path).readSync().value as { c: Record<string, number>; keep: number };
    value.c.p = 9;
    value.c.q = 3;
    value.keep = 2;
    yaml(path).writeSync(value);
    expect(read(path)).toBe('c:\n  <<: &src\n    p: 1\n  q: 3\n  p: 9\nother: *src\nkeep: 2\n');
    expect(yaml(path).readSync().value).toStrictEqual(value);
  });
});

describe("a key spelled as the merge key's symbol prints (SIG-1457)", () => {
  // the path walk took the merge pair for it, and wrote over the merge
  const source = 'b: &b { p: 1 }\nc:\n  <<: *b\n  "Symbol(<<)": 1\n';

  it('should set and delete the key and leave the merge', () => {
    const path = file(source);
    const value = yaml(path).readSync().value as { c: Record<string, number> };
    value.c['Symbol(<<)'] = 2;
    yaml(path).writeSync(value);
    expect(yaml(path).readSync().value).toStrictEqual(value);

    delete value.c['Symbol(<<)'];
    yaml(path).writeSync(value);
    expect(yaml(path).readSync().value).toStrictEqual(value);
    expect(read(path)).toContain('<<: *b');
  });
});

describe('a .nan the file already holds (SIG-1459)', () => {
  // it loaded, and then the check of the whole document failed every save
  const over = (path: string) => createConfigSync({ layers: [{ name: 'u', store: yaml(path) }] });

  const cases: [string, string][] = [
    ['at the top', 'a: .nan\nb: 1\n'],
    ['nested', 'a:\n  c: .nan # why\nb: 1\n'],
    ['in a list', 'a: [.nan, 2]\nb: 1\n'],
    ['in a mapping in a list', 'a:\n  - c: .nan\nb: 1\n'],
    ['behind an anchor', 'a: &n .nan\nc: *n\nb: 1\n'],
    ['under a merge', 'x: &x\n  n: .nan\na:\n  <<: *x\nb: 1\n'],
    ['spelled .NaN', 'a: .NaN\nb: 1\n'],
    ['spelled .NAN', 'a: .NAN\nb: 1\n'],
    ['tagged', 'a: !!float .NaN\nb: 1\n'],
  ];

  it.each(cases)('should save another key and keep one %s', (_, source) => {
    const path = file(source);
    const config = over(path);
    config.set('b', 2);
    config.saveSync();
    expect(read(path)).toBe(source.replace('b: 1', 'b: 2'));
  });

  it('should save a sibling in the same mapping, set whole or by its path', () => {
    const path = file('m:\n  n: .nan\n  k: 1\n');
    const config = over(path);
    config.set('m.k', 2);
    config.saveSync();
    config.set('m', { k: 3, n: Number.NaN });
    config.saveSync();
    expect(read(path)).toBe('m:\n  n: .nan\n  k: 3\n');
  });

  it('should save a sibling in the same list', () => {
    const path = file('l:\n  - .nan\n  - 1\n  - 2\n');
    const config = over(path);
    config.set('l', [Number.NaN, 5, 2]);
    config.push('l', 3);
    config.pop('l');
    config.push('l', 4);
    config.saveSync();
    expect(read(path)).toBe('l:\n  - .nan\n  - 5\n  - 2\n  - 4\n');
  });

  it('should refuse an edit that moves one, which would write it somewhere new', () => {
    const source = 'l:\n  - 1\n  - .nan\n';
    const path = file(source);
    const config = over(path);
    expect(() => config.unshift('l', 0)).toThrow(/only where the file already holds it/);
    expect(() => config.shift('l')).toThrow(/only where the file already holds it/);
    expect(() => yaml(path).writeSync({ l: [Number.NaN] })).toThrow(/at "l\.0"/);
    expect(read(path)).toBe(source);
  });

  it('should still refuse a new one', () => {
    const source = 'a: .nan\nb: 1\nl: [1]\n';
    const path = file(source);
    const config = over(path);
    expect(() => config.set('b', Number.NaN)).toThrow(/only where the file already holds it/);
    expect(() => config.set('c', Number.NaN)).toThrow(/only where the file already holds it/);
    expect(() => config.push('l', Number.NaN)).toThrow(/only where the file already holds it/);
    expect(() => yaml(path).writeSync({ a: Number.NaN, b: Number.NaN })).toThrow(/at "b"/);
    expect(read(path)).toBe(source);
  });

  it('should refuse a new one in a file that is not there', () => {
    const path = absent();
    expect(() => yaml(path).writeSync({ a: Number.NaN })).toThrow(/at "a"/);
  });
});

describe('canRepresent over a file that no longer reads (SIG-1459)', () => {
  it('should answer about the value rather than throw', () => {
    const path = file('a: [unclosed\n');
    expect(yaml(path).canRepresent!(Number.NaN, 'a')).toMatch(
      /only where the file already holds it/
    );
  });
});

describe('deleting a key that overrides a merged one brought the merged one back (SIG-1492)', () => {
  const drop = (source: string, edit: (value: any) => void): { path: string; run: () => void } => {
    const path = file(source);
    const store = yaml(path);
    const value = store.readSync().value as any;
    edit(value);
    return { path, run: () => store.writeSync(value) };
  };

  it('should refuse the delete, naming the path and the merge line', () => {
    const source = 'b: &b {p: 1}\nc:\n  <<: *b\n  p: 2\n';
    const { path, run } = drop(source, (value) => delete value.c.p);

    expect(run).toThrow(`Cannot remove "c.p" from ${path}: it comes from the merge key on line 3`);
    expect(read(path)).toBe(source);
  });

  it.each([
    ['a list of merges', 'a: &a {q: 1}\nb: &b {p: 1}\nc:\n  <<: [*a, *b]\n  p: 2\n', 4],
    ['a merge inside a merge', 'a: &a {p: 1}\nb: &b\n  <<: *a\nc:\n  <<: *b\n  p: 2\n', 5],
    ['an inline source', 'c:\n  <<: {p: 1}\n  p: 2\n', 2],
    [
      'the first of two merge keys',
      'a: &a {p: 1}\nb: &b {q: 1}\nc:\n  <<: *a\n  <<: *b\n  p: 2\n',
      4,
    ],
  ])('should refuse it through %s', (_name, source, line) => {
    const { path, run } = drop(source, (value) => delete value.c.p);

    expect(run).toThrow(`it comes from the merge key on line ${line}`);
    expect(read(path)).toBe(source);
  });

  it('should delete an own key the merge does not give', () => {
    const { path, run } = drop('b: &b {p: 1}\nc:\n  <<: *b\n  q: 2\n', (value) => delete value.c.q);

    run();
    expect(read(path)).toBe('b: &b {p: 1}\nc:\n  <<: *b\n');
  });

  it('should delete below an own map that replaces a merged one', () => {
    const source = 'b: &b\n  n: {x: 1}\nc:\n  <<: *b\n  n:\n    x: 2\n    y: 3\n';
    const { path, run } = drop(source, (value) => delete value.c.n.x);

    run();
    expect((yaml(path).readSync().value as any).c.n).toEqual({ y: 3 });
  });

  it('should still set such a key', () => {
    const { path, run } = drop('b: &b {p: 1}\nc:\n  <<: *b\n  p: 2\n', (value) => {
      value.c.p = 3;
    });

    run();
    expect(read(path)).toBe('b: &b {p: 1}\nc:\n  <<: *b\n  p: 3\n');
  });
});

describe('one object held twice was saved as an anchor, which the next save refused (SIG-1493)', () => {
  const shared = { p: 1 };
  const answers = { toJSON: () => shared };

  it.each([
    ['two new keys of a new mapping', { a: 1, x: { l: shared, r: shared } }, ['x', 'r']],
    ['a list', { a: 1, x: [shared, shared] }, ['x', 1]],
    ['one object answered by two toJSON', { a: 1, x: { l: answers, r: answers } }, ['x', 'r']],
  ])('should write plain copies for %s, and save again', (_name, value, at) => {
    for (const path of [absent(), file('a: 0\n'), file('a: 0\nx: null\n'), file('')]) {
      const store = yaml(path);
      store.writeSync(value);
      expect(read(path)).not.toMatch(/[&*]/);

      const next = store.readSync().value as any;
      next[at[0]!][at[1]!].p = 2;
      store.writeSync(next);
      expect((store.readSync().value as any)[at[0]!][at[1]!].p).toBe(2);
    }
  });

  it('should write plain copies where the value goes into a list the file has', () => {
    const path = file('x:\n  - 0\n');
    yaml(path).writeSync({ x: [{ l: shared, r: shared }] });

    expect(read(path)).toBe('x:\n  - l:\n      p: 1\n    r:\n      p: 1\n');
  });

  it('should leave the anchors and aliases the file has', () => {
    const source = 'b: &b {p: 1}\nc: *b\n';
    const path = file(source);
    const store = yaml(path);
    const value = store.readSync().value as any;
    value.x = { l: shared, r: shared };
    store.writeSync(value);

    expect(read(path)).toBe(`${source}x:\n  l:\n    p: 1\n  r:\n    p: 1\n`);
  });
});

describe('an alias inside a section was called an anchor (SIG-1494)', () => {
  it('should say it is an alias, and give its line', () => {
    const source = 'b: &b {p: 1}\ns:\n  c: *b\n';
    const path = file(source);

    expect(() => yaml(path).writeSync({ b: { p: 1 } })).toThrow(
      `Cannot write "s" in ${path}: it holds "s.c", which is an alias, on line 3`
    );
    expect(read(path)).toBe(source);
  });
});

describe('a quoted "<<" key was saved bare, and read back as a merge (SIG-1502)', () => {
  /** Changes `a` and nothing else, then reads the file again. */
  const save = (source: string, change: (value: Record<string, unknown>) => void = () => {}) => {
    const path = file(source);
    const value = structuredClone(yaml(path).readSync().value) as Record<string, unknown>;
    value.a = 2;
    change(value);
    yaml(path).writeSync(value);

    expect(yaml(path).readSync().value).toEqual(value);
    return read(path);
  };

  it.each([
    ['at the root', 'a: 1\n"<<": {p: 1}\n'],
    ['in a nested map', 'a: 1\nc:\n  "<<":\n    p: 1\n  q: 2\n'],
    ['in a flow map', 'a: 1\nc: {"<<": {p: 1}, q: 2}\n'],
    ['with single quotes', "a: 1\nc:\n  '<<': {p: 1}\n  q: 2\n"],
    ['as a value', 'a: 1\nc: "<<"\nd: \'<<\'\ne: <<\n'],
    ['beside a real merge', 'a: 1\nb: &b {p: 1}\nc:\n  <<: *b\n  "<<": 3\n'],
  ])('should keep it as it was written, %s', (_, source) => {
    expect(save(source)).toBe(source.replace('a: 1', 'a: 2'));
  });

  it.each([
    ['in a new map', 'a: 1\n', 'a: 2\nc:\n  "<<":\n    p: 1\n'],
    ['in a map the file has', 'a: 1\nc:\n  q: 2\n', 'a: 2\nc:\n  q: 2\n  "<<":\n    p: 1\n'],
    [
      'beside a real merge',
      'a: 1\nb: &b {q: 2}\nc:\n  <<: *b\n',
      'a: 2\nb: &b {q: 2}\nc:\n  <<: *b\n  "<<":\n    p: 1\n',
    ],
  ])('should quote one that a save adds, %s', (_, source, expected) => {
    expect(
      save(source, (value) => {
        value.c = { ...(value.c as object), '<<': { p: 1 } };
      })
    ).toBe(expected);
  });

  it('should quote one set over another plain value', () => {
    expect(
      save('a: 1\nc: foo\n', (value) => {
        value.c = '<<';
      })
    ).toBe('a: 2\nc: "<<"\n');
  });

  it('should quote one in a file that did not exist', () => {
    const path = absent();
    yaml(path).writeSync({ '<<': { p: 1 } });

    expect(read(path)).toBe('"<<":\n  p: 1\n');
    expect(yaml(path).readSync().value).toEqual({ '<<': { p: 1 } });
  });
});

describe('a value nested too deeply to walk (SIG-1520)', () => {
  // far past any stack, so that the machine's does not decide the test. Never
  // compared or printed, which would overflow in the test itself
  const deep = (): object => {
    let value: object = { p: 1 };
    for (let i = 0; i < 100_000; i++) {
      value = { a: value };
    }
    return value;
  };
  const flow = `a: 1\nc: ${'{a: '.repeat(100_000)}1${'}'.repeat(100_000)}\n`;

  it('should name the file and leave it as it was', async () => {
    const path = file('a: 1\n');
    const refusal = `Cannot write ${path}: the value, or what the file holds, is nested too deeply`;

    expect(() => yaml(path).writeSync({ a: deep() })).toThrow(refusal);
    await expect(yaml(path).write({ a: deep() })).rejects.toThrow(refusal);
    expect(yaml(path).canRepresent?.(deep(), 'a')).toBe('the value is nested too deeply');
    expect(read(path)).toBe('a: 1\n');
  });

  it('should name a file nested that deeply, read or written over', async () => {
    const path = file(flow);
    const refusal = `Failed to read ${path}: it is nested too deeply`;

    expect(() => yaml(path).readSync()).toThrow(refusal);
    await expect(yaml(path).read()).rejects.toThrow(refusal);
    expect(() => yaml(path).writeSync({ a: 2 })).toThrow(refusal);
    expect(read(path) === flow).toBe(true);
  });
});

describe('a toJSON that changed its answer between the check and the write (SIG-1523)', () => {
  it.each([
    ['a new file', ''],
    ['a file holding a mapping there', 'a:\n  p: 0\n'],
  ])('should ask it once and write that answer, into %s', (_, source) => {
    const path = file(source);
    let asked = 0;
    const value = { toJSON: () => (asked++ ? Symbol('later') : { p: 1 }) };

    yaml(path).writeSync({ a: value });

    expect(asked).toBe(1);
    expect(read(path)).toBe('a:\n  p: 1\n');
  });

  it('should hand it no key, as yaml does', () => {
    const path = absent();
    yaml(path).writeSync({ a: { toJSON: (...args: unknown[]) => args.length } });

    expect(read(path)).toBe('a: 0\n');
  });
});

describe('a save searched the document once for each merge (SIG-1492)', () => {
  it('should take a reused anchor name as the last one before the alias', () => {
    const body = 'a: &x {p: 1}\nc:\n  <<: *x\n  p: 2\nd: &x {q: 1}\ne:\n  <<: *x\n  p: 2\n';
    const path = file(body);
    const drop = (name: string) => {
      const value = structuredClone(yaml(path).readSync().value) as Record<string, any>;
      delete value[name].p;
      yaml(path).writeSync(value);
    };

    expect(() => drop('c')).toThrow(/comes from the merge key on line 3/);
    drop('e');
    expect(yaml(path).readSync().value).toMatchObject({ e: { q: 1 } });
  });

  it('should name the merge key that gives the key, of two', () => {
    const path = file('a: &a {q: 1}\nb: &b {p: 1}\nc:\n  <<: *a\n  <<: *b\n  p: 2\n');
    const value = structuredClone(yaml(path).readSync().value) as Record<string, any>;
    delete value.c.p;

    expect(() => yaml(path).writeSync(value)).toThrow(/comes from the merge key on line 5/);
  });

  it('should save a file of many merges without a search for each', () => {
    let body = 'a: 1\n';
    for (let i = 0; i < 50; i++) {
      body += `b${i}: &b${i} {p: ${i}}\nc${i}:\n  <<: *b${i}\n`;
    }
    const path = file(body);
    const value = structuredClone(yaml(path).readSync().value) as Record<string, any>;
    value.a = 2;
    value.c49.p = 100;

    const resolve = Alias.prototype.resolve;
    let searches = 0;
    Alias.prototype.resolve = function (...args: Parameters<typeof resolve>) {
      // a search of the whole document, where there is no context to cache it
      searches += args[1] === undefined ? 1 : 0;
      return resolve.apply(this, args);
    };
    try {
      yaml(path).writeSync(value);
    } finally {
      Alias.prototype.resolve = resolve;
    }

    expect(searches).toBe(0);
    expect(yaml(path).readSync().value).toEqual(value);
  });
});

describe('a !!str << key was a merge until the first save (SIG-1522)', () => {
  it.each([
    ['in a block map', 'a: 1\nc:\n  !!str <<: {p: 1}\n'],
    ['in a flow map', 'a: 1\nc: {!!str <<: {p: 1}, q: 2}\n'],
    ['with the non-specific tag', 'a: 1\nc:\n  ! <<: {p: 1}\n'],
    ['holding a number, which no merge takes', 'a: 1\nc:\n  !!str <<: 3\n'],
    ['as a value', 'a: 1\nc: !!str <<\n'],
    ['beside a real merge', 'a: 1\nb: &b {p: 1}\nc:\n  <<: *b\n  !!str <<: 3\n'],
  ])('should read and save as the string it says it is, %s', (_, source) => {
    const path = file(source);
    const value = structuredClone(yaml(path).readSync().value) as Record<string, unknown>;

    expect(JSON.stringify(value.c)).toContain('<<');
    expect(yaml(path).readSync().wouldLose).toBeUndefined();

    value.a = 2;
    yaml(path).writeSync(value);

    expect(read(path)).toBe(source.replace('a: 1', 'a: 2'));
    expect(yaml(path).readSync().value).toEqual(value);
  });

  it.each([
    ['c: !!str <<\n', { c: 'hello' }, 'c: !!str hello\n'],
    ['c: ! <<\n', { c: 'hello' }, 'c: ! hello\n'],
    ['c: !!str <<\n', { c: '' }, 'c: !!str ""\n'],
    ['c: [a, !!str <<]\n', { c: ['<<', 'a'] }, 'c: ["<<", !!str a]\n'],
  ])('should write another string set over one, %j', (source, value, expected) => {
    const path = file(source);
    yaml(path).writeSync(value);

    expect(read(path)).toBe(expected);
    expect(yaml(path).readSync().value).toEqual(value);
  });

  it('should set a value under one and keep the key as written', () => {
    const path = file('c:\n  !!str <<: {p: 1}\n');
    yaml(path).writeSync({ c: { '<<': { p: 2 } } });

    expect(read(path)).toBe('c:\n  !!str <<: {p: 2}\n');
  });
});
