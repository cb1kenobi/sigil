/**
 * The claims only a real filesystem can settle.
 *
 * Everything else about the watcher is tested against a source that fires on
 * demand, with no sleeps -- which is what `WatchOptions.source` is for. What a
 * fake cannot prove is the thing this whole module is named for: that a real
 * `save()` through the real temp-plus-rename does not kill the watch. So this
 * file is deliberately short, and every test in it is sequenced rather than
 * slept: a negative is asserted by waiting for a **later** event and then
 * counting, never by waiting a fixed time and hoping.
 *
 * This repository has an entry about a fourteen-second test being a flaky test
 * one busy machine later, and a filesystem watcher is the easiest thing in the
 * world to write that way.
 *
 * ## The premise is measured by hand rather than here
 *
 * That a watch on the **file** dies after the first atomic replace is the
 * measurement the whole design rests on -- and it is a claim about the platform
 * rather than about this code, so it is not in the suite. Measured on macOS
 * before any of this was written: a file watch saw the first rename and
 * **nothing** for the second, where a directory watch saw both. It is also not
 * portable -- inotify watches the inode too, so Linux dies for the same reason
 * by a different route and may emit a different event on the way -- and a
 * platform claim in a suite that runs on nine node-and-os combinations is the
 * flakiest thing there is. The first test below is what pins the *design*: if
 * `fs.watch` on a file ever survived a replace, it would go on passing and this
 * module would merely be doing unnecessary work.
 *
 * The first attempt at asserting it here is also worth recording, because it
 * failed for a third reason: a watcher written to immediately after it is
 * created misses the event on macOS, so the measurement needs a warm-up sleep
 * -- which is precisely the shape this file is written to avoid.
 */

import { createConfig, json, object, type ConfigChange } from '../../src/config/index.js';
import { REARM_SETTLE } from '../../src/config/watch.js';
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  watch,
  writeFileSync,
  type FSWatcher,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sigil-watch-real-'));
});

afterEach(() => {
  for (const { watcher } of canaries.values()) {
    watcher.close();
  }
  canaries.clear();
  rmSync(root, { force: true, recursive: true });
});

/**
 * How long a wait gives the watcher, and the platform, before it says so.
 *
 * Four seconds is also what `demos/config/04-watch.js` waits, which is the one
 * figure said in two places: a demo cannot import from a package's `test/`.
 */
const WAIT = 4000;

/**
 * A second `fs.watch` on a directory that counts what the platform delivered
 * **about the write in hand**.
 *
 * `expected` is the names of the temp files this test has written since the last
 * `mark()`, and `heard` is how many events were about one of them. It is the
 * control for the one question a missing publish cannot answer alone -- see
 * `Stalled`.
 *
 * It is not "any event since the write began", and the difference is the defect
 * SIG-1307 is named for. The platform reports things late and unasked: a bare
 * `fs.watch` armed on a fresh `mkdtempSync()` directory, with nothing written,
 * was told `change` for **the directory's own name** a few milliseconds
 * later, and one armed after a `writeFileSync()` was told `rename` for that file --
 * which is every test here, whose config file is written before the first
 * atomic replace. Counting those called a silent platform a live one and turned
 * a skip back into a failure. A temp name is the one thing that cannot have
 * been reported before the write that made it: it did not exist, and it is
 * never reused. See "The second watcher counts what it was asked about" in
 * `packages/sigil/src/config/AGENTS.md`.
 */
interface Canary {
  expected: Set<string>;
  /** Every event since the last `mark()`, as `type:name`, whether or not it was about the write. */
  events: string[];
  /**
   * Every temp name this test has written on the directory, **never** forgotten at a mark. A
   * late event for an earlier write's temp file is not about the write in hand, so
   * `expected` has forgotten it; it still proves the platform names temp files, which is the
   * one thing a blind note says it does not.
   */
  written: Set<string>;
  /**
   * How many times the canary has been marked. A canary armed microseconds after the config
   * file was written is told a stale `rename:config.json` for **that** write -- 12 of 192 at a
   * gap of 0 to 2 ms, none of 96 at 10 ms -- which is an event and not a temp file, so the
   * first wait on a canary cannot say what the platform names. See `blindness()`.
   */
  marks: number;
  heard: number;
  watcher: FSWatcher;
}

const canaries = new Map<string, Canary>();

/** Whether the test in hand is waiting on events, which `poll` is not. */
let byEvents = true;

/**
 * Whether an event is about a write this test made, which is what the canary counts.
 *
 * A `null` or empty `filename` counts: a platform may not say what moved, and
 * "something happened" errs toward failing, which is the direction a verdict
 * should be wrong in. Everything else counts only if it is a temp name the test
 * wrote, so the directory's own name, an earlier write's temp file and the config
 * file itself -- which the platform may report late for the write that created
 * it -- are all not the platform delivering this write.
 *
 * @param expected - The temp file names written since the last mark.
 * @param filename - What `fs.watch` handed its listener.
 */
function isAboutTheWrite(
  expected: ReadonlySet<string>,
  filename: string | Buffer | null | undefined
): boolean {
  if (filename === null || filename === undefined || filename.length === 0) {
    return true;
  }
  return expected.has(filename.toString());
}

/** What the canary's listener does with one event. */
function hear(canary: Canary, filename: string | Buffer | null | undefined): void {
  if (isAboutTheWrite(canary.expected, filename)) {
    canary.heard++;
  }
}

/** Forgets what the canary has heard and expected: the next write is a new question. */
function mark(canary: Canary): void {
  canary.expected.clear();
  canary.events.length = 0;
  canary.heard = 0;
  canary.marks++;
}

/**
 * The words a note carries when a wait **succeeded** and the canary heard nothing about it.
 *
 * Not `the platform delivered no event`, which `scripts/platform-skips.mjs` counts as a
 * check that was excused: this is a check that was **not** excused, because the config
 * watcher published, and it says the control was blind rather than that the platform was.
 * `CANARY_BLIND` in that script is the other spelling and `platform-skips.test.ts` fails
 * when the two part.
 */
const BLIND = 'the second watcher heard nothing about a write that was published';

/** The words of the one note that lists what a replace was reported as. */
const REPLACE_EVENTS = 'what the second watcher was told for one atomic replace';

/**
 * What the canaries were told since their last mark, spelled for a note: `type:name`, with a
 * temp file this test wrote -- any of them -- as `<temp>` so that two runs read the same.
 */
function told(all: Iterable<Canary>): string {
  const events: string[] = [];
  for (const canary of all) {
    for (const event of canary.events) {
      const at = event.indexOf(':');
      events.push(canary.written.has(event.slice(at + 1)) ? `${event.slice(0, at)}:<temp>` : event);
    }
  }
  return events.length > 0 ? events.join(', ') : 'nothing';
}

/**
 * The note for a wait that succeeded while the canaries were told things and none of them
 * was a temp file this test wrote, or `undefined` otherwise: when one was about the
 * write, when one names an earlier write's temp file, when the canary was told nothing at
 * all, when the test is not about events, or when there is no canary to ask.
 *
 * A canary on its **first** wait is not asked either: `changed()` arms it a few milliseconds
 * after the test wrote `config.json`, and a watcher armed that soon is told a stale
 * `rename:config.json` for that write -- an event, and not a temp file -- so a lost or late
 * temp event after it reads as a destination-only platform (reproduced once in 120 runs under
 * load). The waits after it, on a canary that has been through a mark, are what a
 * platform's naming shows in, and every job makes several.
 *
 * Told **nothing** is not blind: it is a canary that was cold or late, which a loaded
 * machine makes of one (measured: 6 of 42 runs under load, in the test that makes its
 * canary and writes microseconds later), and that is the platform's hour and not what the
 * platform names. What is blind is a canary that was told about `config.json` and never
 * about a temp file, which is a platform that names a rename-over by its destination.
 *
 * It is not a verdict and it is not a skip: the config watcher published, so the test
 * passes. See "The second watcher counts what it was asked about" in
 * `packages/sigil/src/config/AGENTS.md`.
 */
function blindness(what: string): string | undefined {
  const all = [...canaries.values()];
  // a temp file this test wrote, ever: `mark()` forgets an earlier write's name and its late
  // events still prove the platform names temp files. No other name counts as one -- see
  // "The second watcher counts what it was asked about" for what was measured without the
  // `.tmp` suffix rule that stood here
  const named = (canary: Canary): boolean =>
    canary.events.some((event) => canary.written.has(event.slice(event.indexOf(':') + 1)));
  if (
    !byEvents ||
    all.length === 0 ||
    !all.every((it) => it.marks > 1 && it.heard === 0 && it.events.length > 0 && !named(it))
  ) {
    return undefined;
  }
  return `${BLIND} (waiting for ${what}; it was told: ${told(all)})`;
}

/**
 * How long a blind verdict is held back before it is written, in milliseconds. The canary
 * is a second `fs.watch` and the config watcher is first in line, so a wait can succeed
 * a few milliseconds before the canary's own event lands; `ranOut()` gives the watcher
 * 250 ms in the other direction for the same reason.
 */
const GRACE = 250;

/** What this test says about itself, kept with its duration (`task.meta.notes`). */
let notes: string[] = [];

/** Writes down that a wait succeeded blind, once per wait, after the grace has not changed it. */
async function noteIfBlind(what: string, grace = GRACE): Promise<void> {
  if (blindness(what) === undefined) {
    return;
  }
  await new Promise((r) => setTimeout(r, grace));
  const note = blindness(what);
  if (note !== undefined && !notes.includes(note)) {
    notes.push(note);
  }
}

/** The canary on a directory, made on the first write that needs one. */
function canaryOn(dir: string): Canary {
  let canary = canaries.get(dir);
  if (!canary) {
    const made: Canary = {
      expected: new Set(),
      events: [],
      heard: 0,
      marks: 0,
      written: new Set(),
      watcher: watch(dir, { persistent: false }, (type, filename) => {
        made.events.push(`${type}:${filename ?? '(none)'}`);
        hear(made, filename);
      }),
    };
    canary = made;
    canaries.set(dir, made);
  }
  return canary;
}

/**
 * The platform delivered nothing, so a missing publish says nothing about us.
 *
 * Measured on the macOS runners, which are one self-hosted machine with several
 * jobs on it: a bare `fs.watch` beside the config watcher saw the same write
 * hundreds of milliseconds late, often seconds late, and about one write in ten
 * not at all for longer than any wait here -- with the config watcher publishing
 * about 50 ms (the debounce) after each event the platform did deliver, and
 * never without one. That is a fact about the event source rather than about
 * this module, and it is "A config watcher on a machine that is not delivering
 * events" in `packages/sigil/src/config/AGENTS.md`.
 *
 * So a wait that runs out is told apart by asking the second watcher: if it saw
 * an event **about the write** and the config watcher still published nothing, the
 * watcher is dead and the test fails; if it saw nothing about it either, the config
 * watcher almost certainly was not told, because it is the same `fs.watch` on the
 * same directory (SIG-1307 records what "about the write" costs), and the test is skipped for saying nothing, with a reason that holds the words
 * `scripts/platform-skips.mjs` counts it by. A skip is only ever the second
 * case, so a dead watcher on a healthy platform still fails -- which is the
 * claim these tests exist for.
 */
class Stalled extends Error {}

/**
 * Why a wait ran out, as an error of the right kind.
 *
 * Where the platform did report something, the watcher gets one more debounce
 * to publish it first: an event that lands in the last few milliseconds of a
 * wait has not had its 50 ms yet, and calling that a dead watcher would be the
 * one false failure this check has left.
 */
async function ranOut(what: string, ok: () => boolean): Promise<Error | undefined> {
  // the last sleep of a wait can run past its deadline with the publish landing
  // inside it, so the condition is asked once more before anything is reported
  if (ok()) {
    return undefined;
  }
  const all = [...canaries.values()];
  if (!byEvents || all.length === 0) {
    return new Error(`Timed out waiting for ${what}`);
  }
  if (all.every((it) => it.heard === 0)) {
    return new Stalled(
      `Nothing to publish: the platform delivered no event within ${WAIT} ms of the write (waiting for ${what})`
    );
  }
  await new Promise((r) => setTimeout(r, 250));
  return ok() ? undefined : new Error(`Timed out waiting for ${what}`);
}

/**
 * A test that is skipped, rather than failed, when the platform stalled.
 *
 * The timeout is longer than the default, which is 10 s: the test that waits
 * most makes a four-second `changed()`, then two more waits, so a stall waited
 * out each time is twelve seconds and would fail the test for the stall after
 * all.
 */
function scenario(name: string, body: () => Promise<void>, events = true): void {
  it(name, { timeout: 4 * WAIT + 5000 }, async (ctx) => {
    byEvents = events;
    notes = [];
    try {
      await body();
    } catch (e: unknown) {
      if (e instanceof Stalled) {
        ctx.skip(e.message);
      }
      throw e;
    } finally {
      // kept by the durations reporter, so that a job can say which waits its control
      // was blind for (`scripts/platform-skips.mjs`)
      if (notes.length > 0) {
        (ctx.task.meta as { notes?: string[] }).notes = notes;
      }
    }
  });
}

/**
 * Waits for something to become true, and gives up loudly.
 *
 * As short as the event takes rather than a fixed delay, which is what keeps
 * the margin wide: a real event arrives in tens of milliseconds and this allows
 * `WAIT`.
 */
async function until(what: string, ok: () => boolean): Promise<void> {
  // read from the clock: on a loaded machine a 10 ms tick runs long, so counting
  // ticks waits far past `WAIT` and a stall reaches the test timeout instead of
  // `ranOut()`
  const end = Date.now() + WAIT;
  while (Date.now() < end) {
    if (ok()) {
      await noteIfBlind(what);
      return;
    }
    await new Promise((r) => setTimeout(r, 10));
  }
  const failure = await ranOut(what, ok);
  if (failure) {
    throw failure;
  }
}

/**
 * Waits out the re-read every arming schedules, and nothing else.
 *
 * `fs.watch` sources ask for one read at `REARM_SETTLE` plus the debounce after
 * `watch()`, so a first write that lands inside it is published by that read
 * whether or not any event arrived -- and a test whose claim is that **events**
 * arrive would pass with a watcher that hears nothing (found by review: the
 * symlink test, whose whole claim is which directory is watched). The tests
 * that carry such a claim call this first, so that what they write reaches a
 * watcher that has had its re-read. A fixed wait, and the one this file is
 * otherwise written against, but it is waiting for something to be *over*
 * rather than for something to happen: a longer wait only makes it safer.
 */
async function warm(): Promise<void> {
  await new Promise((r) => setTimeout(r, REARM_SETTLE + 150));
}

/**
 * Replaces a file the way `writeAtomic()` does: a temp file and a rename.
 *
 * The temp name is written down on the canary before the write, which is what
 * makes an event for it unmistakably about this write.
 */
function atomically(path: string, text: string, fresh = true): void {
  const canary = canaryOn(dirname(path));
  if (fresh) {
    mark(canary);
  }
  const temp = `${path}.${Math.random().toString(36).slice(2)}.tmp`;
  canary.expected.add(basename(temp));
  canary.written.add(basename(temp));
  writeFileSync(temp, text);
  renameSync(temp, path);
}

/**
 * Makes a change and keeps making it until the watcher reports it.
 *
 * Which is not a sleep dressed up: a **cold** watcher -- one created and then
 * written near immediately -- loses its event about 3% of the time under heavy
 * parallel load, measured, where a warm one does not. Every test here writes
 * microseconds after `watch()`, so every one of them is in that window by
 * construction, and a fixed warm-up delay before the first write is exactly the
 * shape this file is written against.
 *
 * Re-applying is safe because the content is **identical** each time: the
 * content compare means at most one publish however many writes it took, so an
 * assertion on the exact change set stays exact. What it says about the platform
 * rather than about this code is written down under `fsSource()`'s own header.
 */
async function changed(path: string, text: string, ok: () => boolean): Promise<void> {
  // marked once, before the first write, so that an event for **any** of the
  // temp files counts: a mark that moved with each re-apply would say "nothing
  // about the last one", about the last 200 ms and not the four seconds the
  // message claims
  mark(canaryOn(dirname(path)));
  // one deadline for every re-apply, read from the clock for the reason `until()`
  // gives, with the change written again every 200 ms of it
  const end = Date.now() + WAIT;
  while (Date.now() < end) {
    atomically(path, text, false);
    const next = Math.min(end, Date.now() + 200);
    while (Date.now() < next) {
      if (ok()) {
        await noteIfBlind(`${text} to be applied to ${basename(path)}`);
        return;
      }
      await new Promise((r) => setTimeout(r, 10));
    }
  }
  const failure = await ranOut(`${text} to be applied to ${path}`, ok);
  if (failure) {
    throw failure;
  }
}

describe('a real watch over a real atomic write', () => {
  scenario('should watch the real file, not the directory the link sits in', async () => {
    // a symlinked config is what every dotfile manager makes of one, and
    // `writeAtomic()` resolves through the link on purpose -- so an editor
    // saving the real file replaces an entry in the **target's** directory and
    // the link's own directory sees nothing. Watching there is watching a
    // directory the writer never writes in.
    //
    // macOS answers this one anyway -- FSEvents is path-based and resolves the
    // link, measured 6/6 -- so what this pins is the resolution rather than the
    // platform: it fails wherever the watch is inode-based, which is Linux, and
    // it fails here too the moment the climb's fallback is what answers
    const dots = join(root, 'dotfiles');
    const conf = join(root, 'config');
    mkdirSync(dots);
    mkdirSync(conf);

    const real = join(dots, 'config.json');
    const link = join(conf, 'config.json');
    writeFileSync(real, '{"a":1}');
    symlinkSync(real, link);

    const config = await createConfig({ layers: [{ name: 'user', store: json(link) }] });
    const seen: ConfigChange[] = [];
    const stop = config.watch('a', (change) => seen.push(change));
    await warm();

    try {
      // written to the **real** path, atomically, which is what an editor does
      await changed(real, '{"a":2}', () => seen.length === 1);
      expect(config.get('a')).toBe(2);
    } finally {
      stop();
    }
  });

  scenario('should still be alive after a second atomic replace', async () => {
    // **the headline.** A rename swaps the inode, so a watch registered on the
    // path is watching a file nothing will ever write to again -- which is why
    // an editor that saves atomically is the known case that breaks `fs.watch`,
    // and ours is one. The *second* replace is what says the watch survived the
    // first: see the platform measurement below for what a file watch does here
    const path = join(root, 'config.json');
    writeFileSync(path, '{"a":1}');
    const config = await createConfig({ layers: [{ name: 'user', store: json(path) }] });

    const seen: ConfigChange[] = [];
    const stop = config.watch('a', (change) => seen.push(change));
    await warm();

    try {
      // the first change is the cold one; the two after it are the claim, and
      // a warm watcher does not lose an event
      await changed(path, '{"a":2}', () => seen.length === 1);

      atomically(path, '{"a":3}');
      await until('the second replace', () => seen.length === 2);
      // what the platform called this one replace, for the record a CI run keeps: the
      // rename's second half can land a moment after the publish, so it is read after a
      // short wait. A measurement and not an assertion, so nothing here can fail
      await new Promise((r) => setTimeout(r, 300));
      notes.push(`${REPLACE_EVENTS}: ${told(canaries.values())}`);

      atomically(path, '{"a":4}');
      await until('the third replace', () => seen.length === 3);

      expect(seen.map((it) => it.value)).to.deep.equal([2, 3, 4]);
      expect(config.get('a')).toBe(4);
    } finally {
      stop();
    }
  });

  scenario('should publish nothing for our own save, and keep watching after it', async () => {
    // point 6, over the real write path: the value a reload reads back is the
    // one `save()` just wrote, so the diff is empty. The negative is **sequenced
    // rather than slept** -- the external write below happens after the save, so
    // by the time its own publish arrives the save's event has certainly been
    // handled, and the count is what says the save published nothing
    const path = join(root, 'config.json');
    writeFileSync(path, '{"a":1}');
    const config = await createConfig({ layers: [{ name: 'user', store: json(path) }] });

    const seen: ConfigChange[] = [];
    const stop = config.watch((changes) => seen.push(...changes));
    await warm();

    try {
      config.set('a', 2);
      await config.save();
      // the layer already holds what the file now says, so there is nothing
      // for a reload to publish
      expect(config.layers[0]?.dirty).toBe(false);

      await changed(path, '{"a":3}', () => seen.length > 0);

      expect(seen).to.deep.equal([{ path: 'a', previous: 2, value: 3 }]);
    } finally {
      stop();
    }
  });

  scenario('should see a file that did not exist when the watch started', async () => {
    // the climb and the re-target, over a real tree: neither the file nor its
    // directory is there, which is the ordinary case on a fresh install
    const dir = join(root, 'a', 'b');
    const path = join(dir, 'config.json');
    const config = await createConfig({
      layers: [{ name: 'user', store: json(path) }],
      // a short climb probe, because this is the one test that depends on it:
      // the event that creates `a/b` is the only one that would ever move the
      // watch down, and a watcher created microseconds earlier is exactly the
      // cold one that can lose it -- measured at ~3% under parallel load, where
      // losing it strands the watch for the life of the process
      watch: { interval: 40 },
    });

    const seen: ConfigChange[] = [];
    const stop = config.watch('a', (change) => seen.push(change));

    try {
      expect(config.get('a')).toBeUndefined();
      mkdirSync(dir, { recursive: true });
      writeFileSync(path, '{"a":7}');
      await until('the file to appear', () => seen.length === 1);
      expect(seen).to.deep.equal([{ path: 'a', previous: undefined, value: 7 }]);
    } finally {
      stop();
    }
  });

  scenario(
    'should see a change under poll, where no event arrives at all',
    async () => {
      // the answer for a network filesystem or a container bind mount, where
      // inotify does not propagate and `fs.watch` silently never fires. Nothing
      // here can stage such a filesystem, so what this proves is that the poll
      // path works at all -- which is the half that would otherwise ship untried
      const path = join(root, 'config.json');
      writeFileSync(path, '{"a":1}');
      const config = await createConfig({
        layers: [{ name: 'user', store: json(path) }],
        watch: { interval: 20, poll: true },
      });

      const seen: ConfigChange[] = [];
      const stop = config.watch('a', (change) => seen.push(change));

      try {
        await changed(path, '{"a":2}', () => seen.length === 1);
        // and again, because polling is immune to the inode problem for a
        // different reason: each poll is a fresh stat of the path
        atomically(path, '{"a":3}');
        await until('the second replace', () => seen.length === 2);
        expect(seen.map((it) => it.value)).to.deep.equal([2, 3]);
      } finally {
        stop();
      }
    },
    false
  );

  scenario('should publish nothing for a real change a higher layer shadows', async () => {
    // the one thing a per-file watcher can never tell you, over a real file
    const path = join(root, 'config.json');
    writeFileSync(path, '{"a":1,"b":1}');
    const config = await createConfig({
      layers: [
        { name: 'system', store: json(path) },
        { name: 'user', store: object({ a: 99 }) },
      ],
    });

    const seen: ConfigChange[] = [];
    const stop = config.watch((changes) => seen.push(...changes));
    await warm();

    try {
      // `a` is shadowed and `b` is not, so only `b` is published -- and writing
      // both at once is what makes the negative sequenced rather than slept
      await changed(path, '{"a":2,"b":2}', () => seen.length > 0);
      expect(seen).to.deep.equal([{ path: 'b', previous: 1, value: 2 }]);
      expect(config.get('a')).toBe(99);
    } finally {
      stop();
    }
  });

  scenario('should stop seeing anything once the last handler goes', async () => {
    const path = join(root, 'config.json');
    writeFileSync(path, '{"a":1}');
    const config = await createConfig({ layers: [{ name: 'user', store: json(path) }] });

    const seen: ConfigChange[] = [];
    const stop = config.watch((changes) => seen.push(...changes));
    await warm();
    try {
      await changed(path, '{"a":2}', () => seen.length === 1);
    } finally {
      stop();
    }

    atomically(path, '{"a":3}');
    // sequenced: a fresh watch sees the *next* write, so by the time that
    // arrives the stopped one has certainly had its chance at this one
    const after: ConfigChange[] = [];
    const again = config.watch((changes) => after.push(...changes));
    await warm();
    try {
      await changed(path, '{"a":4}', () => after.length > 0);
      expect(seen).toHaveLength(1);
    } finally {
      again();
    }
  });
});

/** A canary that holds no real watcher, so that nothing arrives but what a test hands it. */
function silent(): Canary {
  const canary: Canary = {
    expected: new Set(),
    events: [],
    heard: 0,
    marks: 2,
    written: new Set(),
    watcher: { close() {} } as unknown as FSWatcher,
  };
  canaries.set(join(root, 'silent'), canary);
  return canary;
}

describe('what the second watcher counts as the platform having delivered', () => {
  beforeEach(() => {
    byEvents = true;
    notes = [];
  });

  it('should not count the directory the write is in, a file written before it, or a stranger', () => {
    // what a bare `fs.watch` was measured to be told, late and unasked, about a
    // directory it was armed on: its own name as a `change`, and the config file
    // as a `rename` for the `writeFileSync()` that made it
    const expected = new Set(['config.json.abc.tmp']);
    expect(isAboutTheWrite(expected, basename(root))).toBe(false);
    expect(isAboutTheWrite(expected, 'config.json')).toBe(false);
    expect(isAboutTheWrite(expected, 'config.json.zzz.tmp')).toBe(false);
    expect(isAboutTheWrite(expected, 'unrelated.txt')).toBe(false);
  });

  it('should write down the temp name of every write, and forget them at the next mark', () => {
    // the wiring that makes a dead watcher fail: a canary that is never told which
    // temp file to expect hears nothing, and every wait that runs out would skip
    const path = join(root, 'config.json');
    atomically(path, '{}');
    const canary = canaries.get(root);
    expect(canary?.expected.size).toBe(1);
    const [name] = [...(canary?.expected ?? [])];
    expect(name?.startsWith(`${basename(path)}.`)).toBe(true);
    expect(name?.endsWith('.tmp')).toBe(true);

    // a re-apply adds a name and keeps the one before it, since an event for any of
    // them is about the write the re-applying helper is waiting on
    atomically(path, '{}', false);
    expect(canary?.expected.size).toBe(2);
    atomically(path, '{}');
    expect(canary?.expected.size).toBe(1);
  });

  it('should count the temp file the write made, and an event that names nothing', () => {
    const expected = new Set(['config.json.abc.tmp']);
    expect(isAboutTheWrite(expected, 'config.json.abc.tmp')).toBe(true);
    expect(isAboutTheWrite(expected, Buffer.from('config.json.abc.tmp'))).toBe(true);
    expect(isAboutTheWrite(expected, null)).toBe(true);
    expect(isAboutTheWrite(expected, undefined)).toBe(true);
    expect(isAboutTheWrite(expected, '')).toBe(true);
  });

  it('should call a wait that only heard about other things a stall, which skips', async () => {
    const canary = silent();
    canary.expected.add('config.json.abc.tmp');
    hear(canary, basename(root));
    hear(canary, 'config.json');
    hear(canary, 'unrelated.txt');

    const verdict = await ranOut('a replace', () => false);
    expect(verdict).toBeInstanceOf(Stalled);
  });

  it('should call a wait that heard about the write and published nothing a dead watcher, which fails', async () => {
    const canary = silent();
    canary.expected.add('config.json.abc.tmp');
    hear(canary, 'config.json.abc.tmp');

    const verdict = await ranOut('a replace', () => false);
    expect(verdict).toBeInstanceOf(Error);
    expect(verdict).not.toBeInstanceOf(Stalled);
  });

  it('should forget an earlier write when the next one starts', async () => {
    const canary = silent();
    canary.expected.add('config.json.first.tmp');
    hear(canary, 'config.json.first.tmp');
    mark(canary);
    canary.expected.add('config.json.second.tmp');
    // a late event for the first write is now an event about a stranger
    hear(canary, 'config.json.first.tmp');

    expect(await ranOut('a replace', () => false)).toBeInstanceOf(Stalled);
  });
});

describe('a wait that succeeded while the second watcher heard nothing', () => {
  /** What the listener of a real canary does with one event, without a platform. */
  function tell(canary: Canary, type: string, filename: string): void {
    canary.events.push(`${type}:${filename}`);
    hear(canary, filename);
  }

  /** A canary that was told to expect a temp file, as `atomically()` does. */
  function writing(name = 'config.json.abc.tmp'): Canary {
    const canary = silent();
    canary.expected.add(name);
    canary.written.add(name);
    return canary;
  }

  beforeEach(() => {
    byEvents = true;
    notes = [];
  });

  it('should say so, with what the platform did report, when only the destination was named', async () => {
    // what a platform that names a rename-over by its destination alone would tell it
    tell(writing(), 'rename', 'config.json');

    await noteIfBlind('the second replace', 0);

    expect(notes).toEqual([
      `${BLIND} (waiting for the second replace; it was told: rename:config.json)`,
    ]);
  });

  it('should say nothing when the second watcher heard about the write', async () => {
    const canary = writing();
    tell(canary, 'rename', 'config.json.abc.tmp');
    tell(canary, 'rename', 'config.json');

    await noteIfBlind('the second replace', 0);

    expect(notes).toEqual([]);
    // and a temp name reads the same on every run, whatever it was
    expect(told([canary])).toBe('rename:<temp>, rename:config.json');
  });

  it('should say nothing when it was told nothing, which is a late or cold canary', async () => {
    // measured under load: 6 of 42 runs of this file, a canary made microseconds before the
    // write, and the config watcher published first. That is the platform's hour
    writing();
    await noteIfBlind('a replace', 0);
    expect(notes).toEqual([]);
  });

  it("should say nothing when it was told an earlier write's temp name, which the platform does name", async () => {
    // measured: `mark()` forgot the previous write's name, whose late events then looked like
    // strangers beside `config.json`; the platform had named a temp file all the same
    const canary = writing('config.json.second.tmp');
    canary.written.add('config.json.first.tmp');
    tell(canary, 'rename', 'config.json.first.tmp');
    tell(canary, 'rename', 'config.json');

    await noteIfBlind('a replace', 0);

    expect(notes).toEqual([]);
    expect(told([canary])).toBe('rename:<temp>, rename:config.json');
  });

  it('should not take a name ending .tmp for a temp file this test wrote', async () => {
    // `config.save()` writes a temp file of its own, which a canary hears late, and a suffix
    // rule once counted it (SIG-1311). The first-wait rule below covers where it was heard --
    // 20 of 72 loaded runs heard one, every one on a canary's first wait -- so a name this test
    // did not write is a stranger on a later wait, and the suffix is a guess nothing needs
    const canary = writing();
    tell(canary, 'rename', 'config.json.ea7700d13e9a7bc3.tmp');
    tell(canary, 'rename', 'config.json');

    await noteIfBlind('a replace', 0);

    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('rename:config.json.ea7700d13e9a7bc3.tmp, rename:config.json');
  });

  it('should say nothing on the first wait of a canary, whose only event may be a stale one', async () => {
    // reproduced once in 120 runs under load: armed a few ms after config.json was written,
    // told that write late, and then not told the temp file within the grace
    const canary = writing();
    canary.marks = 1;
    // and the temp file a `config.save()` wrote, which is the other thing a first wait hears
    tell(canary, 'rename', 'config.json.ea7700d13e9a7bc3.tmp');
    tell(canary, 'rename', 'config.json');

    await noteIfBlind('a replace', 0);
    expect(notes).toEqual([]);

    mark(canary);
    tell(canary, 'rename', 'config.json');
    await noteIfBlind('a replace', 0);
    expect(notes).toHaveLength(1);
  });

  it('should say nothing when there is no second watcher, or the test does not wait on events', async () => {
    await noteIfBlind('a replace', 0);
    expect(notes).toEqual([]);

    tell(writing(), 'rename', 'config.json');
    byEvents = false;
    await noteIfBlind('a replace', 0);
    expect(notes).toEqual([]);
  });

  it('should say it once for a wait however many times it asks', async () => {
    tell(writing(), 'rename', 'config.json');
    await noteIfBlind('a replace', 0);
    await noteIfBlind('a replace', 0);
    expect(notes).toHaveLength(1);
  });

  it('should hold a verdict back for the canary, and drop it if the canary then hears', async () => {
    // the config watcher is first in line, so a wait can succeed a few milliseconds before
    // the canary's own event lands
    const canary = writing();
    tell(canary, 'rename', 'config.json');
    const asking = noteIfBlind('a replace', 20);
    tell(canary, 'rename', 'config.json.abc.tmp');
    await asking;
    expect(notes).toEqual([]);
  });

  it('should write the note from a change that was re-applied until it showed', async () => {
    // `changed()` is the other wait, and the one most tests use. A canary already on the
    // directory is the one it finds, so it is told only the destination once the write is made
    const canary = silent();
    canaries.set(root, canary);
    canaries.delete(join(root, 'silent'));
    const path = join(root, 'config.json');
    await changed(path, '{}', () => {
      tell(canary, 'rename', 'config.json');
      return true;
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('waiting for {} to be applied to config.json');
  });

  it('should write the note from the wait itself, and not only when asked directly', async () => {
    // the wiring: `until()` is what a test calls, and it must leave the note on a blind wait
    tell(writing(), 'rename', 'config.json');
    await until('a replace', () => true);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain(BLIND);
  });
});
