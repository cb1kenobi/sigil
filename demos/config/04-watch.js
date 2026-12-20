import { errorMessage } from '@ttylabs/sigil';
import { createConfig, json, object } from '@ttylabs/sigil/config';
/**
 * Watching a config file: the diff rather than the fact of a change, what a
 * higher layer shadows, and surviving our own atomic write.
 *
 *   node demos/config/04-watch.js
 *
 * Needs no terminal: every line is `console.log`, so this is the same output
 * piped as it is on a screen. It writes its own files and awaits real events,
 * which is why it takes a few seconds rather than being instant.
 */
import { mkdtempSync, renameSync, rmSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'sigil-watch-demo-'));
const system = join(root, 'system.json');
const user = join(root, 'config.json');

writeFileSync(system, JSON.stringify({ editor: { theme: 'light' }, server: { port: 80 } }));
writeFileSync(
  user,
  `{
  // the user's own, which wins over the system file
  "editor": { "theme": "dark" },
}`
);

const config = await createConfig({
  layers: [
    { name: 'system', readOnly: true, store: json(system) },
    { name: 'user', store: json(user) },
    // no file behind it, so nothing watches it -- `apply()` is how an object
    // layer gets into the diff
    { name: 'runtime', store: object() },
  ],
  schema: {
    'editor.theme': { choices: ['dark', 'light'], default: 'light' },
    'server.port': { default: 8080, type: 'int' },
  },
  watch: {
    // an app that watches config should pass this: there is no default that can
    // be right, so the floor is a debug log nobody sees
    onError: (e) => console.log(`  ! ${errorMessage(e)}`),
  },
});

/**
 * The temp files this step has written, by name: what the second `fs.watch` below
 * counts an event for. Cleared when a step starts.
 */
const expected = new Set();

/**
 * Every temp file this demo has written, never cleared: an event for an earlier step's
 * file is not about the write in hand, but it does show that the platform names them.
 */
const written = new Set();

/**
 * How many events the second watcher was told since the step began, and whether one of
 * them named a temp file the demo wrote. A watcher told nothing is a cold or late one and
 * is not evidence about what the platform names.
 */
let told = 0;
let named = false;

/** How many temp files have been written, so that no two share a name. */
let writes = 0;

/**
 * Replaces a file the way an editor that saves atomically does.
 *
 * The temp name is new every time and is written down before the write: it is the
 * one name the platform cannot have reported before this write, which is what
 * makes an event for it unmistakably about it.
 */
function atomically(path, text) {
  const temp = `${path}.${++writes}.tmp`;
  expected.add(basename(temp));
  written.add(basename(temp));
  writeFileSync(temp, text);
  renameSync(temp, path);
}

/** What the whole-view handler last reported, so a step can say nothing moved. */
let changes = [];

// a second `fs.watch` on the same directory, counting what the platform delivered.
// It is the control for one question a missing publish cannot answer alone: on a
// machine that is not delivering events -- measured on a loaded macOS runner, where
// a bare `fs.watch` saw a write seconds late or not at all -- the config watcher
// publishes nothing because it was told nothing, which is no evidence about the
// watcher. See "A config watcher on a machine that is not delivering events" in
// packages/sigil/src/config/AGENTS.md
//
// It counts an event only if it is about the write in hand, which is a temp file the
// step wrote, or names nothing. The platform reports things late and unasked -- a
// watcher armed on a fresh directory is told the directory's own name, and one armed
// after a file was written is told that file's -- and counting those called a
// silent platform a live one. The same rule, and the measurement, as `isAboutTheWrite()`
// in watch-real.test.ts: see "The second watcher counts what it was asked about" in
// the same AGENTS.md
let delivered = 0;
const platform = watch(root, { persistent: false }, (_type, filename) => {
  told++;
  if (filename && (written.has(filename.toString()) || filename.toString().endsWith('.tmp'))) {
    named = true;
  }
  if (!filename || expected.has(filename.toString())) {
    delivered++;
  }
});

/**
 * How long a step that expects a change waits for the watcher, in milliseconds.
 * It is the figure `watch-real.test.ts` waits too (`WAIT` there): one number in two
 * places, since a demo cannot import from a package's `test/`.
 */
const WAIT = 4000;

/**
 * How long a step that expects silence waits. It is not the change figure: a wait
 * for what must **not** happen is a fixed one, and what gives it a meaning is the
 * next step's own change arriving. Kept short so that a run on a machine that
 * delivers nothing -- every change step waiting out `WAIT` -- stays under the
 * thirty seconds `demos.test.ts` allows a demo.
 */
const SETTLE = 2000;

// the path form, which is what "reload when config changes" almost always means
const stopPort = config.watch('server.port', ({ previous, value }) => {
  console.log(`  [server.port] ${previous} -> ${value}`);
});

// and the whole-view form, handed every path that moved. `get(path)` always
// agrees with `value`, so a handler can feed one straight back
const stopAll = config.watch((moved) => {
  changes = [...moved];
  for (const { path, previous, value } of moved) {
    console.log(`  [all] ${path}: ${JSON.stringify(previous)} -> ${JSON.stringify(value)}`);
  }
});

/**
 * Does something and waits for the watcher.
 *
 * A step that expects a change **awaits** it and throws if it never comes,
 * rather than sleeping and reporting "nothing was published": a demo that
 * passes with the watcher wholly dead is a demo that demonstrates nothing, and
 * `demos.test.ts` asks for exit 0 and no stack, so the throw is what makes a
 * dead watcher a failing check. Found by review.
 *
 * A step that expects **silence** can only wait, and what confirms the watcher
 * survived it is the next step's own change arriving -- which is the same
 * sequencing the tests use for a negative, since the steps run in order.
 *
 * What is thrown is a watcher that was **told** and said nothing. A step whose
 * write the platform never reported -- the second `fs.watch` above saw no event
 * about it within the wait -- is printed as such and carries on, since the config
 * watcher is the same `fs.watch` on the same directory and almost certainly was not
 * told either. With a live platform and a dead watcher the second one still sees the
 * event and the step still throws, which is the check this demo is.
 *
 * A step that **did** publish while the second `fs.watch` was told something and none of it
 * a temp file this demo wrote says that too, on a line of its own: the check could not
 * have told a dead watcher from a silent platform there, and it passed because the
 * watcher published. It is not the
 * line above and `scripts/platform-skips.mjs` counts it apart (`CANARY_BLIND`).
 *
 * A step with no file in it, `apply()` of a layer that has none, expects `'now'`:
 * it publishes synchronously and no platform is involved, so nothing excuses it
 * and it throws on the spot.
 *
 * @param {string} title - What the step is doing.
 * @param {() => unknown} change - The change to make.
 * @param {'change' | 'silence' | 'now'} expect - What should happen.
 */
async function step(title, change, expect) {
  console.log(`\n${title}`);
  changes = [];
  expected.clear();
  delivered = 0;
  told = 0;
  named = false;
  await change();

  // by the clock rather than by counting ticks, which run long on a busy machine
  const until = Date.now() + (expect === 'change' ? WAIT : expect === 'silence' ? SETTLE : 0);
  while (Date.now() < until && changes.length === 0) {
    await new Promise((r) => setTimeout(r, 10));
  }

  if (changes.length === 0 && delivered !== 0 && expect === 'change') {
    // the platform reported something at the very end of the wait, so the watcher
    // is owed its debounce before it is called dead
    await new Promise((r) => setTimeout(r, 250));
  }

  // told something and none of it a temp file the demo wrote: the platform names this
  // write by something else. Asked again after a moment, since the config watcher is
  // first in line and the second one's own event may be a few milliseconds behind it
  const blind = () => changes.length > 0 && delivered === 0 && told > 0 && !named;
  if (expect === 'change' && blind()) {
    await new Promise((r) => setTimeout(r, 250));
    if (blind()) {
      console.log('  (the second watcher heard nothing about a write that was published)');
    }
  }

  if (changes.length === 0) {
    if (expect === 'silence') {
      console.log('  (nothing was published)');
      return;
    }
    if (expect === 'change' && delivered === 0) {
      console.log('  (the platform delivered no event for this, so there was nothing to publish)');
      return;
    }
    throw new Error(`nothing was published for: ${title}`);
  }
}

console.log('watching, with:');
console.log(
  `  editor.theme = ${config.get('editor.theme')}  (the user file's, over the system one)`
);
console.log(
  `  server.port  = ${config.get('server.port')}  (the system file's, over the default 8080)`
);

// a watcher written to in the moment after it is created can lose its event --
// measured -- so the demo makes one throwaway change and waits for it rather
// than printing "nothing was published" about something that did happen
console.log('\nwarming the watcher...');
const warm = Date.now() + 4000;
while (Date.now() < warm && changes.length === 0) {
  atomically(system, JSON.stringify({ editor: { theme: 'light' }, server: { port: 81 } }));
  const next = Math.min(warm, Date.now() + 200);
  while (Date.now() < next && changes.length === 0) {
    await new Promise((r) => setTimeout(r, 10));
  }
}

await step(
  'the system file changes server.port, which nothing shadows:',
  () => atomically(system, JSON.stringify({ editor: { theme: 'light' }, server: { port: 3000 } })),
  'change'
);

await step(
  'the system file changes editor.theme, which the user file shadows:',
  () =>
    // the layer really does reload; the merged view does not move, so nothing is
    // published. Which is the one thing a per-file watcher can never tell you
    atomically(system, JSON.stringify({ editor: { theme: 'dark' }, server: { port: 3000 } })),
  'silence'
);

await step(
  'the user file is replaced atomically, the way an editor saves:',
  () =>
    atomically(
      user,
      `{
  // still here: a write edits spans rather than reprinting
  "editor": { "theme": "light" },
}`
    ),
  'change'
);

await step(
  'our own save() writes the user file:',
  async () => {
    // **named**, because `set()` with no layer picks the topmost writable one --
    // which here is `runtime`, an in-memory store. Unnamed, this wrote to memory,
    // the file on disk never moved, and the step printed "nothing was published"
    // for the wrong reason: not the compare, but nothing having been written.
    // Found by review, in the demo for exactly that rule
    config.set('editor.theme', 'dark', 'user');
    await config.save('user');
    // the value read back is the one we just wrote, so the diff is empty. Which
    // is better than suppressing events for a window after a write, because that
    // would also swallow somebody else's write in the same window
  },
  'silence'
);

await step(
  'and the watch is still alive after it, which is the whole point:',
  () => atomically(user, '{ "editor": { "theme": "dark" }, "server": { "port": 9999 } }'),
  'change'
);

await step(
  'the runtime layer is re-applied, which has no file at all:',
  () => config.apply('runtime', { server: { port: 1234 } }),
  'now'
);

stopPort();
stopAll();
platform.close();

console.log('\nstopped. The file can change now and nothing is told:');
atomically(user, '{ "editor": { "theme": "light" } }');
await new Promise((r) => setTimeout(r, 300));
console.log(`  editor.theme is still ${config.get('editor.theme')}`);

rmSync(root, { force: true, recursive: true });
