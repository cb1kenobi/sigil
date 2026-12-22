/**
 * What the two JSX entries and the template entry do not export (SIG-1225).
 *
 * `build()` is how `jsx-runtime` and `jsx-dev-runtime` share one construction, and
 * it is not part of the automatic runtime's contract; `applyProps()` is the IR's own
 * loop over `applyProp()`, which is what `sigil build` writes.
 */

import * as dev from '../../src/template/dev-runtime.js';
import * as template from '../../src/template/index.js';
import * as runtime from '../../src/template/runtime.js';
import { describe, expect, it } from 'vitest';

describe('the template entries', () => {
  it('should not export build() from either JSX runtime', () => {
    expect(Object.keys(runtime).toSorted()).toEqual(['Fragment', 'jsx', 'jsxDEV', 'jsxs']);
    expect(Object.keys(dev).toSorted()).toEqual(['Fragment', 'jsxDEV']);
  });

  it('should not export applyProps() from the template entry, which writes applyProp() per prop', () => {
    expect('applyProps' in template).toBe(false);
    expect('applyProp' in template).toBe(true);
  });

  it('should export the tag and the seven names sigil build writes, and nothing the build emitter alone reads (SIG-1272)', () => {
    // the compiler's own helpers are on `internal/toolchain`: a name added here is a name
    // semver now covers, so it argues for itself in this list
    expect(Object.keys(template).toSorted()).toEqual([
      'appendValue',
      'applyProp',
      'applyRef',
      'applyText',
      'rawElement',
      'rootElement',
      'runComponent',
      'ui',
    ]);
  });
});
