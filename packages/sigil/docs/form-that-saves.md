# Validate and save a form

Two text fields, an error under each once somebody has left it, and a Save that refuses until the
form is valid. The state is `createForm()`'s, which has no elements in it, and the controls are
ordinary text fields and a button over its signals.

The code is [`demos/guides/02-form-saves.js`](https://github.com/cb1kenobi/sigil/blob/main/demos/guides/02-form-saves.js),
mounted on a test terminal by `packages/cli/test/task-guides.test.ts`. Like every full-screen
program it refuses without a terminal, with one line and exit code `1`.

## A check is a function of the value

`createForm()` takes the starting values and one check per field. A check returns what is wrong, in
words that say what to do, or `undefined`:

```js
// demos/guides/02-form-saves.js
/** What is wrong with each value, in words that say what to do. */
export const checks = {
  email: (email) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? undefined : 'Use name@example.com'),
  name: (name) => (name.trim() === '' ? 'Enter a name' : undefined),
};
```

A check is handed every value as its second argument, so one field can depend on another: the phone
number is required only while SMS is ticked. A check that needs to ask something, such as whether a
user name is taken, goes in `asyncChecks`, and the form's `pending` says while it is being asked.

## The form says when to show an error

Every field holds its own `value`, a `State` a text field writes, and a `message`, which is the
error once the field is **touched** and nothing before: an error under a field somebody has not left
yet is a scolding. `touchOnLeave()` marks a field touched when the focus moves off it:

```js
// demos/guides/02-form-saves.js
export function App() {
  const app = useApp();
  const form = createForm({ email: '', name: '' }, checks);
  const status = new State('');

  const save = () => {
    if (!form.valid.get()) {
      // a save the form refused says why, in every field at once
      form.touch();
      return;
    }
    status.set(`Saved ${JSON.stringify(form.commit())}`);
  };

  const name = TextField({ onSubmit: save, value: form.fields.name.value });
  const email = TextField({ onSubmit: save, value: form.fields.email.value });
  // an error shows once somebody has left the field, not while they are still typing
  touchOnLeave(
    app.input.focus.current,
    form,
    new Map([
      [name, 'name'],
      [email, 'email'],
    ])
  );

  onMount(() => app.input.focus.focus(name));
```

Every field left is touched, however fast the focus moves: Tab twice before a frame is drawn and
the field in the middle was left all the same, so its error shows too. That holds for
`app.input.focus.current`, which tells `touchOnLeave()` of each move as it is made. A focus that is
only a `get()` is read once per frame and cannot say what happened between two.
`touchOnLeave()` is called in a component body, where the owner stops it with the component.
Called with no owner it returns the function that stops it, and nothing else will.

Save is where the form's whole answer is used. `form.valid` is false while any field has an error or
a check is pending, and `form.touch()` with no argument shows every error at once, which is what an
Enter on an invalid form should do. `form.commit()` returns the values and records them as saved, so
`form.dirty` is false again; put your own write there, and `form.revert()` puts the saved values back.

## The screen reads the form

The error line is `form.fields.name.message`, and Save is disabled until something has changed:

```js
// demos/guides/02-form-saves.js
  return ui`
    <box class="app">
      <text class="title">Profile</text>
      <text class="label">Name</text>
      ${name}
      <text class="problem">${() => form.fields.name.message.get()}</text>
      <text class="label">Email</text>
      ${email}
      <text class="problem">${() => form.fields.email.message.get()}</text>
      ${Button({ disabled: () => !form.dirty.get(), label: 'Save', onPress: save })}
      <text class="status">${() => status.get()}</text>
    </box>
  `;
}
```

`examples/settings` is the larger version: a settings screen and a login dialog written over the
same form, with a field that depends on another and a submit that waits for a server.

## The APIs it uses

- [`createForm()` and `touchOnLeave()`](../README.md#sigilform): the values, the checks, and what was saved.
- [`TextField()`](../README.md#a-text-field): the editable line.
- [`State`](../README.md#sigilsignals): what a field's value is.
- [`runApp()` and `useApp()`](../README.md#sigilapp): the app and its focus.
- [`ui`](../README.md#sigiltemplate): the template.
