/**
 * A value that loads: a key, a load that runs from it, and the last answer held.
 *
 *   node demos/signals/01-resource.js
 *
 * No terminal needed. A search box types `a`, `ab`, `abc` faster than the search
 * answers, and the one for `a` is the slowest -- so by hand this is the race
 * every loader writes a counter for: the late answer for `a` arriving after the
 * answer for `abc` and putting the wrong results on screen.
 *
 * `resource()` does not have the race. Each new key aborts the load before it
 * (its `AbortSignal` fires, which is what makes this search stop its timer), an
 * answer from a load that was aborted is dropped even by a loader that ignores
 * the signal, and reads hold the last answer while the next one loads -- so a
 * results pane does not blank between two searches.
 */
import { effect, resource, State } from '@ttylabs/sigil/signals';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A search that takes longer the shorter the query is, and stops when told to. */
const search = (text, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => {
        finished = true;
        resolve([`${text}-1`, `${text}-2`]);
      },
      160 - text.length * 40
    );
    let finished = false;
    // the signal fires for a load that is superseded or disposed, finished or not
    signal.addEventListener('abort', () => {
      if (!finished) {
        clearTimeout(timer);
        console.log(`  search "${text}" aborted: nobody is waiting for it any more`);
        reject(signal.reason);
      }
    });
  });

console.log('typing a, ab, abc quickly:');
const query = new State('a');
const results = resource(() => query.get(), search, { initial: [] });
const stop = effect(() => {
  console.log(`  results: [${results.get().join(', ')}]${results.pending() ? ' (loading)' : ''}`);
});
for (const text of ['ab', 'abc']) {
  await sleep(10);
  query.set(text);
}
await sleep(250);
stop();
results.dispose();

console.log('\na search that fails says why, and the next one clears it:');
const word = new State('abc');
const failing = resource(
  () => word.get(),
  async (text) => {
    if (text === 'abcd') {
      throw new Error('the search service is down');
    }
    return text.toUpperCase();
  },
  { initial: '' }
);
await sleep(20);
console.log(`  "abc" answered ${JSON.stringify(failing.get())}`);
word.set('abcd');
await sleep(20);
console.log(`  "abcd" failed: ${failing.error().message}`);
try {
  failing.get();
} catch (err) {
  console.log(`  get() rethrows it: ${err.message}`);
}
console.log(
  `  latest() still holds ${JSON.stringify(failing.latest())}, for a view to show beside the error`
);
word.set('abcde');
await sleep(20);
console.log(`  "abcde" answered ${JSON.stringify(failing.get())}, error ${failing.error()}`);
failing.dispose();
