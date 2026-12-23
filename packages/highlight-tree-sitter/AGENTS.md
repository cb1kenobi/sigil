# `packages/highlight-tree-sitter` — deliberate decisions

These are the decisions about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing anything in this
area. The root [AGENTS.md](../../AGENTS.md) holds the rules that apply everywhere and
still applies in full.

`src/captures.ts` is the table from a capture to a token, `src/grammars.ts` is the
grammars this package ships and the shape of one an app adds, `src/edit.ts` is the
edit a tree is told about and the splice that keeps spans in step with it, and
`src/highlighter.ts` is `treeSitterHighlighter()`.

## Deliberate decisions — do not "fix" these

### A tree-sitter highlighter, in a package of its own (SIG-380)

`highlightCode()` is a lexer per language, and the ticket is the grammar behind the
same seam. **Nothing in `@ttylabs/sigil` changed**, which is the claim the ticket made
and the one worth recording as measured: every seam takes a `Highlighter`, and a
function of that shape is all this package exports. The dependencies are the exception
to the zero-dependency rule that this package exists to be -- `web-tree-sitter` and
`tree-sitter-wasm`, pinned exactly, in **this** manifest and no other -- on the
reasoning "An XML config store" gives for a parser: an app that wants it installs a
thing that brings it, and an app that does not pays nothing.

- **`web-tree-sitter`, the WebAssembly build, and not the native `tree-sitter`
  binding.** The native one compiles per platform and per Node ABI, or ships a
  prebuilt binary per platform -- which is the cost `rolldown` and `oxc-parser`
  already put on this repository, and the cost `sigil package` would then carry into
  every app. WebAssembly runs the same file under Node and under Bun on every
  operating system, with nothing built on install.
- **`tree-sitter-wasm` is where the grammars come from, and the choice was the
  hardest one in the ticket; Chris may want to change it (SIG-380).** What was weighed,
  against what is wanted -- a compiled grammar **and** a highlights query for
  JavaScript, TypeScript and TSX, JSON, shell, YAML, Markdown and a diff:
  - **The grammars' own packages** (`tree-sitter-javascript`, `tree-sitter-typescript`,
    `tree-sitter-json`, `tree-sitter-bash`, `@tree-sitter-grammars/tree-sitter-yaml`)
    ship a `.wasm` and a query each, and they are the ones with a maintainer per
    grammar. Each also has `"install": "node-gyp-build"`, which builds a native addon
    when there is no prebuilt one -- the thing this package chose WebAssembly to avoid,
    run on `npm install` and blocked outright by pnpm's build approval -- and the
    TypeScript one is 38 MB unpacked. They carry **no Markdown and no diff** grammar
    as WebAssembly at all (`@tree-sitter-grammars/tree-sitter-markdown` ships queries
    and sources, `tree-sitter-diff` is not on npm), so two of the languages
    `highlightCode()` reads would be left to the app to compile.
  - **`@vscode/tree-sitter-wasm`** is Microsoft's and has JavaScript, TypeScript, TSX
    and shell, but no JSON, YAML, Markdown or diff, and **no queries**, which would
    mean writing and maintaining every highlights file here.
  - **`tree-sitter-wasms`** has JSON, YAML, shell and the TypeScript family, no
    queries and no Markdown, and was last published in October 2025.
  - **`tree-sitter-wasm`** (2.0.5, MIT) has every grammar above, **and the
    query files**, no install script, and each `.wasm` carries a sigstore
    attestation. It is a single person's repository (`Crysthamus/tree-sitter-wasm`,
    created May 2026), it holds about a hundred languages, and so it is **12 MB to
    download and 134 MB unpacked** where the nine grammars used are 5.7 MB of that.
    It was chosen because it is the only one that covers the ticket's list without
    this package writing or compiling a grammar; the other half of the decision is
    that nothing else here is coupled to it -- `src/grammars.ts` reads it through
    `getWasmPath()` and `getQueryPath()`, and an app that would rather use another
    source gives `grammars` its own `wasm` and `highlights`, which is the same shape.
    Moving to one of the others is a change to the table in that file and nothing else.
- **A highlighter is an async factory that resolves to a synchronous function**, which
  is what the ticket's "To settle" said it probably was and is what "Textarea extras"
  forces: every seam draws something while it waits, and for a highlight there is
  nothing to draw but the code. `treeSitterHighlighter()` loads every grammar and
  compiles every query before it resolves; what it returns never awaits. The runtime
  (`Parser.init()`) is process-wide state and starts once -- the first highlighter's
  `runtime` is the only one read, and a start that failed is forgotten so the next call
  can try again (`should refuse a runtime that is not one, and be able to try again`).
- **The whole of `highlightCode()`'s list ships, except where no WebAssembly grammar
  exists, and a grammar an app adds is data it hands over.** `bash`, `diff`,
  `javascript`, `json`, `markdown`, `tsx`, `typescript` and `yaml`, plus
  `markdown_inline`, which is loaded with `markdown`, is what Markdown hands its
  paragraphs to, and is **not a name** -- it is not in `languages` and a fence that says
  it is not highlighted (`should not list the inline grammar as a language`).
  The names a language goes by are `codeLanguage()`'s, from
  `@ttylabs/sigil/components/highlight`, and `tsx` is its own grammar where
  `codeLanguage()` calls it `ts` -- one list of what a fence or an extension is called,
  not a second one here. An app's `grammars` entry is a `wasm` (a path, a `file:` URL
  or bytes) and a `highlights` query; this package never reads a file an app did not
  name, and a built-in of the same name is **replaced**, because "add" and "replace"
  would otherwise be two options for one thing.
- **A grammar that will not load, and a query that will not compile, throw naming the
  language.** `web-tree-sitter`'s own messages say a wasm failed to instantiate or that
  a query has a bad node name and neither says which of nine grammars it was. They are
  plain `Error`s -- an invalid declaration is a crash, not a `CLIError` -- carrying the
  original as `cause`.
- **Markdown is read in two passes and fenced code is injected, and the injection is
  deliberately small.** The `markdown` grammar parses blocks, and a paragraph's
  emphasis, code spans and links are a second grammar, `markdown_inline`, which the
  block grammar's `injections.scm` says to apply to every `inline` node. A fenced
  block's `(info_string (language))` names another. Both are read from the grammar's
  own injections query: `@injection.content` is the stretch, and the language is
  `@injection.language`'s text or `(#set! injection.language "...")`. **A stretch is
  parsed as a string of its own** and not as an `includedRanges` parse of the whole
  document, which is what an editor does, because two paragraphs would then be one
  `markdown_inline` document and an `*` in the first could close in the second. What it
  costs is that an `inline` node inside a block quote still holds its `> ` markers, so
  a quoted paragraph's emphasis can differ from a Neovim's. A
  paragraph over 4,096 characters is not read for its inline spans at all, because
  that grammar is not linear (below). Depth is two; a language does not inject itself; a language that is not loaded is skipped. Only Markdown has an
  injections query among the built-ins, because JavaScript's would mean a regular
  expression grammar and an HTML grammar nobody asked for.
- **What was not tried: `sigil package` over an app that uses this.** `web-tree-sitter`
  finds its `.wasm` beside its own module and the built-in grammars are read out of
  `node_modules/tree-sitter-wasm`, so a bundled single file needs both beside it or an
  app's own `wasm` bytes -- which `runtime` and `grammars.*.wasm` taking bytes are for
  -- and the README says so. No packaged binary was built with it, which is a gap and
  not a finding.
- **The package name is not yet reserved on npm** (SIG-380). The first publish of an
  opt-in package needed a placeholder under the scope, as was done for the others, and
  this one has none.

### Captures to tokens: what a grammar's names become (SIG-380)

**A capture is drawn as the token `TOKEN_ROLE` already gives a role, so one theme
colors both highlighters.** A highlights query names what a node is in a dotted
vocabulary editors share and no two agree the edges of -- `@keyword.function`,
`@string.special.key`, `@text.title` against `@markup.heading`. A sigil token is one of
the names in `TOKEN_ROLE` in `@ttylabs/sigil/theme`, plus `emphasis` and `strong`,
which draw in no role and are there for an app's sheet exactly as `highlightCode()`
leaves them. `CAPTURE_TOKENS` is the table, written out rather than derived so that
reading it says what a theme will do, and `tokenForCapture()` reads it by the **longest
dotted prefix**: `keyword.operator` needs no row, and `string.special.key` has one
because a JSON key is not what a `string.special` is.

- **Nothing and clearing are different, and `@none` is the only one that clears.** A row
  of `null` is **ignored**: the capture draws nothing and leaves what an enclosing
  capture drew, so an operator or a bracket inside a string stays a string. `ERASE` is
  `@none`, which Markdown's grammar uses to take the fenced block's color off its body so
  an injected language can draw there. The two are not one value, because a bracket
  that erased would take the color off everything it sits in.
- **Identifiers are drawn as nothing on purpose.** `@variable` and `@variable.parameter`
  would color every name in a program, and a theme with six colors then has none left
  to say what a keyword is; `highlightCode()` draws none either. `variable.builtin` is
  a `variable` (`this`, `console`), which is the one place an identifier is a token.
  `@property` in JavaScript, TypeScript and TSX is **overridden to nothing** on those
  grammars, where it would be every `obj.name`; it is a token in YAML and for a JSON key,
  where it is the point. A grammar's own `captures` rows are read before the table, and an
  app's `captures` before both, each by the same prefix rule. Where an app and a grammar
  name the same capture the app's row wins, which is what lets an app draw `property` in
  JavaScript at all; the walk is still by name first, so a grammar's `string.special`
  row beats an app's `string` row, as the more specific name. It read the other way
  until a review on #1220 found `property` could not be overridden.
- **A later pattern wins**, which is how every editor reads a query file -- the general
  pattern first, the specific below -- and is how the shipped queries are written
  (`(identifier) @variable` opens JavaScript's). It is implemented by painting each
  capture over the one before it **in pattern order**, since `captures()` answers in
  document order, with a stable sort so that within a pattern a nested pair of captures
  is still outer then inner. Painted as one small integer per code unit and read back as
  runs, which is also why two touching captures of one token are one span, as the lexer's
  are.
- **Two patterns of this package's own are appended where an upstream query loses to its
  own ordering.** `tree-sitter-json` names a key (`(pair key: (_) @string.special.key)`)
  and then `(string) @string`, so under a later-wins rule every key is a string; the
  pattern is said again below it. The diff grammar draws `---` and `+++` as `@diff.minus`
  and `@diff.plus`, which are a removed and an added line, so the two file headers are
  `@meta` as `highlightCode()` draws them. Neither edits upstream: they are `extra`
  patterns in `src/grammars.ts`, and an app that replaces a grammar replaces them.
- **Per-grammar rows say where a grammar and the lexer name one thing two ways.** Bash's
  `@property` is a variable's name, which is `variable` here; the diff grammar's
  `@attribute` is a hunk header, which is `hunk`, and its `@function` and
  `@string.special` are the header lines, which are `meta`.
- **What is known to differ from `highlightCode()`, and is kept.** One pair, held by
  `should call the same text the same token, except where the two are known to differ`:
  the lexer calls a Markdown fence's delimiter line `meta` and the grammar draws it as
  the block it opens (`code`). Beyond that the two say the same thing for the same
  character wherever both say anything: shell flags are `constant` here and plain
  there, a plain YAML scalar is a `string` here and plain there, the heading marker is
  not part of a `heading` here, and `this` is a `variable` and not a `keyword`. A
  grammar knows where the lexer guesses -- a regular expression after `if (ok)`, a
  keyword used as a property name -- which is the point of the package and is pinned in
  both directions. The regular expression is pinned as `regexp`: the JavaScript query
  writes it `@string.special`, which has no row of its own and fell to `string` through
  the prefix rule, so for a round no built-in grammar emitted `regexp` at all -- caught in
  review and not by `should map every capture`, which asks whether a capture is mapped
  and not to what. `SCRIPT_CAPTURES` says it, and `a regular expression, in every grammar
  that has one` asserts the token in `js`, `ts` and `tsx`.
- **`@embedded` is a limit of the painting model, and is recorded rather than fixed.**
  A grammar marks code inside a string -- a template literal's `${...}`, a shell string's
  `$(...)` -- `@embedded`, and the row is `null`, so the substitution is drawn as the
  string around it: `f` in the `${f(x)}` of a template literal is `string`, where `highlightCode()` says `function` (the "wherever both say anything" above is about a character both
  color, and this is one the lexer and the grammar color differently). `ERASE`
  does not do it: paint order is the global pattern order, and the substitution's pattern
  comes after the number and call patterns it would erase. What would is painting by
  node depth before pattern order, which is the model every real highlighter has and a
  larger change than a ticket about a package.
- **`should map every capture a shipped query uses`** compiles each shipped query and
  asks the table about every capture it names, under that grammar's rows. `undefined`
  fails it, since it is a capture nobody decided about and would draw as nothing in
  silence; `null` is the decision to. `should draw every token it names in a role` holds
  the table to `TOKEN_ROLE`. Sabotaged by deleting the `comment` row and by pointing
  `keyword` at a name no theme has: each fails, naming the capture.

### Incremental highlighting, and the line lexer that hands it the edit (SIG-380)

**The tree is incremental and so are the spans, and since SIG-1257 the text area hands the
parser its own edit through `Highlighter.lines`.** The first ticket asked for
tree-sitter's incremental parse as the answer to the text area's per-keystroke cost, and
SIG-382's `LineLexer` was the way it expected to be reached; it was not reachable until
the seam could carry an edit, and the entries below say what was done when it could.

- **What a keystroke costs, measured on `packages/sigil/src/components/text-area.ts`
  (62 KB, 1,667 lines) under a load average of about 30, so as ratios rather than
  figures.** `highlightCode()` reads the whole value in about 0.8 ms. A whole read here is
  **6 to 9 ms**, of which parsing is 4 and the query over the whole tree is 5.6: the
  incremental parse alone is 0.12 ms. So parsing incrementally and querying the whole
  tree buys nothing a user feels -- the query is the cost -- and the answer to "the text
  area's per-keystroke cost" is to **query only what the edit reached**. A keystroke in
  the middle of the file is **0.3 to 0.5 ms**, at the end 0.2 to 0.3, in a top-level
  statement 0.25. Written down because the first version re-queried the whole value
  and was slower than the lexer it was meant to be the better of.
- **The edit is recovered from two values, because the seam hands a highlighter a value
  and never an edit.** `editBetween()` is the longest shared prefix and then the longest
  shared suffix of what is left: always a _correct_ edit, which is all `Tree.edit()`
  needs -- it says what to throw away and what to keep, and a bigger one than the user
  made costs parsing and changes no answer. One tree is kept per language, so a
  highlighter shared by two documents of one language edits one into the other, which is
  correct and no cheaper than a fresh parse.
- **The re-read is the edit, every range `getChangedRanges()` says changed shape, the node
  that holds them and its parent -- short of the root -- and out to whole lines.**
  Everything outside it is the answer it was: spans before it are kept, spans after it
  are shifted by what the edit added, and a span that runs across a boundary is clipped
  and joined to what the window said (`splice()`, which keeps the result **in the form a
  whole read gives**, touching spans of one token being one span). The parent is there
  for a pattern that looks at a sibling or at its own parent -- `(pair key: ... value:
  (arrow_function))` colors a key by what its value is -- and "short of the root" is
  because one statement of a file is not a reason to read the file. A grammar with an
  injections query (Markdown) used to re-read whole, on the reasoning that an injection is
  not local, and does not since SIG-1257 -- see "Markdown is windowed" below. What an
  injection was read as is kept by its text, so a keystroke parses one paragraph again
  and not all of them.
- **"What a whole read says" holds when the edited tree is the fresh tree, and tree-sitter
  does not promise that.** Found in review by fuzzing 12,000 chained edits: three
  mismatches, two bash and one TSX, all in text with error nodes (an unterminated
  `${`, an unclosed template string). The window logic had none -- 9,600 single edits
  and 72 hand-written cases against a raw parser found no stale span while the trees
  agreed -- and a raw `web-tree-sitter` parser, outside this package, reports
  `incremental tree == fresh tree: false` for the case pinned in
  `should answer as the edited tree says, which is not what a fresh parse says`: one
  character typed inside a here-document, a changed range 140 characters away. The
  next edit anywhere brings the two back together. **No window can fix it, since the tree
  is the input**, and parsing afresh when `rootNode.hasError` would cost the whole parse
  (about 4 ms at 61 KB) on every keystroke of a file that does not parse, which is most
  of the time while typing. So the claim carries its condition, and that test documents the
  difference the way `compare.test.ts` holds the one lexer difference: if a new
  `web-tree-sitter` makes it fail because the two agree, drop the condition.
- **What pins it is a randomized comparison against a whole read, not a case.** `should
  say what a whole read says, after every edit` makes 40 seeded edits to each of six
  languages -- an insertion, a deletion, a replacement, of characters that open and
  close strings, comments, fences and braces -- and after **each** asks a highlighter
  made fresh, which has no tree, and requires the two answers to be equal. `when the edit
  is one line of many` does the same with an opening comment, string, backtick and brace
  put on one line of three hundred. Sabotaged twice. Leaving
  `getChangedRanges()` out of the window failed both randomized tests, naming an edit
  that opened a string or a comment further up; ignoring the parent failed **only**
  `should read again a key whose color depends on the value, which is a line away`,
  which is why that one exists -- a key colored `function` because its value, two
  lines down, became an arrow function. The first is a window too small to see a change of
  shape and the second one too small to see a change of context. `should ask the query about the edit and not about the
  value` and `should reuse the tree of the last value` pin the cost directly: the first
  spies on `Query.captures` and requires a range of under 200 characters out of a
  500-line value.
- **A leading edit still reads everything, about 6 ms.** Typing a space before the first
  character of a file moves every row-0 position and the changed ranges cover the file.
  It is rare and not wrong, and it is the whole-read cost, so left. (A `lines` read is
  the same: every row is in the window, and the area lexes every row the window names.)
- **`lines` is implemented, on an `edited()` the seam gained for it (SIG-1257).** The
  version of this entry written for SIG-380 recorded that `lines` could not be built
  without a core change -- `line()` is handed one row and a state and never an edit, so a
  highlighter keeping a tree had to recover the edit from the rows it was shown -- and
  that the additive extension SIG-382 proposed was the follow-up. It is that ticket.
  `LineLexer` has an optional `edited(state, first, removed, inserted, lines)`, which
  `TextArea()` calls once per edit before it re-lexes and once for a whole value it has
  just been given (as the replacement of the start state's one empty line); a lexer
  without it is read exactly as before. The decisions about the hook itself are under
  "A line lexer that is told the edit" in `packages/sigil/src/components/AGENTS.md`.
  What this package does with it:
  - **The edit goes to `Tree.edit()` as the area made it, narrowed to what changed in the
    rows it replaced.** `edited()` holds the document as a string, finds the rows by
    counting, and runs `editBetween()` over the replaced rows only -- two or three lines,
    not the value -- shifted into the value's own offsets and rows by `shiftEdit()`.
    Nothing is recovered from two whole values, which is what the function still does for
    every seam but a text area.
  - **A state names a line, not a row, because rows move.** `LineState` is `{ session, id,
    stamp }`, and the session keeps one number per line that the edit splices exactly as
    the area splices the states it keeps. The first version of this note was right that
    `{ session, row }` fails: after an inserted or deleted line every kept state after
    it has the wrong row, so every one differs and everything below is re-lexed. A line
    asks the session where it is (`rowOf()`, checked against a hint and then searched), so
    the states the area kept from before an edit are still correct after it.
  - **`equal()` is how the area learns which lines below the edit are not what they
    were.** `edited()` parses, reads the window (below) once and keeps each row's spans.
    `line()` is a lookup in what was read, and answers a state for the next row with
    `stamp` set to the session's `serial` while that row is inside the window and `0` after
    it. Two states are equal when they name the same line and neither is stamped by the
    latest edit, or both are stamped alike: a stamp from an earlier edit is read as a
    clean one, so the lines an earlier edit marked do not read as changed again. The
    area stops at the first line past the edit whose state is equal, which is the first
    one outside the window -- the stopping rule the SIG-382 note says tree-sitter's own
    `changed_ranges()` computes. `peeks` is absent, since a query sees the whole tree.
  - **`edited()` may name a line above the edit to lex from**, and answers the window's
    first row when that is above `first`: a key colored by its value two lines down is a
    line the area has no other way to know it must lex. It is the hook's one return value.
  - **The rows the area replaced are always in the window**, whether or not the narrowed
    edit reached them: a paste that replaces three lines with three lines of which one
    differs is an edit of one line, and the area still asks for all three
    (`should answer for every line the area replaced, though the edit changed only one of
    them`).
  - **A session per `start()`, and an abandoned one is freed by the finalizer.** A text area
    asks for a start state to probe the language and again whenever it reads a whole
    value, so `start()` makes a session with no tree until the first `edited()`; the trees
    are `web-tree-sitter`'s own finalizer's to free if the area is dropped, and
    `dispose()` frees the ones still alive eagerly. A session is its own tree, unlike the
    function's one tree per language, so two text areas of one language do not edit one
    document into the other.
- **Markdown is windowed, and the window is the same one for every grammar.** The
  injections query is asked about the window only (`matches()` takes a range), the
  injected stretches are read as before -- each a string of its own, kept by its text --
  and only the part of an injected block that is in the window is painted. Three rules
  of `reach()` came out of making it so, each found by a test that failed:
  - **A match is read again whole if any of it is.** A fence's language is a node beside its
    body, so a keystroke in `json` of a ```json fence is a change to the language of
    every line below it, and the window was the info string alone and left the body the
    color of the old language. `reach()` runs the injections query over the window and takes
    in every capture of every match it finds, to a fixed point. It costs a keystroke in a
    fenced block the whole block (it is parsed whole in any case), and pins
    `should still read a fence whose opening line changed, since the language is its own`.
  - **The parent is read unless it is the root or longer than 4,096 characters.** A document
    with no heading is one `section` holding every paragraph, so a change that spans one
    paragraph widened to the parent was the document: the parent is there for a pattern
    that looks at a sibling, and a pattern's reach is not a paragraph's section. The same
    limit holds a long function body or a long object to the statement or pair that
    changed. It is a limit on **sibling context** and nothing else, and a known one: a key
    whose color depends on a value more than 4,096 characters away, in a parent of that
    length, is read as the changed ranges say and is stale until something near it
    changes. None of the shipped queries has a pattern that long, and
    `should ask both queries about the paragraph typed in, and not about the document`
    is what fails without the limit.
  - **The injections query is asked of whole lines, after the limit.** The limit above
    makes the window a paragraph in a long document with no heading, and the first
    version asked the injections query about the edit's own offsets: a paragraph split at
    the end of its second line leaves the paragraph before the break ending exactly where
    the edit starts, which is outside a range that begins there, so the match was missed
    and the first line kept the spans of a paragraph that no longer ran over it. Found
    by review, on the function path and the `lines` path alike, in documents over 4,096
    characters and with no heading -- and every document in the first fuzz was under it.
    The window is moved out to whole lines before the query is asked, and again after,
    so the range begins inside the shortened node. Pinned by `should paint the line
    above a paragraph split at the end of a line, in a long document with no heading`,
    its text-area twin, and a fuzz of breaks and marks at line boundaries in a document
    of 5 KB: sabotaged by snapping after the loop instead of before it, each fails.
  - **A change only the root holds is read as the ranges say.** A comment opened over ten
    lines is one changed range across ten top-level statements, whose smallest holder is
    the root, and the first version of `reach()` read the root -- the file. It is read
    as the ranges say, for the reason the parent is not read when it is the root:
    one statement of a file is not a reason to read the file. `should read on as far as an edit
    changed what the lines below say, and stop there` fails with the whole file read
    again (200 lines for the comment taken out, against 11).
    The function path gets the same, since the two share `reach()` and `readWindow()`: a
    Markdown value is no longer the exception it was, and
    `should say what a whole read says of a long Markdown document, after every edit` is
    its randomized comparison.
- **What pins `lines`, and what was sabotaged.** `test/lines.test.ts` drives a real
  `TextArea()` with real keys. `should draw what a whole read draws after any run of
  edits` runs 120 seeded steps in each of seven languages -- keys that open and close
  strings, comments, fences and braces, and a paste -- and after each compares the frame
  with a fresh area over the same value, each token kind drawn in a color of its own so a
  `constant` for a `number` is a different picture. The count tests spy on what the
  parser and the queries are asked: the last tree reaches `parse()`, `captures()` is asked
  about under 200 characters of 500 lines, the lines read after a keystroke, an Enter, a
  join and a paste are at most a handful, and the whole-value function is never asked.
  A model of the area's re-lex loop, outside the suite, made about 84,000 random edits --
  an insertion, a deletion, a join, a split and a paste -- over the seven languages and
  two larger documents (a 120-line TypeScript value and a 40-paragraph Markdown one),
  and compared the spans after each with a fresh whole read: no difference. It is not in
  the suite because it is a copy of the area's loop, which is a second definition of the
  stopping rule, and every document in it is under 4,096 characters, so the limit on
  the parent is outside what it can see -- which is how the injections bug above got past
  it. The committed Markdown fuzz is over that length for the same reason. Sabotaged by hand, each failing what it should:
  the parse not given the last tree (`should hand the parser the last tree`, alone); the
  stamp always `0`, so nothing below an edit is read again (eight: six frame comparisons,
  the comment test and the fence test); the line above the edit not returned (five); the
  injection widening off (the fence test, alone); the root read whole (three count
  tests); no length limit on the parent (the Markdown query test, alone); the replaced
  rows not forced into the window (`should answer for every line the area replaced`,
  alone, which is why that test exists -- the suite passed without it); and the lines'
  numbers not spliced (fifteen). In core, the area not calling `edited()` at all fails
  twenty, and the area ignoring the line it returns fails six.
- **What a keystroke costs, measured with a real `TextArea()`, before and after.** The
  inputs are the first 59 KB, to a whole line, of `packages/sigil/src/components/text-area.ts`
  (60,376 characters, 1,578 lines) and of `packages/sigil/README.md` as Markdown (60,364
  characters, 1,216 lines); SIG-380's own inputs were not recorded to the byte, and these
  are the same size and kind. Each figure is the median of 60 keystrokes -- a character
  typed and then taken out again, in the middle line -- after ten that were not counted,
  from a throwaway script that wraps the highlighter in a timer: the time **inside the
  highlighter** and the whole keystroke through the area (input, edit, highlighter, a
  frame). Node 26.15 on one machine under a load average of 3 to 16; the figures moved
  about 10% over the load and the ratios did not.

  | what a keystroke does          | TypeScript, in the highlighter / whole | Markdown, in the highlighter / whole |
  | ------------------------------ | -------------------------------------- | ------------------------------------ |
  | the function, before (SIG-380) | 0.33 ms / 1.3 ms                       | **4.0 ms / 5.1 ms**                  |
  | the function, after (SIG-1257) | 0.33 ms / 1.3 ms                       | 0.40 ms / 1.5 ms                     |
  | `lines`, after (SIG-1257)      | **0.23 ms / 1.1 ms**                   | **0.31 ms / 1.3 ms**                 |
  | `highlightCode()` as `lines`   | 0.00 ms / 0.9 ms                       | 0.00 ms / 0.9 ms                     |

  So the text area now pays the highlighter about a quarter of a millisecond a keystroke
  in either language, against 4 ms for Markdown before. `highlightCode()`, whose lexer
  reads one line, is 0.2 to 0.35 ms of the keystroke cheaper still, which is the cost of
  an incremental parse and one query over the window. Reading a 59 KB value for the
  first time is the same either way (about 22 ms of the highlighter for the TypeScript
  and 52 for the Markdown, mostly the first parse in a process and the grammar's
  warm-up). The TypeScript figure for the function did not move and was never the
  problem: its keystroke was already 0.3 ms. What `lines` buys there is 0.1 ms, and for
  Markdown the 0.1 ms between it and the function now.

- **What it does not do.** A document of a few hundred thousand lines pays for what is
  counted: `edited()` sums the lengths of the rows above the edit and splices a list of one
  number per line, which is linear in the lines above the edit and was
  not measured past a few thousand. A keystroke that changes a grammar's idea of everything
  below it -- an opening backtick -- reads every line below it, as the lexers do. And the
  limit on the parent above is a limit.
- **A value the app writes is read whole, which costs more than the function did.** A
  write is a new `start()` and a new session with no tree, so `edited()` parses and reads
  the whole value, where the function diffed it against the last text and read the
  change. Measured on the 59 KB inputs, a write of one character in the middle, median
  of 30: TypeScript 10.4 ms in the highlighter against 0.36 for the function, Markdown
  13.4 against 0.51. About 4 of those 10 ms are the parse, so handing the last tree to the
  next session would save a third at most -- the rest is the area re-lexing every row and
  a session with no spans for the rows outside a window -- and is not done. A keystroke is
  the case this is for, and a write is rare and one frame. A highlighter without `lines`
  reads a write as the function does.
- **A compiled grammar is shared and never freed, and a failed load frees what it built.**
  `web-tree-sitter` 0.27.3 has no `Language.delete()`, and each `Language.load()` of the
  eight built-in grammars costs about 6 MB: round one measured 60 create, one call,
  `dispose()` rounds taking RSS from 59 MB to 432 MB, linear. So `compile()` keeps the
  promise of a grammar by its file path, a second highlighter shares it, and a promise
  that rejected is dropped so the next call tries again -- a module-level map, which
  `latch-across-await.test.ts` lists like `started`. Bytes an app hands over are not
  keyed and are compiled each time, and the key is the resolved path, so a relative path
  keeps meaning the file it named when it was first read -- and a grammar file replaced at
  that path is not read again in the process. What `dispose()` frees is parsers, queries and trees,
  and a load that fails frees what the grammars before it built and the query the
  failing one had already compiled (`should free what it built when a later grammar does
  not load`, which counts the `delete()` calls).
- **A parse has no time limit, and one input was found that needs a bound.** (The queries
  have one: "A call's queries have a deadline" below. The nested brackets measured here
  stopped at 4,000, short of where their query shows as quadratic.)
  `web-tree-sitter` accepts a progress callback to abandon a parse and this
  does not use one: a highlighter that gives up answers with no spans, which is a white
  screen where a lexer would have drawn something. Measured instead, on eight shapes
  of hostile value at 500, 1,000, 2,000 and 4,000 repetitions: nested brackets, unclosed
  parentheses, unclosed strings, a long line, unclosed fences, deep YAML and a stack of
  here-documents all stayed under 40 ms at 4,000 (a few dozen kilobytes). **Unclosed
  Markdown emphasis did not**: `*a ` repeated 500, 1,000, 2,000 and 4,000 times took
  17, 45, 214 and **1,772 ms** -- `markdown_inline` is worse than quadratic, on a
  function that runs on every keystroke. So a stretch read as `markdown_inline` is
  limited to **4,096 characters** (`limit` on the grammar, `INLINE_LIMIT` in
  `src/grammars.ts`): a longer paragraph is drawn with its blocks and without its
  emphasis, which costs the least and is not a hang. A real paragraph is a few hundred.
  `should not read a paragraph too long to be one for its emphasis` is the pin; with the
  limit at `Infinity` it fails on the emphasis it was not supposed to draw. The lexers
  have a pathological list at two sizes in `highlight.test.ts`; this package has the one
  shape that was measured to need it and not a list, which is a gap.

### A call's queries have a deadline (SIG-1418)

**A value with thousands of unclosed brackets froze the app that highlighted it.** It
parses to one error node with thousands of children, and a query that passes through that
node is quadratic -- `captures()` and `matches()` alike. The window does not help: a query
asked about 15 characters of such a tree took as long as one asked about all of it
(2.1 s at 64,000 brackets). The parse is linear, and so is properly closed nesting.
`highlightCode()` is not affected.

- **One deadline per call, shared by every query in it**, injected ones included: 250 ms
  for a call of the function or an `edited()` of `lines`. It is tree-sitter's
  `progressCallback`, which stops `matches()` as it does `captures()`. What was found
  before it is kept and the rest is plain text. A query with no time left is not started,
  because the callback is asked only every hundred operations. **Neither figure is a
  bound**: the deadline is overshot by a step between two asks, which grows with the
  value. A keystroke in 32,000 brackets on one line took up to 70 ms on a 25 ms budget, and
  in 256,000 about 250 ms.
- **Only the queries are timed.** A parse of a large healthy file takes longer than its
  queries, and counting it would take the color off a file only for being big. What a
  query costs here includes `web-tree-sitter` turning its answer into objects, which the
  callback cannot stop. At a load average of about 10 to 15, 62 KB of TypeScript took
  under 15 ms including the parse, 2.5 MB of this repository's source finished inside the
  deadline, and 2.5 MB of denser code was cut about halfway. So colors do not depend on
  the clock for anything an app normally draws, and do past about a megabyte. There is no
  option to change it: nothing has asked for one.
- **A deadline alone leaves a text area unusable, so a value that ran out is given 25 ms.**
  Every keystroke would wait the 250 ms again. A document whose last read was cut short
  gets 25 ms for the next edit, and the 250 back after a read that is not. It is kept on
  the function's one session per language and on each `lines` session, and both the
  function and `edited()` apply it only to an edit that replaces and adds at most 1,024
  characters: another value is not typing, and gets the whole time.
- **A read that was long and finished keeps the whole time**, so a value just under the
  deadline costs most of it on every key: at a load average of about 20, 16,000 brackets
  in Markdown were 190 ms a keystroke through `lines` and 32,000 in JavaScript 150 ms.
  The first version also shortened after a read over 100 ms, and a healthy one-line value
  of 600 KB then appeared in full color and lost half of it at the first key, found in
  review. Slow is better than a color that depends on history. The same holds for a value
  whose time goes on turning captures into objects, which is never stopped: 256 KB of
  `f(` on one line was 370 to 400 ms on every key, linear as it was before.
- **What it costs, measured through a real `TextArea()`** (Node 26.15, load average
  18 to 20, so read the ratios):

  | unclosed brackets      | appears, before / after | a keystroke, before / after |
  | ---------------------- | ----------------------- | --------------------------- |
  | JSON, 16,000           | 310 / 280 ms            | 170 to 270 / 38 ms          |
  | JSON, 32,000           | 740 / 280 ms            | 650 / 55 ms                 |
  | JavaScript, 32,000     | 660 / 280 ms            | 690 / 56 ms                 |
  | Markdown fence, 32,000 | 650 / 285 ms            | 690 / 58 ms                 |

- **A stretch of an injected language that was cut short is not remembered.** The next
  read that reaches it asks again. One already remembered is still painted when there is
  no time left.
- **What is left plain can stay plain.** An edit re-reads only what it reached, so lines a
  cut read left without color keep none until an edit reaches them, or, through `lines`,
  until the value is written again. The function asked about the same value hands back
  what it kept, so a Markdown fence cut once stays as it was drawn. And a result that
  ran out depends on the clock, so "what a whole read says, after every edit" holds
  only for reads that finished.
- **What it does not cover.** The parse, as above. `Tree.getChangedRanges()`, which is not
  a query and takes no callback, is quadratic for one edit of such a tree: pasting 16,000
  brackets near the front of 16,000 took 0.4 s there, 32,000 into 32,000 took 2.3 s, and
  1,000 into 64,000 took 5 ms. It needs thousands of brackets pasted into thousands.
- **The tests use a clock of their own** (`test/budget.test.ts`): `performance.now()` moves
  by a set step each time it is read, so what runs out does not depend on the machine.

### What a new published package cost, as paid this time (SIG-380)

The list the root `AGENTS.md` gives, paid once more:

- The package table and the "seven"/"eight" counts in the root `AGENTS.md`, the paragraph
  on `packages/`, the sentence about which packages minify with no escape pass, and the
  root `README.md`'s table.
- Two `--filter` lists in the root `package.json`, which `the root build filter` in
  `packages/cli/test/cli.test.ts` would have failed on.
- In `cli.test.ts`: the pinned-dependency manifest list, the published-package list, the
  list of packages with a `tsdown.config.ts`, and the build-hash task list with its
  `reads` row -- and the two counts, `10 + examples` manifests and six packages that must
  peer on the runtime, which are 11 and seven now. In `declarations.test.ts`: the published names and `typed`. In
  `shipped-links.test.ts`: the published names.
- `latch-across-await.test.ts` lists `start()`'s module-level `started`, which is a promise
  shared by every highlighter and cleared when it fails, the same shape as the one already
  listed for the site's search. It refuses nothing.
- `turbo.json` needed no edit, as for the packages before it.
- `demos/package.json` declares the package, and the demo is
  `demos/components/72-highlight-tree-sitter.js`, filed beside `65-highlight.js`
  because its subject is the highlight seam and not what it imports.
- `.github/workflows/publish.yml` still says "all seven of them" in a comment. It is a
  comment and the workflow reads every `packages/*/package.json`, so it publishes this
  one; left alone because a workflow edit is outside this ticket.
