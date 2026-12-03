/**
 * The entry: `node src/index.ts`. A REPL is inline, so there is no `runApp()` here and no
 * alternate screen -- `repl()` draws a line, a popup and a footer at the bottom of the
 * scrollback, and what a line prints goes above them and stays.
 *
 * Without a terminal it reads lines from stdin instead and runs them, so
 * `echo 'const x: number = 41; x + 1' | node src/index.ts` prints `42`.
 */

import { startRepl } from './repl.ts';
import { main } from '@ttylabs/sigil';
import { readFileSync } from 'node:fs';

await main({
  schema: {
    name: 'ts-repl',
    desc: 'The Node REPL, but TypeScript: highlighted as typed, with completion and the value under the caret',
    version: (): string =>
      JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')).version,

    async run(): Promise<void> {
      await startRepl();
    },
  },
});
