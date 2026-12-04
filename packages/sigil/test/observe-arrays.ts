/**
 * Counting what a spread would have cost, in place of overflowing a stack for it
 * (SIG-769, SIG-773). One definition: `parser/regressions.test.ts` counts the
 * parser's argv with it and `components/text-area.test.ts` a paste, and a second
 * spelling is how two tests come to count different things. See "No spread as
 * long as argv" in `src/parser/AGENTS.md`.
 */

// an index argument as the array methods read it: truncated, counted from
// the end when negative, and clamped to the array
const at = (value: unknown, fallback: number, length: number): number => {
  const index = value === undefined ? fallback : Math.trunc(Number(value) || 0);
  return index < 0 ? Math.max(0, length + index) : Math.min(index, length);
};

/**
 * Runs `run` with the array methods a spread feeds, and the ones that carry
 * the entries behind them, wrapped, and says what they saw. `widest` is the
 * longest argument list `push`, `unshift`, `splice`, `concat` or `Array.of`
 * was called with. `moved` is the entries `shift`, `unshift`, `splice`,
 * `slice` and `concat` carried from one place to another, which is what a
 * queue read from its front costs and which no machine decides either. A
 * spread into any other callee, and a quadratic walk through any other
 * operation, is not seen. `Array.prototype` is put back whatever happens.
 */
export async function observeArrays<T>(
  run: () => Promise<T>
): Promise<{ moved: number; result: T; widest: number }> {
  const seen = { moved: 0, widest: 0 };
  const holders = new Map<string, object>();
  const originals = new Map<string, (...args: unknown[]) => unknown>();
  for (const name of ['push', 'unshift', 'splice', 'concat', 'of', 'shift', 'slice'] as const) {
    const holder = (name === 'of' ? Array : Array.prototype) as unknown as Record<
      string,
      (...args: unknown[]) => unknown
    >;
    const original = holder[name];
    holders.set(name, holder);
    originals.set(name, original);
    Object.defineProperty(holder, name, {
      configurable: true,
      value: function (this: unknown[], ...args: unknown[]) {
        if (name === 'shift') {
          seen.moved += Math.max(0, this.length - 1);
        } else if (name === 'unshift' || name === 'concat') {
          seen.moved += this.length;
        } else if (name === 'splice') {
          // what sits behind the removed entries is what has to move
          const start = at(args[0], 0, this.length);
          const count = args.length < 2 ? this.length - start : Math.trunc(Number(args[1]) || 0);
          seen.moved += Math.max(0, this.length - start - Math.max(0, count));
        } else if (name === 'slice') {
          seen.moved += Math.max(
            0,
            at(args[1], this.length, this.length) - at(args[0], 0, this.length)
          );
        }
        if (name !== 'shift' && name !== 'slice') {
          // `splice` takes its entries after the first two
          seen.widest = Math.max(seen.widest, name === 'splice' ? args.length - 2 : args.length);
        }
        return original.apply(this, args);
      },
      writable: true,
    });
  }
  try {
    const result = await run();
    return { ...seen, result };
  } finally {
    for (const [name, original] of originals) {
      Object.defineProperty(holders.get(name)!, name, {
        configurable: true,
        value: original,
        writable: true,
      });
    }
  }
}
