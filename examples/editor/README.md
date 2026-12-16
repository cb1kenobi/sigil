# Editor

A text editor with a Markdown preview: a file tree down the left, the open
files in tabs over a text area with line numbers and syntax highlighting, and,
for a `.md` file, the document drawn beside its source as it is typed. Save,
a mark on the tab of a file with unsaved changes, a dialog before closing one or
quitting over one, and a command palette.

```
pnpm build
node examples/editor/dist/editor.mjs              # the working directory
node examples/editor/dist/editor.mjs ~/notes      # another directory
node examples/editor/dist/editor.mjs --mouse      # wheel, clicks and drag selection
```

Or `pnpm start` from this directory, which opens this example's own source. It
is written in JSX, so it runs as `sigil build` compiled it. `q` exits 0 from the
tree, and asks first while anything is unsaved; Ctrl-C exits 130 without asking.
Without a terminal on both ends `runApp()` refuses: one line on stderr, exit 1.

| Key                  | Where         | Does                                                            |
| -------------------- | ------------- | --------------------------------------------------------------- |
| ↑ ↓, → ←             | the tree      | Move; open and close a directory                                |
| Enter                | the tree      | Open a file in a tab, or show the tab it is already open in     |
| Tab, Shift-Tab       | anywhere      | The next and previous pane; in the text area Tab indents        |
| Escape               | the text area | Back to the tree                                                |
| Shift with a move    | the text area | Select                                                          |
| Ctrl-Y, Ctrl-X       | the text area | Copy and cut the selection to the terminal's clipboard (OSC 52) |
| Ctrl-S               | anywhere      | Save the file showing, if it has changed                        |
| Ctrl-W               | anywhere      | Close the tab showing; asks first if it has unsaved changes     |
| Ctrl-PgDn, Ctrl-PgUp | anywhere      | The next and previous tab, wrapping                             |
| ← →, `1`-`9`         | the tab row   | Another tab                                                     |
| Ctrl-G               | a file open   | Go to a line, asked for in a dialog                             |
| Ctrl-P               | anywhere      | The command palette                                             |
| `q`                  | not typing    | Quit                                                            |

The chords are quiet while a dialog is open: the dialog has the keys. A paste
goes in whole, line breaks and all. Ctrl-W closes a tab rather than
deleting the word before the caret, which the text area would otherwise do with
it; Alt-Backspace still deletes a word.

## What it shows

- **The text area as an editor's.** One `TextArea` per open file, each over the
  document's text as a `State`, with `lineNumbers`, `tab: '  '` and
  `highlightCode()` for the languages the lexer reads (TypeScript, JavaScript,
  JSON, shell, YAML, Markdown, a diff), which marks nothing in a file whose
  extension it does not read. The areas of the tabs not showing are hidden
  rather than built again, so each keeps its caret, selection and scroll. Each
  is handed the document's `caret` state, which opens the file at its first line
  and is what the footer reads as `Ln 12, Col 5`, and its `selection` state, which
  adds `(5 selected)` to it while something is.
- **Dirty, as a comparison.** A document is dirty while its text differs from
  what was last read or saved, so typing a change back out makes it clean again.
  The mark is `●` on the tab and in the panel title (`*` in ASCII). A file is
  written back with the line ending it was read with -- the first one in it,
  for a file with more than one kind -- and a file with no changes is not
  written at all, so a habitual Ctrl-S converts nothing.
- **Closing and quitting ask.** Closing a dirty tab asks Save, Don't save or
  Cancel, starting on Save; Escape is Cancel. Quitting over unsaved changes asks
  Quit or Cancel, starting on Cancel, because that is the answer that loses
  nothing.
- **A command palette.** Ctrl-P opens a field over the commands -- save, save
  all, close, the next and previous tab, go to line number, the preview, focus, reload
  every folder of the tree that has been read, quit, and a "Go to" for each open tab -- ranked by `rankBy()` as it is typed,
  with what matched drawn in the accent by `highlightRuns()`. The cursor follows
  the best match; Up and Down move it without leaving the field.
- **Go to line, by writing the caret.** Ctrl-G, or "Go to line number" in the palette,
  asks for a line number and writes the document's `caret` state with it. The
  area moves its caret there and scrolls it into view, and the footer's
  `Ln 12, Col 1` follows, because both read that one state. A number past the
  last line goes to the last.
- **The preview.** `MarkdownViewer` at the width its pane is given, with code
  blocks highlighted by the same lexer, read again when the source changes -- only
  where it changed. It builds only the part in view, so a key costs a screenful however long the file
  is, and it keeps its place while you type. Its edge drags, and the palette hides
  it.

## What it costs

Typing, measured as of SIG-843: a key into the text area and the frame that draws
it, the median of forty, at 160 by 45 -- a key is fed in and a frame forced, so the
time around it is the whole cost. Opening is Enter on the file in the tree until
its tab is drawn: reading the file and its first frame. The Markdown rows have the
preview showing. `scripts/measure.ts` prints these figures for one pass, and the paragraph after
the table says what it was made of and how the three passes became one.

| File                                      | Open   | A key  |
| ----------------------------------------- | ------ | ------ |
| TypeScript, 100 lines                     | 7 ms   | 1.1 ms |
| TypeScript, 5,000 lines                   | 12 ms  | 1.2 ms |
| TypeScript, 50,000 lines (1.9 MB)         | 51 ms  | 2.3 ms |
| The same 50,000 lines as `.txt`           | 14 ms  | 2.6 ms |
| Markdown, 2 kB (this repository's README) | 22 ms  | 5.4 ms |
| Markdown, 51 kB                           | 31 ms  | 8.8 ms |
| Markdown, 136 kB                          | 37 ms  | 11 ms  |
| Markdown, 255 kB                          | 48 ms  | 15 ms  |
| Markdown, 919 kB                          | 89 ms  | 44 ms  |
| Markdown, 1.3 MB                          | 115 ms | 59 ms  |

Made on node 24.18.0, arm64 macOS 27.2.1 on an M5 Pro (18 cores), **not on a quiet
machine**: other agents were running test suites throughout, and the load average
read 3 to 11. Each row is a process of its own, five runs of forty keys, and the
table is the median of three such passes. The runs agreed more than the load
suggests: a row's key figure moved by 0.1 ms from pass to pass for the TypeScript
rows and by up to a millisecond for Markdown (the 51 kB row, 8.8 to 9.9 ms, was the
widest), and opening moved by up to 4 ms. Take them as good to about 10%, and read
a smaller difference than that as noise.

The files are this repository's own, so that nothing is committed to measure: the
TypeScript is `packages/sigil/src` end to end, without declaration files and without
any line over 200 characters, cut at 100, 5,000 and 50,000 lines (its lines are
shorter than a hand-written file's, which is why 50,000 of them are 1.9 MB), and the Markdown is the repository's decision files and the runtime's
README, cut at a block near each size. Earlier versions of this table were measured
over other files, so the 50,000-line row is not comparable with the 3.3 MB one it
replaces, and a Markdown row differs from the SIG-468 figure for the file it
borrowed its size from by up to 15% at the two largest sizes, which is a different
document as much as a different afternoon. The caret is at the top and the key is
`x`; typing in the middle or at the end of the 50,000-line file, and at colour levels
0 and 3, measured the same to within 0.4 ms, before the change the last paragraph
is about.

What a key costs in a long file is what is left once nothing is lexed again. A
highlighted 50,000-line file spent nearly all of 29.5 ms highlighting the whole
value again, which the plain-text line beside it showed, and the text area now lexes
only the lines an edit changed for TypeScript, JavaScript, JSON, the shell (SIG-848),
YAML and a diff (SIG-382): a highlighted file is within noise of the same file as
text, and what both pay is the area's own work on a value of that length. Putting the
whole value through `highlightCode()` again, which is what `highlight` did with a
function that carries no `lines`, was 33 ms a key over these 1.9 MB, with the selection count
below still in it, so the incremental path is about 30 ms of a key and not a rounding. Opening is the
other half: the first lex of a file is read whole, and is the 37 ms between the two
50,000-line rows. Markdown files are still read whole.

Most of the 8 ms a key cost in that file before this change was neither of those.
The footer's count of what is selected joined and split the whole value on every key
to answer 0, so a 50,000-line file was 7.8 ms a key as TypeScript and 8.2 ms as
text; it returns 0 without reading the text while the selection has one place, which
its call site always said it did, and that is the 2.3 and 2.6 above. The Markdown
rows had it too, about 2 ms at the largest, and were measured again without it.

A preview used to cost what its element count cost, on every key and not only when
it was rebuilt, because a frame lays the whole tree out again once a text in it
changes: 105 ms beside the 51 kB file, which is why it waited 200 ms for a pause
past 16 kB and refused a file past 256 kB. It builds the part in view now, and
since SIG-839 it reads only the part of the Markdown a key changed, so what is left
per key is work that is linear in the document and is not the parse -- chiefly
describing every piece of it to the viewer -- and the preview is drawn as it is
typed at any size, up to 4 MB. The Markdown rows of the table above, from 136 kB
up, are the figures from before that change and have not been measured again on a
quiet machine; what it did is measured, against the whole read it replaced, under
"A text editor with a Markdown preview" in `examples/AGENTS.md`: a key at 4 MB
costs what a key at 2 MB did, and 4 MB, where a key is about 80 ms on a loaded
machine, is where the preview says it is too long instead.

## Layout

| File                | What it is                                                                      |
| ------------------- | ------------------------------------------------------------------------------- |
| `src/index.ts`      | The schema `sigil build` compiles: `[dir]`, `--mouse`, and `runApp()`           |
| `src/root.tsx`      | `App`: the tree, the tabs and the areas, the preview, the footer, the sheet     |
| `src/editor.ts`     | Everything but the tree: documents, areas, saving, dialogs and keys             |
| `src/documents.ts`  | A document: its text, what was saved, dirty, its tab label                      |
| `src/palette.ts`    | The command palette, in a dialog                                                |
| `src/go-to-line.ts` | The dialog that asks Go to line for a line number                               |
| `src/preview.ts`    | The Markdown preview, a `MarkdownViewer`                                        |
| `src/workspace.ts`  | `WorkspaceContext`: the directory, and reading and writing a file               |
| `scripts/`          | `measure.ts`, which prints the cost table; `rows.ts` and `row.ts` are its files |
| `test/`             | The editor over a test terminal, against a directory each test makes            |

`App` takes no props. It reaches the router and `exit()` through `useApp()`, and
the directory through `WorkspaceContext`, so `test/editor.test.ts` runs it with
`runApp()` over `createTestTerminal()` against a temporary directory, and reads
every save back off the disk.

## What it works around

Each is a small local answer where sigil has no answer yet.

- **A text area borrows an owner.** Each is built from a key, which has no
  owner, so it is built under a branch of the component's and disposed with its
  tab (SIG-335's `body` function covers a dialog, and a text area is not one).
