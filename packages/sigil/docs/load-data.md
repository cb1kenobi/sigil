# Load data in a full-screen app

A table that fills from an API: a spinner until the first answer, the rows once it lands, an error
in place of the rows when the request fails, and `r` to ask again. The pieces are
`createResource()`, which holds an async value in a signal, and `Loading`, which draws the branch
that matches.

The code is [`demos/guides/03-load-data.js`](https://github.com/cb1kenobi/sigil/blob/main/demos/guides/03-load-data.js),
mounted on a test terminal by `packages/cli/test/task-guides.test.ts` with a loader that fails once.
It refuses without a terminal, like every full-screen program.

## A resource is a key and a load

`createResource(key, load, options)` runs `load` from the value `key` returns, and runs it again
whenever that value changes. The load is given an `AbortSignal` that fires when its answer is no
longer wanted, and an answer from a load that was aborted is dropped. Reads hold the last answer
while the next one is on its way, so the table does not blank on a refresh:

```js
// demos/guides/03-load-data.js
/** Stands in for `fetch()`: answers after a moment, and stops when it is told to. */
export function fetchPackages(signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () =>
        resolve([
          { name: 'parser', version: '2.0.0' },
          { name: 'canvas', version: '2.0.0' },
          { name: 'layout', version: '2.0.0' },
        ]),
      400
    );
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}
```

Your loader is `(signal) => fetch(url, { signal }).then((response) => response.json())`, and passing
the signal on is what makes a superseded request stop rather than merely be ignored.

## A refresh is a new key

The key can be any signal, and a counter is the usual one. `r` adds one, which loads again:

```js
// demos/guides/03-load-data.js
export function createApp(load) {
  return function App() {
    const app = useApp();
    // `refresh` is the resource's key: writing a new one is what loads again
    const refresh = new State(0);
    const packages = createResource(
      () => refresh.get(),
      (_, signal) => load(signal),
      { initial: [] }
    );

    app.input.bind('r', () => refresh.set(refresh.get() + 1));
```

`createApp()` takes the loader so a test can hand it one that fails. The exported `App` is that over
the real one.

## Loading draws the branch that matches

`Loading` is `Show` over what the resource says. `fallback` is drawn until the first load settles,
`children` once it has, and `error` in place of the children while the resource holds an error.
`children` is handed the held value, so the rows stay on screen while the next load runs:

```js
// demos/guides/03-load-data.js
return ui`
      <box class="app">
        <text class="title">Packages</text>
        ${Loading({
          children: (rows) =>
            DataTable({
              columns: ['name', 'version'],
              key: (row) => row.name,
              props: { 'flex-grow': 1 },
              rows: { get: rows },
              scrollbar: false,
            }),
          error: (error) => ui`
            <text class="problem">${() => `Could not load packages: ${error().message}`}</text>
          `,
          fallback: () => Busy('Loading packages'),
          resource: packages,
        })}
        <text class="hint">${() => (packages.pending() ? 'Loading...' : 'r refreshes, q quits')}</text>
      </box>
    `;
```

A failed refresh is an answer too, so the error replaces the table, and it stays up while the next
`r` loads until that load answers. For a
refresh that should keep the rows and say it failed beside them, leave `error` out and read
`packages.error()` in the children.

## The spinner is a view over a clock you own

The spinner element is a view over a state, and the clock is yours, which is what lets it be removed
cleanly. `onCleanup()` runs when the branch the spinner is in goes away, which is when the data
arrives:

```js
// demos/guides/03-load-data.js
/** A spinner that turns for as long as it is on screen. */
function Busy(label) {
  const state = spinnerState(label);
  let turn = 0;
  state.frame.set(turn);
  const timer = setInterval(() => state.frame.set(++turn), DOTS.interval);
  onCleanup(() => clearInterval(timer));
  return spinnerView(state);
}
```

## The APIs it uses

- [`createResource()`](../README.md#resource): the async value, its key and its abort signal; `Loading` is in [`sigil/renderer`](../README.md#sigilrenderer).
- [`DataTable()`](../README.md#a-data-table): the table, with sortable columns and a windowed body.
- [`spinnerView()` and `spinnerState()`](../README.md#spinner): the spinner as an element.
- [`State`](../README.md#sigilsignals): the refresh counter.
- [`runApp()` and `useApp()`](../README.md#sigilapp): the app and its key bindings.
