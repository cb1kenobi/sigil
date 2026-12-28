`sigil build` bundles your app into one executable file and a chunk for each command. The result needs Node.js and nothing from npm, unless you leave a package out with `--external`.

It runs the same checks as [`sigil check`](check.md) first and stops if they fail. The command tree is worked out during the build, so `--help` can describe every command without loading any of them.

Set the options you always use in [`sigil.json`](https://sigil.ttylabs.dev/docs/sigil-json). A flag overrides the file for one build.
