import schema from './index.ts';
import { main } from '@ttylabs/sigil';

// the other way a feature gets decided, which a nested `main()` does not inherit
await main({
  decideFeatures: () => ({ gamma: process.env.FIXTURE_DECIDE === 'gamma' }),
  schema,
});
