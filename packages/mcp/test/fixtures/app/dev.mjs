import schema from './index.ts';
import { main } from '@ttylabs/sigil';

// a server that has gone while the app was still loading, in an app that holds its own
// process open
if (process.env.FIXTURE_LATE) {
  setInterval(() => {}, 1000);
  while (process.connected) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

// the other way a feature gets decided, which a nested `main()` does not inherit
await main({
  decideFeatures: () => ({ gamma: process.env.FIXTURE_DECIDE === 'gamma' }),
  schema,
});
