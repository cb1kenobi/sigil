/**
 * Loaded with `--import` on a run that is not timed, to say which stand-in
 * modules the app read.
 *
 * A sync `load` hook sees the source of every module node loads, `import` and
 * `require` alike, and a stand-in carries `standin-NN` in a string literal that
 * survives a bundler. Counting those, rather than counting files, is what makes
 * an unbundled app and a `sigil build` output answer the same question: how many
 * of the sixty commands' code did this run read.
 *
 * It writes one id per line to the file named by `SIGIL_BENCH_TRACE_FILE`.
 */
import { appendFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const file = process.env.SIGIL_BENCH_TRACE_FILE;

if (file) {
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (result.source != null && !url.includes('/node_modules/')) {
        const source =
          typeof result.source === 'string'
            ? result.source
            : Buffer.from(result.source).toString('utf8');
        for (const match of source.matchAll(/standin-(\d\d)/g)) {
          appendFileSync(file, `${match[1]}\n`);
        }
      }
      return result;
    },
  });
}
