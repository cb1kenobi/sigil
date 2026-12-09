/**
 * An app that mounts the binary running it as the `native` command, and signals itself
 * while that command runs.
 *
 *   node signal-host.mjs native -e 'setTimeout(() => {}, 15000)'
 *
 * For `extensions.test.ts`, which asks what a host does when the program it mounted is
 * ended by a signal. Nothing can send the host a SIGTERM on Windows -- a signal sent to a
 * process there is `TerminateProcess()`, and the host would die without running a line --
 * so the host emits the event itself, which is the one thing its own listener cannot tell
 * from a real one. The listener forwards it with `child.kill()`, which libuv records as
 * a signal even on Windows, and that is the only way a child comes to have ended by one
 * there.
 *
 * `SIGIL_TEST_FORCE_WIN32` makes `process.platform` say `win32`, so a POSIX machine takes
 * the same branch. It is a stand-in for running this where Windows is, and which of the two
 * ran is not something the test needs: the answer is the same.
 *
 * The line after `main()` is what a re-raise would have cost, since `process.kill()` on
 * Windows ends the process on the spot.
 */
import { main } from '@ttylabs/sigil';

if (process.env.SIGIL_TEST_FORCE_WIN32) {
  Object.defineProperty(process, 'platform', { value: 'win32' });
}

// repeated, because the listeners are put on a moment after the program is started and an
// event nobody listens to is dropped. Unreferenced, so it never keeps the host alive
setInterval(() => process.emit('SIGTERM'), 100).unref();

await main({
  schema: {
    completion: false,
    extensions: { native: process.execPath },
    name: 'host',
    schema: false,
  },
});

process.stdout.write('main finished\n');
