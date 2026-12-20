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
import { dirname, join } from 'node:path';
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
 * A second `fs.watch` on a directory that counts what the platform delivered.
 *
 * `events` is the whole count and `mark` is the count when the last write to a
 * file in that directory began, so `events > mark` is "the platform said
 * something since". It is the control for the one question a missing publish
 * cannot answer alone -- see `Stalled`.
 */
interface Canary {
  events: number;
  mark: number;
  watcher: FSWatcher;
}

const canaries = new Map<string, Canary>();

/** Whether the test in hand is waiting on events, which `poll` is not. */
let byEvents = true;

/** The canary on a directory, made on the first write that needs one. */
function canaryOn(dir: string): Canary {
  let canary = canaries.get(dir);
  if (!canary) {
    const made: Canary = {
      events: 0,
      mark: 0,
      watcher: watch(dir, { persistent: false }, () => {
        made.events++;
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
 * an event after the write and the config watcher still published nothing, the
 * watcher is dead and the test fails; if it saw nothing either, the config
 * watcher cannot have, because it is the same `fs.watch` on the same directory,
 * and the test is skipped for saying nothing. A skip is only ever the second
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
  if (all.every((it) => it.events === it.mark)) {
    return new Stalled(
      `The platform delivered no event within ${WAIT} ms of the write, so there was nothing for the watcher to publish (waiting for ${what})`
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
    try {
      await body();
    } catch (e: unknown) {
      if (e instanceof Stalled) {
        ctx.skip(e.message);
      }
      throw e;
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

/** Replaces a file the way `writeAtomic()` does: a temp file and a rename. */
function atomically(path: string, text: string, mark = true): void {
  const canary = canaryOn(dirname(path));
  if (mark) {
    canary.mark = canary.events;
  }
  const temp = `${path}.${Math.random().toString(36).slice(2)}.tmp`;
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
  // marked once, before the first write, so that an event from **any** of the
  // writes counts: a mark that moved with each re-apply would say "nothing since
  // the last one", about the last 200 ms and not the four seconds the message
  // claims
  const canary = canaryOn(dirname(path));
  canary.mark = canary.events;
  // one deadline for every re-apply, read from the clock for the reason `until()`
  // gives, with the change written again every 200 ms of it
  const end = Date.now() + WAIT;
  while (Date.now() < end) {
    atomically(path, text, false);
    const next = Math.min(end, Date.now() + 200);
    while (Date.now() < next) {
      if (ok()) {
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
