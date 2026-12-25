/**
 * Reading markdown: the subset `markdown()` draws, parsed into blocks and runs.
 *
 * ```js
 * import { parseMarkdown } from '@ttylabs/sigil/components/markdown-parse';
 *
 * parseMarkdown('# Title\n\nSome *words*.');
 * // [{ type: 'heading', level: 1, children: [...] }, { type: 'paragraph', ... }]
 * ```
 *
 * Written here because the runtime takes no dependency, and so scoped on purpose:
 * CommonMark in full is not the target. What is read is what a README, a
 * changelog entry and `sigil reference`'s pages are made of -- ATX and setext
 * headings, paragraphs, emphasis and strong emphasis, code spans, fenced and
 * indented code, bulleted and numbered lists that nest, block quotes, thematic
 * breaks, inline, reference and autolinks, images, hard breaks, backslash
 * escapes and a handful of entities -- and four of GitHub's extensions, since
 * GitHub is where most of those documents are written: pipe tables, task list
 * items, `~~strikethrough~~` and footnotes.
 *
 * Everything else is **text, as written**. Raw HTML and a bare URL are not parsed
 * and are not dropped either: a construct this does not know is shown to the
 * reader the way its author typed it, which is what the source looks like and
 * loses nothing. The one thing taken out is a
 * YAML front matter block at the very top -- one that opens with a key, so that
 * prose between two rules is not mistaken for it -- which is data for a site
 * generator rather than prose, and read as CommonMark it would be a thematic
 * break and a setext heading made of its own keys.
 *
 * Where the subset is simplified, it is simplified the same way every time: a
 * link reference definition is one line; a tab is expanded to the next stop of
 * four before anything is read; and a list is loose when a blank line sits
 * between its items or between the blocks of one item.
 */

/** How a table column lines its cells up; `undefined` is the reader's default. */
export type MarkdownAlign = 'left' | 'center' | 'right' | undefined;

/** A run of inline content: what a paragraph, a heading and a cell are made of. */
export type MarkdownInline =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'code'; readonly text: string }
  | { readonly type: 'emphasis'; readonly children: readonly MarkdownInline[] }
  | { readonly type: 'strong'; readonly children: readonly MarkdownInline[] }
  | {
      readonly type: 'link';
      readonly href: string;
      readonly title?: string;
      readonly children: readonly MarkdownInline[];
    }
  | { readonly type: 'image'; readonly src: string; readonly alt: string; readonly title?: string }
  | { readonly type: 'strikethrough'; readonly children: readonly MarkdownInline[] }
  /** A footnote reference: its label, keyed as a link's is, and the number it is drawn as. */
  | { readonly type: 'footnote'; readonly label: string; readonly index: number }
  | { readonly type: 'break' };

/**
 * A footnote's definition, as the `footnotes` block at the end of a document
 * holds it. `index` is the number its references are drawn with, which is the
 * order the document first refers to each one in.
 */
export interface MarkdownFootnote {
  readonly children: readonly MarkdownBlock[];
  readonly index: number;
  readonly label: string;
}

/** A block: the things a document is a column of. */
export type MarkdownBlock =
  | {
      readonly type: 'heading';
      readonly level: 1 | 2 | 3 | 4 | 5 | 6;
      readonly children: readonly MarkdownInline[];
    }
  | { readonly type: 'paragraph'; readonly children: readonly MarkdownInline[] }
  | { readonly type: 'code'; readonly info: string; readonly text: string }
  | { readonly type: 'quote'; readonly children: readonly MarkdownBlock[] }
  | {
      readonly type: 'list';
      readonly ordered: boolean;
      readonly start: number;
      readonly tight: boolean;
      readonly items: readonly (readonly MarkdownBlock[])[];
      /**
       * Per item, whether its task box is ticked, and `undefined` for an item that
       * is not a task. Present only on a list with at least one task in it.
       */
      readonly checked?: readonly (boolean | undefined)[];
    }
  | {
      readonly type: 'table';
      readonly align: readonly MarkdownAlign[];
      readonly head: readonly (readonly MarkdownInline[])[];
      readonly rows: readonly (readonly (readonly MarkdownInline[])[])[];
    }
  | { readonly type: 'rule' }
  /** The document's footnotes, drawn at its end; never anywhere else. */
  | { readonly type: 'footnotes'; readonly notes: readonly MarkdownFootnote[] };

/** A link reference definition, as `[label]: url "title"` gives it. */
interface Definition {
  href: string;
  title?: string;
}

/**
 * What the block pass collects for the inline one: the link reference
 * definitions, the footnote definitions, and -- filled while inlines are read --
 * the number each footnote is drawn as.
 */
interface Collected {
  readonly links: Map<string, Definition>;
  /** How long the longest of `links`'s labels is, once the block pass has read them all. */
  longest: number;
  readonly notes: Map<string, RawBlock[]>;
  readonly numbers: Map<string, number>;
  /** How many footnote references the inline pass has read, which says whether a block made any. */
  refs: number;
}

/** A block before its inline content has been read. */
type RawBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; raw: string }
  | { type: 'paragraph'; raw: string }
  | { type: 'code'; info: string; text: string }
  | { type: 'quote'; children: RawBlock[] }
  | {
      type: 'list';
      ordered: boolean;
      start: number;
      tight: boolean;
      items: RawBlock[][];
      checked?: (boolean | undefined)[];
    }
  | { type: 'table'; align: MarkdownAlign[]; head: string[]; rows: string[][] }
  | { type: 'rule' };

// Every pattern here that runs to `$` through a `.` is asked only of a line with
// no line separator in it -- see `whole()` -- and none ends in a quantifier that
// can trade characters with the one before it. Either is a pattern that
// backtracks over a long run of spaces once per character of it (SIG-362).
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^( {0,3})([*+-]|(\d{1,9})([.)]))(?=[ \t]|$)( *)(.*)$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
/** A top level YAML mapping key, bare or quoted: what front matter opens with. */
const YAML_KEY = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#]\S*?):(?:\s|$)/;
/** Asked of a row with its trailing white space already taken off. */
const DELIMITER_ROW = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?$/;
const FOOTNOTE = /^ {0,3}\[\^([^\s[\]]+)\]: *(.*)$/;
const TASK = /^\[([ xX])\]\s+(?=\S)/;
const DEFINITION =
  /^ {0,3}\[((?:[^\]\\[]|\\.){1,999})\]:[ \t]*(<[^<>\n]*>|\S+)(?:[ \t]+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?[ \t]*$/;

/** The two line terminators a `.` refuses that splitting on `\n` leaves in a line. */
const SEPARATOR = /[\u2028\u2029]/;

/** White space, as `normalizeLabel()` collapses it. */
const WHITE = /\s/;

/** What ends a link destination that is not in angle brackets. */
const SPACE_OR_CONTROL = /[\s\p{Cc}]/u;

/**
 * How many quotes, list items and footnotes deep a document is read. The
 * renderer is what sets it: `markdown()` runs out of stack at about 420 nested
 * lists, so this leaves room for whatever stack the app is already using.
 */
const MAX_NESTING = 100;

/** How deep a link destination's parentheses nest, which is cmark's limit. */
const MAX_PARENS = 32;

/** The punctuation a backslash may escape, which is ASCII's and nothing else. */
const ESCAPABLE = /[!-/:-@[-`{-~]/;

/** The entities read by name. A numeric one is read whatever it names. */
const ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  copy: '©',
  gt: '>',
  hellip: '…',
  lt: '<',
  mdash: '—',
  nbsp: '\u00A0',
  ndash: '–',
  quot: '"',
  reg: '®',
};

/**
 * Reads markdown into blocks.
 *
 * Never throws on what it is given: there is no malformed markdown, only
 * markdown that means less than its author hoped, and a construct that does not
 * close -- an `*` with no partner, a fence nobody ended -- is read the way
 * CommonMark reads it, as the literal characters or as running to the end.
 *
 * @param source - The document.
 * @returns Its blocks, in order.
 */
export function parseMarkdown(source: string): MarkdownBlock[] {
  if (typeof source !== 'string') {
    throw new TypeError(`Expected markdown source to be a string`);
  }

  const lines = source.replaceAll(/\r\n?/g, '\n').split('\n').map(detab);
  const collected = collection();
  const raw = blocks(withoutFrontMatter(lines), collected).blocks;
  for (const label of collected.links.keys()) {
    collected.longest = Math.max(collected.longest, label.length);
  }

  const document = raw.map((block) => resolve(block, collected));
  const notes = footnotes(collected);
  return notes.length === 0 ? document : [...document, { notes, type: 'footnotes' }];
}

/** An empty set of definitions, and the numbers footnotes are drawn with. */
function collection(): Collected {
  return { links: new Map(), longest: 0, notes: new Map(), numbers: new Map(), refs: 0 };
}

/** Whether any of the lines from `from` up to `to` holds a `[`. */
function hasBracket(lines: readonly string[], from: number, to: number): boolean {
  for (let line = from; line < to; line++) {
    if ((lines[line] as string).includes('[')) {
      return true;
    }
  }
  return false;
}

/**
 * What `blocks()` tells `markdownParser()` about the document's own level: where
 * each construct starts, and what block it made. Asked at depth zero only.
 */
interface Trace {
  /** The line to start reading from, which has to be where a construct starts. */
  readonly from: number;
  /**
   * A construct starts at this line.
   *
   * @param line - Its first line.
   * @returns Where its definitions go, or `undefined` to stop: the rest is known.
   */
  begin(line: number): Collected | undefined;
  /** The construct that began last made this block. */
  emit(block: RawBlock): void;
  /** The construct that began last is a list, and these are its items. */
  listed(list: ListRead): void;
  /** What a list asks as it reads its items. */
  readonly list: ListTrace;
}

/** What `readList()` asks of the earlier read of a document, one item at a time. */
interface ListTrace {
  /**
   * Items that an earlier read already has, for an item that starts at this line.
   *
   * @param line - The line an item starts at.
   * @param ordered - Whether the list is numbered.
   * @param kind - Its bullet, or the `.` or `)` of its numbers.
   * @returns The items, the line the list goes on from after them, and whether
   * it ends there; or `undefined` when the item has to be read.
   */
  take(
    line: number,
    ordered: boolean,
    kind: string
  ): { at: number; ends: boolean; items: ListItem[] } | undefined;
  /** Where the definitions of the item about to be read go. */
  lend(): Collected;
  /** What an item defined, once it has been read. */
  keep(own: Collected): Pick<ListItem, 'links' | 'notes'>;
}

/**
 * One item of a list at the document's own level, with what reading it produced.
 *
 * Reusable on the same terms as a {@link Unit}, and for the same reason: what an
 * item is depends on its own lines and the next one, which decides it ended.
 */
interface ListItem {
  /** What its blocks are, with a task box taken off the front. */
  blocks: RawBlock[];
  /** Whether its lines hold a `[`. */
  bracket: boolean;
  /** Whether its task box is ticked, and `undefined` when it has none. */
  checked: boolean | undefined;
  /** Whether blank lines sit between it and the next item, which makes the list loose. */
  gap: boolean;
  links?: Map<string, Definition>;
  notes?: Map<string, RawBlock[]>;
  /** Whether it refers to a footnote. */
  refs: boolean;
  /** What its blocks were drawn as. */
  resolved: MarkdownBlock[] | undefined;
  /** How many lines it is from its first to the first of the next item, or to what follows the list. */
  span: number;
  /** Whether a blank line sits between two of its blocks, which makes the list loose. */
  spaced: boolean;
}

/** A list as it was read: its items, and what tells whether a later item belongs to it. */
interface ListRead {
  items: ListItem[];
  kind: string;
  ordered: boolean;
}

/**
 * One construct of the document's own level -- a block, or a definition that is
 * not drawn -- with what reading it produced.
 *
 * It is a unit of reuse because nothing carries from one to the next: `blocks()`
 * at the top of a document is a loop whose only state across iterations is
 * `spaced`, which the document ignores, so reading from the first line of any
 * construct gives what reading from the start gives for the rest.
 */
interface Unit {
  /** The block it made, or `undefined` for a definition. */
  block: RawBlock | undefined;
  /** Whether its lines hold a `[`, which is all a link or a footnote reference starts with. */
  bracket: boolean;
  /** A list is read item by item, and these are the items. */
  list: ListRead | undefined;
  /** The link definitions it made, the first of each label. */
  links: Map<string, Definition> | undefined;
  /** The footnote definitions it made. */
  notes: Map<string, RawBlock[]> | undefined;
  /** Whether it refers to a footnote, which is numbered by what the document read before it. */
  refs: boolean;
  /** What its block was drawn as, kept for as long as nothing it was read against has changed. */
  resolved: MarkdownBlock | undefined;
  /** The first line of it, in the lines of the document without its front matter. */
  start: number;
}

/**
 * How far past the line that ends a construct it may have looked: the line after
 * the one that decided where it ended, which a table's header asks for.
 */
const LOOK_AHEAD = 1;

/** Whether two sets of link definitions are the same, which is what a reference is read against. */
function sameLinks(a: Map<string, Definition>, b: Map<string, Definition>): boolean {
  if (a.size !== b.size) {
    return false;
  }
  for (const [label, definition] of a) {
    const other = b.get(label);
    if (other === undefined || other.href !== definition.href || other.title !== definition.title) {
      return false;
    }
  }
  return true;
}

/** Whether two maps hold the same keys. */
function sameKeys(a: Map<string, unknown>, b: Map<string, unknown>): boolean {
  if (a.size !== b.size) {
    return false;
  }
  for (const label of a.keys()) {
    if (!b.has(label)) {
      return false;
    }
  }
  return true;
}

/** The last unit that starts at or before a line, or `-1`. */
function lastStartingBy(units: readonly Unit[], line: number): number {
  let low = 0;
  let high = units.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((units[mid] as Unit).start > line) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }
  return low - 1;
}

/**
 * A parser that remembers the last document, so that the next one is read only
 * where it differs.
 *
 * ```js
 * const parse = markdownParser();
 * parse(before); // read whole
 * parse(after); // the constructs an edit changed, and nothing else
 * ```
 *
 * What it returns is what `parseMarkdown()` returns for the same source, and that
 * is its whole contract: it is a differential test over random edits that says
 * so. The blocks an edit did not touch are the same objects as last time, and
 * the array and what is in it are read-only -- the next call hands back
 * something that shares them.
 *
 * @returns A function from a document to its blocks.
 */
export function markdownParser(): (source: string) => MarkdownBlock[] {
  let source: string | undefined;
  let output: MarkdownBlock[] = [];
  let lines: string[] = [];
  let units: Unit[] = [];
  let links = new Map<string, Definition>();
  let notes = new Map<string, RawBlock[]>();

  return (next) => {
    if (typeof next !== 'string') {
      throw new TypeError(`Expected markdown source to be a string`);
    }
    if (next === source) {
      return output;
    }

    const body = withoutFrontMatter(next.replaceAll(/\r\n?/g, '\n').split('\n').map(detab));

    // what an edit left alone at both ends of the lines
    const room = Math.min(lines.length, body.length);
    let head = 0;
    while (head < room && lines[head] === body[head]) {
      head++;
    }
    let tail = 0;
    while (tail < room - head && lines[lines.length - 1 - tail] === body[body.length - 1 - tail]) {
      tail++;
    }
    const delta = body.length - lines.length;
    const edited = body.length - tail;

    if (head === lines.length && head === body.length) {
      // only the front matter changed
      source = next;
      return output;
    }

    // the first construct an edit could reach: one that ended, and looked as far
    // as it was going to look, before the first line that changed is left alone
    let low = 0;
    let high = units.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((units[mid] as Unit).start >= head - LOOK_AHEAD) {
        high = mid;
      } else {
        low = mid + 1;
      }
    }
    const kept = Math.max(0, low - 1);
    const from = kept === 0 ? 0 : (units[kept] as Unit).start;

    const made: Unit[] = [];
    let open: Unit | undefined;
    // the definitions of the construct, or the list item, being read; one that
    // made none is lent to the next
    let spare = collection();
    let resume = kept;
    let resumed = -1;
    const finish = (end: number): void => {
      if (open === undefined) {
        return;
      }
      if (open.list === undefined) {
        open.bracket = hasBracket(body, open.start, end);
        open.links = spare.links.size > 0 ? spare.links : undefined;
        open.notes = spare.notes.size > 0 ? spare.notes : undefined;
        if (open.links !== undefined || open.notes !== undefined) {
          spare = collection();
        }
      }
    };
    const list: ListTrace = {
      keep(own) {
        if (own.links.size === 0 && own.notes.size === 0) {
          return {};
        }
        spare = collection();
        return {
          links: own.links.size > 0 ? own.links : undefined,
          notes: own.notes.size > 0 ? own.notes : undefined,
        };
      },
      lend: () => spare,
      take(line, ordered, kind) {
        if (line >= edited) {
          // inside what the edit left alone, an item that starts where one did
          // started is the same item, and so is every one after it in its list
          const was = line - delta;
          const at = lastStartingBy(units, was);
          const old = at < 0 ? undefined : (units[at] as Unit).list;
          if (old === undefined || old.kind !== kind || old.ordered !== ordered) {
            return undefined;
          }
          let start = (units[at] as Unit).start;
          for (let item = 0; item < old.items.length && start <= was; item++) {
            if (start === was) {
              const rest = old.items.slice(item);
              const end = rest.reduce((sum, it) => sum + it.span, start);
              return { at: end + delta, ends: true, items: rest };
            }
            start += (old.items[item] as ListItem).span;
          }
          return undefined;
        }

        // a list that starts here, and began here before: the items that ended,
        // and looked as far as they were going to look, before the first line
        // that changed are the same
        const at = lastStartingBy(units, line);
        const unit = at < 0 ? undefined : (units[at] as Unit);
        const old = unit?.list;
        if (
          unit?.start !== line ||
          old === undefined ||
          old.kind !== kind ||
          old.ordered !== ordered
        ) {
          return undefined;
        }
        let reach = line;
        let count = 0;
        while (count < old.items.length) {
          const after = reach + (old.items[count] as ListItem).span;
          if (after + LOOK_AHEAD >= head) {
            break;
          }
          reach = after;
          count++;
        }
        return count === 0
          ? undefined
          : { at: reach, ends: count === old.items.length, items: old.items.slice(0, count) };
      },
    };
    const trace: Trace = {
      begin(line) {
        finish(line);
        if (line >= edited) {
          // a construct that starts where one did started is the same construct: it
          // is read from the same lines
          const was = line - delta;
          while (resume < units.length && (units[resume] as Unit).start < was) {
            resume++;
          }
          if (resume < units.length && (units[resume] as Unit).start === was) {
            resumed = resume;
            open = undefined;
            return undefined;
          }
        }
        open = {
          block: undefined,
          bracket: false,
          links: undefined,
          list: undefined,
          notes: undefined,
          refs: false,
          resolved: undefined,
          start: line,
        };
        made.push(open);
        return spare;
      },
      emit(block) {
        (open as Unit).block = block;
      },
      from,
      list,
      listed(read) {
        (open as Unit).list = read;
      },
    };
    blocks(body, collection(), 0, trace);
    finish(body.length);

    const reused = resumed === -1 ? [] : units.slice(resumed);
    for (const unit of reused) {
      unit.start += delta;
    }
    const all = [...units.slice(0, kept), ...made, ...reused];

    // the definitions of the whole document: the first of each label wins, in the
    // order the document is read in
    const collected = collection();
    const define = (
      defined: { links?: Map<string, Definition>; notes?: Map<string, RawBlock[]> } | undefined
    ): void => {
      if (defined?.links !== undefined) {
        for (const [label, definition] of defined.links) {
          if (!collected.links.has(label)) {
            collected.links.set(label, definition);
          }
        }
      }
      if (defined?.notes !== undefined) {
        for (const [label, raw] of defined.notes) {
          if (!collected.notes.has(label)) {
            collected.notes.set(label, raw);
          }
        }
      }
    };
    for (const unit of all) {
      if (unit.list === undefined) {
        define(unit);
      } else {
        unit.list.items.forEach(define);
      }
    }
    for (const label of collected.links.keys()) {
      collected.longest = Math.max(collected.longest, label.length);
    }
    // a reference is read against the definitions, so what it was read against
    // having changed is what makes one worth reading again
    const stale = !sameLinks(links, collected.links) || !sameKeys(notes, collected.notes);

    const document: MarkdownBlock[] = [];
    for (const unit of all) {
      if (unit.block === undefined) {
        continue;
      }
      if (unit.list !== undefined) {
        let changed = unit.resolved === undefined;
        for (const item of unit.list.items) {
          if (item.resolved === undefined || item.refs || (stale && item.bracket)) {
            const before = collected.refs;
            item.resolved = item.blocks.map((block) => resolve(block, collected));
            item.refs = collected.refs !== before;
            changed = true;
          }
        }
        if (changed) {
          unit.resolved = listOf(
            unit.block as RawBlock & { type: 'list' },
            unit.list.items.map((item) => item.resolved as MarkdownBlock[])
          );
        }
      } else if (unit.resolved === undefined || unit.refs || (stale && unit.bracket)) {
        const before = collected.refs;
        unit.resolved = resolve(unit.block, collected);
        unit.refs = collected.refs !== before;
      }
      document.push(unit.resolved as MarkdownBlock);
    }
    const footnoted = footnotes(collected);

    source = next;
    lines = body;
    units = all;
    links = collected.links;
    notes = collected.notes;
    output =
      footnoted.length === 0 ? document : [...document, { notes: footnoted, type: 'footnotes' }];
    return output;
  };
}

/**
 * The footnotes, numbered and read, once the document's own blocks have been.
 *
 * A footnote is numbered by where the document first refers to it, which is
 * GitHub's rule, and a note may refer to another -- so the notes are read in
 * number order until reading them numbers nothing new. A definition nothing
 * refers to is still drawn, numbered after the rest: it is words the author
 * wrote, and dropping them is the one thing this parser does not do.
 *
 * @param collected - What the block pass collected; the numbering is filled in.
 * @returns The notes, in number order.
 */
function footnotes(collected: Collected): MarkdownFootnote[] {
  const out: MarkdownFootnote[] = [];
  const read = (label: string): void => {
    const children = collected.notes.get(label)!.map((block) => resolve(block, collected));
    out.push({ children, index: collected.numbers.get(label)!, label });
  };

  // one pass over each map rather than a copy of it per note: a map's iterator
  // sees what is added behind it, so long as it is never asked past the end --
  // which reading the numbers only while there is one unread makes sure of --
  // and a note numbered once stays numbered, so the definitions are walked once
  const numbered = collected.numbers.keys();
  const defined = collected.notes.keys();
  let done = 0;
  for (;;) {
    if (done < collected.numbers.size) {
      read(numbered.next().value!);
      done++;
      continue;
    }
    let unreferenced: string | undefined;
    for (let it = defined.next(); !it.done; it = defined.next()) {
      if (!collected.numbers.has(it.value)) {
        unreferenced = it.value;
        break;
      }
    }
    if (unreferenced === undefined) {
      return out;
    }
    collected.numbers.set(unreferenced, collected.numbers.size + 1);
  }
}

/**
 * A line with its tabs expanded to the next stop of four.
 *
 * Everywhere rather than only in the indentation, which is a simplification
 * CommonMark does not make and is worth it: what decides a list item's content
 * or an indented code block is a column, and a tab that counted as one character
 * in one place and four columns in another is how two readers of one line come
 * to disagree. Inside prose a tab was going to be a space anyway.
 *
 * @param line - The line.
 * @returns It, with no tabs.
 */
function detab(line: string): string {
  if (!line.includes('\t')) {
    return line;
  }
  let out = '';
  for (const char of line) {
    out += char === '\t' ? ' '.repeat(4 - (out.length % 4)) : char;
  }
  return out;
}

/**
 * The lines with a front matter block taken off the top, where there is one: a
 * `---`, a first line that is neither blank nor a comment and looks like a YAML
 * key, and a closing `---` or `...`. Anything else is markdown.
 *
 * @param lines - The document's lines.
 * @returns What follows the block, or the lines as they were.
 */
function withoutFrontMatter(lines: string[]): string[] {
  if (lines[0]?.trimEnd() !== '---') {
    return lines;
  }
  let keyed = false;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (line === '---' || line === '...') {
      return keyed ? lines.slice(i + 1) : lines;
    }
    if (!keyed && line !== '' && !line.trimStart().startsWith('#')) {
      if (!YAML_KEY.test(line)) {
        return lines;
      }
      keyed = true;
    }
  }
  return lines;
}

/** Whether a line holds nothing but whitespace. */
function isBlank(line: string): boolean {
  return line.trim() === '';
}

/**
 * A line matched against a pattern that runs to its end through a `.`.
 *
 * A `.` refuses the line and paragraph separators, so a line holding one never
 * matches such a pattern -- and the pattern finds that out the slow way, giving a
 * character back to an earlier quantifier and running to the separator again
 * once per character it could give back. `- ` and sixteen thousand spaces before
 * a separator took a second. Asking first gives the same answer, at once.
 *
 * @param pattern - `ATX`, `FENCE`, `ITEM` or `FOOTNOTE`.
 * @param line - The line.
 * @returns The match, or `null`.
 */
function whole(pattern: RegExp, line: string): RegExpExecArray | null {
  return SEPARATOR.test(line) ? null : pattern.exec(line);
}

/**
 * Where the run of spaces that ends at `end` starts.
 *
 * Counted backwards rather than asked of a pattern: `/ +$/` is tried from every
 * position, and from each one in a long run of spaces it runs to the end of the
 * run before it finds out the run is not at the end of the text -- quadratic in
 * the run, which is what an interior run of a hundred thousand spaces cost.
 * Spaces only, where the patterns it stands in for say `[ \t]`: a line's tabs are
 * expanded before anything is read, and a tab that reaches inline text did so as
 * `&#9;`, which the hard break's `/ +$/` never took.
 *
 * @param text - The text.
 * @param end - Where the run ends.
 * @returns Where it starts, which is `end` where there is none.
 */
function spacesBefore(text: string, end: number): number {
  let at = end;
  while (at > 0 && text[at - 1] === ' ') {
    at--;
  }
  return at;
}

/**
 * An ATX heading's level and content, or `undefined` for a line that is not one.
 *
 * A closing run of `#` is taken off only where a space comes before it, or where
 * it is the whole of the content, so `# C#` keeps the language's name. Found by
 * index rather than by `/(?:^|[ \t]+)#+[ \t]*$/`, which is tried from every
 * space in a run and runs to the end of the run from each.
 *
 * @param line - The line.
 * @returns The heading.
 */
function atxHeading(line: string): { content: string; level: 1 | 2 | 3 | 4 | 5 | 6 } | undefined {
  const atx = whole(ATX, line);
  if (!atx) {
    return undefined;
  }
  const body = atx[2] ?? '';
  let end = spacesBefore(body, body.length);
  let hashes = end;
  while (hashes > 0 && body[hashes - 1] === '#') {
    hashes--;
  }
  if (hashes < end && (hashes === 0 || spacesBefore(body, hashes) < hashes)) {
    end = spacesBefore(body, hashes);
  }
  return { content: body.slice(0, end).trim(), level: atx[1].length as 1 };
}

/** How many columns of spaces a line starts with. */
function indentOf(line: string): number {
  return line.length - line.replace(/^ +/, '').length;
}

/**
 * The fence a line opens, if it opens one. A backtick fence whose info string
 * holds a backtick is not a fence: it is a line of inline code spans.
 *
 * @param line - The line.
 * @returns The `FENCE` match, or `null`.
 */
function openingFence(line: string): RegExpExecArray | null {
  const fence = whole(FENCE, line);
  return fence && !(fence[2][0] === '`' && fence[3].includes('`')) ? fence : null;
}

/**
 * Whether a line starts a block that ends a paragraph above it.
 *
 * The same question a list item's lazy continuation and a quote's ask, so it is
 * asked once. A list item interrupts only when it has content and, if it is
 * numbered, starts at one -- which is CommonMark's rule for not turning a
 * sentence that happens to begin `2015. was` into a list.
 *
 * @param line - The line.
 * @param next - The line after it, which a table header needs.
 * @returns Whether it interrupts.
 */
function interrupts(line: string, next: string | undefined): boolean {
  if (
    atxHeading(line) !== undefined ||
    openingFence(line) ||
    RULE.test(line) ||
    QUOTE.test(line) ||
    whole(FOOTNOTE, line)
  ) {
    return true;
  }
  const item = whole(ITEM, line);
  if (item && item[6].trim() !== '' && (item[3] === undefined || item[3] === '1')) {
    return true;
  }
  return isTableStart(line, next);
}

/**
 * Whether two lines are a table's header and delimiter row.
 *
 * @param line - The candidate header.
 * @param next - The candidate delimiter row.
 * @returns Whether they open a table.
 */
function isTableStart(line: string, next: string | undefined): boolean {
  return (
    next !== undefined &&
    line.includes('|') &&
    DELIMITER_ROW.test(next.slice(0, spacesBefore(next, next.length))) &&
    splitRow(line).length === splitRow(next).length
  );
}

/**
 * A table row's cells, split on the bars that are not escaped.
 *
 * `\|` is a bar inside a cell, including inside a code span -- which is GFM's
 * rule, and the one `sigil reference` writes its tables for -- so it is turned
 * into a bar here, before the cell's inline content is read.
 *
 * @param line - The row.
 * @returns Its cells, trimmed.
 */
function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) {
    row = row.slice(1);
  }
  if (row.endsWith('|') && !escapedAt(row, row.length - 1)) {
    row = row.slice(0, -1);
  }

  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < row.length; i++) {
    if (row[i] === '|' && !escapedAt(row, i)) {
      cells.push(cell);
      cell = '';
    } else {
      cell += row[i];
    }
  }
  cells.push(cell);

  return cells.map((it) => it.trim().replaceAll('\\|', '|'));
}

/** Whether the character at `i` has an odd run of backslashes before it. */
function escapedAt(text: string, i: number): boolean {
  let slashes = 0;
  for (let j = i - 1; j >= 0 && text[j] === '\\'; j--) {
    slashes++;
  }
  return slashes % 2 === 1;
}

/**
 * Whether a line would be a setext underline, at any indentation: taken as a lazy
 * continuation, it is indented however its author left it.
 */
function isUnderline(line: string): boolean {
  return SETEXT.test(line.trimStart());
}

/**
 * The blocks in a run of lines.
 *
 * Containers -- a quote, a list item -- gather their lines, take their own
 * markers off, and hand what is left back to this, which is what makes them
 * nest: a list inside a quote inside a list item is three calls, each of which
 * knows only its own prefix.
 *
 * Nesting is what makes it recursive, so nesting is bounded: at `MAX_NESTING`
 * containers deep, a line that would open another -- a `>`, a list marker, a
 * footnote definition -- is read as paragraph text instead, which is what it
 * says. Each level is a few frames of this and of `readList()`, and of the
 * renderer drawing it, so `- ` written sixteen hundred times was a
 * `RangeError` in three kilobytes.
 *
 * @param lines - The lines, with any container's prefix already taken off.
 * @param shared - Where link and footnote definitions are collected.
 * @param depth - How many containers these lines are inside.
 * @param trace - Asked at the top of the document's own loop only, by `markdownParser()`.
 * @param lazy - The lines, of `lines`, that a container took as lazy continuation
 * and that would otherwise read as a setext underline. An underline cannot be a
 * lazy line, so these are paragraph text.
 * @returns The blocks, and whether a blank line sat between two of them.
 */
function blocks(
  lines: string[],
  shared: Collected,
  depth = 0,
  trace?: Trace,
  lazy?: ReadonlySet<number>
): { blocks: RawBlock[]; spaced: boolean } {
  const nests = depth < MAX_NESTING;
  const out: RawBlock[] = [];
  let spaced = false;
  let blankSince = false;
  let collected = shared;
  let i = trace?.from ?? 0;

  const emit = (block: RawBlock): void => {
    if (blankSince && out.length > 0) {
      spaced = true;
    }
    blankSince = false;
    out.push(block);
    trace?.emit(block);
  };

  while (i < lines.length) {
    const line = lines[i];

    if (isBlank(line)) {
      blankSince = true;
      i++;
      continue;
    }

    // a construct starts here, and nothing the loop carries from one to the next
    // is read by the document's own level: `spaced` is only a list item's
    if (trace) {
      const own = trace.begin(i);
      if (own === undefined) {
        break;
      }
      collected = own;
    }

    // indented code: four columns in, where nothing is open that it could be
    // the continuation of -- which here is always true, since a paragraph eats
    // its own continuation lines before control comes back
    if (indentOf(line) >= 4) {
      const code: string[] = [];
      while (i < lines.length && (isBlank(lines[i]) || indentOf(lines[i]) >= 4)) {
        code.push(lines[i].slice(4));
        i++;
      }
      while (code.length > 0 && isBlank(code.at(-1)!)) {
        code.pop();
      }
      emit({ info: '', text: code.join('\n'), type: 'code' });
      continue;
    }

    const fence = openingFence(line);
    if (fence) {
      const [, indent, marks, info] = fence;
      const code: string[] = [];
      i++;
      while (i < lines.length) {
        const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[i]);
        if (close && close[1][0] === marks[0] && close[1].length >= marks.length) {
          i++;
          break;
        }
        // the content keeps its own indentation, less as much as the opening
        // fence was indented by -- which is what lets a fence inside a list item
        // be written at the item's column without that column ending up in it
        const content = lines[i];
        code.push(content.slice(Math.min(indent.length, indentOf(content))));
        i++;
      }
      emit({
        info: unescape(info.trim()).split(/\s/)[0] ?? '',
        text: code.join('\n'),
        type: 'code',
      });
      continue;
    }

    const atx = atxHeading(line);
    if (atx) {
      emit({ level: atx.level, raw: atx.content, type: 'heading' });
      i++;
      continue;
    }

    if (RULE.test(line)) {
      emit({ type: 'rule' });
      i++;
      continue;
    }

    if (nests && QUOTE.test(line)) {
      const inner: string[] = [];
      let held: Set<number> | undefined;
      while (i < lines.length) {
        const current = lines[i];
        if (QUOTE.test(current)) {
          inner.push(current.replace(QUOTE, ''));
        } else if (
          // lazy continuation: a line that does not say `>` still belongs to the
          // quote's paragraph, which is how a hard-wrapped quoted sentence reads
          !isBlank(current) &&
          inner.length > 0 &&
          !isBlank(inner.at(-1)!) &&
          !interrupts(current, lines[i + 1])
        ) {
          if (isUnderline(current)) {
            (held ??= new Set()).add(inner.length);
          }
          inner.push(current);
        } else {
          break;
        }
        i++;
      }
      const children = blocks(inner, collected, depth + 1, undefined, held).blocks;
      emit({ children, type: 'quote' });
      continue;
    }

    if (nests && whole(ITEM, line)) {
      const list = readList(lines, i, collected, depth + 1, trace?.list, lazy);
      i = list.next;
      emit(list.block);
      trace?.listed(list.list);
      continue;
    }

    if (isTableStart(line, lines[i + 1])) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map(alignOf);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && !isBlank(lines[i]) && !interrupts(lines[i], lines[i + 1])) {
        const cells = splitRow(lines[i]);
        rows.push(head.map((_, column) => cells[column] ?? ''));
        i++;
      }
      emit({ align, head, rows, type: 'table' });
      continue;
    }

    // a footnote's definition: its first line, the lines indented four under it,
    // and the lazy lines that carry its paragraph on -- a list item's shape with
    // a column of four, which is GitHub's
    const note = whole(FOOTNOTE, line);
    if (note && nests) {
      const body: string[] = [note[2]];
      let held: Set<number> | undefined;
      i++;
      while (i < lines.length) {
        const current = lines[i];
        if (isBlank(current)) {
          body.push('');
        } else if (indentOf(current) >= 4) {
          if (lazy?.has(i)) {
            (held ??= new Set()).add(body.length);
          }
          body.push(current.slice(4));
        } else if (
          !isBlank(body.at(-1)!) &&
          !interrupts(current, lines[i + 1]) &&
          !whole(ITEM, current)
        ) {
          if (isUnderline(current)) {
            (held ??= new Set()).add(body.length);
          }
          body.push(current.trimStart());
        } else {
          break;
        }
        i++;
      }
      while (body.length > 1 && isBlank(body.at(-1)!)) {
        body.pop();
        i--;
      }
      const label = normalizeLabel(note[1]);
      const parsed = blocks(body, collected, depth + 1, undefined, held).blocks;
      if (!collected.notes.has(label)) {
        collected.notes.set(label, parsed);
      }
      continue;
    }

    // a definition is read where a paragraph would start, and takes the line --
    // but not a footnote's line at the nesting limit, which is a link definition
    // of the label `^n` to the eye of the pattern: read as one, it vanished and
    // turned every `[^n]` into a link to the note's words
    const definition = note ? null : DEFINITION.exec(line);
    if (definition) {
      const label = normalizeLabel(definition[1]);
      // the first definition of a label wins, which is CommonMark's rule and the
      // one that makes a document's meaning not depend on what follows it
      if (label !== '' && !collected.links.has(label)) {
        const href = definition[2].startsWith('<') ? definition[2].slice(1, -1) : definition[2];
        const title = definition[3]?.slice(1, -1);
        collected.links.set(label, {
          href: unescape(href),
          ...(title === undefined ? {} : { title: unescape(title) }),
        });
      }
      i++;
      continue;
    }

    // a paragraph, or a setext heading once its underline turns up
    const text: string[] = [line.trimStart()];
    i++;
    let heading: 1 | 2 | undefined;
    while (i < lines.length && !isBlank(lines[i])) {
      const setext = lazy?.has(i) ? null : SETEXT.exec(lines[i]);
      if (setext) {
        heading = setext[1][0] === '=' ? 1 : 2;
        i++;
        break;
      }
      if (interrupts(lines[i], lines[i + 1])) {
        break;
      }
      text.push(lines[i].trimStart());
      i++;
    }

    const raw = text.join('\n').trimEnd();
    emit(heading ? { level: heading, raw, type: 'heading' } : { raw, type: 'paragraph' });
  }

  return { blocks: out, spaced };
}

/**
 * A delimiter row's cell, as an alignment.
 *
 * @param cell - The cell, `---`, `:--`, `--:` or `:-:`.
 * @returns The alignment.
 */
function alignOf(cell: string): MarkdownAlign {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  return left && right ? 'center' : right ? 'right' : left ? 'left' : undefined;
}

/**
 * A list, starting at a line that opens an item.
 *
 * An item's lines are those indented to its content column, which is where the
 * first character after the marker sits, plus the lazy lines that carry on its
 * paragraph without being indented at all. The next item is a line with a marker
 * of the same kind -- the same bullet, or a number with the same `.` or `)` --
 * and a different bullet starts a different list, which is CommonMark's rule and
 * how two lists can sit next to each other.
 *
 * A task box, `[ ]` or `[x]`, is read off the front of an item's first paragraph
 * and nowhere else -- which is GitHub's rule, and what keeps a `[x]` in the middle
 * of a sentence, or at the start of a paragraph that is not in a list, the text it
 * is. Read off the paragraph rather than the line, so an item that opens with a
 * heading, a quote or indented code is not a task whatever that block starts with.
 *
 * @param lines - The lines.
 * @param start - The line the first item is on.
 * @param collected - Where link and footnote definitions are collected.
 * @param depth - How many containers its items are inside, the list counted.
 * @param trace - Asked of the document's own lists only, by `markdownParser()`.
 * @param lazy - The lines that are lazy underlines already, as `blocks()` takes them.
 * @returns The list, the line after it, and its items as they were read.
 */
function readList(
  lines: string[],
  start: number,
  collected: Collected,
  depth: number,
  trace?: ListTrace,
  lazy?: ReadonlySet<number>
): { block: RawBlock; list: ListRead; next: number } {
  const first = whole(ITEM, lines[start])!;
  const ordered = first[3] !== undefined;
  const kind = ordered ? first[4] : first[2];
  const items: ListItem[] = [];
  let i = start;

  while (i < lines.length) {
    const m = whole(ITEM, lines[i]);
    if (!m || (ordered ? m[4] : m[2]) !== kind || (m[3] !== undefined) !== ordered) {
      break;
    }

    // items an earlier read of this document already has, which are what these
    // lines would be read as
    const known = trace?.take(i, ordered, kind);
    if (known !== undefined) {
      // a loop and not a spread: a list of a hundred thousand items is a call with
      // that many arguments, which the stack refuses
      for (const item of known.items) {
        items.push(item);
      }
      i = known.at;
      if (known.ends) {
        break;
      }
      continue;
    }

    const at = i;
    const [, indent, marker, , , spaces, rest] = m;
    // the content column is where the first character after the marker sits --
    // unless that is five or more spaces on, which is an indented code block
    // inside the item, or nothing at all, which is an item whose content starts
    // on the next line
    const gap = rest === '' || spaces.length > 4 ? 1 : spaces.length;
    const column = indent.length + marker.length + gap;
    const body: string[] = [rest === '' ? '' : ' '.repeat(spaces.length - gap) + rest];
    let held: Set<number> | undefined;
    i++;

    while (i < lines.length) {
      const current = lines[i];
      if (isBlank(current)) {
        // an item may start with one blank line and no more: an empty one is
        // over at the first blank after it
        if (body.length === 1 && body[0] === '') {
          break;
        }
        body.push('');
      } else if (indentOf(current) >= column) {
        if (lazy?.has(i)) {
          (held ??= new Set()).add(body.length);
        }
        body.push(current.slice(column));
      } else if (
        !isBlank(body.at(-1)!) &&
        !interrupts(current, lines[i + 1]) &&
        !whole(ITEM, current)
      ) {
        if (isUnderline(current)) {
          (held ??= new Set()).add(body.length);
        }
        body.push(current.trimStart());
      } else {
        break;
      }
      i++;
    }

    // the blank lines at the end of an item are between it and whatever comes
    // next, so they are given back: to the next item they make the list loose,
    // and to the document they are just the space after the list
    let trailing = 0;
    while (body.length > 1 && isBlank(body.at(-1)!)) {
      body.pop();
      trailing++;
    }
    i -= trailing;

    const own = trace?.lend() ?? collected;
    const parsed = blocks(body, own, depth, undefined, held);
    const lead = parsed.blocks[0];
    const task = lead?.type === 'paragraph' ? TASK.exec(lead.raw) : null;
    if (task && lead?.type === 'paragraph') {
      parsed.blocks[0] = { raw: lead.raw.slice(task[0].length), type: 'paragraph' };
    }

    // a blank line before the next item of this list is what makes it loose; a
    // blank line before anything else is the end of it
    let ahead = i;
    while (ahead < lines.length && isBlank(lines[ahead])) {
      ahead++;
    }
    const next = ahead < lines.length ? whole(ITEM, lines[ahead]) : null;
    const same =
      next !== null &&
      (ordered ? next[4] : next[2]) === kind &&
      (next[3] !== undefined) === ordered;
    items.push({
      blocks: parsed.blocks,
      bracket: trace !== undefined && hasBracket(lines, at, ahead),
      checked: task ? task[1] !== ' ' : undefined,
      gap: same && ahead > i,
      refs: false,
      resolved: undefined,
      span: ahead - at,
      spaced: parsed.spaced,
      ...trace?.keep(own),
    });
    if (!same) {
      break;
    }
    i = ahead;
  }

  const checked = items.map((it) => it.checked);
  return {
    block: {
      items: items.map((it) => it.blocks),
      ordered,
      start: ordered ? Number(first[3]) : 1,
      tight: !items.some((it) => it.spaced || it.gap),
      type: 'list',
      ...(checked.some((it) => it !== undefined) ? { checked } : {}),
    },
    list: { items, kind, ordered },
    next: i,
  };
}

/**
 * A label as definitions are keyed: trimmed, its white space collapsed, and in
 * one case. `toLowerCase()` rather than the locale's, for the reason a
 * destination is cased with `toUpperCase()`: a label is an identifier, not prose.
 */
function normalizeLabel(label: string): string {
  return label.trim().replaceAll(/\s+/g, ' ').toLowerCase();
}

/**
 * Text with its backslash escapes and entities read.
 *
 * @param text - What the source says.
 * @returns What it means.
 */
function unescape(text: string): string {
  return text.replaceAll(
    /\\([!-/:-@[-`{-~])|&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z]{2,8});/g,
    (whole, escaped: string | undefined, entity: string | undefined) =>
      escaped ?? decodeEntity(entity!) ?? whole
  );
}

/**
 * An entity's character, or `undefined` for one this does not know.
 *
 * @param name - What is between the `&` and the `;`.
 * @returns The character.
 */
function decodeEntity(name: string): string | undefined {
  if (name.startsWith('#')) {
    const code =
      name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    // zero and the surrogates are not characters, and CommonMark puts the
    // replacement character where one is asked for
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)
      ? '�'
      : String.fromCodePoint(code);
  }
  return ENTITIES[name];
}

/**
 * A list, once its items have been read.
 *
 * @param block - The list as the block pass read it.
 * @param items - What each item's blocks are drawn as.
 * @returns The list.
 */
function listOf(block: RawBlock & { type: 'list' }, items: MarkdownBlock[][]): MarkdownBlock {
  return {
    items,
    ordered: block.ordered,
    start: block.start,
    tight: block.tight,
    type: 'list',
    ...(block.checked === undefined ? {} : { checked: block.checked }),
  };
}

/**
 * A block with its inline content read.
 *
 * @param block - The block.
 * @param collected - The definitions the whole document made.
 * @returns The block.
 */
function resolve(block: RawBlock, collected: Collected): MarkdownBlock {
  switch (block.type) {
    case 'heading': {
      return { children: inlines(block.raw, collected), level: block.level, type: 'heading' };
    }
    case 'paragraph': {
      return { children: inlines(block.raw, collected), type: 'paragraph' };
    }
    case 'quote': {
      return { children: block.children.map((it) => resolve(it, collected)), type: 'quote' };
    }
    case 'list': {
      return listOf(
        block,
        block.items.map((item) => item.map((it) => resolve(it, collected)))
      );
    }
    case 'table': {
      return {
        align: block.align,
        head: block.head.map((cell) => inlines(cell, collected)),
        rows: block.rows.map((row) => row.map((cell) => inlines(cell, collected))),
        type: 'table',
      };
    }
    default: {
      return block;
    }
  }
}

/** A run of `*` or `_` that may open or close emphasis, or a `~~` strikethrough. */
interface Delimiter {
  canClose: boolean;
  canOpen: boolean;
  char: '*' | '_' | '~';
  count: number;
  kind: 'delimiter';
  /** How long the run was before any of it was used, which the rule of three reads. */
  length: number;
}

/** A `[` or `![` that may turn out to open a link or an image. */
interface Bracket {
  image: boolean;
  kind: 'bracket';
  /** Where the bracket's content starts in the source, for a reference label. */
  start: number;
}

type Token = Bracket | Delimiter | MarkdownInline;

/**
 * One run of inline text as it is being read: its tokens, and what is kept so
 * that a `]` costs the same however much came before it.
 *
 * A `]` used to walk back over every token for its `[`, and a closed link used to
 * walk over every token to put out the brackets before it -- each linear in what
 * had been read, so `]` written a hundred thousand times took seventeen seconds.
 * Every change a `]` makes to `tokens` is at or after the bracket it closes, so
 * an index below that bracket's is never moved, which is what makes both of
 * these indices rather than walks.
 */
interface Reading {
  /** Where each bracket still open is in `tokens`, the nearest last. */
  readonly brackets: number[];
  /**
   * A `[` below this index is inactive: a link closed after it, and there is no
   * link in a link. An `![` is never put out, so it is not read for one.
   */
  inactiveBelow: number;
  /**
   * How many code units of the text before each index are not white space, which
   * `couldBeDefined()` makes the first time a label is long enough to ask.
   */
  solid?: Int32Array;
  /**
   * Per closing mark, the earliest place a link title began that ran off the end
   * of the text without one, so a title that begins at or after it does too.
   */
  readonly titles: Map<string, number>;
  readonly tokens: Token[];
}

/**
 * Whether a character is white space, for the flanking rules. The start and the
 * end of the text count as white space, which `undefined` stands for.
 */
function isSpace(char: string | undefined): boolean {
  return char === undefined || /\s/u.test(char);
}

/** Whether a character is punctuation, for the flanking rules: Unicode's P and S. */
function isPunctuation(char: string | undefined): boolean {
  return char !== undefined && /[\p{P}\p{S}]/u.test(char);
}

/**
 * A paragraph's text, read into inline runs.
 *
 * CommonMark's own algorithm, which is the only way unterminated and overlapping
 * emphasis comes out the same as everywhere else: a run of `*` or `_` is a
 * delimiter whose flanking says whether it may open or close, a `]` looks back
 * for its `[`, and emphasis is matched closer by closer against the nearest
 * opener that may take it. Whatever is left unmatched is the characters it was.
 *
 * A strikethrough is GitHub's, and is matched by the same algorithm with the
 * same flanking rules: a `~~` run opens and closes like a `**` run, and only
 * against another of exactly two. One tilde is not one, though GitHub takes it:
 * in what a CLI prints, `~5s` is "about" and `~/.config` is a home directory, and
 * a pair of them in one paragraph would strike out everything between.
 *
 * @param text - The text, its lines joined by `\n`.
 * @param collected - The link and footnote definitions.
 * @returns The runs.
 */
function inlines(text: string, collected: Collected): MarkdownInline[] {
  const tokens: Token[] = [];
  const reading: Reading = {
    brackets: [],
    inactiveBelow: 0,
    titles: new Map(),
    tokens,
  };
  let plain = '';
  let i = 0;

  const flush = (): void => {
    if (plain !== '') {
      tokens.push({ text: plain, type: 'text' });
      plain = '';
    }
  };

  while (i < text.length) {
    const char = text[i];

    if (char === '\\') {
      const next = text[i + 1];
      if (next === '\n') {
        flush();
        tokens.push({ type: 'break' });
        i += 2;
        continue;
      }
      if (next !== undefined && ESCAPABLE.test(next)) {
        plain += next;
        i += 2;
        continue;
      }
      plain += char;
      i++;
      continue;
    }

    if (char === '`') {
      const run = /^`+/.exec(text.slice(i))![0];
      const close = findCodeClose(text, i + run.length, run.length);
      if (close === -1) {
        plain += run;
        i += run.length;
        continue;
      }
      flush();
      let code = text.slice(i + run.length, close).replaceAll('\n', ' ');
      // one space each side is taken off when both are there and the span is
      // not all spaces, which is what lets a span hold a backtick at its edge
      if (code.length > 1 && code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '') {
        code = code.slice(1, -1);
      }
      tokens.push({ text: code, type: 'code' });
      i = close + run.length;
      continue;
    }

    if (char === '~') {
      const run = /^~+/.exec(text.slice(i))![0];
      if (run.length !== 2) {
        plain += run;
        i += run.length;
        continue;
      }
    }

    if (char === '*' || char === '_' || char === '~') {
      const run = (char === '*' ? /^\*+/ : char === '_' ? /^_+/ : /^~+/).exec(text.slice(i))![0];
      const before = i > 0 ? previousChar(text, i) : undefined;
      const after = nextChar(text, i + run.length);
      const left =
        !isSpace(after) && (!isPunctuation(after) || isSpace(before) || isPunctuation(before));
      const right =
        !isSpace(before) && (!isPunctuation(before) || isSpace(after) || isPunctuation(after));
      flush();
      tokens.push({
        // an underscore inside a word is not emphasis, so `snake_case_name`
        // stays one word -- which is the half of the rule an asterisk does not
        // have, because `**` inside a word is how a word is half bolded
        canClose: char === '_' ? right && (!left || isPunctuation(after)) : right,
        canOpen: char === '_' ? left && (!right || isPunctuation(before)) : left,
        char,
        count: run.length,
        kind: 'delimiter',
        length: run.length,
      });
      i += run.length;
      continue;
    }

    if (char === '!' && text[i + 1] === '[') {
      flush();
      reading.brackets.push(tokens.length);
      tokens.push({ image: true, kind: 'bracket', start: i + 2 });
      i += 2;
      continue;
    }

    if (char === '[') {
      flush();
      reading.brackets.push(tokens.length);
      tokens.push({ image: false, kind: 'bracket', start: i + 1 });
      i++;
      continue;
    }

    if (char === ']') {
      flush();
      i = closeBracket(text, i, reading, collected);
      continue;
    }

    if (char === '<') {
      const auto = autolink(text, i);
      if (auto) {
        flush();
        tokens.push({
          children: [{ text: auto.text, type: 'text' }],
          href: auto.href,
          type: 'link',
        });
        i = auto.end;
        continue;
      }
    }

    if (char === '&') {
      const m = /^&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z]{2,8});/.exec(text.slice(i, i + 12));
      const decoded = m ? decodeEntity(m[1]) : undefined;
      if (m && decoded !== undefined) {
        plain += decoded;
        i += m[0].length;
        continue;
      }
    }

    if (char === '\n') {
      // two spaces before a line end are a hard break; anything less is a soft
      // one, which is a space -- and the spaces themselves are never kept
      const kept = spacesBefore(plain, plain.length);
      const hard = plain.length - kept >= 2;
      plain = plain.slice(0, kept);
      flush();
      if (hard) {
        tokens.push({ type: 'break' });
      } else {
        plain = ' ';
      }
      i++;
      continue;
    }

    plain += char;
    i++;
  }

  flush();
  return finish(emphasis(tokens));
}

/** The character before `i`, which may be one half of a surrogate pair. */
function previousChar(text: string, i: number): string | undefined {
  const code = text.codePointAt(i - 1);
  if (code !== undefined && code >= 0xdc00 && code <= 0xdfff && i >= 2) {
    return String.fromCodePoint(text.codePointAt(i - 2)!);
  }
  return text[i - 1];
}

/** The character at `i`, a whole code point. */
function nextChar(text: string, i: number): string | undefined {
  const code = text.codePointAt(i);
  return code === undefined ? undefined : String.fromCodePoint(code);
}

/**
 * Where the backtick run that closes a code span starts.
 *
 * @param text - The text.
 * @param from - Where to start looking.
 * @param length - How long the opening run was; the closing one has to match it.
 * @returns The index, or `-1` where nothing closes it.
 */
function findCodeClose(text: string, from: number, length: number): number {
  const pattern = /`+/g;
  pattern.lastIndex = from;
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    if (m[0].length === length) {
      return m.index;
    }
  }
  return -1;
}

/**
 * An autolink at `i`: `<https://...>` or `<someone@example.com>`.
 *
 * @param text - The text.
 * @param i - Where the `<` is.
 * @returns What it links, or `undefined` where it is not one.
 */
function autolink(
  text: string,
  i: number
): { end: number; href: string; text: string } | undefined {
  const rest = text.slice(i);
  const uri = /^<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*)>/.exec(rest);
  if (uri) {
    return { end: i + uri[0].length, href: uri[1], text: uri[1] };
  }
  const email =
    /^<([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)>/.exec(
      rest
    );
  if (email) {
    return { end: i + email[0].length, href: `mailto:${email[1]}`, text: email[1] };
  }
  return undefined;
}

/**
 * A `]`, which closes the nearest bracket into a link or an image where what
 * follows says where it goes, and is a `]` where it does not.
 *
 * @param text - The text.
 * @param i - Where the `]` is.
 * A `[^label]` naming a footnote the document defines is a reference to it, and
 * is numbered the first time it is met. One naming nothing is read like any
 * other bracket -- which, with no link definition of that label, is the
 * characters it was: what a reference to a missing link already does.
 *
 * @param text - The text.
 * @param i - Where the `]` is.
 * @param reading - What has been read so far, which this rewrites.
 * @param collected - The link and footnote definitions.
 * @returns Where to carry on reading.
 */
function closeBracket(text: string, i: number, reading: Reading, collected: Collected): number {
  const { tokens } = reading;
  const at = reading.brackets.pop();
  if (at === undefined) {
    tokens.push({ text: ']', type: 'text' });
    return i + 1;
  }

  const opener = tokens[at] as Bracket;
  if (!opener.image && at < reading.inactiveBelow) {
    // a bracket inside a link that has already closed: no link in a link, so it
    // is the character it was
    tokens[at] = { text: '[', type: 'text' };
    tokens.push({ text: ']', type: 'text' });
    return i + 1;
  }

  const label = text.slice(opener.start, i);
  let target: Definition | undefined;
  let end = i + 1;

  const inline = linkTail(text, i + 1, reading);
  const note = /^\^([^\s[\]]+)$/.exec(label);
  const noteLabel = note ? normalizeLabel(note[1]) : '';
  if (!inline && !opener.image && note && collected.notes.has(noteLabel)) {
    if (!collected.numbers.has(noteLabel)) {
      collected.numbers.set(noteLabel, collected.numbers.size + 1);
    }
    collected.refs++;
    tokens.splice(at);
    tokens.push({ index: collected.numbers.get(noteLabel)!, label: noteLabel, type: 'footnote' });
    return i + 1;
  }

  if (inline) {
    target = inline;
    end = inline.end;
  } else {
    // a full reference, `[text][label]`; a collapsed one, `[text][]`; and a
    // shortcut, `[text]` alone -- the last two both keyed on the text itself
    const ref = /^\[((?:[^\]\\[]|\\.){0,999})\]/.exec(text.slice(i + 1));
    const full = ref !== null && ref[1] !== '';
    target =
      full || couldBeDefined(reading, text, opener.start, i, collected)
        ? collected.links.get(normalizeLabel(full ? ref[1] : label))
        : undefined;
    if (target && ref) {
      end = i + 1 + ref[0].length;
    }
  }

  if (!target) {
    tokens[at] = { text: opener.image ? '![' : '[', type: 'text' };
    tokens.push({ text: ']', type: 'text' });
    return i + 1;
  }

  const inside = tokens.splice(at + 1);
  tokens.pop();
  const children = finish(emphasis(inside));

  if (opener.image) {
    tokens.push({
      alt: markdownText(children),
      src: target.href,
      ...(target.title === undefined ? {} : { title: target.title }),
      type: 'image',
    });
    // what stood above the image is gone, so a bracket at an index above it is
    // one read after it, which no link has put out
    reading.inactiveBelow = Math.min(reading.inactiveBelow, at);
  } else {
    tokens.push({
      children,
      href: target.href,
      ...(target.title === undefined ? {} : { title: target.title }),
      type: 'link',
    });
    // no link inside a link: every bracket still open before this one is now
    // only a bracket
    reading.inactiveBelow = at;
  }

  return end;
}

/**
 * Whether a bracket's own text could be the label of a definition the document
 * made, asked before it is normalized.
 *
 * The labels of nested brackets hold one another, so normalizing each one reads
 * the text once per bracket: `[` written sixteen thousand times and closed as
 * often was a quarter of a second, and four times that at twice the length.
 * Normalizing never shortens a label -- white space collapses to one space, and
 * no character lowercases to fewer code units -- so a label with more characters
 * that are not white space than the longest label defined has is none of them,
 * and that count is a subtraction once the text's running count is kept.
 *
 * @param reading - Where the running count is kept, made the first time it is asked for.
 * @param text - The text.
 * @param start - Where the label starts.
 * @param end - Where it ends.
 * @param collected - The definitions.
 * @returns Whether normalizing the label could find one.
 */
function couldBeDefined(
  reading: Reading,
  text: string,
  start: number,
  end: number,
  collected: Collected
): boolean {
  if (end - start <= collected.longest) {
    return true;
  }
  if (reading.solid === undefined) {
    reading.solid = new Int32Array(text.length + 1);
    for (let at = 0; at < text.length; at++) {
      reading.solid[at + 1] = reading.solid[at] + (WHITE.test(text[at]) ? 0 : 1);
    }
  }
  return reading.solid[end] - reading.solid[start] <= collected.longest;
}

/** Whether a token is a bracket. */
function isBracket(token: Token): token is Bracket {
  return 'kind' in token && token.kind === 'bracket';
}

/** Whether a token is a delimiter run. */
function isDelimiter(token: Token): token is Delimiter {
  return 'kind' in token && token.kind === 'delimiter';
}

/**
 * The `(destination "title")` after a link's `]`.
 *
 * @param text - The text.
 * @param i - Where the `(` should be.
 * @returns The target and where it ends, or `undefined` where there is none.
 */
function linkTail(
  text: string,
  i: number,
  reading: Reading
): (Definition & { end: number }) | undefined {
  if (text[i] !== '(') {
    return undefined;
  }
  let at = skipSpace(text, i + 1);
  let href = '';

  if (text[at] === '<') {
    const close = /^<((?:[^<>\n\\]|\\.)*)>/.exec(text.slice(at));
    if (!close) {
      return undefined;
    }
    href = close[1];
    at += close[0].length;
  } else {
    let depth = 0;
    const start = at;
    while (at < text.length) {
      const c = text[at];
      if (c === '\\' && text[at + 1] !== undefined && ESCAPABLE.test(text[at + 1])) {
        at += 2;
        continue;
      }
      // printable ASCII is neither, and is nearly every character a destination
      // holds; the pattern is asked of the rest, and was the most of a scan's cost
      const code = text.charCodeAt(at);
      if ((code <= 0x20 || code >= 0x7f) && SPACE_OR_CONTROL.test(c)) {
        break;
      }
      if (c === '(') {
        // a `(` that never closes kept this scanning to the end of the text, once
        // per `](` -- so past cmark's depth, which CommonMark allows a reader to
        // set, this is no destination. A long one is still read whole: what is
        // bounded is how deep, never how long, which a `data:` image needs
        if (++depth > MAX_PARENS) {
          return undefined;
        }
      } else if (c === ')') {
        if (depth === 0) {
          break;
        }
        depth--;
      }
      at++;
    }
    if (depth !== 0) {
      return undefined;
    }
    href = text.slice(start, at);
  }

  const beforeTitle = at;
  at = skipSpace(text, at);
  let title: string | undefined;
  const opening = text[at];
  if (at > beforeTitle && (opening === '"' || opening === "'" || opening === '(')) {
    const closing = opening === '(' ? ')' : opening;
    // a title that ran off the end once runs off it from any later start, which
    // is a token boundary of that scan: what is before it is the opening mark,
    // and a backslash is not one
    if (at + 1 >= (reading.titles.get(closing) ?? Infinity)) {
      return undefined;
    }
    let j = at + 1;
    while (j < text.length && text[j] !== closing) {
      j += text[j] === '\\' ? 2 : 1;
    }
    if (j >= text.length) {
      reading.titles.set(closing, Math.min(at + 1, reading.titles.get(closing) ?? Infinity));
      return undefined;
    }
    title = unescape(text.slice(at + 1, j));
    at = skipSpace(text, j + 1);
  }

  if (text[at] !== ')') {
    return undefined;
  }

  return { end: at + 1, href: unescape(href), ...(title === undefined ? {} : { title }) };
}

/** Where the spaces, tabs and at most one line break starting at `i` end. */
function skipSpace(text: string, i: number): number {
  let at = i;
  let breaks = 0;
  while (at < text.length && (text[at] === ' ' || (text[at] === '\n' && breaks++ === 0))) {
    at++;
  }
  return at;
}

/**
 * Matches emphasis delimiters into emphasis and strong emphasis.
 *
 * Closer by closer, each against the nearest opener of the same character that
 * may take it. Two characters from each where both have two, which is what makes
 * `***both***` strong emphasis inside emphasis; and the rule of three, which
 * stops `*foo**bar*` reading as an emphasis that closes in the middle of `**`.
 *
 * Two things keep it linear, and both are cmark's. The openers a closer has
 * already failed against are remembered as an index at or below which nothing
 * can open for a closer like it -- the same character, whether it can open, and
 * its length modulo three, which are everything the search asks of a closer --
 * so a long run of unmatched delimiters is not searched once per closer. That
 * index was a token, which a later match could take into a node, and then every
 * search like it went to the bottom again. And what has been read is a stack
 * the matches are taken off the top of, rather than a list spliced in the
 * middle: a splice moves everything after it, so `a*` four thousand times over
 * moved every unread token once per pair.
 *
 * @param tokens - The tokens.
 * @returns Them, with every run that matched made one node.
 */
function emphasis(tokens: readonly Token[]): Token[] {
  const out: Token[] = [];
  const floors = new Map<string, number>();

  for (const token of tokens) {
    if (!isDelimiter(token) || !token.canClose) {
      out.push(token);
      continue;
    }

    const closer = token;
    const key = `${closer.char}${closer.canOpen}${closer.length % 3}`;
    while (closer.count > 0) {
      const floor = floors.get(key) ?? -1;
      let found = -1;
      for (let o = out.length - 1; o > floor; o--) {
        const opener = out[o];
        if (!isDelimiter(opener) || opener.char !== closer.char || !opener.canOpen) {
          continue;
        }
        // a strikethrough's runs are always two, and two and two is never three
        const odd =
          (opener.canClose || closer.canOpen) &&
          (opener.length + closer.length) % 3 === 0 &&
          !(opener.length % 3 === 0 && closer.length % 3 === 0);
        if (!odd) {
          found = o;
          break;
        }
      }

      if (found === -1) {
        floors.set(key, out.length - 1);
        out.push(
          closer.canOpen ? closer : { text: closer.char.repeat(closer.count), type: 'text' }
        );
        break;
      }

      const opener = out[found] as Delimiter;
      const use = opener.count >= 2 && closer.count >= 2 ? 2 : 1;
      const node: MarkdownInline = {
        children: finish(out.slice(found + 1)),
        type: closer.char === '~' ? 'strikethrough' : use === 2 ? 'strong' : 'emphasis',
      };
      opener.count -= use;
      closer.count -= use;

      // the opener stays where it is with what is left of it, the run after it
      // becomes one node, and the closer goes round again with what is left of
      // it -- against a stack whose top is that node, which opens nothing, so
      // a floor above it is brought down to it
      out.length = opener.count === 0 ? found : found + 1;
      out.push(node);
      for (const [other, at] of floors) {
        if (at >= out.length) {
          floors.set(other, out.length - 1);
        }
      }
    }
  }

  return out;
}

/**
 * Tokens as the runs they finally are: an unmatched delimiter or bracket is its
 * characters, and neighbouring text is one run.
 *
 * @param tokens - The tokens.
 * @returns The runs.
 */
function finish(tokens: readonly Token[]): MarkdownInline[] {
  const out: MarkdownInline[] = [];
  for (const token of tokens) {
    const node: MarkdownInline = isDelimiter(token)
      ? { text: token.char.repeat(token.count), type: 'text' }
      : isBracket(token)
        ? { text: token.image ? '![' : '[', type: 'text' }
        : token;
    const last = out.at(-1);
    if (node.type === 'text' && last?.type === 'text') {
      out[out.length - 1] = { text: last.text + node.text, type: 'text' };
    } else if (node.type !== 'text' || node.text !== '') {
      out.push(node);
    }
  }
  return out;
}

/**
 * What a run of inline content says, without its formatting.
 *
 * An image's description is this, because there is nowhere to put formatting in
 * text that stands in for a picture. A strikethrough keeps its tildes, because
 * they are meaning rather than formatting: without them the words read as said.
 *
 * Walked with a stack of its own rather than by recursion, because emphasis nests
 * as deep as its delimiters go and nothing bounds that: `*` ten thousand times
 * round a word is a document, and a call per level ran out of stack.
 *
 * @param runs - The runs.
 * @returns The text.
 */
export function markdownText(runs: readonly MarkdownInline[]): string {
  let out = '';
  const stack: { at: number; close: string; runs: readonly MarkdownInline[] }[] = [
    { at: 0, close: '', runs },
  ];
  while (stack.length > 0) {
    const frame = stack.at(-1)!;
    if (frame.at === frame.runs.length) {
      stack.pop();
      out += frame.close;
      continue;
    }
    const run = frame.runs[frame.at++];
    switch (run.type) {
      case 'text':
      case 'code': {
        out += run.text;
        break;
      }
      case 'image': {
        out += run.alt;
        break;
      }
      case 'break': {
        out += ' ';
        break;
      }
      case 'footnote': {
        out += `[${run.index}]`;
        break;
      }
      case 'strikethrough': {
        // what was typed: the tildes are the only mark the words are struck,
        // and struck words with nothing round them say the opposite
        out += '~~';
        stack.push({ at: 0, close: '~~', runs: run.children });
        break;
      }
      default: {
        stack.push({ at: 0, close: '', runs: run.children });
      }
    }
  }
  return out;
}
