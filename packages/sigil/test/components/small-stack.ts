/**
 * A main thread with a small stack, for the tests that build a view as long as
 * somebody's data in a child process (SIG-773).
 *
 * A spread of a list into a call puts every entry on the call stack, and a main
 * thread's runs out at about 124,000 of them on node 24 (about 124,700 by
 * `--stack-size`'s default of 984 KB). A vitest worker's is four times that, so
 * the test has to be in a child to be on the stack an app has. At 200,000 values
 * that child built a couple of hundred thousand elements for each of the
 * twelve views of `box-children.test.ts` -- about 8.7 s of beforeAll on a laptop,
 * so about 140 s of a 120 s hook on a CI runner that is sixteen times slower --
 * when what it guards is a spread, which a smaller stack takes at a smaller
 * size.
 *
 * `--stack-size` is V8's own limit and is the same on every platform: it is only
 * ever a ceiling under the real stack when it is lowered, which is the one
 * direction that is safe. It is a limit on the main thread of a child, which
 * keeps the thing the test is named for. The size it is lowered to is twice the
 * least that node, the dynamic `import()` and the components still start under:
 * 100 KB overflows a bare spread at about 11,500 arguments and 50 KB does not
 * start, so 200 KB leaves a margin on a node and a platform this was not run on.
 * Measured on node 24.18 with a bare `[].push(...values)`, the smallest argument
 * count that overflows is about 24,000 at 200 KB (23,900 to 24,350 by how deep the
 * measuring call sits), about 49,500 at 400 KB and about 124,300 at the default,
 * which is about 110,000 on node 22, so it scales with the setting rather than
 * being a cap of its own.
 */

/** The child's stack, in KB, which is what `node --stack-size` takes. */
export const STACK_KB = 200;

/**
 * Values to build, about twice the 24,348 a bare spread overflows at in a stack
 * of {@link STACK_KB}, so that a spread of any of them throws.
 */
export const LONG = 50_000;

/** Arguments that put the child on that stack, ahead of the script it runs. */
export const CHILD_ARGS: string[] = [`--stack-size=${STACK_KB}`, '--input-type=module', '-e'];

/**
 * Source that opens every child: `overflows` is whether a bare spread of
 * {@link LONG} values threw `RangeError` there, so a node whose limit moved fails
 * on the premise and does not pass a test that no longer overflows anything.
 */
export const PREMISE: string = `
  const overflows = (() => {
    try {
      [].push(...new Array(${LONG}).fill(0));
      return false;
    } catch (error) {
      return error instanceof RangeError;
    }
  })();
`;
