# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary:** Node.js and TypeScript developers starting a new command-line tool or full-screen
terminal app, and choosing what to build it with. When two audiences want different things, this
one wins.

**Also served:**

- Maintainers of a large, subcommand-heavy CLI on another framework who are considering a move.
- Developers whose tool will be run by AI agents as much as by people.
- Developers already using sigil, who come for the docs, the component pages and the CLI reference.
- AI agents reading the site itself, through `llms.txt`, `llms-full.txt` and the Markdown pages.

## Product Purpose

sigil is a framework for building command-line and full-screen terminal apps in Node.js, and the
toolchain that builds and packages them. The website introduces it and documents it.

The website succeeds when a visitor:

1. runs `npm create @ttylabs/sigil@latest` and gets something working, or
2. leaves convinced that sigil is capable and well made, even if they don't start today.

## Positioning

**The terminal framework built for humans and AI agents.** The same app gives a person prompts,
menus and full-screen interfaces, and gives an agent structured output, command schemas and MCP
tools.

Breadth supports that claim and is not the lead: a parser, components, layout, styling, a build and
packaging come in one framework, instead of a set of separate libraries.

## Operating Context

- The product runs in a terminal, so the site shows it with real terminal recordings, played in the
  page.
- Visitors arrive from npm, GitHub or a search, often straight onto a docs or component page rather
  than the home page.
- The guides, the component pages, the CLI reference and the examples come from the repository, and
  tests hold much of that content to the code. See [README.md](README.md) and [AGENTS.md](AGENTS.md).

## Capabilities and Constraints

**What sigil does**

- Commands with file-based routing, nested subcommands, options and arguments with inferred types.
- More than 80 components: prompts, tables, charts, progress, editors, menus and more.
- Full-screen apps with signals, stylesheets with real selectors, flexbox layout, and templates in
  JSX or a tagged string.
- For agents: `--json` output on a command that declares `format`, command schemas, prompts that
  name the option to pass when there is no terminal, a generated agent skill, MCP tools through
  `@ttylabs/mcp`, and `sigil mcp` for driving a full-screen app.
- A toolchain, `sigil`, that creates, checks, builds and packages an app, including as a single
  executable.

**What copy must get right**

- The runtime, `@ttylabs/sigil`, has zero dependencies. The toolchain, `@ttylabs/cli`, does not.
- Data is returned instead of text only when `--json` or `--format` is passed. It is not automatic
  when an agent runs the command.
- Serving commands as MCP tools needs the opt-in `@ttylabs/mcp` package.
- sigil needs Node.js 22.19 or later, is MIT licensed, and is before 1.0.

**Undecided**

- Light and dark. The site is dark only today, and SIG-1396 asks for both.
- The home page wording below the headline. Only "Build commands, prompts and full-screen
  interfaces in TypeScript" is agreed.

## Brand Commitments

- The name is **sigil**, lowercase. It is developed by TTY Labs.
- The mark is the seal, a 7 by 7 block of cells with one channel cut through it. Its geometry is
  fixed in `src/lib/seal.ts`.
- American spelling.
- Plain, specific copy that says what sigil does.
- Rejected, and not to come back: the slogan "Command-line apps in TypeScript, with nothing else to
  install", which undersells the product, and any line built on "write a command once".
- No slanted edges and no cut corners.
- The site must not resemble its author's personal site.

## Evidence on Hand

- Recordings of twelve example apps in `public/recordings/`, including a dashboard, a git client, a
  chat, a system monitor and an editor. Their source is in `../examples/`.
- Component pages in `src/content/components/`, with captured output in `src/transcripts/`.
- Guides in `../packages/sigil/docs/`.
- Comparisons with other packages in `../benchmarks/`. Quote a result only with its source.
- The logo files in `public/brand/`.

There are no testimonials, customer names, case studies, press or usage figures on hand. Don't
invent any, and don't imply them.

## Product Principles

1. **Show the real thing.** Demonstrate sigil with output that sigil produced, not a drawing of it.
2. **Humans and agents, together.** Neither audience is a footnote to the other.
3. **Say only what is true today.** Every claim can be checked against the docs or the code.
4. **Make starting easy.** The create command is never far away, and works as written.
5. **The craft is the argument.** A developer judges the framework by how well its own site and
   examples are made.

## Accessibility & Inclusion

- Text meets WCAG AA contrast. `pnpm --filter website check:contrast` checks the color tokens.
- Reduced motion is honored, and a recording that plays on its own can be paused.
- Recordings and other terminal pictures have a text description.
- sigil has an accessible mode for its prompts, and the site is held to the same care.
