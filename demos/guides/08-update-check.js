/**
 * Telling users about a newer version, and staying quiet when nobody is there to tell.
 *
 *   node demos/guides/08-update-check.js
 *
 * `updateCheck` on the schema is the whole policy: `main()` looks in a spawned worker
 * while the command runs, and prints one line to stderr afterwards if the last look
 * found a newer release. It looks only where somebody would read the line, so a
 * piped run fetches nothing and prints nothing -- which is also why a test of the
 * app never touches the network. On a terminal this demo skips that step rather
 * than look, since the repository below is not real.
 */
import { main } from '@ttylabs/sigil';
import { githubChecker } from '@ttylabs/sigil/updates';

/** What the user reads. The default says a newer version exists and not how to get it. */
export const message = ({ name, current, latest }) =>
  `${name} ${latest} is out (you have ${current}). Run: brew upgrade ${name}`;

export const schema = {
  name: 'tool',
  version: '1.2.3',
  completion: false,
  schema: false,
  // where to look: the latest release of a repository, which is the usual answer for a
  // binary. An app installed from npm needs nothing but `updateCheck: true`
  updateCheck: { checker: githubChecker({ repo: 'acme/tool' }), message },
  commands: {
    status: {
      desc: 'Say that all is well',
      run() {
        console.log('all is well');
      },
    },
  },
};

console.log('--- tool status');
if (process.stderr.isTTY) {
  // on a terminal the check is live, and this demo points it at a repository that is not there
  console.log('    (skipped: stderr is a terminal, so main() would look for a release. Pipe it.)');
} else {
  await main({ argv: ['status'], schema });
  console.log('    (no stderr, because stderr is not a terminal: nothing was fetched either)');
}

console.log('\n--- what a user would read once a release is found');
console.log(message({ current: '1.2.3', latest: '1.3.0', name: 'tool' }));
