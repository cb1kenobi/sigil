import { textPrompt } from '@ttylabs/sigil/components/prompt';

const name = await textPrompt({
  message: 'Project name',
  placeholder: 'my-app',
  validate: (value) => (/^[a-z][a-z0-9-]*$/.test(value) ? undefined : 'Use lower case and dashes'),
});

console.log(`Creating ${name}`);
