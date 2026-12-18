/**
 * The shell's root component, in JSX.
 *
 * `root.ui.ts` beside it is the same component in the `ui` tag -- the same
 * elements, signals and handlers in the same order, though not the same lines --
 * and the smoke test asserts that the two draw the same screen. JSX is what an
 * editor can check, every prop of `Repl` and `ScrollBox` included, and what it
 * costs is a build: this file only ever runs as `sigil build` wrote it.
 * Everything but the markup is `shell.ts`'s, which both twins call.
 *
 * The one component of the framework's that does the work is `Repl()`, placed in
 * a column under a scroll box: the same editor `repl()` mounts inline, with the
 * popup opening upward from the word and the help pane as its footer.
 */

import {
  type Block,
  type Entry,
  type Help,
  KEYS_HINT,
  paneOf,
  type Shell,
  START_HINT,
  useShell,
} from './shell.ts';
import { Repl, ScrollBox } from '@ttylabs/sigil/components';
import { tableView } from '@ttylabs/sigil/components/table';
import type { Element } from '@ttylabs/sigil/element';
import { For } from '@ttylabs/sigil/renderer';

export { stylesheet } from './common.ts';

/** What a command put in the transcript: text, a table or a record. */
function BlockView(props: { block: Block }): Element {
  const { block } = props;
  if (block.kind === 'table') {
    return (
      <box class="block">{tableView(block.rows, { columns: [...block.columns] }).element}</box>
    );
  }
  if (block.kind === 'record') {
    return (
      <box class="block">
        {block.fields.map(([name, value]) => (
          <box class="field">
            <text class="field-name sigil-accent" width={block.width}>
              {name}
            </text>
            <text>{value}</text>
          </box>
        ))}
      </box>
    );
  }
  return (
    <box class="block">
      {block.text.split('\n').map((line) => (
        <text class={block.stream === 'err' ? 'sigil-error' : undefined}>{line}</text>
      ))}
    </box>
  );
}

/** A line that was typed, as it was echoed, and what it printed under it. */
function EntryView(props: { entry: Entry; prompt: string }): Element {
  const { entry, prompt } = props;
  return (
    <box class="entry">
      <box class="echo">
        <text class="sigil-accent">{prompt}</text>
        <text>{entry.line}</text>
        <text class="sigil-muted">{() => (entry.code.get() === undefined ? ' ...' : '')}</text>
        <text class="sigil-error">
          {() => {
            const code = entry.code.get();
            return code === undefined || code === 0 ? '' : ` exit ${code}`;
          }}
        </text>
      </box>
      <For each={() => entry.blocks.get()} props={{ class: 'blocks' }}>
        {(block: Block) => <BlockView block={block} />}
      </For>
    </box>
  );
}

/**
 * The help pane, under the line: the usage with the part the cursor is in marked,
 * what the command is for, the option or argument under the cursor, its choices,
 * and the keys. A fixed height, so the line does not move as the help changes
 * under it; the whole help screen is behind F1.
 */
function Pane(props: { help: Help }): Element {
  const pane = paneOf(props.help);
  return (
    <box class="pane" selectable={false}>
      {pane.usage === undefined ? (
        <text class="sigil-muted">{START_HINT}</text>
      ) : (
        <box class="parts">
          {pane.usage.map((part) => (
            <text class={part.current ? 'usage-current sigil-accent' : undefined}>{part.text}</text>
          ))}
        </box>
      )}
      <text class="sigil-muted">{pane.desc ?? ''}</text>
      {pane.detail === undefined ? (
        <text> </text>
      ) : (
        <box class="detail">
          <text class="sigil-accent">{pane.detail.label}</text>
          <text>{pane.detail.desc ?? ''}</text>
          <text class="sigil-muted">{pane.detail.note ?? ''}</text>
        </box>
      )}
      {pane.choices === undefined ? (
        <text> </text>
      ) : (
        <box class="choices">
          <text class="sigil-muted">choices</text>
          {pane.choices.map((choice) => (
            <text class={choice.match ? 'choice-match sigil-accent' : undefined}>
              {choice.label}
            </text>
          ))}
        </box>
      )}
      <text class="sigil-muted">{KEYS_HINT}</text>
    </box>
  );
}

/**
 * The shell: a header, the transcript, and the prompt with its popup above it and
 * its help pane below.
 *
 * @returns The screen.
 */
export function App(): Element {
  const shell: Shell = useShell();

  const entries = (
    <For each={() => shell.entries.get()} props={{ class: 'entries' }}>
      {(entry: Entry) => <EntryView entry={entry} prompt={shell.prompt} />}
    </For>
  );
  const transcript = <ScrollBox props={{ class: 'transcript' }} children={() => entries} tail />;
  const repl = (
    <Repl
      completer={shell.completer}
      footer={(line: string, cursor: number) => <Pane help={shell.help(line, cursor)} />}
      history={shell.history}
      isContinued={shell.isContinued}
      onExit={shell.onExit}
      onSubmit={shell.onSubmit}
      popup="above"
      prompt={shell.prompt}
      props={{ class: 'shell' }}
    />
  );

  const root = (
    <box class="app">
      <box class="header" selectable={false}>
        <text class="brand sigil-accent">cloud-shell</text>
        <text class="sigil-muted">a simulated cloud: nothing here is real</text>
      </box>
      {transcript}
      {repl}
    </box>
  );

  shell.attach({ repl, transcript });
  return root;
}
