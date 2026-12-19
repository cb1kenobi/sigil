import { checkbox, confirm, input, select } from '@inquirer/prompts';

if ([checkbox, confirm, input, select].some((prompt) => typeof prompt !== 'function')) {
  throw new Error('@inquirer/prompts is missing a prompt');
}
