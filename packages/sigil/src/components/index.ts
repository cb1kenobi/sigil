// `@ttylabs/sigil/components`: what an app calls to use a component, and nothing else.
//
// Each component's element (`TextField`), the function an app calls to use it
// (`select()`, `createSpinner()`, `table()`), the options and props types of those, and
// the constants an app passes to them (`DOTS`, `ARC`). Not the helpers components share
// in their implementation, not `describe*()` (those are for the help and accessibility
// layers), not a `*View()` builder, not a guard on plumbing. Every name left off is still
// public: it is on the subpath of the module that owns it, `@ttylabs/sigil/components/<name>`,
// and a component `sigil add` copies imports from there and never from this file.
//
// An explicit list rather than `export *`, so a name joins the barrel when somebody
// writes it here and not when a module grows an export. `test/component-subpaths.test.ts`
// holds each name to a subpath that exports the same binding, and `api-surface.test.ts`
// holds each to the README's `./components` section. See "The barrel is what an app uses"
// in AGENTS.md.
//
// `isAbort` is on `./components/keys` because copied menus and modals import it from there,
// and is `./input`'s; the barrel is not a third place for it (SIG-1226).
export { type CatalogTarget, type PaletteEntry } from './subpaths/catalog.js';
export {
  type FuzzyMatch,
  fuzzyMatch,
  type HighlightRun,
  highlightRuns,
  rankBy,
  type Ranked,
} from './subpaths/fuzzy.js';
export {
  autocomplete,
  autocompleteMultiselect,
  type AutocompleteMultiselectOptions,
  type AutocompleteOptions,
  type AutocompleteRange,
  type AutocompleteRangeSource,
  type AutocompleteSource,
} from './subpaths/autocomplete.js';
export { commandPalette, type PaletteOptions, type PaletteResult } from './subpaths/palette.js';
export {
  calendar,
  type CalendarGridOptions,
  type CalendarOptions,
  type DateCheck,
  type DateField,
  type DateFormat,
  type DateParts,
  type Day,
  pickDate,
  type PickDateOptions,
} from './subpaths/calendar.js';
export { date, type DateOptions } from './subpaths/date.js';
export { editor, type EditorOptions } from './subpaths/editor.js';
export {
  cancel,
  type FrameOptions,
  group,
  type GroupOptions,
  type GroupStep,
  type GroupSteps,
  intro,
  isBack,
  isCancel,
  outro,
} from './subpaths/group.js';
export {
  type GridCell,
  gridMultiselect,
  type GridMultiselectOptions,
} from './subpaths/grid-multiselect.js';
export { groupMultiselect, type GroupMultiselectOptions } from './subpaths/group-multiselect.js';
export { joinList, list, type ListOptions, splitList } from './subpaths/list.js';
export {
  type Applied,
  applyMask,
  MASK_SLOTS,
  maskedText,
  type MaskedTextOptions,
  type MaskSlot,
} from './subpaths/masked-text.js';
export { number, type NumberOptions } from './subpaths/number.js';
export {
  createOutline,
  outline,
  type Outline,
  type OutlineEntry,
  type OutlineEnumerator,
  type OutlineItem,
  type OutlineMarkerInfo,
  type OutlineOptions,
  type OutlineStyle,
} from './subpaths/outline.js';
export {
  createPaginator,
  pageCount,
  pageIndicator,
  type PageIndicatorOptions,
  type PageIndicatorStyle,
  type Paginator,
  type PaginatorOptions,
} from './subpaths/paginator.js';
export { sort, type SortOptions } from './subpaths/sort.js';
export { toggle, type ToggleOptions } from './subpaths/toggle.js';
export {
  directoryRoot,
  type DirectoryRootOptions,
  directoryTree,
  type DirectoryTreeOptions,
  selectTree,
  type SelectTreeOptions,
  tree,
  type TreeChildren,
  type TreeChoice,
  type TreeChoiceItem,
  type TreeGuide,
  type TreeOptions,
  type TreeRoot,
} from './subpaths/tree.js';
export {
  type KeyChoice,
  type KeyChoiceEntry,
  selectKey,
  type SelectKeyOptions,
} from './subpaths/select-key.js';
export {
  path,
  type PathEntry,
  type PathFilter,
  type PathFlavour,
  type PathOptions,
} from './subpaths/path.js';
export { filePicker, type FilePickerOptions } from './subpaths/file-picker.js';
export {
  type AccessibleOptions,
  askRemotely,
  type Choice,
  type ChoiceEntry,
  confirm,
  type ConfirmOptions,
  forcedAccessible,
  type Highlighter,
  type HighlightSpan,
  multiline,
  type MultilineOptions,
  multiselect,
  type MultiselectOptions,
  password,
  PromptBack,
  PromptError,
  type PromptOptions,
  type RemoteAnswer,
  type RemoteAsker,
  type RemoteQuestion,
  select,
  type SelectOptions,
  separator,
  type Separator,
  type SubmitKey,
  textPrompt,
  type TextOptions,
} from './subpaths/prompt.js';
export { type LineLexer } from './subpaths/token.js';
export { keyHelp, type KeyHelpOptions, type KeyHelpSource } from './subpaths/key-help.js';
export { type Mounted, type MountOptions } from './subpaths/mount.js';
export {
  createProgress,
  createRateEstimator,
  formatDuration,
  formatRate,
  type Progress,
  type ProgressOptions,
  type ProgressStatsOptions,
  type RateEstimator,
  type RateEstimatorOptions,
} from './subpaths/progress.js';
export { createStreamWrapper, type StreamWrapper } from './subpaths/log-stream.js';
export {
  BarChart,
  barChart,
  type BarChartOptions,
  type BarChartProps,
  type BarData,
  type BarDatum,
  type BarKeep,
  type ChartElementProps,
  type ChartOptions,
  type ChartRole,
  type ChartSource,
  type CrosshairLineChartProps,
  Gauge,
  gauge,
  type GaugeOptions,
  type GaugeProps,
  LineChart,
  lineChart,
  type LineChartCrosshair,
  type LineChartOptions,
  type LineChartProps,
  type LineChartSeries,
  type PlainLineChartProps,
  type ScaleOptions,
  Series,
  Sparkline,
  sparkline,
  type SparklineOptions,
  type SparklineProps,
} from './subpaths/chart.js';
export {
  type Clock,
  type ClockFormat,
  type ClockOptions,
  stopwatch,
  type Stopwatch,
  timer,
  type Timer,
} from './subpaths/clock.js';
export {
  createMultiProgress,
  type MultiProgress,
  type MultiProgressBar,
  type MultiProgressBarOptions,
  type MultiProgressOptions,
} from './subpaths/multi-progress.js';
export {
  createLog,
  type Log,
  log,
  LOG_SYMBOLS_ASCII,
  type LogExtras,
  type LogFields,
  type LogMessageOptions,
  type LogOptions,
  type LogSource,
  type LogStream,
  type LogSymbols,
  type LogTimestamp,
} from './subpaths/log.js';
export {
  ARC,
  ARROW,
  BOUNCING_BAR,
  CIRCLE,
  createSpinner,
  DOTS,
  GROW,
  LINE,
  type Spinner,
  type SpinnerFrames,
  type SpinnerOptions,
  type SpinnerOutcome,
} from './subpaths/spinner.js';
export {
  skip,
  type Skip,
  type Task,
  type TaskContext,
  type TaskListOptions,
  type TaskLog,
  taskLog,
  type TaskLogOptions,
  type TaskOutcome,
  type TaskResultValue,
  type TaskRetry,
  tasks,
  type TasksOptions,
} from './subpaths/tasks.js';
export {
  encodeQr,
  type QrCode,
  qrcode,
  type QrcodeOptions,
  type QrEcc,
  type QrEncodeOptions,
  type QrForm,
  type QrLinesOptions,
  type QrMode,
} from './subpaths/qrcode.js';
export { image, type ImageFit, type ImageOptions, type ImageSource } from './subpaths/image.js';
export { Treemap, type TreemapProps } from './subpaths/treemap.js';
export { type LogRing } from './subpaths/console-capture.js';
export {
  type DebugOverlayHandle,
  type DebugOverlayOptions,
  enableDebugOverlay,
} from './subpaths/debug-overlay.js';
export { type Edit, editLine, type EditLineOptions } from './subpaths/editing.js';
export {
  ASCII,
  CP437,
  createDecrypt,
  type Decrypt,
  decrypt,
  type DecryptOptions,
  type MaskAlphabet,
  type Random,
} from './subpaths/decrypt.js';
export {
  Collapsible,
  type CollapsibleGroup,
  collapsibleGroup,
  type CollapsibleProps,
} from './subpaths/collapsible.js';
export { type Tab, type TabLabels, Tabs, type TabsLive, type TabsProps } from './subpaths/tabs.js';
export {
  confirmModal,
  type ConfirmModalOptions,
  type ModalAction,
  type ModalHandle,
  type ModalHost,
  type ModalOptions,
  type ModalSize,
  openModal,
} from './subpaths/modal.js';
export { TextField, type TextFieldProps } from './subpaths/text-field.js';
export {
  createRepl,
  Repl,
  repl,
  type ReplContext,
  type ReplController,
  type ReplExit,
  type ReplFooter,
  type ReplOptions,
  type ReplProps,
  wordCompleter,
} from './subpaths/repl.js';
export {
  createHistory,
  type History,
  type HistoryOptions,
  replHistoryEnv,
  replHistoryFile,
  type ReplHistoryFileOptions,
} from './subpaths/repl-history.js';
export {
  commandLine,
  type CommandLine,
  type CommandLineOptions,
  type CommandLineOutput,
  type CommandLinePlace,
  type CommandLineResult,
  type CommandLineSession,
  commandRepl,
  type CommandReplOptions,
  type CommandReplResult,
  type Usage,
  type UsagePart,
} from './subpaths/command-repl.js';
export {
  TextArea,
  type TextAreaCaret,
  type TextAreaProps,
  type TextAreaSelection,
} from './subpaths/text-area.js';
export {
  showToast,
  type ToastCloseReason,
  type ToastHandle,
  type ToastHost,
  type ToastOptions,
  type ToastPosition,
} from './subpaths/toast.js';
export {
  attachTooltip,
  type TooltipHandle,
  type TooltipOptions,
  type TooltipPlacement,
  type TooltipSide,
} from './subpaths/tooltip.js';
export {
  attachContextMenu,
  type ContextMenuHandle,
  type ContextMenuOptions,
  type MenuAnchor,
  type MenuBar,
  type MenuEntry,
  type MenuHandle,
  type MenuHost,
  type MenuInitial,
  type MenuItem,
  type MenuMark,
  type MenuOptions,
  openMenu,
} from './subpaths/menu.js';
export {
  Menubar,
  menubarControl,
  type MenubarControl,
  type MenubarMenu,
  type MenubarProps,
} from './subpaths/menubar.js';
export { Dropdown, type DropdownProps } from './subpaths/dropdown.js';
export {
  type ScrollAxis,
  ScrollBox,
  type ScrollBoxProps,
  scrollControl,
  type ScrollControl,
  type ScrollRows,
} from './subpaths/scroll-box.js';
export {
  createListSelection,
  type ListControl,
  listControl,
  type ListItems,
  type ListSelection,
  type ListSelectionOptions,
  ListView,
  type ListViewProps,
} from './subpaths/list-view.js';
export {
  type TreeListControl,
  treeListControl,
  type TreeListItems,
  TreeListView,
  type TreeListViewProps,
  type TreeLoadStatus,
  type TreeRowInfo,
} from './subpaths/tree-list-view.js';
export {
  DataTable,
  type DataTableColumn,
  type DataTableColumns,
  type DataTableControl,
  dataTableControl,
  type DataTableProps,
  type DataTableSort,
} from './subpaths/data-table.js';
export {
  createPager,
  page,
  type PageOptions,
  type Pager,
  type PagerMatch,
  type PagerOptions,
  type PagerSearchMode,
  type PagerSearchResult,
} from './subpaths/pager.js';
export {
  byLine,
  byWord,
  type Chunker,
  createTypewriter,
  type Pace,
  type Typewriter,
  type TypewriterOptions,
} from './subpaths/typewriter.js';
export {
  type FigDirection,
  type FigFont,
  type FigLayout,
  type FigLayoutMode,
  type FigletOptions,
  type FigSmushRules,
  largeText,
  type LargeTextOptions,
  parseFlf,
  renderFiglet,
} from './subpaths/large-text.js';
export {
  badge,
  Badge,
  type BadgeOptions,
  type BadgeProps,
  type BadgeSource,
  type BadgeVariant,
} from './subpaths/badge.js';
export {
  type Align,
  type Column,
  table,
  type TableCell,
  type TableCellView,
  type TableOptions,
  type TableRow,
} from './subpaths/table.js';
export { selectRow, type SelectRowColumn, type SelectRowOptions } from './subpaths/select-row.js';
export {
  Pane,
  type PaneControl,
  paneControl,
  type PaneEdge,
  type PaneProps,
} from './subpaths/pane.js';
export { Panel, type PanelLabel, type PanelProps } from './subpaths/panel.js';
export {
  note,
  type NoteBorder,
  type NoteOptions,
  type NoteTitleAlign,
  type NoteVariant,
  unicodeSupported,
} from './subpaths/note.js';
export {
  diff,
  DIFF_SIDE_BY_SIDE_MIN_WIDTH,
  type DiffChange,
  type DiffFile,
  type DiffHunk,
  diffHunks,
  diffInline,
  type DiffInput,
  type DiffLayout,
  type DiffLine,
  type DiffLineKind,
  diffLines,
  type DiffOp,
  type DiffOptions,
  diffSequence,
  type DiffStop,
  diffStops,
  type DiffTree,
  type DiffTreeHunk,
  type DiffViewContent,
  type HunkLinesOptions,
  hunkLinesPatch,
  hunkPatch,
  parsePatch,
} from './subpaths/diff.js';
export {
  DiffView,
  type DiffViewLines,
  type DiffViewPosition,
  type DiffViewProps,
} from './subpaths/diff-view.js';
export {
  CODE_LANGUAGES,
  type CodeHighlighter,
  type CodeLanguage,
  codeLanguage,
  highlightCode,
} from './subpaths/highlight.js';
export {
  rule,
  type RuleAlign,
  type RuleLine,
  type RuleOptions,
  type RuleRole,
} from './subpaths/rule.js';
export {
  type MarkdownAlign,
  type MarkdownBlock,
  type MarkdownFootnote,
  type MarkdownInline,
  markdownText,
  parseMarkdown,
} from './subpaths/markdown-parse.js';
export { MarkdownViewer, type MarkdownViewerProps } from './subpaths/markdown-viewer.js';
export { markdown, type MarkdownOptions } from './subpaths/markdown.js';
export { type ControlCondition, type Written } from './subpaths/control.js';
export { Button, type ButtonProps } from './subpaths/button.js';
export { Checkbox, type CheckboxProps } from './subpaths/checkbox.js';
export { type RadioOption, RadioSet, type RadioSetProps } from './subpaths/radio-set.js';
export { Slider, type SliderProps } from './subpaths/slider.js';
export { Switch, type SwitchProps } from './subpaths/switch.js';
export {
  type TerminalSize,
  TerminalView,
  type TerminalViewProps,
} from './subpaths/terminal-view.js';
export { decodeKeys, type Key } from './subpaths/keys.js';
