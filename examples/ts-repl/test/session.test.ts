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

  describe('a line that starts with a brace', () => {
    it.each([
      ['two properties', '{ a: 1, b: 2 }', { a: 1, b: 2 }],
      ['json', '{ "name": "x", "deps": {} }', { name: 'x', deps: {} }],
      ['rows', '{\n  a: 1,\n  b: [1, 2]\n}', { a: 1, b: [1, 2] }],
      ['a method', '{ a: 1, f() { return 1 } }', { a: 1, f: expect.any(Function) }],
      ['an await', '{ a: await 1, b: 2 }', { a: 1, b: 2 }],
    ])('should run an object with %s as an object, as node does', async (_, line, expected) => {
      expect(await evaluate(line)).toEqual(expected);
    });

    it('should run a block that is not an object', async () => {
      expect(await evaluate('{ let inner = 1; inner + 1 }')).toBe(2);
    });
  });

  describe('a pattern nested above an await', () => {
    it('should keep every name of a nested pattern, as node does', async () => {
      await evaluate(
        'const { a: { b }, c: [d, { e }] } = await Promise.resolve({ a: { b: 1 }, c: [2, { e: 3 }] })'
      );

      expect(await evaluate('[b, d, e]')).toEqual([1, 2, 3]);
    });

    it('should keep the names of a pattern with defaults, a rest, a computed key and a hole', async () => {
      await evaluate(
        'const { a: { b = 5 } = {}, ...others } = await Promise.resolve({ z: 1, y: 2 }); let [, [f = 7], ...tail] = await Promise.resolve([0, [], 8, 9])'
      );
      await evaluate("const { ['k' + 1]: { m } } = await Promise.resolve({ k1: { m: 4 } })");

      expect(await evaluate('[b, others, f, tail, m]')).toEqual([5, { z: 1, y: 2 }, 7, [8, 9], 4]);
    });

    it('should read the names of a nested pattern for completion too', () => {
      expect(declaredNames('const { a: { b }, c: [d] } = x')).toEqual(['b', 'd']);
    });
  });

  describe('a declaration of a pattern after a line that has no semicolon', () => {
    it('should not be taken for a call or an index of the line above', async () => {
      await evaluate('const pp = await Promise.resolve([1, 2])\nconst [a1, b1] = pp');
      await evaluate('const oo = await Promise.resolve({ k: 1 })\nconst { k } = oo');
      await evaluate('if (await Promise.resolve(true)) var [c1] = [9]\nelse var [c2] = [0]');

      expect(await evaluate('[a1, b1, k, c1]')).toEqual([1, 2, 1, 9]);
    });
  });

  describe('a declaration that ends a line in a comma', () => {
    // SIG-871: it ended at the line break, so `b` was a bare read and a ReferenceError
    it('should go on to the declarators on the next line, as node does', async () => {
      await evaluate('var ta = 1,\n tb\nawait null');
      expect(await evaluate('[ta, typeof tb, "tb" in globalThis]')).toEqual([1, 'undefined', true]);

      await evaluate('let tc = 1, // one\n  td = await Promise.resolve(2)\ntc + td');
      expect(await evaluate('[tc, td]')).toEqual([1, 2]);

      // a comma inside a bracket was never the end of anything
      await evaluate('const te = [1,\n 2], tf = await Promise.resolve(3)');
      expect(await evaluate('[te, tf]')).toEqual([[1, 2], 3]);
    });
  });

  describe('the value of a line that has an await', () => {
    it('should print the last expression after a declaration, as node does', async () => {
      expect(await evaluate('const one = await Promise.resolve(1); one + 1')).toBe(2);
      expect(await evaluate('one')).toBe(1);
      expect(await evaluate('let two = await Promise.resolve(2)\ntwo * 5')).toBe(10);
    });

    it('should print what an assignment came to, and undefined for a declaration', async () => {
      expect(await evaluate('seven = await Promise.resolve(7)')).toBe(7);
      expect(await evaluate('const eight = await Promise.resolve(8)')).toBeUndefined();
      expect(
        await evaluate('const nine = await Promise.resolve(9); const ten = 10')
      ).toBeUndefined();
      expect(await evaluate('function f() {}\nconst x = await 0')).toBeUndefined();
    });

    it('should print the expression of a statement that runs over lines', async () => {
      expect(
        await evaluate(
          'const list = await Promise.resolve([1, 2, 3])\nlist\n  .map((n) => n * 2)\n  .join()'
        )
      ).toBe('2,4,6');
      expect(await evaluate('const base = await Promise.resolve(1)\nbase +\n  1')).toBe(2);
    });

    it('should not take what a line break continues for a statement of its own', async () => {
      // `-1` would be a statement, and the value; it is `a - 1`
      expect(await evaluate('const a = await Promise.resolve(5); a\n- 1')).toBe(4);
    });

    it('should print nothing for a line that ends in a statement that is not an expression', async () => {
      expect(
        await evaluate('const w = await Promise.resolve(3); if (w) { w + 1 }')
      ).toBeUndefined();
      expect(
        await evaluate('const items = await Promise.resolve([1]); for (const n of items) n')
      ).toBeUndefined();
    });

    it.each([
      ['a string', 'const s1 = await Promise.resolve("ab"); "x" + s1', 'xab'],
      ['a regular expression', 'const s2 = await Promise.resolve("ab"); /a/.test(s2)', true],
      ['a template', 'const n3 = await Promise.resolve(3); `total: ${n3}`', 'total: 3'],
      ['a string alone', 'const q4 = await Promise.resolve(3); "done"', 'done'],
      ['a comment after the `;`', 'const c5 = await Promise.resolve(5); c5; // done', 5],
      ['a comment on its own line', 'const c6 = await Promise.resolve(6)\n// next\nc6 * 2', 12],
    ])(
      'should print the value of a last statement that begins with %s',
      async (_, line, expected) => {
        expect(await evaluate(line)).toBe(expected);
      }
    );

    it('should keep the body of a loop or a branch with no braces, which a line break does not end', async () => {
      await evaluate(
        'var hits = []; const us = await Promise.resolve([1, 2, 3])\nfor (const u of us)\n  hits.push(u)'
      );
      await evaluate('var n2 = 0; const lim = await Promise.resolve(3)\nwhile (n2 < lim)\n  n2++');

      expect(await evaluate('hits')).toEqual([1, 2, 3]);
      expect(await evaluate('n2')).toBe(3);
      expect(
        await evaluate('const w = await Promise.resolve(0)\nif (w)\n  1\nelse\n  2')
      ).toBeUndefined();
    });

    it('should keep a pattern on a line of its own that is the body of a head', async () => {
      await evaluate(
        'var hit = "no"; if (await Promise.resolve(false))\n  var [g1] = [(hit = "yes")]'
      );
      await evaluate('if (await Promise.resolve(false))\n  var { g2 } = { g2: 1 }');
      await evaluate(
        'var k = 0; for (const u of await Promise.resolve([1, 2]))\n  var [f1] = [(k += u)]'
      );

      expect(await evaluate('[hit, typeof g2, f1, k]')).toEqual(['no', 'undefined', 3, 3]);
    });

    it('should print a promise that is the value, and not wait for it', async () => {
      const promise = (await session.run('const aa = await 1; Promise.resolve(3)')).value;
      const never = (await session.run('const bb = await 1; new Promise(() => {})')).value;

      expect(types.isPromise(promise)).toBe(true);
      expect(types.isPromise(never)).toBe(true);
    });

    it('should return the value of a function called after it is declared', async () => {
      expect(
        await evaluate(
          'function twice(n: number) { return n * 2 }\ntwice(await Promise.resolve(4))'
        )
      ).toBe(8);
    });
  });

  describe('a function declared on the line', () => {
    it('should be there before the line runs, as it is in node', async () => {
      expect(
        await evaluate('const r = await later(); function later() { return Promise.resolve(7) }; r')
      ).toBe(7);
      expect(await evaluate('r')).toBe(7);
      expect(await evaluate('typeof later')).toBe('function');
    });

    it('should hoist an async function and a generator, each past what is before it', async () => {
      await evaluate(
        'const got = [await a(), [...g()]]\nasync function a() { return 1 }\nfunction* g() { yield 2 }'
      );

      expect(await evaluate('got')).toEqual([1, [2]]);
    });

    // the function is cut out of where it was, and a line above with no `;` would run
    // into a line below that starts with a bracket -- one expression, where node has two
    it('should keep the statements on either side of it apart', async () => {
      await evaluate('var seen = []');
      expect(
        await evaluate(
          'const xs = await Promise.resolve([1])\nfunction show(x) { seen.push(x) }\n[1, 2].forEach(show)\nxs'
        )
      ).toEqual([1]);
      expect(await evaluate('seen')).toEqual([1, 2]);
      expect(
        await evaluate('const n = await Promise.resolve(2)\nfunction id(x) { return x }\n(n)')
      ).toBe(2);
    });

    it('should leave a class where it is, which is not there before the line runs', async () => {
      await expect(
        session.run('const made = new K(await Promise.resolve(1)); class K {}')
      ).rejects.toThrow(/K is not defined|before initialization/);
    });
  });

  describe('a var below the top level', () => {
    it('should keep a var in a block, as node does', async () => {
      await evaluate('if (true) { var inBlock = await Promise.resolve(3) }');

      expect(await evaluate('inBlock')).toBe(3);
    });

    // found in review of PR #802: the name was copied with the comment after it, so the
    // rewrite was `acc // total = typeof acc // total ...` and only a bare read was left
    it('should keep a comment after a var with no value out of what it is rewritten to', async () => {
      await evaluate(
        'for (let n = 0; n < 3; n++) { var acc // total\n acc = (acc ?? 0) + n; await null }'
      );
      expect(await evaluate('acc')).toBe(3);

      await evaluate('var top // note\nawait null');
      expect(await evaluate('typeof top')).toBe('undefined');
      expect(await evaluate('"top" in globalThis')).toBe(true);
    });

    // and a pattern is wrapped in parentheses, which a `//` after it would have commented out
    it('should keep a comment after a pattern out of the parentheses it is wrapped in', async () => {
      expect(await evaluate('const { q } = await Promise.resolve({ q: 1 }) // c\nq')).toBe(1);
    });

    // SIG-871: the line ended at the first line break, so `b` was a bare read on the next row
    it('should declare the declarators a trailing comma leaves for the next line', async () => {
      await evaluate('if (true) { var nb1 = 1,\n nb2\n await null }');
      expect(await evaluate('[nb1, typeof nb2, "nb2" in globalThis]')).toEqual([
        1,
        'undefined',
        true,
      ]);

      await evaluate('if (true) { var nb3 = 1, // one\n nb4 = await Promise.resolve(4) }');
      expect(await evaluate('[nb3, nb4]')).toEqual([1, 4]);
    });

    it.each([
      ['a branch with no block', 'if (true) var viaIf = await Promise.resolve(1)', 'viaIf', 1],
      ['an else', 'if (false) {} else { var viaElse = await Promise.resolve(2) }', 'viaElse', 2],
      ['a loop', 'for (var i = 0; i < 3; i++) { await null; var last = i }', '[i, last]', [3, 2]],
      ['the head of a loop', 'for (var j = await Promise.resolve(2); j > 0; j--) {}', 'j', 0],
      ['a for of', 'for (var each of [1, 2]) { await null }', 'each', 2],
      ['a for in', 'for (var key in { p: 1, q: 2 }) { await null }', 'key', 'q'],
      ['a for of with a pattern', 'for (var { n } of [{ n: 5 }]) { await null }', 'n', 5],
      [
        'a try and its catch',
        'try { var viaTry = await Promise.resolve(3) } catch { var viaCatch = 0 }',
        'viaTry',
        3,
      ],
      [
        'a switch',
        'switch (await Promise.resolve(1)) { case 1: var viaCase = "one" }',
        'viaCase',
        'one',
      ],
      ['a bare block', '{ var bare = await Promise.resolve(6) }', 'bare', 6],
      [
        'several declarators',
        'if (true) { var s1 = 1, s2 = await Promise.resolve(2) }',
        '[s1, s2]',
        [1, 2],
      ],
      ['a pattern', 'if (true) { var { p1 } = await Promise.resolve({ p1: 8 }) }', 'p1', 8],
      [
        'a block inside a block',
        'if (true) { if (true) { var deep = await Promise.resolve(9) } }',
        'deep',
        9,
      ],
    ])('should keep a var in %s', async (_, line, read, expected) => {
      await evaluate(line);

      expect(await evaluate(read)).toEqual(expected);
    });

    it('should not reset a var with no initializer that a loop reaches again', async () => {
      await evaluate('for (let n = 0; n < 3; n++) { var acc; acc = (acc ?? 0) + n; await null }');

      expect(await evaluate('acc')).toBe(3);
    });

    it('should leave a var in a function as the function own', async () => {
      await evaluate(
        'const inner = await Promise.resolve(() => { var hidden = 1; return hidden })'
      );
      await evaluate(
        'const viaFunction = await Promise.resolve(function () { if (true) { var hidden2 = 1 } })'
      );
      await evaluate('const viaMethod = await Promise.resolve({ m() { var hidden3 = 1 } })');

      await evaluate(
        'function viaDeclaration() { var hidden4 = 1 }\nclass Holder { method() { var hidden5 = 1 } }\nconst viaArrow = () => { var hidden6 = 1 }\nviaDeclaration(); new Holder().method(); viaArrow()\nawait null'
      );
      expect(await evaluate('[typeof hidden4, typeof hidden5, typeof hidden6]')).toEqual([
        'undefined',
        'undefined',
        'undefined',
      ]);
      expect(await evaluate('typeof hidden')).toBe('undefined');
      expect(await evaluate('typeof hidden2')).toBe('undefined');
      expect(await evaluate('typeof hidden3')).toBe('undefined');
    });

    it('should not take a property called var, or a word that contains it', async () => {
      await evaluate(
        'const o = await Promise.resolve({ var: 1 }); o.var = 2; const variable = o.var'
      );

      expect(await evaluate('[o.var, variable]')).toEqual([2, 2]);
    });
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
    ['an open paren after an operator', 'foo(\n  a +'],
    ['an open object that wants a value', 'const o = {\n  a: 1,\n  b:'],
    ['an open paren with an await', 'foo(await x,'],
    ['an open paren the engine would call missing', 'foo(1'],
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

  // a regular expression after a paren is read as a division, so its bracket is counted open
  // -- and a line that also has a syntax error of its own used to be held, for ever
  it.each([
    ['a regular expression after a paren and a stray word', 'if (ok) /\\(/.test(s) foo bar'],
    ['a regular expression after a paren and a stray number', 'while (i--) /[(]/.exec(s) 1 2'],
    ['a bracket that is closed and one that is not mended by a row', 'foo(1 2'],
    ['an error on the second row', 'const a = 1\nif (ok) /\\(/.test(s) foo bar'],
    ['an error inside a body', 'function f() {\n  if (ok) /\\(/.test(s) foo bar\n}'],
    ['an error after an open bracket', 'foo(\n  1 2'],
  ])('should run %s, so the error is shown rather than the prompt held', (_, text) => {
    expect(isContinued(text)).toBe(false);
  });

  // the stripper reads a brace as a block, and its error in an object is at a character
  it.each([
    ['an object on a line', '{ a: 1, b: {'],
    ['an object over rows', '{\n  a: 1,\n  b: {'],
    ['a json paste', '{ "name": "x", "deps": {'],
    ['an object with an array', '{ a: 1, b: ['],
    ['a block', '{ let a = 1;\n  foo('],
  ])('should continue on %s that starts with a brace', (_, text) => {
    expect(isContinued(text)).toBe(true);
  });

  it.each([
    ['a method with a regular expression after a paren', '{ a: 1, f() { if (ok) /\\(/.test(s) } }'],
    ['an arrow with one', '{ a: 1, b: () => { if (ok) /[(]/.test(s) } }'],
  ])('should not continue on a complete object with %s', (_, text) => {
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

describe('a primitive literal before the dot', () => {
  it.each([
    ['a string', "'abc'.", 'toUpperCase'],
    ['a string in double quotes', '"abc".', 'padStart'],
    ['a template without a substitution', '`abc`.', 'slice'],
    ['a string in parentheses', "('abc').", 'trim'],
    ['a number in parentheses', '(42).', 'toFixed'],
    ['a number in two', '((42)).', 'toFixed'],
    ['a number with its decimal point', '42..', 'toFixed'],
    ['a decimal', '1.5.', 'toFixed'],
    ['a hexadecimal number', '0xff.', 'toString'],
    ['a bigint', '10n.', 'toLocaleString'],
    ['a boolean', 'true.', 'valueOf'],
    ['a boolean in parentheses', '(false).', 'valueOf'],
    ['a string after an operator', "x + 'abc'.", 'endsWith'],
    ['a string in a call', "log('abc'.", 'repeat'],
    ['a string after an optional dot', "'abc'?.", 'at'],
    ['a number after an arrow', 'x => (42).', 'toFixed'],
    ['a number after a comparison', 'a > (42).', 'toFixed'],
    ['a string after a negation', "!('abc').", 'trim'],
    ['a string after a spread', "[...('abc').", 'trim'],
  ])('should offer the properties of %s', (_, line, expected) => {
    expect(labels(line)).toContain(expected);
  });

  it('should offer the methods of the kind and not of another', () => {
    expect(labels("'abc'.")).not.toContain('toFixed');
    expect(labels('(42).')).not.toContain('toUpperCase');
    expect(labels("'abc'.")).toEqual(expect.arrayContaining(['length', 'charAt', 'toString']));
  });

  it('should narrow by what is typed, and follow a name after the literal', () => {
    expect(labels("'abc'.to")).toEqual(expect.arrayContaining(['toUpperCase', 'toString']));
    expect(labels("'abc'.to").every((name) => name.toLowerCase().startsWith('to'))).toBe(true);
    // `length` is a number, and its methods are a number's
    expect(labels("'abc'.length.")).toContain('toFixed');
    expect(labels("'abc'.length.")).not.toContain('toUpperCase');
  });

  it('should say what the member of a literal is in the footer, under the literal as typed', () => {
    const at = (line: string): unknown => session.describeAt(line, line.length);

    expect(at("'abc'.length")).toEqual({ description: 'number', expression: "'abc'.length" });
    expect(at('(42).toFixed')).toEqual({
      description: 'function toFixed, 1 parameter',
      expression: '(42).toFixed',
    });
  });

  it.each([
    ['a number and its decimal point', '42.'],
    ['a call with a number for an argument', 'f(42).'],
    ['a call of what a call returned', 'f()(42).'],
    ['an optional call', 'f?.(42).'],
    ['a call with a type argument', "f<string>('abc')."],
    ['a call of a non-null name', "f!('abc')."],
    ['a call of a function expression', "x = function () {}('abc')."],
    ['an index', 'a[0].'],
    ['a tagged template, which is a call', 'tag`abc`.'],
    ['a template with a substitution, which is not read', '`a${1}`.'],
    ['a string that is not closed', "'abc."],
    ['a regular expression, which is not a primitive', '/a/.'],
    ['null, which has no properties', 'null.'],
    ['a property that is called true', 'a.true.'],
    ['a sum, which is not a literal', '(1 + 2).'],
    ['a string inside a string', "const s = \"'abc'."],
  ])('should offer nothing after %s', (_, line) => {
    expect(labels(line)).toEqual([]);
  });

  it('should offer what the program added to the prototype of the kind', async () => {
    await evaluate('String.prototype.shout = function () { return this.toUpperCase() }');

    expect(labels("'abc'.sh")).toEqual(['shout']);
    expect(labels('(42).sh')).toEqual([]);
  });

  it('should read a getter on the prototype as a getter and not run it', async () => {
    await evaluate(
      'var hits = 0; Object.defineProperty(String.prototype, "sneaky", { get() { hits++; return {} }, configurable: true })'
    );

    expect(session.complete("'abc'.sneak", 11)?.items).toEqual([
      { hint: 'getter', label: 'sneaky' },
    ]);
    // nothing follows a getter, since following it would be reading it
    expect(session.complete("'abc'.sneaky.", 13)).toBeUndefined();
    expect(session.describeAt("'abc'.sneaky", 12)).toEqual({
      description: 'getter, not read',
      expression: "'abc'.sneaky",
    });
    expect(await evaluate('hits')).toBe(0);
  });

  it('should take a literal for what starts a reference, with the names after it', () => {
    expect(referenceAt("'abc'.length.", 13)).toMatchObject({
      chain: ['length'],
      literal: { start: 0 },
      word: '',
    });
    expect(referenceAt('x + (42).to', 11)).toMatchObject({
      chain: [],
      literal: { start: 4 },
      word: 'to',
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

  it.each(['foo().', 'a[0].', '1.', '(x as Foo).', 'a.1'])(
    'should not take %j for a chain of names',
    (line) => {
      expect(referenceAt(line, line.length)).toBeUndefined();
    }
  );
});
