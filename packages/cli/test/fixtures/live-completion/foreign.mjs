// the same app with a `completion` command of its own, which prints and exits 0 for
// whatever it is asked: what a script's query reaches where the app is not sigil's
// own command. Its answer carries no marker, so it is no answer
import { main } from '@ttylabs/sigil';

await main({
  argv: process.argv.slice(2),
  schema: {
    name: 'liveapp',
    commands: {
      completion: {
        desc: 'My own',
        run() {
          console.log('# my own completion script');
          console.log('line two');
        },
      },
      get: {
        args: [{ name: '<name>', complete: () => ['alpha'] }],
        run() {},
      },
    },
  },
});
