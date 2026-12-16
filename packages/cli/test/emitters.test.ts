/**
 * The two emitters, held against each other over a corpus.
 *
 * This is the mechanical answer SIG-72 asks for, and it is worth saying why it
 * has to be mechanical: nothing about the two emitters makes divergence loud.
 * A compiled template that builds a slightly different tree renders, lays out
 * and paints perfectly happily -- it is just not the UI the author wrote, and
 * the only person who finds out is the one who ran `sigil build` and noticed
 * their app changed.
 *
 * So both paths are generated from `template-corpus.ts` and neither is written
 * by hand. For every entry:
 *
 * - **interpreted** is `emit(parse(...))`, which is what `` ui`...` `` is.
 * - **analyzed** is `emit(analyze(parse(...)))`, which pins the analysis pass
 *   as a pure optimizer -- it is allowed to rewrite the IR and not allowed to
 *   change what the IR builds.
 * - **compiled** is the build emitter's output, imported as a real module.
 *
 * All three are built under their own root with their own signals, rendered,
 * written to, and rendered again -- because a frontend that built the tree
 * correctly and wired no effects would pass on the first frame alone. What is
 * compared is the element structure, every element's resolved style, and the
 * painted grid in full colour, which is the three things the ticket names.
 *
 * The generated modules are written under `fixtures/template/out/`, which is
 * ignored, and imported rather than spawned: both paths resolve
 * `@ttylabs/sigil` through the same package instance, which is what makes
 * `instanceof Element` mean the same thing in both.
 *
 * One thing the corpus deliberately does *not* cover: a `ui` template written
 * *inside* an interpolation is printed back verbatim and stays interpreted. An
 * expression is not the compiler's to read, and `findTemplates()` in
 * `@ttylabs/cli/build` -- which is what finds templates in a file -- claims the
 * outermost one and does not descend into it. That is deliberate rather than a
 * gap: the outer template's expression source is a span of the original module,
 * so it still holds the inner template's text, and compiling both would splice
 * the inner one twice.
 */

import { analyze, compile, renderImports } from '../src/template/index.js';
import { CORPUS, type CorpusEntry, REFUSALS } from './template-corpus.js';
import { createCanvas } from '@ttylabs/sigil/canvas';
import { box, type Element, HANDLER_PROPS, renderToString, text } from '@ttylabs/sigil/element';
import { splitDiagnostic } from '@ttylabs/sigil/internal/toolchain';
import { emit, Expr } from '@ttylabs/sigil/internal/toolchain';
import { createEffect, createRoot, For, render, Show } from '@ttylabs/sigil/renderer';
import { createEffects, flush, State } from '@ttylabs/sigil/signals';
import { type IRNode, parse, ui } from '@ttylabs/sigil/template';
import type { Terminal } from '@ttylabs/sigil/terminal';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, 'fixtures/template/out');

/** What every corpus expression is written against. */
interface Scope {
  count: State<number>;
  For: typeof For;
  items: State<string[]>;
  /** What the handlers and refs under test write, in the order they ran. */
  log: string[];
  /** A component that reports whether a `__proto__` prop arrived as its own. */
  Echo: (props: Record<string, unknown>) => Element;
  /** A component that reports what its children arrived as. */
  Kind: (props: { children?: unknown }) => Element;
  made: Element;
  Show: typeof Show;
  ui: typeof ui;
}

/** One template, built two ways from one source. */
type Builders = Record<string, (scope: Scope) => Element>;

/**
 * Splits a corpus template into the quasis and the interpolation order a
 * tagged template would have had.
 *
 * @param template - The template, with `${N}` where an interpolation goes.
 * @returns The static parts, and which expression sits between each pair.
 */
function split(template: string): { order: number[]; quasis: string[] } {
  // a capturing group makes `split` interleave the separators, so the pieces
  // alternate quasi, index, quasi -- which is the shape a template literal has
  const pieces = template.split(/\$\{(\d+)\}/);
  const order: number[] = [];
  const quasis: string[] = [];

  for (let at = 0; at < pieces.length; at += 2) {
    quasis.push(pieces[at]!);
    if (at + 1 < pieces.length) {
      order.push(Number(pieces[at + 1]));
    }
  }

  return { order, quasis };
}

/**
 * The IR one entry parses to, with an `Expr` where a value would be.
 *
 * @param entry - The corpus entry.
 * @returns The IR the build path sees.
 */
function irOf(entry: CorpusEntry): IRNode {
  const { order, quasis } = split(entry.template);
  return parse(
    quasis,
    order.map((at) => new Expr(entry.exprs[at]!))
  );
}

/**
 * Wraps a builder body in the locals an entry asked to be shadowed by.
 *
 * @param entry - The corpus entry.
 * @param body - The expression the builder returns.
 * @param shadowed - Every name the emitter imports, read off the compiled
 *   module so that a helper it starts importing is covered the same day.
 * @returns The arrow function's source.
 */
function builder(entry: CorpusEntry, body: string, shadowed: readonly string[]): string {
  if (!entry.shadow) {
    return `(scope) => ${body}`;
  }
  const locals = shadowed.map((name) => `${name} = "shadowed"`).join(', ');
  return `(scope) => { const ${locals}; return ${body}; }`;
}

/**
 * The module that parses every entry at run time.
 *
 * Generated rather than written, so that the expression source the compiler is
 * given and the expression the interpreter evaluates are the same characters.
 *
 * @returns The module's source.
 */
function interpretedModule(shadowed: readonly string[]): string {
  const lines = ["import { parse } from '@ttylabs/sigil/template';", ''];

  CORPUS.forEach((entry, at) => {
    const { quasis } = split(entry.template);
    lines.push(`const q${at} = ${JSON.stringify(quasis)};`);
  });

  lines.push('', 'export const templates = {');
  CORPUS.forEach((entry, at) => {
    const { order } = split(entry.template);
    const values = order.map((index) => `(${entry.exprs[index]!}\n)`).join(', ');
    lines.push(
      `\t${JSON.stringify(entry.name)}: ${builder(entry, `parse(q${at}, [${values}])`, shadowed)},`
    );
  });
  lines.push('};', '');

  return lines.join('\n');
}

/**
 * The module the build emitter produces for every entry.
 *
 * Compiled in one call, because that is what a module is: one prefix, one set
 * of imports, and one hoisted block that two templates sharing a prop set share
 * an entry in.
 *
 * @returns The module's source.
 */
function compiledModule(): { imported: string[]; source: string } {
  const compiled = compile(
    CORPUS.map((entry) => analyze(irOf(entry))),
    { prefix: '$c_' }
  );

  // what a shadowing entry binds: read off the imports the emitter actually
  // asked for rather than listed anywhere, so the pin cannot go stale
  const imported = compiled.imports
    .flatMap((one) => one.names.map((binding) => binding.imported))
    .sort();

  return {
    imported,
    source: [
      renderImports(compiled.imports),
      ...compiled.hoisted,
      '',
      'export const templates = {',
      ...compiled.sources.map(
        (source, at) =>
          `\t${JSON.stringify(CORPUS[at]!.name)}: ${builder(CORPUS[at]!, source, imported)},`
      ),
      '};',
      '',
    ].join('\n'),
  };
}

/** Fresh signals per render, because a shared graph would settle once. */
function makeScope(): Scope {
  return {
    count: new State(1),
    For,
    items: new State(['parser', 'canvas']),
    log: [],
    // what a component's children arrived as is the one thing the two paths
    // could disagree about invisibly, so the component says it out loud
    Kind: (props: { children?: unknown }) =>
      box({}, text(Array.isArray(props.children) ? `list of ${props.children.length}` : 'one')),
    // an own property or nothing: an inherited `__proto__` is the prototype, not
    // a prop, and it reads back as an object rather than what was written
    Echo: (props) =>
      text(
        Object.hasOwn(props, '__proto__')
          ? `proto=${typeof props['__proto__']}:${String(props['__proto__'])}`
          : 'dropped'
      ),
    made: text('made'),
    Show,
    ui,
  };
}

/** What one element is, before anything has been drawn. */
interface Node {
  children: Node[];
  classes: readonly string[];
  focusable: boolean;
  id: string | undefined;
  key: number | string | undefined;
  /** Which of the seven hooks this element carries. */
  hooks: string[];
  props: Record<string, unknown>;
  tabIndex: number | undefined;
  text: string;
  type: string;
}

/**
 * The tree, as data.
 *
 * @param element - The root.
 * @returns Everything an element was built with.
 */
function structure(element: Element): Node {
  return {
    children: element.children.map((child) => structure(child)),
    classes: [...element.classes],
    focusable: element.focusable,
    hooks: HANDLER_PROPS.filter((name) => element[name] !== undefined),
    id: element.id,
    key: element.key,
    props: { ...element.props },
    tabIndex: element.tabIndex,
    text: element.type === 'text' ? element.text : '',
    type: element.type,
  };
}

/**
 * Calls every hook in the tree, in document order, and says what they wrote.
 *
 * A handler that was assigned is a function that logs when it is called, and a
 * handler that was *called as a thunk* at build time has already logged by now
 * -- which is what `built` is compared for. The arguments are empty because the
 * corpus's handlers ignore them: what is asked here is which function is on the
 * element, not what the router would hand it.
 *
 * @param element - The root.
 * @param scope - The scope the handlers write to.
 * @returns The log after every hook has run.
 */
function fire(element: Element, scope: Scope): string[] {
  scope.log.length = 0;
  const visit = (one: Element): void => {
    for (const name of HANDLER_PROPS) {
      (one[name] as (() => unknown) | undefined)?.();
    }
    one.children.forEach(visit);
  };
  visit(element);
  return [...scope.log];
}

/**
 * Every resolved style in the tree, in document order.
 *
 * Read after a render, because that is what settles them.
 *
 * @param element - The root.
 * @returns One serialized style per element.
 */
function styles(element: Element): string[] {
  return [JSON.stringify(element.style), ...element.children.flatMap((child) => styles(child))];
}

/**
 * What a frame drew, after a write to one signal and nothing else.
 *
 * `renderToString()` paints every raw it is given whether or not anything told
 * it to, so it cannot say whether an element is tracked. A frame can: it paints
 * what was marked, and a plain `raw` whose paint read a signal was never marked.
 *
 * @param build - What to build, given the scope its expressions read.
 * @returns The picture before the write and the one after it.
 */
function repaint(build: (scope: Scope) => Element): { after: string; before: string } {
  const canvas = createCanvas({ height: 1, width: 10 });
  const terminal = {
    height: 24,
    onResize: () => () => {},
    restore() {},
    width: 10,
  } as unknown as Terminal;
  const backend = {
    active: true,
    canvas,
    done() {},
    height: 1,
    isLive: true,
    present() {},
    render(draw: (painter: never) => void) {
      canvas.paint(draw as never);
    },
    resize() {},
    stop() {},
    terminal,
    width: 10,
    write() {},
  };
  const picture = () => canvas.toString().trimEnd();
  const scope = makeScope();
  const view = render(() => build(scope), {
    backend: backend as never,
    effects: createEffects(),
    terminal,
  });
  const before = picture();
  scope.count.set(3);
  view.frame();
  const after = picture();
  view.dispose();
  return { after, before };
}

/** One frame: the tree, its styles, and what it painted. */
interface Frame {
  /** What the refs wrote while the tree was built, which no handler has run for. */
  built: string[];
  /** The same log after every hook was called, in document order. */
  fired: string[];
  render: string;
  structure: Node;
  styles: string[];
}

/**
 * Builds a tree, renders it, writes to the signals, and renders it again.
 *
 * @param build - What to build, given the scope its expressions read.
 * @returns The frame before the write and the frame after it.
 */
function frames(build: (scope: Scope) => Element): { after: Frame; before: Frame } {
  return createRoot((dispose) => {
    const scope = makeScope();
    const element = build(scope);
    flush();
    const built = [...scope.log];

    // in full colour, so that the resolved style reaches the comparison as
    // bytes as well as as data: a divergence the structure hides is one the
    // user sees
    const snapshot = (): Frame => ({
      built,
      fired: fire(element, scope),
      render: renderToString(element, { colorLevel: 3, width: 30 }),
      structure: structure(element),
      styles: styles(element),
    });

    const before = snapshot();

    scope.count.set(3);
    scope.items.set(['parser', 'canvas', 'layout']);
    flush();

    const after = snapshot();

    dispose();
    return { after, before };
  });
}

describe('the runtime emitter and the build emitter', () => {
  let interpreted: Builders;
  let compiled: Builders;
  let compiledSource: string;

  beforeAll(async () => {
    mkdirSync(out, { recursive: true });

    const interpretedFile = resolve(out, 'corpus-interpreted.mjs');
    const compiledFile = resolve(out, 'corpus-compiled.mjs');

    const generated = compiledModule();
    compiledSource = generated.source;
    writeFileSync(interpretedFile, interpretedModule(generated.imported), 'utf-8');
    writeFileSync(compiledFile, compiledSource, 'utf-8');

    const parsed = (await import(pathToFileURL(interpretedFile).href)) as {
      templates: Record<string, (scope: Scope) => IRNode>;
    };
    interpreted = Object.fromEntries(
      Object.entries(parsed.templates).map(([name, read]) => [
        name,
        (scope: Scope) => emit(read(scope)),
      ])
    );
    compiled = ((await import(pathToFileURL(compiledFile).href)) as { templates: Builders })
      .templates;

    // the analyzed path reads the same module, so the three differ in exactly
    // one step each
    analyzed = Object.fromEntries(
      Object.entries(parsed.templates).map(([name, read]) => [
        name,
        (scope: Scope) => emit(analyze(read(scope))),
      ])
    );
  });

  let analyzed: Builders;

  describe.each(CORPUS.map((entry) => entry.name))('%s', (name) => {
    it('should survive the analysis pass unchanged', () => {
      // the analyzer may rewrite the IR and may not change what it builds,
      // which is the claim that makes the compiler's shortcuts shortcuts
      const one = frames((scope) => interpreted[name]!(scope));
      const other = frames((scope) => analyzed[name]!(scope));

      expect(other.before.structure).toEqual(one.before.structure);
      expect(other.before.built).toEqual(one.before.built);
      expect(other.before.fired).toEqual(one.before.fired);
      expect(other.before.styles).toEqual(one.before.styles);
      expect(other.before.render).toBe(one.before.render);
      expect(other.after.structure).toEqual(one.after.structure);
      expect(other.after.fired).toEqual(one.after.fired);
      expect(other.after.styles).toEqual(one.after.styles);
      expect(other.after.render).toBe(one.after.render);
    });

    it('should build the same tree compiled as interpreted', () => {
      const one = frames((scope) => interpreted[name]!(scope));
      const other = frames((scope) => compiled[name]!(scope));

      expect(other.before.structure).toEqual(one.before.structure);
      expect(other.before.built).toEqual(one.before.built);
      expect(other.before.fired).toEqual(one.before.fired);
      expect(other.before.styles).toEqual(one.before.styles);
      expect(other.before.render).toBe(one.before.render);
    });

    it('should follow the signals compiled as interpreted', () => {
      // the frame after the write is what makes this a test of the wiring
      // rather than of the first paint
      const one = frames((scope) => interpreted[name]!(scope));
      const other = frames((scope) => compiled[name]!(scope));

      expect(other.after.structure).toEqual(one.after.structure);
      expect(other.after.fired).toEqual(one.after.fired);
      expect(other.after.styles).toEqual(one.after.styles);
      expect(other.after.render).toBe(one.after.render);
    });
  });

  describe.each([
    ['a tracked raw, bare, whose paint reads a signal', true],
    ['a tracked raw, written as a value, with static props beside it', true],
    ['a raw whose tracked is false, which is a plain one', false],
  ] as const)('%s', (name, tracked) => {
    // SIG-485: only a signal the paint reads changes, and the next frame says
    // whether the element was built with `trackedRaw()`. All three paths, because
    // a compiler that printed `raw(...)` for a `tracked` would build the same
    // tree and render the same string -- the one thing the corpus above cannot see
    it.each(['interpreted', 'analyzed', 'compiled'] as const)(
      `should ${tracked ? 'repaint' : 'leave the picture alone'} when only that signal changes: %s`,
      (path) => {
        const builders = { analyzed, compiled, interpreted };
        const { after, before } = repaint((scope) => builders[path][name]!(scope));
        expect(before).toBe('n=1');
        expect(after).toBe(tracked ? 'n=3' : 'n=1');
      }
    );
  });

  it('should have rendered something worth comparing', () => {
    // a corpus that rendered nothing would make every comparison above vacuous
    const counter = frames((scope) =>
      compiled['the Counter, which is the shape an app actually writes']!(scope)
    );
    expect(counter.before.render).toContain('count: 1');
    expect(counter.after.render).toContain('count: 3');
    expect(counter.after.render).toContain('layout');
  });

  it('should import no part of the parser', () => {
    // the payoff: what a built app carries is the leaf helpers and the host
    // constructors, and the tag, the cursor and the IR walk are all
    // unreachable. Asked of the imports rather than of the whole file, because
    // an expression the compiler printed back verbatim may say anything at all
    // -- the corpus has several that call `ui` themselves
    const imports = compiledSource.split('\n').filter((line) => line.startsWith('import '));

    // every one of them aliased, because the expression is spliced into a
    // module this compiler has never seen -- the corpus has an entry that
    // shadows all seven names to prove the aliases are what make that safe
    expect(imports).toEqual([
      'import { box as $c_box, text as $c_text } from "@ttylabs/sigil/element";',
      'import { appendValue as $c_appendValue, applyProp as $c_applyProp, ' +
        'applyRef as $c_applyRef, applyText as $c_applyText, rawElement as $c_rawElement, ' +
        'rootElement as $c_rootElement, runComponent as $c_runComponent } from "@ttylabs/sigil/template";',
    ]);
    expect(imports.join('\n')).not.toMatch(/\b(?:emit|parse|ui)\b/);
  });
});

describe('a component a built app calls', () => {
  /** The owner path of the coded error a component raises, built compiled and interpreted. */
  async function pathsOf(): Promise<{
    compiled: string | undefined;
    interpreted: string | undefined;
  }> {
    const { hoisted, imports, sources } = compile(
      [analyze(parse(['<', ' />'], [new Expr('Boom')]))],
      {
        prefix: '$c_',
      }
    );
    const file = resolve(out, 'owner-path-compiled.mjs');
    writeFileSync(
      file,
      [
        renderImports(imports),
        ...hoisted,
        `export const build = (Boom) => ${sources[0]!};`,
        '',
      ].join('\n'),
      'utf-8'
    );
    const { build } = (await import(pathToFileURL(file).href)) as {
      build: (component: () => Element) => Element;
    };

    const Boom = (): Element => {
      // an async effect is refused, and the refusal is raised under whichever owner is current
      createEffect((async () => {}) as never);
      return box();
    };
    const pathOf = (make: () => Element): string | undefined => {
      try {
        createRoot(make);
      } catch (error) {
        return (error as Error).message.split('\n').find((line) => line.startsWith('in '));
      }
      return undefined;
    };

    return {
      compiled: pathOf(() => build(Boom)),
      interpreted: pathOf(() => emit(parse(['<', ' />'], [Boom]))),
    };
  }

  it('should have an owner that records its name, as the interpreted one does (SIG-902)', async () => {
    mkdirSync(out, { recursive: true });
    const { compiled, interpreted } = await pathsOf();

    expect(interpreted).toBe('in <Boom> > effect');
    expect(compiled).toBe(interpreted);
  });
});

describe('a name that is a near miss for a handler', () => {
  /** The error a build of the template ends in, or `undefined` if it builds. */
  function thrownBy(build: () => unknown): string | undefined {
    try {
      build();
    } catch (error) {
      return (error as Error).message;
    }
    return undefined;
  }

  it.each(REFUSALS.map((entry) => [entry.name, entry] as const))(
    'should be refused with the same words compiled as interpreted: %s',
    async (_, entry) => {
      const { order, quasis } = split(entry.template);
      const exprs = order.map((at) => entry.exprs[at]!);

      // interpreted: the expressions are evaluated, so the template is parsed
      // from real values, with a function where the source had one
      const scope = makeScope();
      const values = exprs.map((source) => new Function('scope', `return (${source})`)(scope));
      const interpreted = thrownBy(() =>
        createRoot((dispose) => {
          try {
            return emit(parse(quasis, values));
          } finally {
            dispose();
          }
        })
      );

      // compiled: the compiler may refuse it outright, or print a template that
      // refuses when it first runs -- the sentence has to be the same
      let compiledMessage: string | undefined;
      try {
        const compiled = compile(
          [
            analyze(
              parse(
                quasis,
                exprs.map((source) => new Expr(source))
              )
            ),
          ],
          {
            prefix: '$r_',
          }
        );
        const file = resolve(out, `refusal-${REFUSALS.indexOf(entry)}.mjs`);
        mkdirSync(out, { recursive: true });
        writeFileSync(
          file,
          [
            renderImports(compiled.imports),
            ...compiled.hoisted,
            `export const build = (scope) => ${compiled.sources[0]};`,
            '',
          ].join('\n'),
          'utf-8'
        );
        const { build } = (await import(pathToFileURL(file).href)) as {
          build: (scope: Scope) => Element;
        };
        compiledMessage = thrownBy(() =>
          createRoot((dispose) => {
            try {
              return build(makeScope());
            } finally {
              dispose();
            }
          })
        );
      } catch (error) {
        compiledMessage = (error as Error).message;
      }

      // the same sentence under the same code, which is read off the error's own
      // spelling: `[CODE] ` in front and the guide's line behind
      for (const message of [interpreted, compiledMessage]) {
        expect(message?.startsWith(`[${entry.code}] `), message).toBe(true);
        expect(splitDiagnostic(message ?? '')?.sentence).toBe(entry.message);
      }
    }
  );

  it('should leave a legitimate handler and a legitimate property alone', () => {
    // the other side of the refusals: nothing `on`-shaped but a near miss is caught
    expect(() => emit(parse(['<box onKey=', ' />'], [() => {}]))).not.toThrow();
    expect(() => emit(parse(['<box onClick=', ' />'], [undefined]))).not.toThrow();
  });
});

describe('what the build emitter writes', () => {
  /**
   * Compiles one template written inline.
   *
   * @param quasis - The static parts.
   * @param exprs - The expressions between them.
   * @returns The compiled template.
   */
  function build(quasis: readonly string[], ...exprs: string[]) {
    const { hoisted, imports, sources } = compile([
      analyze(
        parse(
          quasis,
          exprs.map((source) => new Expr(source))
        )
      ),
    ]);
    return { hoisted, imports, source: sources[0]! };
  }

  it('should write a static template as one expression, with no function to call', () => {
    // the whole of a `<text>` whose content nothing can change: no array, no
    // scan for a thunk, no effect, and no IIFE to hold statements that do not
    // exist
    const { hoisted, source } = build(['<text font-weight="bold">Counter</text>']);
    expect(source).toBe('$text("Counter", $s0)');
    expect(hoisted).toEqual(['const $s0 = Object.freeze({ "font-weight": "bold" });']);
  });

  it('should indent the statements a template needs with spaces, not tabs', () => {
    // spelled out whole, because the emitter wrote `\t` as an escape and a
    // sweep for tab characters in the source never saw it
    const { source } = build(['<box>', '</box>'], 'items');
    expect(source).toBe(
      '(() => {\n  const $e0 = $box();\n  $appendValue($e0, (items));\n  return $e0;\n})()'
    );
  });

  it('should hoist one object for two elements whose props agree', () => {
    const { hoisted } = build([
      '<box><text color="cyan">a</text><text color="cyan">b</text></box>',
    ]);
    expect(hoisted).toEqual(['const $s0 = Object.freeze({ "color": "cyan" });']);
  });

  it("should never hoist a component's props, however static they are", () => {
    // a component is handed the object and may keep it; one shared between
    // every mount is a bug nobody would look for in generated code
    const { hoisted, source } = build(['<', ' when="yes" />'], 'Panel');
    expect(hoisted).toEqual([]);
    expect(source).toBe('$runComponent((Panel), { "when": "yes" })');
  });

  it('should ask for only the names it used', () => {
    expect(build(['<text>hi</text>']).imports).toEqual([
      { from: '@ttylabs/sigil/element', names: [{ imported: 'text', local: '$text' }] },
    ]);
  });

  it('should merge the imports of several templates', () => {
    const one = build(['<text>hi</text>']);
    const other = build(['<box>', '</box>'], '() => 1');
    expect(renderImports([...one.imports, ...other.imports])).toBe(
      'import { box as $box, text as $text } from "@ttylabs/sigil/element";\n' +
        'import { appendValue as $appendValue } from "@ttylabs/sigil/template";\n'
    );
  });

  it('should leave every prop where it was written when one name is repeated', () => {
    // lifting the literal into the constructor would reverse the two, and the
    // last one written is the one that wins
    const { hoisted, source } = build(['<text color="red" color=', '>x</text>'], '() => "green"');
    expect(hoisted).toEqual([]);
    expect(source).toContain('$applyProp($e0, "color", "red");');
    expect(source.indexOf('"red"')).toBeLessThan(source.indexOf('"green"'));
  });

  it('should refuse a component the IR holds as a live function', () => {
    // how a template reaches the IR at run time, and a shape that cannot reach
    // a file: there is no source to print
    const Panel = () => text('panel');
    expect(() => compile([parse(['<', ' />'], [Panel])])).toThrow(/cannot be compiled/);
  });

  it('should refuse an element inside a text, where the interpreter refuses it', () => {
    expect(() => build(['<text><box/></text>'])).toThrow(/no inline layout/);
  });

  it('should refuse a raw whose measure is not an expression', () => {
    // decidable at build time, and a build that fails beats an app that throws
    // on the frame it is first drawn
    expect(() => build(['<raw measure="soon" paint=', ' />'], '() => {}')).toThrow(
      /a value rather than an expression/
    );
    expect(() => build(['<raw paint=', ' />'], '() => {}')).toThrow(/its measure is missing/);
  });

  it('should print a plain raw as it always was, and a tracked one with the flag after its props', () => {
    // a plain raw's call is unchanged, so an app that never writes `tracked`
    // compiles to the bytes it did before; a tracked one fills the props slot
    // so that the flag is the fifth argument wherever it sits
    const plain = build(['<raw measure=', ' paint=', ' />'], 'm', 'p').source;
    expect(plain).toMatch(/\$rawElement\(\(m\), \(p\), \{[^}]*\}\)$/);
    const bare = build(['<raw tracked measure=', ' paint=', ' />'], 'm', 'p').source;
    expect(bare).toMatch(/, \{\}, true\)$/);
    const written = build(['<raw measure=', ' paint=', ' tracked=', ' />'], 'm', 'p', 'on').source;
    expect(written).toMatch(/, \{\}, \(on\)\)$/);
    expect(
      build(['<raw tracked=', ' measure=', ' paint=', ' />'], 'false', 'm', 'p').source
    ).toMatch(/, \{\}, \(false\)\)$/);
  });

  it('should refuse a handler written as a value, which could only be a mistake', () => {
    // decidable at build time, where the interpreter throws when the screen is
    // first built: a value is never a function
    expect(() => build(['<box onKey="x" />'])).toThrow(/`onKey` takes a function/);
    expect(() => build(['<box onResize />'])).toThrow(/`onResize` takes a function/);
    expect(() => build(['<box>\n<text onMouse="x" /></box>'])).toThrow(/at line 2/);
  });

  it('should refuse a spelling of a handler at build time, and an event nobody has', () => {
    // the half of the name check a compiler can answer from the IR: the spelling
    // is wrong whatever it is given. The sentence is the same one the interpreter
    // throws, so only a test that compiles *without running* can tell the two
    // paths apart -- the differential case in `REFUSALS` cannot
    expect(() => build(['<box on-key=', ' />'], '() => {}')).toThrow(
      '`on-key` is not a handler name: write `onKey`'
    );
    expect(() => build(['<text onkey=', '>x</text>'], '() => {}')).toThrow(/write `onKey`/);
    // an `on*` name that is none of the seven is not an event this element has,
    // and that does not depend on what it is given -- it used to be left to run
    // time because only a function made it an error, and a value that is not one
    // reached the cascade on the first frame (SIG-614)
    expect(() => build(['<box onClick=', ' />'], 'maybe')).toThrow(
      /`onClick` is not an event this element has/
    );
  });

  it('should refuse a prop nothing reads at build time, on a box and on a text', () => {
    expect(() => build(['<box padddding="1" />'])).toThrow(/<box> has no prop `padddding`/);
    expect(() => build(['<box><text colour=', '>x</text></box>'], 'maybe')).toThrow(
      /<text> has no prop `colour`/
    );
  });

  it('should compile a prop that is a style property or a reserved name as it did', () => {
    const { hoisted, source } = build(
      ['<box padding="1" class="a" id="b" key="c" width=', ' />'],
      '3'
    );
    expect(hoisted.join('\n')).toContain('"padding": "1"');
    expect(source).toContain('$applyProp($e0, "width", (3))');
  });

  it("should raise the runtime's code for each refusal the emitter restates", () => {
    // four sites in `emit.ts` say what the interpreter says, because a build that
    // fails beats an app that throws; each takes the code the interpreter's does
    expect(() => build(['<widget />'])).toThrow(/^\[SIGIL_TEMPLATE_UNKNOWN_ELEMENT\] /);
    expect(() => build(['<box onKey="x" />'])).toThrow(/^\[SIGIL_PROP_VALUE\] /);
    expect(() => build(['<box ref="x" />'])).toThrow(/^\[SIGIL_PROP_VALUE\] /);
    expect(() => build(['<raw paint=', ' />'], '() => {}')).toThrow(/^\[SIGIL_PROP_VALUE\] /);
  });

  it('should refuse a ref written as a value', () => {
    expect(() => build(['<box ref="x" />'])).toThrow(/`ref` takes a function/);
  });

  it('should write a handler through applyProp(), where the thunk rule does not apply to it', () => {
    // the call is the same one a reactive prop makes; what keeps the function
    // from being read as a thunk is the name, decided inside `applyProp()` by
    // the one list the interpreter reads
    const { source } = build(['<box onKey=', ' />'], '(event) => event.stop()');
    expect(source).toContain('$applyProp($e0, "onKey", ((event) => event.stop()), ');
  });

  it('should write a ref after the children, and bind a text that would have been inline', () => {
    const { source } = build(['<box ref=', '><text>a</text></box>'], '(el) => el');
    expect(source.indexOf('$e1.append')).toBeLessThan(source.indexOf('$applyRef($e0'));

    // a folded static `<text>` is one expression with nothing to bind, and a
    // ref is the thing that gives it something to be called with
    const text = build(['<text ref=', '>fixed</text>'], '(el) => el').source;
    expect(text).toContain('const $e0 = $text("fixed")');
    expect(text).toContain('$applyRef($e0, ((el) => el), ');
  });

  it('should leave the call a prop that cannot throw has always made', () => {
    // the position is printed for a handler and for nothing else, so an app
    // with no handlers compiles to the bytes it did before
    const { source } = build(['<box class=', ' />'], '() => "a"');
    expect(source).toContain('$applyProp($e0, "class", (() => "a"));');
  });

  it('should refuse a prefix that cannot keep the output out of the way', () => {
    // an empty one comes back as bare imports, which is the shadowing bug the
    // prefix exists to close, and it is what a caller reaches by passing
    // something falsy rather than by meaning it
    const ir = [analyze(parse(['<text>hi</text>'], []))];
    expect(() => compile(ir, { prefix: '' })).toThrow(/must be a non-empty identifier-safe/);
    expect(() => compile(ir, { prefix: '1x' })).toThrow(/identifier-safe/);
    expect(() => compile(ir, { prefix: 'a-b' })).toThrow(/identifier-safe/);
    expect(compile(ir, { prefix: '$sigil_' }).sources[0]).toBe('$sigil_text("hi")');
  });

  it('should point an error at the line the template broke on', () => {
    expect(() => build([`<box>\n\t<text>fine</text>\n\t<text><box/></text>\n</box>`])).toThrow(
      /at line 3/
    );
  });
});
