/**
 * What a terminal would be showing after it was written some bytes.
 *
 * `@ttylabs/sigil/testing` has a `Screen` that does this for sigil's own frames,
 * and it throws on a sequence it does not model -- `CSI G`, `CSI D`, and
 * `ESC 7`/`ESC 8`, which is what ora, cli-progress, Inquirer and Clack send --
 * so it cannot read both sides of a comparison. This is the smaller thing a
 * correctness test needs: where the cursor is and what text is on which row,
 * for the cursor moves and the erases libraries use to redraw a line. Colour,
 * private modes and OSC are skipped, and every character is one column wide,
 * which is true of what the scenarios print.
 *
 * It never throws on a sequence it does not know: it skips it, since a check
 * of what is on screen is not the place to refuse a mode somebody switched on.
 */

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);

/**
 * @param {string} text - Everything written to the terminal, in order.
 * @param {object} [options]
 * @param {number} [options.columns] - Where a line wraps. Default 80.
 * @returns {{ lines: string[], row: number, column: number }} The rows, from the first
 *   written to the last, with trailing spaces and trailing empty rows removed.
 */
export function replay(text, { columns = 80 } = {}) {
  /** @type {string[][]} */
  const rows = [[]];
  let row = 0;
  let column = 0;
  let saved = { row: 0, column: 0 };

  const line = (/** @type {number} */ at) => {
    while (rows.length <= at) {
      rows.push([]);
    }
    return rows[at];
  };
  const put = (/** @type {string} */ char) => {
    if (column >= columns) {
      row++;
      column = 0;
    }
    const cells = line(row);
    while (cells.length < column) {
      cells.push(' ');
    }
    cells[column++] = char;
  };
  const erase = (
    /** @type {number} */ at,
    /** @type {number} */ from,
    /** @type {number} */ to
  ) => {
    const cells = line(at);
    for (let i = from; i < Math.min(to, cells.length); i++) {
      cells[i] = ' ';
    }
  };

  for (let i = 0; i < text.length;) {
    const char = text[i];
    if (char === ESC) {
      const next = text[i + 1];
      if (next === '[') {
        let end = i + 2;
        while (
          end < text.length &&
          !(text.charCodeAt(end) >= 0x40 && text.charCodeAt(end) <= 0x7e)
        ) {
          end++;
        }
        const body = text.slice(i + 2, end);
        const final = text[end];
        i = end + 1;
        if (body.startsWith('?') || body.startsWith('>') || body.startsWith('=')) {
          continue; // a private mode: the cursor, synchronized output, wrapping
        }
        const params = body.split(';').map((p) => (p === '' ? undefined : Number(p)));
        const n = params[0] ?? 1;
        switch (final) {
          case 'A':
            row = Math.max(0, row - n);
            break;
          case 'B':
            row += n;
            break;
          case 'C':
            column += n;
            break;
          case 'D':
            column = Math.max(0, column - n);
            break;
          case 'G':
            column = Math.max(0, n - 1);
            break;
          case 'H':
          case 'f':
            row = Math.max(0, (params[0] ?? 1) - 1);
            column = Math.max(0, (params[1] ?? 1) - 1);
            break;
          case 'J': {
            const mode = params[0] ?? 0;
            if (mode === 0) {
              erase(row, column, Infinity);
              rows.length = row + 1;
            } else if (mode === 1) {
              for (let r = 0; r < row; r++) {
                rows[r] = [];
              }
              erase(row, 0, column + 1);
            } else {
              for (let r = 0; r < rows.length; r++) {
                rows[r] = [];
              }
            }
            break;
          }
          case 'K': {
            const mode = params[0] ?? 0;
            erase(row, mode === 0 ? column : 0, mode === 1 ? column + 1 : Infinity);
            break;
          }
          case 's':
            saved = { row, column };
            break;
          case 'u':
            ({ row, column } = saved);
            break;
          default:
            break; // `m` and the rest: styling and modes
        }
        line(row);
        continue;
      }
      if (next === ']') {
        // an OSC, up to BEL or ST
        let end = i + 2;
        while (
          end < text.length &&
          text[end] !== BEL &&
          !(text[end] === ESC && text[end + 1] === '\\')
        ) {
          end++;
        }
        i = text[end] === BEL ? end + 1 : end + 2;
        continue;
      }
      if (next === '7') {
        saved = { row, column };
      } else if (next === '8') {
        ({ row, column } = saved);
      }
      i += 2;
      continue;
    }
    if (char === '\r') {
      column = 0;
    } else if (char === '\n') {
      row++;
      column = 0;
      line(row);
    } else if (char === '\b') {
      column = Math.max(0, column - 1);
    } else if (char === BEL || (char < ' ' && char !== '\t')) {
      // another control character draws nothing
    } else {
      // a whole code point, so an astral character is one cell
      const point = String.fromCodePoint(text.codePointAt(i) ?? 0);
      put(point);
      i += point.length;
      continue;
    }
    i++;
  }

  const lines = rows.map((cells) => cells.join('').trimEnd());
  while (lines.length > 0 && lines.at(-1) === '') {
    lines.pop();
  }
  return { lines, row, column };
}
