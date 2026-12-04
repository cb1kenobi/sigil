import { createReporter } from '../../src/renderer/reporter.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What a frame heard and what `onError` threw for it, on its own.
 *
 * No renderer, no frame and no terminal -- an `onError` the test writes (SIG-788).
 * The renderer half, where a failing frame gives the screen back and then says why,
 * stays in `renderer.test.ts` and `on-error-frame-timer.test.ts`, which is the
 * proof the move changed nothing.
 */

let written: string[];
let exitCode: typeof process.exitCode;

beforeEach(() => {
  written = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    written.push(String(chunk));
    return true;
  });
  exitCode = process.exitCode;
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = exitCode;
});

/** An `onError` that logs what it was handed and throws what it is asked to for each. */
function recording(throwFor: (error: unknown) => unknown = () => undefined) {
  const heard: unknown[] = [];
  return {
    heard,
    onError(error: unknown): void {
      heard.push(error);
      const thrown = throwFor(error);
      if (thrown !== undefined) {
        throw thrown;
      }
    },
  };
}

describe('telling', () => {
  it('should hear nothing when onError throws nothing', () => {
    const sink = recording();
    const reporter = createReporter(sink.onError);
    reporter.tell(new Error('a handler broke'));
    expect(sink.heard).toHaveLength(1);
    expect(reporter.heard()).toBe(false);
    expect(() => reporter.failTold()).not.toThrow();
  });

  it('should hand every error over whatever onError did with the one before', () => {
    const first = new Error('first');
    const second = new Error('second');
    const sink = recording((error) => new Error(`onError broke for ${(error as Error).message}`));
    const reporter = createReporter(sink.onError);
    reporter.tell(first);
    reporter.tell(second);
    // a throw that ended the loop is how the rest were lost (SIG-682)
    expect(sink.heard).toEqual([first, second]);
    expect(reporter.heard()).toBe(true);
  });

  it('should fail the frame with what onError threw first, not with the error it was given', () => {
    const sink = recording((error) => new Error(`onError broke for ${(error as Error).message}`));
    const reporter = createReporter(sink.onError);
    reporter.tell(new Error('first'));
    reporter.tell(new Error('second'));
    expect(() => reporter.failTold()).toThrow('onError broke for first');
  });

  it('should forget what it was told when the frame is over', () => {
    const sink = recording(() => new Error('onError broke'));
    const reporter = createReporter(sink.onError);
    reporter.tell(new Error('a handler broke'));
    reporter.clear();
    expect(reporter.heard()).toBe(false);
    expect(() => reporter.failTold()).not.toThrow();
    expect(reporter.thrownBy(new Error('x'), true)).toEqual([]);
  });
});

describe('what a failure is made of', () => {
  it('should say all of what onError threw when the failure is the first of them', () => {
    const one = new Error('one');
    const two = new Error('two');
    const sink = recording((error) => (error === one ? 'thrown one' : 'thrown two'));
    const reporter = createReporter(sink.onError);
    reporter.tell(one);
    reporter.tell(two);
    expect(reporter.thrownBy('thrown one', true)).toEqual(['thrown one', 'thrown two']);
  });

  it('should say the error alone when it is anything else', () => {
    const sink = recording(() => 'thrown');
    const reporter = createReporter(sink.onError);
    reporter.tell(new Error('told'));
    const other = new Error('an effect failed');
    expect(reporter.thrownBy(other, false)).toEqual([other]);
  });

  it('should be told whether the failure is its own rather than guess from the value', () => {
    // a handler that throws `undefined` and an effect that fails with `undefined`
    // are the same value, so equality cannot say which this is
    const reporter = createReporter(recording(() => undefined).onError);
    expect(reporter.thrownBy(undefined, false)).toEqual([undefined]);
  });
});

describe('reporting', () => {
  it('should hand each error over and collect what onError threw', () => {
    const sink = recording((error) => (error === 'a' ? new Error('broke for a') : undefined));
    const reporter = createReporter(sink.onError);
    const raised = reporter.report(['a', 'b', 'c']);
    expect(sink.heard).toEqual(['a', 'b', 'c']);
    expect(raised).toHaveLength(1);
    expect((raised[0] as Error).message).toBe('broke for a');
  });

  it('should raise nothing for nothing, one throw as itself and several as an aggregate', () => {
    const reporter = createReporter(recording().onError);
    expect(() => reporter.raiseThrown([])).not.toThrow();
    const one = new Error('one');
    expect(() => reporter.raiseThrown([one])).toThrow(one);
    const two = new Error('two');
    let raised: unknown;
    try {
      reporter.raiseThrown([one, two]);
    } catch (error) {
      raised = error;
    }
    expect(raised).toBeInstanceOf(AggregateError);
    expect((raised as AggregateError).message).toBe('Errors thrown by onError');
    expect((raised as AggregateError).errors).toEqual([one, two]);
  });
});

describe('on the frame timer', () => {
  it('should write an error onError threw for, with what it threw, when the error is its own', () => {
    const sink = recording(() => new Error('onError broke'));
    const reporter = createReporter(sink.onError);
    reporter.reportOnTimer(new Error('layout broke'), false);
    expect(written.join('')).toBe(
      'Error in frame: layout broke\nError in frame error handler: onError broke\n'
    );
    expect(process.exitCode).toBe(1);
  });

  it('should write nothing for an error onError took', () => {
    const reporter = createReporter(recording().onError);
    reporter.reportOnTimer(new Error('layout broke'), false);
    expect(written).toEqual([]);
  });

  it('should write each told error once with its own throw, and not hand them back', () => {
    const sink = recording((error) => new Error(`onError broke for ${(error as Error).message}`));
    const reporter = createReporter(sink.onError);
    reporter.tell(new Error('mount 1 broke'));
    reporter.tell(new Error('mount 2 broke'));
    sink.heard.length = 0;
    reporter.reportOnTimer(new Error('onError broke for mount 1 broke'), true);
    expect(written.join('').split('\n').slice(0, 4)).toEqual([
      'Error in frame: mount 1 broke',
      'Error in frame error handler: onError broke for mount 1 broke',
      'Error in frame: mount 2 broke',
      'Error in frame error handler: onError broke for mount 2 broke',
    ]);
    expect(sink.heard, 'onError heard an error a second time').toEqual([]);
  });
});
