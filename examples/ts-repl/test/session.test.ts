import { declaredNames, isContinued, lexicalNames } from '../src/scan.ts';
import { createSession, referenceAt, type Session } from '../src/session.ts';
import { TypeScriptError } from '../src/strip.ts';
import { types } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let session: Session;
beforeEach(() => {
  session = createSession();
});

/** What a line came to, out of the box `run()` hands it back in. */
async function evaluate(code: string): Promise<unknown> {
  return (await session.run(code)).value;
}

/** The words a completion offers, in the order it offers them. */
function labels(line: string, cursor = line.length): string[] {
  return (session.complete(line, cursor)?.items ?? []).map((item) => item.label);
}

describe('running a line', () => {
  it('should strip the types and give the value of the last expression', async () => {
    expect(await evaluate('const x: number = 41')).toBeUndefined();
    expect(await evaluate('x + 1')).toBe(42);
  });

  it('should keep a binding for the next line, whichever way it was declared', async () => {
    await evaluate('let n: number = 1');
    await evaluate('var v: string = "v"');
    await evaluate('function double(a: number): number { return a * 2 }');
    await evaluate('class Point { constructor(public_: number) {} }');

    expect(await evaluate('n + 1')).toBe(2);
    expect(await evaluate('v')).toBe('v');
    expect(await evaluate('double(21)')).toBe(42);
    expect(await evaluate('typeof Point')).toBe('function');
  });

  it('should read an object literal as an object, as node does', async () => {
    expect(await evaluate('{ a: 1 }')).toEqual({ a: 1 });
    // and a block it is not one of
    expect(await evaluate('{ let inner = 5; inner }')).toBe(5);
  });

  it('should not let a type annotation, an interface or a generic reach the program', async () => {
    await evaluate('interface Pair<T> { a: T; b: T }');
    await evaluate('type Id = <T>(v: T) => T');
    expect(await evaluate('const id = <T,>(v: T): T => v; id<number>(7)')).toBe(7);
    expect(await evaluate('(1 as unknown as string).length')).toBeUndefined();
  });

  it('should wait for a top-level await, and keep what it declared', async () => {
    expect(await evaluate('await Promise.resolve(3)')).toBe(3);
    await evaluate('const x = await Promise.resolve(10)');
    expect(await evaluate('x * 2')).toBe(20);
    await evaluate('const { a, b: c } = await Promise.resolve({ a: 1, b: 2 })');
    expect(await evaluate('[a, c]')).toEqual([1, 2]);
    await evaluate('let p = await Promise.resolve(1), q = await Promise.resolve(2)');
    expect(await evaluate('p + q')).toBe(3);
    await evaluate('function afterwards() { return "ok" }\nawait null');
    expect(await evaluate('afterwards()')).toBe('ok');
  });

  it('should say, rather than guess, when a pattern is nested above an await', async () => {
    await expect(
      session.run('const { a: { b } } = await Promise.resolve({ a: { b: 1 } })')
    ).rejects.toThrow(/pattern that nests cannot be declared above an await/);
  });

  it('should print a promise a line evaluates to and not wait for it, as node does', async () => {
    // through the box: an `await` of the value itself would adopt it, which is the point
    const never = (await session.run('new Promise(() => {})')).value;
    const thenable = (await session.run('({ then() {} })')).value;
    const settled = (await session.run('Promise.resolve(3)')).value;

    expect(types.isPromise(never)).toBe(true);
    expect(types.isPromise(settled)).toBe(true);
    expect(thenable).toHaveProperty('then');
    // and an await in the line is what waits
    expect(await evaluate('await Promise.resolve(3)')).toBe(3);
  });

  it('should wait for an await that is followed by a bracket, which a script reads as a call', async () => {
    await evaluate('const p = Promise.resolve(5)');

    expect(await evaluate('await (p)')).toBe(5);
    expect(await evaluate('await [p][0]')).toBe(5);
    expect(await evaluate('await (async () => 7)()')).toBe(7);
  });

  it('should end a function or class declared above an await at its brace, so what follows is not joined to it', async () => {
    // an `await` after the body used to be refused as a syntax error
    await evaluate('function one() { return 1 } await one()');
    // and a bracket after it called the function, or indexed the class
    await evaluate('function two() { return 2 } (await Promise.resolve(0))');
    await evaluate('class Three {} [await Promise.resolve(0)]');

    expect(await evaluate('typeof one')).toBe('function');
    expect(await evaluate('typeof two')).toBe('function');
    expect(await evaluate('typeof Three')).toBe('function');
  });

  it('should lift a declaration that follows a function or class body on the same line', async () => {
    // with no `;` after the brace, the `const` used to be read as part of the function's
    // statement, left a local of the wrapper, and gone by the next line
    await evaluate('function g() { return 1 } const viaG = await g()');
    await evaluate('class H { v = 2 } let viaH = await Promise.resolve(new H().v)');
    // and with nothing at all between the brace and the keyword
    await evaluate('function k() { return 3 }var viaK = await k()');

    expect(await evaluate('[viaG, viaH, viaK]')).toEqual([1, 2, 3]);
    expect(await evaluate('[typeof g, typeof H, typeof k]')).toEqual([
      'function',
      'function',
      'function',
    ]);
    // and without an `await`, completion and shadowing see it too
    expect(declaredNames('function f() {} const x = 1')).toEqual(['f', 'x']);
    expect(lexicalNames('class C {} let y = 2')).toEqual(['C', 'y']);
  });

  it('should wait for an await followed by a bracket on a line that also declares a function or class', async () => {
    // a script reads each of these as a call of a function called `await`, which compiles
    await evaluate('function four() { return 4 }; const fourth = await (Promise.resolve(four()))');
    await evaluate('class Five {}; const fifth = await (Promise.resolve(5))');
    await evaluate('function six() {}\nconst sixth = await [Promise.resolve(6)][0]');
    // and so is one inside a bracket that is not the declared body
    await evaluate('function nine() {}; const ninth = String(await (Promise.resolve(9)))');
    await evaluate('class Ten {}; const tenth = { v: await [Promise.resolve(10)][0] }');

    expect(await evaluate('[fourth, fifth, sixth]')).toEqual([4, 5, 6]);
    expect(await evaluate('[ninth, tenth.v]')).toEqual(['9', 10]);
    expect(await evaluate('[typeof four, typeof Five, typeof six]')).toEqual([
      'function',
      'function',
      'function',
    ]);
    // inside the body the `await` is the function's own, and the line runs as written: its
    // `const` stays one, where a lifted line would have made it a global to assign to
    await evaluate(
      'async function seven() { return await (Promise.resolve(7)) }; const eighth = 8'
    );
    expect(await evaluate('await seven()')).toBe(7);
    await expect(session.run('const eighth = 9')).rejects.toThrow(/already been declared/);
  });

  it('should give an undeclared declarator undefined beside one that has a value', async () => {
    await evaluate('let a1, b1 = await Promise.resolve(2)');

    expect(await evaluate('[a1, b1]')).toEqual([undefined, 2]);
  });

  it('should keep the strings, templates and regular expressions of a declaration above an await', async () => {
    await evaluate('const greeting = await Promise.resolve("hello, world")');
    await evaluate('const rx = await Promise.resolve(/ab+c/g)');
    await evaluate(
      'let a = "x, y", b = await Promise.resolve(`t${1 + 1}`) // = a comment, and a ;'
    );
    await evaluate('const os = await import("node:path")');
    await evaluate('const o = await Promise.resolve({ k: "v=1", list: ["a", "b"] })');

    expect(await evaluate('greeting')).toBe('hello, world');
    expect(String(await evaluate('rx'))).toBe('/ab+c/g');
    expect(await evaluate('[a, b]')).toEqual(['x, y', 't2']);
    expect(await evaluate('typeof os.sep')).toBe('string');
    expect(await evaluate('o')).toEqual({ k: 'v=1', list: ['a', 'b'] });
    // and a line that mixes a plain declaration, with a string, and an await
    await evaluate('const msg = "hi"; await Promise.resolve(msg)');
    expect(await evaluate('msg')).toBe('hi');
  });

  it('should declare an async function whose body awaits, and a class with an async method', async () => {
    await evaluate(
      'async function load(u: string) {\n  const r = await (Promise.resolve(u))\n  return r\n}'
    );
    await evaluate('class Api { async get() { return await 1 } }');
    await evaluate('const arrow = async () => { return await Promise.resolve("url") }');

    expect(await evaluate('typeof load')).toBe('function');
    expect(await evaluate('typeof Api')).toBe('function');
    expect(await evaluate('await load("x")')).toBe('x');
    // a `const` stays one: this is a script, and not the body of a function
    await expect(session.run('const arrow = 2')).rejects.toThrow(/already been declared/);
  });

  it('should run a dynamic import, which a script cannot do by itself', async () => {
    const path = (await evaluate('(await import("node:path")).sep')) as string;
    expect(path.length).toBe(1);
  });

  it('should say what an enum cannot be, instead of a raw syntax error', async () => {
    const error = await evaluate('enum Color { Red }').catch((e: unknown) => e);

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
    await evaluate('const keep = 1');

    const error = await evaluate('const = ').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SyntaxError);
    expect((error as Error).message).not.toMatch(/nests/);
    expect(await evaluate('keep')).toBe(1);
  });

  it('should refuse to declare a name twice, as node does', async () => {
    await evaluate('const once = 1');

    await expect(session.run('const once = 2')).rejects.toThrow(/already been declared/);
  });

  it('should forget every binding on reset', async () => {
    await evaluate('const gone = 1');
    session.reset();

    await expect(session.run('gone')).rejects.toThrow(/gone is not defined/);
    expect(await evaluate('typeof console.log')).toBe('function');
  });

  it('should give the program the console, and a require', async () => {
    expect(await evaluate('typeof console.log')).toBe('function');
    expect(await evaluate('require("node:path").sep.length')).toBe(1);
    expect(await evaluate('typeof process.argv')).toBe('object');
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
    [
      'a regular expression after a paren, which a lexer reads as a division',
      'if (ok) /\\(/.test(s)',
    ],
    ['a bracket the lexer counts open and the engine finishes', 'while (i--) /[(]/.exec(s)'],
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
    await evaluate('const list = [1, 2, 3]');

    expect(labels('list.')).toEqual(expect.arrayContaining(['length', 'map', 'push', 'toString']));
    expect(labels('list.')).not.toContain('0');
    expect(labels('"abc".')).toEqual([]);
  });

  describe('a value with an index per element', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('should not list the indexes of a typed array or a long string, which is one name per element', async () => {
      await evaluate('const bytes = new Uint8Array(20_000)');
      await evaluate('const text = "x".repeat(20_000)');
      const listed = vi.spyOn(Object, 'getOwnPropertyNames');

      expect(labels('bytes.')).toEqual(expect.arrayContaining(['length', 'subarray']));
      expect(labels('text.')).toEqual(expect.arrayContaining(['length', 'slice']));

      const longest = Math.max(...listed.mock.results.map(({ value }) => (value as []).length));
      expect(longest).toBeLessThan(1000);
    });
  });

  it('should complete a chain through several names', async () => {
    await evaluate('const config: { server: { port: number } } = { server: { port: 80 } }');

    // its own come first, and what an object inherits after them
    expect(labels('config.').slice(0, 2)).toEqual(['server', 'constructor']);
    expect(labels('config.server.')[0]).toBe('port');
    expect(labels('config?.server.p')[0]).toBe('port');
  });

  it('should say what each name holds beside it', async () => {
    await evaluate('const o = { n: 1, s: "x", f() {}, nested: {}, list: [] }');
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
    await evaluate('const reportCount = 3');
    await evaluate('function reportName() {}');

    expect(labels('rep')).toEqual(expect.arrayContaining(['reportCount', 'reportName']));
    expect(labels('Obj')).toContain('Object');
    expect(labels('cons')).toEqual(expect.arrayContaining(['console', 'const']));
    expect(labels('process.ver')).toContain('version');
  });

  it('should offer a name declared above an await', async () => {
    await evaluate('const awaited = await Promise.resolve(1)');

    expect(labels('awai')).toContain('awaited');
  });

  it('should not offer a name that is never declared, and not open a popup for nothing typed', () => {
    expect(labels('zzzzz')).toEqual([]);
    expect(session.complete('a + ', 4)).toBeUndefined();
    expect(session.complete('', 0)).toBeUndefined();
  });

  it('should complete a dot command at the start of a line', () => {
    expect(labels('.he')).toEqual(['.help']);
    expect(labels('.')).toEqual(['.help', '.clear', '.load', '.save', '.exit']);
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
    await evaluate('const o = {}');

    expect(labels('o.')).not.toContain('__proto__');
    expect(labels('o.__')).toContain('__proto__');
  });

  describe('without running anything the program wrote', () => {
    it('should not call a function to complete what it returns', async () => {
      await evaluate('let calls = 0; function make() { calls++; return { a: 1 } }');

      expect(labels('make().')).toEqual([]);
      expect(labels('make().a')).toEqual([]);
      expect(session.describeAt('make().a', 7)).toBeUndefined();
      expect(await evaluate('calls')).toBe(0);
    });

    it('should list a getter and not read it', async () => {
      await evaluate('let reads = 0; const o = { get lazy() { reads++; return 1 }, plain: 2 }');
      const found = session.complete('o.', 2)?.items ?? [];

      expect(found.find((item) => item.label === 'lazy')?.hint).toBe('getter');
      expect(session.describeAt('o.lazy', 6)?.description).toBe('getter, not read');
      // and does not follow it, which would have to read it
      expect(labels('o.lazy.')).toEqual([]);
      expect(await evaluate('reads')).toBe(0);
    });

    it('should not read a getter the program put on the global, nor the first name that is one', async () => {
      await evaluate(
        'let reads = 0; Object.defineProperty(globalThis, "trap", { get() { reads++; return {} }, configurable: true })'
      );

      expect(labels('trap.')).toEqual([]);
      expect(session.describeAt('trap', 4)?.description).toBe('getter, not read');
      expect(await evaluate('reads')).toBe(0);
    });

    /** Sets a counter up, runs `setup`, and says how many times the program's code ran. */
    async function ran(setup: string, ask: () => void): Promise<number> {
      // `void 0`: a line that came to the global would be asked for its `then` by the `await`
      // that hands it to this test, and a trap on it would count that
      await evaluate(`var hits = 0; ${setup}; void 0`);
      ask();
      return (await evaluate('hits')) as number;
    }

    it('should not read the name a class declares as a static getter', async () => {
      const hits = await ran(
        'class Foo { static get name() { hits++; return "x" } }; var f = new Foo(); var holder = { f }',
        () => {
          session.describeAt('f', 1);
          session.complete('holder.', 7);
        }
      );

      expect(hits).toBe(0);
    });

    it('should not ask a proxy that is a constructor property anything', async () => {
      const hits = await ran(
        'var o = { constructor: new Proxy(function () {}, { get() { hits++; return "P" } }) }',
        () => session.describeAt('o', 1)
      );

      expect(hits).toBe(0);
    });

    it('should not read a global the program has redefined as a getter, even one the REPL installed', async () => {
      const hits = await ran(
        'Object.defineProperty(globalThis, "process", { get() { hits++; return {} }, configurable: true })',
        () => {
          session.complete('process.', 8);
        }
      );

      expect(hits).toBe(0);
      // the program's getter is a getter and not the REPL's own, which it is no longer
      expect(session.describeAt('process', 7)?.description).toBe('getter, not read');
    });

    it('should not read a getter on a prototype of the global', async () => {
      const hits = await ran(
        'Object.defineProperty(Object.prototype, "boom", { get() { hits++; return 1 }, configurable: true })',
        () => {
          session.describeAt('boom', 4);
          session.complete('boo', 3);
        }
      );

      expect(hits).toBe(0);
    });

    it('should not ask a proxy the global inherits from anything', async () => {
      const hits = await ran(
        'Object.setPrototypeOf(globalThis, new Proxy({}, { has() { hits++; return false }, get() { hits++ }, getPrototypeOf() { hits++; return null } }))',
        () => {
          session.complete('zzz', 3);
          session.complete('zzz.', 4);
          session.describeAt('zzz', 3);
        }
      );

      expect(hits).toBe(0);
    });

    it('should not read a getter on the Object.prototype of the host, which a value from it reaches', async () => {
      const hits = await ran(
        'Object.defineProperty(Object.getPrototypeOf(Object.getPrototypeOf(console)), "viaHost", { get() { hits++; return {} }, configurable: true })',
        () => {
          session.describeAt('viaHost', 7);
          session.complete('viaHost.', 8);
          session.complete('viaHos', 6);
        }
      );
      // the host's prototype, put back for the next test
      delete (Object.prototype as Record<string, unknown>).viaHost;

      expect(hits).toBe(0);
    });

    it('should read a const, a let or a class that shadows a global, and not the global', async () => {
      await evaluate('globalThis.cfg = { fromGlobal: 1 }; const cfg = { fromConst: 2 }');
      await evaluate('const crypto = { mine: 1 }; class performance { static own = 1 }');

      expect(labels('cfg.')[0]).toBe('fromConst');
      expect(session.describeAt('cfg', 3)?.description).toBe('object, 1 key');
      expect(labels('crypto.')[0]).toBe('mine');
      expect(session.describeAt('performance', 11)?.description).toBe('class performance');
    });

    it('should not evaluate a word that is not a variable', () => {
      expect(session.describeAt('debugger', 8)).toBeUndefined();
    });

    it('should not evaluate globalThis, which a program can rebind', async () => {
      const hits = await ran(
        'Object.defineProperty(globalThis, "globalThis", { get() { hits++; return this }, configurable: true })',
        () => {
          session.complete('Math.', 5);
          session.complete('Mat', 3);
          session.describeAt('Math.max', 8);
        }
      );

      expect(hits).toBe(0);
    });

    it('should not offer a name that is not an identifier, which `.name` cannot spell', async () => {
      await evaluate('const odd = { "foo-bar": 1, ok: 2 }');

      expect(labels('odd.')).toContain('ok');
      expect(labels('odd.')).not.toContain('foo-bar');
    });

    it('should not ask a proxy anything', async () => {
      await evaluate(
        'let asked = 0; const p = new Proxy({}, { ownKeys() { asked++; return [] }, getPrototypeOf() { asked++; return null }, get() { asked++ }, has() { asked++; return true }, getOwnPropertyDescriptor() { asked++ } })'
      );

      expect(labels('p.')).toEqual([]);
      expect(session.describeAt('p', 1)?.description).toBe('Proxy');
      expect(session.describeAt('p.x', 3)).toBeUndefined();
      expect(await evaluate('asked')).toBe(0);
    });

    it('should not run a toString the program wrote to say what a function is', async () => {
      await evaluate(
        'let said = 0; function f() {}; f.toString = () => { said++; return "class X {}" }'
      );

      expect(session.describeAt('f', 1)?.description).toBe('function f, 0 parameters');
      expect(await evaluate('said')).toBe(0);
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
    await evaluate(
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
    await evaluate('const config = { server: { port: 80 } }');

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
