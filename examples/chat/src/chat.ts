/**
 * The chat's state and behaviour, which is everything the two root components share
 * but the markup.
 *
 * Its own module rather than part of either root, for the reason `hello` gives for
 * `common.ts`: the `ui` twin runs unbuilt, so a `.tsx` anywhere in its import graph
 * is a module Node cannot load. `useChat()` is called from a root's body, where there
 * is an app and an owner.
 *
 * What is **not** here is a line editor, a way to draw Markdown or a way to scroll:
 * `createRepl()` is the prompt -- the same editor `Repl()` places -- `markdownView()`
 * draws a reply, and `ScrollBox` follows the end. This module is the glue between
 * them and a conversation, and the assistant is `assistant.ts`'s.
 */

import { MODELS, streamReply, type Turn } from './assistant.ts';
import { type App, useApp } from '@ttylabs/sigil/app';
import {
  type AutocompleteRangeSource,
  type Choice,
  createHistory,
  createRepl,
  replHistoryFile,
  type ReplController,
  type ScrollControl,
  scrollControl,
} from '@ttylabs/sigil/components';
import { type Element, scrollBy } from '@ttylabs/sigil/element';
import {
  type Context,
  createContext,
  enableSelection,
  onCleanup,
  useContext,
} from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** What the chat reads from the machine. `provideContext()` it with a fake in a test. */
export interface Environment {
  /** Where `/save` writes a file given by a relative name. */
  readonly directory: string;
  /** The file the history is kept in, or none to keep it in memory. */
  readonly historyFile: string | undefined;
  /** How long the assistant waits between pieces of a reply, in milliseconds. */
  readonly pace: number;
}

/** The real machine: the history under the app's state directory, and a reply typed at a readable speed. */
export const REAL: Environment = Object.freeze({
  get directory(): string {
    return process.cwd();
  },
  get historyFile(): string | undefined {
    return replHistoryFile('chat');
  },
  pace: 25,
});

export const EnvironmentContext: Context<Environment> = createContext<Environment>(REAL);

/**
 * What the entries hand `runApp()`, and what the tests that run the app hand it too.
 *
 * `quitKey: false` because the line editor owns every printable key and `q` is a
 * letter in a message. `keyboard: true` so that a terminal that can tell Shift-Enter
 * from Enter is asked to, which is what makes it a new line there (SIG-859).
 */
export const appOptions: { keyboard: true; quitKey: false } = {
  keyboard: true,
  quitKey: false,
};

/**
 * What `--mouse` adds to a running app besides the wheel: a drag selects text, and letting go
 * copies it, over OSC 52 (SIG-856).
 *
 * The mouse is reported, so the terminal no longer selects text itself, and a conversation is
 * text somebody copies out of: this is the app doing it instead. A drag is a selection, an
 * alt-drag a rectangle, and the copy happens on release rather than on a key -- Ctrl-C is the
 * quit, Ctrl-Shift-C reaches the app as the same byte without the Kitty protocol, and the line
 * editor reads most of the rest. Release is what a terminal's own "copy on select" does,
 * and it leaves nothing to learn. `keys: false` leaves Shift-arrow to the line editor, which
 * has the focus and owns it.
 *
 * The highlight is over cells and not over text, so a wheel notch scrolls the text out from under
 * it and it stays where it was until the next click. The router never offers the notch to this
 * handler to clear it: the scroll box takes the wheel first, and the copy was made on release.
 *
 * @param app - What `runApp()` returned. A refusal to start has no renderer and is left alone.
 */
export function selectWithMouse(app: App): void {
  const { input } = app;
  if (!app.interactive || input === undefined) {
    return;
  }
  const selection = enableSelection(app.view, input, { keys: false });
  // whether an unshifted left press is down, so that only the release that ends a drag copies: a
  // release with no press behind it -- shift let go mid-click, a press outside the window -- would
  // otherwise copy whatever an earlier drag left selected
  let pressed = false;
  input.onMouse((event) => {
    if (event.kind === 'mouseup' && event.button === 'left') {
      const ended = pressed;
      pressed = false;
      // shift is the terminal's own override where it works, and `enableSelection()` leaves it alone
      if (ended && !event.shift && selection.current !== undefined) {
        selection.copy();
      }
    } else if (event.kind === 'mousedown' && event.button === 'left') {
      pressed = !event.shift;
    }
  });
}

/** What you said. */
export interface User {
  readonly id: number;
  readonly kind: 'user';
  readonly text: string;
}

/** What the assistant is saying, or said. The text grows while the reply streams. */
export interface Assistant {
  readonly id: number;
  readonly kind: 'assistant';
  /** The model that was asked, which `/model` may have changed since. */
  readonly model: string;
  /** Where the reply is: arriving, finished, or stopped by Escape or `/clear`. */
  readonly status: State<'done' | 'streaming' | 'stopped'>;
  readonly text: State<string>;
}

/** What the app says, which is not part of the conversation: a command's answer, or an error. */
export interface Note {
  readonly id: number;
  readonly kind: 'note';
  readonly text: string;
  readonly tone: 'error' | 'info';
}

export type Message = Assistant | Note | User;

/** What a root hands back once it has built the transcript. */
export interface Parts {
  /** What `ScrollBox()` returned, which the transcript is in. */
  readonly transcript: Element;
}

/** What `useChat()` hands a root. */
export interface Chat {
  /** Hands the shell what it reaches into, and gives the line the focus. */
  attach(parts: Parts): void;
  /** The width the transcript's content has, which the bubbles are drawn for. */
  readonly columns: State<number>;
  /** Whether the transcript follows its end: false once the reader has scrolled up. */
  readonly following: State<boolean>;
  readonly messages: State<readonly Message[]>;
  /** The model the next reply is from. */
  readonly model: State<string>;
  /** The scroll box's own `onResize`, which is how the width is learned. */
  onResize(control: ScrollControl): boolean;
  /** What `createRepl()` returned: its `element` is the prompt a root places. */
  readonly repl: ReplController;
}

/**
 * The text the line shows, and the keys under it, as one string each for both syntaxes.
 *
 * The one that is true until the terminal says otherwise: Alt-Enter is an escape and a return,
 * which every terminal can send, though some only with Option set to act as Meta.
 */
export const KEYS_HINT = 'Enter send, Alt-Enter new line, Up recall, / commands';

/** What it says once the terminal has granted the keyboard protocol, which is when Shift-Enter is heard. */
export const SHIFT_KEYS_HINT = 'Enter send, Shift-Enter new line, Up recall, / commands';

/** What it says while a reply is arriving, in its place. */
export const REPLYING_HINT = 'Replying. Esc stops it, PageUp reads back.';

/** A command a line that starts with `/` runs. */
interface Command {
  /** What it takes, as it is written after the name. */
  readonly args?: string;
  readonly desc: string;
  readonly name: string;
}

/** The commands, in the order the popup lists them. */
export const COMMANDS: readonly Command[] = Object.freeze([
  { desc: 'Clear the conversation', name: 'clear' },
  { desc: 'Leave, as Ctrl-D does', name: 'exit' },
  { desc: 'List the commands', name: 'help' },
  { args: '[model]', desc: 'Show the models, or switch to one', name: 'model' },
  { args: '[file]', desc: 'Write the conversation to a Markdown file', name: 'save' },
]);

/** The file `/save` writes when it is given none. */
export const SAVE_FILE = 'chat.md';

/** The first word of a line that starts with `/`, with the slash, and where it ends. */
function commandWord(line: string): { end: number; word: string } {
  const end = /^\/\S*/.exec(line)?.[0].length ?? 0;
  return { end, word: line.slice(0, end) };
}

/**
 * What the footer says about a line that starts with `/`: the usage of the command it
 * names, or the commands it could still be.
 *
 * @param line - The line, which starts with `/`.
 * @returns One row.
 */
export function slashFooter(line: string): string {
  const { end, word } = commandWord(line);
  const named = COMMANDS.find((command) => `/${command.name}` === word);
  if (named !== undefined && (end < line.length || line === word)) {
    const usage = `/${named.name}${named.args === undefined ? '' : ` ${named.args}`}`;
    return `${usage}  ${named.desc}`;
  }
  const names = COMMANDS.filter((command) => `/${command.name}`.startsWith(word)).map(
    (command) => `/${command.name}`
  );
  return names.length > 0 ? names.join('  ') : `Unknown command ${word}. /help lists them.`;
}

/**
 * Completes a command, and the model after `/model`; nothing else is completed.
 *
 * A message is prose, and a popup that opened under every word of it would be in the way
 * of what is being typed. So this answers only a line that **starts** with `/`, for the
 * word the caret is in, and a line that does not is no completions -- which is the whole
 * of a completion provider that only engages on a leading slash.
 *
 * @param line - The line.
 * @param cursor - The caret, an offset into it.
 * @returns What is on offer and the range it replaces, or nothing.
 */
export const completeCommand: AutocompleteRangeSource = (line, cursor) => {
  if (!line.startsWith('/')) {
    return undefined;
  }
  const { end, word } = commandWord(line);
  if (cursor <= end) {
    // a command that takes something ends in a space, so Tab leaves the caret where the
    // next word starts
    const items: Choice<string>[] = COMMANDS.filter((command) =>
      `/${command.name}`.startsWith(line.slice(0, cursor))
    ).map((command) => ({
      hint: command.desc,
      label: `/${command.name}`,
      value: `/${command.name}${command.args === undefined ? '' : ' '}`,
    }));
    return { from: 0, items, to: end };
  }
  if (word === '/model') {
    // the word after the command: where it starts, and whether the caret is in it
    const start = end + (line.length - end - line.slice(end).trimStart().length);
    if (start > end && start <= cursor && !/\s/.test(line.slice(start, cursor))) {
      const typed = line.slice(start, cursor);
      const stop = line.slice(start).search(/\s/);
      return {
        from: start,
        items: MODELS.filter((item) => item.name.startsWith(typed)).map((item) => ({
          hint: item.desc,
          label: item.name,
          value: item.name,
        })),
        to: stop < 0 ? line.length : start + stop,
      };
    }
  }
  return undefined;
};

/**
 * The conversation as a Markdown file: who said what, in order, and no note.
 *
 * @param messages - The transcript.
 * @returns The file's text, ending in a line break.
 */
export function transcriptMarkdown(messages: readonly Message[]): string {
  const parts: string[] = [];
  for (const message of messages) {
    if (message.kind === 'user') {
      parts.push(`**You**\n\n${message.text}`);
    } else if (message.kind === 'assistant') {
      parts.push(`**Assistant (${message.model})**\n\n${message.text.get()}`);
    }
  }
  return `${parts.join('\n\n---\n\n')}\n`;
}

/** Whether a model is one `/model` knows. */
function known(name: string): boolean {
  return MODELS.some((model) => model.name === name);
}

/**
 * Builds the chat's state for a root component, and wires its keys.
 *
 * @returns The state and the handlers.
 */
export function useChat(): Chat {
  const app = useApp();
  // always there under `runApp()`, which refuses to call a component at all
  // without a terminal to read keys from
  const input = app.input;
  if (!input) {
    throw new Error('The chat needs keys: run it with runApp() on a terminal');
  }
  const env = useContext(EnvironmentContext);

  let id = 0;
  const messages = new State<readonly Message[]>([]);
  const model = new State<string>((MODELS[0] as { name: string }).name);
  const following = new State(true);
  const replying = new State(false);
  const columns = new State(app.terminal.width);
  let transcript: Element | undefined;

  const add = (message: Message): void => {
    messages.set([...messages.get(), message]);
  };
  const note = (text: string, tone: Note['tone'] = 'info'): void => {
    add({ id: id++, kind: 'note', text, tone });
  };

  note('A simulated assistant: nothing is sent anywhere. Type a message, or / for commands.');

  const history = createHistory({
    file: env.historyFile,
    onError: (error) =>
      note(`history: ${String(error instanceof Error ? error.message : error)}`, 'error'),
  });

  // --- the assistant ---

  /** Messages sent and not yet answered, oldest first. */
  const queue: User[] = [];
  let stream: AbortController | undefined;
  let running = false;

  /** The conversation up to and including `last`, the way the assistant is shown it. */
  const turnsTo = (last: User): Turn[] => {
    const turns: Turn[] = [];
    for (const message of messages.get()) {
      if (message.kind === 'user') {
        turns.push({ role: 'user', text: message.text });
      } else if (message.kind === 'assistant') {
        turns.push({ role: 'assistant', text: message.text.get() });
      }
      if (message === last) {
        break;
      }
    }
    return turns;
  };

  /** Answers what is in the queue, one reply at a time, which is the only loop there is. */
  const answer = async (): Promise<void> => {
    running = true;
    replying.set(true);
    try {
      for (let asked = queue.shift(); asked !== undefined; asked = queue.shift()) {
        const reply: Assistant = {
          id: id++,
          kind: 'assistant',
          model: model.get(),
          status: new State<'done' | 'streaming' | 'stopped'>('streaming'),
          text: new State(''),
        };
        add(reply);
        const controller = new AbortController();
        stream = controller;
        try {
          for await (const piece of streamReply(turnsTo(asked), {
            model: reply.model,
            pace: env.pace,
            signal: controller.signal,
          })) {
            reply.text.set(reply.text.get() + piece);
          }
          reply.status.set(controller.signal.aborted ? 'stopped' : 'done');
        } catch (error) {
          reply.status.set('stopped');
          note(String(error instanceof Error ? error.message : error), 'error');
        } finally {
          stream = undefined;
        }
      }
    } finally {
      running = false;
      replying.set(false);
    }
  };

  const send = (text: string): void => {
    const sent: User = { id: id++, kind: 'user', text };
    add(sent);
    queue.push(sent);
    if (!running) {
      void answer();
    }
  };

  /** Stops the reply that is arriving, and goes on to the next message waiting. */
  const stop = (): void => {
    stream?.abort();
  };

  // --- the commands ---

  const run = (line: string): void => {
    const [word = '', ...rest] = line.trim().split(/\s+/);
    const argument = rest.join(' ');
    switch (word) {
      case '/clear': {
        queue.length = 0;
        stop();
        messages.set([]);
        note('The conversation is cleared.');
        break;
      }
      case '/exit': {
        app.exit(0);
        break;
      }
      case '/help': {
        note(
          [
            ...COMMANDS.map(
              (command) =>
                `/${command.name}${command.args === undefined ? '' : ` ${command.args}`}  ${command.desc}`
            ),
            'Esc stops a reply. PageUp reads back, and PageDown follows the end again.',
          ].join('\n')
        );
        break;
      }
      case '/model': {
        if (argument === '') {
          note(
            MODELS.map(
              (item) => `${item.name === model.get() ? '*' : ' '} ${item.name}  ${item.desc}`
            ).join('\n')
          );
        } else if (known(argument)) {
          model.set(argument);
          note(`Now talking to ${argument}.`);
        } else {
          note(`There is no model called ${argument}. /model lists them.`, 'error');
        }
        break;
      }
      case '/save': {
        const file = argument === '' ? SAVE_FILE : argument;
        const count = messages.get().filter((message) => message.kind !== 'note').length;
        if (count === 0) {
          note('There is nothing to save yet.');
          break;
        }
        try {
          writeFileSync(resolve(env.directory, file), transcriptMarkdown(messages.get()));
          note(`Saved ${count} ${count === 1 ? 'message' : 'messages'} to ${file}.`);
        } catch (error) {
          // the code and not the message, which holds the whole path and is wider than a note
          const code = (error as NodeJS.ErrnoException).code;
          note(`Could not save ${file} (${code ?? String(error)}).`, 'error');
        }
        break;
      }
      default: {
        note(`Unknown command ${word}. /help lists them.`, 'error');
      }
    }
  };

  // --- the line ---

  const repl = createRepl({
    completer: completeCommand,
    footer: (line) => {
      if (line.startsWith('/')) {
        return slashFooter(line);
      }
      if (replying.get()) {
        return REPLYING_HINT;
      }
      // read here, in the footer, because the answer arrives after the first frame: the
      // hint starts as the one that is true everywhere and changes when the terminal says
      return input.keyboard.get() ? SHIFT_KEYS_HINT : KEYS_HINT;
    },
    history,
    // both always, so that a terminal that grants the protocol still has Alt-Enter, and one
    // that does not has nothing bound to a key it cannot send
    newline: ['shift+enter', 'alt+enter'],
    onExit: () => app.exit(0),
    onSubmit: (line) => {
      // what you send, and what a command answers, is what you came to see. A reply that
      // starts later is not: it is added to a transcript the reader may have scrolled away
      // from, and must not take them back to the end
      following.set(true);
      // the first character decides, before anything is trimmed, so that a leading space
      // is how a message starts with a slash. Then a message is trimmed at both ends: a
      // space at either end is not something anybody meant to send, and a bubble drew the
      // leading ones and dropped the trailing ones. The indentation of a later line is
      // kept, since a message of several lines may be code
      if (line.startsWith('/')) {
        run(line);
      } else {
        send(line.trim());
      }
    },
    popup: 'above',
    prompt: '> ',
    props: { class: 'prompt' },
  });

  // --- the keys ---

  const scroll = (pages: number): void => {
    const viewport = transcript === undefined ? undefined : scrollControl(transcript)?.viewport;
    if (viewport !== undefined) {
      const page = Math.max(1, (viewport.box?.height ?? 8) - 1);
      // the box follows the end and pauses when this scrolls up, so reaching the bottom
      // again is what resumes it
      scrollBy(viewport, 0, pages * page);
    }
  };

  const off = [
    input.fallback('escape', stop, { description: 'stop the reply', priority: 4 }),
    input.fallback('pageup', () => scroll(-1), { description: 'scroll up', priority: 2 }),
    input.fallback('pagedown', () => scroll(1), { description: 'scroll down', priority: 2 }),
  ];
  onCleanup(() => {
    for (const fn of off) {
      fn();
    }
    queue.length = 0;
    stream?.abort();
  });
  void app.exited.then(() => {
    queue.length = 0;
    stream?.abort();
  });

  return {
    attach(parts: Parts): void {
      transcript = parts.transcript;
      app.input?.focus.focus(repl.element);
    },
    columns,
    following,
    messages,
    model,
    onResize(control: ScrollControl): boolean {
      const viewport = control.viewport;
      const next = viewport.content?.width ?? viewport.box?.width ?? 0;
      if (next <= 0 || next === columns.get()) {
        return false;
      }
      columns.set(next);
      return true;
    },
    repl,
  };
}

/**
 * The words above a bubble: who is speaking, and what became of the reply.
 *
 * Shared by both roots and read in an effect, so it follows `status` as the reply
 * finishes or is stopped.
 *
 * @param message - What is shown.
 * @returns The label.
 */
export function whoLabel(message: Assistant | User): string {
  if (message.kind === 'user') {
    return 'you';
  }
  return message.status.get() === 'stopped' ? `${message.model} (stopped)` : message.model;
}

/** The lines of a text, with an empty one held open by a space so that it keeps its row. */
export function linesOf(value: string): string[] {
  return value.split('\n').map((line) => (line === '' ? ' ' : line));
}
