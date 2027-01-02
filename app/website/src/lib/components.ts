/**
 * The components: what `/docs/components` lists and what each page is about.
 *
 * ## What counts as a component
 *
 * **A component is an export of `@ttylabs/sigil/components`, or of its own subpath
 * when it is only a `*View()` builder (`codeView()`), that a program calls
 * to ask something or to draw something**: a prompt, a function that returns or
 * prints styled text, a live object that draws while work runs (a spinner, a
 * bar), or an element for a full-screen app. Its other forms -- the `View` that
 * returns the same thing as an element, the `State` behind it, the companion
 * that wires its keys into a router -- are on the same page, and are listed in
 * its `exports`. They are on the component's own subpath and **not on the barrel**,
 * which keeps to what an app calls (SIG-1266): `describe*()`, a `*View()` builder
 * and a `*State()` are `@ttylabs/sigil/components/<name>`'s.
 *
 * Everything else the barrel exports, and the plumbing it leaves to a subpath, is a **helper**: a guard an app narrows with, a
 * glyph set it passes in, a parser or encoder it calls on its own. The pieces a prompt
 * of your own is built from are on a subpath too and are listed here under the same
 * reason. Those are listed in `HELPERS` under the reason they are not components.
 *
 * `test/components.test.ts` holds the barrel to exactly those two lists: an
 * export that is in neither fails it, so a new component cannot ship without a
 * page and a new helper cannot ship without somebody deciding it is one. The
 * repository's own signal table (`prompt-signal.test.ts`) decides "is a prompt"
 * from the type instead, and could, because that is a property of a signature;
 * "draws something worth a page" is not, so here it is a list with a reason.
 *
 * ## What is not written here
 *
 * Anything the code already says. The options and their types are read from the
 * declarations; the output is captured by running the example; whether a
 * component has an accessible line form and takes an `AbortSignal` is whether
 * its options have `accessible` and `signal`; the description of a component
 * that is a file of its own is the one `sigil add` lists for that file. What is
 * here is the family, the example's keys, and the words for components that
 * share a file with others.
 *
 * Imported by the client (the sidebar), so nothing here reads a file.
 */

/** The three families, in the order the index shows them. */
export const FAMILIES = [
  { id: 'prompts', title: 'Prompts', blurb: 'Ask one question and resolve to the answer.' },
  { id: 'output', title: 'Output', blurb: 'Report what a command is doing.' },
  {
    id: 'fullscreen',
    title: 'Full-screen',
    blurb: 'Elements for apps that own the whole terminal.',
  },
] as const;

export type FamilyId = (typeof FAMILIES)[number]['id'];

/**
 * One thing an example's capture does once it has drawn: a key by its name in
 * `KEYS` from `@ttylabs/sigil/testing` (or `ctrlC` or `ctrlD`), text typed as one read, or
 * time let pass on the capture's clock.
 */
export type Step =
  | 'backspace'
  | 'ctrlC'
  | 'ctrlD'
  | 'delete'
  | 'down'
  | 'end'
  | 'enter'
  | 'escape'
  | 'home'
  | 'left'
  | 'pageDown'
  | 'pageUp'
  | 'right'
  | 'shiftTab'
  | 'space'
  | 'tab'
  | 'up'
  | { readonly text: string }
  | { readonly wait: number };

/** How a component's example is run for its captures. */
export interface Example {
  /** What is done once it has drawn, for the rendered and 40-column views. */
  readonly steps?: readonly Step[];
  /** The same for the accessible view, which is answered by typing a line. */
  readonly accessibleSteps?: readonly Step[];
  /** What the caption under the views says the steps were, after "The prompt ...". */
  readonly caption?: string;
  /** Where it is run, from the repository root, when not the example project. */
  readonly cwd?: string;
  /** Rows of the screen, for an example taller than 24. */
  readonly rows?: number;
  /** `false` to list no keys, for an example whose keys hand the terminal to something else. */
  readonly probe?: false;
}

/** A recipe on a component's page: one more example, beside its output. */
export interface Recipe {
  /** The heading's anchor. */
  readonly id: string;
  readonly title: string;
  /** What it is for, a sentence or two. */
  readonly body: string;
  /** The example file in `src/content/components/`, without `.mjs`. */
  readonly file: string;
  /** What the shell line over its output says was run. */
  readonly command: string;
  readonly steps?: readonly Step[];
}

export interface ComponentEntry {
  /** The page's address under `/docs/components/`, and the example's file name. */
  readonly slug: string;
  /** What the card and the page call it: `select()`, `log`, `Tabs`. */
  readonly name: string;
  readonly family: FamilyId;
  /** The exports its page is about, the component itself first. */
  readonly exports: readonly string[];
  /** The `sigil add` entry it is copied in with, when it has one. */
  readonly registry?: string;
  /**
   * One sentence. Left out for a component that is the whole of its `sigil add`
   * entry, whose description is that entry's.
   */
  readonly description?: string;
  /** A sentence or two more for the page's lede, after the description. */
  readonly lede?: string;
  readonly example?: Example;
  readonly recipes?: readonly Recipe[];
  /** Siblings to link from the page, by slug; the rest of the family by default. */
  readonly related?: readonly string[];
}

/** Every component, by family, in the order each family lists them. */
export const COMPONENTS: readonly ComponentEntry[] = [
  // ---------------------------------------------------------------- prompts
  {
    slug: 'text',
    name: 'textPrompt()',
    family: 'prompts',
    exports: ['textPrompt'],
    registry: 'prompt',
    description: 'One line of text, with a default, a placeholder and validation.',
    example: { steps: [{ text: 'ledger' }], accessibleSteps: [{ text: 'ledger' }, 'enter'] },
  },
  {
    slug: 'password',
    name: 'password()',
    family: 'prompts',
    exports: ['password'],
    registry: 'prompt',
    description: 'Text that is never shown as it is typed, for a token or a passphrase.',
    example: { steps: [{ text: 'hunter22' }], accessibleSteps: [{ text: 'hunter22' }, 'enter'] },
  },
  {
    slug: 'number',
    name: 'number()',
    family: 'prompts',
    exports: ['number'],
    registry: 'number',
    example: { steps: ['up', 'up'], accessibleSteps: ['backspace', { text: '5' }, 'enter'] },
  },
  {
    slug: 'masked-text',
    name: 'maskedText()',
    family: 'prompts',
    exports: ['maskedText'],
    registry: 'masked-text',
    example: { steps: [{ text: '612555' }], accessibleSteps: [{ text: '6125550142' }, 'enter'] },
  },
  {
    slug: 'multiline',
    name: 'multiline()',
    family: 'prompts',
    exports: ['multiline'],
    registry: 'prompt',
    description: 'Several lines of text, for a commit message or anything longer than a line.',
    example: {
      steps: [{ text: 'Sort help by code unit' }, 'enter', { text: 'so it is stable' }],
      // Ctrl-D, which is what submits
      accessibleSteps: [{ text: 'Sort help by code unit' }, 'enter', { text: '\u0004' }],
    },
  },
  {
    slug: 'autocomplete',
    name: 'autocomplete()',
    family: 'prompts',
    exports: ['autocomplete'],
    registry: 'autocomplete',
    description: 'Type to narrow a list, or to search a source that answers as you type.',
    example: { steps: [{ text: 'eu' }], accessibleSteps: [{ text: 'eu' }, 'enter'] },
  },
  {
    slug: 'repl',
    name: 'repl()',
    family: 'prompts',
    exports: ['repl', 'Repl', 'createRepl', 'wordCompleter'],
    registry: 'repl',
    lede: 'Each submitted line stays in the scrollback and the terminal is free for the command; `Repl` is the same editor as an element for a full-screen layout.',
    example: {
      steps: [{ text: 'dep' }, 'tab', { text: ' prod' }],
      accessibleSteps: [{ text: 'status' }, 'enter'],
    },
  },
  {
    slug: 'command-repl',
    name: 'commandRepl()',
    family: 'prompts',
    exports: ['commandRepl', 'commandLine'],
    description:
      "An app's own commands as a REPL, completed from the parser, with the usage in the footer.",
    lede: "Each line is split as a shell would and run through `main()`, so a mistake is the parser's message and the prompt comes back; `help`, `exit` and `history` are commands too.",
    example: {
      steps: [{ text: 'dep' }, 'tab'],
      accessibleSteps: [{ text: 'status' }, 'enter'],
    },
    related: ['repl'],
  },
  {
    slug: 'autocomplete-multiselect',
    name: 'autocompleteMultiselect()',
    family: 'prompts',
    exports: ['autocompleteMultiselect'],
    registry: 'autocomplete',
    description: 'Several choices from a list you filter by typing, ticks kept across filters.',
    example: {
      steps: [{ text: 're' }, 'space', 'down', 'space'],
      accessibleSteps: [{ text: 're' }, 'enter'],
    },
  },
  {
    slug: 'path',
    name: 'path()',
    family: 'prompts',
    exports: ['path'],
    registry: 'path',
    example: {
      steps: [{ text: 'src/c' }, 'tab'],
      accessibleSteps: [{ text: 'src/config.ts' }, 'enter'],
    },
  },
  {
    slug: 'file-picker',
    name: 'filePicker()',
    family: 'prompts',
    exports: ['filePicker'],
    registry: 'file-picker',
    example: { steps: ['enter', 'down'], accessibleSteps: [{ text: '1' }, 'enter'] },
  },
  {
    slug: 'date',
    name: 'date()',
    family: 'prompts',
    exports: ['date'],
    registry: 'date',
    example: { steps: ['right', 'up'], accessibleSteps: [{ text: '2026-11-20' }, 'enter'] },
  },
  {
    slug: 'pick-date',
    name: 'pickDate()',
    family: 'prompts',
    exports: ['pickDate'],
    description: 'A day picked from a month drawn as a calendar, with the arrows.',
    example: { steps: ['right', 'down'], accessibleSteps: [{ text: '2026-11-20' }, 'enter'] },
  },
  {
    slug: 'confirm',
    name: 'confirm()',
    family: 'prompts',
    exports: ['confirm'],
    registry: 'prompt',
    description: 'Yes or no, with the default in capitals.',
    example: { accessibleSteps: [{ text: 'y' }, 'enter'] },
  },
  {
    slug: 'toggle',
    name: 'toggle()',
    family: 'prompts',
    exports: ['toggle'],
    registry: 'toggle',
    example: { steps: ['right'], accessibleSteps: [{ text: 'on' }, 'enter'] },
  },
  {
    slug: 'select',
    name: 'select()',
    family: 'prompts',
    exports: ['select', 'separator'],
    registry: 'prompt',
    description: 'One choice from a list, answered with the arrow keys and Enter.',
    lede: 'The prompt resolves to the value of the choice, and settles to one line once it is answered.',
    example: {
      steps: ['down'],
      caption: 'after one press of the down arrow',
      accessibleSteps: [{ text: '2' }, 'enter'],
    },
    recipes: [
      {
        id: 'timeout',
        title: 'Use a default after a timeout',
        body: "A deploy script shouldn't wait forever for somebody who walked away. Give the prompt a signal, and fall back when it fires: the prompt rejects with the signal's own reason, a `TimeoutError`, and gives the screen back as a cancel does.",
        file: 'select-timeout',
        command: 'node deploy.mjs',
        steps: [{ wait: 10_000 }],
      },
    ],
    related: ['select-key', 'autocomplete', 'group'],
  },
  {
    slug: 'multiselect',
    name: 'multiselect()',
    family: 'prompts',
    exports: ['multiselect'],
    registry: 'prompt',
    description: 'Any number of choices from a list, ticked with Space.',
    example: {
      steps: ['space', 'down', 'down', 'space'],
      accessibleSteps: [{ text: '1, 3' }, 'enter'],
    },
  },
  {
    slug: 'grid-multiselect',
    name: 'gridMultiselect()',
    family: 'prompts',
    exports: ['gridMultiselect'],
    registry: 'grid-multiselect',
    example: { steps: ['space', 'right', 'down', 'space', 'up', 'up', 'space'] },
  },
  {
    slug: 'group-multiselect',
    name: 'groupMultiselect()',
    family: 'prompts',
    exports: ['groupMultiselect'],
    registry: 'group-multiselect',
    example: { steps: ['down', 'space', 'down', 'down', 'down', 'space'] },
  },
  {
    slug: 'select-key',
    name: 'selectKey()',
    family: 'prompts',
    exports: ['selectKey'],
    registry: 'select-key',
    example: { accessibleSteps: [{ text: 's' }, 'enter'] },
  },
  {
    slug: 'select-row',
    name: 'selectRow()',
    family: 'prompts',
    exports: ['selectRow'],
    registry: 'select-row',
    example: { steps: ['down', 'down'] },
  },
  {
    slug: 'sort',
    name: 'sort()',
    family: 'prompts',
    exports: ['sort'],
    registry: 'sort',
    example: { steps: ['down', 'space', 'up'] },
  },
  {
    slug: 'list',
    name: 'list()',
    family: 'prompts',
    exports: ['list'],
    registry: 'list',
    example: {
      steps: [{ text: 'api, cli, docs' }],
      accessibleSteps: [{ text: 'api, cli' }, 'enter'],
    },
  },
  {
    slug: 'select-tree',
    name: 'selectTree()',
    family: 'prompts',
    exports: ['selectTree'],
    registry: 'tree',
    description: 'One item from a nested list whose branches open and close.',
    example: { steps: ['down', 'right', 'down'] },
  },
  {
    slug: 'directory-tree',
    name: 'directoryTree()',
    family: 'prompts',
    exports: ['directoryTree', 'directoryRoot'],
    registry: 'tree',
    description: 'A file or a folder, from a tree of the file system read as it opens.',
    example: { steps: ['down', 'right', 'down'] },
  },
  {
    slug: 'command-palette',
    name: 'commandPalette()',
    family: 'prompts',
    exports: ['commandPalette'],
    registry: 'palette',
    example: { steps: [{ text: 'dep' }] },
  },
  {
    slug: 'editor',
    name: 'editor()',
    family: 'prompts',
    exports: ['editor'],
    registry: 'editor',
    // Enter hands the terminal to another program, which a capture cannot show
    example: { probe: false },
  },
  {
    slug: 'group',
    name: 'group()',
    family: 'prompts',
    exports: ['group', 'intro', 'outro', 'cancel'],
    registry: 'group',
    example: { steps: [{ text: 'ledger' }, 'enter'] },
  },

  // ----------------------------------------------------------------- output
  {
    slug: 'log',
    name: 'log',
    family: 'output',
    exports: ['log', 'createLog', 'logView'],
    registry: 'log',
  },
  {
    slug: 'spinner',
    name: 'createSpinner()',
    family: 'output',
    exports: ['createSpinner', 'spinnerView', 'spinnerState'],
    registry: 'spinner',
    lede: '`sigil add spinner` copies it into your app, and `sigil add spinner-frames` copies in more sets for its `frames` option: dots variants, a star, a triangle, sand and the rest.',
    example: { steps: [{ wait: 400 }] },
  },
  {
    slug: 'progress',
    name: 'createProgress()',
    family: 'output',
    exports: ['createProgress', 'progressView', 'progressState', 'trackProgress'],
    registry: 'progress',
    example: { steps: [{ wait: 1_200 }] },
  },
  {
    slug: 'multi-progress',
    name: 'createMultiProgress()',
    family: 'output',
    exports: ['createMultiProgress'],
    registry: 'multi-progress',
    example: { steps: [{ wait: 1_000 }] },
  },
  {
    slug: 'tasks',
    name: 'tasks()',
    family: 'output',
    exports: ['tasks', 'skip'],
    registry: 'tasks',
    description: 'A list of work with a spinner on the running step and a line for each one done.',
    example: { steps: [{ wait: 1_500 }] },
  },
  {
    slug: 'task-log',
    name: 'taskLog()',
    family: 'output',
    exports: ['taskLog'],
    registry: 'tasks',
    description: "A subprocess's output in a window under a spinner, cleared when it succeeds.",
    example: { steps: [{ wait: 600 }] },
  },
  {
    slug: 'table',
    name: 'table()',
    family: 'output',
    exports: ['table', 'tableView', 'tableRowView'],
    registry: 'table',
  },
  {
    slug: 'badge',
    name: 'badge()',
    family: 'output',
    exports: ['badge', 'badgeView', 'Badge'],
    registry: 'badge',
  },
  {
    slug: 'note',
    name: 'note()',
    family: 'output',
    exports: ['note', 'noteView'],
    registry: 'note',
  },
  {
    slug: 'rule',
    name: 'rule()',
    family: 'output',
    exports: ['rule', 'ruleView'],
    registry: 'rule',
  },
  {
    slug: 'markdown',
    name: 'markdown()',
    family: 'output',
    exports: ['markdown', 'markdownView'],
    registry: 'markdown',
  },
  {
    slug: 'diff',
    name: 'diff()',
    family: 'output',
    exports: ['diff', 'diffView'],
    registry: 'diff',
  },
  {
    slug: 'outline',
    name: 'outline()',
    family: 'output',
    exports: ['outline', 'outlineView', 'createOutline'],
    registry: 'outline',
  },
  {
    slug: 'tree',
    name: 'tree()',
    family: 'output',
    exports: ['tree', 'treeView'],
    registry: 'tree',
    description: 'Nested data printed with ├── and └── guides, the way `tree` prints a folder.',
  },
  {
    slug: 'calendar',
    name: 'calendar()',
    family: 'output',
    exports: ['calendar', 'calendarView'],
    description: 'A month as a grid, with today, a selected day and highlighted days marked.',
  },
  {
    slug: 'sparkline',
    name: 'sparkline()',
    family: 'output',
    exports: ['sparkline', 'sparklineView', 'Sparkline', 'Series'],
    registry: 'chart',
    description:
      'A row of numbers as one line of block characters, or a live element fed from a Series and sized by the layout.',
  },
  {
    slug: 'bar-chart',
    name: 'barChart()',
    family: 'output',
    exports: ['barChart', 'barChartView', 'BarChart'],
    registry: 'chart',
    description: 'Labelled values as horizontal or vertical bars, printed or live.',
  },
  {
    slug: 'line-chart',
    name: 'lineChart()',
    family: 'output',
    exports: ['lineChart', 'lineChartView', 'LineChart', 'describeLineChart'],
    registry: 'chart',
    description: 'Series drawn in braille dots, with an axis and a legend, printed or live.',
  },
  {
    slug: 'gauge',
    name: 'gauge()',
    family: 'output',
    exports: ['gauge', 'gaugeView', 'Gauge'],
    registry: 'chart',
    description:
      'One value against its range, coloured by the threshold it is past, printed or live.',
  },
  {
    slug: 'page-indicator',
    name: 'pageIndicator()',
    family: 'output',
    exports: [
      'pageIndicator',
      'pageIndicatorView',
      'createPaginator',
      'paginatorView',
      'paginatorState',
    ],
    description: 'Which page of several this is, as dots or as numbers.',
  },
  {
    slug: 'stopwatch',
    name: 'stopwatch()',
    family: 'output',
    exports: ['stopwatch'],
    registry: 'clock',
    description: 'Time since a start, as a readout that ticks where it can draw.',
    example: { steps: [{ wait: 3_200 }] },
  },
  {
    slug: 'timer',
    name: 'timer()',
    family: 'output',
    exports: ['timer'],
    registry: 'clock',
    description: 'A countdown that resolves when it reaches zero, or says it was stopped.',
    example: { steps: [{ wait: 1_200 }] },
  },
  {
    slug: 'typewriter',
    name: 'createTypewriter()',
    family: 'output',
    exports: ['createTypewriter', 'typewriterView', 'typewriterReveal', 'typewriterState'],
    registry: 'typewriter',
    example: { steps: [{ wait: 600 }] },
  },
  {
    slug: 'decrypt',
    name: 'decrypt()',
    family: 'output',
    exports: ['decrypt', 'createDecrypt', 'decryptView', 'decryptReveal', 'decryptState'],
    registry: 'decrypt',
    example: { steps: [{ wait: 3_000 }] },
  },
  {
    slug: 'large-text',
    name: 'largeText()',
    family: 'output',
    exports: ['largeText', 'largeTextView'],
    registry: 'large-text',
    example: { cwd: 'demos/components/fonts' },
  },
  {
    slug: 'qrcode',
    name: 'qrcode()',
    family: 'output',
    exports: ['qrcode', 'qrcodeView'],
    registry: 'qrcode',
    example: { rows: 30 },
  },
  {
    slug: 'image',
    name: 'image()',
    family: 'output',
    exports: ['image', 'imageView'],
    registry: 'image',
    example: { cwd: 'demos/components/images', rows: 30 },
  },

  // ------------------------------------------------------------- fullscreen
  {
    slug: 'tabs',
    name: 'Tabs',
    family: 'fullscreen',
    exports: ['Tabs', 'describeTabs', 'tabRowView', 'tabsActive'],
    registry: 'tabs',
    example: { steps: ['tab', 'right'] },
  },
  {
    slug: 'list-view',
    name: 'ListView',
    family: 'fullscreen',
    exports: [
      'ListView',
      'createListSelection',
      'describeListView',
      'describedHosts',
      'listControl',
    ],
    registry: 'list-view',
    example: { steps: ['tab', 'down', 'space', 'down', 'down', 'space'] },
  },
  {
    slug: 'tree-list-view',
    name: 'TreeListView',
    family: 'fullscreen',
    exports: ['TreeListView', 'describeTreeListView', 'treeListControl'],
    registry: 'tree-list-view',
    example: { steps: ['tab', 'down', 'right', 'right', 'down', 'right'] },
    related: ['list-view', 'tree'],
  },
  {
    slug: 'diff-view',
    name: 'DiffView',
    family: 'fullscreen',
    exports: ['DiffView', 'describeDiffView'],
    registry: 'diff-view',
    example: { steps: ['tab', { text: ']' }] },
    related: ['diff', 'scroll-box'],
  },
  {
    slug: 'markdown-viewer',
    name: 'MarkdownViewer',
    family: 'fullscreen',
    description:
      'A Markdown document in a scrolling pane that builds only the part in view, so a long one costs a screenful.',
    exports: ['MarkdownViewer'],
    example: { steps: ['tab', 'pageDown'] },
    related: ['markdown', 'scroll-box', 'diff-view'],
  },
  {
    slug: 'code-view',
    name: 'codeView()',
    family: 'fullscreen',
    exports: ['codeView'],
    registry: 'code-view',
    // nothing in it takes a key: it is lines to draw, and a scroll box beside it
    // is what moves them
    example: { probe: false },
    related: ['diff-view', 'markdown', 'scroll-box'],
  },
  {
    slug: 'treemap',
    name: 'Treemap',
    family: 'fullscreen',
    exports: ['Treemap', 'describeTreemap'],
    registry: 'treemap',
    example: { steps: ['tab', 'right'] },
    related: ['image', 'bar-chart', 'tree-list-view'],
  },
  {
    slug: 'terminal-view',
    name: 'TerminalView',
    family: 'fullscreen',
    exports: ['TerminalView'],
    description: "Another program's screen in a box: what a terminal would draw of its output.",
    lede: 'It draws an emulator from `@ttylabs/sigil/vt`, sizes it to the box, and sends the keys, pastes and mouse the person gives it back to the program as a terminal would.',
    // the keys are the program's once it has the focus, so there is none to list
    example: { steps: ['tab', { text: 'ls' }], probe: false },
    related: ['tasks', 'scroll-box', 'pager'],
  },
  {
    slug: 'data-table',
    name: 'DataTable',
    family: 'fullscreen',
    exports: ['DataTable', 'dataTableControl', 'describeDataTable'],
    registry: 'data-table',
    example: { steps: ['tab', 'down', { text: '4' }] },
  },
  {
    slug: 'scroll-box',
    name: 'ScrollBox',
    family: 'fullscreen',
    exports: ['ScrollBox', 'scrollControl'],
    registry: 'scroll-box',
    example: { steps: ['tab', 'pageDown'] },
  },
  {
    slug: 'collapsible',
    name: 'Collapsible',
    family: 'fullscreen',
    exports: ['Collapsible', 'collapsibleGroup', 'describeCollapsible'],
    registry: 'collapsible',
    example: { steps: ['tab', 'enter'] },
  },
  {
    slug: 'panel',
    name: 'Panel',
    family: 'fullscreen',
    exports: ['Panel'],
    registry: 'panel',
    // nothing in it takes a key: it is the frame other things are put in
    example: { probe: false },
  },
  {
    slug: 'pane',
    name: 'Pane',
    family: 'fullscreen',
    exports: ['Pane', 'paneControl'],
    registry: 'pane',
    // its edge is a pointer's handle, focused by a click, which a capture cannot send
    example: { probe: false },
  },
  {
    slug: 'text-field',
    name: 'TextField',
    family: 'fullscreen',
    exports: ['TextField'],
    registry: 'text-field',
    example: { steps: ['tab', { text: 'ledger' }] },
  },
  {
    slug: 'button',
    name: 'Button',
    family: 'fullscreen',
    exports: ['Button', 'describeButton'],
    registry: 'button',
    example: { steps: ['tab'] },
  },
  {
    slug: 'checkbox',
    name: 'Checkbox',
    family: 'fullscreen',
    exports: ['Checkbox', 'describeCheckbox'],
    registry: 'checkbox',
    example: { steps: ['tab', 'space'] },
  },
  {
    slug: 'radio-set',
    name: 'RadioSet',
    family: 'fullscreen',
    exports: ['RadioSet', 'describeRadioSet'],
    registry: 'radio-set',
    example: { steps: ['tab', 'down'] },
  },
  {
    slug: 'slider',
    name: 'Slider',
    family: 'fullscreen',
    exports: ['Slider', 'describeSlider'],
    registry: 'slider',
    example: { steps: ['tab', 'right'] },
  },
  {
    slug: 'switch',
    name: 'Switch',
    family: 'fullscreen',
    exports: ['Switch', 'describeSwitch'],
    registry: 'switch',
    example: { steps: ['tab', 'right'] },
  },
  {
    slug: 'text-area',
    name: 'TextArea',
    family: 'fullscreen',
    exports: ['TextArea'],
    registry: 'text-area',
    example: {
      steps: [
        'tab',
        { text: 'Fix the parser' },
        'enter',
        'enter',
        { text: 'A value may start with -' },
      ],
    },
  },
  {
    slug: 'modal',
    name: 'openModal()',
    family: 'fullscreen',
    exports: ['openModal', 'confirmModal'],
    registry: 'modal',
    example: { steps: ['tab'] },
  },
  {
    slug: 'toast',
    name: 'showToast()',
    family: 'fullscreen',
    exports: ['showToast'],
    registry: 'toast',
    // the only key an app with a toast in it has is the app's own quit key
    example: { probe: false },
  },
  {
    slug: 'tooltip',
    name: 'attachTooltip()',
    family: 'fullscreen',
    exports: ['attachTooltip', 'placeTooltip'],
    registry: 'tooltip',
    example: { steps: ['tab', { wait: 600 }] },
  },
  {
    slug: 'menu',
    name: 'openMenu()',
    family: 'fullscreen',
    exports: ['openMenu', 'attachContextMenu'],
    registry: 'menu',
    // a menu holds every key while it is open, and Escape or Tab closes it, so a
    // probe pressing keys one at a time would be reading an app with no menu
    example: { steps: ['down'], probe: false },
    related: ['menubar', 'dropdown', 'modal', 'tooltip'],
  },
  {
    slug: 'menubar',
    name: 'Menubar',
    family: 'fullscreen',
    exports: ['Menubar', 'menubarControl'],
    registry: 'menubar',
    // Alt-F, which a terminal sends as Escape and the letter; no probe, for the
    // menu's reason
    example: { steps: [{ text: '\u001bf' }, 'down'], probe: false },
    related: ['menu', 'dropdown'],
  },
  {
    slug: 'dropdown',
    name: 'Dropdown',
    family: 'fullscreen',
    exports: ['Dropdown'],
    registry: 'dropdown',
    example: { steps: ['tab', 'enter', 'down'], probe: false },
    related: ['menu', 'menubar', 'text-field', 'select'],
  },
  {
    slug: 'key-help',
    name: 'keyHelp()',
    family: 'fullscreen',
    exports: ['keyHelp'],
    registry: 'key-help',
    // its keys are the app's, which is the whole point of it: they are what it draws
    example: { probe: false },
  },
  {
    slug: 'pager',
    name: 'page()',
    family: 'fullscreen',
    exports: ['page', 'createPager'],
    registry: 'pager',
    example: { steps: ['pageDown'] },
  },
  {
    slug: 'debug-overlay',
    name: 'enableDebugOverlay()',
    family: 'fullscreen',
    exports: ['enableDebugOverlay', 'captureConsole', 'createLogRing'],
    registry: 'debug-overlay',
    example: { steps: [{ wait: 100 }], probe: false },
  },
];

/**
 * The exports that are not components, by why not.
 *
 * Every other export of `@ttylabs/sigil/components` is in some entry's
 * `exports`; `test/components.test.ts` checks that the two lists between them
 * hold the barrel and name nothing that no subpath exports. They also hold the
 * plumbing the barrel leaves off, which is on the subpath that owns it (SIG-1266).
 */
export const HELPERS: Readonly<Record<string, readonly string[]>> = {
  'The engine and the parts a prompt of your own is built from': [
    'PROMPT_SYMBOLS',
    'askRemotely',
    'checkMenuEntries',
    'checkMenuInitial',
    'colorLevelOf',
    'controlFault',
    'fieldLayers',
    'forcedAccessible',
    'holdInput',
    'holdsControl',
    'labelParts',
    'layoutField',
    'listWindow',
    'menuClasses',
    'menuInitial',
    'mountLevel',
    'mountLive',
    'offsetIn',
    'opaqueFill',
    'openMenuSession',
    'promptAnswerSlot',
    'promptAnswered',
    'promptAsLines',
    'promptBuiltRows',
    'promptChoice',
    'promptCountBounds',
    'promptCountComplaint',
    'promptFooter',
    'promptHeadLine',
    'promptHeadWidths',
    'promptKeys',
    'promptLineChoice',
    'promptLineList',
    'promptLineNumbers',
    'promptLineQuestion',
    'promptListRows',
    'promptNote',
    'promptSameValue',
    'promptSeek',
    'promptSummary',
    'promptTailFits',
    'promptUnderHead',
    'promptValue',
    'promptWindow',
    'refuseControl',
    'refuseOwnedHooks',
    'refusePrompt',
    'rootOf',
    'runLinePrompt',
    'runPrompt',
    'setPromptNote',
    'tokenClasses',
    'tokensOf',
    'topLayer',
    'writeLine',
  ],
  "A REPL's history, to share between sessions or keep in a file of your own": [
    'createHistory',
    'replHistoryEnv',
    'replHistoryFile',
  ],
  'The parts a form control of your own is built from': [
    'controlCondition',
    'controlDisabled',
    'controlFlag',
    'controlState',
    'describeControls',
    'refuseUnheldFunction',
  ],
  'What a prompt answers with or rejects with': ['PromptBack', 'PromptError', 'isBack', 'isCancel'],
  'Editing a line of text, and reading keys': [
    'boundary',
    'decodeKeys',
    'deleteAfter',
    'deleteBefore',
    'deleteRange',
    'editLine',
    'insertAt',
    'isAbort',
    'isControlChar',
    'isSpaceCluster',
    'pastedBlock',
    'pastedLine',
    'snap',
    'typedText',
    'wordAfter',
    'wordBefore',
  ],
  'Matching, ranking and searching': [
    'candidateCache',
    'candidatesOf',
    'cellOrder',
    'compareCells',
    'entryCache',
    'fuzzyMatch',
    'highlightRuns',
    'pathFoldCase',
    'rankBy',
  ],
  'Syntax highlighting, for the highlight seams': [
    'CODE_LANGUAGES',
    'codeLanguage',
    'codeRun',
    'highlightCode',
  ],
  'Reading and encoding what a component draws': [
    'MASK_SLOTS',
    'addMonths',
    'applyMask',
    'calendarGrid',
    'commandCatalog',
    'dateFormat',
    'dayKey',
    'diffBlocks',
    'diffHunks',
    'diffInline',
    'diffLines',
    'diffSequence',
    'diffStops',
    'encodeQr',
    'hunkLinesPatch',
    'hunkPatch',
    'joinList',
    'markdownText',
    'outlineEntries',
    'outlineMarkers',
    'parseFlf',
    'parseMarkdown',
    'parseMnemonic',
    'parsePatch',
    'renderFiglet',
    'slotTokens',
    'splitList',
    'treeChoiceOf',
  ],
  'Measuring, pacing and formatting': [
    'borderLabel',
    'borderLabelProps',
    'borderLabelText',
    'byLine',
    'byWord',
    'clampPage',
    'clampProgress',
    'createRateEstimator',
    'createStreamWrapper',
    'decimalPlaces',
    'fitBorder',
    'formatDuration',
    'formatLine',
    'formatLogFields',
    'formatRate',
    'keyLabel',
    'labelLine',
    'listRowInset',
    'pageBounds',
    'pageCount',
    'progressPercent',
    'progressRatio',
    'progressStep',
    'progressTotal',
    'renderBar',
    'resolveBarWidth',
    'rowWindow',
    'spinnerFrames',
    'spinnerInterval',
    'tableCell',
    'tableCells',
    'tableValue',
    'tableWidths',
    'treeGlyphs',
    'unicodeSupported',
    'wheelStep',
  ],
  'Glyph sets, frame sets and limits': [
    'ARC',
    'ARROW',
    'ASCII',
    'BOUNCING_BAR',
    'CIRCLE',
    'CP437',
    'DIFF_SIDE_BY_SIDE_MIN_WIDTH',
    'DIGIT_COLUMNS',
    'DOTS',
    'GROW',
    'LINE',
    'LOG_SYMBOLS_ASCII',
    'OUTCOME_SYMBOLS',
    'TREE_FIXED',
  ],
};

/** The three ways a component page shows its example's output, in the order of its tabs. */
export const VIEW_IDS = ['rendered', 'accessible', 'narrow'] as const;

export type ViewId = (typeof VIEW_IDS)[number];

/** A family, by id. */
export function family(id: FamilyId): (typeof FAMILIES)[number] {
  return FAMILIES.find((it) => it.id === id)!;
}

/** The components of one family, in order. */
export function componentsOf(id: FamilyId): ComponentEntry[] {
  return COMPONENTS.filter((entry) => entry.family === id);
}

/** A component, by slug. */
export function componentEntry(slug: string): ComponentEntry | undefined {
  return COMPONENTS.find((entry) => entry.slug === slug);
}

/** The address of the index. */
export const COMPONENTS_HREF = '/docs/components';

/** The address of a component's page. */
export function componentHref(slug: string): string {
  return `${COMPONENTS_HREF}/${slug}`;
}

/** The address of a family's section on the index. */
export function familyHref(id: FamilyId): string {
  return `${COMPONENTS_HREF}#${id}`;
}
