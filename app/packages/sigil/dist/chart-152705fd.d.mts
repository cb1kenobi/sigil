import { q as DescribeOptions, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
import { n as TooltipOptions } from "./tooltip-771955fb.mjs";
/** Which role a chart takes its colour from. `none` is the terminal's own foreground. */
type ChartRole = "accent" | "error" | "info" | "none" | "success" | "warn";
interface ChartOptions extends StyledOptions {
  /**
   * Draw with ASCII only. Defaults to what `unicodeSupported()` says of `env` and
   * `platform`, since block elements and braille are not safe where box drawing is
   * not. A label cut short then ends in `...` rather than `…`.
   */
  ascii?: boolean;
  /** The environment to read the terminal from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** The platform to detect for. Defaults to `process.platform`. */
  platform?: string;
  /** Which role colours the data. Defaults to `accent`. */
  role?: ChartRole;
}
interface ScaleOptions {
  /** The value drawn as the top. Defaults to the largest value. */
  max?: number;
  /** The value drawn as the bottom. Defaults to the smallest value. */
  min?: number;
}
interface SparklineOptions extends ChartOptions, ScaleOptions {
  /**
   * The most columns to draw. A longer series is cut to its **latest** values,
   * since a sparkline is a trend and the end of it is the part that is news.
   */
  width?: number;
}
interface BarDatum {
  /** What the bar is. */
  label: string;
  /** The role this one bar is drawn in, over the chart's own. */
  role?: ChartRole;
  /** How long the bar is. */
  value: number;
}
/** Which end of a list of bars a chart keeps when it cannot show them all. */
type BarKeep = "first" | "last";
/**
 * Bars, as a list, as a `Map` of numbers keyed by label, or as an object whose keys
 * are the labels.
 *
 * The list and the `Map` are in the order the caller wrote them. An object is in
 * `Object.keys()` order, which is JavaScript's rather than the caller's: a key that
 * reads as an integer comes first, ascending, whatever order it was written in, so
 * `{ 500: 900, 404: 300, 200: 50 }` is 200, 404, 500. A list sorted largest first
 * -- and a chart given `keep: 'first'` -- is a list or a `Map`.
 */
type BarData = readonly BarDatum[] | ReadonlyMap<string, number> | Readonly<Record<string, number>>;
interface BarChartOptions extends ChartOptions, ScaleOptions {
  /**
   * The width of a vertical bar, and so of its column. Defaults to the widest
   * label or value, so that neither is cut -- unless the bars would then be wider
   * than `width`, when it is narrowed until they are not.
   */
  barWidth?: number;
  /**
   * How a number is written. Defaults to at most two decimals. A style in what it
   * returns is dropped, and the value is drawn as plain text: a chart is coloured
   * by its role, not by a string.
   */
  format?: (value: number) => string;
  /** The columns between one vertical bar and the next. Defaults to 1. */
  gap?: number;
  /**
   * How tall a vertical chart is, in rows, which defaults to 8; and the most rows a
   * horizontal chart is drawn in, which defaults to 1,000. A horizontal chart that
   * has more bars than this shows some of them, as a vertical one does when it has
   * more bars than columns -- the latest, unless `keep` says the first -- and the
   * scale is over the bars shown.
   */
  height?: number;
  /**
   * Which end of the list is shown when the chart has more bars than it has room
   * for: `last` keeps the latest bars and drops the first, as a sparkline keeps its
   * latest samples; `first` keeps the first bars and drops the rest, which is what
   * a list sorted largest first wants. The scale is over the bars shown either way.
   * Defaults to `last`. The first of an object is the first of its keys, which
   * JavaScript lists integer-like keys ascending before any others: a ranked list
   * is an array of `{ label, value }` or a `Map`, which keep the order they were
   * written in.
   */
  keep?: BarKeep;
  /** The widest a label may be before it is cut. Defaults to its own width. */
  labelWidth?: number;
  /** Whether to write each value. Defaults to true. */
  showValues?: boolean;
  /** `horizontal` bars grow rightwards, `vertical` upwards. Defaults to `horizontal`. */
  direction?: "horizontal" | "vertical";
  /**
   * The widest the chart may be. Defaults to `terminalWidth()` for a horizontal
   * chart, and to the terminal's own width for a vertical one. A vertical chart
   * that has more bars than this has columns for shows the latest of them, as a
   * sparkline shows its latest samples -- or the first, with `keep: 'first'`: bars
   * are narrowed to fit first, down to a column each, and only then dropped from
   * the left, or from the right.
   */
  width?: number;
}
/**
 * Where a live chart's data comes from.
 *
 * The values themselves, anything with a `get()` -- a `State`, a `Computed`, a
 * `Series` -- or a function. A signal or a function is read inside an effect, so
 * the chart redraws when what it read changes.
 */
type ChartSource<T> = T | {
  get(): T;
} | (() => T);
/** One line on a line chart. */
interface LineChartSeries {
  /** The values. A value that is not a finite number breaks the line. */
  data: ChartSource<readonly number[]>;
  /**
   * Whether to shade the plot under the line, down to the bottom of the scale, in
   * the line's role. Defaults to the chart's `fill`.
   */
  fill?: boolean;
  /** What the series is, written in the legend. */
  label?: string;
  /**
   * Which role the line is drawn in. Defaults to the chart's `role` for the
   * first series and to `warn`, `success`, `info` and `error` for the ones after
   * it, in that order -- a series whose colour means something should say so.
   */
  role?: ChartRole;
}
interface LineChartOptions extends ChartOptions, ScaleOptions {
  /** Whether to draw the value labels and the axes. Defaults to true. */
  axis?: boolean;
  /**
   * Whether to shade the plot under each line, down to the bottom of the scale, in
   * the line's role -- an area chart. A series' own `fill` overrides it. Defaults
   * to false.
   */
  fill?: boolean;
  /**
   * How a number is written. Defaults to at most two decimals. A style in what it
   * returns is dropped, and the value is drawn as plain text: a chart is coloured
   * by its role, not by a string.
   */
  format?: (value: number) => string;
  /** How tall the plot is, in rows. Defaults to 8. */
  height?: number;
  /** Whether to write each labelled series under the chart. Defaults to whether any has a label. */
  legend?: boolean;
  /**
   * How far apart two samples are, in braille dot columns -- two to a cell -- with
   * the latest at the right edge and what does not fit cut from the left; or
   * `fit`, which spreads every sample across the width. `LineChart`'s is `1`,
   * since a printed chart is a whole series and a live one is a window onto one.
   * Defaults to `fit`.
   */
  step?: number | "fit";
  /** The widest the whole chart may be. Defaults to `terminalWidth()`. */
  width?: number;
  /** What the first and last points are, set under the axis. */
  xLabels?: readonly [string, string];
}
interface GaugeOptions extends ChartOptions, ScaleOptions {
  /** A figure to write in place of the percentage, such as `512 MiB / 1 GiB`. */
  detail?: string;
  /** A label before the bar. */
  label?: string;
  /** `block` is a bar like `progress()`'s; `line` is a thin one. Defaults to `block`. */
  style?: "block" | "line";
  /**
   * The ratios at which the bar changes role. A ratio at or over `warn` is drawn
   * in `warn` and at or over `error` in `error`; neither is set by default.
   */
  thresholds?: {
    error?: number;
    warn?: number;
  };
  /** How wide the bar itself is. Defaults to 20. */
  width?: number;
}
/** The element tree for a chart, and the room it was drawn for. */
interface ChartView {
  readonly element: Element;
  readonly width: number;
}
/**
 * Builds the element tree for a sparkline.
 *
 * @param values - The series. A value that is not a finite number is a gap.
 * @param opts - The width, the scale and the role.
 * @returns The tree, and the room it takes.
 */
declare function sparklineView(values: readonly number[], opts?: SparklineOptions): ChartView;
/**
 * A series as a row of block characters, each as tall as its value.
 *
 * Eight heights, so it is a trend and not a measurement: reading a number off a
 * sparkline is what `barChart()` is for. It is one line, which is the point -- a
 * latency trend beside a command's name in a status line.
 *
 * A `NaN` or a missing sample is a space. The scale is the shown values' own
 * unless `min` and `max` are given, and an app that draws several wants them
 * given so that two charts mean the same height.
 *
 * @param values - The series.
 * @param opts - The width, the scale and the role.
 * @returns The line, with no trailing newline.
 */
declare function sparkline(values: readonly number[], opts?: SparklineOptions): string;
/**
 * Builds the element tree for a bar chart.
 *
 * @param data - The bars: `{ label, value }` in a list, or an object of numbers.
 * @param opts - The direction, the room and the scale.
 * @returns The tree, and the room it takes.
 */
declare function barChartView(data: BarData, opts?: BarChartOptions): ChartView;
/**
 * Bars with labels, to compare a handful of numbers.
 *
 * Horizontal by default, which is the form that holds long labels and reads in a
 * terminal's own direction. Bars grow from zero, or from the lowest value where
 * some are negative -- the least bar is then empty, which is a rule about a bar
 * having a length rather than a sign. Pass `min` to start elsewhere. A value above
 * the bottom of the scale is always at least an eighth of a cell, so a small
 * number is not drawn as none.
 *
 * @param data - The bars: `{ label, value }` in a list, or an object of numbers.
 * @param opts - The direction, the room and the scale.
 * @returns The chart, with no trailing newline. Nothing, for no data.
 */
declare function barChart(data: BarData, opts?: BarChartOptions): string;
/**
 * Builds the element tree for a line chart.
 *
 * @param values - The series: a list of numbers, or several `{ data, label, role }`.
 * @param opts - The room, the scale and the axes.
 * @returns The tree, and the room it takes.
 */
declare function lineChartView(values: readonly number[] | readonly LineChartSeries[], opts?: LineChartOptions): ChartView;
/**
 * Series as lines, drawn in braille.
 *
 * Eight dots to a cell -- two across and four down -- so a plot eighty columns wide
 * is a hundred and sixty samples across, which is the whole reason to draw one
 * rather than a staircase of block characters. Several series share the plot, each
 * in its own role, and where two cross one cell the later one is on top. The axis
 * names the top and the bottom of the scale, and a value every four rows or so
 * between them on a plot tall enough to have room.
 *
 * Where the terminal cannot be trusted with braille the line is drawn with `*` at
 * the same resolution reduced to a cell.
 *
 * @param values - The series: a list of numbers, or several `{ data, label, role }`.
 *   A value that is not a finite number breaks the line.
 * @param opts - The room, the scale and the axes.
 * @returns The chart, with no trailing newline.
 */
declare function lineChart(values: readonly number[] | readonly LineChartSeries[], opts?: LineChartOptions): string;
/**
 * Builds the element tree for a gauge.
 *
 * @param value - How full.
 * @param opts - The label, the width and the thresholds.
 * @returns The tree, and the room it takes.
 */
declare function gaugeView(value: number, opts?: GaugeOptions): ChartView;
/**
 * A value against its range, on one line.
 *
 * `progress()` is for work in flight: it is live, it moves, and it falls back to
 * a percentage where there is no terminal. A gauge is a **reading** -- memory in
 * use, a disk's fill, a quota -- printed once, and it can be coloured by how bad
 * the reading is. They share the bar arithmetic because that is what a bar is, and
 * nothing else.
 *
 * `value` is a ratio unless `max` says otherwise, so `gauge(0.63)` and
 * `gauge(63, { max: 100 })` print the same line.
 *
 * @param value - How full, between `min` and `max`.
 * @param opts - The label, the width and the thresholds.
 * @returns The line, with no trailing newline.
 */
declare function gauge(value: number, opts?: GaugeOptions): string;
/**
 * A fixed number of the latest samples, oldest first: a ring buffer that is also a
 * signal.
 *
 * `push()` writes into the ring and moves its start, so a sample costs no
 * allocation and the oldest falls off once it is full -- where a `State` holding
 * an array needs a new array every tick to say it changed. Reading it subscribes
 * the way reading a `State` does, so a chart handed one redraws when it is pushed
 * to. `get()` is the samples as an array, built once per change however many
 * charts read it, and frozen, because it is shared.
 *
 * The capacity is the history worth keeping rather than the width it is drawn at:
 * the layout decides that, and a chart narrower than the history shows its latest
 * end. A `Sparkline` handed one asks for a column a sample, where the layout
 * leaves the choice to it.
 *
 * ```js
 * const rx = new Series(120);
 * setInterval(() => rx.push(bytesPerSecond()), 1000);
 * Sparkline({ data: rx, min: 0 });
 * ```
 */
declare class Series {
  #private;
  /** How many samples it keeps. */
  readonly capacity: number;
  /**
   * @param capacity - How many samples to keep, at least one.
   * @param values - Samples to start with, oldest first.
   * @throws {RangeError} For a capacity that is not a whole number of samples.
   */
  constructor(capacity: number, values?: Iterable<number>);
  /** How many samples it holds, which is never more than `capacity`. */
  get length(): number;
  /**
   * Adds samples at the latest end, dropping the oldest past `capacity`.
   *
   * @param values - The samples, oldest first. A value that is not a finite
   *   number is kept, and a chart draws it as a gap.
   */
  push(...values: number[]): void;
  /** Drops every sample. */
  clear(): void;
  /**
   * The samples, oldest first.
   *
   * @returns A frozen array, the same one until the next change.
   */
  get(): readonly number[];
  /**
   * One sample, as `Array.prototype.at()` reads one: `at(-1)` is the latest.
   *
   * @param index - From the oldest, or from the latest where negative.
   * @returns The sample, or `undefined` past either end.
   */
  at(index: number): number | undefined;
}
/** What every live chart takes. */
interface ChartElementProps {
  /**
   * Draw with ASCII only. Defaults to what `unicodeSupported()` says. A label cut
   * short then ends in `...` rather than `…`; a line chart's readout is cut as its
   * bubble is drawn, by the crosshair's own `ascii` where it has one.
   */
  ascii?: boolean;
  /** Extra classes for the chart, beside `sigil-chart` and its kind's. */
  class?: string;
  /**
   * The chart's own props: a size, a flex factor, a margin. A chart is the size
   * the layout gives it, so this is where `'flex-grow': 1` goes to make it fill
   * the space around it. `onResize` is the chart's.
   */
  props?: ElementPropsWithout<"onResize">;
}
interface SparklineProps extends ChartElementProps, ScaleOptions {
  /** The samples. A value that is not a finite number is a gap. */
  data: ChartSource<readonly number[]>;
  /** The rows asked for where the layout does not decide. Defaults to 1. */
  height?: number;
  /** Which role colours the data. Defaults to `accent`. */
  role?: ChartRole;
  /**
   * The columns asked for where the layout does not decide. Defaults to the
   * series' `capacity`, or to as many samples as there are.
   */
  width?: number;
}
/**
 * A line chart's crosshair: `attachTooltip()`'s options, with the words worked out
 * per sample.
 */
interface LineChartCrosshair extends Omit<TooltipOptions, "area" | "hold" | "text"> {
  /**
   * What the readout says at a sample: its index, counted along the longest
   * series, and each series' value there in the order they were given, or
   * `undefined` where one has none. An empty string shows the rule with no
   * readout. Defaults to a line per series with a value, its label and the value
   * written by `format`.
   */
  text?: (index: number, values: readonly (number | undefined)[]) => string;
}
/** What a line chart takes whether or not it has a crosshair. */
interface LineChartBase extends ChartElementProps, ScaleOptions {
  /** Whether to draw the value labels and the axes. Defaults to true. */
  axis?: boolean;
  /** One series' samples, where there is one. `series` is the way to give several. */
  data?: ChartSource<readonly number[]>;
  /**
   * Whether to shade the plot under each line, as `lineChart()`'s `fill`. A
   * series' own `fill` overrides it. Defaults to false.
   */
  fill?: boolean;
  /**
   * How a number is written. Defaults to at most two decimals. A style in what it
   * returns is dropped, and the value is drawn as plain text: a chart is coloured
   * by its role, not by a string.
   */
  format?: (value: number) => string;
  /** The plot rows asked for where the layout does not decide. Defaults to 8. */
  height?: number;
  /** Whether to write each labelled series under the chart. Defaults to whether any has a label. */
  legend?: boolean;
  /** Which role the first series takes when it names none. Defaults to `accent`. */
  role?: ChartRole;
  /** Several series, each `{ data, label, role }`. */
  series?: readonly LineChartSeries[];
  /**
   * Dot columns between two samples, two to a cell, with the latest at the right
   * edge; or `fit` to spread every sample across the width. Defaults to `1`.
   */
  step?: number | "fit";
  /** The columns asked for where the layout does not decide. Defaults to 40. */
  width?: number;
  /** What the first and last points are, set under the axis. */
  xLabels?: ChartSource<readonly [string, string] | undefined>;
}
/** A line chart with no crosshair, which owns no key, so `props` may carry an `onKey`. */
interface PlainLineChartProps extends LineChartBase {
  crosshair?: undefined;
  /** Letters belong to the crosshair, so a chart with none takes none. */
  vim?: false;
}
/**
 * A line chart with a crosshair, which owns `onKey`: the type leaves it out of
 * `props`, as every component that owns a hook does, and `LineChart()` refuses one
 * where it is built for a caller the type does not reach.
 */
interface CrosshairLineChartProps extends LineChartBase {
  /**
   * A rule down the plot at the sample under the pointer, and a tooltip beside it
   * saying each series' value there. It needs the router's `mouse.motion`, since
   * without it nothing knows where the pointer is; the readout is `attachTooltip()`
   * pointed at the rule, so it shows at once unless `delay` says otherwise, flips
   * where there is no room, and goes with the component. Defaults to none.
   *
   * A chart with one takes the focus, so it is not left to a pointer: while it
   * has the focus the rule stands at the newest sample, Left and Right step it to
   * the sample before and after, and the readout says what it says for the
   * pointer. It owns `onKey`, so `props` may not carry one, and
   * `describeLineChart()` lists the keys for a footer.
   *
   * Home and End jump to the oldest and newest sample drawn, and Enter pins the
   * sample the rule is on, so that it stands there, with its readout, while the
   * chart has not the focus and the pointer is not over it; Enter again unpins
   * it. A refocus starts at the pinned sample, and while the rule is on another
   * the pin is marked on the plot and the axis (`.sigil-chart-pin`).
   */
  crosshair: LineChartCrosshair;
  /** The chart's own props, without the three hooks it owns. */
  props?: ElementPropsWithout<"onKey" | "onLayout" | "onResize">;
  /**
   * `h` and `l` to step the rule as Left and Right do, which is vim's spelling and
   * the treemap's `vim` less its `j` and `k`: a chart has no up and down. Off by
   * default, as the treemap's is: a letter the chart takes is one the app cannot
   * bind while the chart has the focus.
   */
  vim?: boolean;
}
/**
 * What `LineChart()` takes. A chart with a `crosshair` is a different type from
 * one without, because it owns a key and the other does not.
 */
type LineChartProps = CrosshairLineChartProps | PlainLineChartProps;
interface BarChartProps extends ChartElementProps, ScaleOptions {
  /** The width of a vertical bar. Defaults to sharing the width out between the bars. */
  barWidth?: number;
  /** The bars: `{ label, value }` in a list, or numbers in a `Map` or an object. */
  data: ChartSource<BarData>;
  /** `horizontal` bars grow rightwards, `vertical` upwards. Defaults to `horizontal`. */
  direction?: "horizontal" | "vertical";
  /**
   * How a number is written. Defaults to at most two decimals. A style in what it
   * returns is dropped, and the value is drawn as plain text: a chart is coloured
   * by its role, not by a string.
   */
  format?: (value: number) => string;
  /** The columns between one vertical bar and the next. Defaults to 1. */
  gap?: number;
  /**
   * The rows asked for where the layout does not decide: the bars' own for a
   * vertical chart, which defaults to 8, and a row a bar for a horizontal one, up
   * to 1,000 when this is not given. Bars that do not fit the rows the layout gave
   * are dropped, from the top or from the bottom as `keep` says. A chart in a scroll
   * box that must show every bar of more than 1,000 needs a `height`, which is
   * a number and does not follow live data.
   */
  height?: number;
  /**
   * Which end of the list is shown when the bars do not fit: `last` keeps the
   * latest and drops the first, `first` keeps the first and drops the rest, which
   * is what a list sorted largest first wants. Defaults to `last`. As for
   * `barChart()`, a ranked list is an array or a `Map` rather than an object.
   */
  keep?: BarKeep;
  /** The widest a label may be before it is cut. Defaults to its own width. */
  labelWidth?: number;
  /** Which role colours the bars. Defaults to `accent`. */
  role?: ChartRole;
  /** Whether to write each value. Defaults to true. */
  showValues?: boolean;
  /**
   * The columns asked for where the layout does not decide. Defaults to 40
   * across, and to the bars' own width upwards, which is never more than
   * 1,000. Bars that do not fit what the layout gave are narrowed to a
   * column each and then dropped, from the left unless `keep` is `first`, so a
   * chart shows its latest bars by default.
   */
  width?: number;
}
interface GaugeProps extends ChartElementProps, ScaleOptions {
  /** A figure to write in place of the percentage, such as `512 MiB / 1 GiB`. */
  detail?: ChartSource<string | undefined>;
  /** A label before the bar. */
  label?: ChartSource<string | undefined>;
  /** Which role colours the bar below the thresholds. Defaults to `accent`. */
  role?: ChartRole;
  /** `block` is a bar like `progress()`'s; `line` is a thin one. Defaults to `block`. */
  style?: "block" | "line";
  /** The ratios at which the bar changes role, as `gauge()` takes them. */
  thresholds?: {
    error?: number;
    warn?: number;
  };
  /** How full, between `min` and `max`. */
  value: ChartSource<number>;
  /**
   * The columns asked for where the layout does not decide. Defaults to a bar of
   * 20 with its label and its figure.
   */
  width?: number;
}
/**
 * A sparkline as a live element: one column per sample, the latest at the right,
 * as wide and as tall as the layout made it.
 *
 * One row is the eight block heights `sparkline()` prints. Taller, each column is
 * the same eighths stacked, so a sparkline three rows tall has twenty-four heights
 * -- the block graph btop draws. A series shorter than the width leaves the left
 * blank rather than stretching, so the history fills in from the right as it
 * arrives; a longer one shows its latest end, and the scale is what is shown
 * unless `min` and `max` are given.
 *
 * @param props - The data, the scale, the role and the size asked for.
 * @returns The chart's host.
 */
declare function Sparkline(props: SparklineProps): Element;
/**
 * A line chart as a live element: braille, two samples to a cell, at the size the
 * layout gave it.
 *
 * The latest sample is at the right edge and each one before it a dot column
 * further left, so the line scrolls as it is pushed to and the history that does
 * not fit is cut from the left; `step` spaces them further apart, and
 * `step: 'fit'` spreads a whole series across the width the way `lineChart()`
 * does. Several series share the plot, each in its own role, with a legend under
 * the axis when any has a label. The rows the axis and the legend do not take are
 * the plot's. `fill` shades under the lines, and `crosshair` follows the pointer
 * with a rule down the plot and a tooltip saying the values under it.
 *
 * @param props - The series, the scale, the axes and the size asked for.
 * @returns The chart's host.
 */
declare function LineChart(props: LineChartProps): Element;
/** Where a line chart's keys are described, which is the whole of what is asked of a router. */
interface LineChartDescriber {
  describe(keys: string, opts: DescribeOptions): () => void;
}
/**
 * Describes a line chart's keys to a router, for a key-help footer.
 *
 * Scoped to the chart, which is the element whose focus makes the keys apply:
 * Left and Right, as `move`, and `h` and `l` after them where the chart is `vim`;
 * Home and End, as `oldest` and `newest`; and Enter, as `pin`.
 *
 * @param router - What to describe the keys to.
 * @param charts - Hosts that `LineChart()` returned with a `crosshair`.
 * @returns Takes every description back off.
 */
declare function describeLineChart(router: LineChartDescriber, ...charts: readonly Element[]): () => void;
/**
 * A bar chart as a live element, fitted to the size the layout gave it.
 *
 * Across, the bars take the width the labels and the values leave, a row each.
 * Upwards, they take the height the values and the labels leave, and share the
 * width out between them unless `barWidth` says otherwise.
 *
 * @param props - The bars, the direction, the scale and the size asked for.
 * @returns The chart's host.
 */
declare function BarChart(props: BarChartProps): Element;
/**
 * A gauge as a live element: the bar takes the width its label and its figure
 * leave.
 *
 * The percentage is padded to four columns, so the bar does not move a cell as the
 * reading goes from 9% to 10%; a `detail` the app writes is its own width.
 *
 * @param props - The value, the label, the thresholds and the size asked for.
 * @returns The chart's host.
 */
declare function Gauge(props: GaugeProps): Element;
export { describeLineChart as A, ScaleOptions as C, SparklineProps as D, SparklineOptions as E, sparkline as F, sparklineView as I, gaugeView as M, lineChart as N, barChart as O, lineChartView as P, PlainLineChartProps as S, Sparkline as T, LineChartCrosshair as _, BarDatum as a, LineChartProps as b, ChartOptions as c, ChartView as d, CrosshairLineChartProps as f, LineChart as g, GaugeProps as h, BarData as i, gauge as j, barChartView as k, ChartRole as l, GaugeOptions as m, BarChartOptions as n, BarKeep as o, Gauge as p, BarChartProps as r, ChartElementProps as s, BarChart as t, ChartSource as u, LineChartDescriber as v, Series as w, LineChartSeries as x, LineChartOptions as y };