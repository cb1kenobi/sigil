import { createProgress } from '@ttylabs/sigil/components/progress';

if (typeof createProgress !== 'function') {
  throw new Error('createProgress is not a function');
}
