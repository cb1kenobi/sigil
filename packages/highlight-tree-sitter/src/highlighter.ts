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
import { cutLines, editBetween, shiftEdit, splice } from './edit.js';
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
import type { Highlighter, HighlightSpan, LineLexer } from '@ttylabs/sigil/components';
import { type CodeLanguage, codeLanguage } from '@ttylabs/sigil/components/highlight';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { type Edit, Language, type Node, Parser, Query, type Tree } from 'web-tree-sitter';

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
  /**
   * The same answer a line at a time, with the edit handed to the parser, which is what
   * `TextArea()` reads: see {@link LineLexer.edited}. `start()` answers `undefined` for
   * a language it has no grammar for, and the area then asks the function.
   */
  readonly lines: LineLexer;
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
  session: { slow: boolean; text: string; tree: Tree } | undefined;
  /** The answer for `session.text`, which a repeated call is handed back. */
  spans: readonly HighlightSpan[] | undefined;
}

/**
 * How long the queries of one call may take, in milliseconds, all of them together. A
 * query over an error node with thousands of children -- unclosed brackets -- is
 * quadratic, and a window does not narrow it. Well above a healthy read, so that
 * colors do not depend on the clock.
 */
const BUDGET = 250;

/**
 * The queries of one edit taking longer than this say the document is too slow to
 * type in, whether or not they finished.
 */
const SLOW = 100;

/**
 * What the queries get for an edit of a document that was slow, so that a value
 * nobody can finish is not waited for on every keystroke.
 */
const BUDGET_WHEN_SLOW = 25;

/** The most an edit replaces, or adds, and still be typing rather than another value. */
const SMALL_EDIT = 1024;

/** What is left of one call's time for queries, and whether any of it was cut short. */
interface Budget {
  cut: boolean;
  left: number;
  total: number;
}

function budgetFor(slow: boolean): Budget {
  const total = slow ? BUDGET_WHEN_SLOW : BUDGET;
  return { cut: false, left: total, total };
}

/** Whether a call leaves its document one that the next edit is given less time for. */
function wasSlow(budget: Budget): boolean {
  return budget.cut || budget.total - budget.left > SLOW;
}

/** Whether nothing is left, which is also the record that something went unread. */
function spent(budget: Budget): boolean {
  if (budget.left > 0) {
    return false;
  }
  budget.cut = true;
  return true;
}

/**
 * Runs a query against what is left of the budget. What it found before the time ran
 * out is answered; a query with no time left is not started, since tree-sitter asks
 * about the clock only every so often and one quadratic step can be tens of
 * milliseconds. Only the queries are timed: a parse is not cancellable here.
 */
function ask<T>(budget: Budget, query: (progressCallback: () => boolean) => T[]): T[] {
  if (spent(budget)) {
    return [];
  }
  const start = performance.now();
  const end = start + budget.left;
  const found = query(() => {
    const over = performance.now() >= end;
    budget.cut ||= over;
    return over;
  });
  budget.left -= performance.now() - start;
  return found;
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
function paint(
  loaded: Loaded,
  root: Node,
  tokens: Tokens,
  into: Uint16Array,
  budget: Budget,
  from = 0
): void {
  // `captures()` answers in document order and a later pattern has to win, so the
  // answer is put in pattern order; the sort is stable, so within a pattern it stays
  // in document order, which is what a nested pair of captures needs
  // an end of `0` is read as no end at all, so an empty window asks nothing
  if (into.length === 0) {
    return;
  }
  const found = ask(budget, (progressCallback) =>
    loaded.query.captures(root, {
      endIndex: from + into.length,
      progressCallback,
      startIndex: from,
    })
  )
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

/**
 * The longest node, in characters, that a window grows to take in for a pattern that
 * looks at its sibling or its parent. See `reach()`.
 */
const NEAR_LIMIT = 4096;

/** Whether a node is short enough to be read again whole beside an edit in it. */
function short(node: Node): boolean {
  return node.endIndex - node.startIndex <= NEAR_LIMIT;
}

/** Whether an edit is a keystroke or a paste of one, as against another value. */
function small(edit: Edit): boolean {
  return (
    edit.oldEndIndex - edit.startIndex <= SMALL_EDIT &&
    edit.newEndIndex - edit.startIndex <= SMALL_EDIT
  );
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
 * the queries are run again over the lines the edit reached and no further -- for
 * Markdown too, where what is injected is read again only for the paragraphs and fences
 * the edit reached.
 *
 * **The queries of one call have a deadline**, 250 ms, and less for an edit of a value
 * that was just slow: a value with thousands of unclosed brackets is quadratic to query.
 * What was found by then is kept and the rest is plain text. A parse is not limited.
 *
 * **It carries `lines`, which a `TextArea()` reads.** The area hands it the edit it
 * made and not only the value, so nothing is worked out from two values: the edit
 * goes straight to the parser, and the area asks for the lines the edit reached and
 * as many after them as their spans changed. A language it has no grammar for is
 * asked the function, as it always was.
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

  /**
   * What the injections query says is another language, parsed as that and painted over.
   *
   * `painted` is the stretch of `text` from `from`, and only the injections that touch
   * it are asked for, so a window of a document reads the paragraphs and fences in it
   * and not all of them.
   */
  function inject(
    entry: Loaded,
    root: Node,
    text: string,
    depth: number,
    painted: Uint16Array,
    budget: Budget,
    from = 0
  ): void {
    const to = from + painted.length;
    for (const match of ask(budget, (progressCallback) =>
      (entry.injections as Query).matches(root, {
        endIndex: to,
        progressCallback,
        startIndex: from,
      })
    )) {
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
          // nothing would color it, so it is not parsed either
          if (spent(budget)) {
            return;
          }
          const tree = parseOnce(target, body);
          if (tree === null) {
            continue;
          }
          inner = new Uint16Array(body.length);
          const cut = budget.cut;
          budget.cut = false;
          paint(target, tree.rootNode, tokens, inner, budget);
          if (target.injections !== undefined && depth + 1 < 2) {
            inject(target, tree.rootNode, body, depth + 1, inner, budget);
          }
          tree.delete();
          // a stretch that was cut short is read again next time, not remembered so
          if (!budget.cut) {
            injected.set(key, inner);
          }
          budget.cut ||= cut;
        } else {
          injected.set(key, inner);
        }
        // an injected language draws over the block it sits in, and only where it
        // said something -- a gap in it is the block's own color showing through --
        // and only the part of the block that is in the window
        const last = Math.min(inner.length, to - node.startIndex);
        for (let at = Math.max(0, from - node.startIndex); at < last; at++) {
          const id = inner[at] as number;
          if (id !== NONE) {
            painted[node.startIndex + at - from] = id;
          }
        }
      }
    }
  }

  /** How many injected stretches are remembered between whole reads, which a window adds to. */
  const INJECTED_KEPT = 512;

  /**
   * What `[from, to)` of a text is, painted: the captures of the highlights query over
   * it, then what the injections query says is another language.
   *
   * @param whole - Whether this is the whole text, which is when what an earlier read
   * injected and this one did not is let go.
   */
  function readWindow(
    entry: Loaded,
    root: Node,
    code: string,
    from: number,
    to: number,
    whole: boolean,
    budget: Budget
  ): Uint16Array {
    const painted = new Uint16Array(to - from);
    paint(entry, root, tokens, painted, budget, from);
    if (entry.injections !== undefined) {
      inject(entry, root, code, 0, painted, budget, from);
      // a read of the whole text keeps what it used and lets go of the rest; a window
      // only adds, up to a limit, so that the next window finds what this one read
      if (whole || injected.size > INJECTED_KEPT) {
        previousInjected = injected;
        injected = new Map();
      }
    }
    return painted;
  }

  /** What an edit reached, as offsets into the new text and the rows they are on. */
  interface Reach {
    from: number;
    fromRow: number;
    to: number;
    toRow: number;
  }

  /**
   * Where an edit's reach is, in the new text.
   *
   * The reach is the edit itself and every range `getChangedRanges()` says changed
   * shape, taken up to the node that holds them and that node's parent, short of the
   * root -- which is what a pattern that looks at a sibling or at its own parent needs
   * to see again -- and out to whole lines. Everything outside it is what it was.
   * `least` is a stretch the reach is at least as large as, for a caller that has to
   * answer for lines the edit only touched.
   */
  function reach(
    entry: Loaded,
    previous: Tree,
    tree: Tree,
    code: string,
    edit: Edit,
    budget: Budget,
    least?: Reach
  ): Reach {
    let from = edit.startIndex;
    let to = edit.newEndIndex;
    let fromRow = edit.startPosition.row;
    let toRow = edit.newEndPosition.row;
    for (const range of previous.getChangedRanges(tree)) {
      from = Math.min(from, range.startIndex);
      to = Math.max(to, range.endIndex);
      fromRow = Math.min(fromRow, range.startPosition.row);
      toRow = Math.max(toRow, range.endPosition.row);
    }
    const root = tree.rootNode;
    const holder = root.descendantForIndex(from, to);
    // the parent is what a pattern that looks at a sibling needs, unless it is the
    // whole tree or a long stretch of it: one statement of a file is not a reason to
    // read the file, and one paragraph of a document is not a reason to read the
    // section round it, which is every paragraph there is when it has no heading. The
    // same goes for a change that spans several statements, which only the root holds:
    // it is read as the ranges say, which is what lets a comment opened over ten
    // lines cost ten lines
    const parent = holder?.parent;
    let near: Node | null | undefined = holder;
    if (parent === null) {
      near = undefined;
    } else if (parent?.parent && short(parent)) {
      near = parent;
    } else if (holder !== null && !short(holder)) {
      near = undefined;
    }
    if (near !== null && near !== undefined) {
      from = Math.min(from, near.startIndex);
      to = Math.max(to, near.endIndex);
      fromRow = Math.min(fromRow, near.startPosition.row);
      toRow = Math.max(toRow, near.endPosition.row);
    }
    // after the node that holds them is found, which is the smallest that holds the
    // edit and not the smallest that holds every line it touched
    if (least !== undefined) {
      from = Math.min(from, least.from);
      to = Math.max(to, least.to);
      fromRow = Math.min(fromRow, least.fromRow);
      toRow = Math.max(toRow, least.toRow);
    }
    // whole lines, so a window never starts or ends inside a line's own pattern
    const whole = (): void => {
      from = from === 0 ? 0 : code.lastIndexOf('\n', from - 1) + 1;
      const newline = code.indexOf('\n', to);
      to = newline < 0 ? code.length : newline;
    };
    whole();
    // an injection is read as a whole from its content, and what language it is read
    // as is said by a node beside it -- a fence's `json` and its body -- so what an
    // injection's match holds is read again if any of it is. Asked of the window as
    // whole lines: a paragraph split at the end of a line leaves the one before it
    // ending where the edit starts, and a node that ends at the start of a range is
    // not in it, so the shortened paragraph was missed from the edit's own offset
    if (entry.injections !== undefined) {
      for (let pass = 0, grew = true; grew && pass < 4; pass++) {
        grew = false;
        const injections = entry.injections;
        for (const match of ask(budget, (progressCallback) =>
          injections.matches(root, { endIndex: to, progressCallback, startIndex: from })
        )) {
          for (const { node } of match.captures) {
            if (node.startIndex < from || node.endIndex > to) {
              from = Math.min(from, node.startIndex);
              to = Math.max(to, node.endIndex);
              fromRow = Math.min(fromRow, node.startPosition.row);
              toRow = Math.max(toRow, node.endPosition.row);
              grew = true;
            }
          }
        }
        whole();
      }
    }
    return { from, fromRow, to, toRow };
  }

  /** The spans of a text whose tree was edited from the last one, re-read only where the edit reached. */
  function reread(
    entry: Loaded,
    previous: Tree,
    tree: Tree,
    code: string,
    edit: Edit,
    budget: Budget
  ): readonly HighlightSpan[] {
    const { from, to } = reach(entry, previous, tree, code, edit, budget);
    const painted = readWindow(entry, tree.rootNode, code, from, to, false, budget);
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
    let edit: Edit | undefined;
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

    // a short budget is for typing: a value that replaced most of the last one gets it all
    const budget = budgetFor(session?.slow === true && edit !== undefined && small(edit));
    let spans: readonly HighlightSpan[];
    if (session !== undefined && edit !== undefined && entry.spans !== undefined) {
      spans = reread(entry, session.tree, tree, code, edit, budget);
    } else {
      spans = spansOf(readWindow(entry, tree.rootNode, code, 0, code.length, true, budget), tokens);
    }
    session?.tree.delete();
    entry.session = { slow: wasSlow(budget), text: code, tree };
    entry.spans = spans;
    return spans;
  };

  // ---- a line at a time --------------------------------------------------------

  /**
   * One document a text area keeps, as the line lexer reads it: the text, its tree,
   * and what the last edit made of each line it reached.
   */
  class LineSession {
    readonly entry: Loaded;
    /** One number per line of the value, which is how a state names its line when lines come and go. */
    ids: number[] = [0];
    next = 1;
    /** Whether the last edit was slow, which shortens the next one's queries. */
    slow = false;
    /** Counts the edits, so a state can say it was made by the latest. */
    serial = 0;
    text = '';
    tree: Tree | undefined;
    /** What the last edit re-read: each line's spans from `fromRow` on, the line's own offsets. */
    window: { fromRow: number; rows: HighlightSpan[][] } | undefined;

    constructor(entry: Loaded) {
      this.entry = entry;
    }

    /** The line a state names, or `-1` for one that is no longer there. */
    rowOf(state: LineState): number {
      if (this.ids[state.hint] === state.id) {
        return state.hint;
      }
      const row = this.ids.indexOf(state.id);
      state.hint = row;
      return row;
    }

    free(): void {
      this.tree?.delete();
      this.tree = undefined;
      this.window = undefined;
    }
  }

  /**
   * What a line starts in: the document, which line of it, and whether the last edit is
   * why it is not what it was.
   *
   * `stamp` is the session's `serial` for a line the last edit made different without
   * moving it -- the lines it re-read below the ones it changed -- and `0` for the
   * rest. `equal()` reads two stamps as the same unless one of them is the latest, so
   * a line the area has not lexed since an earlier edit is the same as a clean one.
   */
  class LineState {
    readonly id: number;
    readonly session: LineSession;
    readonly stamp: number;
    /** Where the line was last found, which is a guess a lookup checks. */
    hint: number;

    constructor(session: LineSession, id: number, stamp: number, hint: number) {
      this.session = session;
      this.id = id;
      this.stamp = stamp;
      this.hint = hint;
    }
  }

  /** The sessions made, weakly, so that `dispose()` can free the trees they hold. */
  const sessions = new Set<WeakRef<LineSession>>();
  let pruneAt = 64;

  /**
   * What the area says an edit did, applied to the document: the tree is edited and
   * parsed again, and the lines it reached are read, once, here.
   */
  function edited(
    from: unknown,
    first: number,
    removed: number,
    inserted: number,
    lines: readonly string[]
  ): number | undefined {
    if (disposed || !(from instanceof LineState)) {
      return undefined;
    }
    const { session } = from;
    const { entry } = session;
    // what the session holds has to agree with what the area says it held, or the
    // edit is not an edit of it: say the whole value changed instead. Which of the two
    // ran is asked of the condition, not of `begin`, since an edit on line 0 begins
    // there too and would otherwise keep only the lines it inserted
    const whole =
      session.ids.length !== lines.length - inserted + removed ||
      first + removed > session.ids.length;
    const begin = whole ? 0 : first;
    const gone = whole ? session.ids.length : removed;
    const count = whole ? lines.length : inserted;

    let at = 0;
    for (let row = 0; row < begin; row++) {
      at += (lines[row] as string).length + 1;
    }
    const before = session.text;
    let oldEnd = at;
    for (let row = 0; row < gone; row++) {
      const newline = before.indexOf('\n', oldEnd);
      oldEnd = newline < 0 ? before.length : newline;
      if (row < gone - 1) {
        oldEnd++;
      }
    }
    const chunk = lines.slice(begin, begin + count).join('\n');
    const code = before.slice(0, at) + chunk + before.slice(oldEnd);

    session.ids = session.ids.slice(0, begin + 1).concat(
      Array.from({ length: count - 1 }, () => session.next++),
      session.ids.slice(begin + gone)
    );
    session.serial++;

    const previous = session.tree;
    let edit: Edit | undefined;
    if (previous !== undefined) {
      edit = shiftEdit(editBetween(before.slice(at, oldEnd), chunk), at, begin);
      previous.edit(edit);
    }
    entry.parser.reset();
    const tree = entry.parser.parse(code, previous ?? null);
    session.text = code;
    if (tree === null) {
      previous?.delete();
      session.tree = undefined;
      session.window = undefined;
      return undefined;
    }

    // the lines the edit put there are read whatever else it reached, since the area asks for each
    const least: Reach = {
      from: at,
      fromRow: begin,
      to: at + chunk.length,
      toRow: begin + count - 1,
    };
    const budget = budgetFor(session.slow && edit !== undefined && small(edit));
    let window: Reach;
    if (previous !== undefined && edit !== undefined) {
      window = reach(entry, previous, tree, code, edit, budget, least);
    } else {
      window = { from: 0, fromRow: 0, to: code.length, toRow: lines.length - 1 };
    }
    // one past the last line's end is its break, which stands for the line break
    const end = Math.min(code.length, window.to + 1);
    const painted = readWindow(
      entry,
      tree.rootNode,
      code,
      window.from,
      end,
      window.from === 0 && window.to === code.length,
      budget
    );
    session.slow = wasSlow(budget);
    session.window = {
      fromRow: window.fromRow,
      rows: cutLines(code, window.from, window.toRow - window.fromRow + 1, (a, b) =>
        spansOf(painted.subarray(a - window.from, b - window.from), tokens)
      ),
    };
    previous?.delete();
    session.tree = tree;
    return window.fromRow < first ? window.fromRow : undefined;
  }

  const lines: LineLexer = {
    edited,
    equal: (a: LineState, b: LineState) =>
      a === b ||
      (a.session === b.session &&
        a.id === b.id &&
        (a.stamp === b.stamp || (a.stamp !== a.session.serial && b.stamp !== b.session.serial))),
    line: (_text: string, state: LineState) => {
      // a state this highlighter did not make: the area was handed `undefined` by a
      // `start()` that answered after `dispose()`
      if (!(state instanceof LineState)) {
        return { spans: [], state };
      }
      const { session } = state;
      const row = session.rowOf(state);
      const held = session.window;
      const spans = held?.rows[row - held.fromRow] ?? [];
      const after = row + 1;
      const last = held === undefined ? -1 : held.fromRow + held.rows.length - 1;
      return {
        spans,
        state: new LineState(
          session,
          session.ids[after] ?? -1,
          after <= last ? session.serial : 0,
          after
        ),
      };
    },
    start: (lang?: string): LineState | undefined => {
      const entry = disposed ? undefined : find(lang);
      if (entry === undefined) {
        return undefined;
      }
      const session = new LineSession(entry);
      // dead references are let go once the set has doubled, so a highlighter kept for
      // the life of a process and asked for a state on every write does not grow without end
      if (sessions.size >= pruneAt) {
        for (const ref of sessions) {
          if (ref.deref() === undefined) {
            sessions.delete(ref);
          }
        }
        pruneAt = Math.max(64, sessions.size * 2);
      }
      sessions.add(new WeakRef(session));
      return new LineState(session, 0, 0, 0);
    },
  };

  return Object.assign(highlight, {
    dispose(): void {
      disposed = true;
      for (const ref of sessions) {
        ref.deref()?.free();
      }
      sessions.clear();
      for (const entry of loaded.values()) {
        release(entry);
      }
      previousInjected.clear();
      injected.clear();
      loaded.clear();
      names.clear();
    },
    languages: [...names.keys()].toSorted(),
    lines,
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
