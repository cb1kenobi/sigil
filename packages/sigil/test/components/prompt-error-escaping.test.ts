import { autocomplete, autocompleteMultiselect } from '../../src/components/autocomplete.js';
import { pickDate } from '../../src/components/calendar.js';
import { date } from '../../src/components/date.js';
import { editor } from '../../src/components/editor.js';
import { filePicker } from '../../src/components/file-picker.js';
import { gridMultiselect } from '../../src/components/grid-multiselect.js';
import { groupMultiselect } from '../../src/components/group-multiselect.js';
import { list } from '../../src/components/list.js';
import { maskedText } from '../../src/components/masked-text.js';
import { number } from '../../src/components/number.js';
import { commandPalette } from '../../src/components/palette.js';
import { path } from '../../src/components/path.js';
import {
  askRemotely,
  confirm,
  multiline,
  multiselect,
  password,
  select,
  separator,
  textPrompt,
  type RemoteQuestion,
} from '../../src/components/prompt.js';
import { selectKey } from '../../src/components/select-key.js';
import { selectRow } from '../../src/components/select-row.js';
import { sort } from '../../src/components/sort.js';
import { toggle } from '../../src/components/toggle.js';
import { selectTree } from '../../src/components/tree.js';
import { parse } from '../../src/parser/parse.js';
import { screenSetup } from './helpers.js';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

// a question holding a title-setting sequence, a one-character CSI and a
// right-to-left override, as a file name read off disk might
const MESSAGE = 'a\u001B]0;PWNED\u0007\u009Bb\u202Ec';
const ESCAPED = 'a\\x1B]0;PWNED\\x07\\x9Bb\\u{202E}c';

/** Where nobody can be asked. */
function noTerminal() {
  const ui = screenSetup({ isTTY: false });
  return { ansi: ui.ansi, terminal: ui.terminal };
}

/** A terminal at both ends, for the refusals that come after that check. */
function terminal() {
  const ui = screenSetup();
  return { ansi: ui.ansi, terminal: ui.terminal };
}

/** What a prompt rejected with, as the message a person would be shown. */
async function refusal(ask: () => Promise<unknown>): Promise<string> {
  try {
    await ask();
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error('the prompt was not refused');
}

/** Nothing the terminal acts on, and nothing that reads differently from what it is. */
function expectInert(message: string): void {
  expect(message).not.toMatch(/[\p{Cc}\p{Cf}]/u);
}

const choices = ['one', 'two'];
const rows = [{ name: 'one' }];
const columns = ['x'];

const NO_TERMINAL: [string, (opts: ReturnType<typeof noTerminal>) => Promise<unknown>][] = [
  ['textPrompt', (o) => textPrompt({ ...o, message: MESSAGE })],
  ['textPrompt as lines', (o) => textPrompt({ ...o, accessible: true, message: MESSAGE })],
  ['password', (o) => password({ ...o, message: MESSAGE })],
  ['multiline', (o) => multiline({ ...o, message: MESSAGE })],
  ['confirm', (o) => confirm({ ...o, message: MESSAGE })],
  ['select', (o) => select({ ...o, choices, message: MESSAGE })],
  ['multiselect', (o) => multiselect({ ...o, choices, message: MESSAGE })],
  ['autocomplete', (o) => autocomplete({ ...o, choices, message: MESSAGE })],
  ['autocompleteMultiselect', (o) => autocompleteMultiselect({ ...o, choices, message: MESSAGE })],
  ['pickDate', (o) => pickDate({ ...o, message: MESSAGE })],
  ['date', (o) => date({ ...o, message: MESSAGE })],
  ['editor', (o) => editor({ ...o, message: MESSAGE })],
  ['gridMultiselect', (o) => gridMultiselect({ ...o, columns, message: MESSAGE, rows: ['r'] })],
  [
    'groupMultiselect',
    (o) => groupMultiselect({ ...o, choices: { g: choices }, message: MESSAGE }),
  ],
  ['list', (o) => list({ ...o, message: MESSAGE })],
  ['maskedText', (o) => maskedText({ ...o, message: MESSAGE, template: '##' })],
  ['number', (o) => number({ ...o, message: MESSAGE })],
  ['path', (o) => path({ ...o, message: MESSAGE })],
  ['filePicker', (o) => filePicker({ ...o, message: MESSAGE })],
  ['selectKey', (o) => selectKey({ ...o, choices: [{ key: 'a', label: 'A' }], message: MESSAGE })],
  ['selectRow', (o) => selectRow({ ...o, message: MESSAGE, rows })],
  ['selectTree', (o) => selectTree({ ...o, items: choices, message: MESSAGE })],
  ['sort', (o) => sort({ ...o, choices, message: MESSAGE })],
  ['toggle', (o) => toggle({ ...o, message: MESSAGE })],
];

/** Every refusal of the options themselves, which needs no terminal to happen. */
const OPTIONS: [string, (opts: ReturnType<typeof terminal>) => Promise<unknown>][] = [
  ['select, nothing on offer', (o) => select({ ...o, choices: [], message: MESSAGE })],
  ['multiselect, nothing on offer', (o) => multiselect({ ...o, choices: [], message: MESSAGE })],
  [
    'multiselect, min over max',
    (o) => multiselect({ ...o, choices, max: 1, message: MESSAGE, min: 2 }),
  ],
  ['multiselect, a fraction', (o) => multiselect({ ...o, choices, message: MESSAGE, min: 0.5 })],
  ['autocomplete, nothing', (o) => autocomplete({ ...o, choices: [], message: MESSAGE })],
  ['autocomplete, neither', (o) => autocomplete({ ...o, message: MESSAGE })],
  [
    'autocomplete, both',
    (o) => autocomplete({ ...o, choices, message: MESSAGE, source: () => [] }),
  ],
  [
    'groupMultiselect, not a list',
    (o) => groupMultiselect({ ...o, choices: { g: 1 as never }, message: MESSAGE }),
  ],
  [
    'groupMultiselect, separator',
    (o) => groupMultiselect({ ...o, choices: { g: [separator() as never] }, message: MESSAGE }),
  ],
  ['groupMultiselect, nothing', (o) => groupMultiselect({ ...o, choices: {}, message: MESSAGE })],
  [
    'grid, rows not a list',
    (o) => gridMultiselect({ ...o, columns, message: MESSAGE, rows: 1 as never }),
  ],
  [
    'grid, separator',
    (o) => gridMultiselect({ ...o, columns, message: MESSAGE, rows: [separator() as never] }),
  ],
  [
    'grid, same value',
    (o) => gridMultiselect({ ...o, columns, message: MESSAGE, rows: ['r', 'r'] }),
  ],
  [
    'grid, disabled pair',
    (o) =>
      gridMultiselect({
        ...o,
        columns,
        disabled: [{ column: 'y', row: 'r' }],
        message: MESSAGE,
        rows: ['r'],
      }),
  ],
  [
    'grid, selected pair',
    (o) =>
      gridMultiselect({
        ...o,
        columns,
        message: MESSAGE,
        rows: ['r'],
        selected: [{ column: 'y', row: 'r' }],
      }),
  ],
  ['grid, no cells', (o) => gridMultiselect({ ...o, columns: [], message: MESSAGE, rows: [] })],
  ['sort, nothing', (o) => sort({ ...o, choices: [], message: MESSAGE })],
  ['selectKey, nothing', (o) => selectKey({ ...o, choices: [], message: MESSAGE })],
  ['selectRow, nothing', (o) => selectRow({ ...o, message: MESSAGE, rows: [] })],
  ['selectTree, nothing', (o) => selectTree({ ...o, items: [], message: MESSAGE })],
  ['multiline, no submit key', (o) => multiline({ ...o, message: MESSAGE, submit: { name: '' } })],
  ['multiline, charLimit', (o) => multiline({ ...o, charLimit: 0, message: MESSAGE })],
  ['multiline, gutter', (o) => multiline({ ...o, gutter: '\t', message: MESSAGE })],
  ['multiline, initial', (o) => multiline({ ...o, charLimit: 1, initial: 'ab', message: MESSAGE })],
  ['answered by, no state', (o) => confirm({ ...o, message: MESSAGE, option: '--yes' })],
  ['editor, empty command', (o) => editor({ ...o, editor: '', message: MESSAGE })],
  ['number, not finite', (o) => number({ ...o, message: MESSAGE, min: Number.NaN })],
  ['list, no separator', (o) => list({ ...o, message: MESSAGE, separator: '' })],
  [
    'maskedText, default',
    (o) => maskedText({ ...o, default: 'xy', message: MESSAGE, template: '##' }),
  ],
  ['toggle, one name', (o) => toggle({ ...o, active: 'x', inactive: 'x', message: MESSAGE })],
];

describe('a prompt error prints what its question holds escaped', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  for (const [name, ask] of NO_TERMINAL) {
    it(`should refuse ${name} without a terminal with the question escaped`, async () => {
      const message = await refusal(() => ask(noTerminal()));

      expect(message).toContain(ESCAPED);
      expectInert(message);
    });
  }

  for (const [name, ask] of OPTIONS) {
    it(`should refuse ${name} with the question escaped`, async () => {
      const message = await refusal(() => ask(terminal()));

      expect(message).toContain(ESCAPED);
      expectInert(message);
    });
  }

  it('should refuse a command palette without a terminal with its message escaped', async () => {
    const state = await parse({
      argv: [],
      env: {},
      schema: { commands: { build: { run() {} } }, name: 'app' },
    });
    const message = await refusal(() =>
      commandPalette(state, { ...noTerminal(), message: MESSAGE })
    );

    expect(message).toContain(ESCAPED);
    expectInert(message);
  });

  it('should escape the question of an option the command does not declare', async () => {
    const state = await parse({ argv: [], env: {}, schema: { name: 'app' } });
    const message = await refusal(() =>
      confirm({ ...terminal(), message: MESSAGE, option: '--nope', state })
    );

    expect(message).toContain(ESCAPED);
    expectInert(message);
  });

  // where no `$VISUAL`, `$EDITOR` or `vi` can be found: Windows falls back to a
  // Notepad it names by path, so there is nothing to take away there
  it.skipIf(process.platform === 'win32')(
    'should escape the question where no editor can be found',
    async () => {
      vi.stubEnv('VISUAL', '');
      vi.stubEnv('EDITOR', '');
      vi.stubEnv('PATH', '');

      const message = await refusal(() => editor({ ...terminal(), message: MESSAGE }));

      expect(message).toContain(ESCAPED);
      expectInert(message);
    }
  );

  it('should escape a key choice label and key', async () => {
    const label = await refusal(() =>
      selectKey({ ...terminal(), choices: [MESSAGE], message: 'q' })
    );
    const key = await refusal(() =>
      selectKey({ ...terminal(), choices: [{ key: '\u009Bab', label: 'A' }], message: 'q' })
    );

    expect(label).toContain(ESCAPED);
    expectInert(label);
    expect(key).toContain('\\x9Bab');
    expectInert(key);
  });
});

describe('a prompt error prints what a remote asker answered escaped', () => {
  let stop: (() => void) | undefined;
  afterEach(() => {
    stop?.();
    stop = undefined;
  });

  /** Has every question answered with `value`. */
  function answer(value: unknown): void {
    stop = askRemotely(async (_question: RemoteQuestion) => ({ answered: true, value }));
  }

  it('should escape a label nothing on offer has', async () => {
    answer(MESSAGE);
    const message = await refusal(() => select({ ...noTerminal(), choices, message: MESSAGE }));

    expect(message).toContain(ESCAPED);
    expectInert(message);
  });

  it('should escape the question of a count the prompt does not take', async () => {
    answer([]);
    const message = await refusal(() =>
      multiselect({ ...noTerminal(), choices, message: MESSAGE, required: true })
    );

    expect(message).toContain(ESCAPED);
    expectInert(message);
  });

  it('should escape what `validate` says about the answer', async () => {
    answer('x');
    const message = await refusal(() =>
      textPrompt({ ...noTerminal(), message: MESSAGE, validate: () => `bad ${MESSAGE}` })
    );

    expect(message).toBe(`"${ESCAPED}": bad ${ESCAPED}`);
  });
});

describe('a new prompt error', () => {
  // what the table above cannot do is notice a prompt nobody added to it: every
  // message that quotes the question has to quote it escaped
  it('should never write "${message}" into a module without escaping it', () => {
    const dir = join(import.meta.dirname, '..', '..', 'src', 'components');
    const raw = readdirSync(dir)
      .filter((file) => file.endsWith('.ts'))
      .flatMap((file) =>
        readFileSync(join(dir, file), 'utf8')
          .split('\n')
          .filter((line) => /"\$\{(?:opts\.)?message\}"/.test(line))
          .map((line) => `${file}: ${line.trim()}`)
      );

    expect(raw).toEqual([]);
  });
});
