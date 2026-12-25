<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## The website is type-checked by `pnpm check`, through two scripts (SIG-1290)

`website/package.json` has `"type-check": "tsc --noEmit"` and `"typegen": "next typegen"`.
Until SIG-1290 the website had no `type-check` script, so `turbo run type-check` listed
`website#type-check` as `<NONEXISTENT>` and compiled nothing, and the site's TypeScript was
checked only by `next build`, which `pnpm check` does not run. The typed corpus tables behind
`llms-full` (SIG-1269) are the code that made that visible: their completeness is enforced by
types, and the tests happen to catch the same mistake at run time, which is luck and not a gate.

**The type-check is plain `tsc`, and the generated types come from a task in front of it.**
The App Router's `PageProps`, `LayoutProps` and `RouteContext` are globals declared in
`.next/types/routes.d.ts`, which `next-env.d.ts` imports -- and both are written by `next dev`,
`next build` or `next typegen`, and are gitignored. On a clean checkout `tsc --noEmit` alone
fails with `Cannot find name 'PageProps'` on fourteen lines. The Next docs' answer is
`next typegen && tsc --noEmit`, which `should be able to list the files of every type-check
script` (SIG-1074, root `AGENTS.md`) refuses by design: a chain with a part that is not plain
`tsc` is a program that test cannot reproduce. So `typegen` is its own turbo task in
`website/turbo.json` and `type-check` has `"dependsOn": ["^build", "typegen"]`, which leaves the
script plain. `next typegen` takes about 0.2 s and writes `.next/types/**` and `next-env.d.ts`,
which are the task's `outputs`, so a cache hit restores them; its `inputs` are `src/**`,
`next.config.ts`, the tsconfigs and `package.json`. The alternative, excluding the generated
files and writing the route types by hand, would have left every `page.tsx` untyped against its
own route, which is what the helpers are for.

**What the type-check hashes.** The override repeats the root's `type-check` inputs (`inputs`
replaces rather than extends, and `should let no type-check override drop a root type-check
input` is the drift check) and adds what the website's `include` of `**/*.ts` compiles beyond
them: `scripts/**`, `instrumentation-client.ts`, `next.config.ts`, and the ten files its
`scripts/` import from `packages/cli` and `packages/sigil` (`../packages/cli/src/scaffold/**`,
`test/installed-sigil.ts`, `own-suite.ts`, `guides.ts`, `demos.ts`, `spawned.ts`,
`recordings/cast.ts`, and `../packages/sigil/test/growth.ts`).

**The guard learned that a generated file is not an input.** `should hash every file that a
type-check task compiles` compares what `tsc --listFilesOnly` names against the task's hashed
files, and `.next/types/*` and `next-env.d.ts` are gitignored, so no `inputs` entry names them.
What decides their content is the producing task's hash, which the type-check's hash includes
through `dependsOn`. The test now exempts a compiled file only when it matches an `outputs`
pattern of a task the type-check depends on **in its own package** (`generatedFor()`), so
deleting `next-env.d.ts` from `typegen`'s `outputs`, or a hashed website import from the
list above, fails it again -- both were sabotaged. It does not read a `^build` dependency's
outputs, which `compiledBy()` already leaves out.

The type-check reads `tsconfig.json`'s `incremental: true` and leaves a gitignored
`tsconfig.tsbuildinfo` beside it; that is `tsc`'s and is left alone.

**A capture run that changed nothing changes nothing (SIG-1358).** `node scripts/capture-transcripts.ts`
used to rewrite `public/demo-sessions/style/03-animation.cast` and `src/transcripts/demos/style/03-animation.json`
on every run. What varied was the demo's own measurement, not the machine: `demos/style/03-animation.js`
prints `N frames painted, against M at thirty a second`, both counts come from the clock and the load,
and the recording keeps the screen with them in it -- 24 and 45 on one run, 23 and 46 on the next, in
the cast and in the poster the card draws. The demo is **not** changed, because the counter is the
thing it demonstrates, and the numbers are not normalized in the file, because a `\d+` rewritten to a
constant would have to keep the width of the line it sits in. The script instead reads the committed
cast and poster before it empties the directories, and where `said()` -- the comparison
`test/demo-sessions.test.ts` already makes, with the session's `volatile` text taken out -- finds the
new recording the same as the committed one, it writes the committed bytes back. A run that changes
what a demo says, or the order of the escape sequences it says it with (the colours), still rewrites
it. What it does not see, for the two demos with a `volatile` text, is a change that only moves
where text sits, since `said()` collapses white space and the border; delete the two files to force
it. Measured: a full run over the committed tree left `git status`
clean, where before it changed those two files.

**A capture run that stops partway leaves the committed files alone (SIG-1363).**
`scripts/capture-transcripts.ts` emptied `src/transcripts/components/` and then ran every component's
capture, so a run that stopped between the two -- the machine crashed on 2026-12-21 -- left 84
tracked deletions behind. Nothing about the capture was wrong; the order was. The demos and their
recordings already ran their captures before emptying anything, which is the shape this makes the
rule for all three. `replacing()` in `scripts/lib/swap.ts` hands a callback an empty sibling
directory for each target (`.components.staging` beside `components/`), and only when the callback
returns does it rename each target aside, rename its staging directory into place and remove what was
moved aside. A throw, or a rejection, removes the staging directories and leaves every target exactly
as it was, **both** of two targets when the second is the one that failed -- `demos/` and
`public/demo-sessions/` are swapped together, since one without the other is a page with a capture and
no recording. A rename that throws -- Windows refuses one while something holds a file open under the directory --
puts back every target already moved, so a failed swap is not a deletion either. A process killed
inside the callback leaves the targets untouched and a staging directory, which `replacing()` removes
when it is called, along with a `.old` twin a killed swap left. A kill inside the swap itself, which is
two renames per target and no writes, can leave a target missing beside its complete replacement
and the committed files under `.old`: milliseconds, after minutes of capture, and the committed
files are still there to restore from by hand. The next run writes the target again, and **does
not** read the committed recordings for SIG-1358's comparison, since they are not in place, so a
volatile recording is rewritten with new bytes. The three staging names are in `website/.gitignore`.
The staging directory is a sibling rather than a
directory under `os.tmpdir()` so that the swap is a `rename` and never a copy across devices.

SIG-1358's rule is untouched, and needed nothing: the script reads the committed cast and poster
**before** the swap and hands the same bytes to the callback, so an unchanged recording is written
back byte for byte. What the guides' transcripts and `home/screens.json` do is not part of this: each
is one file written in place after its capture succeeded, so there is nothing to empty and a run
that stops leaves some files rewritten and none deleted.

`test/capture-swap.test.ts` is the guard, run against a temporary directory rather than by running
every demo: a callback that throws, and one that rejects after an `await`, leave the target
byte-identical with no staging directory beside it; both targets survive when the second fails; a
stale staging directory is discarded. A last test reads the script and fails when it calls `rmSync`
on anything but the guide's scratch app, because the defect was one line and a helper that nothing
uses protects nothing. A rename that fails mid-swap is tested by removing the second staging directory inside the callback. Sabotaged both ways: emptying the targets before `fill` runs fails four of the
eight, and putting `rmSync(componentsDir, ...)` back in the script fails the source check.

Measured: a full run over the committed tree wrote all 84 components, 132 demos and 16 recordings,
left no staging directory and no deletion, and changed one file, `public/demo-sessions/element/08-scroll.cast`
-- a recording `said()` read as different from the committed one, which is SIG-1358's comparison
and not this change's. It was restored rather than committed.

**`08-scroll.cast` re-recorded differently on a run that changed nothing, and the recorder was why
(SIG-1373).** SIG-1363's full run rewrote that one file, and `said()` was right to call it different:
the first frame said `nothing focused` where the committed one said `focus: the scroll box itself`.
The demo is not nondeterministic. It draws its list, and about fifty milliseconds later (measured idle,
polling `run.output`) draws the readout once the focus ring is filled in -- `ring.set()` and
`input.focus.next()` run after `render()` because the ring needs the root. `recordSession()` waited
for `event 0 arrived`, which is on the first of the two, and then for the child to be quiet for
`QUIET_MS`, 120 ms: so a machine that made the gap longer than that took the first frame (gaps of
143, 209 and 548 ms were measured with a couple of dozen busy loops beside it). `said()` was **not**
widened: the two frames really are different, and a comparison that read them as one would read a
real change as unchanged. A second full run rewrote the same file at a different frame, and that was
the second cause. Three things changed in the recorder instead.

- **`starts` is the text of the first screen once it is finished**: `focus: the scroll box itself`
  for `08-scroll.js` and `09-virtual.js`, which draw the same readout the same way. A script says what
  to wait for rather than how long, which is the rule at the top of `demo-session.ts`; the old text was
  what the first frame had _begun_ with. `should wait for the readout, which is on the screen they open
  with` pins it, and checks the committed first frame carries the text.
- **The child's cursor position question is answered within one ten-millisecond poll, by a pump that runs for
  the whole recording.** An inline canvas asks where the cursor is and gives up after
  `QUERY_TIMEOUT`, 250 ms; a mouse report is translated against what it learned, and a canvas that
  gave up asks again **at the first report, which is spent on the asking**. The answer used to be made
  by whichever `settled()` was running, after its quiet of 120 ms, so on a late run it came after the
  canvas had stopped listening and the first wheel notch scrolled nothing: the film said `37 37 40 43`
  where the committed one says `37 40 43 46`. Traced rather than guessed: every failing run had two
  `ESC [ 6 n` questions in its output and every good one had one, and the answer to the first came
  251 ms after it was asked in the failing run and 171 ms in the good one. `should be recorded after it
  has been drawn, and not before` records a fixture that gives up after 100 ms and draws 80 ms after
  an answer; the old answering, made after a quiet of 120, fails it every time, and so does a pump that
  answers 400 ms late. A failure of the pump is thrown by `settled()` before and after each quiet
  window, and by `recordSession()` once the run is over, so one in the last window still fails the
  recording rather than leaving a question unanswered in it; one that comes after the run was stopped
  is the teardown's and is dropped.
- **An answer counts as a change in `settled()`**, since `press()` is done when the bytes are on the
  pipe and not when the child has drawn what they let it draw: a window that held an answer is
  followed by another whole one. The windows themselves are left as they were, and that is a decision
  rather than a default (the one difference: a window that finds the screen quiet after `SETTLE_LIMIT_MS`
  now returns where it used to throw first). A first version measured the quiet back from the last output
  instead, which is the more exact reading, and moved `style/03-animation.cast`'s first frame from
  `24 frames painted` to `counting frames`: the old windows start where the last one found a change
  and wait up to twice `QUIET_MS` for a child that wrote just after they began, and the committed
  recording was taken at where that lands. It is the sort of change a fix for one recording does to
  another, and it was caught by a full run rewriting a file nobody had touched.

Measured with `uptime` beside it, at a load of about 28 to 40 (24 to 36 busy loops on 18 cores): with the
other two changes and no pump, 26 of 30 recordings of `08-scroll.js` differed from the committed file
(the first wheel notch spent on a second cursor question), and with all three **0 of 30 and 0 of 25**
did, at 2.2 s each. A full `node scripts/capture-transcripts.ts` at a load of about 29 then left `git status`
clean, where the two before it had rewritten `08-scroll.cast` and `07-selection.cast`.
**Under a load several times the core
count a recording still can differ** -- at 136 the first wheel frame was early in 40 of 40, before the
pump -- because "quiet for 120 ms" is a wall clock and nothing here says what the child has finished;
the limit is recorded rather than chased, and `should be what the demos do now` already makes each
recording up to three times before it calls one stale.

Swept: all 16 sessions three times each at that load. `renderer/03-debug` differed once at a load
over 100, by its stats line saying `f15` against `f13`: its `volatile` is the frame _time_ and the
frame count moves under load too, but it did not differ at an ordinary load, and widening what `said()`
ignores is what this entry refuses to do for the sake of a quiet run. `renderer/02-tasks` differed once
at its first frame, where the focused row had not yet taken its colour: the same shape with nothing to
wait for, since `waitFor()` reads text and the second frame changes a style only. It is left, and a
minimum quiet a session can ask for is what a ticket for it would be about. `07-selection` was
rewritten once by a full run, at the block selection after the cursor report is spent -- the same
mechanism as the wheel notch, which the pump should have closed; no run reproduced it in thirty.

**A narrowed capture run replaces what it captured and touches nothing else (SIG-1386).** Every run
used to capture all four kinds, so a change to one component re-recorded the recordings that depend
on the clock too -- a run for six renamed components rewrote `08-scroll`, `03-load-data` and
`03-animation`, and two of them no longer matched a fresh run. The script takes arguments now:

    node scripts/capture-transcripts.ts [<kind>[:<name>]...]

A kind is `guides`, `home`, `components` or `demos`. `kind:name` is one of it: a guide file
(`guides:testing.md`, with or without `.md`), a component slug (`components:text-prompt`), or a demo
as the pages list it (`demos:components/53-settled-answers`, with or without the `demos/` and the
`.js`). `home` is one file and takes no name. Arguments add up, a kind with and without names is the
whole kind, and **no argument is every kind whole, exactly as before**.

The tests that say "run this again" name the narrow form where they know what is stale: the
components test says `components:<slug>` for the one it found, and the demos test says
`demos:<name>`. The guides', the home page's and the recordings' messages still say the bare
command, which is the full run and still right; the recordings' one in particular re-records every
recording that depends on the clock, so a reader who knows which demo is stale should name it.

What makes "touches nothing else" true is the write, and `scripts/lib/capture-selection.ts`'s
`store()` is the one place that makes it. A **whole** kind is written beside its directory and swapped
in (`replacing()`, SIG-1363), which is what makes a component that has gone leave no capture behind --
that is the part of a swap that must stay for a whole kind and cannot be had for a named one, because
swapping in a directory deletes everything the run did not hold. A **named** kind writes each of its
files where it is, with `mkdirSync` and `writeFileSync` and nothing else: it reads no file it did not
capture, removes none, and leaves no staging directory, so the other eighty-three components, every
recording and a file somebody put in the directory are byte for byte what they were. The consequence
worth knowing is that a named run **cannot delete**: a recording or capture whose demo is gone is
removed by a whole `demos` or `components` run, or by hand. Every capture of a run is made before the
first file is written, so a capture that throws writes nothing. Writing the files one after another is
not atomic, and a named demo that has a recording writes its `.json` and its `.cast` as two files; a
kill between them is the one place a narrowed run can leave a card with the previous recording, and
rerunning the same argument fixes it.

An argument that names nothing the script captures -- a kind it does not have, a name its kind does
not have, a name for `home` -- is a `SelectionError`: the message lists the valid kinds or names, the
script exits **2** and has captured nothing, because the whole line is read before the first capture
starts. One bad argument among good ones fails the run rather than capturing the good ones. The names
are read from where they live (`GUIDES`, `COMPONENTS`, `demoFiles()`), so a new component or demo is
accepted with no list kept here.

SIG-1358's comparison still applies to a named demo that has a recording: the committed cast and
poster are read first and written back when `said()` finds the new one the same. A recording that
depends on the clock (`03-animation` counts the frames it painted) can still come back different
under load, in a run that asked for it -- measured, a named `demos:style/03-animation` run on a
machine with a load average of 27 rewrote both of its files with different frame counts and a different
border colour on the focused box. That is what a run that asks for a recording gets; the fix is to ask
for it when the machine is quiet, and not to ask for it at all when the change was about something
else, which is what this is for.

`test/capture-selection.test.ts` is the guard: the argument parsing (every error names what was
accepted, and the script exits 2 with nothing on stdout) and `store()` over a temporary directory --
a named run replaces the files it was given and every other file, a file nothing captures any more
and a directory it was not given are byte for byte what they were, and a whole kind still removes
what is gone. Sabotaged by emptying the directory before a named run writes, which fails the two tests
that say it must not.

## A dynamic route's card says what its page says about unknown names (SIG-1413)

Five pages refused an unknown name with `dynamicParams = false` and their `opengraph-image.tsx`
did not. A metadata image is a route of its own and does not take the setting from the page beside
it, so `/docs/<anything>/opengraph-image-...` answered 200, drew an image and stored it under
`.next/server/route-cache`: CPU and disk for anybody who asked, while the page answered 404. Each
card now says `export const dynamicParams = false;` itself, beside the `generateStaticParams` it
takes from the page.

`test/metadata-images.test.ts` walks `src/app`, and fails for a metadata image under a dynamic
segment that does not agree with its page (or with a layout above it that closes the page), is
closed with no `generateStaticParams`, or has no page beside it. A committed image
(`opengraph-image.png`) under a closed page fails too, since it has no way to say anything. It reads
the written-out `true` or `false` only, and fails on a `dynamicParams` it cannot read (a re-export,
`false as const`), because a page read as saying nothing would pass an open card.

`images: { unoptimized: true }` in `next.config.ts` turns off `/_next/image`, which nothing used
and which resized and cached on request. A change that brings in `next/image` gets unoptimized
images, and removing the setting to change that brings the endpoint back. No test holds it.

**What this does not cover:** the known pages and cards are still copied into
`.next/server/route-cache` as they are first asked for, which the number of pages bounds, and a
dynamic page or `route.ts` that never says `dynamicParams = false` renders any name on request --
the test holds a card to its page, not a page or a handler to being closed. A `sitemap.ts` under a
dynamic segment is a route of its own in the same way and is not walked; there is none.

## Names with no page of their own (SIG-1394)

`components/keys` is no component, so it is in `NOT_MODULES` by name, and what it
exports is written up in the README's `sigil/input` section, which the input
module page is made of. `test/modules.test.ts` holds the page to every export of
the subpath. `HELPERS` is not drawn anywhere: a name listed there is accounted
for, not documented.

A component page's `registry` becomes a `sigil add` command in its Markdown copy
(`componentMarkdown()`) and not on the HTML page. `spinner-frames` sits beside
`spinner`, which is that page's `registry`, so it is a `sigil add` command in the
`lede`, which both forms show. `test/components.test.ts` fails on an entry that is
neither a `registry` nor named in a lede.

## A guide is parsed once for each version of its source (SIG-1427)

`docsPage()` reads every page under `/docs/` to find one, and it is asked for each address
that the links of `llms.txt`, a corpus and a page's `.md` name. Each time, every guide was parsed again: writing
`llms.txt` alone took 16 s of CPU (2.5 s now), and in `next build` the pages waiting on that worker ran into
Next's 60-second limit, `/manifest.webmanifest` among them, so a build on a busy machine failed.

`readPage()` in `src/lib/guides.ts` keeps the last page it made from each file. The file and what it
includes are still read on every call, and the page is parsed again when that text differs, so
`next dev` sees an edit and there is nothing to clear. A `Guide` is therefore shared between
callers: read it, do not change it. A module's page (`modulePage()`) is not kept, and is most of
what is left.

## The look: a low-resolution screen, drawn in whole cells (SIG-1396)

The site was redesigned over six rounds of mock-ups, and what was turned down is as
binding as what was kept.

- **Every corner is square, and nothing is cut or slanted.** `globals.css` has no radius
  token. The one shape is a window (`window`, `window-bar`, `window-label`): a double
  border, a label at the left of its bar, and a halftone shadow. The shadow is an `::after`
  outside the box, so a window never clips its own overflow; what is inside it does.
- **A window is for a terminal, source or a recording.** The components index and the demo
  lists are plain bordered boxes, because eighty shadows would be all anybody saw.
- **The accent is a hot pink on a purple base, with dark ink on it.** White on it is under
  4.5:1. A mint green was tried and turned down.
- **The background is a halftone and not a smooth gradient** (`src/lib/halftone.ts`), one
  function drawn on a canvas in the page and as an SVG on the social cards. It does not move.
- **No heading has a small label over it**, and the home page's title says who sigil is for:
  humans and AI agents. "Nothing else to install" and "write a command once" were both
  turned down as the message.
- **The hero is the one recording that plays by itself**, for the reasons in
  `src/components/hero-player.tsx`: it has a pause button, it stops out of view, and it stays
  on its poster under reduced motion.
- **The hero is an app in the repository**, `src/content/home/hero-app.mjs`, recorded by
  `packages/cli/test/recordings/home-hero.ts` into `public/home/hero.cast`. It is not in
  `public/recordings/`, which `test/gallery.test.ts` holds to the gallery file for file.
- **The home page types no output.** The `deploy` command and the agent's session are read
  out of `packages/sigil/docs/agent-friendly.md` and its transcript, and the person's prompts
  are a capture that `test/home.test.ts` holds to that command's own questions.
- **The band at the top of a docs page is the page's**, so the lede in it is taken out of the
  markdown by `remarkPart()` rather than drawn twice, and `docs-grid` places the band, the
  sidebar, the content and the rail.

## A command's page is its reference, led by what the site adds (SIG-1396)

`src/reference/*.md` is still exactly what `sigil reference` writes. `withSite()` in `src/lib/reference.ts` composes the page from it:
the overview in `src/content/cli/<command>.md`, then the command's own examples moved up from the end, then the tables. It is done to
the Markdown and not in the component, so the `.md` copy, the corpora and search say what the page says.

- **An example is declared on the command** (`packages/cli/src/commands/`), so `--help` has it too. Adding one there and running the
  `reference` script in `packages/cli` is enough for it to be on the page as a line to type.
- **Its output is captured**, by listing it in `CLI_EXAMPLES` (`scripts/lib/cli-capture.ts`) and running
  `node scripts/capture-transcripts.ts cli`. Each is run in a directory made for it, with a `pnpm` that installs nothing first on
  `PATH`, so that what is kept is sigil's words and not a package manager's.
- **What differs between two right answers is marked `varies`.** `sizes` compares only the last line, since any change to the runtime
  moves a file's size and hashed name. `machine` is `sigil package`: its binary is the machine's and its runtime may be a download, so
  the test never runs it, and only a capture run refreshes it.

## `/features` and `/docs/features` are two things (SIG-1396)

`/features` says what sigil does; `src/lib/features.ts` is the whole of it, and `test/features.test.ts` follows every link to its
heading. `/docs/features` is the guide to **feature flags**, and is titled that so the two do not read as one. A feature is a sentence
and a link and not a box: the windows on the page are for what ran. Its screens are captures another page already has.

## A guide plays what it builds, where there is something to watch (SIG-1396)

`src/lib/guide-playback.ts` maps a guide to a recording, which its route draws before the Markdown, because the Markdown ships in the
package and is read on GitHub. Four play a recording the site already had. Two are commands that ask something, which run piped as
well, so they are not in `SESSIONS` (exactly the demos that need a terminal) but in `scripts/lib/guide-sessions.ts`, kept in
`public/guide-sessions/` and made by the `playback` kind. A step with `film` keeps every redraw, which is how the progress bar is seen
moving: the frames come from cutting the finished output at each redraw, and never from when a write arrived. Settings, testing and the
update check have no recording, since their text already shows their output.
