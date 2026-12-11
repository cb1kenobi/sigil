/**
 * The shell's state and behaviour, which is everything the two root components
 * share but the markup.
 *
 * Its own module rather than part of either root, for the reason `hello` gives
 * for `common.ts`: the `ui` twin runs unbuilt, so a `.tsx` anywhere in its import
 * graph is a module Node cannot load. `useShell()` is called from a root's body,
 * where there is an app and an owner.
 *
 * What is **not** here is a line editor, a completer, a help renderer or a way
 * to run a command. `Repl()` is the editor, `commandLine()` reads the schema and
 * runs it, and `helpView()` draws the full help: this module is the glue between
 * them and a layout, which is the claim the example exists to make.
 */

import { cloudSchema, createWorld, type World } from './cloud.ts';
import { strip } from '@ttylabs/sigil/ansi';
import { useApp } from '@ttylabs/sigil/app';
import {
  type AutocompleteRangeSource,
  type Column,
  type CommandLine,
  type CommandLinePlace,
  commandLine,
  createHistory,
  type History,
  type ModalHandle,
  openModal,
  replHistoryFile,
  ScrollBox,
  scrollControl,
} from '@ttylabs/sigil/components';
import { type Element, scrollBy } from '@ttylabs/sigil/element';
import { helpView } from '@ttylabs/sigil/help';
import type { InputRouter } from '@ttylabs/sigil/input';
import { type Context, createContext, onCleanup, useContext } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';

/** What the shell reads the world through. `provideContext()` it with a fake in a test. */
export interface Environment {
  /** The file the history is kept in, or none to keep it in memory. */
  readonly historyFile: string | undefined;
  /** How long a command that changes something takes, in milliseconds. */
  readonly latency: number;
  /** What the commands run against. Defaults to a new world. */
  readonly world?: World;
}

/** The real world: the history under the app's state directory, and a command that takes a moment. */
export const REAL: Environment = Object.freeze({
  get historyFile(): string | undefined {
    return replHistoryFile('cloud-shell');
  },
  latency: 400,
});

/**
 * What the entries hand `runApp()`, and what the tests that run the app hand it too.
 *
 * `quitKey: false` because the line editor owns every printable key and `q` is a
 * letter in a command.
 */
export const appOptions: { quitKey: false } = {
  quitKey: false,
};

export const EnvironmentContext: Context<Environment> = createContext<Environment>(REAL);

/** One thing a command put in the transcript. */
export type Block =
  | { readonly kind: 'text'; readonly stream: 'err' | 'out'; readonly text: string }
  | {
      readonly kind: 'table';
      readonly columns: readonly Column[];
      readonly rows: readonly Record<string, unknown>[];
    }
  | {
      readonly fields: readonly (readonly [string, string])[];
      readonly kind: 'record';
      /** How wide the names are, so that the values line up. */
      readonly width: number;
    };

/** A line that was typed, and what running it put on the screen. */
export interface Entry {
  readonly blocks: State<readonly Block[]>;
  /** The exit code, once the command has finished. */
  readonly code: State<number | undefined>;
  readonly id: number;
  readonly line: string;
}

/** The elements the shell reaches into, which the root hands back once it has built them. */
export interface Parts {
  /** What `Repl()` returned, which takes the focus. */
  readonly repl: Element;
  /** What `ScrollBox()` returned, which the transcript is in. */
  readonly transcript: Element;
}

/** What the help pane is told about the line. */
export interface Help {
  /** The words the cursor is in, up to the cursor: what a choice is matched against. */
  readonly typed: string;
  /** Where the cursor is in the command tree, once the tree has been read. */
  readonly place: CommandLinePlace | undefined;
}

/** What `useShell()` hands a root. */
export interface Shell {
  attach(parts: Parts): void;
  /** `Repl`'s completer, which waits for the tree to be read. */
  readonly completer: AutocompleteRangeSource;
  /** The footer's content: where the line is, to draw a help pane of. */
  help(line: string, cursor: number): Help;
  readonly history: History;
  readonly input: InputRouter;
  isContinued(line: string): boolean;
  /** Ends the session, for `Repl`'s Ctrl-D. */
  onExit(): void;
  onSubmit(line: string): Promise<void>;
  readonly prompt: string;
  readonly entries: State<readonly Entry[]>;
}

/**
 * What the pane says where no command is named yet, and the keys under every pane.
 *
 * Shared strings and not text in each root, because the two syntaxes do not read
 * the spaces in a literal alike: JSX folds a run of them into one and the `ui` tag
 * keeps them, so `F1 full help   PageUp` drew two different screens.
 */
export const START_HINT =
  'Type a command: compute, storage, iam or config. Tab completes, help lists them.';
export const KEYS_HINT = 'F1 full help   PageUp/PageDown scroll   Tab complete   Ctrl-D exit';

/** The widest the full help is drawn: past it a line of help is long to read, and the screen is wide. */
export const HELP_MAX_WIDTH = 100;

/**
 * What the help dialog takes beside the help itself: the panel's border and its padding on
 * both sides, and the scroll box's scrollbar column. One of the six is a gutter of our own: the
 * box's viewport is five cells narrower than the dialog, and the sixth keeps the help off the
 * scrollbar, which five would leave it touching.
 */
const HELP_CHROME = 6;

/** The tallest the help's scroll box is drawn, in rows: the dialog is five more. */
export const HELP_MAX_HEIGHT = 30;

/** The shortest it is drawn, so that a very short terminal still has something to scroll. */
export const HELP_MIN_HEIGHT = 4;

/**
 * What the help dialog takes beside the scroll box, in rows: the panel's top and bottom borders,
 * its title, the blank row between the body and the buttons, and the buttons.
 */
const HELP_CHROME_ROWS = 5;

/**
 * The most the help's scroll box is drawn at: what the terminal leaves once the dialog's own rows
 * are taken, between `HELP_MIN_HEIGHT` and `HELP_MAX_HEIGHT`. A help shorter than that is
 * drawn at its own height, because the box is capped rather than sized, so the dialog is as tall as a terminal of
 * `HELP_MIN_HEIGHT` plus five to `HELP_MAX_HEIGHT` plus five rows at the most, and is centered
 * on a taller one.
 *
 * @param rows - The terminal's height.
 * @returns The scroll box's tallest height.
 */
function helpHeight(rows: number): number {
  return Math.max(HELP_MIN_HEIGHT, Math.min(HELP_MAX_HEIGHT, rows - HELP_CHROME_ROWS));
}

/**
 * How wide the full help's dialog is, and the width the help is drawn for inside it.
 *
 * The terminal's own width as it is now, up to `HELP_MAX_WIDTH`: a dialog is never wider than
 * the screen, so a help drawn for a fixed width was cut at the edge of a narrow one (SIG-755).
 *
 * @param columns - The terminal's width.
 * @returns The dialog's width, and the help's.
 */
function helpWidths(columns: number): { body: number; dialog: number } {
  const dialog = Math.max(HELP_CHROME + 1, Math.min(HELP_MAX_WIDTH, columns));
  return { body: dialog - HELP_CHROME, dialog };
}

/** The text a column is headed with: `machineType` is `MACHINE TYPE`. */
export function headerOf(key: string): string {
  return key.replaceAll(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();
}

/** What a cell says. */
function cellOf(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/**
 * What a command returned, as something to draw: an array of records is a
 * table, one record is a list of fields, and anything else is text.
 *
 * @param value - The command's answer.
 * @returns The block.
 */
export function describeValue(value: unknown): Block {
  const records =
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((row) => typeof row === 'object' && row !== null && !Array.isArray(row));
  if (records) {
    const rows = value as Record<string, unknown>[];
    // the keys of every row, in the order each first appears, so that a column
    // only some rows have is not lost to the first row's idea of the shape
    const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    return {
      columns: keys.map((key) => ({ header: headerOf(key), key })),
      kind: 'table',
      rows,
    };
  }
  if (Array.isArray(value) && value.length === 0) {
    return { kind: 'text', stream: 'out', text: 'Listed 0 items.' };
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const fields = Object.entries(value).map(([key, field]) => [key, cellOf(field)] as const);
    return {
      fields,
      kind: 'record',
      width: Math.max(0, ...fields.map(([key]) => key.length)) + 2,
    };
  }
  return { kind: 'text', stream: 'out', text: typeof value === 'string' ? value : cellOf(value) };
}

/** The words a line has before the cursor, as the line is split: what is being typed now. */
function typedWord(line: string, cursor: number): string {
  const before = line.slice(0, cursor);
  const at = Math.max(before.lastIndexOf(' '), before.lastIndexOf('='));
  return before.slice(at + 1);
}

/**
 * A line of output as the transcript holds it: without the colour a help screen
 * is written in, which a text element would draw as the characters it is made of.
 *
 * @param text - What was written.
 * @returns The same words.
 */
export function plain(text: string): string {
  return strip(text).replaceAll('\r\n', '\n').replace(/\n+$/, '');
}

/**
 * Builds the shell's state for a root component, and starts reading the command tree.
 *
 * @returns The state and the handlers.
 */
export function useShell(): Shell {
  const app = useApp();
  // always there under `runApp()`, which refuses to call a component at all
  // without a terminal to read keys from
  const input = app.input;
  if (!input) {
    throw new Error('The shell needs keys: run it with runApp() on a terminal');
  }
  const env = useContext(EnvironmentContext);

  const entries = new State<readonly Entry[]>([]);

  // declared before the history, which reports a file it cannot read while it is
  // being built, to a handler that reads these and `addError()` below
  /** Where output goes while a command runs: the entry that line made. */
  let current: Entry | undefined;
  let id = 0;
  let parts: Parts | undefined;
  let last: CommandLinePlace | undefined;

  const add = (entry: Entry, block: Block): void => {
    const blocks = entry.blocks.get();
    const tail = blocks.at(-1);
    // a write that is a run of lines is one block, and a `writeOut()` per line is not a block per line
    entry.blocks.set(
      tail?.kind === 'text' && block.kind === 'text' && tail.stream === block.stream
        ? [...blocks.slice(0, -1), { ...tail, text: `${tail.text}\n${block.text}` }]
        : [...blocks, block]
    );
  };
  const addText = (entry: Entry, stream: 'err' | 'out', text: string): void => {
    const shown = plain(text);
    if (shown !== '') {
      add(entry, { kind: 'text', stream, text: shown });
    }
  };
  function addError(message: string): void {
    let entry = current ?? entries.get().at(-1);
    if (entry === undefined) {
      // nothing has been typed yet, as for a history file that could not be read:
      // the message is an entry of its own, and no line of anybody's
      entry = { blocks: new State<readonly Block[]>([]), code: new State(1), id: id++, line: '' };
      entries.set([entry]);
    }
    addText(entry, 'err', message);
  }

  const history = createHistory({
    file: env.historyFile,
    onError: (error) =>
      addError(`history: ${String(error instanceof Error ? error.message : error)}`),
  });

  // read as the app starts, which takes a dynamic import: until it lands there
  // is no completion and the help pane says what it can without a tree
  const ready = new State<CommandLine | undefined>(undefined);
  let reader: CommandLine | undefined;
  const loading = commandLine({
    schema: cloudSchema({
      latency: env.latency,
      world: env.world ?? createWorld(),
    }),
    // `exit` and `history` are commands of the session, added to the tree under
    // names the app left free
    session: { exit: () => app.exit(0), history: () => history.entries },
  }).then((line) => {
    reader = line;
    ready.set(line);
    return line;
  });
  // and the app says it has finished loading, whichever way the read went: the failure is in
  // the transcript by then, and what waits for the call (a recording) is not left waiting for a tree
  // that is not coming
  void loading
    .catch((error) => addError(String(error instanceof Error ? error.message : error)))
    .finally(() => app.ready());
  // the line is told what the app ended with, and a command still running puts that in the
  // process when it finishes -- whether or not it fails first
  void app.exited.then((code) => reader?.end(code));

  /** The help dialog that is drawn now, and how far its body is scrolled. */
  let shown: { handle: ModalHandle; scrolled(): number } | undefined;
  /** Stops following the terminal's size, for as long as a help dialog is open. */
  let offResize: (() => void) | undefined;

  /**
   * Draws the help dialog for the terminal as it is now.
   *
   * @param place - Where the line was when F1 was pressed, which the help is about.
   * @param offset - How far the help was scrolled, for a dialog drawn again at a new size.
   */
  const showHelp = (place: CommandLinePlace, offset: number): void => {
    const names = [...place.contexts]
      .reverse()
      .slice(1)
      .map((c) => c.name);
    const width = helpWidths(app.terminal.width);
    const target = { contexts: [...place.contexts] };
    // as tall as the help is, up to what the terminal leaves: a cap on the scroll box that it may
    // shrink under, rather than a count of the help's rows -- the dialog around it is as tall as
    // the box is, which a column once could not know (SIG-891)
    const height = helpHeight(app.terminal.height);
    let scroller: Element | undefined;
    const handle = openModal(app.view, {
      actions: [{ default: true, label: 'Close' }],
      body: () => {
        scroller = ScrollBox({
          children: () => helpView(target, { name: 'cloud', width: width.body }),
          props: { 'max-height': height, 'min-height': 0 },
        });
        return scroller;
      },
      initial: 'body',
      input,
      title: names.length > 0 ? `help: ${names.join(' ')}` : 'help',
      width: width.dialog,
    });
    const viewport = scroller === undefined ? undefined : scrollControl(scroller)?.viewport;
    if (offset > 0) {
      viewport?.scrollTo(0, offset);
    }
    const entry = { handle, scrolled: () => viewport?.scroll?.y ?? 0 };
    shown = entry;
    void handle.result.then(() => {
      // a dialog drawn again has been replaced by the time this settles, and is not the end of the help
      if (shown === entry) {
        shown = undefined;
        offResize?.();
        offResize = undefined;
      }
    });
  };

  const openHelp = (): void => {
    const place = last;
    if (place === undefined || shown !== undefined) {
      return;
    }
    showHelp(place, 0);
    // a `Modal` takes numbers, so a terminal resized under the dialog is the dialog drawn again at
    // the new size, with the help scrolled to where it was (SIG-879)
    offResize = app.terminal.onResize(() => {
      if (shown !== undefined) {
        const { handle, scrolled } = shown;
        const at = scrolled();
        handle.dispose();
        showHelp(place, at);
      }
    });
  };

  const scroll = (pages: number): void => {
    const viewport = parts === undefined ? undefined : scrollControl(parts.transcript)?.viewport;
    if (viewport !== undefined) {
      const page = Math.max(1, (viewport.box?.height ?? 8) - 1);
      // the box follows the end and pauses when this scrolls up, so reaching the bottom
      // again is what resumes it
      scrollBy(viewport, 0, pages * page);
    }
  };

  const off = [
    input.fallback('f1', openHelp, { description: 'help', priority: 4 }),
    input.fallback('pageup', () => scroll(-1), { description: 'scroll up', priority: 2 }),
    input.fallback('pagedown', () => scroll(1), { description: 'scroll down', priority: 2 }),
  ];
  onCleanup(() => {
    offResize?.();
    for (const fn of off) {
      fn();
    }
  });

  return {
    attach(given: Parts): void {
      parts = given;
      app.input?.focus.focus(given.repl);
    },
    completer: async (text, cursor, signal) => (await loading).completer(text, cursor, signal),
    entries,
    help(line, cursor): Help {
      // read here so the pane is drawn again once the tree has been read, and
      // again when a module the line named lands
      const reading = ready.get();
      const place = reading?.at(line, cursor);
      last = place ?? last;
      return { place, typed: typedWord(line, cursor) };
    },
    history,
    input,
    isContinued: (text) => reader?.isContinued(text) ?? false,
    onExit: () => app.exit(0),
    async onSubmit(text): Promise<void> {
      const entry: Entry = {
        blocks: new State<readonly Block[]>([]),
        code: new State<number | undefined>(undefined),
        id: id++,
        line: text,
      };
      entries.set([...entries.get(), entry]);
      current = entry;
      try {
        const line = await loading;
        const { exitCode, format, value } = await line.run(text, {
          stderr: { write: (chunk: string) => void addText(entry, 'err', chunk) },
          stdout: { write: (chunk: string) => void addText(entry, 'out', chunk) },
        });
        // a format that was selected has written the answer to stdout already, and
        // drawing the value too would show it twice
        if (format === undefined && value !== undefined) {
          add(entry, describeValue(value));
        }
        entry.code.set(exitCode);
      } catch (error) {
        // `errorHandler` is the default, so this is a handler that threw
        addText(entry, 'err', error instanceof Error ? error.message : String(error));
        entry.code.set(reader?.lastExitCode || 1);
      } finally {
        current = undefined;
      }
    },
    prompt: 'cloud> ',
  };
}

/** One choice an option or an argument takes, and whether what is typed so far could be it. */
export interface PaneChoice {
  readonly label: string;
  /** Whether it begins with the word being typed, which is the ones Tab would complete. */
  readonly match: boolean;
}

/** What the help pane draws, worked out from where the cursor is. */
export interface Pane {
  /** The option's or the argument's choices, once the cursor is on it or on its value. */
  readonly choices?: readonly PaneChoice[];
  /** The command's description. */
  readonly desc?: string;
  /** What the cursor is on: its name, what it is for, and whether it must be given. */
  readonly detail?: { readonly desc?: string; readonly label: string; readonly note?: string };
  /** The usage line, with the part under the cursor marked. Absent where no command is named yet. */
  readonly usage?: readonly { readonly current: boolean; readonly text: string }[];
}

/**
 * What the help pane says for a line.
 *
 * @param help - Where the cursor is.
 * @returns The rows of the pane, as data: each root draws them in its own syntax.
 */
export function paneOf(help: Help): Pane {
  const { place, typed } = help;
  if (place?.usage === undefined) {
    return {};
  }
  const { usage } = place;
  const slot = place.option ?? place.argument;
  const required = slot !== undefined && 'required' in slot && slot.required === true;
  const fallback =
    slot !== undefined && 'default' in slot && slot.default !== undefined
      ? `default ${cellOf(slot.default)}`
      : undefined;
  const note = required ? 'required' : fallback;
  // an option's value is what its choices are for: while the cursor is on the
  // option's spelling, `--zone` is what is being typed
  const options = place.option !== undefined && place.value ? place.option.choices : undefined;
  const choices = options ?? place.argument?.choices;
  return {
    choices: choices?.map((choice) => ({
      label: String(choice),
      match: typed !== '' && String(choice).startsWith(typed),
    })),
    desc: usage.desc,
    detail:
      usage.detail === undefined
        ? undefined
        : { desc: usage.detail.desc, label: usage.detail.label, note },
    usage: usage.parts,
  };
}
