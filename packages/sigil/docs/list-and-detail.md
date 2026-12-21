# Show a list with a detail pane

A list on the left, the thing the cursor is on described on the right, and the two kept in step by
one signal. This is the shape of a file manager, a git client and a package browser, in about
forty lines.

The code is [`demos/guides/01-list-detail.js`](https://github.com/cb1kenobi/sigil/blob/main/demos/guides/01-list-detail.js),
which `packages/cli/test/task-guides.test.ts` mounts on a test terminal, so what follows is what runs.
It needs a terminal on both ends, and without one it refuses with one line and exit code `1`.

## The list holds the cursor in a signal

`ListView()` takes its items and a `key` that says which item a row is. It writes the key of the
row the cursor is on into `current`, a `State` the app owns, and the detail pane reads that state:

```js
// demos/guides/01-list-detail.js
import { runApp, useApp } from '@ttylabs/sigil/app';
import { ListView } from '@ttylabs/sigil/components/list-view';
import { onMount } from '@ttylabs/sigil/renderer';
import { Computed, State } from '@ttylabs/sigil/signals';
import { ui } from '@ttylabs/sigil/template';
```

```js
// demos/guides/01-list-detail.js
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
```

The detail pane is a template over `selected`. A function child is called again when a signal it
read changes, and only that text is repainted:

```js
// demos/guides/01-list-detail.js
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
```

The component is exported and the file starts the app only when node was told to run it, so a test
can mount the same `App` without a terminal. That is [Test a full-screen screen](test-a-screen.md).

## What to change for your data

- **A long list costs what the screen shows.** `ListView()` builds only the rows in view, so two
  thousand items are as cheap as twelve. Replace the array with a `State` or a `Computed` and the
  list follows it, keeping the cursor on its key.
- **Fetched data wants its own key.** `key` defaults to the item itself, which is right for strings
  and wrong for objects you fetch again. Give it an id, as the demo gives it `name`.
- **Enter is yours.** Pass `onActivate(key, item)` and Enter, and a double click, call it. A list
  with none leaves Enter to whatever is around it.
- **Columns, not rows.** For a table with a sortable heading use `DataTable()`, which takes the same
  `current` and `key`; [Load data in a full-screen app](load-data.md) uses one.

For a whole app in this shape, read the git client and the file manager under
[`examples/`](https://github.com/cb1kenobi/sigil/tree/main/examples); the
[full-screen guide](full-screen-apps.md#lists-trees-and-other-views) lists the other views.

## The APIs it uses

- [`ListView()`](../README.md#a-list-view): the windowed list, its `current` and its `key`.
- [`State` and `Computed`](../README.md#sigilsignals): the cursor, and what is derived from it.
- [`runApp()` and `useApp()`](../README.md#sigilapp): the app, its router and its focus.
- [`onMount()`](../README.md#sigilrenderer): runs after the first frame, when the focus ring has something in it.
- [The `ui` tag](../README.md#sigiltemplate): the template.
