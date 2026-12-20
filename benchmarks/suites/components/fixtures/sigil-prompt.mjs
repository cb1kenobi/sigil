import { confirm, multiselect, select, text } from '@ttylabs/sigil/components/prompt';

if ([confirm, multiselect, select, text].some((prompt) => typeof prompt !== 'function')) {
  throw new Error('@ttylabs/sigil/components/prompt is missing a prompt');
}
