import { Button } from '../src/components/button.js';
import { box, text } from '../src/element/index.js';
import { createInput } from '../src/input/index.js';
import { measureSubtree } from '../src/layout/index.js';
import { createRoot } from '../src/renderer/index.js';
import { readDeclarations } from '../src/style/declare.js';
import { Cascade, parseStylesheet } from '../src/style/index.js';
import { StyleError } from '../src/style/value.js';
import { emit } from '../src/template/ir.js';
import { parse } from '../src/template/tag.js';
import { createTestTerminal } from '../src/testing/index.js';

/**
 * One real throw site for each code of the templates, the elements and the
 * styles, and the class it throws. Held apart from `diagnostics.test.ts` so that
 * the file listing the signals' and the renderer's sites does not also grow by
 * every code a later layer adds: the test reads this one table and asks the same
 * three questions of each entry. See "Coded diagnostics for templates, elements
 * and styles" in `src/template/AGENTS.md`.
 */

/** What a site threw, and the code it carried. */
export interface Raised {
  readonly code?: string;
  readonly error: Error;
}

function caught(fn: () => unknown): Raised {
  try {
    fn();
  } catch (error) {
    return { code: (error as { code?: string }).code, error: error as Error };
  }
  throw new Error('nothing was thrown');
}

/** Builds a template from its strings and values, the way the `ui` tag does. */
function built(strings: readonly string[], ...values: unknown[]): unknown {
  return createRoot((dispose) => {
    try {
      return emit(parse(strings, values));
    } finally {
      dispose();
    }
  });
}

/** The class a site throws when it is not a plain `Error`. */
export const SITE_CLASSES: Readonly<Record<string, ErrorConstructor>> = {
  SIGIL_LAYOUT_SIZE: RangeError,
  SIGIL_OWNED_HOOK: TypeError,
  SIGIL_PROP_VALUE: TypeError,
  SIGIL_SELECTOR_SYNTAX: StyleError as never,
  SIGIL_STYLE_UNKNOWN_PROPERTY: StyleError as never,
  SIGIL_STYLE_VALUE: StyleError as never,
  SIGIL_STYLESHEET_SYNTAX: StyleError as never,
};

/** Every site, by code. */
export function siteRaised(): Record<string, Raised> {
  const out: Record<string, Raised> = {};

  out.SIGIL_TEMPLATE_SYNTAX = caught(() => built(['<box']));
  out.SIGIL_TEMPLATE_ROOT = caught(() => built(['<box /><box />']));
  out.SIGIL_TEMPLATE_UNKNOWN_ELEMENT = caught(() => built(['<widget />']));
  out.SIGIL_PROP_UNKNOWN = caught(() => built(['<box padddding="1" />']));
  out.SIGIL_PROP_HANDLER = caught(() => built(['<box onkey=', ' />'], () => {}));
  // the element's own check, which a template reaches only past its own
  out.SIGIL_PROP_VALUE = caught(() => box().setProp('onKey', 'x' as never));
  out.SIGIL_NO_CHILDREN = caught(() => text('a').insertBefore(text('b'), undefined));
  out.SIGIL_ELEMENT_TREE = caught(() => {
    const parent = box();
    parent.insertBefore(parent, undefined);
  });
  out.SIGIL_SET_STATE_FOCUS = caught(() => box().setState('focus-within' as never));
  out.SIGIL_OWNED_HOOK = caught(() => Button({ label: 'x', props: { onKey: () => {} } } as never));

  // two handlers that hand the focus to each other for ever
  const first = box({ focusable: true }, text('one'));
  const second = box({ focusable: true }, text('two'));
  const input = createInput({
    root: box({}, first, second),
    terminal: createTestTerminal({ columns: 20, rows: 4 }).terminal,
  });
  first.onFocusChange = (_, focused) => {
    if (focused) {
      input.focus.focus(second);
    }
  };
  second.onFocusChange = (_, focused) => {
    if (focused) {
      input.focus.focus(first);
    }
  };
  out.SIGIL_FOCUS_UNSETTLED = caught(() => input.focus.focus(first));
  input.stop();

  // two listeners that hand the focus to each other for ever
  const left = box({ focusable: true }, text('left'));
  const right = box({ focusable: true }, text('right'));
  const cycle = createInput({
    root: box({}, left, right),
    terminal: createTestTerminal({ columns: 20, rows: 4 }).terminal,
  });
  cycle.focus.current.onMove((_, next) => {
    if (next === left) {
      cycle.focus.focus(right);
    }
  });
  cycle.focus.current.onMove((_, next) => {
    if (next === right) {
      cycle.focus.focus(left);
    }
  });
  out.SIGIL_FOCUS_MOVES_UNSETTLED = caught(() => cycle.focus.focus(left));
  cycle.stop();

  out.SIGIL_STYLESHEET_SYNTAX = caught(() => parseStylesheet('.a { color: red'));
  out.SIGIL_SELECTOR_SYNTAX = caught(() => parseStylesheet('.a. { color: red }'));
  out.SIGIL_STYLE_VALUE = caught(() => readDeclarations({ color: 'nonsense' }));
  out.SIGIL_STYLE_UNKNOWN_PROPERTY = caught(() => readDeclarations({ colour: 'red' }));
  out.SIGIL_LAYOUT_SIZE = caught(() => measureSubtree(box(), -1));
  out.SIGIL_CASCADE_SHEET_MISSING = caught(() =>
    new Cascade().replace(
      parseStylesheet('.a { color: red }'),
      parseStylesheet('.b { color: red }')
    )
  );

  return out;
}
