import { createEffect, createRoot } from '../src/renderer/index.js';
import { runComponent } from '../src/template/index.js';
import { diagnostic, splitDiagnostic } from '../src/util/diagnostic.js';
import { describe, expect, it } from 'vitest';

/**
 * The one reader of a coded message's layout (SIG-913), against the one writer.
 *
 * `splitDiagnostic()` is what `oneLine()` and `escapeFailure()` in `@ttylabs/cli`
 * and the tests that compare a sentence ask, so what is held here is that it reads
 * what `diagnostic()` writes -- with and without the owner path -- and nothing else.
 */

const GUIDE = 'node_modules/@ttylabs/sigil/docs/errors.md#sigil_async_effect';

/** The coded error a component's effect raises, which carries an owner path. */
function underAComponent(): Error {
  try {
    createRoot(() =>
      runComponent(function Probe() {
        createEffect((async () => {}) as never);
        return undefined;
      }, {})
    );
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
}

describe('splitDiagnostic()', () => {
  it('should read what diagnostic() wrote outside any owner', () => {
    const error = diagnostic(TypeError, 'SIGIL_ASYNC_EFFECT', 'An effect may not be async: x');

    expect(splitDiagnostic(error.message)).toEqual({
      code: 'SIGIL_ASYNC_EFFECT',
      guide: GUIDE,
      owner: undefined,
      sentence: 'An effect may not be async: x',
    });
  });

  it('should read the owner path a component adds, and the sentence without it', () => {
    const error = underAComponent();
    const parts = splitDiagnostic(error.message);

    // the real producer, so a change to either side's layout is this test's to see
    expect(error.message.split('\n')).toHaveLength(3);
    expect(parts?.owner).toBe('in <Probe> > effect');
    expect(parts?.sentence).toBe(
      error.message.split('\n')[0]!.slice('[SIGIL_ASYNC_EFFECT] '.length)
    );
    expect(parts?.guide).toBe(GUIDE);
  });

  it.each(['in <A> > <B> > effect', 'in effect', 'in ... > <A> > effect', 'in <anonymous>'])(
    'should take %s for the owner line',
    (line) => {
      expect(splitDiagnostic(`[SIGIL_X] one\n${line}\nSee a/errors.md#sigil_x`)?.owner).toBe(line);
    }
  );

  it('should keep a sentence of several lines whole, one that ends "in ..." included', () => {
    const message = `[SIGIL_X] Cannot route the file "a"\nin the directory "b"\nSee ${GUIDE}`;

    expect(splitDiagnostic(message)?.sentence).toBe(
      'Cannot route the file "a"\nin the directory "b"'
    );
    expect(splitDiagnostic(message)?.owner).toBeUndefined();
  });

  it.each(['in <box> at line 3', 'in effect bodies', 'in <box> and then some'])(
    'should keep a sentence whose last line is %s',
    (last) => {
      const parts = splitDiagnostic(`[SIGIL_X] first\n${last}\nSee ${GUIDE}`);

      expect(parts?.sentence).toBe(`first\n${last}`);
      expect(parts?.owner).toBeUndefined();
    }
  );

  it('should answer undefined for what is not a coded message', () => {
    expect(splitDiagnostic('plain')).toBeUndefined();
    expect(splitDiagnostic('[SIGIL_X] no guide')).toBeUndefined();
    expect(splitDiagnostic(`[SIGIL_X] escaped\\x0ASee ${GUIDE}`)).toBeUndefined();
    expect(splitDiagnostic(`no code\nSee ${GUIDE}`)).toBeUndefined();
  });
});
