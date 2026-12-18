import { forceTruecolor } from './competitors.mjs';
import { createRig, FakeOutput, type } from './fake-tty.mjs';
import { replay } from './replay.mjs';
import { createSpinner } from '@ttylabs/sigil/components/spinner';
import { describe, expect, it } from 'vitest';

describe('the fake terminal', () => {
  it('should count what it was written, in bytes and in writes', () => {
    const output = new FakeOutput({ retain: true });

    output.write('abc');
    output.write('日本');

    expect(output.bytes).toBe(3 + 6);
    expect(output.writes).toBe(2);
    expect(output.text).toBe('abc日本');
  });

  it('should refuse to be read when it kept nothing, rather than answer empty', () => {
    expect(() => new FakeOutput().text).toThrow(/without `retain`/);
  });

  it('should write the escape a tty.WriteStream writes for the cursor methods', () => {
    const output = new FakeOutput({ retain: true });

    output.cursorTo(0);
    output.moveCursor(0, -1);
    output.clearLine(0);

    expect(replay(output.text).row).toBe(0);
    expect(output.text).toContain('[1G');
    expect(output.text).toContain('[1A');
    expect(output.text).toContain('[2K');
  });

  it('should resolve waitForText at the write that holds the text and not before', async () => {
    const output = new FakeOutput();
    let seen = false;
    const waited = output.waitForText('Name?').then(() => (seen = true));

    output.write('\u001b[?25l');
    await Promise.resolve();
    expect(seen).toBe(false);

    output.write('? Name? ');
    await waited;
    expect(seen).toBe(true);
  });

  it('should claim to be a terminal only when it is asked to', () => {
    expect(new FakeOutput().isTTY).toBe(true);
    expect(new FakeOutput({ isTTY: false }).isTTY).toBe(false);
    expect(new FakeOutput({ isTTY: false }).columns).toBeUndefined();
  });

  it('should type one read per key', async () => {
    const { input } = createRig();
    /** @type {string[]} */
    const reads = [];
    input.on('data', (chunk) => reads.push(String(chunk)));

    await type(input, ['a', 'bc', 'd'], 1);

    expect(reads).toStrictEqual(['a', 'bc', 'd']);
  });

  it('should hand sigil a terminal over the same streams', () => {
    const restore = forceTruecolor();
    try {
      const rig = createRig({ retain: true });

      const spinner = createSpinner({ text: 'Working', terminal: rig.terminal });
      spinner.start();
      spinner.succeed('Done');

      expect(rig.output.bytes).toBeGreaterThan(0);
      expect(rig.terminal.isTTY).toBe(true);
    } finally {
      restore();
    }
  });
});

describe('forceTruecolor()', () => {
  it('should lift TERM=dumb while it is held, and put it back', () => {
    // kleur, which `prompts` draws with, is off under TERM=dumb whatever FORCE_COLOR
    // says, so every prompt check failed on a dumb terminal
    const before = process.env.TERM;
    process.env.TERM = 'dumb';
    try {
      const restore = forceTruecolor();
      expect(process.env.TERM).not.toBe('dumb');
      restore();
      expect(process.env.TERM).toBe('dumb');
    } finally {
      if (before === undefined) {
        delete process.env.TERM;
      } else {
        process.env.TERM = before;
      }
    }
  });
});
