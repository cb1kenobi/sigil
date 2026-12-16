/**
 * The chat's root component, in the `ui` tag.
 *
 * The same component as `root.tsx` -- the same elements, signals and handlers in
 * the same order, though not the same lines -- and the smoke test asserts that the
 * two draw the same screen. This one runs as it is: `node src/ui.ts`, with Node
 * stripping the types and nothing else in between. Everything but the markup is
 * `chat.ts`'s, which both twins call.
 *
 * A component is interpolated rather than named (`<${AssistantBody} />`), because a
 * tag has no scope to look a name up in; host elements stay bare.
 */

import { AssistantBody } from './body.ts';
import { type Chat, linesOf, type Message, useChat, whoLabel } from './chat.ts';
import { Messages } from './transcript.ts';
import { ScrollBox } from '@ttylabs/sigil/components';
import type { Element } from '@ttylabs/sigil/element';
import { ui } from '@ttylabs/sigil/template';

export { stylesheet } from './common.ts';

/** One entry of the transcript: a bubble on a side, or a note from the app. */
function MessageView(props: { chat: Chat; message: Message }): Element {
  const { chat, message } = props;
  if (message.kind === 'note') {
    return ui`<box class="note">${linesOf(message.text).map(
      (line) =>
        ui`<text class=${message.tone === 'error' ? 'sigil-error' : 'sigil-muted'}>${line}</text>`
    )}</box>`;
  }
  if (message.kind === 'user') {
    return ui`<box class="message message-user">
      <text class="who-user">${whoLabel(message)}</text>
      <box class="bubble bubble-user">${linesOf(message.text).map(
        (line) => ui`<text>${line}</text>`
      )}</box>
    </box>`;
  }
  return ui`<box class="message message-assistant">
    <text class="who-assistant">${() => whoLabel(message)}</text>
    <box class="bubble bubble-assistant">
      <${AssistantBody} columns=${chat.columns} message=${message} />
    </box>
  </box>`;
}

/**
 * The chat: a header, the conversation, and the prompt.
 *
 * @returns The screen.
 */
export function App(): Element {
  const chat: Chat = useChat();

  const messages = ui`<${Messages}
    row=${(message: Message) => ui`<${MessageView} chat=${chat} message=${message} />`}
    transcript=${chat.transcript}
  />`;
  const transcript = ui`<${ScrollBox}
    props=${{ class: 'transcript' }}
    children=${() => messages}
    onResize=${chat.onResize}
    onScroll=${chat.onScroll}
    tail=${chat.following}
  />`;

  const root = ui`<box class="app">
    <box class="header" selectable=${false}>
      <text class="brand sigil-accent">chat</text>
      <text class="sigil-muted">${() => chat.model.get()}</text>
      <text class="sigil-muted">${() => (chat.following.get() ? '' : 'scrolled up: PageDown follows')}</text>
    </box>
    ${transcript}
    ${chat.repl.element}
  </box>`;

  chat.attach({ transcript });
  return root;
}
