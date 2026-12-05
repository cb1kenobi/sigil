# Errors

This guide lists the coded errors that sigil raises when an app misuses its signals or its renderer, and says what each one means and how to fix it.

A coded error is one that the person building the app reads, never the person running it. Its message starts with a code in square brackets and ends with a link to this file. Between the two, when the error is raised while a component is running, is a line saying which one:

```
TypeError: [SIGIL_ASYNC_EFFECT] An effect may not be async: tracking stops at the first await, so nothing read after it is a dependency
in <App> > <Item> > effect
See node_modules/@ttylabs/sigil/docs/errors.md#sigil_async_effect
```

The `in` line is the components the code was running under, outermost first, and ends with `effect` where one of the last component's own effects was running: here the effect `<Item>` created. A component that an effect builds shows as the component alone. An unnamed component function shows as `<anonymous>`, so name the functions you write as components and the path reads. The line is left out when no component is running, such as an error raised from a bare `effect()` or at start-up, and in an app that uses `@ttylabs/sigil/signals` without the renderer. A path longer than twelve components keeps the twelve nearest and starts with `...`. A computed has no place in the path: an error raised in a computed that an effect read says `effect`. A component that `sigil build` compiled is not in the path yet.

The code is also on the error as `err.code`, with the same spelling, and the error keeps the class it always had: a `TypeError` is still a `TypeError`. Every code starts with `SIGIL_`, which keeps it apart from Node's own `ENOENT` and `ERR_INVALID_ARG_TYPE`, and from the lower-case codes of a `UsageError`. The section for a code is the heading with the code's name, lower-cased, so `SIGIL_ASYNC_EFFECT` is `#sigil_async_effect`.

Nothing a user types gets a code. `Missing value for option --port` and `Unknown option` are for the person running the program, and a link to a file in `node_modules` would mean nothing to them. An app that `sigil build` built prints an error that `main()` catches as one generic line, so its users never see a code or a path there. An error thrown inside an `effect()` outside `runApp()` is reported by the effect error handler, which prints the whole message; `setErrorHandler()` replaces it.

This page covers the signals and the renderer. Other developer errors, such as an invalid command declaration, are plain messages for now and will get codes of their own.

## SIGIL_APP_CASCADE_UNAVAILABLE

App.cascade was read before the app built one, or in an app that never started.

`app.cascade` is the app's stylesheet cascade. `runApp()` builds it before it runs the component, so a component body and everything after it can read it. It is missing in two cases, and the message says which: the read came from code that runs before the app got that far, or `runApp()` refused to start because there was no terminal and so never built one.

**Fix.** Read `app.cascade` from the component or later. For an app that may not have started, check `app.running` first, or run it on a terminal; in a test, hand `runApp()` a testing terminal.

```js
const app = runApp(root); // no terminal: refused, and there is no cascade
app.cascade; // throws
if (app.running) app.cascade.add(extraSheet); // guarded
```

## SIGIL_APP_VIEW_UNAVAILABLE

App.view was read when no renderer exists.

`app.view` is the app's renderer. It is there while the app runs and while the component is mounting, but not inside the component body itself, not in an app that failed to start, and not in an app that refused to start without a terminal. The message says which.

**Fix.** Read `app.view` in `onMount()` or later, and check `app.running` when the app may not have started.

```js
runApp(() => {
  const app = useApp();
  // app.view throws here: the component is still being built
  onMount(() => console.log(app.view)); // fine
  return box();
});
```

## SIGIL_ASYNC_EFFECT

An effect body may not be async.

An effect tracks the signals it reads while its body runs. An `async` body returns at its first `await`, and everything read after that point is read by something else, so it is not a dependency and the effect never re-runs for it. The returned promise would also be taken for the effect's cleanup, which fails one run later than the mistake.

**Fix.** Read every signal before the first `await`, or move the asynchronous work out of the effect. `resource()` is built for a value that is loaded from a signal.

```js
// refused: the read of `id` after the await is not tracked
effect(async () => {
  const data = await load();
  show(id.get(), data);
});

// fine: read first, then await
effect(() => {
  const key = id.get();
  load().then((data) => show(key, data));
});
```

## SIGIL_COMPUTED_CYCLE

A computed read itself.

A `Computed` that reads itself, directly or through other computeds, has no value to answer with: its value would depend on its own value.

**Fix.** Break the loop. Either the computed does not need to read itself, or what it reads is a `State` that something else updates.

```js
const total = new Signal.Computed(() => total.get() + 1);
total.get(); // refused
```

## SIGIL_COMPUTED_TOO_DEEP

A chain of computeds was too deep to read in one go.

Reading a computed evaluates the ones it depends on first, each inside the one above, and a chain of many thousands of links runs the JavaScript stack out before the first read finishes. Nothing is cached when that happens, so reading the same end again fails again. Reading it from inside a computed or an effect that caught the error is refused for the same reason.

**Fix.** Read the chain in steps, from the bottom up, outside any computed or effect, so that each step finds the one under it already cached. Then read the end. Better still, avoid a chain of that length; a loop over an array of states is flatter than a computed per element.

## SIGIL_COMPUTED_WRITE

A computed wrote to a signal.

A computed is a pure function of what it reads, and a write from inside one would make its answer depend on when it was last evaluated.

**Fix.** Move the write to an effect, or to the code that caused the change. If the value is derived, make it a `Computed` of its own.

```js
const doubled = new Signal.Computed(() => {
  other.set(count.get()); // refused
  return count.get() * 2;
});
```

## SIGIL_EFFECTS_UNSETTLED

Effects kept re-running and did not settle.

Effects run in passes: one writes a signal another reads, and the other runs again. After 100 passes in one flush, or 100 flushes chained one after another, sigil stops and reports this instead of looping forever. This one reaches the effect error handler (`setErrorHandler()`) and is delivered rather than thrown.

**Fix.** Find the two effects, or the two scopes, where each writes what the other reads, and break the cycle: derive one of the values with a `Computed`, or only write when the value changed.

```js
effect(() => b.set(a.get() + 1));
effect(() => a.set(b.get() + 1)); // each makes the other run again
```

## SIGIL_NOTIFY_READ

A watcher notify callback read a signal.

The callback of a `Signal.subtle.Watcher` runs in the middle of a write, while the graph is half updated, so reading a signal there could see a value that is about to change.

**Fix.** Do not read in the callback. Schedule the work and do it afterwards: the callback's job is to say that something changed, and `effect()` already does that for you. If you use a `Watcher` directly, collect what to do in the callback and read after it returns.

```js
const watcher = new Signal.subtle.Watcher(() => {
  count.get(); // refused
});
```

## SIGIL_NOTIFY_WRITE

A watcher notify callback wrote a signal.

The same rule as for reading, and for the same reason: a write from inside the callback starts a second propagation inside the first.

**Fix.** Do not write in the callback. Queue the write, for instance with `queueMicrotask()`, or do it from an effect.

## SIGIL_SHEET_TWO_ROLES

One stylesheet was given as both the theme and an app sheet.

The cascade finds a sheet by identity. If the same object is both the theme and one of the app's sheets, replacing the theme would swap it out of both places.

**Fix.** Give each role its own sheet. Parse the sheet twice, or hand the theme over as source text and keep the app's sheets separate.

```js
const sheet = parseTheme('.row { color: red }');
runApp(app, { theme: sheet, sheets: [sheet] }); // refused
```

## SIGIL_THEME_CASCADE_OPTION

setTheme() cannot swap the theme of a cascade the app was handed.

When `runApp()` is given a `cascade`, the app did not build it and cannot know which of its sheets is the theme.

**Fix.** Swap the sheet on the cascade yourself, with `app.cascade.replace(old, next)`, or do not pass a `cascade` and let the app build it.

## SIGIL_THEME_ORIGIN

A theme must be a stylesheet at origin "theme".

A sheet that is a theme is drawn under the app's own sheets, and a sheet records which of those it is. A sheet that `parseStylesheet()` made is an app sheet.

**Fix.** Make the theme with `parseTheme(css)`, or pass the source text and let sigil parse it.

```js
runApp(app, { theme: parseStylesheet(css) }); // refused: origin is "app"
runApp(app, { theme: parseTheme(css) }); // fine
runApp(app, { theme: css }); // also fine
```

## SIGIL_USE_APP_OUTSIDE_APP

useApp() was called outside runApp().

`useApp()` answers the app that is running the component. Outside `runApp()` there is none, and answering `undefined` would leave every caller to guard against it.

**Fix.** Call it in a component body that `runApp()` runs. A component that can work without an app reads `AppContext` instead, which is `undefined` there.

```js
const app = useApp(); // refused: nothing is running this
runApp(() => {
  const app = useApp(); // fine
  return box();
});
```
