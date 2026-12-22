import {
  confirm,
  type Choice,
  multiselect,
  select,
  textPrompt,
} from '../../src/components/prompt.js';
import { Element } from '../../src/element/index.js';
import { screenSetup, tick } from './helpers.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * SIG-1381: a prompt built the line its answer settles into, the box under the
 * question for an answer too long to go beside it, and the line it complains on,
 * all `display: none` and empty -- each resolved, restyled and measured to draw
 * nothing, in the frame the question is waited for by, which was a fifth of a text
 * prompt's. They are built by the call that has something to put in them. Pinned as
 * what opening a prompt builds, never as time, and then as what drawing the answer
 * and the complaint still does.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

const ENTER = '\r';
const SPACE = ' ';
const CTRL_C = '\u0003';

const plain = (n: number): Choice<string>[] =>
  Array.from({ length: n }, (_, i) => ({ label: `item ${i}`, value: `v${i}` }));

/**
 * How many text elements opening a prompt built, and the prompt still waiting.
 * `Element.text` is every text a prompt builds, which is what a hidden line is.
 */
async function opened(
  ask: (terminal: ReturnType<typeof screenSetup>['terminal']) => Promise<unknown>
): Promise<number> {
  const ui = screenSetup({ columns: 40, rows: 20 });
  const made = vi.spyOn(Element, 'text');
  const answer = ask(ui.terminal).catch(() => undefined);
  await tick();
  const count = made.mock.calls.length;
  made.mockRestore();
  ui.stdin.send(CTRL_C);
  await answer;
  return count;
}

describe('a prompt builds what it draws', () => {
  it('should build the mark, the message and the three pieces of the field for a text prompt', async () => {
    expect(await opened((terminal) => textPrompt({ message: 'Name?', terminal }))).toBe(5);
  });

  it('should build the mark, the message and the hint for a confirm', async () => {
    expect(await opened((terminal) => confirm({ message: 'Go?', terminal }))).toBe(3);
  });

  it('should build the mark, the message and a cursor and a label for a select of one', async () => {
    expect(
      await opened((terminal) => select({ choices: plain(1), message: 'Pick', terminal }))
    ).toBe(4);
  });

  it('should build a line for the description of a select only where a choice has one', async () => {
    const described = [{ description: 'the first', label: 'item 0', value: 'v0' }];
    expect(
      await opened((terminal) => select({ choices: described, message: 'Pick', terminal }))
    ).toBe(5);
  });

  it('should build the mark, the message, a choice, the footer and nothing hidden for a multiselect', async () => {
    // the footer is a text per key it lists, and the choice a cursor, a box and a label.
    // Eighteen before: the answer's two places, the description's line and the error's
    expect(
      await opened((terminal) => multiselect({ choices: plain(1), message: 'Pick', terminal }))
    ).toBe(14);
  });
});

describe('the answer a prompt settles into', () => {
  it('should be drawn beside the question where it fits, and built by the settle', async () => {
    const ui = screenSetup({ columns: 40, rows: 6 });
    const answer = textPrompt({ message: 'Name?', terminal: ui.terminal });
    await tick();
    ui.stdin.send('chris');
    await tick();
    ui.stdin.send(ENTER);
    expect(await answer).toBe('chris');
    expect(ui.frame).toBe('? Name? chris');
  });

  it('should be drawn under the question where it does not fit beside it', async () => {
    const ui = screenSetup({ columns: 20, rows: 6 });
    const answer = textPrompt({ message: 'What is your name?', terminal: ui.terminal });
    await tick();
    ui.stdin.send('christopher');
    await tick();
    ui.stdin.send(ENTER);
    expect(await answer).toBe('christopher');
    expect(ui.log).toStrictEqual(['? What is your', '  name?', '  christopher']);
  });

  it('should be drawn after a confirm, a select and a multiselect', async () => {
    const asked = [
      [(terminal: never) => confirm({ message: 'Go?', terminal }), 'y', '? Go? yes'],
      [
        (terminal: never) => select({ choices: plain(3), message: 'Pick', terminal }),
        ENTER,
        '? Pick item 0',
      ],
      [
        (terminal: never) => multiselect({ choices: plain(3), message: 'Pick', terminal }),
        SPACE + ENTER,
        '? Pick item 0',
      ],
    ] as const;
    for (const [ask, keys, shown] of asked) {
      const ui = screenSetup({ columns: 40, rows: 10 });
      const answer = ask(ui.terminal as never);
      await tick();
      for (const key of keys) {
        ui.stdin.send(key);
        await tick();
      }
      await answer;
      expect(ui.frame).toBe(shown);
    }
  });
});

describe('a sheet that reads the shape of the tree', () => {
  it('should not be given a blank row for each place an answer might go', async () => {
    const ui = screenSetup({ columns: 40, rows: 8 });
    const answer = textPrompt({
      message: 'Name?',
      sheets: ['.sigil-prompt { gap: 1 }'],
      terminal: ui.terminal,
    });
    await tick();
    // the answer's box and the complaint's were two children the gap counted, which made the
    // canvas three rows and reserved them with line feeds before the first frame
    expect(ui.output).not.toContain('\n');
    expect(ui.log).toStrictEqual(['? Name?']);
    ui.stdin.send(CTRL_C);
    await answer.catch(() => undefined);
  });
});

describe('the line a prompt complains on', () => {
  it('should be built for the first complaint, shown while it holds and hidden once it is gone', async () => {
    const ui = screenSetup({ columns: 40, rows: 6 });
    const answer = textPrompt({
      message: 'Name?',
      terminal: ui.terminal,
      validate: (value) => (value === 'bad' ? 'not that one' : undefined),
    });
    await tick();
    for (const key of ['b', 'a', 'd', ENTER]) {
      ui.stdin.send(key);
      await tick();
    }
    expect(ui.log).toStrictEqual(['? Name? bad', '  not that one']);
    ui.stdin.send('x');
    await tick();
    expect(ui.log).toStrictEqual(['? Name? badx']);
    // and a second complaint is the same line again, under the same question
    ui.stdin.send('\u007f');
    await tick();
    ui.stdin.send(ENTER);
    await tick();
    expect(ui.log).toStrictEqual(['? Name? bad', '  not that one']);
    ui.stdin.send(CTRL_C);
    await answer.catch(() => undefined);
  });

  it('should be the line a multiselect that is short of its minimum complains on', async () => {
    const ui = screenSetup({ columns: 40, rows: 12 });
    const answer = multiselect({
      choices: plain(2),
      message: 'Pick',
      min: 1,
      terminal: ui.terminal,
    });
    await tick();
    ui.stdin.send(ENTER);
    await tick();
    expect(ui.log.join('\n')).toContain('Choose at least one');
    ui.stdin.send(SPACE);
    await tick();
    expect(ui.log.join('\n')).not.toContain('Choose at least one');
    ui.stdin.send(ENTER);
    expect(await answer).toStrictEqual(['v0']);
  });
});
