/**
 * The shell's root component, in the `ui` tag.
 *
 * The same component as `root.tsx` -- the same elements, signals and handlers in
 * the same order, though not the same lines -- and the smoke test asserts that the
 * two draw the same screen. This one runs as it is: `node src/ui.ts`, with Node
 * stripping the types and nothing else in between. Everything but the markup is
 * `shell.ts`'s, which both twins call.
 *
 * A component is interpolated rather than named (`<${Repl} />`), because a tag has
 * no scope to look a name up in; host elements stay bare.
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
import { ui } from '@ttylabs/sigil/template';

export { stylesheet } from './common.ts';

/** What a command put in the transcript: text, a table or a record. */
function BlockView(props: { block: Block }): Element {
  const { block } = props;
  if (block.kind === 'table') {
    return ui`<box class="block">${tableView(block.rows, { columns: [...block.columns] }).element}</box>`;
  }
  if (block.kind === 'record') {
    return ui`<box class="block">${block.fields.map(
      ([name, value]) => ui`<box class="field">
        <text class="field-name sigil-accent" width=${block.width}>${name}</text>
        <text>${value}</text>
      </box>`
    )}</box>`;
  }
  return ui`<box class="block">${block.text
    .split('\n')
    .map(
      (line) => ui`<text class=${block.stream === 'err' ? 'sigil-error' : undefined}>${line}</text>`
    )}</box>`;
}

/** A line that was typed, as it was echoed, and what it printed under it. */
function EntryView(props: { entry: Entry; prompt: string }): Element {
  const { entry, prompt } = props;
  return ui`<box class="entry">
    <box class="echo">
      <text class="sigil-accent">${prompt}</text>
      <text>${entry.line}</text>
      <text class="sigil-muted">${() => (entry.code.get() === undefined ? ' ...' : '')}</text>
      <text class="sigil-error">${() => {
        const code = entry.code.get();
        return code === undefined || code === 0 ? '' : ` exit ${code}`;
      }}</text>
    </box>
    <${For} each=${() => entry.blocks.get()} props=${{ class: 'blocks' }}>${(block: Block) =>
      ui`<${BlockView} block=${block} />`}</>
  </box>`;
}

/**
 * The help pane, under the line: the usage with the part the cursor is in marked,
 * what the command is for, the option or argument under the cursor, its choices,
 * and the keys. A fixed height, so the line does not move as the help changes
 * under it; the whole help screen is behind F1.
 */
function Pane(props: { help: Help }): Element {
  const pane = paneOf(props.help);
  const usage =
    pane.usage === undefined
      ? ui`<text class="sigil-muted">${START_HINT}</text>`
      : ui`<box class="parts">${pane.usage.map(
          (part) =>
            ui`<text class=${part.current ? 'usage-current sigil-accent' : undefined}>${part.text}</text>`
        )}</box>`;
  const detail =
    pane.detail === undefined
      ? ui`<text> </text>`
      : ui`<box class="detail">
          <text class="sigil-accent">${pane.detail.label}</text>
          <text>${pane.detail.desc ?? ''}</text>
          <text class="sigil-muted">${pane.detail.note ?? ''}</text>
        </box>`;
  const choices =
    pane.choices === undefined
      ? ui`<text> </text>`
      : ui`<box class="choices">
          <text class="sigil-muted">choices</text>
          ${pane.choices.map(
            (choice) =>
              ui`<text class=${choice.match ? 'choice-match sigil-accent' : undefined}>${choice.label}</text>`
          )}
        </box>`;
  return ui`<box class="pane" selectable=${false}>
    ${usage}
    <text class="sigil-muted">${pane.desc ?? ''}</text>
    ${detail}
    ${choices}
    <text class="sigil-muted">${KEYS_HINT}</text>
  </box>`;
}

/**
 * The shell: a header, the transcript, and the prompt with its popup above it and
 * its help pane below.
 *
 * @returns The screen.
 */
export function App(): Element {
  const shell: Shell = useShell();

  const entries = ui`<${For} each=${() => shell.entries.get()} props=${{ class: 'entries' }}>${(
    entry: Entry
  ) => ui`<${EntryView} entry=${entry} prompt=${shell.prompt} />`}</>`;
  const transcript = ui`<${ScrollBox}
    props=${{ class: 'transcript' }}
    children=${() => entries}
    tail=${true}
  />`;
  const repl = ui`<${Repl}
    completer=${shell.completer}
    footer=${(line: string, cursor: number) => ui`<${Pane} help=${shell.help(line, cursor)} />`}
    history=${shell.history}
    isContinued=${shell.isContinued}
    onExit=${shell.onExit}
    onSubmit=${shell.onSubmit}
    popup="above"
    prompt=${shell.prompt}
    props=${{ class: 'shell' }}
  />`;

  const root = ui`<box class="app">
    <box class="header" selectable=${false}>
      <text class="brand sigil-accent">cloud-shell</text>
      <text class="sigil-muted">a simulated cloud: nothing here is real</text>
    </box>
    ${transcript}
    ${repl}
  </box>`;

  shell.attach({ repl, transcript });
  return root;
}
