import { isContinued } from '../src/scan.ts';
import { createSession, referenceAt, type Session } from '../src/session.ts';
import { TypeScriptError } from '../src/strip.ts';
import { beforeEach, describe, expect, it } from 'vitest';

let session: Session;
beforeEach(() => {
  session = createSession();
});

/** The words a completion offers, in the order it offers them. */
function labels(line: string, cursor = line.length): string[] {
  return (session.complete(line, cursor)?.items ?? []).map((item) => item.label);
}

describe('running a line', () => {
  it('should strip the types and give the value of the last expression', async () => {
    expect(await session.run('const x: number = 41')).toBeUndefined();
    expect(await session.run('x + 1')).toBe(42);
  });

  it('should keep a binding for the next line, whichever way it was declared', async () => {
    await session.run('let n: number = 1');
    await session.run('var v: string = "v"');
    await session.run('function double(a: number): number { return a * 2 }');
    await session.run('class Point { constructor(public_: number) {} }');

    expect(await session.run('n + 1')).toBe(2);
    expect(await session.run('v')).toBe('v');
    expect(await session.run('double(21)')).toBe(42);
    expect(await session.run('typeof Point')).toBe('function');
  });

  it('should read an object literal as an object, as node does', async () => {
    expect(await session.run('{ a: 1 }')).toEqual({ a: 1 });
    // and a block it is not one of
    expect(await session.run('{ let inner = 5; inner }')).toBe(5);
  });

  it('should not let a type annotation, an interface or a generic reach the program', async () => {
    await session.run('interface Pair<T> { a: T; b: T }');
    await session.run('type Id = <T>(v: T) => T');
    expect(await session.run('const id = <T,>(v: T): T => v; id<number>(7)')).toBe(7);
    expect(await session.run('(1 as unknown as string).length')).toBeUndefined();
  });

  it('should wait for a top-level await, and keep what it declared', async () => {
    expect(await session.run('await Promise.resolve(3)')).toBe(3);
    await session.run('const x = await Promise.resolve(10)');
    expect(await session.run('x * 2')).toBe(20);
    await session.run('const { a, b: c } = await Promise.resolve({ a: 1, b: 2 })');
    expect(await session.run('[a, c]')).toEqual([1, 2]);
    await session.run('let p = await Promise.resolve(1), q = await Promise.resolve(2)');
    expect(await session.run('p + q')).toBe(3);
    await session.run('function afterwards() { return "ok" }\nawait null');
    expect(await session.run('afterwards()')).toBe('ok');
  });

  it('should say, rather than guess, when a pattern is nested above an await', async () => {
    await expect(
      session.run('const { a: { b } } = await Promise.resolve({ a: { b: 1 } })')
    ).rejects.toThrow(/pattern that nests cannot be declared above an await/);
  });

  it('should run a dynamic import, which a script cannot do by itself', async () => {
    const path = (await session.run('(await import("node:path")).sep')) as string;
    expect(path.length).toBe(1);
  });

  it('should say what an enum cannot be, instead of a raw syntax error', async () => {
    const error = await session.run('enum Color { Red }').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TypeScriptError);
    expect((error as Error).message).toMatch(/enum is not supported/);
    expect((error as Error).message).toMatch(/Types are stripped here and nothing is compiled/);
    expect((error as Error).message).not.toMatch(/strip-only/);
  });

  it('should say the same of a namespace with a body and a parameter property', async () => {
    for (const code of [
      'namespace N { export const a = 1 }',
      'class A { constructor(private x: number) {} }',
    ]) {
      await expect(session.run(code)).rejects.toBeInstanceOf(TypeScriptError);
    }
  });

  it('should leave a bad line as a syntax error, and the session as it was', async () => {
    await session.run('const keep = 1');

    const error = await session.run('const = ').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SyntaxError);
    expect((error as Error).message).not.toMatch(/nests/);
    expect(await session.run('keep')).toBe(1);
  });

  it('should refuse to declare a name twice, as node does', async () => {
    await session.run('const once = 1');

    await expect(session.run('const once = 2')).rejects.toThrow(/already been declared/);
  });

  it('should forget every binding on reset', async () => {
    await session.run('const gone = 1');
    session.reset();

    await expect(session.run('gone')).rejects.toThrow(/gone is not defined/);
    expect(await session.run('typeof console.log')).toBe('function');
  });

  it('should give the program the console, and a require', async () => {
    expect(await session.run('typeof console.log')).toBe('function');
    expect(await session.run('require("node:path").sep.length')).toBe(1);
    expect(await session.run('typeof process.argv')).toBe('object');
  });
});

describe('where a line is not finished', () => {
  it.each([
    ['an open brace', 'function f() {'],
    ['an open paren', 'foo('],
    ['an open bracket', 'const a = ['],
    ['an open template literal', 'const s = `abc'],
    ['an open expression in a template', 'const s = `a${ f('],
    ['an open block comment', '/* started'],
    ['a type being written over rows', 'type T = {\n  a: number,'],
  ])('should continue on %s', (_, text) => {
    expect(isContinued(text)).toBe(true);
  });

  it.each([
    ['a finished line', 'const a = 1'],
    ['brackets inside a string', 'const s = "(("'],
    ['brackets inside a comment', 'x // ((('],
    ['brackets inside a regular expression', 'x = /[(]/.test(y)'],
    ['a closed template literal', 'const s = `a${ 1 }b`'],
    ['too many closes, which is for the evaluator to say', 'f())'],
    ['a block', 'if (a) { b }'],
  ])('should not continue on %s', (_, text) => {
    expect(isContinued(text)).toBe(false);
  });
});

describe('what can be typed here', () => {
  it('should offer the properties of what is before the dot, own first', async () => {
    const names = labels('console.lo');

    expect(names).toContain('log');
    expect(names.every((name) => name.toLowerCase().startsWith('lo'))).toBe(true);
  });

  it('should offer what a value inherits', async () => {
    await session.run('const list = [1, 2, 3]');

    expect(labels('list.')).toEqual(expect.arrayContaining(['length', 'map', 'push', 'toString']));
    expect(labels('list.')).not.toContain('0');
    expect(labels('"abc".')).toEqual([]);
  });

  it('should complete a chain through several names', async () => {
    await session.run('const config: { server: { port: number } } = { server: { port: 80 } }');

    // its own come first, and what an object inherits after them
    expect(labels('config.').slice(0, 2)).toEqual(['server', 'constructor']);
    expect(labels('config.server.')[0]).toBe('port');
    expect(labels('config?.server.p')[0]).toBe('port');
  });

  it('should say what each name holds beside it', async () => {
    await session.run('const o = { n: 1, s: "x", f() {}, nested: {}, list: [] }');
    const hints = Object.fromEntries(
      (session.complete('o.', 2)?.items ?? []).map((item) => [item.label, item.hint])
    );

    expect(hints).toMatchObject({
      f: 'function',
      list: 'Array',
      n: 'number',
      nested: 'Object',
      s: 'string',
    });
  });

  it('should replace the whole name the caret is in', () => {
    const found = session.complete('console.lo|g(1)'.replace('|', ''), 'console.lo'.length);

    expect(found?.from).toBe('console.'.length);
    expect(found?.to).toBe('console.log'.length);
  });

  it('should complete a bare name from the globals, earlier declarations and keywords', async () => {
    await session.run('const reportCount = 3');
    await session.run('function reportName() {}');

    expect(labels('rep')).toEqual(expect.arrayContaining(['reportCount', 'reportName']));
    expect(labels('Obj')).toContain('Object');
    expect(labels('cons')).toEqual(expect.arrayContaining(['console', 'const']));
    expect(labels('process.ver')).toContain('version');
  });

  it('should offer a name declared above an await', async () => {
    await session.run('const awaited = await Promise.resolve(1)');

    expect(labels('awai')).toContain('awaited');
  });

  it('should not offer a name that is never declared, and not open a popup for nothing typed', () => {
    expect(labels('zzzzz')).toEqual([]);
    expect(session.complete('a + ', 4)).toBeUndefined();
    expect(session.complete('', 0)).toBeUndefined();
  });

  it('should complete a dot command at the start of a line', () => {
    expect(labels('.he')).toEqual(['.help']);
    expect(labels('.')).toEqual(['.help', '.clear', '.exit']);
    // past the first word it is a line like any other
    expect(labels('.help x')).toEqual([]);
  });

  it('should not complete inside a string or a comment', () => {
    expect(session.complete('"console.l', 10)).toBeUndefined();
    expect(session.complete('// console.l', 12)).toBeUndefined();
    expect(session.complete('`${console.l', 12)?.items.length).toBeGreaterThan(0);
  });

  it('should hide the legacy names every object has, unless an underscore asks', async () => {
    expect(labels('({}).')).toEqual([]);
    await session.run('const o = {}');

    expect(labels('o.')).not.toContain('__proto__');
    expect(labels('o.__')).toContain('__proto__');
  });

  describe('without running anything the program wrote', () => {
    it('should not call a function to complete what it returns', async () => {
      await session.run('let calls = 0; function make() { calls++; return { a: 1 } }');

      expect(labels('make().')).toEqual([]);
      expect(labels('make().a')).toEqual([]);
      expect(session.describeAt('make().a', 7)).toBeUndefined();
      expect(await session.run('calls')).toBe(0);
    });

    it('should list a getter and not read it', async () => {
      await session.run('let reads = 0; const o = { get lazy() { reads++; return 1 }, plain: 2 }');
      const found = session.complete('o.', 2)?.items ?? [];

      expect(found.find((item) => item.label === 'lazy')?.hint).toBe('getter');
      expect(session.describeAt('o.lazy', 6)?.description).toBe('getter, not read');
      // and does not follow it, which would have to read it
      expect(labels('o.lazy.')).toEqual([]);
      expect(await session.run('reads')).toBe(0);
    });

    it('should not read a getter the program put on the global, nor the first name that is one', async () => {
      await session.run(
        'let reads = 0; Object.defineProperty(globalThis, "trap", { get() { reads++; return {} }, configurable: true })'
      );

      expect(labels('trap.')).toEqual([]);
      expect(session.describeAt('trap', 4)?.description).toBe('getter, not read');
      expect(await session.run('reads')).toBe(0);
    });

    it('should not ask a proxy anything', async () => {
      await session.run(
        'let asked = 0; const p = new Proxy({}, { ownKeys() { asked++; return [] }, getPrototypeOf() { asked++; return null }, get() { asked++ }, has() { asked++; return true }, getOwnPropertyDescriptor() { asked++ } })'
      );

      expect(labels('p.')).toEqual([]);
      expect(session.describeAt('p', 1)?.description).toBe('Proxy');
      expect(session.describeAt('p.x', 3)).toBeUndefined();
      expect(await session.run('asked')).toBe(0);
    });

    it('should not run a toString the program wrote to say what a function is', async () => {
      await session.run(
        'let said = 0; function f() {}; f.toString = () => { said++; return "class X {}" }'
      );

      expect(session.describeAt('f', 1)?.description).toBe('function f, 0 parameters');
      expect(await session.run('said')).toBe(0);
    });
  });
});

describe('what is under the caret', () => {
  it('should say what a function is by its name and how many parameters it declared', () => {
    expect(session.describeAt('Math.max', 8)).toEqual({
      description: 'function max, 2 parameters',
      expression: 'Math.max',
    });
    expect(session.describeAt('console.log', 9)?.expression).toBe('console.log');
    // and the caret in the first name is on that name
    expect(session.describeAt('console.log', 3)?.expression).toBe('console');
  });

  it('should say what a value is: its typeof, or the class that made it', async () => {
    await session.run(
      'const n = 1, s = "abc", b = true, big = 10n, u = undefined, nul = null, list = [1, 2], m = new Map([[1, 2]]), d = new Date(0), o = { a: 1, b: 2 }, bare = Object.create(null), sym = Symbol("s"); class Foo {}; const foo = new Foo(); async function later() {}; function* gen() {}'
    );
    const at = (name: string): string | undefined =>
      session.describeAt(name, name.length)?.description;

    expect(at('n')).toBe('number');
    expect(at('s')).toBe('string, 3 characters');
    expect(at('b')).toBe('boolean');
    expect(at('big')).toBe('bigint');
    expect(at('u')).toBe('undefined');
    expect(at('nul')).toBe('null');
    expect(at('list')).toBe('Array(2)');
    expect(at('m')).toBe('Map(1)');
    expect(at('d')).toBe('Date');
    expect(at('o')).toBe('object, 2 keys');
    expect(at('bare')).toBe('object with no prototype');
    expect(at('sym')).toBe('symbol');
    expect(at('Foo')).toBe('class Foo');
    expect(at('foo')).toBe('Foo');
    expect(at('later')).toBe('async function later, 0 parameters');
    expect(at('gen')).toBe('function* gen, 0 parameters');
  });

  it('should read the whole name the caret is in, and a member of a chain', async () => {
    await session.run('const config = { server: { port: 80 } }');

    expect(session.describeAt('config.server.port', 16)?.expression).toBe('config.server.port');
    expect(session.describeAt('config.server.port', 16)?.description).toBe('number');
    // the caret in `server` is on `config.server`, which is all of the line up to it
    expect(session.describeAt('config.server.port', 9)?.expression).toBe('config.server');
  });

  it('should say nothing where the caret is not on a name that exists', () => {
    expect(session.describeAt('nothing', 3)).toBeUndefined();
    expect(session.describeAt('1 + 1', 2)).toBeUndefined();
    expect(session.describeAt('', 0)).toBeUndefined();
    expect(session.describeAt('"console"', 5)).toBeUndefined();
  });

  it('should answer for a binding that is declared and not yet initialized as nothing', async () => {
    await expect(session.run('early; const early = 1')).rejects.toThrow(/before initialization/);

    expect(session.describeAt('early', 5)).toBeUndefined();
  });
});

describe('the name at the caret', () => {
  it.each([
    ['con', 3, [], 'con'],
    ['a.b.c', 5, ['a', 'b'], 'c'],
    ['a.b.', 4, ['a', 'b'], ''],
    ['x?.y.z', 6, ['x', 'y'], 'z'],
    ['foo(bar.ba', 10, ['bar'], 'ba'],
    ['...rest', 7, [], 'rest'],
  ])('should read %j at %d as %j and %j', (line, cursor, chain, word) => {
    expect(referenceAt(line, cursor)).toMatchObject({ chain, word });
  });

  it.each(['foo().', 'a[0].', '"s".', '1.', '(x as Foo).', 'a.1'])(
    'should not take %j for a chain of names',
    (line) => {
      expect(referenceAt(line, line.length)).toBeUndefined();
    }
  );
});
