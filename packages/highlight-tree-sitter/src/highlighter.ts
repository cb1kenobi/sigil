/**
 * The highlighter: tree-sitter grammars behind the one function every sigil
 * highlight seam takes.
 *
 * `web-tree-sitter` loads WebAssembly asynchronously and every seam is synchronous,
 * so the work is split where the languages are: {@link treeSitterHighlighter} is
 * the async part, and loads every grammar before it resolves; what it resolves to
 * is a plain `Highlighter`, `(code, lang) => HighlightSpan[]`, that parses and
 * queries and never waits.
 */

import { ERASE, tokenForCapture, type CaptureToken } from './captures.js';
import { editBetween, splice } from './edit.js';
import {
  assertBuiltIn,
  BUILT_IN_LANGUAGES,
  type BuiltInLanguage,
  builtIn,
  custom,
  type Grammar,
  INLINE,
  type Resolved,
} from './grammars.js';
import type { Highlighter, HighlightSpan } from '@ttylabs/sigil/components';
import { type CodeLanguage, codeLanguage } from '@ttylabs/sigil/components/highlight';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Language, type Node, Parser, Query, type Tree } from 'web-tree-sitter';

/** What to load, and what to add. */
export interface TreeSitterOptions {
  /**
   * What a capture is drawn as, for every grammar, read before the grammar's own
   * rows and the built-in table: a token name, `null` to draw nothing or `ERASE` to clear. See
   * {@link Grammar.captures}.
   */
  captures?: Readonly<Record<string, CaptureToken>>;
  /**
   * An app's own grammars, by name. A name a built-in has replaces the built-in.
   * They are loaded with the rest, before the highlighter resolves.
   */
  grammars?: Readonly<Record<string, Grammar>>;
  /**
   * Which built-in languages to load, as many as the app draws. Every one costs the
   * time to compile its grammar once -- measured in the package's `AGENTS.md` -- and
   * the memory of what it compiled to, so an app that draws only JSON can say so.
   * Default: all of them. `[]` loads none, for an app with grammars of its own only.
   */
  languages?: readonly BuiltInLanguage[];
  /**
   * `web-tree-sitter.wasm`, the parser itself, given as a path, a `file:` URL or its
   * bytes. It is found beside `web-tree-sitter`'s own module by default, which is
   * right wherever `node_modules` is and wrong in an app that was bundled into one
   * file with the module inlined. Only the first highlighter a process makes reads
   * this, because the runtime starts once.
   */
  runtime?: string | URL | Uint8Array;
}

/** A `Highlighter` over the languages it loaded, and what to do with it afterwards. */
export interface TreeSitterHighlighter extends Highlighter {
  /**
   * Frees what the parsers and queries hold in WebAssembly memory. The highlighter
   * answers `[]` for every language afterwards. A highlighter an app keeps for the
   * life of the process has no need to call it.
   */
  dispose(): void;
  /** The names of the languages it reads, which are what a `lang` may be. */
  readonly languages: readonly string[];
}

/** A grammar the highlighter holds: parsed, compiled, and what it read last. */
interface Loaded {
  captures: Map<string, CaptureToken>;
  injections: Query | undefined;
  /** The longest stretch it is read over when another language injects it. */
  limit: number;
  name: string;
  parser: Parser;
  query: Query;
  /** The one document this language parsed last, which the next call edits. */
  session: { text: string; tree: Tree } | undefined;
  /** The answer for `session.text`, which a repeated call is handed back. */
  spans: readonly HighlightSpan[] | undefined;
}

/** The starting of the runtime, once: it is process-wide state. */
let started: Promise<void> | undefined;

async function start(runtime: TreeSitterOptions['runtime']): Promise<void> {
  started ??= (async () => {
    if (runtime === undefined) {
      await Parser.init();
      return;
    }
    const wasmBinary =
      runtime instanceof Uint8Array ? runtime : new Uint8Array(await readFile(runtime));
    await Parser.init({ wasmBinary });
  })();
  try {
    await started;
  } catch (error) {
    // a failed start is not a start: the next call is allowed to try again
    started = undefined;
    throw error;
  }
}

/**
 * Tokens are painted as small integers and read back as names, which is what makes
 * "the later pattern wins" one store per character rather than a search. `0` is
 * nothing.
 */
const NONE = 0;

/** The tokens, interned: a name to an id and back. */
class Tokens {
  readonly #ids = new Map<string, number>();
  readonly #names: string[] = [''];

  id(name: string): number {
    let id = this.#ids.get(name);
    if (id === undefined) {
      id = this.#names.length;
      this.#names.push(name);
      this.#ids.set(name, id);
    }
    return id;
  }

  name(id: number): string {
    return this.#names[id] as string;
  }
}

/**
 * Turns a highlighter's work into spans: what each pattern captured is painted over
 * what an earlier one did, in the order the query lists its patterns, and the
 * painted text is read back as runs.
 */
function paint(loaded: Loaded, root: Node, tokens: Tokens, into: Uint16Array, from = 0): void {
  // `captures()` answers in document order and a later pattern has to win, so the
  // answer is put in pattern order; the sort is stable, so within a pattern it stays
  // in document order, which is what a nested pair of captures needs
  const found = loaded.query
    .captures(root, { endIndex: from + into.length, startIndex: from })
    .filter((capture) => {
      const token = loaded.captures.get(capture.name);
      return token !== null && token !== undefined;
    })
    .sort((a, b) => a.patternIndex - b.patternIndex);

  for (const capture of found) {
    const token = loaded.captures.get(capture.name);
    const id = token === ERASE ? NONE : tokens.id(token as string);
    // a capture can run past the window it was asked in, and only the part inside is ours
    into.fill(
      id,
      Math.max(0, capture.node.startIndex - from),
      Math.min(into.length, capture.node.endIndex - from)
    );
  }
}

/** The spans of a painted run of text: each stretch of one token, in order. */
function spansOf(painted: Uint16Array, tokens: Tokens): HighlightSpan[] {
  const spans: HighlightSpan[] = [];
  let at = 0;
  while (at < painted.length) {
    const id = painted[at] as number;
    let end = at + 1;
    while (end < painted.length && painted[end] === id) {
      end++;
    }
    if (id !== NONE) {
      spans.push({ end, start: at, token: tokens.name(id) });
    }
    at = end;
  }
  return spans;
}

/**
 * Loads every grammar and answers with a highlighter over them.
 *
 * ```js
 * import { treeSitterHighlighter } from '@ttylabs/highlight-tree-sitter';
 *
 * const highlight = await treeSitterHighlighter();
 * markdown(source, { highlight });
 * TextArea({ highlight, lang: 'ts' });
 * ```
 *
 * It is async because loading WebAssembly is, and the seams are not -- so load it
 * once, at startup, and pass what it resolves to wherever a `highlight` is taken.
 * A language it has no grammar for, and no `lang`, answer with no spans, which every
 * seam draws as code nobody highlighted.
 *
 * **It parses incrementally.** The tree of the last value a language was asked
 * about is kept, and the next value is parsed as an edit of it, so a keystroke in a
 * text area costs the part of the tree it changed and not the length of the file, and
 * the queries are run again over the lines the edit reached and no further. A language
 * that injects others (Markdown) is read whole every time, which is the exception.
 *
 * @param options - Which languages to load, and what to add.
 * @returns A `Highlighter` that reads them.
 * @throws {Error} When a name in `languages` is not a built-in language, when a grammar
 * does not load, or when a query does not compile, each naming the language.
 */
export async function treeSitterHighlighter(
  options: TreeSitterOptions = {}
): Promise<TreeSitterHighlighter> {
  const requested = options.languages ?? BUILT_IN_LANGUAGES;
  // every name is checked before anything is loaded, so a wrong one costs nothing
  for (const name of requested) {
    assertBuiltIn(name);
  }
  await start(options.runtime);

  const overrides = new Map(Object.entries(options.captures ?? {}));
  const grammars = new Map<string, Resolved>();
  for (const name of new Set(requested)) {
    grammars.set(name, await builtIn(name));
  }
  for (const [name, grammar] of Object.entries(options.grammars ?? {})) {
    grammars.set(name, custom(name, grammar));
  }
  if (grammars.has('markdown') && !grammars.has(INLINE)) {
    grammars.set(INLINE, await builtIn(INLINE));
  }

  const loaded = new Map<string, Loaded>();
  /** Every name a language is found by, which is its own and what it says it goes by. */
  const names = new Map<string, Loaded>();
  try {
    for (const [name, grammar] of grammars) {
      loaded.set(name, await load(grammar, overrides));
    }
  } catch (error) {
    // a highlighter that did not resolve cannot be disposed, so what it had built is freed here
    for (const entry of loaded.values()) {
      release(entry);
    }
    throw error;
  }
  for (const [name, grammar] of grammars) {
    // the inline grammar is what Markdown hands its paragraphs to and nothing else:
    // it is not a language a `lang` can name, unless the app asked for it
    if (
      name === INLINE &&
      !requested.includes(INLINE as BuiltInLanguage) &&
      !options.grammars?.[INLINE]
    ) {
      continue;
    }
    const entry = loaded.get(name) as Loaded;
    for (const alias of [name, ...grammar.aliases]) {
      // an app's own grammar is registered last, so its names replace a built-in's
      names.set(alias.toLowerCase(), entry);
    }
  }

  const tokens = new Tokens();
  let disposed = false;

  /** The grammar a `lang` names, through the aliases and then the names `highlightCode()` reads. */
  function find(lang: string | undefined): Loaded | undefined {
    if (typeof lang !== 'string') {
      return undefined;
    }
    const direct = names.get(lang.trim().toLowerCase());
    if (direct !== undefined) {
      return direct;
    }
    // `codeLanguage()` is the one list of what a fence or an extension calls a
    // language, so `mts`, `zsh` and `patch` are read here as they are everywhere
    const canonical = codeLanguage(lang);
    return canonical === undefined ? undefined : names.get(CANONICAL[canonical]);
  }

  /** A grammar's text parsed fresh, with no memory of what came before. */
  function parseOnce(entry: Loaded, text: string): Tree | null {
    entry.parser.reset();
    return entry.parser.parse(text);
  }

  /**
   * What an injected stretch of text was read as, by what it was read as and its text,
   * from the last call and this one. A keystroke in one paragraph of a document leaves
   * every other paragraph's text as it was, so only the one is parsed again.
   */
  let previousInjected = new Map<string, Uint16Array>();
  let injected = new Map<string, Uint16Array>();

  /** What the injections query says is another language, parsed as that and painted over. */
  function inject(
    entry: Loaded,
    root: Node,
    text: string,
    depth: number,
    painted: Uint16Array
  ): void {
    for (const match of (entry.injections as Query).matches(root)) {
      let language: string | null | undefined = match.setProperties?.['injection.language'];
      // the query's own word for a language, as against what a document's text says it is
      let fromQuery = language !== undefined && language !== null;
      const content: Node[] = [];
      for (const capture of match.captures) {
        if (capture.name === 'injection.content') {
          content.push(capture.node);
        } else if (capture.name === 'injection.language') {
          language = capture.node.text;
          fromQuery = false;
        }
      }
      // only the grammar's own query reaches the inline grammar: a fence that names it is not a language
      const target =
        fromQuery && language === INLINE ? loaded.get(INLINE) : find(language ?? undefined);
      // a document does not inject itself: `markdown` inside `markdown` is a loop
      // with a depth limit for its only exit, so the limit is not asked to be one
      if (target === undefined || target === entry) {
        continue;
      }
      for (const node of content) {
        if (node.endIndex - node.startIndex > target.limit) {
          continue;
        }
        const body = text.slice(node.startIndex, node.endIndex);
        const key = JSON.stringify([depth, target.name, body]);
        let inner = previousInjected.get(key) ?? injected.get(key);
        if (inner === undefined) {
          const tree = parseOnce(target, body);
          if (tree === null) {
            continue;
          }
          inner = new Uint16Array(body.length);
          paint(target, tree.rootNode, tokens, inner);
          if (target.injections !== undefined && depth + 1 < 2) {
            inject(target, tree.rootNode, body, depth + 1, inner);
          }
          tree.delete();
        }
        injected.set(key, inner);
        // an injected language draws over the block it sits in, and only where it
        // said something -- a gap in it is the block's own color showing through
        for (let at = 0; at < inner.length; at++) {
          const id = inner[at] as number;
          if (id !== NONE) {
            painted[node.startIndex + at] = id;
          }
        }
      }
    }
  }

  /**
   * The spans of a text whose tree was edited from the last one, re-read only where
   * the edit reached.
   *
   * The reach is the edit itself and every range `getChangedRanges()` says changed
   * shape, taken up to the node that holds them and that node's parent, short of the
   * root -- which is what a pattern that looks at a sibling or at its own parent needs
   * to see again -- and out to whole lines. Everything outside it is what it was.
   */
  function reread(
    entry: Loaded,
    previous: Tree,
    tree: Tree,
    code: string,
    edit: ReturnType<typeof editBetween>
  ): readonly HighlightSpan[] {
    let from = edit.startIndex;
    let to = edit.newEndIndex;
    for (const range of previous.getChangedRanges(tree)) {
      from = Math.min(from, range.startIndex);
      to = Math.max(to, range.endIndex);
    }
    const holder = tree.rootNode.descendantForIndex(from, to);
    // the parent is what a pattern that looks at a sibling needs, unless it is the
    // whole tree: one statement of a file is not a reason to read the file
    const parent = holder?.parent;
    const reach = parent?.parent ? parent : holder;
    if (reach !== null && reach !== undefined) {
      from = Math.min(from, reach.startIndex);
      to = Math.max(to, reach.endIndex);
    }
    // whole lines, so a window never starts or ends inside a line's own pattern
    from = from === 0 ? 0 : code.lastIndexOf('\n', from - 1) + 1;
    const newline = code.indexOf('\n', to);
    to = newline < 0 ? code.length : newline;

    const painted = new Uint16Array(to - from);
    paint(entry, tree.rootNode, tokens, painted, from);
    const middle = spansOf(painted, tokens).map((span) => ({
      end: span.end + from,
      start: span.start + from,
      token: span.token,
    }));
    return splice(
      entry.spans as readonly HighlightSpan[],
      middle,
      from,
      to,
      edit.newEndIndex - edit.oldEndIndex
    );
  }

  const highlight = (code: string, lang?: string): readonly HighlightSpan[] => {
    if (disposed || typeof code !== 'string') {
      return [];
    }
    const entry = find(lang);
    if (entry === undefined) {
      return [];
    }
    const session = entry.session;
    if (session?.text === code && entry.spans !== undefined) {
      return entry.spans;
    }

    // the edit that turns the last text into this one, applied to the last tree
    let edit: ReturnType<typeof editBetween> | undefined;
    if (session !== undefined) {
      edit = editBetween(session.text, code);
      session.tree.edit(edit);
    }
    entry.parser.reset();
    const tree = entry.parser.parse(code, session?.tree ?? null);
    if (tree === null) {
      session?.tree.delete();
      entry.session = undefined;
      entry.spans = undefined;
      return [];
    }

    let spans: readonly HighlightSpan[];
    if (
      session !== undefined &&
      edit !== undefined &&
      entry.spans !== undefined &&
      entry.injections === undefined
    ) {
      spans = reread(entry, session.tree, tree, code, edit);
    } else {
      const painted = new Uint16Array(code.length);
      paint(entry, tree.rootNode, tokens, painted);
      if (entry.injections !== undefined) {
        inject(entry, tree.rootNode, code, 0, painted);
        previousInjected = injected;
        injected = new Map();
      }
      spans = spansOf(painted, tokens);
    }
    session?.tree.delete();
    entry.session = { text: code, tree };
    entry.spans = spans;
    return spans;
  };

  return Object.assign(highlight, {
    dispose(): void {
      disposed = true;
      for (const entry of loaded.values()) {
        release(entry);
      }
      previousInjected.clear();
      injected.clear();
      loaded.clear();
      names.clear();
    },
    languages: [...names.keys()].toSorted(),
  });
}

/** What `codeLanguage()` calls a language, as the grammar's name. */
const CANONICAL: Readonly<Record<CodeLanguage, string>> = {
  diff: 'diff',
  js: 'javascript',
  json: 'json',
  markdown: 'markdown',
  sh: 'bash',
  ts: 'typescript',
  yaml: 'yaml',
};

/** Frees what an entry holds in WebAssembly memory. The compiled grammar stays: see `compile()`. */
function release(entry: Loaded): void {
  entry.session?.tree.delete();
  entry.session = undefined;
  entry.spans = undefined;
  entry.query.delete();
  entry.injections?.delete();
  entry.parser.delete();
}

/**
 * The compiled grammars, by the file they came from. `web-tree-sitter` has no way
 * to free a `Language`, and compiling one costs about 6 MB of memory for the eight
 * built in, so a second highlighter shares what the first compiled instead of
 * compiling it again. A grammar handed over as bytes is not keyed by anything and is
 * compiled each time.
 */
const compiled = new Map<string, Promise<Language>>();

function compile(wasm: string | Uint8Array): Promise<Language> {
  if (typeof wasm !== 'string') {
    return Language.load(wasm);
  }
  const path = resolve(wasm);
  let language = compiled.get(path);
  if (language === undefined) {
    const pending = Language.load(wasm);
    language = pending;
    compiled.set(path, pending);
    // a grammar that did not compile is not kept: the next highlighter may try again
    pending.catch(() => {
      if (compiled.get(path) === pending) {
        compiled.delete(path);
      }
    });
  }
  return language;
}

/** A grammar compiled, its query built, and every capture's token settled once. */
async function load(
  grammar: Resolved,
  overrides: ReadonlyMap<string, CaptureToken>
): Promise<Loaded> {
  let language: Language;
  try {
    language = await compile(grammar.wasm);
  } catch (error) {
    throw new Error(
      `tree-sitter: the grammar for "${grammar.name}" did not load: ${message(error)}`,
      {
        cause: error,
      }
    );
  }
  const parser = new Parser();
  parser.setLanguage(language);

  // the app's rows go last so they win a name both say: what it asked for beats a default
  const rows = new Map<string, CaptureToken>([...grammar.captures, ...overrides]);
  let query: Query | undefined;
  let injections: Query | undefined;
  try {
    query = new Query(language, grammar.highlights);
    injections =
      grammar.injections === undefined ? undefined : new Query(language, grammar.injections);
  } catch (error) {
    query?.delete();
    parser.delete();
    throw new Error(
      `tree-sitter: a query for "${grammar.name}" did not compile: ${message(error)}`,
      {
        cause: error,
      }
    );
  }

  const captures = new Map<string, CaptureToken>();
  for (const name of query.captureNames) {
    const token = tokenForCapture(name, rows);
    // a capture nobody mapped draws as nothing, which is also what `null` says
    captures.set(name, token === undefined ? null : token);
  }
  return {
    captures,
    injections,
    limit: grammar.limit,
    name: grammar.name,
    parser,
    query,
    session: undefined,
    spans: undefined,
  };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
