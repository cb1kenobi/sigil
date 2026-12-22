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
