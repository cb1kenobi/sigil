/**
 * A parser for what a program writes to a terminal: text, control characters and
 * escape sequences, framed and handed on.
 *
 * It follows Paul Williams' state diagram for DEC-compatible terminals
 * (vt100.net/emu/dec_ansi_parser), which is the one every emulator since has
 * been written against, and it knows nothing about a screen. Everything it
 * recognizes is given to a {@link ParserHandler}, so a test can feed it recorded
 * bytes and read back what it saw without a grid in the way.
 *
 * It reads **characters**, not bytes: the caller has decoded UTF-8 already, which
 * is what lets a two-byte character split across two reads be somebody else's
 * problem. A surrogate pair split across two calls is the one split this does
 * handle, since a string can end between the halves.
 *
 * ```js
 * const parser = createParser({
 *   print: (text) => console.log('text', text),
 *   csi: (seq) => console.log('csi', seq.marker + seq.final, seq.params),
 * });
 * parser.write('hello \x1b[1;31mworld\x1b[0m');
 * ```
 */

/**
 * One parameter of a CSI: its value and, when written with colons, its
 * sub-parameters. An omitted one is `-1`, which is what lets `38:2::255:0:0`
 * keep the empty colour-space slot where it was written.
 */
export type Param = readonly number[];

/** A control sequence introducer, framed. */
export interface CsiSequence {
  /** The last character, which names the function. */
  readonly final: string;
  /** Characters from `0x20` to `0x2f` between the parameters and the final. */
  readonly intermediates: string;
  /** `?`, `>`, `<` or `=` when the sequence opens with one, and `''` otherwise. */
  readonly marker: string;
  /** The parameters in order. `[]` for none written, which is not the same as `[[-1]]`. */
  readonly params: readonly Param[];
}

/** What the parser hands on, one method per kind of thing it recognizes. */
export interface ParserHandler {
  /** A CSI: `ESC [ ... final`. */
  csi?(sequence: CsiSequence): void;
  /** A C0 control character that is not `ESC`: `\n`, `\r`, `\b`, `BEL`... */
  control?(code: number): void;
  /** `ESC intermediates final`, which is everything that is not a CSI or a string. */
  escape?(intermediates: string, final: string): void;
  /** An OSC string, without its introducer and terminator: `8;;https://...`. */
  osc?(data: string): void;
  /** A run of printable characters, in the order written. */
  print?(text: string): void;
}

/** What one `write()` is for: the parser and nothing else. */
export interface Parser {
  /** Drops what is half read and goes back to plain text. */
  reset(): void;
  /**
   * Reads characters.
   *
   * @param text - What the program wrote, decoded.
   */
  write(text: string): void;
}

/**
 * The longest OSC string kept.
 *
 * A string that never ends is a program's bug or somebody's attack, and either
 * way the cost of keeping all of it is memory. The one OSC that is routinely long
 * is a hyperlink's URL, and 8 KiB is the length browsers and most tools stop at.
 * What goes over is thrown away whole rather than cut, because half a URL is a
 * link to somewhere nobody wrote.
 */
export const MAX_OSC = 8192;

/** The most parameters kept. Past it a sequence is read as the first 32. */
const MAX_PARAMS = 32;

/** The most sub-parameters one parameter keeps, and intermediate characters one sequence does. */
const MAX_PARTS = 32;

/** A parameter's ceiling, which is what xterm clamps to and what keeps the sum finite. */
const MAX_PARAM = 65535;

const enum State {
  Ground,
  Escape,
  EscapeIntermediate,
  CsiEntry,
  CsiParam,
  CsiIntermediate,
  CsiIgnore,
  Osc,
  /** A DCS, APC, PM or SOS string: swallowed until its terminator, never read. */
  Ignored,
}

/**
 * The same text in a string of its own. V8 and JavaScriptCore keep a whole
 * string alive for as long as a slice of it is, and the `utf16le` round trip
 * keeps a lone surrogate.
 */
export const ownCopy = (text: string): string => Buffer.from(text, 'utf16le').toString('utf16le');

const ESC = 0x1b;
const CAN = 0x18;
const SUB = 0x1a;
const BEL = 0x07;

/**
 * Creates a parser.
 *
 * @param handler - What to call for each thing found. Every method is optional.
 * @returns The parser.
 */
export function createParser(handler: ParserHandler): Parser {
  let state: State = State.Ground;
  /**
   * The kind of string an `ESC` interrupted. A `\` next is its terminator, and
   * anything else abandons it.
   */
  let interrupted: 'ignored' | 'osc' | undefined;
  let marker = '';
  let intermediates = '';
  let params: number[][] = [];
  let group: number[] = [];
  let value = -1;
  let osc = '';
  let oscTooLong = false;
  /** A high surrogate a previous write ended on. */
  let carry = '';

  const clearSequence = (): void => {
    marker = '';
    intermediates = '';
    params = [];
    group = [];
    value = -1;
  };

  const endParam = (): void => {
    if (group.length < MAX_PARTS) {
      group.push(value);
    }
    value = -1;
  };

  const endGroup = (): void => {
    endParam();
    if (params.length < MAX_PARAMS) {
      params.push(group);
    }
    group = [];
  };

  const dispatchCsi = (final: string): void => {
    // a sequence with nothing written has no parameters, and one with only a
    // separator has two empty ones: `ESC [ m` and `ESC [ ; m` are different
    // questions to a handler that defaults a missing parameter
    if (params.length > 0 || group.length > 0 || value !== -1) {
      endGroup();
    }
    const sequence = { final, intermediates, marker, params };
    // ground before the handler, here and for an OSC: a listener under it may write back in
    clearSequence();
    state = State.Ground;
    handler.csi?.(sequence);
  };

  const dispatchOsc = (): void => {
    const data = oscTooLong ? undefined : osc;
    osc = '';
    oscTooLong = false;
    state = State.Ground;
    if (data !== undefined) {
      handler.osc?.(data);
    }
  };

  const reset = (): void => {
    state = State.Ground;
    interrupted = undefined;
    clearSequence();
    osc = '';
    oscTooLong = false;
    carry = '';
  };

  /** One character that is not printable text, in whatever state the parser is in. */
  const step = (code: number, ch: string): void => {
    // CAN and SUB abandon whatever was being read, in every state
    if (code === CAN || code === SUB) {
      reset();
      return;
    }

    switch (state) {
      case State.Ground: {
        if (code === ESC) {
          state = State.Escape;
          clearSequence();
        } else if (code < 0x20) {
          handler.control?.(code);
        }
        // DEL and the C1 range are dropped: in UTF-8, U+0080 to U+009F are
        // characters, and treating U+009B as a CSI would let text that merely
        // contains one steer a screen, which is what a C1 in text always was
        return;
      }
      case State.Escape:
      case State.EscapeIntermediate: {
        const closing = interrupted;
        interrupted = undefined;
        if (closing !== undefined && code === 0x5c) {
          // ESC \ is ST: it ends a string and is nothing else
          state = State.Ground;
          if (closing === 'osc') {
            dispatchOsc();
          }
        } else if (code === ESC) {
          // ESC ESC is one ESC, the second starting the sequence
          intermediates = '';
          state = State.Escape;
        } else if (code < 0x20) {
          handler.control?.(code);
        } else if (code <= 0x2f) {
          if (intermediates.length < MAX_PARTS) {
            intermediates += ch;
          }
          state = State.EscapeIntermediate;
        } else if (code === 0x5b && state === State.Escape) {
          clearSequence();
          state = State.CsiEntry;
        } else if (code === 0x5d && state === State.Escape) {
          osc = '';
          oscTooLong = false;
          state = State.Osc;
        } else if (
          state === State.Escape &&
          (code === 0x50 || code === 0x58 || code === 0x5e || code === 0x5f)
        ) {
          // DCS, SOS, PM and APC. Nothing here answers them, and keeping a
          // payload would be memory spent on something nobody reads
          state = State.Ignored;
        } else if (code >= 0x30 && code <= 0x7e) {
          const found = intermediates;
          intermediates = '';
          state = State.Ground;
          handler.escape?.(found, ch);
        }
        // DEL is ignored wherever it falls
        return;
      }
      case State.CsiEntry:
      case State.CsiParam:
      case State.CsiIntermediate:
      case State.CsiIgnore: {
        if (code === ESC) {
          state = State.Escape;
          intermediates = '';
        } else if (code < 0x20) {
          // a control character inside a sequence takes effect and the sequence
          // goes on, which is how `ESC [ 5 \n A` moves down a line and then up five
          handler.control?.(code);
        } else if (code >= 0x30 && code <= 0x39) {
          if (state === State.CsiIntermediate || state === State.CsiIgnore) {
            state = State.CsiIgnore;
          } else {
            state = State.CsiParam;
            value = Math.min((value < 0 ? 0 : value) * 10 + (code - 0x30), MAX_PARAM);
          }
        } else if (code === 0x3b || code === 0x3a) {
          if (state === State.CsiIntermediate || state === State.CsiIgnore) {
            state = State.CsiIgnore;
          } else {
            state = State.CsiParam;
            if (code === 0x3b) {
              endGroup();
            } else {
              endParam();
            }
          }
        } else if (code >= 0x3c && code <= 0x3f) {
          // a private marker is only a marker as the first thing after the `[`
          if (state === State.CsiEntry) {
            marker = ch;
            state = State.CsiParam;
          } else {
            state = State.CsiIgnore;
          }
        } else if (code >= 0x20 && code <= 0x2f) {
          if (state !== State.CsiIgnore) {
            if (intermediates.length < MAX_PARTS) {
              intermediates += ch;
            }
            state = State.CsiIntermediate;
          }
        } else if (code >= 0x40 && code <= 0x7e) {
          if (state === State.CsiIgnore) {
            clearSequence();
            state = State.Ground;
          } else {
            dispatchCsi(ch);
          }
        }
        // DEL falls through to nothing
        return;
      }
      case State.Osc: {
        if (code === BEL) {
          dispatchOsc();
        } else if (code === ESC) {
          // either the ST that ends it or the start of something else, and the
          // next character says which
          interrupted = 'osc';
          intermediates = '';
          state = State.Escape;
        }
        // the string's own characters never get here: `write()` takes them a run at a time
        return;
      }
      case State.Ignored: {
        if (code === ESC) {
          interrupted = 'ignored';
          intermediates = '';
          state = State.Escape;
        }
        return;
      }
    }
  };

  const write = (input: string): void => {
    const text = carry === '' ? input : carry + input;
    carry = '';
    const end = text.length;
    let i = 0;

    while (i < end) {
      const code = text.charCodeAt(i);

      if (state === State.Ground && code >= 0x20 && !(code >= 0x7f && code <= 0x9f)) {
        // a run of text, found and handed on whole: the common case, and the one
        // worth not spending a call per character on
        let j = i + 1;
        while (j < end) {
          const next = text.charCodeAt(j);
          if (next < 0x20 || (next >= 0x7f && next <= 0x9f)) {
            break;
          }
          j++;
        }
        // a high surrogate at the very end is half a character: kept for the
        // next write rather than printed as half of one
        let stop = j;
        if (stop === end) {
          const last = text.charCodeAt(stop - 1);
          if (last >= 0xd800 && last <= 0xdbff) {
            carry = text[stop - 1] as string;
            stop--;
          }
        }
        if (stop > i) {
          handler.print?.(text.slice(i, stop));
        }
        i = j;
        continue;
      }

      if (state === State.Osc && code >= 0x20) {
        // a run of a string's characters, taken in one step: every one that ends
        // or abandons it is below 0x20, and a link's target is thousands long
        let j = i + 1;
        while (j < end && text.charCodeAt(j) >= 0x20) {
          j++;
        }
        if (!oscTooLong) {
          if (osc.length + (j - i) > MAX_OSC) {
            oscTooLong = true;
            osc = '';
          } else {
            // a copy, or a string kept, abandoned or still open holds the whole write
            osc += ownCopy(text.slice(i, j));
          }
        }
        i = j;
        continue;
      }

      step(code, text[i] as string);
      i++;
    }
  };

  return { reset, write };
}
