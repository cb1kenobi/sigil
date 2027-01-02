/**
 * Which button a report is about.
 *
 * The three every mouse has are named. The four xterm spells with bit 128 are
 * not: they are buttons 8 to 11 on the wire, a mouse maps them to whatever it
 * likes, and calling 8 and 9 `back` and `forward` -- which is what a browser
 * does with them -- would claim a mapping the terminal never made.
 */
type MouseButton = "extra1" | "extra2" | "extra3" | "extra4" | "left" | "middle" | "right";
/** Which way the wheel turned. Left and right are a tilt wheel or a trackpad. */
type WheelDirection = "down" | "left" | "right" | "up";
/**
 * What a mouse report turns into.
 *
 * `mousedown`, `mouseup`, `mousemove` and `wheel` are the four a terminal
 * actually sends; `click`, `mouseenter` and `mouseleave` are derived by the
 * router from those. One vocabulary rather than two, so that a report's kind is
 * an event's kind with no table in between.
 */
type MouseEventKind = "click" | "mousedown" | "mouseenter" | "mouseleave" | "mousemove" | "mouseup" | "wheel";
/** The four kinds a terminal reports. The other three are derived. */
type MouseReportKind = "mousedown" | "mousemove" | "mouseup" | "wheel";
/**
 * One report, read.
 *
 * The coordinates are the terminal's own: **one-based, and in screen
 * coordinates**. Translating them into a canvas is the backend's, because a
 * canvas is a rect that deliberately does not know where it sits -- so nothing
 * here guesses at an origin it has no way to learn.
 */
interface MouseReport {
  /**
   * The button, where there is one.
   *
   * `undefined` for a wheel, which is not a button, and for motion with nothing
   * held -- which xterm spells as button `3`, the same low bits a release used
   * to carry in an encoding this does not read.
   */
  readonly button: MouseButton | undefined;
  /** The screen column, one-based, exactly as the terminal wrote it. */
  readonly column: number;
  readonly ctrl: boolean;
  readonly kind: MouseReportKind;
  /** Alt, which xterm calls meta and reports in the same bit. */
  readonly meta: boolean;
  /** The screen row, one-based, exactly as the terminal wrote it. */
  readonly row: number;
  readonly shift: boolean;
  /** Which way the wheel turned, for a `wheel` report and nothing else. */
  readonly wheel: WheelDirection | undefined;
}
/**
 * Reads an SGR mouse report.
 *
 * @param sequence - Exactly what the terminal sent, as one whole sequence.
 * @returns The report, or `undefined` when this is not one.
 */
declare function parseMouseReport(sequence: string): MouseReport | undefined;
export { WheelDirection as a, MouseReportKind as i, MouseEventKind as n, parseMouseReport as o, MouseReport as r, MouseButton as t };