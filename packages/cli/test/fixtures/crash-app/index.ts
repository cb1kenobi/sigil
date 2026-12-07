// An app with one command that works, one that reports a failure on purpose, one
// that lets a system error escape and one that crashes, so that the kinds can be
// asked of a source run and of a build. `CRASHES` puts a `settings.crashes` on the
// schema, which is what beats both the build's default and `sigil.json`. `BAD_SETTINGS` makes `settings`
// something `main()` cannot merge, so that what a crash prints is asked of an app
// whose settings cannot be read at all.
import { spacedDecrypt } from './spaced-decrypt.js';
import type { Schema } from '@ttylabs/sigil';
import { EventEmitter } from 'node:events';

// `LISTENER` is for every command that reads `globalThis.crashAppEmitter` (the `effect-*` ones
// but `effect` and `effect-refuse`): an emitter, and the timer that emits on it, made
// here, before `main()` has opened its slot -- so that what the command's listener runs
// in is the timer's async context and not the call's (SIG-906). Timers and signal
// handles made inside the call keep its context, which is why the command cannot make
// this itself.
if (process.env.LISTENER) {
  const emitter = new EventEmitter();
  Object.assign(globalThis, { crashAppEmitter: emitter });
  // once the command has a listener, however long the app took to get that far -- and no
  // longer than that can be waited for (SIG-955). The poll holds the process open, so a command
  // that died before attaching one would otherwise leave it running until the spawn helper's 30 s
  // kill, and the test would fail on the timeout instead of on what the command said. `main()`
  // sets the exit code of a failure, and the deadline is for a command that returned without
  // one and without a listener: either way the poll stops and the process ends on its own.
  const deadline = Date.now() + (Number(process.env.LISTENER_WAIT) || 5000);
  const poll = setInterval(() => {
    if (emitter.listenerCount('data') > 0) {
      clearInterval(poll);
      emitter.emit('data');
    } else if (process.exitCode || Date.now() > deadline) {
      clearInterval(poll);
    }
  }, 20);
}

// `OUTSIDE_DECRYPT` is for `effect-decrypt-outside`: a decrypt made here, before `main()` has
// opened its slot, for the command to start inside the call (SIG-934). A command module is not
// somewhere to rely on being outside the call, so the command cannot make it.
if (process.env.OUTSIDE_DECRYPT) {
  Object.assign(globalThis, { crashAppDecrypt: spacedDecrypt() });
}

const schema: Schema = {
  name: 'crash-app',
  baseDir: import.meta.dirname,
  commands: './commands',
  ...(process.env.CRASHES && {
    settings: { crashes: process.env.CRASHES as 'message' | 'stack' },
  }),
  ...(process.env.BAD_SETTINGS && { settings: 'not an object' as unknown as Schema['settings'] }),
};

export default schema;
