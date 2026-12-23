# @ttylabs/highlight-tree-sitter

A [tree-sitter](https://tree-sitter.github.io/) syntax highlighter for
[sigil](https://github.com/cb1kenobi/sigil). It is a `Highlighter` -- the one
`(code, lang) => spans` function that `markdown()`, `diff()`, `codeView()`,
`TextArea()` and the prompts all take -- that reads code with a real grammar where
`highlightCode()` reads it with a lexer.

```sh
npm install @ttylabs/highlight-tree-sitter
```

`@ttylabs/sigil` is a **peer dependency**: the app and this package share one copy of
the runtime, the app's own. Your app already depends on `@ttylabs/sigil`; if it does
not, install it too.

```js
import { treeSitterHighlighter } from '@ttylabs/highlight-tree-sitter';
import { markdown, TextArea } from '@ttylabs/sigil/components';

const highlight = await treeSitterHighlighter();

markdown(source, { highlight });
TextArea({ highlight, lang: 'ts' });
```

## Why a package of its own

`web-tree-sitter` and a grammar for every language are a dependency, and
`@ttylabs/sigil` has none. An app that wants the more exact highlighter installs this
and an app that does not pays nothing -- the reasoning
[`@ttylabs/config-xml`](https://github.com/cb1kenobi/sigil/tree/main/packages/config-xml)
follows for the same constraint. Nothing in `@ttylabs/sigil` changed for it: every
highlight seam already took a `Highlighter`.

It uses `web-tree-sitter`, the WebAssembly build, and not the native `tree-sitter`
binding, so nothing compiles on install and nothing is built per platform: the same
files run under Node and Bun on every operating system.

## Loading is async, and highlighting is not

Loading WebAssembly is asynchronous and every highlight seam is synchronous -- a seam
needs something to draw while an answer is pending, and for a highlight there is
nothing to draw but the code. So the work is split where the languages are:
`treeSitterHighlighter()` loads every grammar and resolves, and what it resolves to is
an ordinary function. Load it once, at startup, and pass it wherever a `highlight`
goes.

```js
const highlight = await treeSitterHighlighter({ languages: ['typescript', 'json'] });

highlight('const a = 1;', 'ts');
// [ { start: 0, end: 5, token: 'keyword' }, { start: 10, end: 11, token: 'number' } ]
```

A language it has no grammar for, and no `lang` at all, answer with no spans, which
every seam draws as code nobody highlighted. What it resolves to is a
`TreeSitterHighlighter`, a `Highlighter` that also has `dispose()` and `languages`, and
the options are `TreeSitterOptions`.

## Languages

Every language `highlightCode()` reads that has a maintained WebAssembly grammar:

| `lang`                                  | Grammar      |
| --------------------------------------- | ------------ |
| `js`, `jsx`, `mjs`, `cjs`, `javascript` | `javascript` |
| `ts`, `mts`, `cts`, `typescript`        | `typescript` |
| `tsx`                                   | `tsx`        |
| `json`, `jsonc`                         | `json`       |
| `sh`, `bash`, `zsh`, `shell`            | `bash`       |
| `yaml`, `yml`                           | `yaml`       |
| `md`, `markdown`                        | `markdown`   |
| `diff`, `patch`                         | `diff`       |

A name is matched without regard to case, and the ones `highlightCode()` knows --
`codeLanguage()` from `@ttylabs/sigil/components` -- are read the same way here.

Markdown is read in two passes, as its grammar is two: the blocks, and then the
inline spans inside a paragraph. A fenced code block is highlighted as its own
language, for any language that is loaded.

`languages` says which to load, from `BuiltInLanguage`, and `BUILT_IN_LANGUAGES` is the
list of all of them. Every one costs the time to compile its grammar,
once, and the memory of what it compiled to, so an app that draws only JSON can say
so; `[]` loads none, for an app with grammars of its own.

## A grammar of your own

A language is a compiled grammar and a highlights query. Both are data, and neither is
looked for: you hand them over.

```js
const highlight = await treeSitterHighlighter({
  grammars: {
    python: {
      aliases: ['py'],
      highlights: readFileSync('queries/highlights.scm', 'utf8'),
      wasm: 'grammars/tree-sitter-python.wasm', // a path, a file: URL, or the bytes
    },
  },
});
```

`tree-sitter build --wasm` makes a `.wasm` from a grammar, and most grammar
repositories publish theirs. A name a built-in has **replaces** the built-in. A query
is `highlights: string | string[]`, and a list is joined in order.

**A later pattern wins** where two captures cover the same text, which is the order
editors' query files are written in: the general pattern first, the specific one below.
`@none` clears what an earlier pattern drew.

## Colors

A capture is mapped onto the tokens `highlightCode()` already emits, which are the
names a sigil theme gives roles to -- `keyword`, `string`, `number`, `comment`,
`function`, `type`, `constant`, `property` and the rest of `TOKEN_ROLE` in
`@ttylabs/sigil/theme`. So one theme colors both highlighters the same way, and a
theme that restyles a role restyles this.

A capture is looked up by its longest dotted prefix, so `@keyword.function` and
`@keyword.operator` are `keyword` and `@string.special.key` is a `property`.
`CAPTURE_TOKENS` is the table and `tokenForCapture()` reads it. Identifiers
(`@variable`, `@variable.parameter`) and punctuation are drawn as nothing on purpose:
color on every name leaves no color to say what a keyword is.

A capture you want drawn differently -- or a grammar's own capture the table has never
heard of -- is a row of your own, for every grammar or for one:

```js
await treeSitterHighlighter({
  captures: { 'keyword.return': 'invalid', property: null }, // for every grammar
  grammars: { mine: { captures: { label: 'function' }, highlights, wasm } },
});
```

`null` draws nothing, and `ERASE` -- what `@none` is in the table, typed `CaptureToken`
along with a token name and `null` -- clears what an earlier pattern drew; either is a
row an app's own `captures` may hold. A capture no row names draws as nothing too, and
is how an app finds the ones its grammar uses that this table does not:
`tokenForCapture()` answers `undefined` for it.

One thing the table cannot say: a grammar's `@embedded` marks code inside another
language's string (a `${...}` in a template literal, a `$(...)` in a shell string),
and it is drawn as the string around it, so `f` in the `${f(x)}` of a template literal is not a `function` here, though `highlightCode()` makes it one.

## Incremental

Tree-sitter parses an edit and not the file, and so does this. The tree of the last
value a language was asked about is kept, and the next value is parsed as an edit of
it -- the edit being recovered from the two values, since most seams hand a highlighter a
value and never an edit. Then only the lines the edit reached are queried again:
the edit, every range tree-sitter says changed shape, the node that holds them and
its parent, out to whole lines. Everything outside it is the answer it was, shifted.

**A text area hands it the edit itself.** The highlighter carries `lines`, which
`TextArea()` reads a line at a time in place of the function, and which is told which
lines an edit replaced and put there before it asks about any of them. The edit goes
straight to the parser and the area asks for the lines the edit reached, and for as
many after them as their spans changed -- a `/*` that closes ten lines down is eleven
lines, however long the file. Nothing to configure: pass the highlighter as the area's
`highlight`, and a language it has no grammar for is asked the function, as before.
On 59 KB of TypeScript or of Markdown a keystroke costs the text area about a quarter of
a millisecond in the highlighter (0.23 and 0.31 ms measured), where Markdown cost 4 ms
before; the figures and how they were taken are in `AGENTS.md`.

On a 1,700-line TypeScript file a keystroke in the middle costs about half a
millisecond against about six for reading it all again, and what is said is what a whole
read says -- which the tests check after every one of hundreds of random edits -- **as
long as the edited tree is the tree a fresh parse would give.** Tree-sitter does not
promise that while the text has syntax errors (nor does a read that ran past
[the time limit](#the-time-limit) say what a whole one would), and in rare cases (one in about four
thousand random edits of broken code, in bash and TSX) the two trees differ and so do
the spans, until the next edit puts them back. A highlighter cannot tell, and parsing
afresh on every keystroke of a file that does not parse would give up the speed.

**Markdown is read the same way.** The paragraphs and fenced blocks the edit reached are
read again -- a fence whole, since its language is a node beside its body -- and the
rest are what they were. A keystroke in 59 KB of Markdown costs about 0.3 to 0.4
milliseconds in the highlighter, where it cost about 4.

A node is read again beside an edit in it, for a pattern that looks at its sibling or its
parent, only if it is not the whole tree and is at most 4,096 characters long. A pattern
that looks further than that -- a key colored by a value a page away -- is not seen
until something near it changes.

A value the app writes to a text area, rather than one typed, is read whole through
`lines`: about 10 milliseconds for 59 KB of TypeScript and 13 for Markdown, against
under one for the function, which reads the difference. A typed edit is the case it is
for.

One tree is kept **per language**, so a highlighter shared by two documents of one
language reparses a little more than one kept for each; it is still correct. A
highlighter per document is cheap, because compiled grammars are shared (below).

## The time limit

Some values are very slow to query: thousands of unclosed brackets parse to one error node
that a highlights query reads in quadratic time. So the queries of one call have 250 ms
between them, give or take what tree-sitter does between two looks at the clock, which
grows with the value. What was found by then is colored and the rest is left plain.
After a read that ran out, the next keystroke in that value is given 25 ms, so a text area stays
usable, and the whole time comes back after a read that finishes. Ordinary code is
nowhere near the limit, which is reached somewhere past a megabyte of TypeScript,
sooner on a slower machine or in denser code. Lines a cut read left plain stay plain
until an edit reaches them. A parse is not limited.

## Cleaning up

A parser, a query and a tree are held in WebAssembly memory, which JavaScript does
not collect. A highlighter an app keeps for the life of the process has no need to do
anything. One that is made and thrown away calls `highlight.dispose()`, after which
it answers with no spans. What it frees is the parsers, queries and trees. A compiled
grammar stays for the life of the process, because `web-tree-sitter` has no way to free
one: it is shared by every highlighter that reads the same grammar file, so making a
second costs no recompile and no more memory, and a grammar handed over as bytes is
compiled each time it is. A grammar file is read once per process, so one replaced at the same path is not read again.

## Bundling an app

`web-tree-sitter` finds its own `web-tree-sitter.wasm` beside its module, which is right
wherever `node_modules` is and wrong in an app bundled into one file with the module
inlined. `runtime` says where it is: a path, a `file:` URL or the bytes. The built-in
grammars are read out of `tree-sitter-wasm`, so a bundled app that uses them has to
ship that directory beside it, or give its own `wasm` bytes for the languages it uses.

## Options

| Option      | What it is                                                                         |
| ----------- | ---------------------------------------------------------------------------------- |
| `languages` | Which built-in languages to load, by name, not alias. Default: all of them.        |
| `grammars`  | Your own, by name: `wasm`, `highlights`, and optionally `aliases`, `captures`.     |
| `captures`  | Rows for every grammar: a token name, or `null` to draw nothing.                   |
| `runtime`   | `web-tree-sitter.wasm`, as a path, a `file:` URL or bytes. Only the first is read. |

## What it costs

`web-tree-sitter` is about 4.7 MB. The built-in grammars come from the
[`tree-sitter-wasm`](https://www.npmjs.com/package/tree-sitter-wasm) package, which
holds a compiled grammar and its queries for about a hundred languages, so it is the
large part of an install: about 12 MB to download and 134 MB unpacked. The ones this
package uses are about 6 MB of that; the rest is yours if you want it, through
`grammars`.
