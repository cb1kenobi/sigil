import { codes, CSI, ESC, sgr, type StyleName } from './codes.js';
import { type ColorLevel } from './color-support.js';
import { hexChannels } from './hex.js';
import { primed } from './prime.js';
import { nearestPaletteIndex, paletteRgb } from './quantize.js';
import { isTwoByte } from './two-byte.js';

/**
 * One style in a chain: the sequence that turns it on, and the SGR parameter
 * that turns it off.
 *
 * `open` is a function for the colors whose rendering depends on the level --
 * a truecolor request has to come out as a 256-color or a 16-color sequence on
 * a terminal that cannot do better -- and the level is read when the text is
 * rendered, not when the chain was built, so setting the level after building a
 * styler still changes what that styler writes. It has to be a function of the
 * level and nothing else: what it returns is kept for as long as the level
 * stays the same.
 *
 * `close` is the parameter rather than the whole sequence because the text
 * being styled is searched for it: a style has to be reopened after a sequence
 * that turned it off, and one sequence may carry several parameters at once.
 */
interface Part {
  close: number;
  open: string | ((level: ColorLevel) => string);
}

const Parts: unique symbol = Symbol('sigil.ansi.parts');
const Level: unique symbol = Symbol('sigil.ansi.level');

/**
 * A callable style. Every style name is also a property that returns another
 * one with that style added, so `ansi.bold.red` is a styler and
 * `ansi.bold.red('x')` is the styled text.
 */
export interface Styler {
  (...text: unknown[]): string;

  /** The 256-color palette, by index. */
  ansi256(code: number): Styler;
  /** The 256-color palette as a background, by index. */
  bgAnsi256(code: number): Styler;
  /** A background color from a hex string, with or without the `#`. */
  bgHex(hex: string): Styler;
  /** A background color from 8-bit channel values. */
  bgRgb(red: number, green: number, blue: number): Styler;
  /** A foreground color from a hex string, with or without the `#`. */
  hex(hex: string): Styler;
  /** A foreground color from 8-bit channel values. */
  rgb(red: number, green: number, blue: number): Styler;
}

/**
 * Every style name as a property that is itself a styler, which is what lets `ansi.bold.red()`
 * chain.
 */
export type Styles = { readonly [K in StyleName]: Styler };

export interface Styler extends Styles {}

interface InternalStyler extends Styler {
  [Level]: () => ColorLevel;
  [Parts]: Part[];
}

/**
 * The shared prototype every styler inherits, so the fifty-odd style getters
 * are defined once rather than on each link of every chain.
 */
const proto = Object.create(Function.prototype) as InternalStyler;

for (const name of Object.keys(codes) as StyleName[]) {
  const [open, close] = codes[name];
  const part: Part = { close, open: sgr(open) };

  Object.defineProperty(proto, name, {
    configurable: true,
    get(this: InternalStyler) {
      const styler = chain(this, part);
      // the answer is the same every time this styler is asked, so it is kept
      // on the styler itself: the next read is a plain property load instead of
      // a getter call, and it is also the cache `chain()` documents
      // a frozen or sealed styler cannot take one, and it never needed to: the
      // answer is just not kept
      if (Object.isExtensible(this)) {
        Object.defineProperty(this, name, { configurable: true, value: styler });
      }
      return styler;
    },
  });
}

Object.defineProperties(proto, {
  ansi256: method(function (this: InternalStyler, code: number) {
    const n = assertByte(code, 'color code');
    return extend(this, {
      close: 39,
      open: (level) => (level >= 2 ? sgr(`38;5;${n}`) : sgr(rgbToBasic(...paletteRgb(n), false))),
    });
  }),
  bgAnsi256: method(function (this: InternalStyler, code: number) {
    const n = assertByte(code, 'color code');
    return extend(this, {
      close: 49,
      open: (level) => (level >= 2 ? sgr(`48;5;${n}`) : sgr(rgbToBasic(...paletteRgb(n), true))),
    });
  }),
  bgHex: method(function (this: InternalStyler, hex: string) {
    const [r, g, b] = hexToRgb(hex);
    return this.bgRgb(r, g, b);
  }),
  bgRgb: method(function (this: InternalStyler, red: number, green: number, blue: number) {
    return rgbChain(this, red, green, blue, true);
  }),
  hex: method(function (this: InternalStyler, hex: string) {
    const [r, g, b] = hexToRgb(hex);
    return this.rgb(r, g, b);
  }),
  rgb: method(function (this: InternalStyler, red: number, green: number, blue: number) {
    return rgbChain(this, red, green, blue, false);
  }),
});

/**
 * A non-enumerable, writable property descriptor, matching what a method
 * declared in a class body would get.
 *
 * @param value - The function to describe.
 * @returns The descriptor.
 */
function method(value: (...args: never[]) => unknown): PropertyDescriptor {
  return { configurable: true, value, writable: true };
}

/**
 * Builds a root styler, which adds no styles of its own -- `ansi('x')` is
 * `'x'` -- and is the head of every chain built from it.
 *
 * @param level - Reads the level to render at. Called per render, so changing a
 * root's level also changes the chains already built from it.
 * @returns The styler.
 */
export function createStyler(level: () => ColorLevel): Styler {
  return build(level, []);
}

/**
 * Builds a styler from a list of parts.
 *
 * What a render needs from the parts -- every sequence written out, and what
 * each close code reopens -- depends only on the level, so it is worked out
 * once per level and kept in the closure: a styler asked for the same level
 * again, which is nearly every call, does none of that work.
 *
 * @param level - Reads the level to render at.
 * @param parts - The styles to apply, outermost first.
 * @returns The styler.
 */
function build(level: () => ColorLevel, parts: Part[]): Styler {
  let plan: Plan | undefined;

  const styler = ((...args: unknown[]): string => {
    // the level is read before the arguments are turned into text, as it always
    // was: a `toString()` that changes it is answered at the level it found
    const at = level();
    const text = args.length === 1 ? String(args[0]) : joinArguments(args);

    if (at === 0 || parts.length === 0 || text === '') {
      return text;
    }

    if (plan?.level !== at) {
      plan = planFor(at, parts);
    }
    return render(plan, parts, text);
  }) as InternalStyler;

  Object.setPrototypeOf(styler, proto);
  styler[Level] = level;
  styler[Parts] = parts;
  return styler;
}

/**
 * What a call with no single argument writes: the arguments joined with a
 * space, as `console.log` does.
 *
 * @param args - The arguments.
 * @returns The text.
 */
function joinArguments(args: unknown[]): string {
  let text = '';
  for (let i = 0; i < args.length; i++) {
    text += (i > 0 ? ' ' : '') + String(args[i]);
  }
  return text;
}

/**
 * Extends a styler with one named style, reusing the styler already built for
 * that name. Chains are read repeatedly -- a help screen asks for
 * `ansi.bold.cyan` once per command -- and without the cache every read walks a
 * getter and allocates. The cache is the getter's own: it defines the answer on
 * the styler it was asked of, so a name is built at most once per chain and
 * every later read is an ordinary property.
 *
 * Only the named styles are cached, and only once each per chain: a style
 * already in the chain is already in effect, so `ansi.bold.bold` is `ansi.bold`
 * rather than a second entry. What is retained is one styler per distinct chain
 * the program spells out, which is bounded by the program. A cache keyed on a
 * color would be bounded by that color's input instead, and a process cycling
 * through a gradient would grow an entry per frame forever; `extend()` builds
 * those fresh.
 *
 * @param parent - The styler being extended.
 * @param part - The style to add.
 * @returns The extended styler.
 */
function chain(parent: InternalStyler, part: Part): Styler {
  return parent[Parts].includes(part) ? parent : extend(parent, part);
}

/**
 * Extends a styler with one part, without caching it.
 *
 * @param parent - The styler being extended.
 * @param part - The style to add.
 * @returns The extended styler.
 */
function extend(parent: InternalStyler, part: Part): Styler {
  const parts = parent[Parts];
  return build(parent[Level], parts.length === 0 ? [part] : [...parts, part]);
}

/**
 * Adds a 24-bit color, downsampled to whatever the level can render.
 *
 * @param parent - The styler being extended.
 * @param red - The red channel, 0-255.
 * @param green - The green channel, 0-255.
 * @param blue - The blue channel, 0-255.
 * @param background - Whether the color is a background.
 * @returns The extended styler.
 */
function rgbChain(
  parent: InternalStyler,
  red: number,
  green: number,
  blue: number,
  background: boolean
): Styler {
  const r = assertByte(red, 'red');
  const g = assertByte(green, 'green');
  const b = assertByte(blue, 'blue');
  const prefix = background ? 48 : 38;

  return extend(parent, {
    close: background ? 49 : 39,
    open: (level) => {
      if (level >= 3) {
        return sgr(`${prefix};2;${r};${g};${b}`);
      }
      if (level === 2) {
        return sgr(`${prefix};5;${nearestPaletteIndex(r, g, b, 2)}`);
      }
      return sgr(rgbToBasic(r, g, b, background));
    },
  });
}

/**
 * What a chain writes at one level, worked out once and kept.
 *
 * The open and close sequences are the same for every call at a level, and so
 * is which part a close code belongs to, so none of it is rebuilt per call.
 */
interface Plan {
  /** The level this was worked out for. */
  level: ColorLevel;
  /** Every part's open sequence, outermost first, written end to end. */
  open: string;
  /** Every part's close sequence, innermost first, written end to end. */
  close: string;
  /**
   * What reopening needs, which text with no sequence in it never asks for and
   * so is worked out on the first text that does.
   */
  reopen: Reopen | undefined;
}

/** What it takes to reopen a chain's parts after a sequence in the text closed some. */
interface Reopen {
  /** Each part's open sequence, outermost first. */
  opens: string[];
  /** Each part's close code, as an index into `closes`. */
  bits: number[];
  /** The distinct close codes in the chain; the one at `k` is bit `k` of a mask. */
  closes: number[];
}

/**
 * Works out what a chain writes at one level.
 *
 * @param level - The level to render at.
 * @param parts - The styles to apply, outermost first.
 * @returns The plan.
 */
function planFor(level: ColorLevel, parts: Part[]): Plan {
  let open = '';
  let close = '';

  for (const part of parts) {
    open += typeof part.open === 'string' ? part.open : part.open(level);
    close = sgr(part.close) + close;
  }

  return { close, level, open, reopen: undefined };
}

/**
 * Works out what reopening a chain takes, for the level a plan is for.
 *
 * @param level - The level to render at.
 * @param parts - The styles to apply, outermost first.
 * @returns What reopening takes.
 */
function reopenFor(level: ColorLevel, parts: Part[]): Reopen {
  const reopen: Reopen = { bits: [], closes: [], opens: [] };

  for (const part of parts) {
    let bit = reopen.closes.indexOf(part.close);
    if (bit === -1) {
      bit = reopen.closes.push(part.close) - 1;
    }
    reopen.opens.push(typeof part.open === 'string' ? part.open : part.open(level));
    reopen.bits.push(bit);
  }

  return reopen;
}

/**
 * Whether text holds anything `render()` has to do something about: an `ESC`, a
 * `CSI` or a newline. One scan with a character class, where asking for each
 * in turn is three, and the text with none of them is the common one.
 */
const needsWork = /* @__PURE__ */ primed(new RegExp(`[${ESC}${CSI}\\n]`));

/**
 * `needsWork` for a long string stored two bytes a character, where the class is
 * scanned a character at a time and each `includes()` is not: the same three
 * characters, asked one at a time.
 *
 * @param text - The text.
 * @returns Whether it holds an `ESC`, a `CSI` or a newline.
 */
function holdsWork(text: string): boolean {
  return text.includes(ESC) || text.includes(CSI) || text.includes('\n');
}

/**
 * Wraps text in a chain's sequences.
 *
 * Two details beyond the obvious concatenation, both of which only show up in
 * composed output:
 *
 * - The text may already carry sequences that turn this chain's own styles back
 *   off. Close codes are shared -- bold and dim both close with 22, every
 *   foreground with 39 -- and a reset closes everything, so an inner style that
 *   ended would leave the outer one off for the rest of the line. Every
 *   sequence in the text is read for what it turns off, and whatever it turned
 *   off is opened again after it.
 * - A style left open across a newline bleeds into whatever the terminal draws
 *   at the start of the next line, which for a background color means the
 *   margin. Each line closes and reopens instead. This runs after the pass
 *   above, so the closes it inserts are not themselves read as the inner text
 *   ending a style.
 *
 * Text with neither -- the usual case -- costs one scan and two concatenations.
 *
 * @param plan - What the chain writes.
 * @param parts - The styles to apply, outermost first.
 * @param text - What to style, already joined.
 * @returns The styled text.
 */
function render(plan: Plan, parts: Part[], text: string): string {
  if (isTwoByte(text) ? holdsWork(text) : needsWork.test(text)) {
    const esc = text.indexOf(ESC);
    const csi = text.indexOf(CSI);

    if (esc !== -1 || csi !== -1) {
      text = reopenAll(text, plan, parts, esc, csi);
    }

    if (text.includes('\n')) {
      text = breakLines(text, plan);
    }
  }

  return plan.open + text + plan.close;
}

/**
 * Closes and reopens the chain around every line break, `\r\n` as one.
 *
 * @param text - The text, with at least one `\n` in it.
 * @param plan - What the chain writes.
 * @returns The text with every break wrapped.
 */
function breakLines(text: string, plan: Plan): string {
  let out = '';
  let last = 0;

  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', last)) {
    const crlf = at > last && text.charCodeAt(at - 1) === 0x0d;
    out += text.slice(last, crlf ? at - 1 : at) + plan.close + (crlf ? '\r\n' : '\n') + plan.open;
    last = at + 1;
  }

  return out + text.slice(last);
}

/** The attributes that take a color rather than being one. */
function isExtendable(value: number): boolean {
  return value === 38 || value === 48 || value === 58;
}

/**
 * Reopens whatever every SGR sequence in the styled text turned off.
 *
 * A sequence is `ESC [` or the single-byte `CSI`, then digits, `;` and `:`,
 * then `m`; anything else that starts with either is not one and is left
 * alone, which is what the pattern this replaced matched. It is found with
 * `indexOf()` and read a character at a time rather than through a regular
 * expression and a callback, because the text between sequences is not looked
 * at and the sequence is not turned into an array of strings to be read.
 *
 * The parameters are read rather than the whole sequence compared, because
 * everything that matters here has more than one spelling: `ESC[0m`, `ESC[m`,
 * `ESC[00m`, and `ESC[0;31m` are all resets, and `ESC[39;1m` turns a foreground
 * off in passing. A sub-parameter -- the `3` of `ESC[4:3m` -- is not a
 * parameter of its own, so only the part before the colon is read, and a
 * parameter that has nothing before its colon is `0`.
 *
 * Only the parameters that are attributes are read, with the channels of an
 * extended color dropped. In the semicolon form `38`, `48`, and `58` spread one
 * color over the parameters that follow, and reading those as attributes of
 * their own is what made a color turn a style back on over itself:
 * `38;2;255;0;0` carries a `0` and was taken for a reset, so the whole outer
 * chain reopened on top of the red and the text came out blue, and `38;5;39`
 * carries the foreground's own close code and reopened the outer foreground the
 * same way. The colon form -- `38:2:255:0:0` -- is one parameter already, so
 * there is nothing after it belonging to the color and nothing to skip.
 * Skipping anyway swallowed whatever followed: `ESC[38:2:255:0:0;39m` lost its
 * `39` and left the outer style closed.
 *
 * How many parameters a color spends in the semicolon form, counting itself and
 * the mode: `38;5;n` is a palette index and takes three. A color takes five as
 * everything emits it -- `38;2;r;g;b` -- and six as ITU T.416 actually
 * specifies it, with a color space identifier between the mode and the
 * channels: `38;2;;r;g;b`. The longer form has to be counted for the reason the
 * skip exists at all -- read as five it leaves the blue channel to be read as an
 * attribute of its own, and a blue of `0` is a reset, so `ansi.blue(foreign)`
 * reopened blue over a red that came in written the long way.
 *
 * An *empty* color space is the only one that can be told apart, because a
 * non-empty one is exactly as plausible a red channel, and five is what every
 * emitter writes -- this module's own output included. So `38;2;1;255;0;0` is
 * read as a color and a trailing attribute rather than as T.416's color space
 * `1`. A mode that is neither `5` nor `2` is malformed, and the rest of the
 * sequence is the only safe reading -- the alternative leaves its tail to be
 * read as attributes, which is the bug this is fixing.
 *
 * `src/wrap/sgr-state.ts` models the same thing for the same reason; the two are
 * small enough, and far enough apart, to say it twice rather than share a module
 * across the styler and the wrapper.
 *
 * A reset reopens the whole chain. Anything else reopens the parts whose close
 * code it carried, outermost first, so the innermost style is opened last and is
 * the one left in effect.
 *
 * @param text - The text, with at least one `ESC` or `CSI` in it.
 * @param plan - What the chain writes.
 * @param parts - The styles to apply, outermost first.
 * @param esc - Where the first `ESC` is, or `-1`.
 * @param csi - Where the first `CSI` is, or `-1`.
 * @returns The text with every sequence followed by whatever it turned off.
 */
function reopenAll(text: string, plan: Plan, parts: Part[], esc: number, csi: number): string {
  const { bits, closes, opens } = (plan.reopen ??= reopenFor(plan.level, parts));
  let out = '';
  let last = 0;

  while (esc !== -1 || csi !== -1) {
    const isEsc = csi === -1 || (esc !== -1 && esc < csi);
    const start = isEsc ? esc : csi;
    let at = isEsc ? start + 2 : start + 1;
    let end = -1;
    let reset = false;
    let mask = 0;

    if (!isEsc || text.charCodeAt(start + 1) === 0x5b) {
      // the parameters, one at a time. `state` says what the next one is:
      // 0 an attribute, 1 the mode of an extended color, 2 the first channel
      // or the color space, and `skip` how many more to leave alone
      let state = 0;
      let skip = 0;
      let value = 0;
      let colon = false;
      let length = 0;

      for (; ; at++) {
        const c = at < text.length ? text.charCodeAt(at) : -1;

        if (c >= 0x30 && c <= 0x39) {
          if (!colon) {
            value = value * 10 + (c - 0x30);
          }
          length++;
          continue;
        }
        if (c === 0x3a) {
          colon = true;
          length++;
          continue;
        }
        if (c !== 0x3b && c !== 0x6d) {
          // not a sequence after all
          break;
        }

        // the parameter that just ended
        if (skip > 0) {
          skip--;
        } else if (state === 1) {
          if (value === 5) {
            skip = 1;
            state = 0;
          } else if (value === 2) {
            state = 2;
          } else {
            skip = Infinity;
            state = 0;
          }
        } else if (state === 2) {
          skip = length === 0 ? 3 : 2;
          state = 0;
        } else if (value === 0) {
          reset = true;
        } else {
          for (let k = 0; k < closes.length; k++) {
            if (closes[k] === value) {
              mask |= 1 << k;
            }
          }
          if (isExtendable(value) && !colon) {
            state = 1;
          }
        }

        value = 0;
        colon = false;
        length = 0;

        if (c === 0x6d) {
          end = at + 1;
          break;
        }
      }
    }

    // where to look next: past the sequence if there was one, else past its first character
    const from = end === -1 ? start + 1 : end;
    if (isEsc) {
      esc = text.indexOf(ESC, from);
    } else {
      csi = text.indexOf(CSI, from);
    }

    if (end === -1) {
      continue;
    }

    // the other kind cannot start inside a sequence, but the one just found may
    // have been read past
    if (esc !== -1 && esc < end) {
      esc = text.indexOf(ESC, end);
    }
    if (csi !== -1 && csi < end) {
      csi = text.indexOf(CSI, end);
    }

    // a reset, or a sequence that carried a close code, is followed by whatever
    // it turned off
    if (reset) {
      out += text.slice(last, end) + plan.open;
      last = end;
    } else if (mask !== 0) {
      let reopened = '';
      for (let k = 0; k < opens.length; k++) {
        if ((mask & (1 << bits[k])) !== 0) {
          reopened += opens[k];
        }
      }
      out += text.slice(last, end) + reopened;
      last = end;
    }
  }

  return last === 0 ? text : out + text.slice(last);
}

/**
 * Parses `#rgb`, `#rrggbb`, and the same two without the `#`.
 *
 * @param hex - The hex color.
 * @returns The channel values.
 */
function hexToRgb(hex: string): [number, number, number] {
  // the `#` is optional here and nothing is trimmed, which is this caller's own
  // rule -- `hexChannels()` reads the digits and nothing else
  const text = String(hex);
  const channels = hexChannels(text.startsWith('#') ? text.slice(1) : text);

  if (!channels) {
    throw new Error(`Invalid hex color "${hex}"`);
  }

  return channels;
}

/**
 * The nearest of the basic 16, as an SGR parameter.
 *
 * The match is `nearestPaletteIndex()`'s, which `style/degrade.ts` asks as well,
 * so `ansi.rgb()` and a declared color draw the same on one terminal.
 *
 * @param red - The red channel, 0-255.
 * @param green - The green channel, 0-255.
 * @param blue - The blue channel, 0-255.
 * @param background - Whether the color is a background.
 * @returns The SGR parameter.
 */
function rgbToBasic(red: number, green: number, blue: number, background: boolean): number {
  const nearest = nearestPaletteIndex(red, green, blue, 1);
  const offset = background ? 10 : 0;
  return nearest < 8 ? 30 + nearest + offset : 90 + (nearest - 8) + offset;
}

/**
 * Validates a channel or palette index.
 *
 * A color quietly rendering as something else is worse than a thrown error:
 * the sequence still writes, so the only symptom is the wrong color in a
 * terminal somebody else is looking at.
 *
 * @param value - The value to check.
 * @param what - What the value is, for the error message.
 * @returns The value.
 */
function assertByte(value: number, what: string): number {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new Error(`Invalid ${what} "${value}"; expected an integer between 0 and 255`);
  }
  return value;
}
