/**
 * The modules: what `/docs/modules` lists, and which published subpath each
 * page is about.
 *
 * ## What counts as a module
 *
 * **A module is a subpath of `@ttylabs/sigil` that is not a component.** The
 * subpaths are the keys of `exports` in `packages/sigil/package.json`; the
 * components have `/docs/components` and this is the rest of the package:
 * `trash`, `canvas`, `renderer`, `which`, `config` and the others, each of which
 * was documented only in the package's README, which is 500 KB.
 *
 * ## One page per subject, one entry per subpath
 *
 * A page is a subject, and a subject may be more than one subpath: `theme` and
 * `theme/presets` are one idea in two files, and `jsx-runtime` is what a compiler
 * imports on behalf of `template`. So an entry names its `subpaths`, the first of
 * which is the page's address, and `test/modules.test.ts` holds the whole of
 * `exports` to this list: a subpath that is on no page, and is not in
 * `NOT_MODULES` under the reason it has none, fails it. That is the guarantee the
 * component pages have, and it is what keeps this list complete when somebody
 * publishes a subpath and forgets the website.
 *
 * ## What is not written here
 *
 * The page. It is **generated**, from two things the repository already holds
 * and which cannot go stale against it, because one of them is the other's
 * source:
 *
 * - the prose and the examples are the sections of `packages/sigil/README.md`
 *   named in `readme`, which `packages/sigil/test/markdown-links.test.ts` already
 *   holds true and the guide test already replays in part;
 * - the **Exports** table is read off the built declarations (`dist/*.d.mts`),
 *   with the first sentence of each export's own JSDoc, so a name that is
 *   exported appears on its page whether or not anybody wrote about it, and a
 *   page cannot list one that is gone.
 *
 * What is here is the grouping, the title, and one sentence, which is what the
 * index, a search result and the page's own lede say. A module with no README
 * section (an empty `readme`) is documented by its module comment and its exports,
 * and a second subpath on a page with no section of its own has its module comment
 * under its exports; every module has one today.
 *
 * Imported by the client (the sidebar), so nothing here reads a file.
 */

/**
 * The groups, in the order the index shows them.
 *
 * An id is the slug of the title: the index is generated markdown whose headings
 * are anchored by their slug, and a group's link in the sidebar is that anchor.
 * `test/modules.test.ts` holds the two together.
 */
export const MODULE_GROUPS = [
  {
    id: 'terminal-text',
    title: 'Terminal text',
    blurb: 'Styling, wrapping and measuring what is printed.',
  },
  {
    id: 'drawing',
    title: 'Drawing',
    blurb: 'Elements, styles, layout and the canvas a full-screen app is painted on.',
  },
  {
    id: 'running-an-app',
    title: 'Running an app',
    blurb: 'The full-screen runner, the renderer under it, the terminal and its input.',
  },
  {
    id: 'command-lines',
    title: 'Command lines',
    blurb: 'What a parsed command line, its help, its errors and its output are made of.',
  },
  {
    id: 'system',
    title: 'System',
    blurb: 'Config files, base directories, executables, the trash and update checks.',
  },
] as const;

export type ModuleGroupId = (typeof MODULE_GROUPS)[number]['id'];

/** One page. */
export interface ModuleEntry {
  /** The page's address under `/docs/modules/`: the first subpath's name. */
  readonly slug: string;
  /** What the card, the sidebar and the page call it: the subpath, as it is imported. */
  readonly name: string;
  readonly group: ModuleGroupId;
  /**
   * The subpaths it is about, as `exports` spells them without the `./`, the
   * page's own first.
   */
  readonly subpaths: readonly string[];
  /** One sentence: the lede of the page, its description, and its line on the index. */
  readonly description: string;
  /**
   * The headings of the README sections that are this module's prose, in the
   * order the page shows them, as written there without the `#`s.
   *
   * A heading of the form `` `sigil/x` `` is the module's own section, and when it
   * is the first the page runs straight on from the lede with no heading of its
   * own; any other is a section of its own in the page.
   */
  readonly readme: readonly string[];
  /**
   * Names the page lists apart from its other exports, under a closing section that is the
   * README's own heading "Used by compiled output" (SIG-1272): what `sigil build` writes into an
   * app and an app never calls. The exports table leaves them out and says where they are, and
   * the README's last subsection of that name moves to the end of the page, after the table.
   */
  readonly compiled?: readonly string[];
}

/** Every module page, by group, in the order each group lists them. */
export const MODULES: readonly ModuleEntry[] = [
  // ------------------------------------------------------------------- text
  {
    slug: 'ansi',
    name: 'ansi',
    group: 'terminal-text',
    subpaths: ['ansi'],
    description:
      'Chainable ANSI styling, stripping, and color and hyperlink support detection, with no dependency.',
    readme: ['`sigil/ansi`'],
  },
  {
    slug: 'wrap',
    name: 'wrap',
    group: 'terminal-text',
    subpaths: ['wrap'],
    description:
      'Wrap, indent and truncate text that holds ANSI styles, keeping the styles right across the break.',
    readme: ['`sigil/wrap`'],
  },
  {
    slug: 'width',
    name: 'width',
    group: 'terminal-text',
    subpaths: ['width'],
    description:
      'How many columns a string takes on a terminal: grapheme clusters and East Asian Width.',
    readme: ['`sigil/width`'],
  },

  // ---------------------------------------------------------------- drawing
  {
    slug: 'element',
    name: 'element',
    group: 'drawing',
    subpaths: ['element'],
    description:
      'The element tree a full-screen app and every component are built from: box, text and raw.',
    readme: ['`sigil/element`'],
  },
  {
    slug: 'template',
    name: 'template',
    group: 'drawing',
    subpaths: ['template', 'jsx-runtime', 'jsx-dev-runtime'],
    description:
      'The ui tag, which needs no build step, and the JSX runtimes: two syntaxes for one element tree.',
    readme: ['`sigil/template`', '`sigil/jsx-runtime` and `sigil/jsx-dev-runtime`'],
    compiled: [
      'appendValue',
      'applyProp',
      'applyRef',
      'applyText',
      'rawElement',
      'rootElement',
      'runComponent',
    ],
  },
  {
    slug: 'style',
    name: 'style',
    group: 'drawing',
    subpaths: ['style'],
    description:
      'Style properties, selectors, the cascade, transitions and animations, and color degradation.',
    readme: ['`sigil/style`'],
  },
  {
    slug: 'theme',
    name: 'theme',
    group: 'drawing',
    subpaths: ['theme', 'theme/presets'],
    description: 'The framework stylesheet, what a theme is, and the themes sigil ships.',
    readme: ['`sigil/theme`', '`sigil/theme/presets`'],
  },
  {
    slug: 'layout',
    name: 'layout',
    group: 'drawing',
    subpaths: ['layout'],
    description: 'A flexbox subset over whole terminal cells, runnable with no terminal at all.',
    readme: ['`sigil/layout`'],
  },
  {
    slug: 'canvas',
    name: 'canvas',
    group: 'drawing',
    subpaths: ['canvas'],
    description: 'A cell buffer and the diff that paints it: Pixels, Dots, styles and selection.',
    readme: ['`sigil/canvas`'],
  },
  {
    slug: 'signals',
    name: 'signals',
    group: 'drawing',
    subpaths: ['signals'],
    description:
      'The reactive core, shaped like the TC39 Signals proposal: state, computed, watcher and effect.',
    readme: ['`sigil/signals`'],
  },
  {
    slug: 'png',
    name: 'png',
    group: 'drawing',
    subpaths: ['png'],
    description: 'Decode and encode PNG files with nothing beyond node:zlib.',
    readme: ['`sigil/png`'],
  },

  // ---------------------------------------------------------------- running
  {
    slug: 'app',
    name: 'app',
    group: 'running-an-app',
    subpaths: ['app'],
    description:
      'runApp(): from a component to a running full-screen program, put back on the way out.',
    readme: ['`sigil/app`'],
  },
  {
    slug: 'renderer',
    name: 'renderer',
    group: 'running-an-app',
    subpaths: ['renderer'],
    description:
      'Components, effects and the frame loop: where signals, elements, style, layout and the canvas become one thing.',
    readme: ['`sigil/renderer`'],
  },
  {
    slug: 'terminal',
    name: 'terminal',
    group: 'running-an-app',
    subpaths: ['terminal'],
    description:
      "The terminal's global state: its streams and size, the cursor, raw mode and a live region.",
    readme: ['`sigil/terminal`'],
  },
  {
    slug: 'input',
    name: 'input',
    group: 'running-an-app',
    subpaths: ['input'],
    description: 'One owner of stdin: key decoding, focus, the mouse, selection and the clipboard.',
    readme: ['`sigil/input`'],
  },
  {
    slug: 'form',
    name: 'form',
    group: 'running-an-app',
    subpaths: ['form'],
    description:
      "A form's state with no elements in it: the values being edited, what was saved, each field's error, and whether it has been shown.",
    readme: ['`sigil/form`'],
  },
  {
    slug: 'vt',
    name: 'vt',
    group: 'running-an-app',
    subpaths: ['vt'],
    description:
      'A terminal emulator: run a program, keep its screen as a grid of cells, and send it keys, pastes and the mouse.',
    readme: ['`sigil/vt`'],
  },

  // -------------------------------------------------------------------- cli
  {
    slug: 'help',
    name: 'help',
    group: 'command-lines',
    subpaths: ['help'],
    description: 'The generated help screen: render it for a command chain, and hook into it.',
    readme: ['`sigil/help`', 'Help'],
  },
  {
    slug: 'output',
    name: 'output',
    group: 'command-lines',
    subpaths: ['output'],
    description:
      'Write to standard output without being killed by the reader leaving, and know that it landed.',
    readme: ['`sigil/output`'],
  },
  {
    slug: 'error-handler',
    name: 'error-handler',
    group: 'command-lines',
    subpaths: ['error-handler'],
    description:
      'Escape a value a message quotes, and tell a Node system error from a crash. The error classes and handler are on the root.',
    readme: [
      '`sigil/error-handler`',
      '`errorHandler`, `renderError`, `errorExitCode`, `errorMessage`',
      '`CLIError` and `UsageError`',
    ],
  },
  {
    slug: 'extensions',
    name: 'extensions',
    group: 'command-lines',
    subpaths: ['extensions'],
    description:
      'Mount another program as a command: a sigil app in process, a script or a binary as a child that owns the terminal.',
    readme: ['`sigil/extensions`', 'Mounting another program as a command'],
  },
  {
    slug: 'reference',
    name: 'reference',
    group: 'command-lines',
    subpaths: ['reference'],
    description:
      "An app's command surface as data (every command, option and argument), and as a JSON Schema for each command's input.",
    readme: ['`sigil/reference`'],
  },
  {
    slug: 'coerce',
    name: 'coerce',
    group: 'command-lines',
    subpaths: ['coerce'],
    description: "The parser's coercion on its own: a string into a value of a declared data type.",
    readme: ['`sigil/coerce`'],
  },
  {
    slug: 'suggest',
    name: 'suggest',
    group: 'command-lines',
    subpaths: ['suggest'],
    description: 'The parser\'s "did you mean" rule: the nearest candidate to what was typed.',
    readme: ['`sigil/suggest`'],
  },
  {
    slug: 'i18n',
    name: 'i18n',
    group: 'command-lines',
    subpaths: ['i18n'],
    description:
      'Translation: the __ tag, plurals, the locale chain and catalogs, with the English as the key.',
    readme: ['`sigil/i18n`', 'Translating'],
  },
  {
    slug: 'testing',
    name: 'testing',
    group: 'command-lines',
    subpaths: ['testing'],
    description:
      'Run a command or a full-screen app in a test: a faked terminal, keys and screen assertions.',
    // not `sigil/testing`, which is the README's stub pointing at this section
    readme: ['Testing'],
  },

  // ----------------------------------------------------------------- system
  {
    slug: 'config',
    name: 'config',
    group: 'system',
    subpaths: ['config'],
    description:
      'Layered config files: one merged, typed view over defaults, files and the environment, written back safely.',
    readme: ['`sigil/config`', 'Config files'],
  },
  {
    slug: 'paths',
    name: 'paths',
    group: 'system',
    subpaths: ['paths'],
    description: 'XDG base directories on every platform, with ~ expanded.',
    readme: ['`sigil/paths`'],
  },
  {
    slug: 'which',
    name: 'which',
    group: 'system',
    subpaths: ['which'],
    description: 'Resolve an executable name against PATH, the way the which command does.',
    readme: ['`sigil/which`'],
  },
  {
    slug: 'trash',
    name: 'trash',
    group: 'system',
    subpaths: ['trash'],
    description:
      'Move a file or directory to the trash on any platform, where the user can take it back, and list or restore what is there.',
    readme: ['`sigil/trash`'],
  },
  {
    slug: 'updates',
    name: 'updates',
    group: 'system',
    subpaths: ['updates'],
    description:
      'Check npm, GitHub or a URL for a newer version in a spawned worker that never blocks the CLI.',
    readme: ['`sigil/updates`'],
  },
];

/**
 * The subpaths that have no page here, each under the reason it has none.
 *
 * Keyed by the subpath as `exports` spells it without the `./`; a key ending in
 * `/*` stands for every subpath under that prefix. The test refuses a subpath that
 * is in neither this nor `MODULES`, a subpath in both, and an entry for one that
 * is no longer published, so the list cannot outlive its reasons.
 */
export const NOT_MODULES: Readonly<Record<string, string>> = {
  '.': 'the root entry, which is the parser: the guides and the parser reference',
  components: 'the components, which have a page each under /docs/components',
  'components/*': 'one component each, on its page under /docs/components',
  'components/keys':
    'not a component: decodeKeys() and isAbort(), which have no component page and are written up on the input module page',
  'extensions/install':
    'the extension installer, on the Letting users install extensions guide at /docs/installing-extensions: a module page is addressed by one word and this subpath has a slash in it',
  'internal/addon':
    "the run-time half of a native addon carried in a packaged binary, which `sigil package` writes calls to and an app never does: not an app's API",
  'internal/i18n-keys':
    "sigil's own message keys, read by `sigil check` and `sigil build` to say which an app's catalogs leave untranslated: not an app's API",
  'internal/routes':
    "the route rules `sigil build` shares with the runtime, published so the toolchain can import them: not an app's API",
  'internal/toolchain':
    "the few rules the runtime and `@ttylabs/cli` state once, the runtime template emitter, `Expr` and `parse()`, the property table the utility generator reads, and the rules the two template emitters share, published so the toolchain can import them: not an app's API",
  'package.json': 'the manifest, exported so that tools can read the version',
};

/** The modules' index. */
export const MODULES_HREF = '/docs/modules';

/** The address of one module's page. */
export function moduleHref(slug: string): string {
  return `${MODULES_HREF}/${slug}`;
}

/** The address of a group on the index. */
export function moduleGroupHref(id: ModuleGroupId): string {
  return `${MODULES_HREF}#${id}`;
}

/** One module by its page's address segment. */
export function moduleEntry(slug: string): ModuleEntry | undefined {
  return MODULES.find((entry) => entry.slug === slug);
}

/** The modules of one group, in the order they are listed. */
export function modulesOf(group: ModuleGroupId): ModuleEntry[] {
  return MODULES.filter((entry) => entry.group === group);
}

/** What the index says before its groups. */
export const MODULES_LEDE =
  'The parts of @ttylabs/sigil that are not components, one page each: import them by subpath, and use only what an app needs.';
