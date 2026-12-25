`sigil reference` documents your app from the commands, arguments and options it declares, so the docs can't describe a flag that isn't there. It writes one of four things:

- **Markdown**, a page for each command. The pages in this section start from it.
- **A snapshot**, with `--json`: a stable file of everything your command line accepts. Commit it, and a change to a flag shows up in review.
- **Input schemas**, with `--json-schema`, for a tool or an agent that calls your app.
- **An agent skill**, with `--skill`, that teaches a coding agent to use your app.

Add `--check` in CI to fail when a committed file is out of date.
