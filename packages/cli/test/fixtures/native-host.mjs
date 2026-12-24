/**
 * An app that mounts the binary running it, as the `native` command.
 *
 *   node native-host.mjs native -e 'console.log(1)'
 *
 * For `extensions.test.ts`. `process.execPath` is a real native executable on every
 * platform and `echo` is not one on Windows, which is why a test of "a native binary,
 * spawned" mounts this. It is the file, and not a command name: a bare word is never looked
 * up on `PATH`.
 *
 * Two switches, both off by default, are the tests of what a host does when the program it
 * mounted is ended by a signal (SIG-1010). They are one fixture rather than two because the
 * schema is the same one, and a second file repeating it is how two come to disagree.
 *
 * `SIGIL_TEST_SELF_SIGNAL` makes the host signal itself while the program runs. Nothing can
 * send the host a SIGTERM on Windows -- a signal sent to a process there is
 * `TerminateProcess()`, and the host would die without running a line -- so the host emits the
 * event itself, which is the one thing its own listener cannot tell from a real one. The
 * listener forwards it with `child.kill()`, which libuv records as a signal even on Windows,
 * and that is the only way a child comes to have ended by one there. The line after `main()`
 * is written only then, and is what a re-raise would have cost, since `process.kill()` on
 * Windows ends the process on the spot.
 *
 * `SIGIL_TEST_FORCE_WIN32` makes `process.platform` say `win32`, so a POSIX machine takes the
 * same branch. It is a stand-in for running this where Windows is, and which of the two ran
 * is not something the test needs: the answer is the same.
 */
import { main } from '@ttylabs/sigil';

const selfSignal = Boolean(process.env.SIGIL_TEST_SELF_SIGNAL);

if (process.env.SIGIL_TEST_FORCE_WIN32) {
  Object.defineProperty(process, 'platform', { value: 'win32' });
}

if (selfSignal) {
  // repeated, because the listeners are put on a moment after the program is started and an
  // event nobody listens to is dropped. Only until one is heard: a second that came as the
  // program ended would be a late signal, which ends the host (SIG-1449). Unreferenced, so it
  // never keeps the host alive
  const timer = setInterval(() => {
    if (process.emit('SIGTERM')) {
      clearInterval(timer);
    }
  }, 100);
  timer.unref();
}

await main({
  schema: {
    completion: false,
    extensions: { native: process.execPath },
    name: 'host',
    schema: false,
  },
});

if (selfSignal) {
  process.stdout.write('main finished\n');
}
