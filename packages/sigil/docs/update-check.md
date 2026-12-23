# Tell users about a new version

One property on the schema, `updateCheck`, and `main()` looks for a newer release without blocking the
command, then prints one line to stderr after it succeeds. It says nothing where nobody would read it.

The code is [`demos/guides/08-update-check.js`](https://github.com/cb1kenobi/sigil/blob/main/demos/guides/08-update-check.js).
It runs piped, as every demo does, which is the case the check is quiet in, so what it can show
offline is the declaration, that run, and the line a user would read. On a terminal the demo skips
the run, because a terminal is where the check is live and the repository in it is not real.

## Say where to look, and what to say

An app installed from npm needs `updateCheck: true` and nothing else: it asks the registry about its
own name, at most once a day. When the npm package is not named for the program, pass an object with
`packageName`. A single-file binary has no default, because npm is a guess for something downloaded, so
it names a checker. `githubChecker()` reads a repository's latest release, and `message` is how an
app that knows how it is updated says so, since sigil cannot tell an npm package from a Homebrew
formula from a download:

```js
// demos/guides/08-update-check.js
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
```

"Newer" is semver order, so a build ahead of the published one, a release candidate or a checkout of
`main`, is never told it is out of date. A `message` that returns an empty string prints nothing,
which is how to skip a version you do not want to announce.

## It is quiet where nobody would read it

The first run says nothing, because nothing is cached yet, and the next one does. The check is also
silent, and **fetches nothing**, when stderr is not a terminal, when `--quiet` or a `--format` such as
`--json` was asked for, when `CI` or `NO_UPDATE_NOTIFIER` is set (to anything but an empty value, `0` or `false`), and after `--help`, `--version`, a
parse error or a command that failed. That is what makes it safe to leave on, and it is why a test of
the app never reaches the network:

```console
$ node demos/guides/08-update-check.js
--- tool status
all is well
    (no stderr, because stderr is not a terminal: nothing was fetched either)

--- what a user would read once a release is found
tool 1.3.0 is out (you have 1.2.3). Run: brew upgrade tool
```

## Check it by hand

To see the notice, run the built app in a terminal with an older `version` than the latest release,
twice: the first run fills the cache and the second prints the line. `DEBUG=sigil:updates` says what
the check decided at each step, including why it stayed quiet.

A binary whose commands finish in milliseconds sets `linger: true` so the fetch can
finish before the process exits. `sigil package` refuses to build a binary from an app that switches
the check on, in its schema or by importing this module, and has not said where to look, because a
check pointed nowhere reports nothing. Naming a checker in the schema, as above, is saying where to
look; so is an `updateCheck` section in `sigil.json`, which is also what a `check()` call you make
yourself reads. See [`updateCheck` in `sigil.json`](sigil-json.md#updatecheck).

## The APIs it uses

- [`updateCheck`, `githubChecker()` and `check()`](../README.md#sigilupdates): the policy, the checkers, and the call underneath.
- [Declaring commands](../README.md#declaring-commands): the schema it sits on.
