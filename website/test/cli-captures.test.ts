import { inParallel } from '../scripts/lib/capture.ts';
import { CLI_EXAMPLES, captureExample } from '../scripts/lib/cli-capture.ts';
import { cliOverview, cliRuns } from '../src/lib/cli-captures.ts';
import { referenceDoc, referenceDocs } from '../src/lib/reference.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

/**
 * The command pages' examples against the commands that declare them and the toolchain that runs
 * them. It needs `@ttylabs/sigil` and `@ttylabs/cli` built.
 */

const RECAPTURE = 'run `node scripts/capture-transcripts.ts cli`';

const commands = referenceDocs().filter((doc) => doc.slug !== 'index');

describe('the command pages', () => {
  it('should each say what the command is for, and show examples before the tables', () => {
    assert.ok(commands.length > 0);
    for (const { body, slug } of commands) {
      const overview = cliOverview(slug);
      assert.ok(overview, `src/content/cli/${slug}.md is missing`);

      const order = [overview, '\n## Examples\n', '\n## Usage\n'].map((part) => body.indexOf(part));
      assert.ok(!order.includes(-1), slug);
      assert.deepEqual(
        order,
        order.toSorted((a, b) => a - b),
        slug
      );
      // moved, and not copied
      assert.equal(body.split('\n## Usage\n\n```\nsigil').length, 2, slug);
    }
  });

  it('should run only examples the commands declare', () => {
    for (const [slug, examples] of Object.entries(CLI_EXAMPLES)) {
      const body = referenceDoc(slug)?.body ?? '';
      for (const { command } of examples) {
        assert.ok(body.includes(`\n$ ${command}\n`), `${slug}: ${command}`);
      }
    }
  });

  it(`should have a capture of every example that is run; if not, ${RECAPTURE}`, () => {
    for (const [slug, examples] of Object.entries(CLI_EXAMPLES)) {
      assert.deepEqual(
        cliRuns(slug).map((run) => run.command),
        examples.map((example) => example.command),
        slug
      );
    }
  });

  // the package manager the examples run is a shell script, which Windows cannot start
  it(
    `should print what the toolchain prints now; if not, ${RECAPTURE}`,
    { skip: process.platform === 'win32' },
    async () => {
      const all = Object.entries(CLI_EXAMPLES)
        .flatMap(([slug, examples]) => examples.map((example) => ({ example, slug })))
        .filter(({ example }) => example.varies !== 'machine');

      await inParallel(all, async ({ example, slug }) => {
        const was = cliRuns(slug).find((run) => run.command === example.command);
        const now = await captureExample(example);
        // a file's size, its hashed name and how many there are move with every change to the runtime
        const steady = (output = ''): string =>
          example.varies === 'sizes' ? (output.split('\n').at(-1) ?? '') : output;

        assert.equal(steady(now.output), steady(was?.output), `${slug}: ${example.command}`);
      });
    }
  );
});
