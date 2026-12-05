# Errors

This guide lists the coded errors that sigil raises when an app misuses its signals, its renderer, its templates, its elements or its styles, and says what each one means and how to fix it.

A coded error is one that the person building the app reads, never the person running it. Its message starts with a code in square brackets and ends with a link to this file:

```
TypeError: [SIGIL_ASYNC_EFFECT] An effect may not be async: tracking stops at the first await, so nothing read after it is a dependency
See node_modules/@ttylabs/sigil/docs/errors.md#sigil_async_effect
```

The code is also on the error as `err.code`, with the same spelling, and the error keeps the class it always had: a `TypeError` is still a `TypeError`. Every code starts with `SIGIL_`, which keeps it apart from Node's own `ENOENT` and `ERR_INVALID_ARG_TYPE`, and from the lower-case codes of a `UsageError`. The section for a code is the heading with the code's name, lower-cased, so `SIGIL_ASYNC_EFFECT` is `#sigil_async_effect`.

Nothing a user types gets a code. `Missing value for option --port` and `Unknown option` are for the person running the program, and a link to a file in `node_modules` would mean nothing to them. An app that `sigil build` built prints an error that `main()` catches as one generic line, so its users never see a code or a path there. An error thrown inside an `effect()` outside `runApp()` is reported by the effect error handler, which prints the whole message; `setErrorHandler()` replaces it.

This page covers the signals, the renderer, templates, elements and styles. Other developer errors, such as an invalid command declaration, are plain messages for now and will get codes of their own.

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

## SIGIL_CASCADE_SHEET_MISSING

A stylesheet that is not in the cascade was replaced.

`cascade.replace(old, next)` swaps one sheet for another in place. It is refused when `old` is not in the cascade, because adding `next` instead would hide a caller that has lost track of which sheet it put in.

**Fix.** Pass the sheet object that was added, not a copy and not one parsed from the same text. If the sheet may have been removed, check before replacing, or use `add()`.

```js
const cascade = new Cascade();
cascade.add(sheet);
cascade.replace(parseStylesheet(css), next); // refused: that is a different sheet
cascade.replace(sheet, next); // fine
```

## SIGIL_ELEMENT_TREE

An element was put where the tree does not allow it.

Three moves are refused: an element inside itself or one of its own descendants, the root of a tree inside another element, and `insertBefore()` with a sibling that is not a child of the element. Each is checked before anything moves, so the tree is as it was after the error.

**Fix.** Build the tree so that a parent never ends up under its own child, and name a `before` that is a child of the element you are inserting into. A root is not moved into another element: build the other tree around it instead.

```js
const parent = box();
parent.insertBefore(parent, undefined); // refused: an element cannot contain itself
parent.insertBefore(child, stranger); // refused: `stranger` is not a child of `parent`
```

## SIGIL_FOCUS_UNSETTLED

Focus kept moving and did not settle.

Each `onFocusChange` handler is told when its element gains or loses the focus. A handler that moves the focus elsewhere causes another announcement, and when two handlers hand it to each other that goes on for ever. sigil gives up when one element has been told a hundred times in one move, forgets what each element was last told, and raises this error.

**Fix.** Make the handlers agree. A handler that moves the focus should do it for one reason and then stop, usually by checking where the focus already is. The usual cycle is two elements that each send the focus to the other.

```js
first.onFocusChange = (_, focused) => focused && input.focus.focus(second);
second.onFocusChange = (_, focused) => focused && input.focus.focus(first); // a cycle
```

## SIGIL_NO_CHILDREN

A child was put inside an element that cannot hold one.

Only a `box` holds children. A `text` is its words and a `raw` paints its own cells, so a child has nowhere to go. In a template this is an element inside `<text>`, or any child of `<raw>`.

**Fix.** Put the element beside the text rather than inside it, in a `box` that holds both. For text that changes, use a function that returns a string.

```js
ui`<text>Hello ${box()}</text>`; // refused: an element cannot go inside <text>
ui`<box><text>Hello</text>${box()}</box>`; // fine
```

## SIGIL_OWNED_HOOK

A component was given a hook that it sets itself.

A component that spreads its `props` into its host element and then sets a handler of its own, such as `onKey`, would replace the caller's handler without a word. So a component refuses, where it validates, the handlers it sets, and the message names both the component and the handler.

**Fix.** Put the handler on an element around the component, where nothing replaces it. Where the component has an option for the same purpose, such as `onPress`, use that.

```js
Button({ label: 'Save', props: { onKey } }); // refused: Button sets onKey itself
box({ onKey }, Button({ label: 'Save' })); // fine
```

## SIGIL_PROP_HANDLER

A handler prop is not one of the seven.

An element takes seven handlers, spelled `onKey`, `onMouse`, `onPaste`, `onFocusChange`, `onScroll`, `onResize` and `onLayout`. A near miss (`onkey`, `on-key`) and any other `on...` name is refused: a function under it would be taken for a value to compute and called with no arguments while the template builds.

**Fix.** Use the spelling the message names. An event no element has, such as `onClick`, has no replacement under that name: `onKey` and `onMouse` are the input an element can take.

```js
ui`<box on-key=${fn} />`; // refused: write onKey
ui`<box onClick=${fn} />`; // refused: no element has this event
ui`<box onKey=${fn} />`; // fine
```

## SIGIL_PROP_UNKNOWN

An element was given a prop it does not take.

A prop that is a style property, a reserved name (`class`, `id`, `key`, the focus props), a handler, `ref`, or an option of the element's own is read. Any other name would go to the cascade, which refuses an unknown one only when the first frame draws. A template refuses it where it is written, and so does `sigil build`. A link goes on a `<text>`, the words it covers, so `href` on a `<box>` or a `<raw>` is refused too.

**Fix.** Spell the prop as the message says, or remove it. A style property that does not exist is [SIGIL_STYLE_UNKNOWN_PROPERTY](#sigil_style_unknown_property) where a stylesheet or a style object names it.

```js
ui`<box padddding="1" />`; // refused: <box> has no prop `padddding`
ui`<box padding="1" />`; // fine
ui`<box href="https://example.com" />`; // refused: a link goes on a <text>
```

## SIGIL_PROP_VALUE

A prop was given a value it cannot take.

A handler and `ref` take a function. A `<raw>` needs a `measure` and a `paint` function, and its `tracked` is a flag read once, when the element is built. An `href` may not hold a control character, because one would end the link early and let the rest of the text reach the terminal as commands.

**Fix.** Pass what the message says. A function under a style prop is a thunk that follows a signal, but a handler is the function itself and is never called to produce a value.

```js
ui`<box onKey="x" />`; // refused: `onKey` takes a function
ui`<raw tracked="false" measure=${m} paint=${p} />`; // refused: a string is not a flag
ui`<raw tracked=${false} measure=${m} paint=${p} />`; // fine
```

## SIGIL_SELECTOR_SYNTAX

A selector did not parse.

A selector is a comma-separated list of compounds (`box.card > text:first-child`), and the parser says what it was looking for and the characters at which it stopped. A selector inside a stylesheet reports the line of the rule too.

**Fix.** Read the message for the character it stopped at. The usual causes are a dangling `.` or `#`, an unclosed `:not(...)`, a combinator with nothing after it, and a pseudo-class with the wrong argument.

```js
parseSelector('.card >'); // refused: expected an element type, a class, an id, or *
parseSelector('.card > text'); // fine
```

## SIGIL_SET_STATE_FOCUS

setState() was asked to set a focus state that is not its to set.

`focus-within` is reported and never set: an element is in it while it or a descendant holds the focus. And `focus` is written only by the input router, so that a move is announced once and in order; writing it while a move or an announcement is in progress would put two orders in one tree.

**Fix.** Move the focus with the router, `input.focus.focus(element)`, and let `focus-within` follow.

```js
element.setState('focus-within'); // refused: it is reported, never set
input.focus.focus(element); // fine
```

## SIGIL_STYLE_UNKNOWN_PROPERTY

A style property does not exist.

Every declaration is checked against the table of properties and shorthands, in either spelling and any case. A name that is in neither is refused rather than ignored, so a misspelling does not quietly draw nothing.

**Fix.** Spell the property as the table does (`padding`, `font-weight`, `border-color`). A prop on a template element is [SIGIL_PROP_UNKNOWN](#sigil_prop_unknown) instead.

```js
parseStylesheet('.a { colour: red }'); // refused: Unknown property "colour"
parseStylesheet('.a { color: red }'); // fine
```

## SIGIL_STYLE_VALUE

A style value could not be read.

A declaration's value is read by the parser for its property: a colour, a length, a time, a keyword, an easing, or a shorthand with its parts. The message names the property, quotes the value and says what it expected. In a stylesheet the line is in the message too.

**Fix.** Write a value of the kind the message expects. A terminal has no fractional cell, so a length is a whole number of cells, and there is no weight between bold and dim.

```js
parseStylesheet('.a { color: nonsense }'); // refused: Invalid colour "nonsense"
parseStylesheet('.a { color: red }'); // fine
```

## SIGIL_STYLESHEET_SYNTAX

A stylesheet did not parse.

The text of a stylesheet is read for its structure: rules and their braces, comments, `@media`, `@keyframes`, `@layer`, and the declarations in each. The message says which line and what was missing or unexpected. A media query that cannot be read is reported here too.

**Fix.** Go to the line in the message and look for an unclosed `{` or comment, a declaration with no `:`, a missing value, or an at-rule sigil does not have. The layers are fixed, and they are `base`, `components` and `utilities`.

```js
parseStylesheet('.a { color: red'); // refused: unclosed rule
parseStylesheet('.a { color }'); // refused: expected "property: value"
parseStylesheet('.a { color: red }'); // fine
```

## SIGIL_TEMPLATE_ROOT

A template did not have exactly one element at its root.

A template produces one node, and so does a component. There is no fragment: a transparent node would have to be transparent to layout, to `:nth-child()` and to paint order, which are three different meanings of "not there". A root that is not an element is the same mistake.

**Fix.** Wrap the group in a `<box>` and give it the layout the group would have had.

```js
ui`<text>a</text><text>b</text>`; // refused: this one produced 2
ui`<box><text>a</text><text>b</text></box>`; // fine
```

## SIGIL_TEMPLATE_SYNTAX

A ui template did not parse.

The `ui` tag reads its markup the way a build does. A template that cannot be read is refused when the tag runs, and by `sigil build` and `sigil check` before then. The message says what it expected and where.

**Fix.** Read what the message expected: a closing tag, a quote, a name after `<`. A component is interpolated rather than named, because the tag has no scope to look a name up in, and the whole value of an attribute is one interpolation or none.

```js
ui`<box><text>hi</box>`; // refused: <text> is closed by </box>
ui`<Panel />`; // refused: names a component, and the tag has no scope for it
ui`<${Panel} />`; // fine: a component is interpolated
```

## SIGIL_TEMPLATE_UNKNOWN_ELEMENT

A template named an element type that does not exist.

A template names three host types, `<box>`, `<text>` and `<raw>`, and nothing else. A component is interpolated into the template, not named in it.

**Fix.** Use one of the three, or interpolate the component function.

```js
ui`<widget />`; // refused: Unknown element <widget>
ui`<${Widget} />`; // fine, when Widget is a component
```
