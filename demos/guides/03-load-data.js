/**
 * A table that loads from an API, with a spinner, an error state and a refresh.
 *
 *   node demos/guides/03-load-data.js         <- r refreshes, q quits
 *   node demos/guides/03-load-data.js | cat   <- refuses: one line on stderr, exit 1
 */
import { runApp, useApp } from '@ttylabs/sigil/app';
import { DataTable } from '@ttylabs/sigil/components/data-table';
import { DOTS, spinnerState, spinnerView } from '@ttylabs/sigil/components/spinner';
import { createResource, Loading, onCleanup } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';
import { ui } from '@ttylabs/sigil/template';
import { fileURLToPath } from 'node:url';

export const stylesheet = `
  .app { flex-direction: column; flex-grow: 1; border: round; border-color: gray; padding: 0 1 }
  .title { font-weight: bold }
  .problem { color: red }
  .hint { color: gray }
`;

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

/** A spinner that turns for as long as it is on screen. */
function Busy(label) {
  const state = spinnerState(label);
  let turn = 0;
  state.frame.set(turn);
  const timer = setInterval(() => state.frame.set(++turn), DOTS.interval);
  onCleanup(() => clearInterval(timer));
  return spinnerView(state);
}

/**
 * The screen, over whatever loads its rows: a function of an `AbortSignal` that
 * returns a promise, which is the shape `fetch()` is.
 */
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

    app.input?.bind('r', () => refresh.set(refresh.get() + 1));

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
  };
}

export const App = createApp(fetchPackages);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await runApp(App, { sheets: [stylesheet] }).exited;
}
