/**
 * The assistant, which is simulated: canned replies, written as Markdown and
 * streamed a few characters at a time.
 *
 * **`streamReply()` is the one function an app would replace** to connect a real
 * model. It takes the conversation and says which model, and hands back the reply
 * as pieces of text that arrive over time; nothing else in the example knows the
 * answer is canned. A real one would call an API and yield what its stream yields,
 * and what the screen does with a piece -- append it, draw the Markdown again,
 * follow the end -- would not change. There is no `--provider` seam beside it:
 * that is a different example, with a key to keep and a network to fail.
 *
 * Nothing here reads a clock or a random number except to wait, so a test knows
 * what a reply says and how it is cut.
 */

/** Who said a thing. */
export type Role = 'assistant' | 'user';

/** One turn of the conversation, as the assistant is shown it. */
export interface Turn {
  readonly role: Role;
  readonly text: string;
}

/** A model the conversation can be switched to. */
export interface Model {
  readonly desc: string;
  readonly name: string;
}

/** What `/model` offers. The first is the one a session starts on. */
export const MODELS: readonly Model[] = Object.freeze([
  { desc: 'balanced, and the default', name: 'sigil-1' },
  { desc: 'quick, and keeps it short', name: 'sigil-mini' },
  { desc: 'slower, and says everything', name: 'sigil-pro' },
]);

/** What a reply is asked with. */
export interface ReplyOptions {
  /** The model asked, one of {@link MODELS}. */
  readonly model: string;
  /** How long to wait between pieces, in milliseconds: how fast the assistant types. */
  readonly pace: number;
  /** Aborted when the reply is stopped, or the app ends. */
  readonly signal: AbortSignal;
}

/** Waits, and stops waiting the moment the signal says so. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

/**
 * How many characters each piece of a reply is: a few, and not the same few each
 * time, so that a bubble grows the way one fed by a model does rather than by a metronome.
 */
const SIZES = [3, 5, 2, 6, 4] as const;

/**
 * A reply cut into the pieces it arrives in.
 *
 * Whole characters, never half of a pair: a piece is cut by code point, so an emoji or
 * a character outside the basic plane is not split between two of them.
 *
 * @param text - The whole reply.
 * @returns The pieces, which join back to `text`.
 */
export function pieces(text: string): string[] {
  const out: string[] = [];
  const points = [...text];
  for (let at = 0, i = 0; at < points.length; i++) {
    const size = SIZES[i % SIZES.length] as number;
    out.push(points.slice(at, at + size).join(''));
    at += size;
  }
  return out;
}

/** A canned reply, and the words in the last message that choose it. */
interface Canned {
  readonly text: string;
  readonly when: RegExp;
}

const CODE = [
  'Here is a debounce in TypeScript. It waits until calls stop arriving, then runs once:',
  '',
  '```ts',
  'export function debounce<Args extends unknown[]>(',
  '  fn: (...args: Args) => void,',
  '  wait: number',
  '): (...args: Args) => void {',
  '  let timer: ReturnType<typeof setTimeout> | undefined;',
  '  return (...args) => {',
  '    clearTimeout(timer);',
  '    timer = setTimeout(() => fn(...args), wait);',
  '  };',
  '}',
  '```',
  '',
  'A few things worth knowing about it:',
  '',
  '- **Each call resets the timer**, so a burst of calls runs `fn` once.',
  '- The arguments of the *last* call are the ones it runs with.',
  '- It never runs `fn` on the leading edge. Add a `leading` option if you need that.',
].join('\n');

const SHELL = [
  'You can install it and try it in three commands:',
  '',
  '```sh',
  'npm install --save-dev @ttylabs/cli',
  'npx sigil new my-app',
  'cd my-app && npm start',
  '```',
  '',
  'The first adds the toolchain, the second scaffolds an app and the third runs it.',
  'If a step fails, paste the **error** here and I will help read it.',
].join('\n');

const JSON_REPLY = [
  'A minimal `sigil.json` for an app that is built and shipped looks like this:',
  '',
  '```json',
  '{',
  '  "external": ["oxc-parser"],',
  '  "sourcemap": false',
  '}',
  '```',
  '',
  '`external` names what the bundle should *not* include, and `sourcemap` is off unless',
  'you want a `.map` file beside each chunk.',
].join('\n');

const TABLE = [
  'Here is how the three models compare:',
  '',
  '| Model | Speed | Depth | Best for |',
  '| ----- | ----- | ----- | -------- |',
  '| `sigil-mini` | fast | shallow | quick questions |',
  '| `sigil-1` | medium | medium | most things |',
  '| `sigil-pro` | slow | deep | long reasoning |',
  '',
  'Switch with `/model <name>`. The conversation stays, and the next reply is from the new one.',
].join('\n');

const GREETING = [
  'Hello! I am a **simulated** assistant: my replies are canned and I need no network.',
  '',
  'Try asking for:',
  '',
  '1. some `code`, such as a TypeScript function',
  '2. a `shell` command to run',
  '3. a `json` config',
  '4. a `table` comparing the models',
  '',
  'Or type `/help` to see the commands. A line that starts with `/` is a command, and',
  'everything else is a message to me.',
].join('\n');

/** Replies that are picked by what was asked, most specific first. */
const CANNED: readonly Canned[] = [
  { text: CODE, when: /\b(code|function|typescript|ts|debounce|snippet)\b/i },
  { text: SHELL, when: /\b(shell|bash|install|command|terminal|npm)\b/i },
  { text: JSON_REPLY, when: /\b(json|config|configuration|settings)\b/i },
  { text: TABLE, when: /\b(table|compare|comparison|models?)\b/i },
  { text: GREETING, when: /\b(hello|hi|hey|help|start)\b/i },
];

/** What is said to anything else, in turn, so that two such questions are answered differently. */
const GENERIC = [
  [
    'That is a good question, and I can only give a **canned** answer to it.',
    '',
    'What a real model would do here is read the whole conversation and write something new.',
    'This one picks a reply by the words in your message, so ask about `code`, a `shell`',
    'command, `json` or a `table` to see how a longer answer is drawn.',
  ].join('\n'),
  [
    'I do not have a better answer than the last one, but here is what the screen is doing:',
    '',
    '> Each piece of this reply is appended to the bubble, and the Markdown is drawn again.',
    '',
    'The transcript follows the end while you are at the bottom. Press `PageUp` to read back and',
    'it stops following; press `PageDown` to the end and it follows again.',
  ].join('\n'),
] as const;

/**
 * What the assistant says to a message.
 *
 * @param turns - The conversation so far, the message being answered last.
 * @param model - The model asked.
 * @returns The whole reply, as Markdown.
 */
export function replyTo(turns: readonly Turn[], model: string): string {
  const asked = turns.filter((turn) => turn.role === 'user');
  const last = asked.at(-1)?.text ?? '';
  const canned = CANNED.find((entry) => entry.when.test(last));
  const text =
    canned?.text ?? (GENERIC[(Math.max(1, asked.length) - 1) % GENERIC.length] as string);
  // the mini model is short: the first paragraph and no more, which is the answer a model
  // that was asked to be brief gives. Every reply opens with a sentence, so the cut is never
  // inside a code fence, which `replyTo()`'s test holds for each of them
  if (model === 'sigil-mini') {
    return text.split('\n\n')[0] as string;
  }
  return text;
}

/**
 * Streams the assistant's reply to a conversation. **This is the function to replace.**
 *
 * A real model's version is the same shape: the conversation in, pieces of text out
 * as they arrive, and a stop when `signal` is aborted. The pieces are appended to a
 * bubble in the order they arrive and the Markdown is read again each time, so
 * a piece may end anywhere -- in the middle of a word, of a `**`, of a code fence.
 *
 * @param turns - The conversation, the message being answered last.
 * @param options - The model, the pace and the signal that stops the reply.
 * @yields The reply, a few characters at a time.
 */
export async function* streamReply(
  turns: readonly Turn[],
  options: ReplyOptions
): AsyncGenerator<string, void, undefined> {
  const { model, pace, signal } = options;
  // the models differ in how fast they type, as much as in what they say
  const wait = pace * (model === 'sigil-mini' ? 0.5 : model === 'sigil-pro' ? 2 : 1);
  for (const piece of pieces(replyTo(turns, model))) {
    await sleep(wait, signal);
    if (signal.aborted) {
      return;
    }
    yield piece;
  }
}
