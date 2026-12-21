/**
 * A form that validates and saves.
 *
 *   node demos/guides/02-form-saves.js         <- Tab, type, Enter saves, Ctrl-C quits
 *   node demos/guides/02-form-saves.js | cat   <- refuses: one line on stderr, exit 1
 */
import { runApp, useApp } from '@ttylabs/sigil/app';
import { Button } from '@ttylabs/sigil/components/button';
import { TextField } from '@ttylabs/sigil/components/text-field';
import { createForm, touchOnLeave } from '@ttylabs/sigil/form';
import { onMount } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';
import { ui } from '@ttylabs/sigil/template';
import { fileURLToPath } from 'node:url';

export const stylesheet = `
  .app { flex-direction: column; flex-grow: 1; border: round; border-color: gray; padding: 0 1 }
  .title { font-weight: bold }
  .label { margin-top: 1 }
  .problem { color: red }
  .status { color: green; margin-top: 1 }
`;

/** What is wrong with each value, in words that say what to do. */
export const checks = {
  email: (email) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? undefined : 'Use name@example.com'),
  name: (name) => (name.trim() === '' ? 'Enter a name' : undefined),
};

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
    app.input?.focus.current,
    form,
    new Map([
      [name, 'name'],
      [email, 'email'],
    ])
  );

  onMount(() => app.input?.focus.focus(name));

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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await runApp(App, { sheets: [stylesheet] }).exited;
}
