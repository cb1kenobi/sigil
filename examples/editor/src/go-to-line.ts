/**
 * "Go to line": a dialog that asks for a line number, for the editor to write
 * into the text area's `caret`.
 *
 * The dialog only asks. Moving the caret is the caller's, because the caret is a
 * document's `State` and the area follows a write to it -- clamped to the value,
 * on a cluster, with nothing selected and the line scrolled into view -- so there
 * is nothing here that knows a text area exists.
 */

import type { App } from '@ttylabs/sigil/app';
import { openModal, TextField } from '@ttylabs/sigil/components';
import { box, text } from '@ttylabs/sigil/element';
import type { InputRouter } from '@ttylabs/sigil/input';
import { State } from '@ttylabs/sigil/signals';

/** What the dialog is opened over. */
export interface GoToLineHost {
  readonly app: App;
  readonly input: InputRouter;
}

/** What the dialog says about the file it is asking about. */
export interface GoToLineFile {
  /** How many lines the file has: the last one a number may name. */
  readonly lines: number;
  /** The line the caret is on now, one-based. */
  readonly line: number;
}

/**
 * Reads a line number out of what was typed: a whole number of one or more, with
 * space around it allowed. A number past the last line is the last line, which is
 * where the text area would put a caret written past its value anyway.
 *
 * @param typed - What the field holds.
 * @param lines - How many lines the file has.
 * @returns The line, one-based, or nothing for anything that is not a line number.
 */
export function parseLine(typed: string, lines: number): number | undefined {
  const match = /^\s*(\d+)\s*$/.exec(typed);
  const line = match === null ? 0 : Number(match[1]);
  return line < 1 ? undefined : Math.min(line, Math.max(1, lines));
}

/**
 * How many lines a text has, as the text area counts them: a trailing line break
 * starts one more, empty line.
 *
 * @param value - The text.
 * @returns At least one.
 */
export function lineCount(value: string): number {
  let count = 1;
  for (let at = value.indexOf('\n'); at !== -1; at = value.indexOf('\n', at + 1)) {
    count++;
  }
  return count;
}

/**
 * Asks for a line number.
 *
 * The field has the focus. Enter presses Go, which refuses until the field holds
 * a line number; Escape and Cancel close it having asked nothing.
 *
 * @param host - The app, whose renderer the dialog goes over, and the router.
 * @param file - How many lines there are, and where the caret is now.
 * @returns The line, one-based and no further than the last, or nothing for a dismissal.
 */
export async function askLine(host: GoToLineHost, file: GoToLineFile): Promise<number | undefined> {
  const typed = new State('');
  const line = (): number | undefined => parseLine(typed.get(), file.lines);
  const dialog = openModal<number>(host.app.view, {
    actions: [
      {
        default: true,
        // read live, so an Enter in the same burst as the digits sees them
        disabled: () => line() === undefined,
        label: 'Go',
        onPress: () => dialog.close(line()),
      },
      { label: 'Cancel' },
    ],
    body: () =>
      box(
        { class: 'go-to-line' },
        text(`Line 1 to ${file.lines}; the caret is on line ${file.line}.`, {
          class: 'sigil-muted',
        }),
        TextField({ placeholder: 'Line number', value: typed })
      ),
    initial: 'body',
    input: host.input,
    title: 'Go to line',
    width: 44,
  });
  return dialog.result;
}
