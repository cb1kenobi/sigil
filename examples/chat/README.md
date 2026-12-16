# Chat

A full-screen chat in the shape of ChatGPT and Claude: a conversation of message
bubbles, yours on the right and the assistant's on the left, over a prompt at the
bottom. The assistant is simulated, so there is no network, no key and no
dependency: it answers with canned Markdown, a few characters at a time, so that a
bubble grows on screen as it is written.

```console
$ pnpm build
$ pnpm start        # the JSX twin, built by sigil build
$ pnpm start:ui     # the ui-tag twin, run by plain node
$ pnpm start --mouse   # the wheel scrolls the transcript
```

Run these from this directory. Leave with `/exit`, or Ctrl-D on an empty line, which
end with 0, or with Ctrl-C, which ends with 130. `q` is a letter here. Without a
terminal on both ends, `runApp()` refuses: one line on stderr, and exit 1.

The mouse is off unless you pass `--mouse`. While a terminal reports the mouse to an
app, it stops doing its own text selection, and copying a reply out of a conversation
is half of why you keep one -- so with `--mouse` the app selects for itself: a drag
selects, and letting go copies it to the clipboard, and an alt-drag selects a rectangle.
The copy is an OSC 52 sequence, which the terminal has to accept: iTerm2 asks for
"Applications in terminal may access clipboard" in its settings, and tmux
needs `set -g set-clipboard on`. The header and the key hint under the line are not selectable. There is no answer to a
copy, so nothing says whether it arrived. In iTerm2 alt-drag is the terminal's own
selection, which is what option does there, and it never reaches the app.

## Try

```text
hello
write me some code
how do I install it
show me a json config
compare the models in a table
/model sigil-mini
/save notes.md
```

Anything else gets one of two general replies. What a reply says is chosen by the
words in your message and nothing else.

## What the screen shows

- **Bubbles**: yours is as wide as your words, and the assistant's is four fifths of the
  window from the first word of a reply, so a reply grows down and nothing beside it
  moves. Both are laid out again when the window is resized: a code block is folded to
  the new width and a paragraph wraps to it. Who spoke is said by the **side** a bubble
  is on and by its **border**, cyan for you and magenta for the assistant, with the name
  above each in its colour and nothing behind the words. At colour level 0 the side and
  the labels are what is left.
- **A reply is Markdown**: headings, lists, tables and quotes, and a fenced code
  block highlighted by the language its fence names. It is drawn again every time a
  piece arrives, so a `**` that has not closed yet is two asterisks until it does.
- **The transcript follows the end** while you are at the bottom. PageUp reads back
  and it stops following, so what you are reading stays where it is while the reply
  fills in below it, and the header says `scrolled up`. PageDown to the end follows
  again, and so does sending a message. With `--mouse`, the wheel over the transcript
  does the same: a notch up stops it following and a notch down to the end resumes.
- **A message sent while a reply is arriving** is shown at once and answered when that
  reply has finished. **Escape** stops the reply that is arriving, and the next
  message waiting is answered.
- **History** is what you typed, which is not the transcript: Up recalls your last
  message and never the assistant's. It is kept in the state directory
  (`$XDG_STATE_HOME/chat/history`) and shared with any other chat running, and a
  message of several lines comes back as several lines.
- **Commands** start with a slash, and only a slash at the very start of the message.
  They complete from a popup above the line and show their usage in the footer. A
  message that has to begin with a slash starts with a space, which is not sent: a
  message is trimmed at both ends, and keeps the indentation of its later lines.

| Command          | Does                                                                       |
| ---------------- | -------------------------------------------------------------------------- |
| `/clear`         | Clears the conversation, and stops a reply that is arriving                |
| `/exit`          | Leaves                                                                     |
| `/help`          | Lists the commands                                                         |
| `/model [model]` | Shows the models, or switches to one: `sigil-1`, `sigil-mini`, `sigil-pro` |
| `/save [file]`   | Writes the conversation to a Markdown file, `chat.md` by default           |

## Keys

| Key              | Does                                                    |
| ---------------- | ------------------------------------------------------- |
| Enter            | Send the message                                        |
| Shift-Enter      | Start a new line in it (see below)                      |
| Alt-Enter        | Start a new line in it (see below)                      |
| Up, Down         | Walk the history, or the popup where one is open        |
| Tab              | Complete a command, or a model after `/model`           |
| Escape           | Stop the reply that is arriving                         |
| PageUp, PageDown | Scroll the transcript                                   |
| Wheel            | Scroll the transcript, with `--mouse`                   |
| Drag, Alt-drag   | Select and copy, with `--mouse`: text, then a rectangle |
| Ctrl-D           | On an empty line, leave                                 |
| Ctrl-C           | Leave, with 130                                         |

**Shift-Enter is the new line where the terminal can report it**, and the line under the
prompt says so. The chat asks the terminal for the Kitty keyboard protocol (kitty, Ghostty,
WezTerm, foot, Alacritty, iTerm2), and when the terminal answers the footer changes from
`Alt-Enter new line` to `Shift-Enter new line`. Where it does not answer -- Terminal.app,
xterm, a multiplexer that does not pass extended keys through -- Shift-Enter is the same
byte as Enter, and Alt-Enter is the new line: an escape and a return, which every terminal
can send, though Terminal.app and iTerm2 send it only with Option set to act as Meta or
Esc+. Alt-Enter keeps working where Shift-Enter does too.

## How it is made

`src/assistant.ts` is the simulated assistant and has no screen in it.
**`streamReply()` is the one function an app would replace** to connect a real model:
the conversation in, pieces of text out, a stop when its `signal` is aborted. Nothing
else knows the answer is canned. `src/chat.ts` is the state and the glue -- the commands,
the queue of messages waiting for an answer, the keys -- around `createRepl()`, which is
the same editor `Repl()` places, and `src/body.ts` draws a reply with `markdownView()`.
`src/transcript.ts` builds only the messages near the view -- a reply is about a hundred
elements once its Markdown is drawn, and three hundred of them made about half of the streamed
pieces take longer than a frame -- and `scripts/benchmark.js` is what measures it: `pnpm build && node
examples/chat/scripts/benchmark.js`. `src/root.tsx` and `src/root.ui.ts` are the same markup in the two
syntaxes.
`examples/AGENTS.md` records the decisions.
