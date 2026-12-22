import { confirm, multiselect, select, textPrompt } from '@ttylabs/sigil/components/prompt';

if ([confirm, multiselect, select, textPrompt].some((prompt) => typeof prompt !== 'function')) {
  throw new Error('@ttylabs/sigil/components/prompt is missing a prompt');
}
