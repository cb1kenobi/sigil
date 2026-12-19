import { confirm, multiselect, select, text } from '@clack/prompts';

if ([confirm, multiselect, select, text].some((prompt) => typeof prompt !== 'function')) {
  throw new Error('@clack/prompts is missing a prompt');
}
