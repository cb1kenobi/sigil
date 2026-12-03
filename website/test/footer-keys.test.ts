import { FOOTER_NAMES, PROBE } from '../scripts/lib/component-capture.ts';
import { componentCapture } from '../src/lib/component-data.ts';
import { CAPS } from '../src/lib/component-text.ts';
import { COMPONENTS } from '../src/lib/components.ts';
import { keyLabel } from '@ttylabs/sigil/components/key-help';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

/**
 * A key has three spellings on the way to a keycap -- the probe's (`ctrlD`), the
 * one a key-help footer prints (`ctrl-d`) and the keycap's (`Ctrl D`) -- and two
 * maps join them, `FOOTER_NAMES` and `CAPS`. A gap in either is silent: the Keys
 * list reads `CtrlD`, or lists a key twice, once as the footer spelled it and
 * once as the probe did (SIG-757 found both by eye in a regenerated transcript).
 *
 * The footer's spelling is asked of `keyLabel()`, which is what draws it, rather
 * than written out here, so this cannot agree with the map by copying it.
 */

/** Each probe step as `input.bind()` spells the key: what `keyLabel()` prints a footer entry from. */
const SPEC: Readonly<Record<(typeof PROBE)[number], string>> = {
  backspace: 'backspace',
  ctrlC: 'ctrl+c',
  ctrlD: 'ctrl+d',
  delete: 'delete',
  down: 'down',
  end: 'end',
  enter: 'enter',
  escape: 'escape',
  home: 'home',
  left: 'left',
  pageDown: 'pagedown',
  pageUp: 'pageup',
  right: 'right',
  shiftTab: 'shift+tab',
  space: 'space',
  tab: 'tab',
  up: 'up',
};

const captures = COMPONENTS.map((entry) => ({
  keys: componentCapture(entry.slug).keys ?? [],
  slug: entry.slug,
}));

describe('the maps from a probed key to its footer entry and its keycap', () => {
  it('should know the footer entry and the keycap of every probe step', () => {
    assert.deepEqual(Object.keys(SPEC).toSorted(), [...PROBE].toSorted(), 'SPEC covers PROBE');

    for (const step of PROBE) {
      assert.equal(
        FOOTER_NAMES[keyLabel(SPEC[step])],
        step,
        `a footer prints ${step} as ${keyLabel(SPEC[step])}: add it to FOOTER_NAMES`
      );
      assert.ok(Object.hasOwn(CAPS, step), `${step} has no keycap: add it to CAPS`);
    }
  });

  it('should map every footer spelling to a probe step, and keep a keycap for nothing else', () => {
    for (const [spelled, step] of Object.entries(FOOTER_NAMES)) {
      assert.ok((PROBE as readonly string[]).includes(step), `${spelled} -> ${step}`);
    }
    for (const step of Object.keys(CAPS)) {
      assert.ok(
        (PROBE as readonly string[]).includes(step),
        `CAPS has ${step}, which is not probed`
      );
    }
  });
});

describe('the committed Keys lists', () => {
  it('should hold a capture with keys for at least one interactive component', () => {
    assert.ok(captures.some((c) => c.keys.length > 0));
  });

  it('should list no key twice, which is what a footer spelling the probe did not know does', () => {
    for (const { keys, slug } of captures) {
      const seen = new Set<string>();
      for (const key of keys.flatMap((row) => row.keys)) {
        assert.ok(!seen.has(key), `${slug} lists ${key} twice`);
        seen.add(key);
      }
    }
  });

  it('should spell a key the probe knows as the probe does, whichever row it is in', () => {
    // a label the probe spells the same (`home`, `tab`) is not a second spelling
    const labels = new Map(
      PROBE.map((step) => [keyLabel(SPEC[step]), step] as const).filter(
        ([label, step]) => label !== step
      )
    );

    for (const { keys, slug } of captures) {
      for (const key of keys.flatMap((row) => row.keys)) {
        assert.ok(
          !labels.has(key),
          `${slug} has ${key}, which is the probe's ${labels.get(key)}: add it to FOOTER_NAMES`
        );
        if ((PROBE as readonly string[]).includes(key)) {
          assert.ok(Object.hasOwn(CAPS, key), `${slug}: ${key} has no keycap`);
        }
      }
    }
  });
});
