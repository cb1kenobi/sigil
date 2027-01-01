# Disk usage

Where the space went. A tree of everything under a directory down the left, each
with its total, largest first, and a treemap of the same tree on the right: one
rectangle per file, its area its size, nested by directory, coloured by what kind
of file it is. The selection is one: moving in the tree outlines the rectangle,
and clicking a rectangle, or moving to it with the arrows or `h` `j` `k` `l` once
the map has the focus, selects it in the tree. `r` scans again, `d` deletes after
a confirm, and `t` moves to the trash after one.

```console
$ pnpm build
$ pnpm start                 # this directory
$ pnpm start ~/Downloads     # somewhere else
```

It is written in JSX, so it runs as `sigil build` compiled it. `q` exits with 0
and Ctrl-C with 130. Without a terminal on both ends `runApp()` refuses: one line
on stderr, exit 1.

## Keys

| Key               | Does                                                  |
| ----------------- | ----------------------------------------------------- |
| Tab               | Move the focus between the tree and the map           |
| ↑ ↓, `j` `k`      | Move; the map's outline follows                       |
| → ←, `l` `h`      | Open a directory, close it, or go to the one it is in |
| ↑ ↓ ← → on a map  | Move to the next tile that way; `h` `j` `k` `l` too   |
| Space             | Open or close a directory                             |
| Enter             | Map the selected directory, or the one a file is in   |
| Backspace         | Map the directory above the one mapped                |
| `d`, Delete       | Delete, after a confirm that starts on No             |
| `t`               | Move to the trash, after a confirm that starts on Yes |
| `u`               | Take the last item `t` moved back out of the trash    |
| `r`               | Scan again                                            |
| A click on a tile | Select what it is, opening the tree down to it        |
| `q`               | Quit, with 0                                          |
| Ctrl-C            | Quit, with 130                                        |

A double click on a row or a rectangle maps it, as Enter does. Moving the selection out of the
directory mapped maps the directory both are in, so what is selected is always on
the map.

## What it shows

- **Sizes are file lengths, in powers of 1000**: `512 B`, `8.2 kB`, `530.1 GB`,
  which is how a disk is sold and how Finder counts. A directory's size is what is
  in it. A file with more than one name (a hard link) is counted once, at the name
  that sorts first; the others say where it was counted. A symbolic link is listed
  and never followed, and counts for nothing.
- **The map is squarified**: each directory is divided into rectangles kept as
  close to square as the sizes allow, in half blocks, so a cell holds two
  rectangles' colours one above the other. Every rectangle keeps its last column
  and row in the terminal's own background, so two side by side never run
  together, and a directory directly under the one mapped keeps one more, so the
  first division -- which directory the space went to -- reads at a glance. It is
  the library's `Treemap`, from `@ttylabs/sigil/components/treemap`.
- **Colour says what kind of file**: code, text and documents, images, audio and
  video, archives, binaries, and everything else, in the six hues a 16-colour
  terminal has and a grey. At truecolor each rectangle is shaded as a cushion,
  brightest near its middle. The tree draws the same colour as a square beside
  each file, which is the legend.
- **A rectangle of many files has a texture**: a directory with no room to divide,
  or the items of a directory too small to draw on their own gathered into one
  ("+120", "37 more"), is a checker of two shades rather than solid. So the
  difference reads at every colour level, the last one included: with no colour
  at all the map is blocks and spaces, solid and checkered, and the selection is
  drawn hollow.
- **The scan runs as you watch**: the counts and the directory being read are on
  the map until it ends, and a scan from `r` keeps the last one on screen until
  the new one is ready, with the selection and the open directories where they
  were. It does not follow links, does not enter a directory on another device
  (as `du -x` does), and lists a directory it could not read with the reason. A
  directory with two paths, as macOS gives `/Users`, is scanned once, and the other
  path says where; it is not deleted from there. A disk with more files than fit in
  Node's memory ends the scan with a message rather than a crash.
- **Delete is permanent**: it does not go to the trash. The confirm says what is
  going and how much, and starts on No, so Enter and Escape both keep it. The
  sizes above it are taken down at once, without a rescan; if the delete fails
  part of the way, it scans again rather than guess at what is left. The root is
  not deleted from here, nothing is while a scan is running, and `r` waits for a
  delete to finish.
- **Trash can be undone**: `t` moves the selection to the trash -- the Finder's,
  the Recycle Bin, or the freedesktop trash a Linux desktop reads -- so its
  confirm starts on Yes. The tree loses it as a delete does, but the line says
  nothing is freed until the trash is emptied. A trash inside the directory
  scanned (a home directory on Linux) is scanned again instead, since the space
  only moved, and so is one Windows did not say the place of. Where the trash will not take it, it stays and the reason is shown: it is
  never deleted instead.
- **Undo** is `u`, once, for the last item `t` moved: it goes back to where it
  was and the tree is scanned again, with the selection on it. Where something
  has its name again, it stays in the trash and `u` is still there to try. The
  footer lists `u` only while there is something to take back.
- **A name is drawn as it is**, except that a control character in it is drawn as
  `�`, so a name that holds an escape is not a different name on screen.

## Not here

Renaming and opening files, filtering by name or kind, and watching the
disk for changes (`r` scans again).
