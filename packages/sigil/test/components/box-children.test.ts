import { CHILD_ARGS, LONG, PREMISE } from './small-stack.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';

const run = promisify(execFile);

/**
 * A view as long as somebody's data, built where an app builds it: on a main
 * thread (SIG-417).
 *
 * `box(props, ...children)` is `new Element('box', props).append(...children)`, so
 * a component that built a child per row of its data and spread them into it put
 * every row on the call stack as an argument, and past about 124,000 of them a main
 * thread threw `RangeError: Maximum call stack size exceeded`. Each of the sites
 * below appends one at a time now; `data-sized.test.ts` is the same defect for the
 * charts and the table (SIG-363), and "A largest or a smallest over data" in
 * `src/components/AGENTS.md` is the rule.
 *
 * In a child process rather than in this file, for the reason that file gives: a
 * vitest worker's stack is four times a main thread's and spreads 494,000 arguments
 * without complaint, so a test written here passes against the code that fails an
 * app. The child's stack is lowered instead of its list raised (SIG-773):
 * `small-stack.ts` says how, and why -- twelve views of 200,000 entries were seven
 * seconds of `beforeAll` on a laptop, against a hook of 120 s on a runner sixteen
 * times as slow. Each case is a process of its own and they run one after another,
 * since a machine running the rest of the suite has deadlines of its own. The
 * children import `dist/`, so they need a build first, which is what `pnpm test`
 * does.
 */

/** Each case answers with a few numbers rather than a tree, so that the output is small. */
const CASES: Record<string, { body: string; expected: Record<string, unknown> }> = {
  codeView: {
    body: `
      const { codeView } = await import(dist + 'components/code-view.mjs');
      const element = codeView(Array.from({ length: LONG }, () => 'x').join('\\n'), { width: 20 });
      return { rows: element.children.length };
    `,
    expected: { rows: LONG },
  },
  diff: {
    body: `
      const { diffView } = await import(dist + 'components/diff.mjs');
      const lines = Array.from({ length: LONG }, (_, i) => 'line ' + i).join('\\n');
      const tree = diffView({ new: lines, old: '' }, { layout: 'unified', width: 40 });
      return { rows: tree.element.children.length };
    `,
    // the hunk's header, then a row for each line
    expected: { rows: LONG + 1 },
  },
  logView: {
    body: `
      const { logView } = await import(dist + 'components/log.mjs');
      const element = logView(Array.from({ length: LONG }, () => 'x').join('\\n'), '*');
      const body = element.children.at(-1);
      return { lines: body.children.length };
    `,
    expected: { lines: LONG },
  },
  markdownBlocks: {
    body: `
      const { markdownView } = await import(dist + 'components/markdown.mjs');
      const { element } = markdownView(Array.from({ length: LONG }, () => 'a').join('\\n\\n'), { width: 20 });
      return { blocks: element.children.length };
    `,
    expected: { blocks: LONG },
  },
  markdownList: {
    body: `
      const { markdownView } = await import(dist + 'components/markdown.mjs');
      const { element } = markdownView(Array.from({ length: LONG }, () => '- a').join('\\n'), { width: 20 });
      return { items: element.children[0].children.length };
    `,
    expected: { items: LONG },
  },
  markdownTable: {
    body: `
      const { markdownView } = await import(dist + 'components/markdown.mjs');
      const source = '| a |\\n| - |\\n' + Array.from({ length: LONG }, () => '| b |').join('\\n');
      const { element } = markdownView(source, { width: 20 });
      return { rows: element.children[0].children.length };
    `,
    expected: { rows: LONG + 2 },
  },
  markdownWords: {
    body: `
      const { markdownView } = await import(dist + 'components/markdown.mjs');
      const { element } = markdownView(Array.from({ length: LONG }, () => 'w').join(' '), { width: 20 });
      let row = element;
      while (row.children.length === 1) row = row.children[0];
      return { words: row.children.length };
    `,
    expected: { words: LONG },
  },
  markdownFootnotes: {
    body: `
      const { markdownView } = await import(dist + 'components/markdown.mjs');
      const refs = Array.from({ length: LONG }, (_, i) => '[^' + i + ']').join(' ');
      const notes = Array.from({ length: LONG }, (_, i) => '[^' + i + ']: n').join('\\n');
      const { element } = markdownView(refs + '\\n\\n' + notes, { width: 20 });
      const footnotes = element.children.at(-1);
      return { notes: footnotes.children[1].children.length };
    `,
    expected: { notes: LONG },
  },
  tableColumns: {
    body: `
      const { tableView } = await import(dist + 'components/table.mjs');
      const { element } = tableView([Array.from({ length: LONG }, () => 'c')]);
      return { cells: element.children[0].children.length };
    `,
    expected: { cells: LONG },
  },
  outlineView: {
    body: `
      const { outlineView } = await import(dist + 'components/outline.mjs');
      const { element } = outlineView(Array.from({ length: LONG }, () => 'a'), { width: 20 });
      return { rows: element.children[0].children.length };
    `,
    expected: { rows: LONG },
  },
  paragraph: {
    body: `
      const { paragraph } = await import(dist + 'element.mjs');
      const words = Array.from({ length: LONG }, () => 'w').join(' ');
      const lines = Array.from({ length: LONG }, () => 'w').join('\\n');
      return {
        lines: paragraph([lines]).children.length,
        words: paragraph([words]).children.length,
      };
    `,
    expected: { lines: LONG, words: LONG },
  },
  treeView: {
    body: `
      const { treeView } = await import(dist + 'components/tree.mjs');
      const { element } = treeView(Array.from({ length: LONG }, () => 'a'), { width: 20 });
      return { rows: element.children.length };
    `,
    expected: { rows: LONG },
  },
};

type Outcome = { error: string } | { overflows: boolean; value: Record<string, unknown> };

describe("a view as long as somebody's data, on a main thread", () => {
  const outcomes: Record<string, Outcome> = {};

  beforeAll(async () => {
    const dist = new URL('../../dist/', import.meta.url).href;
    // one child at a time: twelve at once were twelve processes holding a couple of
    // hundred thousand elements each on a runner with a few cores, and
    // `layout-stress.test.ts` seed 1 ran past its deadline beside them on CI
    for (const [name, { body }] of Object.entries(CASES)) {
      const source = `
          ${PREMISE}
          const dist = ${JSON.stringify(dist)};
          const LONG = ${LONG};
          try {
            const value = await (async () => {${body}})();
            process.stdout.write(JSON.stringify({ overflows, value }));
          } catch (err) {
            process.stdout.write(JSON.stringify({ error: String(err) }));
          }
        `;
      // a child that dies (out of heap, say) is that case's failure and not every case's
      try {
        const { stdout } = await run(process.execPath, [...CHILD_ARGS, source], {
          maxBuffer: 1 << 20,
        });
        outcomes[name] = JSON.parse(stdout) as Outcome;
      } catch (err) {
        outcomes[name] = { error: String(err).slice(0, 300) };
      }
    }
  }, 120_000);

  it.each(Object.keys(CASES))('should build %s of 50,000 entries on a small stack', (name) => {
    expect(outcomes[name]).toEqual({ overflows: true, value: CASES[name].expected });
  });
});
