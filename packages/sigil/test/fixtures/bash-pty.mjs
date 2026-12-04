/**
 * Types lines into an interactive bash on a pty, presses TAB and Enter after each,
 * and says what came of it, as JSON on stdout:
 *
 *   bun bash-pty.mjs BASH RCFILE CWD CASES_JSON  ->  ["ARGV text", null, "not run: ..."]
 *
 * For the `a candidate inserted by a real interactive bash` tests in
 * `completion.test.ts`. Run under Bun because Node has no pty: `Bun.spawn()` with
 * a `terminal` gives the child one, which is the whole of what this needs. POSIX
 * only, like Bun's pty.
 *
 * The rc file sets the prompts to `READY> ` and `CONT> ` and defines the program
 * as a function that prints `ARGV:` and then each argument in brackets and `:END`.
 * Each case is typed with its TAB and Enter in one write -- readline handles the
 * TAB completely before it reads the Enter behind it, so there is nothing to pace
 * -- and the only waiting is for output, under a deadline that fails rather than
 * one that paces. The result for a case is what the program printed between
 * `ARGV:` and `:END`, `null` where bash asked for more because a quote was left
 * open, or `not run: ` and what bash said where a prompt came back with no argv
 * before it, which is a line bash refused to run, such as a history expansion that
 * found no event.
 */

if (typeof Bun === 'undefined') {
  console.error('bash-pty needs a pty, which Node does not have: run it with bun');
  process.exit(1);
}

const [bash, rcfile, cwd, casesJson] = process.argv.slice(2);
if (casesJson === undefined) {
  console.error('usage: bun bash-pty.mjs BASH RCFILE CWD CASES_JSON');
  process.exit(2);
}
const cases = JSON.parse(casesJson);
const DEADLINE = 15_000;

let buf = Buffer.alloc(0);
let wake;
let exited = false;

const child = Bun.spawn([bash, '--noprofile', '--rcfile', rcfile, '-i'], {
  cwd,
  env: { HOME: cwd, INPUTRC: '/dev/null', PATH: '/usr/bin:/bin', TERM: 'dumb' },
  terminal: {
    cols: 80,
    rows: 24,
    data(_terminal, data) {
      buf = Buffer.concat([buf, data]);
      wake?.();
    },
  },
});
child.exited.then(() => {
  exited = true;
  wake?.();
});

/**
 * Reads until one of the marks has arrived, the earliest of them if several have.
 *
 * @returns {Promise<{ mark: string, out: Buffer }>} The mark, and what came before it.
 */
async function until(marks) {
  const deadline = Date.now() + DEADLINE;
  for (;;) {
    const hits = marks
      .map((mark) => ({ at: buf.indexOf(mark), mark }))
      .filter((hit) => hit.at >= 0)
      .sort((a, b) => a.at - b.at);
    if (hits.length > 0) {
      const { at, mark } = hits[0];
      const out = buf.subarray(0, at);
      buf = buf.subarray(at + mark.length);
      return { mark, out };
    }
    if (exited) {
      throw new Error(`bash exited: ${JSON.stringify(buf.toString())}`);
    }
    const left = deadline - Date.now();
    if (left <= 0) {
      throw new Error(
        `waited for ${JSON.stringify(marks)} and got ${JSON.stringify(buf.toString())}`
      );
    }
    await new Promise((settle) => {
      const timer = setTimeout(settle, left);
      wake = () => {
        clearTimeout(timer);
        settle();
      };
    });
    wake = undefined;
  }
}

try {
  await until(['READY> ']);
  const results = [];
  for (const typed of cases) {
    // TAB then Enter, as codes rather than escapes
    child.terminal.write(Buffer.concat([Buffer.from(typed), Buffer.from([9, 13])]));
    const { mark, out } = await until(['ARGV:', 'CONT> ', 'READY> ']);
    if (mark === 'READY> ') {
      results.push(`not run: ${out.toString().trim()}`);
      continue;
    }
    if (mark === 'CONT> ') {
      // a continuation prompt is an unterminated quote; Ctrl-C abandons the line
      child.terminal.write(Buffer.from([3]));
      results.push(null);
    } else {
      results.push((await until([':END'])).out.toString());
    }
    await until(['READY> ']);
  }
  child.terminal.write(Buffer.from('exit\r'));
  process.stdout.write(`${JSON.stringify(results)}\n`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  child.kill(9);
  await child.exited;
  child.terminal.close();
}
