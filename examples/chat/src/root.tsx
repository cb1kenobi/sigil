/**
 * The chat's root component, in JSX.
 *
 * `root.ui.ts` beside it is the same component in the `ui` tag -- the same
 * elements, signals and handlers in the same order, though not the same lines --
 * and the smoke test asserts that the two draw the same screen. JSX is what an
 * editor can check, every prop of `ScrollBox` included, and what it costs is a
 * build: this file only ever runs as `sigil build` wrote it. Everything but the
 * markup is `chat.ts`'s, which both twins call.
 *
 * The screen is a header, a scroll box of bubbles that follows its end, and the
 * prompt under it: yours on the right, the assistant's on the left, and the prompt a
 * `createRepl()` line whose popup opens upward when a message starts with `/`.
 */

import { AssistantBody } from './body.ts';
import { type Chat, linesOf, type Message, useChat, whoLabel } from './chat.ts';
import { Messages } from './transcript.ts';
import { ScrollBox } from '@ttylabs/sigil/components';
import type { Element } from '@ttylabs/sigil/element';

export { stylesheet } from './common.ts';

/** One entry of the transcript: a bubble on a side, or a note from the app. */
function MessageView(props: { chat: Chat; message: Message }): Element {
  const { chat, message } = props;
  if (message.kind === 'note') {
    return (
      <box class="note">
        {linesOf(message.text).map((line) => (
          <text class={message.tone === 'error' ? 'sigil-error' : 'sigil-muted'}>{line}</text>
        ))}
      </box>
    );
  }
  if (message.kind === 'user') {
    return (
      <box class="message message-user">
        <text class="who-user">{whoLabel(message)}</text>
        <box class="bubble bubble-user">
          {linesOf(message.text).map((line) => (
            <text>{line}</text>
          ))}
        </box>
      </box>
    );
  }
  return (
    <box class="message message-assistant">
      <text class="who-assistant">{() => whoLabel(message)}</text>
      <box class="bubble bubble-assistant">
        <AssistantBody columns={chat.columns} message={message} />
      </box>
    </box>
  );
}

/**
 * The chat: a header, the conversation, and the prompt.
 *
 * @returns The screen.
 */
export function App(): Element {
  const chat: Chat = useChat();

  const messages = (
    <Messages
      row={(message: Message) => <MessageView chat={chat} message={message} />}
      transcript={chat.transcript}
    />
  );
  const transcript = (
    <ScrollBox
      props={{ class: 'transcript' }}
      children={() => messages}
      onResize={chat.onResize}
      onScroll={chat.onScroll}
      tail={chat.following}
    />
  );

  const root = (
    <box class="app">
      <box class="header" selectable={false}>
        <text class="brand sigil-accent">chat</text>
        <text class="sigil-muted">{() => chat.model.get()}</text>
        <text class="sigil-muted">
          {() => (chat.following.get() ? '' : 'scrolled up: PageDown follows')}
        </text>
      </box>
      {transcript}
      {chat.repl.element}
    </box>
  );

  chat.attach({ transcript });
  return root;
}
