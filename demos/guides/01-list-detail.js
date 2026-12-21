/**
 * A list with a detail pane.
 *
 *   node demos/guides/01-list-detail.js         <- arrows move, q quits
 *   node demos/guides/01-list-detail.js | cat   <- refuses: one line on stderr, exit 1
 */
import { runApp, useApp } from '@ttylabs/sigil/app';
import { ListView } from '@ttylabs/sigil/components/list-view';
import { onMount } from '@ttylabs/sigil/renderer';
import { Computed, State } from '@ttylabs/sigil/signals';
import { ui } from '@ttylabs/sigil/template';
import { fileURLToPath } from 'node:url';

export const stylesheet = `
  .app { flex-direction: column; flex-grow: 1; border: round; border-color: gray }
  .body { flex-direction: row; flex-grow: 1 }
  .list { width: 18 }
  .detail { flex-direction: column; flex-grow: 1; padding: 0 1 }
  .title { font-weight: bold }
  .hint { color: gray; padding: 0 1 }
`;

export const MODULES = [
  { name: 'parser', note: 'Commands, options and arguments.' },
  { name: 'canvas', note: 'A grid of cells, painted by diff.' },
  { name: 'layout', note: 'Flexbox, over whole cells.' },
];

export function App() {
  const app = useApp();
  // the cursor, held by key: the list writes it, and the detail pane reads it
  const current = new State('parser');
  const selected = new Computed(() => MODULES.find((item) => item.name === current.get()));

  const list = ListView({
    current,
    items: MODULES,
    key: (item) => item.name,
    props: { class: 'list' },
    row: (item) => item.name,
    scrollbar: false,
  });
  // the list has the keys from the first frame, so the arrows work without a Tab
  onMount(() => app.input?.focus.focus(list));

  return ui`
    <box class="app">
      <box class="body">
        ${list}
        <box class="detail">
          <text class="title">${() => selected.get()?.name ?? ''}</text>
          <text>${() => selected.get()?.note ?? ''}</text>
        </box>
      </box>
      <text class="hint">Up and down move, q quits</text>
    </box>
  `;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await runApp(App, { sheets: [stylesheet] }).exited;
}
