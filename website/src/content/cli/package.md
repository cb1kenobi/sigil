`sigil package` turns your app into a single executable with Bun or Node.js inside, for people who have neither installed.

It builds the app first, then puts the binary in `release/`. You don't need the runtime installed yourself: if it is missing, sigil downloads it, checks it against its published digest, and keeps it for next time.

There is no default runtime. It asks at a terminal, and anywhere else you name one with `--runtime` or in [`sigil.json`](https://sigil.ttylabs.dev/docs/sigil-json). Pass `--target` more than once to build for several platforms from one machine.
