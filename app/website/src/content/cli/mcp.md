An agent that writes a full-screen app can't see it run. `sigil mcp` is an MCP server that lets it: the agent starts the app in a real pseudo-terminal, presses keys, waits for text, resizes the window, and reads the screen back as text or as a PNG.

You don't run it by hand. Your MCP client starts it and talks to it over standard input and output, so it prints nothing for a person to read. [Let an agent see a full-screen app](https://sigil.ttylabs.dev/docs/agent-friendly#let-an-agent-see-a-full-screen-app-sigil-mcp) lists its tools.

By default it runs any program the client names. `--cwd` and `--allow` narrow that, but neither is a sandbox: a program that is allowed to start can still do whatever you can.

To give an agent your app's own commands as tools, use [`@ttylabs/mcp`](https://sigil.ttylabs.dev/docs/agent-friendly) in the app instead.
