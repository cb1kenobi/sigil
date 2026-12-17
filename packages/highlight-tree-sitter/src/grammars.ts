/**
 * The grammars this package ships, which is every language `highlightCode()` reads
 * that has a maintained WebAssembly grammar, and what an app hands over to add its
 * own.
 *
 * The WebAssembly and the queries are `tree-sitter-wasm`'s, resolved through its own
 * `getWasmPath()` and `getQueryPath()` rather than a path built here, so the layout of
 * that package is its to move.
 */

import type { CaptureToken } from './captures.js';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getQueryPath, getWasmPath, type SupportedLanguage } from 'tree-sitter-wasm';

/**
 * A language an app adds, or replaces one of the built-ins with.
 *
 * Everything a grammar needs is data -- a compiled grammar and a query -- so it is
 * given whole rather than found: this package never reads a file an app did not name.
 */
export interface Grammar {
  /**
   * Other names the language goes by, which is what a code fence or a text area's
   * `lang` says: a file extension, `sh` for `bash`. The grammar's own name always
   * counts. Names are matched case-insensitively.
   */
  aliases?: readonly string[];
  /**
   * What a capture is drawn as, read before the table in `CAPTURE_TOKENS`: a token
   * name, `null` to draw nothing or `ERASE` to clear what an earlier pattern drew. A capture is looked up by its longest dotted
   * prefix, so `{ keyword: 'type' }` covers `@keyword.function` too.
   */
  captures?: Readonly<Record<string, CaptureToken>>;
  /**
   * A highlights query, or several, which are joined in order. **A later pattern
   * wins** where two captures cover the same text, which is the order every editor's
   * query files are written in: the general pattern first and the specific one below.
   */
  highlights: string | readonly string[];
  /**
   * An injections query, which says which stretches of this language are another
   * one. Optional, and read for `@injection.content` with the language from
   * `@injection.language` or from `(#set! injection.language "...")`; a language that is
   * not loaded is skipped.
   */
  injections?: string;
  /**
   * The compiled grammar: a path or `file:` URL of a `.wasm` file, or its bytes.
   * `tree-sitter build --wasm` makes one.
   */
  wasm: string | URL | Uint8Array;
}

/** A language this package ships. */
export type BuiltInLanguage =
  | 'bash'
  | 'diff'
  | 'javascript'
  | 'json'
  | 'markdown'
  | 'tsx'
  | 'typescript'
  | 'yaml';

/** Every language this package ships, which is what an unconfigured highlighter loads. */
export const BUILT_IN_LANGUAGES: readonly BuiltInLanguage[] = [
  'bash',
  'diff',
  'javascript',
  'json',
  'markdown',
  'tsx',
  'typescript',
  'yaml',
];

/**
 * `getQueryPath()` types the file name by the language, which is a union per language
 * that a table of them cannot spell without a cast per row. The names are asserted
 * to exist by `should read every query a shipped language names`.
 */
const queryPath = getQueryPath as (lang: SupportedLanguage, query: string) => string;

/** Where a shipped language comes from: the directory in `tree-sitter-wasm`, and its query files. */
interface Source {
  aliases?: readonly string[];
  captures?: Readonly<Record<string, CaptureToken>>;
  dir: SupportedLanguage;
  /** Patterns of this package's own, read after the query files so that they win. */
  extra?: string;
  highlights: readonly (readonly [dir: SupportedLanguage, file: string])[];
  injections?: boolean;
  /** The longest stretch a language is read over when another one injects it. */
  limit?: number;
}

/**
 * `@property` in JavaScript is every `obj.name`, which draws a theme's accent color
 * over half of a program; a key in a JSON or a YAML file is where it earns the color.
 */
const SCRIPT_CAPTURES: Readonly<Record<string, CaptureToken>> = {
  property: null,
  // the one thing the JavaScript query calls special is a regular expression
  'string.special': 'regexp',
};

const SOURCES: Readonly<Record<BuiltInLanguage, Source>> = {
  bash: {
    aliases: ['sh', 'shell', 'zsh'],
    // the grammar calls a variable's name a `property`, which is a key everywhere
    // else here; `highlightCode()` draws it as the variable it is
    captures: { property: 'variable' },
    dir: 'bash',
    highlights: [['bash', 'highlights']],
  },
  diff: {
    aliases: ['patch'],
    // the diff grammar says a hunk header is an `attribute`, which is a `meta`
    // for a YAML directive and a `hunk` here, as `highlightCode()` draws it
    captures: {
      attribute: 'hunk',
      // a header line is a `meta` all of it, as `highlightCode()` draws it
      function: 'meta',
      'string.special': 'meta',
    },
    dir: 'diff',
    // `---` and `+++` open a file and neither removes nor adds a line, but the
    // grammar's own query draws them as if they did
    extra: '[(old_file) (new_file)] @meta',
    highlights: [['diff', 'highlights']],
  },
  javascript: {
    aliases: ['cjs', 'js', 'jsx', 'mjs'],
    captures: SCRIPT_CAPTURES,
    dir: 'javascript',
    highlights: [
      ['javascript', 'highlights'],
      ['javascript', 'highlights-jsx'],
    ],
  },
  json: {
    aliases: ['jsonc'],
    dir: 'json',
    // the grammar's own query names the key first and the string after it, and a
    // later pattern wins here, so every key would draw as a string. Said again below it
    extra: '(pair key: (_) @string.special.key)',
    highlights: [['json', 'highlights']],
  },
  markdown: {
    aliases: ['md'],
    dir: 'markdown',
    highlights: [['markdown', 'highlights']],
    injections: true,
  },
  tsx: {
    captures: SCRIPT_CAPTURES,
    dir: 'tsx',
    // the TypeScript query is written to follow the JavaScript one
    // (`tree-sitter-typescript`'s own manifest lists both, in this order)
    highlights: [
      ['javascript', 'highlights'],
      ['javascript', 'highlights-jsx'],
      ['tsx', 'highlights'],
    ],
  },
  typescript: {
    aliases: ['cts', 'mts', 'ts'],
    captures: SCRIPT_CAPTURES,
    dir: 'typescript',
    highlights: [
      ['javascript', 'highlights'],
      ['typescript', 'highlights'],
    ],
  },
  yaml: { aliases: ['yml'], dir: 'yaml', highlights: [['yaml', 'highlights']] },
};

/**
 * `markdown_inline`, which is not a language anybody names: it is what a Markdown
 * paragraph is parsed as, once the block grammar has found it (the emphasis, the code
 * span, the link). It is loaded whenever `markdown` is.
 */
export const INLINE = 'markdown_inline';

/**
 * The longest paragraph that is read for its inline spans.
 *
 * `markdown_inline` is not linear: a paragraph of unclosed `*a *a *a` took 17 ms at 1,500
 * characters, 214 ms at 6,000 and 1.8 seconds at 12,000, on a highlighter that runs on
 * every keystroke. A real paragraph is a few hundred characters, so a longer one is
 * drawn with its blocks and without its emphasis, which is the failure that costs the
 * least and is not a hang.
 */
const INLINE_LIMIT = 4096;

const INLINE_SOURCE: Source = {
  dir: 'markdown_inline',
  highlights: [['markdown_inline', 'highlights']],
  limit: INLINE_LIMIT,
};

/** A grammar, read into memory and ready to hand to the parser. */
export interface Resolved {
  aliases: readonly string[];
  captures: ReadonlyMap<string, CaptureToken>;
  highlights: string;
  injections: string | undefined;
  limit: number;
  name: string;
  wasm: string | Uint8Array;
}

/**
 * Refuses a name in `languages` that is not a built-in language, naming it.
 *
 * The types say which names there are, and this package is also called from plain
 * JavaScript, where `SOURCES[name]` was `undefined` and the load failed on a property
 * of it -- a `TypeError` naming nothing. An alias is a name `lang` answers to and not
 * a grammar's own, so it is refused too, saying which grammar it belongs to.
 * `markdown_inline` is refused as well: it is loaded with `markdown` and is not a
 * language anything asks for by name.
 *
 * @param name - The name the app put in `languages`.
 * @throws {Error} When it is not one of {@link BUILT_IN_LANGUAGES}.
 */
export function assertBuiltIn(name: unknown): asserts name is BuiltInLanguage {
  if (BUILT_IN_LANGUAGES.includes(name as BuiltInLanguage)) {
    return;
  }
  const owner = BUILT_IN_LANGUAGES.find((language) =>
    SOURCES[language].aliases?.includes(name as string)
  );
  throw new Error(
    `tree-sitter: ${JSON.stringify(name)} is not a built-in language` +
      (owner === undefined ? '' : `; it is an alias of "${owner}", which is the name to list`) +
      `. Expected one of: ${BUILT_IN_LANGUAGES.join(', ')}`
  );
}

/** What the shipped grammar `name` is, read from disk. */
export async function builtIn(name: BuiltInLanguage | typeof INLINE): Promise<Resolved> {
  const source = name === INLINE ? INLINE_SOURCE : SOURCES[name];
  const parts = await Promise.all(
    source.highlights.map(([dir, file]) => readFile(queryPath(dir, file), 'utf8'))
  );
  return {
    aliases: source.aliases ?? [],
    captures: new Map(Object.entries(source.captures ?? {})),
    highlights: [...parts, source.extra ?? ''].join('\n'),
    injections:
      source.injections === true
        ? await readFile(queryPath(source.dir, 'injections'), 'utf8')
        : undefined,
    limit: source.limit ?? Infinity,
    name,
    wasm: getWasmPath(source.dir),
  };
}

/** What an app's own grammar is, with its WebAssembly given as a path or as bytes. */
export function custom(name: string, grammar: Grammar): Resolved {
  const { wasm } = grammar;
  return {
    aliases: grammar.aliases ?? [],
    captures: new Map(Object.entries(grammar.captures ?? {})),
    highlights:
      typeof grammar.highlights === 'string' ? grammar.highlights : grammar.highlights.join('\n'),
    injections: grammar.injections,
    limit: Infinity,
    name,
    wasm: wasm instanceof URL ? fileURLToPath(wasm) : wasm,
  };
}
