/**
 * An app that mounts the binary running it, as the `native` command.
 *
 *   node native-host.mjs native -e 'console.log(1)'
 *
 * For `extensions.test.ts`. `process.execPath` is a real native executable on every
 * platform and `echo` is not one on Windows, which is why a test of "a native binary,
 * spawned" mounts this. It is the file, and not a command name: a bare word is never looked
 * up on `PATH`.
 */
import { main } from '@ttylabs/sigil';

await main({
  schema: {
    completion: false,
    extensions: { native: process.execPath },
    name: 'host',
    schema: false,
  },
});
