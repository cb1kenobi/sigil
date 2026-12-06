// An app with one command that works, one that reports a failure on purpose, one
// that lets a system error escape and one that crashes, so that the kinds can be
// asked of a source run and of a build. `CRASHES` puts a `settings.crashes` on the
// schema, which is what beats both the build's default and `sigil.json`. `BAD_SETTINGS` makes `settings`
// something `main()` cannot merge, so that what a crash prints is asked of an app
// whose settings cannot be read at all.
import type { Schema } from '@ttylabs/sigil';
import { EventEmitter } from 'node:events';

// `LISTENER` is for `effect-listener`: an emitter, and the timer that emits on it, made
// here, before `main()` has opened its slot -- so that what the command's listener runs
// in is the timer's async context and not the call's (SIG-906). Timers and signal
// handles made inside the call keep its context, which is why the command cannot make
// this itself.
if (process.env.LISTENER) {
  const emitter = new EventEmitter();
  Object.assign(globalThis, { crashAppEmitter: emitter });
  setTimeout(() => emitter.emit('data'), 200);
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
