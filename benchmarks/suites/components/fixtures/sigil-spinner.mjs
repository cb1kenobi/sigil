import { createSpinner } from '@ttylabs/sigil/components/spinner';

if (typeof createSpinner !== 'function') {
  throw new Error('createSpinner is not a function');
}
