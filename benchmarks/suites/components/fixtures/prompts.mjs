import prompts from 'prompts';

if (typeof prompts !== 'function') {
  throw new Error('prompts is not a function');
}
