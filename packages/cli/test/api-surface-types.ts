/**
 * The types a public subpath exports that nobody has decided about, for
 * `api-surface-types.test.ts`.
 *
 * It is the pending list of SIG-1231 and it follows the rules of the one for values
 * in `api-surface.test.ts` (SIG-1220): it starts as every undecided type on
 * 2026-12-16, it may only shrink, and an entry fails the moment it stops being true --
 * the name is documented for that subpath, a copied component imports it, or it is no
 * longer exported as a type. Taking a type off is the other half of the ticket that
 * documents or unexports it.
 *
 * It is a file of its own so that the tickets that shrink the value list and the ones that
 * shrink this one do not edit one array.
 *
 * Grouped by what one follow-up ticket takes on, not by owner: SIG-1237 to SIG-1240. Each
 * group is a decision for every name in it: show it as code on the page about that
 * subpath, put it on `ALLOWED_TYPES` with a reason, or stop exporting it.
 */
export interface PendingTypes {
  /** What the group is, in the words a ticket about it would use. */
  readonly group: string;
  /** Subpath to type names. */
  readonly names: Readonly<Record<string, readonly string[]>>;
  /** The ticket that settles them. */
  readonly ticket: string | undefined;
}

export const PENDING_TYPES: readonly PendingTypes[] = [
  {
    group: 'the layers under the renderer, and the JSX runtimes',
    names: {
      './canvas': [
        'Canvas',
        'CanvasOptions',
        'CanvasStats',
        'Cell',
        'Clip',
        'CursorPlacement',
        'CursorProbe',
        'DiffOptions',
        'Draw',
        'FullscreenCanvasOptions',
        'ImageRect',
        'InlineCanvasOptions',
        'IrisOptions',
        'Layer',
        'Mask',
        'PixelsBlitOptions',
        'Selectable',
        'Selection',
        'SelectionMode',
        'SelectionRun',
        'WipeDirection',
      ],
      './element': [
        'ElementType',
        'FocusChangeHandler',
        'LayoutHandler',
        'Marks',
        'Placed',
        'PropValue',
        'RawOptions',
        'RenderStringOptions',
        'ResizeHandler',
        'ScrollHandler',
        'ScrollIntoViewOptions',
        'Selectable',
        'TextRun',
        'WrappedText',
      ],
      './jsx-dev-runtime': ['Children', 'HostProps', 'JSX', 'Reactive'],
      './jsx-runtime': ['Children', 'JSX', 'JsxFactory', 'Reactive'],
      './renderer': [
        'BlockModifier',
        'Component',
        'Context',
        'EffectFactory',
        'ForProps',
        'FrameHandler',
        'LoadingProps',
        'RenderOptions',
        'SelectionHandle',
        'SelectionOptions',
        'ShowProps',
      ],
      './signals': [
        'EffectErrorHandler',
        'EffectOptions',
        'Effects',
        'Flush',
        'MakeEffect',
        'Resource',
        'ResourceOptions',
        'Scheduler',
        'SignalNamespace',
        'SignalOptions',
        'SignalSubtle',
      ],
      './style': [
        'AliasName',
        'AlignContent',
        'AlignItems',
        'AlignSelf',
        'AnimationDirection',
        'AnimationFillMode',
        'BorderStyle',
        'BoxSizing',
        'ColorScheme',
        'Combinator',
        'Compound',
        'Declarations',
        'Display',
        'Easing',
        'FlexDirection',
        'FlexWrap',
        'GradientBorder',
        'GradientBoxOptions',
        'GradientOptions',
        'GradientStop',
        'Interpolation',
        'JustifyContent',
        'Keyframe',
        'Keyframes',
        'Layer',
        'Length',
        'Matched',
        'MediaCondition',
        'MediaFeature',
        'MediaQuery',
        'MediaQueryList',
        'Origin',
        'OutputLevel',
        'Overflow',
        'Position',
        'PropValues',
        'PropertyName',
        'ReducedMotion',
        'ResolveOptions',
        'Rule',
        'RuleDeclaration',
        'Selector',
        'ShorthandName',
        'Simple',
        'Specificity',
        'Step',
        'StepPosition',
        'Style',
        'StyleState',
        'Stylesheet',
        'StylesheetOptions',
        'TextAlign',
        'TextOverflow',
        'TextTransform',
        'TransitionProperty',
        'Visibility',
        'WhiteSpace',
      ],
      './template': ['ComponentRef', 'IRElement', 'IRNode', 'IRProp', 'IRSlot', 'IRText'],
      './theme': ['ThemeOptions'],
      './vt': [
        'ChildExit',
        'CsiSequence',
        'CursorShape',
        'EmulatorChild',
        'EmulatorCursor',
        'EmulatorEvents',
        'EmulatorModes',
        'EmulatorOptions',
        'KeyModes',
        'MouseEncoding',
        'MouseReport',
        'MouseTracking',
        'Param',
        'Parser',
        'ParserHandler',
        'SpawnInEmulatorOptions',
      ],
    },
    ticket: 'SIG-1239',
  },
  {
    group: 'every other subpath',
    names: {
      './ansi': [
        'ColorSupportOptions',
        'CreateAnsiOptions',
        'StripWellFormedOptions',
        'StyleName',
        'Styler',
        'Styles',
      ],
      './app': ['AppOptions'],
      './error-handler': [
        'CLIErrorOptions',
        'ErrorHandler',
        'ErrorHandlerOptions',
        'ErrorRenderer',
        'UsageErrorCode',
      ],
      './extensions': [
        'ExtensionDeclaration',
        'ExtensionKind',
        'ExtensionProgram',
        'ExtensionSource',
        'SkippedExtension',
      ],
      './extensions/install': [
        'InstallOptions',
        'InstalledExtension',
        'Integrity',
        'IntegrityAlgorithm',
        'RedirectPolicy',
        'TimedFetchOptions',
        'UpgradeOptions',
        'UpgradedExtension',
      ],
      './form': ['AsyncCheck', 'Check', 'Field', 'Form', 'FormOptions'],
      './help': ['BuiltSection', 'Definition', 'HelpTarget', 'ListOptions'],
      './i18n': [
        'Catalog',
        'ConfirmKeys',
        'LocaleLoader',
        'Locales',
        'MountContext',
        'PluralCategory',
        'PluralForms',
      ],
      './output': ['GuardableStream', 'ProgressObserver', 'ProgressUpdate', 'WriteBytes'],
      './paths': ['InsideRules'],
      './png': ['AssertRgbaImageOptions', 'DecodePngOptions'],
      './reference': [
        'CommandInputSchema',
        'CommandSurface',
        'InputSchemaDocument',
        'InputSchemaOptions',
        'JsonSchema',
        'SurfaceArgument',
        'SurfaceCommand',
        'SurfaceExample',
        'SurfaceOption',
        'ToolAnnotations',
      ],
      './suggest': ['SuggestKey'],
      './testing': [
        'FakeableStream',
        'Framed',
        'RanCommand',
        'RanOnTerminal',
        'ScreenStream',
        'TerminalRun',
        'TerminalRunOptions',
        'TestInput',
        'TestKeyName',
        'TestTerminal',
        'TestTerminalOptions',
      ],
      './trash': ['TrashItem'],
      './updates': [
        'BakedUpdateConfig',
        'CheckOptions',
        'CustomCheckerOptions',
        'GithubCheckerOptions',
        'NpmCheckerOptions',
        'UpdateCheckOptions',
        'UpdateChecker',
      ],
      './which': ['WhichOptions'],
      './wrap': [
        'Cut',
        'SgrState',
        'TerminalWidthOptions',
        'Token',
        'TruncateOptions',
        'WrapOptions',
        'WrappedRows',
      ],
    },
    ticket: 'SIG-1240',
  },
];

/**
 * Why the types of the line-prompt engine are public. Its functions are, because the copied
 * prompts are written on them (`sigil add` copies `select()` and the rest), and an app's own
 * prompt written the same way names these types to annotate what it holds. They are read from
 * those signatures, which the copied prompts show in use, and have nothing of their own to
 * describe.
 */
const ENGINE = 'The line-prompt engine is public because the copied prompts are written on it.';

/** The same, for a function whose return type is one method or three, called by copied components. */
const RETURNED =
  "The function is public because copied components call it; the type is its return type, public so that an app's own component can name what it holds, and has nothing of its own to describe.";

/**
 * Types that are not documented and are public on purpose, each with why.
 *
 * The rule of `ALLOWED` in `api-surface.test.ts`: not a place to put a name to make the
 * test pass, and it fails when it stops being needed.
 */
export const ALLOWED_TYPES: readonly {
  readonly name: string;
  readonly reason: string;
  readonly subpath: string;
}[] = [
  {
    name: 'EntryCache',
    reason: `What \`entryCache()\` returns: \`get()\`, \`has()\` and \`load()\` over a directory read once. ${RETURNED}`,
    subpath: './components',
  },
  {
    name: 'ProgressTracker',
    reason: `What \`trackProgress()\` returns: one method, \`update()\`. ${RETURNED}`,
    subpath: './components',
  },
  {
    name: 'PromptAnswerSlot',
    reason: `What \`promptAnswerSlot()\` returns, where a prompt's answer settles. ${ENGINE}`,
    subpath: './components',
  },
  {
    name: 'PromptHandlers',
    reason: `What the callback of \`runPrompt()\` returns, a prompt's tree and its key handling. ${ENGINE}`,
    subpath: './components',
  },
  {
    name: 'PromptLineChoice',
    reason: `The second argument of \`promptLineChoice()\`, how a numbered list of choices is asked as lines. ${ENGINE}`,
    subpath: './components',
  },
  {
    name: 'PromptLineKeyAt',
    reason: `The second argument of a line form's \`key()\`, where in a reply the key arrived. ${ENGINE}`,
    subpath: './components',
  },
  {
    name: 'PromptLineKeyDone',
    reason: `What a line form's \`key()\` returns, what the engine does with the key it took. ${ENGINE}`,
    subpath: './components',
  },
  {
    name: 'PromptLineRead',
    reason: `What a line form's \`read()\` returns, the answer a reply came to. ${ENGINE}`,
    subpath: './components',
  },
  {
    name: 'EntryCache',
    reason: `What \`entryCache()\` returns: \`get()\`, \`has()\` and \`load()\` over a directory read once. ${RETURNED}`,
    subpath: './components/path',
  },
  {
    name: 'ProgressTracker',
    reason: `What \`trackProgress()\` returns: one method, \`update()\`. ${RETURNED}`,
    subpath: './components/progress',
  },
  {
    name: 'PromptAnswerSlot',
    reason: `What \`promptAnswerSlot()\` returns, where a prompt's answer settles. ${ENGINE}`,
    subpath: './components/prompt',
  },
  {
    name: 'PromptHandlers',
    reason: `What the callback of \`runPrompt()\` returns, a prompt's tree and its key handling. ${ENGINE}`,
    subpath: './components/prompt',
  },
  {
    name: 'PromptLineChoice',
    reason: `The second argument of \`promptLineChoice()\`, how a numbered list of choices is asked as lines. ${ENGINE}`,
    subpath: './components/prompt',
  },
  {
    name: 'PromptLineKeyAt',
    reason: `The second argument of a line form's \`key()\`, where in a reply the key arrived. ${ENGINE}`,
    subpath: './components/prompt',
  },
  {
    name: 'PromptLineKeyDone',
    reason: `What a line form's \`key()\` returns, what the engine does with the key it took. ${ENGINE}`,
    subpath: './components/prompt',
  },
  {
    name: 'PromptLineRead',
    reason: `What a line form's \`read()\` returns, the answer a reply came to. ${ENGINE}`,
    subpath: './components/prompt',
  },
];
