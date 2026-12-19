/**
 * What a terminal would draw for a styled string, as data.
 *
 * Two stylers that write different bytes can draw the same thing: `bold` then
 * `underline` closing in either order, a style closed and reopened at a break,
 * a reset where a `39` would do. Comparing bytes would call each of those a
 * difference, and comparing nothing would call a missing color the same. So
 * this reads the SGR and OSC 8 sequences the way a terminal does and returns one
 * entry per drawn character: the character, the attributes in effect when it
 * was drawn, and the hyperlink it was inside.
 *
 * It is written here and not borrowed from `@ttylabs/sigil`, whose own
 * `createSgrState` is one of the things under test: judging sigil by sigil's
 * reading of a sequence would be agreeing with itself.
 *
 * It understands what the corpus and the competitors write: the attributes
 * `1` to `9` and their closes, the sixteen colors, `38`/`48` in the semicolon
 * form (palette and truecolor), `39`/`49` and `0`. It does not model a CSI that
 * is not an SGR, a cursor move or a color the stylers here do not write; a
 * sequence it does not know is dropped and drawn as nothing, which is what a
 * terminal does with one it ignores.
 */

const ESC = '\u001b';
const BEL = '\u0007';

/** The closes: a code that turns attributes off, and the ones it turns off. */
const CLOSES = new Map([
  [22, ['bold', 'dim']],
  [23, ['italic']],
  [24, ['underline']],
  [25, ['blink']],
  [27, ['inverse']],
  [28, ['hidden']],
  [29, ['strike']],
]);

/** The opens that are one code and nothing else. */
const ATTRIBUTES = new Map([
  [1, 'bold'],
  [2, 'dim'],
  [3, 'italic'],
  [4, 'underline'],
  [5, 'blink'],
  [7, 'inverse'],
  [8, 'hidden'],
  [9, 'strike'],
]);

/**
 * @typedef {object} Drawn
 * @property {string} char - One code point.
 * @property {string} style - The attributes in effect, as one canonical string.
 * @property {string} link - The hyperlink target in effect, or an empty string.
 */

/**
 * A fresh state: nothing set.
 *
 * @returns {{ flags: Set<string>, fg: string, bg: string }}
 */
function blank() {
  return { flags: new Set(), fg: '', bg: '' };
}

/**
 * Applies the parameters of one SGR sequence.
 *
 * @param {{ flags: Set<string>, fg: string, bg: string }} state - Changed in place.
 * @param {string} params - What stood between `ESC [` and `m`.
 */
function applySgr(state, params) {
  const codes = params === '' ? [0] : params.split(';').map((part) => Number(part || 0));
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (code === 0) {
      state.flags.clear();
      state.fg = '';
      state.bg = '';
    } else if (ATTRIBUTES.has(code)) {
      state.flags.add(ATTRIBUTES.get(code));
    } else if (CLOSES.has(code)) {
      for (const flag of CLOSES.get(code)) {
        state.flags.delete(flag);
      }
    } else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
      state.fg = String(code);
    } else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107)) {
      state.bg = String(code);
    } else if (code === 39) {
      state.fg = '';
    } else if (code === 49) {
      state.bg = '';
    } else if (code === 38 || code === 48) {
      // the semicolon form: 5;n is two more parameters and 2;r;g;b is four
      const count = codes[i + 1] === 2 ? 4 : codes[i + 1] === 5 ? 2 : 0;
      const color = codes.slice(i, i + 1 + count).join(';');
      if (code === 38) {
        state.fg = color;
      } else {
        state.bg = color;
      }
      i += count;
    }
  }
}

/**
 * Reads a string as a terminal would draw it.
 *
 * @param {string} text - Text with SGR and OSC 8 sequences in it.
 * @returns {Drawn[]} One entry per drawn character, newlines included.
 */
export function draw(text) {
  const state = blank();
  let link = '';
  /** @type {Drawn[]} */
  const drawn = [];
  let at = 0;
  while (at < text.length) {
    if (text[at] === ESC && text[at + 1] === '[') {
      // ECMA-48's shape: parameter bytes, then intermediate bytes, then a final
      // byte. The parameter bytes include the private markers `<=>?`, so a cursor
      // hide (`?25l`) is one sequence and not text
      const end = /^[\x30-\x3f]*[\x20-\x2f]*[\x40-\x7e]/.exec(text.slice(at + 2));
      if (end === null) {
        at += 2;
        continue;
      }
      const body = end[0];
      // only plain parameters before an `m` make an SGR: `>4;2m` is xterm's
      // modifyOtherKeys, which ends in the same byte and draws nothing
      if (/^[\d;:]*m$/.test(body)) {
        applySgr(state, body.slice(0, -1));
      }
      at += 2 + body.length;
      continue;
    }
    if (text[at] === ESC && text[at + 1] === ']') {
      let stop = text.indexOf(BEL, at + 2);
      let after = stop + 1;
      const st = text.indexOf(`${ESC}\\`, at + 2);
      if (stop === -1 || (st !== -1 && st < stop)) {
        stop = st;
        after = st + 2;
      }
      if (stop === -1) {
        at = text.length;
        continue;
      }
      const body = text.slice(at + 2, stop);
      if (body.startsWith('8;')) {
        // `8;params;uri`: the uri is everything after the second semicolon
        link = body.slice(body.indexOf(';', 2) + 1);
      }
      at = after;
      continue;
    }
    const char = String.fromCodePoint(text.codePointAt(at));
    at += char.length;
    drawn.push({
      char,
      style: `${[...state.flags].sort().join(',')}|${state.fg}|${state.bg}`,
      link,
    });
  }
  return drawn;
}

/**
 * A string that two renderings share exactly when a terminal would draw them
 * the same: the same characters, each with the same attributes and link.
 *
 * @param {string} text
 * @returns {string}
 */
export function appearance(text) {
  return draw(text)
    .map(({ char, style, link }) => `${char}\u0001${style}\u0001${link}`)
    .join('\u0002');
}

/**
 * The characters that are drawn, with no styling: what `strip()` ought to give
 * for a well-formed string.
 *
 * @param {string} text
 * @returns {string}
 */
export function visible(text) {
  return draw(text)
    .map(({ char }) => char)
    .join('');
}
