`sigil api` answers "where do I import this from, and what does it take?" for the version of `@ttylabs/sigil` your app has installed. It prints the import path, the signature, the doc comment, and the parts of the docs that show the name in use.

Give it a subpath such as `./signals` instead of a name to list everything that subpath exports.

If a name is not exported, it exits with `1` and suggests the closest one that is. Agents can ask the same question through the `api_lookup` tool of [`sigil mcp`](mcp.md).
