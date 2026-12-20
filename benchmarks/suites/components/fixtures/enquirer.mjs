import Enquirer from 'enquirer';

if (typeof Enquirer.Input !== 'function' || typeof Enquirer.Select !== 'function') {
  throw new Error('enquirer is missing a prompt');
}
