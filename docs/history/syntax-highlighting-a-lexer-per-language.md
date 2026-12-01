# Syntax highlighting: a lexer per language — how it was arrived at

The settling of the ticket's open questions, the measurements, the review
findings and the sabotage pass behind "Syntax highlighting: a lexer per language,
and one seam for four components" in
[packages/sigil/src/components/AGENTS.md](../../packages/sigil/src/components/AGENTS.md)
and "A syntax token's role is the theme's table" in
[packages/sigil/src/theme/AGENTS.md](../../packages/sigil/src/theme/AGENTS.md).
The decisions are there; this is the record of how they were reached. SIG-289.

Machine: arm64 macOS, node 26.10.0, with five other agents building and testing
alongside, so the milliseconds are worth reading against each other rather than
as absolutes.

#### The questions the ticket left open

- **Tree-sitter, or a small lexer? Both?** The lexer, in core, now; tree-sitter as
  a package of its own, filed as SIG-380. The constraint decides where tree-sitter
  can live and nothing decides that it has to come first: the seam it would fill
  is the one this ticket settled, so the package is one function of that shape and
  needs nothing here to change. Its WASM load is asynchronous and every seam is
  synchronous, which is a question for that package -- an async factory that
  resolves to a synchronous highlighter is the likely answer -- and not one this
  ticket had to answer.
- **Tokens to roles.** `TOKEN_ROLE` already existed, in `prompt.ts`, for the seven
  names the seams had shipped with. It moved to `src/theme` and grew to eighteen,
  every new name a role and none a declaration, so the framework sheet's exception
  count did not move. The theme entry has the mapping and its reasons.
- **One interface?** Nearly already: the four seams shared `HighlightSpan`,
  `tokensOf()` and the roles. What differed was that markdown's hook took a
  language and the others did not. `Highlighter`, `(code, lang?) => spans`, is the
  one type now, and each component hands it what it knows of the language.

#### Checking that the seam change moved nothing

Every existing test of the four seams -- `multiline-extras.test.ts`,
`text-area.test.ts`, `diff.test.ts` and `markdown.test.ts` -- passed without an
edit, and `pnpm check` type-checked every hook those files declare, of both the
one-parameter and the two-parameter shape, against the new type. The website's
captured option tables changed in four places, all of them the type's name and the
new `lang` options.

#### Measurements

`highlightCode()` over this repository's own files, from the built package:

| input                                                     |    size |  lines |  spans |   time |
| --------------------------------------------------------- | ------: | -----: | -----: | -----: |
| `src/components/*.ts` and `src/parser/*.ts`, concatenated | 1.93 MB | 52,603 | 58,777 | ~28 ms |
| `src/components/AGENTS.md`, as Markdown                   |  844 kB |      – |  7,800 | ~16 ms |
| `.github/workflows/test.yml`, as YAML                     | 5,093 B |      – |    124 | 0.4 ms |

So the text area's 50,000-line case costs a keystroke about what SIG-283 measured
for its regex highlighter, and incremental highlighting is SIG-382.

The pathological inputs in `linear time` -- thirty of them, a million characters
each -- took at most 44 ms with every guard in place, against a two-second
deadline.

#### Review findings, before and after the first test

- **Markdown's closer searches were per line.** The first version built its
  `finder()`s inside the per-line function, so a line with a `[` and no `]` after
  it ran `indexOf()` to the end of the document -- from every such line. Found by
  reading the lexer back before a test was written, and made per document.
- **An `\s` the shell loop had no case for was a word of no characters**, and the
  loop never advanced: a no-break space hung it. The word now takes at least one
  character, and a test types one.
- **A spread was read as a member access**, so `...Foo` lost its type colour: the
  third `.` of `...` had no `.` after it. A `.` with a `.` on either side is not a
  member access.
- **Looking at real files** found the shell lexer's two worst readings: a `"$(cd
  "$d")"` -- a substitution inside a string, with quotes of its own -- ended the
  string at the inner quote, and every `case` pattern was coloured as the command it
  is not. A `$(` inside double quotes is now read as a command with the string
  carrying on after its `)`, and a `case` pattern is a word.

#### Sabotage

Seventeen sabotages, each type-checking, each run against
`test/components/highlight.test.ts` and restored from a copy compared byte for
byte afterwards.

| sabotage                                             | first pass, 200,000 chars | second pass, 1,000,000 chars |
| ---------------------------------------------------- | ------------------------- | ---------------------------- |
| a regular expression that failed is looked for again | caught, 12.7 s            | caught, timed out            |
| the shell's `${` search is `indexOf()` per call      | **survived**              | caught, 15.1 s               |
| Markdown's searches are made per line                | **survived**              | caught, 3.3 to 7.9 s         |
| a code span's closer is searched for per opener      | caught, 3.1 s             | caught, 3.3 s                |
| a shell word may be no characters long               | caught, hung              | --                           |
| the third `.` of a spread is a member access         | caught                    | --                           |
| any `}` closes a template hole                       | caught                    | --                           |
| a fenced block is never read in its own language     | caught                    | --                           |
| a `$(` inside double quotes is string                | caught                    | --                           |
| a `case` pattern is a command                        | caught                    | --                           |
| a JSON string before a `:` is a string               | caught, by three tests    | --                           |
| a YAML block scalar's lines are read as YAML         | caught                    | --                           |
| every `---` line is a patch header                   | caught, by two tests      | --                           |
| `variable` has no role                               | caught                    | --                           |
| a diff side's language ignores the other side's name | caught                    | --                           |
| a text area hands its highlighter no `lang`          | caught                    | --                           |
| a prompt hands its highlighter no `lang`             | caught                    | --                           |

The two survivors are the finding worth keeping. Both sabotages replaced a
remembered search with a fresh `indexOf()` per call, which is quadratic -- and
`indexOf()` scans at memory speed, so at 200,000 characters the quadratic finished
in well under the two-second deadline. A deadline only tells the shapes apart
where the quadratic is far past it, so the inputs went to a million characters,
where the guarded lexers take at most 44 ms and every unguarded one takes seconds.

#### SIG-382: an incremental highlight

The record behind "An incremental highlight" in the same section of
`packages/sigil/src/components/AGENTS.md`. Machine: arm64 macOS, node 26.10.0, the
machine loaded by other builders (load average 8 to 12), so the figures are worth
reading against each other.

**The measurement.** A keystroke in a 50,000-line TypeScript value in a `TextArea`
with line numbers, caret in the middle, at 80 by 20: forty keys after ten warm-up
ones, each a press, a `flush()` and a frame, the median of the forty, five runs of
each build alternating.

|                     | median of five runs | spread of the five medians | floor |
| ------------------- | ------------------- | -------------------------- | ----- |
| before, whole value | 24.0 ms             | 23.9 to 24.4 ms            | 23.0  |
| after, line by line | 0.60 ms             | 0.59 to 0.61 ms            | 0.51  |
| no highlighter      | 0.54 ms             | 0.54 to 0.59 ms            | 0.48  |

The first three runs of the same script, before the machine settled, gave 26.5, 56.9
and 59.1 ms for the old build: the spread under load is what the five alternating
runs were taken to get under. Reading a whole value got slower by about 30%, which
is what a per-line protocol costs: 5.7 MB of this repository's TypeScript (146,686
lines), medians of nine reads, 50.6, 51.9 and 51.9 ms before and 67.8, 68.4 and
66.5 ms after.

**The differential check.** The old whole-document lexers were kept as a scratch copy
and `highlightCode()` compared with them, JSON-serialized span for span: every file
in the working tree with a name `highlightCode()` reads (2,575 under 400 kB), and
20,000 random programs per language built from fragments of its own syntax -- the
opener and closer of every construct, a backslash, a line break, a carriage return.
Every disagreement was shrunk by deleting characters while it still disagreed, which
found exactly three (the fuzz skipped the inputs they come from by pattern, more broadly
than the three -- any JavaScript line with a `/` before a backslash and a line break,
any JSON with a backslash and a break -- and review re-ran about 300,000 programs per
language excluding only inputs where the old lexer's span itself crossed a break, with
no further difference): a regular expression with a backslash before a line break, a
JSON string with one, and a JSON key whose colon is two blank lines down. The first
two are not what the languages say and the third is the one line of reach, and they
are the three exclusions the fuzz carries, so that the rest is compared. The check is
a scratch file because the old lexers are gone from the tree; the permanent form of
it is `text-area-highlight.test.ts`, which edits an area at random and compares the
picture with a fresh area drawn over the same value.

**What running it found.**
`${` on every line, which `linear time` already carried, grew 188-fold at eight times
the input the first time the script lexer ran: its holes were an array, an array is
copied to be changed on a state that must not change, and a stack as deep as the file
copied once per line is the file squared. A linked list that shares its tail made it
linear again. The 50,000-line test first passed against a sabotaged stopping rule
because it typed at the end of the value, where one line is all there is to lex
whether the rule works or not -- the caret starts at the end -- so it places the
caret in the middle.

**Sabotage: nine, all caught**, each type-checking: the stopping rule never stopping
(three tests), stopping at once (seven), the line above an edit not re-lexed where a
state peeks (two), offsets into the line made one off (three), the spans and states
not spliced when an edit changes the line count (six), the script state's equality
ignoring the brace depth (one), equal always (five), a span that runs over a line
break ending at the break instead of past it (one), and a hole's depth read off by
one (two).

**Review round 1** found two things worth the record. `equal()` on two stacks of holes
that differ only at the bottom walked the whole stack, and a text area compares once
per line it reads on through, so one edit to the first line of a file with `${` on
every line cost 1.0 s at 16,000 lines and 4.6 s at 32,000; each hole now carries a
hash of the stack below it. And `changed()` told the app (`value.set()`, `onChange`)
before it spliced and re-lexed, so a handler that threw on an edit that changed the
line count left the states and spans one line short for good, where the whole-value
path re-lexed everything on the next edit and healed; it lexes first now, and a lexer
that throws partway marks the area to lex the lot on the next edit.
